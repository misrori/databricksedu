---
title: How liquid clustering lays out files
summary: See why narrow min/max ranges let a query skip files, how clustering on several columns works, how OPTIMIZE clusters incrementally, and how to change keys, use CLUSTER BY AUTO, pick good keys and verify the layout. Compared with partitioning and Z-order.
icon: 💧
level: Advanced
minutes: 12
group: Delta Lake internals
tags: [Delta Lake, Liquid clustering, Data skipping, OPTIMIZE, Predictive optimization]
---
# How liquid clustering lays out files

> Data skipping can only skip a file whose value range misses the filter. Rows written in arrival order give every file almost the full range of `customer_id`. Liquid clustering rewrites files so that rows with similar key values sit together, and each file's range becomes narrow.

**The one idea to remember:** clustering does not add an index. It **rearranges rows between files** so that the min/max statistics already in the log become selective, and it does so incrementally, a few files at a time.

## 🎯 Narrow ranges skip files

The same 6 files, two layouts. The query: `WHERE customer_id = 42`.

```viz table
{"title": "customer_id range per file", "columns": ["file", "arrival order", "clustered by customer_id", "read for id 42?"],
 "rows": [["f1", "1 – 499", "1 – 83", ""], ["f2", "2 – 500", "84 – 166", ""], ["f3", "1 – 498", "167 – 250", ""],
          ["f4", "3 – 500", "251 – 333", ""], ["f5", "1 – 500", "334 – 416", ""], ["f6", "2 – 499", "417 – 500", ""]],
 "steps": [
  {"label": "Arrival order", "note": "Each file got orders from all customers, so every range is almost 1 to 500. 42 lies inside all six: **6 of 6 files read**."},
  {"label": "Clustered", "note": "After clustering, each file holds a slice of the customers. Only f1's range contains 42: **1 of 6 files read**.", "upd": {"0": {"read for id 42?": "read"}, "1": {"read for id 42?": "skip"}, "2": {"read for id 42?": "skip"}, "3": {"read for id 42?": "skip"}, "4": {"read for id 42?": "skip"}, "5": {"read for id 42?": "skip"}}, "hl": [0]},
  {"label": "Same stats, new layout", "note": "Both layouts have the same per-file min/max statistics in the log. Only the placement of rows changed. Inside a file, row-group statistics can skip further.", "hl": [0, 1, 2, 3, 4, 5]}
 ]}
```

## 🧭 Clustering on two columns at once

Sorting by `(customer_id, order_date)` makes `customer_id` ranges narrow, but every file still spans all dates. Multi-column clustering uses the idea of a **space-filling curve**: walk the grid of both keys so that rows close in **both** end up in the same file.

```viz compare
{"items": [{"icon": "🔤", "title": "Sort by a, then b", "sub": "linear order", "color": "gray",
            "points": ["✅ filters on a skip well", "❌ filters on b alone skip almost nothing", "every file spans all values of b"]},
           {"icon": "〰️", "title": "Space-filling curve", "sub": "Z-order and similar", "color": "blue",
            "points": ["✅ filters on a or b both skip", "⚠️ each key a bit less than a pure sort", "rows close in a **and** b share a file"]},
           {"icon": "💧", "title": "Liquid clustering", "sub": "Databricks", "color": "teal",
            "points": ["up to 4 keys, high cardinality is fine", "packs files to the target size, not to key boundaries", "the exact curve is an internal detail"]}]}
```

More keys spread the benefit thinner. The docs note that on tables under 10 TB, four keys filter a single column worse than two keys.

```docs
Use liquid clustering for tables | https://docs.databricks.com/aws/en/tables/clustering
```

## 🌱 OPTIMIZE clusters incrementally

New data lands first and is clustered later. Clustering on write happens only above a size threshold (on a UC managed table: 64 MB for 1 key, up to 1 GB for 4 keys); everything else waits for `OPTIMIZE`.

```viz files
{"title": "orders/  (CLUSTER BY customer_id)",
 "steps": [
  {"label": "Clustered", "note": "After a first OPTIMIZE: three files, each with a narrow customer range.",
   "add": [{"path": "part-c1.parquet", "tag": "customers 1–170"}, {"path": "part-c2.parquet", "tag": "171–340"}, {"path": "part-c3.parquet", "tag": "341–500"}]},
  {"label": "Small appends", "note": "Two appends below the threshold. Their files are not clustered: each covers customers 1–500.",
   "add": [{"path": "part-n1.parquet", "tag": "unclustered 1–500"}, {"path": "part-n2.parquet", "tag": "unclustered 1–500"}]},
  {"label": "OPTIMIZE", "note": "Only the unclustered files are rewritten into clustered ones. The three clustered files are not touched, so the run is quick.",
   "add": [{"path": "part-c4.parquet", "tag": "new rows, 1–250"}, {"path": "part-c5.parquet", "tag": "new rows, 251–500"}],
   "remove": ["part-n1.parquet", "part-n2.parquet"]},
  {"label": "Predictive optimization", "note": "On UC managed tables predictive optimization runs this OPTIMIZE for you. `OPTIMIZE t FULL` would recluster every file, which you need only after enabling clustering on existing data or changing the keys.",
   "tag": {"part-c1.parquet": "customers 1–170 (untouched)"}}
 ]}
```

```docs
OPTIMIZE | https://docs.databricks.com/aws/en/sql/language-manual/delta-optimize
Predictive optimization | https://docs.databricks.com/aws/en/optimizations/predictive-optimization
```

## 🔑 Changing keys without a rewrite

```viz timeline
{"title": "The life of a clustering key",
 "items": [
  {"label": "1", "title": "CLUSTER BY (customer_id)", "sub": "CREATE or ALTER", "color": "teal", "note": "Keys are table metadata. Writes and OPTIMIZE use them from now on."},
  {"label": "2", "title": "ALTER ... CLUSTER BY (order_date)", "sub": "new keys", "color": "blue", "note": "Instant. Existing files are **not** rewritten; new writes and the next OPTIMIZE cluster by order_date."},
  {"label": "3", "title": "OPTIMIZE t FULL", "sub": "recluster all", "color": "amber", "note": "Rewrites existing files by the new keys. Can take hours on a large table; `OPTIMIZE t FULL WHERE ...` limits it to a range."},
  {"label": "4", "title": "Hierarchical keys", "sub": "DBR 17.1+", "color": "purple", "note": "`delta.liquid.hierarchicalClusteringColumns` organizes by a low-cardinality key first (for example a date), then by the others."},
  {"label": "5", "title": "CLUSTER BY NONE", "sub": "turn it off", "color": "gray", "note": "Future OPTIMIZE runs stop clustering. Already clustered data is not rewritten."}
 ]}
```

Partitioning cannot do this: changing a partition column means rewriting the whole table.

```docs
CLUSTER BY clause | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-cluster-by
```

## 🗝️ Choosing keys, or letting Databricks choose

| Guideline | Why |
|---|---|
| Use the columns you **filter** on most, join and MERGE keys too | Skipping only helps predicates on clustering keys |
| One to two keys, at most four | More keys dilute each key's skipping |
| Drop one of two correlated columns | `order_date` and `order_month` cluster the same way |
| Keys need statistics | By default only the first 32 columns have them |
| Use the original column, not a derived one | Cluster by `event_ts`, not a generated `event_date` |

`CLUSTER BY AUTO` hands the choice to **predictive optimization**: it picks keys from the table's query history and changes them only when the predicted skipping benefit outweighs the cost of reclustering. It needs a Unity Catalog managed table with predictive optimization enabled.

```docs
Automatic liquid clustering | https://docs.databricks.com/aws/en/tables/automatic-liquid-clustering
```

> 🎯 **Exam tip:** liquid clustering is **not compatible** with partitioning or `ZORDER` on the same table, and it can be enabled, changed or removed later without rewriting the table.

## ⚖️ Liquid clustering, partitioning and Z-order

```viz compare
{"items": [{"icon": "🗂️", "title": "Partitioning", "sub": "PARTITIONED BY (col)", "color": "gray",
            "points": ["one folder per value", "✅ prunes on the partition column only", "❌ high cardinality → tiny files", "❌ changing the column = full rewrite"], "foot": "only for very large tables, ≥ 1 GB per partition"},
           {"icon": "〰️", "title": "Z-order", "sub": "OPTIMIZE ... ZORDER BY", "color": "blue",
            "points": ["multi-column skipping", "❌ not incremental: rewrites on each run", "❌ predictive optimization never runs it", "for tables not yet migrated"], "foot": "legacy"},
           {"icon": "💧", "title": "Liquid clustering", "sub": "CLUSTER BY (cols) or AUTO", "color": "teal",
            "points": ["✅ up to 4 keys, high cardinality fine", "✅ incremental OPTIMIZE", "✅ change keys any time", "✅ AUTO picks keys for you"], "foot": "the default for new tables"}]}
```

Converting a partitioned table: `ALTER TABLE ... REPLACE PARTITIONED BY WITH CLUSTER BY` (DBR 18.1+). Use the old partition and Z-order columns as the first clustering keys.

## 🎮 Play: partitioning versus clustering

```sim performance-storyboard#clustering
title: Liquid clustering vs partitioning
height: 720
caption: Write the same rows into a partitioned and a clustered table, filter on a non-partition column, and count the files each one must open.
```

## 🧪 Try it: from wide ranges to narrow ones

```dataset retail
```

A bigger copy of the orders (40 copies of each order), clustered by `customer_id`. A small `delta.targetFileSize` makes OPTIMIZE write several files, so you can see the ranges.

```sql run
-- About 2.4 million rows, clustered by customer_id
CREATE OR REPLACE TABLE lc_orders
CLUSTER BY (customer_id)
TBLPROPERTIES ('delta.targetFileSize' = '4mb')
AS SELECT o.order_id * 100 + r.id AS order_id, o.order_date, o.customer_id, o.product_id, o.quantity, o.discount, o.status
FROM fact_orders o CROSS JOIN range(40) r;

-- customer_id range of every data file
SELECT _metadata.file_name AS file, count(*) AS row_count, min(customer_id) AS min_cust, max(customer_id) AS max_cust
FROM lc_orders GROUP BY ALL ORDER BY min_cust;
```

```sql run
-- Recluster everything, then look at the ranges again
OPTIMIZE lc_orders FULL;

SELECT _metadata.file_name AS file, count(*) AS row_count, min(customer_id) AS min_cust, max(customer_id) AS max_cust
FROM lc_orders GROUP BY ALL ORDER BY min_cust;
```

```sql run
-- Verify the keys, then filter on a clustering key
DESCRIBE DETAIL lc_orders;   -- clusteringColumns, numFiles

SELECT count(*) AS orders_of_42 FROM lc_orders WHERE customer_id = 42;
```

> Before `OPTIMIZE FULL` the ranges overlap (unless the CTAS was big enough to cluster on write). After it they line up one after the other. Open **See performance** on the last query: the scan reads one file and prunes the rest.

## Exercise 1: change the key

Switch `lc_orders` to cluster by `order_date`. Predict the `order_date` range per file after the `ALTER`, after a plain `OPTIMIZE`, and after `OPTIMIZE FULL`. Run the solution's setup first if `lc_orders` does not exist.

```sql todo
-- TODO 1: ALTER TABLE lc_orders CLUSTER BY (order_date)
-- TODO 2: min/max order_date per file
-- TODO 3: OPTIMIZE, ranges again; then OPTIMIZE FULL, ranges again
```

```sql solution
CREATE TABLE IF NOT EXISTS lc_orders CLUSTER BY (customer_id) TBLPROPERTIES ('delta.targetFileSize' = '4mb')
AS SELECT o.order_id * 100 + r.id AS order_id, o.order_date, o.customer_id, o.product_id, o.quantity, o.discount, o.status
FROM fact_orders o CROSS JOIN range(40) r;

ALTER TABLE lc_orders CLUSTER BY (order_date);
SELECT _metadata.file_name, min(order_date), max(order_date) FROM lc_orders GROUP BY ALL ORDER BY 2;
-- unchanged: every file still spans almost all dates. ALTER rewrites nothing.

OPTIMIZE lc_orders;
SELECT _metadata.file_name, min(order_date), max(order_date) FROM lc_orders GROUP BY ALL ORDER BY 2;
-- still wide: incremental OPTIMIZE leaves files that are already clustered alone

OPTIMIZE lc_orders FULL;
SELECT _metadata.file_name, min(order_date), max(order_date) FROM lc_orders GROUP BY ALL ORDER BY 2;
-- now narrow date ranges: FULL reclusters existing data by the new key
```

## Exercise 2: let Databricks pick the keys

Create a copy of `fact_orders` with `CLUSTER BY AUTO`. Before you look, predict what `clusteringColumns` shows right after creation, and why.

```sql todo
-- TODO 1: CREATE OR REPLACE TABLE lc_auto CLUSTER BY AUTO AS SELECT * FROM fact_orders
-- TODO 2: DESCRIBE DETAIL lc_auto (clusteringColumns)
-- TODO 3: SHOW TBLPROPERTIES lc_auto, look for clusterByAuto
```

```sql solution
CREATE OR REPLACE TABLE lc_auto CLUSTER BY AUTO AS SELECT * FROM fact_orders;
DESCRIBE DETAIL lc_auto;     -- clusteringColumns is usually empty at first
SHOW TBLPROPERTIES lc_auto;  -- clusterByAuto = true
-- Predictive optimization chooses keys asynchronously, from the queries that run on the table.
-- With no query history yet there is nothing to learn from. Without predictive optimization, AUTO does nothing.

-- Clean up the demo tables when you are done
-- DROP TABLE lc_orders; DROP TABLE lc_auto;
```

## ⚠️ Common mistakes

- ❌ "Liquid clustering is an index." It is a layout. Skipping still comes from per-file min/max statistics.
- ❌ Expecting `ALTER TABLE ... CLUSTER BY` to reorganize existing data. Only new writes, OPTIMIZE on unclustered files and `OPTIMIZE FULL` do.
- ❌ Four keys "to be safe". On most tables one or two keys skip better.
- ❌ Clustering by a column you never filter on, or one beyond the first 32 columns without statistics.
- ✅ Verify with `DESCRIBE DETAIL` (`clusteringColumns`), per-file ranges, and files pruned in the query profile.

## 🧭 Cheat sheet

| I want to… | Use |
|---|---|
| Create a clustered table | `CREATE TABLE t CLUSTER BY (a, b) ...` |
| Let Databricks choose keys | `CLUSTER BY AUTO` (UC managed + predictive optimization) |
| Cluster new data | `OPTIMIZE t` (predictive optimization does it on managed tables) |
| Change keys / recluster all | `ALTER TABLE t CLUSTER BY (c)`, then `OPTIMIZE t FULL` |
| Turn clustering off | `ALTER TABLE t CLUSTER BY NONE` |
| See the keys | `DESCRIBE DETAIL t` → `clusteringColumns` |
