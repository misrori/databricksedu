---
title: "Demo: liquid clustering vs partitioning"
summary: Run the same customer filter on a date-partitioned copy of 20 million events and on a liquid-clustered copy, and prove from the query profile and system.query.history that the partitioned table opens every file while the clustered one skips most of them. Create tables with CLUSTER BY, change keys with ALTER TABLE without a rewrite, know when OPTIMIZE FULL is needed, hand key selection to CLUSTER BY AUTO, and replace a slice with REPLACE WHERE.
icon: 💧
level: Advanced
minutes: 35
group: Layout
kind: demo
tags: [Liquid clustering, Partitioning, CLUSTER BY AUTO, OPTIMIZE FULL, Data skipping, REPLACE WHERE]
---
# Demo: liquid clustering vs partitioning

> Partitioning fixes the physical layout at write time on one low-cardinality column. Filter on anything else and every file is read. Liquid clustering lays the data out by the columns you actually filter on, up to four of them, and lets you change them later.

**The one idea to remember:** a layout only helps queries that filter on its key. Cluster by what the expensive queries filter on, verify **files pruned** in the profile, and let `CLUSTER BY AUTO` pick the keys when predictive optimization is on.

## 🧰 Helpers and data

<!--HELPERS-->

```python run
# Reuse (or build) the po_ tables
perf_tables()
```

The demo uses `po_events`: 20 million events from 200,000 customers over two years, written in random order. To keep the copies quick we leave the `payload` column out.

## 🗂️ Three ways to lay out a table

```viz compare
{"title": "Same rows, three layouts",
 "items": [
  {"icon": "📁", "title": "Partitioning", "sub": "legacy for most tables", "color": "amber",
   "points": ["One folder per value of a low-cardinality column", "✅ prunes when you filter that column", "❌ no help for any other filter", "❌ high cardinality means tiny files", "❌ changing it means rewriting the table"]},
  {"icon": "🔀", "title": "ZORDER", "sub": "legacy, inside OPTIMIZE", "color": "blue",
   "points": ["Co-locates values of several columns", "⚠️ rewrites the files on every run", "❌ not incremental", "Only for tables not yet moved to liquid"]},
  {"icon": "💧", "title": "Liquid clustering", "sub": "the default choice", "color": "teal",
   "points": ["✅ up to four keys, high cardinality is fine", "✅ incremental: OPTIMIZE touches new data", "✅ change keys without a rewrite", "✅ CLUSTER BY AUTO picks keys", "❌ not combinable with partitioning or ZORDER"]}
 ]}
```

```docs
Liquid clustering | https://docs.databricks.com/aws/en/delta/clustering
When to partition tables | https://docs.databricks.com/aws/en/tables/partitions
```

## 📅 Before: a date-partitioned copy

Someone partitioned the events by day "because reports are usually by day". Build that copy.

```sql run
-- 730 daily partitions on a table of a few hundred MB (takes about a minute)
CREATE OR REPLACE TABLE po_events_by_date
PARTITIONED BY (event_date)
AS SELECT event_id, customer_id, event_ts, event_type, to_date(event_ts) AS event_date
FROM po_events;
```

```python run
# The layout of the partitioned copy
part = file_report("po_events_by_date")
print(spark.sql("SHOW PARTITIONS po_events_by_date").count(), "partitions")
```

Expect about **730 partitions** and **730 or more files** of well under 1 MB each: far below the 1 GB-per-partition guideline. Over-partitioning is the small-file problem from the previous demo.

## 🔍 Filter on a column that is not the partition key

The expensive question is about **one customer**. Run it, then open the profile of the last run and click the Scan node.

```python run
# One customer's activity on the partitioned copy
Q_CUSTOMER = """SELECT event_type, count(*) AS n FROM {t}
WHERE customer_id = 4242 GROUP BY event_type ORDER BY event_type"""
display(spark.sql(Q_CUSTOMER.format(t="po_events_by_date")))
median_part = timed("partitioned, customer filter", Q_CUSTOMER.format(t="po_events_by_date"))
```

Expect **5 rows** (one per event type, about 100 events in total). In the profile: files read about **730**, files pruned **0**. Partition pruning only works on `event_date`, and this customer's rows sit in every daily folder, so every file's min/max for `customer_id` spans 4242.

> 🎯 **Exam tip:** partition pruning needs a filter on the **partition column**. A filter on another column reads every partition, however many partitions there are. Count the files in the Scan, not the folders in the table.

## 💧 After: cluster by what you filter on

Create a clustered copy keyed on `customer_id` and `event_ts`, the columns the queries filter on. `OPTIMIZE FULL` clusters all existing rows once.

```sql run
-- Liquid-clustered copy. targetFileSize is a demo setting so a table of about 400 MB gets enough files to show pruning.
CREATE OR REPLACE TABLE po_events_clustered
CLUSTER BY (customer_id, event_ts)
TBLPROPERTIES ('delta.targetFileSize' = '16mb')
AS SELECT event_id, customer_id, event_ts, event_type, to_date(event_ts) AS event_date
FROM po_events;

OPTIMIZE po_events_clustered FULL;

DESCRIBE DETAIL po_events_clustered;
```

`DESCRIBE DETAIL` should show `clusteringColumns` = `["customer_id","event_ts"]`, `partitionColumns` empty, and about **20 to 30 files**. The whole cell takes about one to two minutes.

```sim performance-storyboard#clustering
title: How liquid clustering places rows
height: 720
caption: Insert new data, run OPTIMIZE, change the keys, and watch which files a customer filter still has to open.
```

## 🎯 Same filter, clustered layout

```python run
# The identical filter on the clustered copy
display(spark.sql(Q_CUSTOMER.format(t="po_events_clustered")))
median_clu = timed("clustered, customer filter", Q_CUSTOMER.format(t="po_events_clustered"))
file_report("po_events_by_date")
file_report("po_events_clustered")
print(f"partitioned {median_part:.2f}s vs clustered {median_clu:.2f}s")
```

The **same 5 rows**. In the profile, files read drops to about **1 or 2**, and the pruned percentage is above 90%. Rows of customer 4242 now sit together, so the other files' `customer_id` ranges exclude 4242. Wall clock may only improve a little at this size, because fixed overhead dominates small queries. Task time and bytes read tell the real story.

```viz table
{"title": "Per-file min/max of customer_id, filter customer_id = 4242", "columns": ["file", "layout", "min", "max"],
 "rows": [["2025-03-01/part-0", "partitioned", 1, 200000], ["2025-03-02/part-0", "partitioned", 2, 199998], ["… 728 more", "partitioned", 1, 200000],
          ["part-00000", "clustered", 1, 9100], ["part-00001", "clustered", 9101, 18300], ["part-00002 … 00022", "clustered", 18301, 200000]],
 "steps": [
  {"label": "Partitioned", "note": "Every daily file spans almost all customers, so 4242 could be in any of them: **all 730 are read**.", "hl": [0, 1, 2]},
  {"label": "Clustered", "note": "Files hold narrow customer ranges. Only the file whose range contains 4242 is read; the rest are **pruned**.", "hl": [3]}]}
```

## 📊 Prove the skipping

Pull the same numbers from `system.query.history` (rows can take minutes, up to about an hour, to arrive).

```python run
# read_files, pruned_files, read_mb and task time for both benchmarks (guarded)
for label in ["partitioned, customer filter", "clustered, customer filter"]:
    df = query_metrics(label)
    if df is not None:
        display(df)
```

| Layout | read_files | pruned_files | read_mb, task time |
|---|---|---|---|
| partitioned by date | about 730 | 0 | the whole table, high |
| clustered by customer, time | 1 to 2 | most of the files | a few MB, much lower |

Lower `total_task_duration_ms` is the DBU saving per run. Multiply it by how often the report runs.

```docs
Data skipping | https://docs.databricks.com/aws/en/tables/data-skipping
Query history system table | https://docs.databricks.com/aws/en/admin/system-tables/query-history
```

## 🔁 Change keys without a rewrite

Query patterns change. With partitioning you rewrite the table; with liquid clustering you change one property.

```sql run
-- New keys: only new writes and OPTIMIZE use them. Existing files stay as they are.
ALTER TABLE po_events_clustered CLUSTER BY (customer_id);
DESCRIBE DETAIL po_events_clustered;
```

`clusteringColumns` is now `["customer_id"]`, and nothing was rewritten. Plain `OPTIMIZE` is incremental: it clusters new, unclustered data. To recluster the old files to the new keys, run `OPTIMIZE po_events_clustered FULL`. `CLUSTER BY NONE` turns clustering off, again without a rewrite.

```viz timeline
{"title": "Clustering is incremental",
 "items": [
  {"label": "1", "title": "Ingest", "sub": "new rows land unclustered", "color": "gray", "note": "Fresh writes are not yet organized by the keys. Queries on them read more."},
  {"label": "2", "title": "OPTIMIZE", "sub": "clusters the new data", "color": "teal", "note": "Only data that needs clustering is rewritten. Predictive optimization runs this for you on managed tables."},
  {"label": "3", "title": "Change keys", "sub": "ALTER TABLE ... CLUSTER BY", "color": "purple", "note": "Metadata only. New writes and later OPTIMIZE runs use the new keys."},
  {"label": "4", "title": "OPTIMIZE FULL", "sub": "recluster everything", "color": "amber", "note": "Needed once after enabling clustering on existing data, or to move old files to new keys."}
 ]}
```

> 🎯 **Exam tip:** "keys changed, but old queries are no faster" means the existing files were never reclustered. `OPTIMIZE ... FULL` rewrites them; plain `OPTIMIZE` only handles new data.

```docs
CLUSTER BY clause | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-cluster-by
```

## 🤖 Let the platform pick: CLUSTER BY AUTO

With `CLUSTER BY AUTO`, predictive optimization studies the table's query history, picks the keys, and changes them only when the predicted skipping saving beats the reclustering cost. It needs a **Unity Catalog managed table** with **predictive optimization** on.

```sql run
-- An AUTO table: keys are chosen later, asynchronously, from the queries it receives
CREATE OR REPLACE TABLE po_events_auto
CLUSTER BY AUTO
AS SELECT event_id, customer_id, event_ts, event_type FROM po_events WHERE event_id <= 2000000;

SHOW TBLPROPERTIES po_events_auto;
```

Look for a property about automatic clustering (such as `clusterByAuto` = `true`). `DESCRIBE DETAIL po_events_auto` shows `clusteringColumns` **empty** at first: keys appear only after predictive optimization has seen a workload. Enable it, move on, check later.

## ✂️ Replace a slice: REPLACE WHERE

A clustered table has no partitions to overwrite. To reload one month, overwrite by predicate, atomically.

```sql run
-- Reload December 2026 into the clustered copy in one atomic commit
INSERT INTO po_events_clustered
REPLACE WHERE event_ts >= TIMESTAMP'2026-12-01' AND event_ts < TIMESTAMP'2027-01-01'
SELECT event_id, customer_id, event_ts, event_type, to_date(event_ts) AS event_date
FROM po_events
WHERE event_ts >= TIMESTAMP'2026-12-01' AND event_ts < TIMESTAMP'2027-01-01';

SELECT count(*) AS december_rows FROM po_events_clustered
WHERE event_ts >= TIMESTAMP'2026-12-01' AND event_ts < TIMESTAMP'2027-01-01';
```

Expect about **850,000** December rows, the same before and after: old rows matching the predicate were replaced, the rest of the table untouched. To convert a partitioned table in place, newer runtimes offer `ALTER TABLE ... REPLACE PARTITIONED BY WITH CLUSTER BY (...)`; here we built a copy so both layouts could be compared.

```docs
Selective overwrite with REPLACE WHERE | https://docs.databricks.com/aws/en/delta/selective-overwrite
```

## ⚠️ Common mistakes

- ❌ Partitioning by date when the expensive queries filter by customer, product or region.
- ❌ Four clustering keys "to be safe": on tables under 10 TB, more keys can make a single-column filter slower than two keys would. Drop correlated columns.
- ❌ Changing keys and expecting old files to follow without `OPTIMIZE FULL`.
- ❌ `CLUSTER BY AUTO` without predictive optimization, or on a partitioned table: nothing happens or it is not allowed.
- ❌ Trying `PARTITIONED BY` and `CLUSTER BY` (or `ZORDER`) on the same table.

```sql run
-- Optional clean-up (the po_ base tables are kept for later lessons)
-- DROP TABLE IF EXISTS po_events_by_date; DROP TABLE IF EXISTS po_events_clustered; DROP TABLE IF EXISTS po_events_auto;
SELECT 'uncomment the line above to clean up' AS note;
```

## 🧭 Cheat sheet

| Task | Statement |
|---|---|
| Create clustered | `CREATE TABLE t CLUSTER BY (a, b) AS SELECT ...` |
| Change or remove keys | `ALTER TABLE t CLUSTER BY (c)` / `CLUSTER BY NONE` |
| Cluster new data | `OPTIMIZE t` (incremental) |
| Recluster everything | `OPTIMIZE t FULL` |
| Let the platform choose | `CLUSTER BY AUTO` (managed table + predictive optimization) |
| See the keys | `DESCRIBE DETAIL t` → `clusteringColumns` |
| Overwrite a slice | `INSERT INTO t REPLACE WHERE <predicate> SELECT ...` |
| Prove it | files pruned in the profile, `pruned_files` and `total_task_duration_ms` in query history |
