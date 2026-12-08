---
title: "Demo: a Delta sink that Iceberg clients can read"
summary: Add a Python Delta sink to the multiplex pipeline and read sink.py line by line. Run it, check that the export table mirrors the logistics events, see that it is a plain managed Delta table, then switch on Iceberg reads with UniForm and find the Iceberg metadata. Learn what a sink cannot do, and why a full refresh duplicates its rows.
icon: 🚪
level: Advanced
minutes: 25
group: Multiplex and sinks
kind: demo
tags: [Declarative Pipelines, Sinks, Append flow, UniForm, Iceberg, Delta Lake]
---
# Demo: a Delta sink that Iceberg clients can read

> The logistics partner wants our shipments, live, and reads them with an Iceberg engine. Pipeline tables are not the place to switch Iceberg reads on. A sink writes a table we own.

**The one idea to remember:** a **sink** is a destination, not a dataset. The pipeline **appends** to it through a flow and keeps the checkpoint, but the table belongs to **you**: its properties, its permissions, and its clean-up after a full refresh.

## 🚪 Inside or outside the pipeline?

Streaming tables and materialized views are **managed** by Lakeflow Spark Declarative Pipelines. A sink sits on the boundary.

```viz compare
{"items": [
  {"icon": "🏠", "title": "Streaming table / MV", "sub": "managed dataset", "color": "blue",
   "points": ["✅ created, refreshed and dropped by the pipeline", "✅ expectations, AUTO CDC, SQL or Python", "✅ a full refresh truncates and rebuilds it", "❌ its table properties belong to the pipeline"],
   "foot": "the default for everything in the lakehouse"},
  {"icon": "🚪", "title": "Sink", "sub": "dp.create_sink", "color": "teal",
   "points": ["✅ a table or topic you own: set any property", "⚠️ Python only; a Delta sink takes append flows only", "❌ no expectations on the sink itself", "❌ a full refresh does not clear it: rows are appended again"],
   "foot": "when the result must leave the pipeline's control"}
 ]}
```

Our reason, from the header of `sink.py`: Iceberg v2 reads (`IcebergCompatV2`) cannot be enabled on pipeline streaming tables or materialized views. Newer runtimes can publish pipeline datasets to **Iceberg v3** clients through external data access, but our partner's client reads v2, and a sink's table is ours to configure.

```docs
Sinks in Lakeflow pipelines | https://docs.databricks.com/aws/en/ldp/concepts/sinks
Access pipeline datasets from external systems | https://docs.databricks.com/aws/en/ldp/external-access
```

## 🔌 Kinds of sinks

| Sink | `format` or API | Typical use |
|---|---|---|
| Delta table | `"delta"`, `tableName` or `path` | A Unity Catalog managed or external table |
| Apache Kafka | `"kafka"` | Reverse ETL: events back to a topic |
| Azure Event Hubs | `"kafka"` (Kafka endpoint) | Real-time events on Azure |
| Python custom data source | the name you registered | Any store a PySpark data source can write |
| ForEachBatch / ForEach | `@dp.foreach_batch_sink`, `dp.foreach_sink` | Custom code per micro-batch or per row |

`create_sink` covers the first four. Update flows (`@dp.update_flow`) can write to Kafka and custom sinks, not to Delta. Try the boundary in the simulator: click each target, read the two-step code, then switch on the Iceberg properties for the sink and for a streaming table.

```sim pipelines-storyboard#sinks
title: Sinks: writing outside the pipeline
height: 720
caption: Click every target. On the Iceberg step, enable all four properties on the sink, then switch to the streaming table and read why it is refused.
```

```docs
Use sinks in pipelines | https://docs.databricks.com/aws/en/ldp/ldp-sinks
ForEachBatch sinks | https://docs.databricks.com/aws/en/ldp/for-each-batch
```

## 🐍 sink.py, line by line

The file waits in `pipelines/_extras/sink.py`. Without comments and blank lines:

```viz code
title: pipelines/_extras/sink.py (comments and blank lines removed)
lang: python
---
from pyspark import pipelines as dp
catalog = spark.conf.get("catalog")
schema = spark.conf.get("schema")
dp.create_sink(
    name="sdpx_logistics_sink",
    format="delta",
    options={"tableName": f"{catalog}.{schema}.sdpx_logistics_export"},
)
@dp.append_flow(name="sdpx_logistics_sink_flow", target="sdpx_logistics_sink")
def sdpx_logistics_sink_flow():
    return (
        spark.readStream.table("sdpx_logistics_events")
        .select("event_id", "event_ts", "warehouse_id", "carrier", "batch_id", "num_packages", "destination_region")
    )
---
1 | the API | The current Python module (formerly `import dlt`). `spark` is provided by the pipeline.
2-3 | parameters | Pipeline **configuration** values, read with `spark.conf.get`. `make_pipeline` sets `catalog` and `schema` next to `source`.
4-6 | register | `create_sink` only names a destination and its format. Nothing is written here.
7 | the table | A Delta sink needs a **fully qualified** name. The flow creates the table on its first run if it does not exist.
9 | the flow | `target` is the **sink name**, not the table name. Only an append flow can write to a Delta sink.
10 | flow = function | The function returns a streaming DataFrame; the flow name is also its checkpoint.
12 | the source | A streaming read of the fan-out table: rules already applied, only new rows per update.
13 | typed columns only | No `VARIANT` payload: a `VARIANT` column would block `IcebergCompatV2` later.
```

Where do `catalog` and `schema` come from? `make_pipeline` sends `"configuration": {"source": VOLUME_PATH, "catalog": CATALOG, "schema": SCHEMA}`. SQL files read them as `${source}`; Python reads `spark.conf.get("source")`. The same file works for every learner.

```docs
create_sink | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-sink
append_flow | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-append-flow
Use parameters with pipelines | https://docs.databricks.com/aws/en/ldp/parameters
```

## 🧰 Helpers, add the file, run

This demo extends the multiplex pipeline of the previous demo. `make_pipeline("multiplex", "multiplex")` finds it and **updates** it (it creates it if you skipped that demo). The pipeline includes its folder with a glob, so the copied file is part of the next update.

<!--HELPERS-->

⏳ **About 2 to 4 minutes.** No new events arrive, so bronze and the fan-out tables read nothing; only the new flow has work.

```python run
# Copy sink.py into pipelines/multiplex/, update the pipeline settings, run an ordinary update
add_source_file("sink.py", "multiplex")
multiplex_id = make_pipeline("multiplex", "multiplex")
run_pipeline(multiplex_id)
```

Open the pipeline graph: after `sdpx_logistics_events` there is a new node, the sink, fed by `sdpx_logistics_sink_flow`.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🔍 The sink after its first run

```sql run
-- The sink mirrors the logistics table
SELECT (SELECT count(*) FROM sdpx_logistics_export)                 AS sink_rows,
       (SELECT count(DISTINCT event_id) FROM sdpx_logistics_export) AS distinct_events,
       (SELECT count(*) FROM sdpx_logistics_events)                 AS logistics_rows;
```

Expected: **94**, **94**, **94** (76 each if you did not deliver the third file in the previous demo). The sink has existed for one update, yet it holds **every** logistics event: the new flow started with an empty checkpoint, so its first run read the whole stream of `sdpx_logistics_events`. From now on it appends only new rows.

> The `has_warehouse` rule drops rows **before** they reach the sink. That is the only way to check a sink's data: put the expectations on the table that feeds it.

## 🔬 A plain managed Delta table

```python run
# What kind of table did the sink create? Compare it with a pipeline streaming table
display(spark.sql("DESCRIBE DETAIL sdpx_logistics_export")
        .select("format", "numFiles", "minReaderVersion", "minWriterVersion", "tableFeatures", "properties"))
for t in ["sdpx_logistics_export", "sdpx_logistics_events"]:
    display(spark.sql(f"DESCRIBE EXTENDED {t}").where("col_name IN ('Table', 'Type', 'Provider', 'Owner')"))
```

- `sdpx_logistics_export`: format `delta`, type **MANAGED**, owned by you. An ordinary table, no pipeline in charge.
- `sdpx_logistics_events`: type **STREAMING_TABLE**, defined and refreshed by the pipeline.
- `tableFeatures` most likely lists `deletionVectors`: new tables get deletion vectors by default in many workspaces. Remember it for the next step.

```docs
Review table details with describe detail | https://docs.databricks.com/aws/en/delta/table-details
DESCRIBE TABLE | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-table
```

## 🧊 Iceberg reads with UniForm

UniForm writes **Iceberg metadata** next to the Delta log, for the same Parquet files. Iceberg clients read through the Unity Catalog Iceberg REST catalog; all writes still go through Delta. For **IcebergCompatV2** four properties must line up:

```viz table
{"title": "SHOW TBLPROPERTIES sdpx_logistics_export", "columns": ["property", "value"],
 "rows": [["delta.enableDeletionVectors", "true"], ["delta.columnMapping.mode", "(not set)"], ["delta.enableIcebergCompatV2", "(not set)"], ["delta.universalFormat.enabledFormats", "(not set)"]],
 "steps": [
  {"label": "After the first run", "note": "A plain Delta table, probably with deletion vectors on."},
  {"label": "Deletion vectors off", "note": "Iceberg v2 readers cannot apply deletion vectors. Our sink only appends, so there are none to purge.", "upd": {"0": {"value": "false"}}, "hl": [0]},
  {"label": "Column mapping", "note": "Iceberg identifies columns by id. `name` mode gives every column a stable id.", "upd": {"1": {"value": "name"}}, "hl": [1]},
  {"label": "Iceberg on", "note": "Write Iceberg-compatible files, and generate Iceberg metadata after each commit, asynchronously.", "upd": {"2": {"value": "true"}, "3": {"value": "iceberg"}}, "hl": [2, 3]}
 ]}
```

```sim delta-storyboard#iceberg
title: Iceberg compatibility (UniForm)
height: 700
caption: Turn the properties on one by one and watch the metadata/ folder appear next to _delta_log/. Note what happens to deletion vectors.
```

```docs
Read Delta tables with Iceberg clients | https://docs.databricks.com/aws/en/delta/uniform
Access Databricks tables from Iceberg clients | https://docs.databricks.com/aws/en/external-access/iceberg
```

## 🔧 Switch on Iceberg reads

```sql run
-- 1. Deletion vectors off; 2. column mapping, IcebergCompatV2 and Iceberg metadata (re-runnable)
ALTER TABLE sdpx_logistics_export SET TBLPROPERTIES ('delta.enableDeletionVectors' = 'false');

ALTER TABLE sdpx_logistics_export SET TBLPROPERTIES (
  'delta.columnMapping.mode' = 'name',
  'delta.enableIcebergCompatV2' = 'true',
  'delta.universalFormat.enabledFormats' = 'iceberg'
);
```

> If the second statement complains about deletion vectors, the table already has some: run `REORG TABLE sdpx_logistics_export APPLY (UPGRADE UNIFORM(ICEBERG_COMPAT_VERSION = 2))`, which rewrites the files without them and enables Iceberg reads. You must own the table (the pipeline ran as you, so you do). For outside engines to connect, an admin must also enable external data access on the metastore and grant `EXTERNAL USE SCHEMA`.

> **Iceberg v3** supports deletion vectors and the `VARIANT` type, so neither has to go: `'delta.enableIcebergCompatV3' = 'true'` instead of V2, on a recent runtime (see the Iceberg v3 page). Our reader is a v2 client, and a `VARIANT` column would make `IcebergCompatV2` refuse the table: that is why `sink.py` writes typed columns only.

```docs
Read Delta tables with Iceberg clients | https://docs.databricks.com/aws/en/delta/uniform
Managed tables with Apache Iceberg v3 | https://docs.databricks.com/aws/en/iceberg/iceberg-v3
Column mapping | https://docs.databricks.com/aws/en/delta/column-mapping
```

## 🔎 Find the Iceberg metadata

```sql run
-- The properties, then the "Delta Uniform Iceberg" section at the end of DESCRIBE EXTENDED
SHOW TBLPROPERTIES sdpx_logistics_export;

DESCRIBE EXTENDED sdpx_logistics_export;
-- If the Iceberg section is not there yet, conversion is still running. To force it:
-- MSCK REPAIR TABLE sdpx_logistics_export SYNC METADATA;
```

- `SHOW TBLPROPERTIES`: `delta.enableIcebergCompatV2 = true`, `delta.universalFormat.enabledFormats = iceberg`, plus `delta.columnMapping.maxColumnId`, added for you.
- `DESCRIBE EXTENDED`, section **Delta Uniform Iceberg**: the metadata location (`.../metadata/<n>-<uuid>.metadata.json`) and the converted Delta version and timestamp. That version is what an Iceberg client sees.
- The pipeline keeps appending as before; after each commit, new Iceberg metadata follows.

```docs
SHOW TBLPROPERTIES | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-show-tblproperties
REORG TABLE | https://docs.databricks.com/aws/en/sql/language-manual/delta-reorg-table
```

## ⟳ Full refresh and the sink

Bronze is protected, the fan-out tables rebuild from it. The sink is the odd one out. Step through it.

```viz timeline
{"title": "Rows in sdpx_logistics_export",
 "items": [
  {"label": "update 3", "title": "sink.py added: 94", "color": "green", "note": "Empty checkpoint: the flow reads every row of `sdpx_logistics_events`. Sink: **94**."},
  {"label": "update 4", "title": "no new events: 94", "color": "green", "note": "The checkpoint knows all 94. Nothing is appended."},
  {"label": "full refresh", "title": "188", "color": "red", "note": "`sdpx_logistics_events` is truncated and rebuilt from bronze (94 rows), and the sink flow starts over. The sink is **not** cleared: 94 more rows. Every event twice."},
  {"label": "the fix", "title": "you clean up", "color": "amber", "note": "Before a full refresh, `TRUNCATE TABLE sdpx_logistics_export` (it is your table), or make readers deduplicate on `event_id`."}
 ]}
```

```python run
# Optional, do not run unless you want to see the duplicates (3 to 5 minutes):
# run_pipeline(multiplex_id, full_refresh=True)
# spark.sql("SELECT count(*), count(DISTINCT event_id) FROM sdpx_logistics_export").show()   # 188, 94
```

> 🎯 **Exam tip:** a full refresh does **not** clean up data already written to a sink; reprocessed rows are appended again. And `drop_pipeline` (deleting the pipeline) removes its streaming tables and materialized views, but the sink table stays.

```docs
Use sinks in pipelines | https://docs.databricks.com/aws/en/ldp/ldp-sinks
Full refresh for streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
```

## ⚠️ Common mistakes

- ❌ Writing a sink in a SQL file. Sinks exist only in the Python API.
- ❌ `@dp.append_flow(target="sdpx_logistics_export")`: the target is the **sink name**, `sdpx_logistics_sink`.
- ❌ A schema-relative `tableName`. A Delta sink needs `catalog.schema.table`.
- ❌ Expectations on the sink flow. Put them on the table that feeds it.
- ❌ Writing the bronze `VARIANT` payload to a table meant for Iceberg v2 clients.
- ❌ Running a full refresh and trusting the sink count. Truncate it first.

## 🧭 Cheat sheet

| I want to… | Use |
|---|---|
| Name a Delta target | `dp.create_sink(name=, format="delta", options={"tableName": "c.s.t"})` |
| Send rows to it | `@dp.append_flow(name=, target="<sink name>")` returning a `readStream` |
| Read a pipeline parameter in Python | `spark.conf.get("catalog")` |
| Iceberg v2 reads | DVs off, then `columnMapping.mode`, `enableIcebergCompatV2`, `enabledFormats = 'iceberg'` |
| Check it | `SHOW TBLPROPERTIES t`, `DESCRIBE EXTENDED t` (Delta Uniform Iceberg) |
| Clean up later | `drop_pipeline("multiplex")`, then `DROP TABLE sdpx_logistics_export` |
