---
title: Flows in depth
summary: Learn what a flow really is (a query, a target and a checkpoint), its processing modes, why its name is its checkpoint, when several flows beat one UNION, how a one-time backfill works, and how to cluster pipeline tables. Then look at the three sales channels the next demo loads.
icon: 🔀
level: Advanced
minutes: 20
group: Flows
kind: lesson
tags: [Declarative Pipelines, Flows, Append flows, Backfill, Liquid clustering, Checkpoints]
---
# Flows in depth

> You know streaming tables and materialized views. Behind each of them runs a **flow**, and once a table has more than one source, the flow is what you design. This lesson takes it apart.

**The one idea to remember:** a flow is **a query, a target and a checkpoint**, and the checkpoint is found **by the flow's name**. One source, one named flow; never rename a flow that has run.

## 🔁 Query, target, checkpoint

Recap in one line: a streaming table appends new input, a materialized view holds the current result. **Both are written by flows.** A flow has three parts:

```viz flow
{"title": "What one flow is made of",
 "nodes": [{"icon": "📂", "title": "Source", "sub": "files, Kafka, a table", "color": "gray"},
           {"icon": "🔎", "title": "Query", "sub": "what to read and how", "color": "blue"},
           {"icon": "🔖", "title": "Checkpoint", "sub": "named after the flow", "color": "amber"},
           {"icon": "🌊", "title": "Target", "sub": "streaming table (or sink)", "color": "teal"}],
 "edges": ["read", "progress", "append"],
 "steps": [
  {"label": "Query", "focus": [0, 1], "note": "The query reads the source: `SELECT ... FROM STREAM read_files(...)`. It decides **which** rows and **how** they are shaped."},
  {"label": "Checkpoint", "focus": [1, 2], "note": "The checkpoint remembers how far the flow has read (files, offsets, table versions). The pipeline keeps it for you and finds it by the **flow name**."},
  {"label": "Target", "focus": [2, 3], "note": "New rows are appended to the target. Several flows may append to the same target, each with its own checkpoint."},
  {"label": "Full refresh", "focus": [0, 1, 2, 3], "note": "The target is emptied and every checkpoint of it is reset. Each flow re-reads whatever its source **still** has."}
 ]}
```

Flows of one pipeline **progress and fail independently**: one broken source stops its own flow, not its neighbours.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
```

## ⚙️ Three processing modes

```viz compare
{"title": "What a flow can do with its query",
 "items": [
  {"icon": "➕", "title": "Append (streaming)", "sub": "INSERT INTO ... BY NAME / @dp.append_flow", "color": "blue",
   "points": ["streaming query, reads only new input", "appends, never updates", "any number per target", "✅ ingestion, many sources into one table"]},
  {"icon": "🕰️", "title": "AUTO CDC", "sub": "AS AUTO CDC INTO ...", "color": "purple",
   "points": ["a change feed: upserts and deletes by key", "SCD Type 1 or 2", "target fed only by AUTO CDC flows", "✅ dimensions, mirrors of OLTP tables"]},
  {"icon": "⏪", "title": "Once (backfill)", "sub": "INSERT ONCE INTO / once=True", "color": "amber",
   "points": ["a **batch** query", "runs one time", "runs again after a full refresh", "✅ load history next to a live stream"]}
 ]}
```

A materialized view's default flow is a fourth kind: a batch flow that recomputes (incrementally when it can) the query result on every update. AUTO CDC gets its own lessons later in this course.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🔖 The flow name is the checkpoint

The pipeline stores one checkpoint per flow and looks it up **by name**. Rename a flow and the pipeline finds no checkpoint: it sees a **new** flow, which starts from the first file. On an append target every row arrives a second time.

The same thing happens in Python when you rename the function of an `@dp.append_flow` that has no `name=`: the function name **is** the flow name.

```sim pipelines-storyboard#rename
title: Rename a flow, count the rows
height: 640
caption: Run an update, land a file, run again. Then rename the flow and run: watch the duplicate counter.
```

> 🎯 **Exam tip:** "We renamed a flow and the bronze table doubled" is a classic scenario. The fix is not a code change but a decision: keep the old name, or do a deliberate **full refresh** of that table (empties it, resets all its flows) when the source still has every file.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
```

## 🧩 Default flow or explicit flow

`CREATE ... AS SELECT` creates the table **and** its default flow, which takes the table's name. An explicit flow is written separately and names its target.

```viz code
title: default flow vs explicit flows (SQL)
lang: sql
---
-- Default flow: one statement, flow name = table name
CREATE OR REFRESH STREAMING TABLE sdpx_orders_silver
AS SELECT ... FROM STREAM(sdpx_orders_bronze);

-- Explicit flows: a target without AS, then named flows
CREATE OR REFRESH STREAMING TABLE sdpx_orders_bronze (channel STRING, order_id STRING, ...);

CREATE FLOW sdpx_web_orders_flow
AS INSERT INTO sdpx_orders_bronze BY NAME
SELECT 'web' AS channel, ... FROM STREAM read_files('${source}/shop_web/fact_orders', ...);
---
2-3 | default flow | One source, one statement. Its flow is called `sdpx_orders_silver`.
6 | target only | No `AS`: the table has no default flow. A column list fixes its schema.
8 | flow name | The checkpoint's name. Choose it once, never change it.
9 | BY NAME | Columns are matched by name, so each source may list them in its own order. `BY NAME` is required.
10 | the query | A streaming query: without `ONCE`, an append flow must read with `STREAM`.
```

```docs
CREATE FLOW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
Flow examples | https://docs.databricks.com/aws/en/ldp/flow-examples
```

## ⚖️ Several flows or one UNION?

One streaming table with `... UNION ALL ...` over three sources also works. But it is **one** flow with **one** checkpoint. Here is what each design reads when the stores join, after web (4,000 rows) and app (4,000 rows) have been loaded:

```viz table
{"title": "Rows read at the update that adds the store channel", "columns": ["design", "flow", "rows read", "why"],
 "rows": [["multi-flow", "sdpx_web_orders_flow", 4000, "first update"],
          ["multi-flow", "sdpx_app_orders_flow", 4000, "first update"],
          ["UNION", "sdpx_orders_bronze", 8000, "first update"]],
 "steps": [
  {"label": "Before", "note": "Both designs loaded the same 8,000 rows in their first update."},
  {"label": "Multi-flow: add a flow", "note": "A new file `store_flow.sql` adds a flow with a **new, empty checkpoint**. It backfills its 2,000 rows. Web and app have nothing new and read 0.", "add": [["multi-flow", "sdpx_store_orders_flow", 2000, "new checkpoint"]], "upd": {"0": {"rows read": 0, "why": "nothing new"}, "1": {"rows read": 0, "why": "nothing new"}}, "hl": [0, 1, 3]},
  {"label": "UNION: edit the query", "note": "The query changed, so its checkpoint no longer fits: a **full refresh** re-reads every source, 4,000 + 4,000 + 2,000. If old files have expired, those rows are **lost**.", "upd": {"2": {"rows read": 10000, "why": "full refresh, all sources"}}, "hl": [2]}
 ]}
```

Multi-flow also gives you **rows and errors per source** in the event log, and a failing source stops only its own flow. The next demo proves the multi-flow half of this table on real files.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
Flow examples | https://docs.databricks.com/aws/en/ldp/flow-examples
```

## 🎮 Add a store, break a store

Switch between the two designs and press the same buttons in each.

```sim pipelines-storyboard#multiflow
title: Multi-flow vs UNION
height: 760
caption: Add store C in both modes and compare "rows read by the last update". Then break store B and see which flows still commit.
```

> 🎯 **Exam tip:** "A new source must be added to an existing bronze table **without reprocessing** the others" → add an append flow (`CREATE FLOW ... INSERT INTO`, `@dp.append_flow`). Editing a UNION query is the wrong answer: it forces a full refresh.

## ⏪ One-time backfill: INSERT ONCE INTO

Old orders sit in an archive table, new ones arrive as files. A **ONCE** flow loads the archive one time into the same target; the streaming flows keep running.

```sql
-- Display only: a one-time flow next to the streaming flows of sdpx_orders_bronze
CREATE FLOW sdpx_orders_archive_backfill
AS INSERT ONCE INTO sdpx_orders_bronze BY NAME
SELECT 'archive' AS channel, CAST(order_id AS STRING) AS order_id, ...
FROM orders_archive_2024;            -- a batch read: no STREAM
```

- `ONCE` sits between `INSERT` and `INTO`, and the query is a **batch** query.
- It runs at the first update after you add it, then never again, **except** after a full refresh of the target, when it reloads its data.
- Give it its own name too: renaming it makes it a new flow that runs once more.

```docs
CREATE FLOW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
Flow examples | https://docs.databricks.com/aws/en/ldp/flow-examples
```

## 🐍 The same in Python

```python
from pyspark import pipelines as dp            # older code: import dlt

dp.create_streaming_table("sdpx_orders_bronze") # the target, no default flow

@dp.append_flow(target="sdpx_orders_bronze", name="sdpx_web_orders_flow")
def web_orders():                               # rename the function freely: name= is fixed
    return (spark.readStream.format("cloudFiles").option("cloudFiles.format", "csv")
            .option("header", "true").load(spark.conf.get("source") + "/shop_web/fact_orders"))

@dp.append_flow(target="sdpx_orders_bronze", once=True)
def sdpx_orders_archive_backfill():             # once=True: a batch DataFrame, runs one time
    return spark.read.table("orders_archive_2024")
```

- `create_streaming_table` takes the schema, expectations and `cluster_by` of the target, like the SQL column list.
- Without `name=`, the **function name** is the flow name: a refactoring that renames it re-reads the source.

```docs
append_flow | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-append-flow
create_streaming_table | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-streaming-table
```

## 🗂️ Liquid clustering on pipeline tables

Rules and layout belong to the **target**, so every flow that writes into it is covered. For layout, use liquid clustering, not partitions.

```viz compare
{"items": [
  {"icon": "🎯", "title": "CLUSTER BY (cols)", "sub": "you pick the keys", "color": "blue",
   "points": ["✅ known filters: `CLUSTER BY (order_date)`", "up to 4 keys, high cardinality is fine", "change later with ALTER, no rewrite"], "foot": "gold MV in the demo"},
  {"icon": "🤖", "title": "CLUSTER BY AUTO", "sub": "Databricks picks the keys", "color": "teal",
   "points": ["✅ keys chosen from the queries it sees", "needs predictive optimization", "⚠️ no keys until there is a query history"], "foot": "silver in the demo"},
  {"icon": "🧱", "title": "PARTITIONED BY", "sub": "the old way", "color": "gray",
   "points": ["❌ fixed at creation, changing = rewrite", "❌ small files on high-cardinality keys", "❌ cannot be combined with CLUSTER BY"], "foot": "avoid in new pipelines"}
 ]}
```

```sql
CREATE OR REFRESH STREAMING TABLE sdpx_orders_silver ( ... ) CLUSTER BY AUTO AS SELECT ...;
CREATE OR REFRESH MATERIALIZED VIEW sdpx_revenue_by_channel CLUSTER BY (order_date) AS SELECT ...;
```

```sim delta-storyboard#cluster
title: Partitions, Z-ORDER, liquid
height: 720
caption: Switch between the layouts and run the same filter. Count the files each layout lets the query skip.
```

```docs
Liquid clustering | https://docs.databricks.com/aws/en/delta/clustering
CREATE STREAMING TABLE (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-streaming-table
```

## 🧪 Try it: three channels, three folders

The next demo loads three sales channels into one bronze table. Look at them first. No pipeline runs here: flows only exist inside a pipeline, so the flow code above is display-only.

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
for ch in ["shop_web", "shop_app", "shop_store"]:
    files = [f.name for f in dbutils.fs.ls(f"{VOLUME_PATH}/{ch}/fact_orders")]
    print(f"{ch:11} {len(files)} file(s): {', '.join(files)}")
```

```sql run
-- Rows and order ids per channel: three folders, three formats
SELECT 'web' AS channel, count(*) AS row_count, min(order_id) AS min_id, max(order_id) AS max_id
FROM read_files(vol || '/shop_web/fact_orders', format => 'csv', header => true)
UNION ALL
SELECT 'app', count(*), min(order_id), max(order_id)
FROM read_files(vol || '/shop_app/fact_orders', format => 'json')
UNION ALL
SELECT 'store', count(*), min(order_id), max(order_id)
FROM read_files(vol || '/shop_store/fact_orders', format => 'csv', header => true);
```

Expected before the demo: web **4,000** (ids 1 to 4,000), app **4,000** (ids 1 to 4,000), store **2,000** (ids 1 to 2,000). Each channel numbers its own orders.

```sql run
-- Does order_id alone identify an order?
WITH o AS (
  SELECT 'web' AS channel, CAST(order_id AS BIGINT) AS order_id FROM read_files(vol || '/shop_web/fact_orders', format => 'csv', header => true)
  UNION ALL SELECT 'app', CAST(order_id AS BIGINT) FROM read_files(vol || '/shop_app/fact_orders', format => 'json')
  UNION ALL SELECT 'store', CAST(order_id AS BIGINT) FROM read_files(vol || '/shop_store/fact_orders', format => 'csv', header => true)
)
SELECT count(*)                            AS orders,
       count(DISTINCT order_id)            AS distinct_order_ids,
       count(DISTINCT channel, order_id)   AS distinct_channel_order_ids,
       count_if(n > 1)                     AS ids_used_by_several_channels
FROM (SELECT o.*, count(*) OVER (PARTITION BY order_id) AS n FROM o);
```

Before the demo: **10,000** orders but only **4,000** distinct order ids; `(channel, order_id)` gives 10,000. That is why bronze adds a `channel` column and silver's key is `(channel, order_id)`. If you already ran the demo, web has more files and every number is larger.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## Exercise 1: what would the UNION design have read?

The demo will run three updates on the multi-flow pipeline: the first update (web + app), a new web file, then the store flow. Predict, then compute from the folders: how many rows does each update read **with multi-flow**, and how many would a single **UNION** table read at the third update (the query changes, so it is a full refresh)?

```python todo
# The folders as they are now (before the demo): rows per channel
counts = {}
for ch, opts in [("shop_web", "format => 'csv', header => true"),
                 ("shop_app", "format => 'json'"),
                 ("shop_store", "format => 'csv', header => true")]:
    counts[ch] = spark.sql(f"SELECT count(*) AS n FROM read_files('{VOLUME_PATH}/{ch}/fact_orders', {opts})").first().n
print(counts)

NEW_WEB_FILE = 2000          # the demo lands one more web file with 2,000 orders

# TODO 1: rows read by the multi-flow pipeline in update 1, update 2 (new web file), update 3 (store flow added)
# TODO 2: rows the UNION design would read in update 3 (full refresh of all three sources)
multi_flow = {"update_1": None, "update_2": None, "update_3": None}
union_update_3 = None
print(multi_flow, union_update_3)
```

```python solution
multi_flow = {"update_1": counts["shop_web"] + counts["shop_app"],      # 8,000: both flows start empty
              "update_2": NEW_WEB_FILE,                                 # 2,000: only the web flow has new input
              "update_3": counts["shop_store"]}                         # 2,000: only the new store flow reads
union_update_3 = counts["shop_web"] + NEW_WEB_FILE + counts["shop_app"] + counts["shop_store"]   # 12,000
print(multi_flow, union_update_3)
# Multi-flow reads 12,000 rows over three updates; the UNION design reads 12,000 in update 3 alone.
```

## ⚠️ Common mistakes

- ❌ Renaming a flow, or the Python function of an `append_flow` without `name=`. A new name is a new checkpoint: the source is read again into an append target.
- ❌ `INSERT INTO ONCE`: the keyword order is `INSERT ONCE INTO target BY NAME`.
- ❌ Adding a source to a `UNION ALL` query. The query changes, all sources are re-read, expired files are lost.
- ❌ `PARTITIONED BY` on a new pipeline table. Use `CLUSTER BY (cols)` or `CLUSTER BY AUTO`; the two cannot be combined.
- ✅ One named flow per source, rules and clustering on the target, history with a `ONCE` flow.

## 🧭 Cheat sheet

| I want to… | SQL | Python |
|---|---|---|
| Target for several flows | `CREATE OR REFRESH STREAMING TABLE t (cols);` | `dp.create_streaming_table("t")` |
| Add a source | `CREATE FLOW f AS INSERT INTO t BY NAME SELECT ... FROM STREAM ...` | `@dp.append_flow(target="t", name="f")` |
| Load history one time | `CREATE FLOW f AS INSERT ONCE INTO t BY NAME SELECT ...` | `@dp.append_flow(target="t", once=True)` |
| A change feed | `CREATE FLOW f AS AUTO CDC INTO t ...` | `dp.create_auto_cdc_flow(...)` |
| Cluster the target | `CLUSTER BY (cols)` / `CLUSTER BY AUTO` | `cluster_by=[...]` / `cluster_by_auto=True` |
