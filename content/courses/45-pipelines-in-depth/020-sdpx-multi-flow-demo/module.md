---
title: "Demo: three channels, one table"
summary: Create the multi-flow pipeline: web and app orders land in one bronze table through two named flows, silver types and checks them with liquid clustering, gold joins products. Land a new web file and prove that only the web flow reads, add the store channel without reprocessing anything, read rows per flow in the event log, and see the clustering keys.
icon: 🛒
level: Advanced
minutes: 30
group: Flows
kind: demo
tags: [Declarative Pipelines, Flows, Multi-flow, Event log, Liquid clustering]
---
# Demo: three channels, one table

> The shop sells on the web, in an app and in stores. Each channel delivers its own files, in its own format, with its own order numbers. You load them into one bronze table, one flow per channel, and add the stores later without re-reading a single web or app file.

**The one idea to remember:** with one flow per source, every update reads only what is new **for each flow**. A new flow backfills itself; the others read **0** rows.

## 🗺️ What you build

```viz flow
{"title": "pipelines/multi_flow",
 "nodes": [{"icon": "🌐", "title": "Web + app files", "sub": "CSV and JSON, 2 files each", "color": "gray", "items": ["store files: later"]},
           {"icon": "🔀", "title": "Flows", "sub": "one per channel", "color": "blue", "items": ["sdpx_web_orders_flow", "sdpx_app_orders_flow"]},
           {"icon": "🥉", "title": "sdpx_orders_bronze", "sub": "all STRING, + channel, source_file", "color": "bronze"},
           {"icon": "🥈", "title": "sdpx_orders_silver", "sub": "typed, 3 rules, CLUSTER BY AUTO", "color": "silver"},
           {"icon": "🥇", "title": "2 materialized views", "sub": "revenue per day and channel, summary", "color": "gold"}],
 "edges": ["read new files", "append BY NAME", "STREAM, no TEST", "join dim_product"],
 "steps": [
  {"label": "Sources", "focus": [0, 1], "note": "Each channel has its own folder under `${source}`. Each flow reads one folder and keeps its own checkpoint."},
  {"label": "Bronze", "focus": [1, 2], "note": "Both flows append into **one** streaming table. Every column is a STRING: bronze never rejects a row."},
  {"label": "Silver", "focus": [2, 3], "note": "The default flow of silver reads bronze as a stream, casts the types, drops TEST orders and checks three rules."},
  {"label": "Gold", "focus": [3, 4], "note": "Materialized views answer business questions. `dim_product` is a table of your schema, not of the pipeline."}
 ]}
```

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
Flow examples | https://docs.databricks.com/aws/en/ldp/flow-examples
```

## 🥉 bronze.sql: one target, two flows

Open `pipelines/multi_flow/bronze.sql` next to this notebook. In short (the app flow is the same as the web flow, with `'app'`, `shop_app` and `format => 'json'`):

```viz code
title: pipelines/multi_flow/bronze.sql (shortened)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdpx_orders_bronze (
  channel STRING, order_id STRING, order_date STRING, ... , status STRING,
  source_file STRING, ingested_at TIMESTAMP
)
COMMENT 'Raw orders of every sales channel, one append flow per channel'
TBLPROPERTIES ('quality' = 'bronze');

CREATE FLOW sdpx_web_orders_flow
AS INSERT INTO sdpx_orders_bronze BY NAME
SELECT 'web' AS channel, CAST(order_id AS STRING) AS order_id, ... ,
       _metadata.file_name AS source_file, current_timestamp() AS ingested_at
FROM STREAM read_files('${source}/shop_web/fact_orders', format => 'csv', header => true);
---
1-4 | the target | A column list and no `AS`: the table has no default flow, only the schema. Every value is a STRING, so no channel can break bronze with a type.
2 | channel | Order ids restart in each channel. Without this column you could not tell web order 17 from app order 17.
8 | the flow name | `sdpx_web_orders_flow` names the checkpoint that remembers which web files were read.
9 | BY NAME | Columns are matched by name, so each flow may select them in its own order.
11 | lineage | `source_file` lets you count rows per file: the proof of incremental reads later.
12 | the source | `STREAM read_files` is Auto Loader. `${source}` is the pipeline parameter: your volume path.
```

```docs
CREATE FLOW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
Use parameters with pipelines | https://docs.databricks.com/aws/en/ldp/parameters
```

## 🥈 silver.sql: fixed schema, rules, clustering

```viz code
title: pipelines/multi_flow/silver.sql (shortened)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdpx_orders_silver (
  channel STRING, order_id BIGINT, order_date DATE, ..., discount DOUBLE, status STRING, source_file STRING,
  CONSTRAINT valid_order_date EXPECT (order_date IS NOT NULL)    ON VIOLATION FAIL UPDATE,
  CONSTRAINT valid_quantity   EXPECT (quantity BETWEEN 1 AND 20) ON VIOLATION DROP ROW,
  CONSTRAINT valid_discount   EXPECT (discount IS NULL OR discount BETWEEN 0 AND 0.5) ON VIOLATION DROP ROW
)
TBLPROPERTIES ('quality' = 'silver')
CLUSTER BY AUTO
AS SELECT channel, TRY_CAST(order_id AS BIGINT) AS order_id, ..., status, source_file
FROM STREAM(sdpx_orders_bronze)
WHERE status <> 'TEST';
---
2 | fixed columns | A new column in one channel's files cannot change silver by accident.
3 | FAIL UPDATE | A row without a date means a broken source: stop and look.
5 | NULL-tolerant | `discount IS NULL OR ...` lets orders without a discount pass. More on this pattern later in the course.
8 | CLUSTER BY AUTO | Liquid clustering; Databricks chooses the keys from the queries it sees.
9 | TRY_CAST | A bad value becomes NULL instead of failing the stream; the rules then decide.
10-11 | default flow | One source, so the default flow `sdpx_orders_silver` is enough. `TEST` is a business filter, not a quality rule: no metrics for it.
```

The rules sit on the target. If a third flow ever wrote into silver, it would be checked by the same rules.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
Automatic liquid clustering | https://docs.databricks.com/aws/en/tables/automatic-liquid-clustering
```

## 🥇 gold.sql: views over silver

```sql
CREATE OR REFRESH MATERIALIZED VIEW sdpx_revenue_by_channel
  COMMENT 'Completed orders and revenue per day and channel'
  CLUSTER BY (order_date)        -- explicit clustering keys: dashboards filter by date
AS SELECT o.order_date, o.channel, count(*) AS orders,
          round(sum(o.quantity * p.unit_price * (1 - coalesce(o.discount, 0))), 2) AS revenue
FROM sdpx_orders_silver AS o
JOIN dim_product AS p ON o.product_id = p.product_id
WHERE o.status = 'COMPLETED'
GROUP BY ALL;
```

The second view, `sdpx_channel_summary`, has one row per channel: orders, number of distinct files, first and last day. `dim_product` is a Delta table of your schema, not defined in the pipeline: a pipeline may read any table it has access to.

```docs
CREATE MATERIALIZED VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-materialized-view
Liquid clustering | https://docs.databricks.com/aws/en/delta/clustering
```

## 🧰 Helpers, then create the pipeline

Run the helper cell once per notebook. `make_pipeline` creates or updates a pipeline from a folder of `pipelines/`, `run_pipeline` starts an update and waits, `find_pipeline` finds one, `add_source_file` copies a file from `pipelines/_extras/` into a pipeline folder, `drop_pipeline` deletes one.

<!--HELPERS-->

```python run
# Create (or update) the pipeline dbxedu_sdpx_<you>_multi_flow from pipelines/multi_flow, then dry run it
mf_id = make_pipeline("multi_flow", "multi_flow")
run_pipeline(mf_id, validate_only=True)
```

⏳ The dry run takes about 1 to 2 minutes, mostly serverless start-up. It resolves both flows, the column list, `dim_product` and `${source}`, and writes nothing. Open the printed link and then **Open in editor**: the graph shows **two** flows into `sdpx_orders_bronze`.

> If you run this notebook a second time after the store step below, `store_flow.sql` is already in the folder and the graph has three flows. The numbers below then grow accordingly.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
Lakeflow Pipelines Editor | https://docs.databricks.com/aws/en/ldp/multi-file-editor
```

## ▶️ The first update

⏳ **Long-running step: about 2 to 5 minutes.**

```python run
# First update: both flows start with empty checkpoints and read every file of their folder
run_pipeline(mf_id)
```

```sql run
-- Rows per dataset after the first update
SELECT 'sdpx_orders_bronze' AS dataset, count(*) AS row_count FROM sdpx_orders_bronze
UNION ALL SELECT 'sdpx_orders_silver', count(*) FROM sdpx_orders_silver
UNION ALL SELECT 'sdpx_revenue_by_channel', count(*) FROM sdpx_revenue_by_channel
UNION ALL SELECT 'sdpx_channel_summary', count(*) FROM sdpx_channel_summary;
```

Expected: bronze **8,000** (4,000 web + 4,000 app), silver about **7,840** (TEST orders are about 2%), revenue by channel about **1,330** rows (one per day and channel), channel summary **2** rows.

```sql run
-- Bronze vs silver per channel: is the TEST filter the only difference?
WITH b AS (SELECT channel, count(*) AS bronze_rows, count_if(status = 'TEST') AS test_rows
           FROM sdpx_orders_bronze GROUP BY channel),
     s AS (SELECT channel, count(*) AS silver_rows FROM sdpx_orders_silver GROUP BY channel)
SELECT b.channel, bronze_rows, test_rows, silver_rows,
       bronze_rows - test_rows = silver_rows AS only_test_removed
FROM b LEFT JOIN s USING (channel)
ORDER BY channel;
```

`only_test_removed` should be **true** for both channels: no row broke a rule, so silver = bronze minus TEST.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 📥 A new web file: who reads it?

So far bronze holds four files: `part_0001` and `part_0002` per channel, 2,000 rows each, all stamped by the first update. `DA.land("shop_web")` drops `part_0003.csv` with 2,000 new web orders. The app folder does not change.

⏳ About 2 to 4 minutes:

```python run
# The web shop delivers its next file, then an ordinary update
DA.land("shop_web")
run_pipeline(mf_id)
display(spark.sql("""
  SELECT channel, source_file, count(*) AS row_count, min(ingested_at) AS ingested_at
  FROM sdpx_orders_bronze GROUP BY ALL ORDER BY channel, source_file"""))
```

Bronze has **10,000** rows now. Only the new row `web / part_0003.csv` (2,000) has a new `ingested_at`: the four old files kept their timestamps, so they were **not** read again, by either flow.

```docs
How do pipelines refresh? | https://docs.databricks.com/aws/en/ldp/concepts/refresh
```

## 📜 Rows per flow in the event log

The helper published the event log as `sdpx_multi_flow_event_log`. For a streaming table, each `flow_progress` event with status `RUNNING` reports the rows of one micro-batch, so we **sum** them per flow. The view always looks at the **latest** update.

```sql run
-- Rows written by each flow in the latest update (a temporary view: re-run it after every update)
CREATE OR REPLACE TEMPORARY VIEW sdpx_last_update_flows AS
SELECT origin.flow_name,
       max_by(details:flow_progress.status::string, timestamp)                 AS final_status,
       coalesce(sum(details:flow_progress.metrics.num_output_rows::bigint), 0) AS rows_written
FROM sdpx_multi_flow_event_log
WHERE event_type = 'flow_progress'
  AND origin.update_id = (SELECT max_by(origin.update_id, timestamp)
                          FROM sdpx_multi_flow_event_log WHERE event_type = 'create_update')
GROUP BY origin.flow_name;

SELECT * FROM sdpx_last_update_flows ORDER BY flow_name;
```

Expected: `sdpx_web_orders_flow` **2,000**, `sdpx_app_orders_flow` **0**, `sdpx_orders_silver` about **1,960** (2,000 minus TEST). The two views show their total row count (for a materialized view the metric is the table size). Names may appear fully qualified.

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
Event log schema | https://docs.databricks.com/aws/en/ldp/monitor-event-log-schema
```

## ➕ Add the store channel

`pipelines/_extras/store_flow.sql` holds one more `CREATE FLOW sdpx_store_orders_flow ... INSERT INTO sdpx_orders_bronze`, reading `shop_store/fact_orders` (CSV). The pipeline includes every file of its folder, so copying the file in is all it takes. **No** full refresh.

⏳ About 2 to 4 minutes:

```python run
# A new source = a new file with a new flow. Then an ordinary update.
add_source_file("store_flow.sql", "multi_flow")
run_pipeline(mf_id)
display(spark.sql("SELECT * FROM sdpx_last_update_flows ORDER BY flow_name"))
```

Expected: `sdpx_store_orders_flow` **2,000** (its empty checkpoint means "read everything"), `sdpx_web_orders_flow` **0**, `sdpx_app_orders_flow` **0**. Bronze: **12,000** rows.

```sql run
-- One row per channel: the stores joined, the others are unchanged
SELECT * FROM sdpx_channel_summary ORDER BY channel;
```

Three rows now: app (2 files), store (1 file), web (3 files), each with about 98% of its bronze rows.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
```

## 🗂️ Where are the clustering keys?

```python run
# Clustering keys of silver (CLUSTER BY AUTO) and of the gold view (CLUSTER BY (order_date))
for t in ["sdpx_orders_silver", "sdpx_revenue_by_channel"]:
    try:
        cols = spark.sql(f"DESCRIBE DETAIL {t}").first()["clusteringColumns"]
        print(f"{t:26} clusteringColumns = {cols}")
    except Exception as e:
        print(f"{t:26} DESCRIBE DETAIL not available here: {str(e).splitlines()[0][:80]}")
    props = spark.sql(f"SHOW TBLPROPERTIES {t}").where("lower(key) LIKE '%cluster%'")
    for r in props.collect():
        print(f"{'':26} {r.key} = {r.value}")
```

- The gold view shows **`[order_date]`**: the keys you chose.
- Silver shows automatic clustering switched on (look for a `clusterByAuto` property), and probably an **empty** key list. Keys are chosen by predictive optimization once there is a query history, so a fresh table usually has none yet.

```docs
DESCRIBE DETAIL | https://docs.databricks.com/aws/en/delta/table-details
Automatic liquid clustering | https://docs.databricks.com/aws/en/tables/automatic-liquid-clustering
```

## ✏️ What if someone renamed a flow? (do not run)

Suppose a clean-up renames `sdpx_web_orders_flow` to `sdpx_orders_web_flow` and runs an ordinary update.

```viz table
{"title": "sdpx_orders_bronze, web rows", "columns": ["source_file", "rows", "written by"],
 "rows": [["part_0001.csv", 2000, "sdpx_web_orders_flow"], ["part_0002.csv", 2000, "sdpx_web_orders_flow"], ["part_0003.csv", 2000, "sdpx_web_orders_flow"]],
 "steps": [
  {"label": "Today", "note": "6,000 web rows, each file once. Bronze: 12,000 rows."},
  {"label": "Rename + update", "note": "No checkpoint has the new name, so the flow starts from the **first file** and appends all three again. Bronze: **18,000** rows, 6,000 duplicates. Silver follows them.", "add": [["part_0001.csv", 2000, "sdpx_orders_web_flow"], ["part_0002.csv", 2000, "sdpx_orders_web_flow"], ["part_0003.csv", 2000, "sdpx_orders_web_flow"]], "hl": [3, 4, 5]},
  {"label": "The way back", "note": "Rename it back **before** the next update and nothing happens. If the duplicates are already there, a full refresh of bronze and silver rebuilds them from the files (they all still exist here).", "hl": [0, 1, 2]}
 ]}
```

In the event log the renamed flow would show a new `origin.flow_id` and 6,000 rows written. Nothing would fail: the duplicates arrive silently.

```docs
Full refresh for streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
```

## ⚠️ Common mistakes

- ❌ Keying silver on `order_id` alone. Each channel numbers its own orders: the key is `(channel, order_id)`.
- ❌ Running a full refresh to "pick up" a new source. A new flow backfills itself at the next ordinary update.
- ❌ Reading `max(num_output_rows)` for a streaming flow that ran several micro-batches. Sum the `RUNNING` events per flow and update.
- ❌ Expecting `CLUSTER BY AUTO` to show keys right away. They come with a query history.
- ✅ Prove incremental reads with `source_file` and `ingested_at` in bronze, and with rows per flow in the event log.

```python run
# Optional clean-up: deletes the pipeline with its tables (the volume files stay)
# drop_pipeline("multi_flow")
```

## 🧭 Cheat sheet

| Task | How |
|---|---|
| New source for an existing table | a new file with `CREATE FLOW f AS INSERT INTO t BY NAME ...`, then an ordinary update |
| Which files did bronze read, and when? | `GROUP BY source_file` with `min(ingested_at)` |
| Rows per flow in one update | `flow_progress` events, `sum(details:flow_progress.metrics.num_output_rows)` per `origin.flow_name` |
| Clustering keys of a table | `DESCRIBE DETAIL t` → `clusteringColumns` |
| Undo duplicates from a rename | rename back, or full refresh the affected tables |
