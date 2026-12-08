---
title: Streaming tables, materialized views and views
summary: Learn the four kinds of datasets a pipeline can define, what each one stores and processes on an update, and how to choose between them. Write each one in SQL and in Python.
icon: 🧱
level: Intermediate
minutes: 16
group: Foundations
kind: lesson
tags: [Declarative Pipelines, Streaming tables, Materialized views, Views, Flows]
---
# Streaming tables, materialized views and views

> A pipeline is made of datasets. Picking the right kind for each one decides how much work every update does, and whether the result can drift from its source.

**The one idea to remember:** a **streaming table** appends each new input row **once**; a **materialized view** always holds the **current result** of its query; a **view** stores nothing.

## 🧱 Four kinds of datasets

```viz compare
{"items": [
 {"icon": "⚡", "title": "Streaming table", "sub": "CREATE OR REFRESH STREAMING TABLE", "color": "blue",
  "points": ["stores rows (a Delta table)", "reads only new input: each row once", "source read with STREAM", "for ingestion and append-only steps"]},
 {"icon": "🧮", "title": "Materialized view", "sub": "CREATE OR REFRESH MATERIALIZED VIEW", "color": "purple",
  "points": ["stores the query result", "result = query over all input", "refreshed incrementally when possible", "for joins, aggregates, gold"]},
 {"icon": "👁️", "title": "View", "sub": "CREATE VIEW", "color": "teal",
  "points": ["stores nothing", "published in Unity Catalog", "runs its query when read", "a reusable, governed query"]},
 {"icon": "👻", "title": "Temporary view", "sub": "CREATE TEMPORARY VIEW", "color": "gray",
  "points": ["stores nothing", "exists only inside the pipeline", "not in Unity Catalog", "a helper step between datasets"]}
 ]}
```

All four can be read by other datasets of the same pipeline. Streaming tables and materialized views are also real tables in Unity Catalog that anyone with `SELECT` can query.

```docs
Pipeline concepts | https://docs.databricks.com/aws/en/ldp/concepts/
Tables and views in Databricks | https://docs.databricks.com/aws/en/data-engineering/tables-views
```

## ⚡ Streaming tables: each input row once

A streaming table is fed by a **stream**. The pipeline keeps a checkpoint for it, so an update reads only what arrived since the last one.

```viz code
title: pipelines/retail/bronze.sql (first statement)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdp_orders_bronze
  COMMENT 'Raw order events, appended as new files land'
  TBLPROPERTIES ('quality' = 'bronze')
AS SELECT
  *,
  _metadata.file_name AS source_file,
  current_timestamp() AS ingested_at
FROM STREAM read_files('${source}/retail/fact_orders', format => 'json');
---
1 | STREAMING TABLE | A table that is appended to. `OR REFRESH` means: create it the first time, update it afterwards.
2-3 | COMMENT, TBLPROPERTIES | Optional. They go **before** `AS`. `quality` is just a label we choose.
6 | _metadata | A hidden column of file sources: which file each row came from.
8 | STREAM read_files | `STREAM` makes the source a stream. On files this is Auto Loader: each file is read once.
```

Inside the pipeline, a streaming table reads another dataset with `STREAM(name)`: `FROM STREAM(sdp_orders_bronze)` reads only the bronze rows silver has not seen yet.

```docs
Streaming tables | https://docs.databricks.com/aws/en/ldp/concepts/streaming-tables
CREATE STREAMING TABLE (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-streaming-table
```

## 🧮 Materialized views: always the current answer

A materialized view stores the result of its query and, at every update, brings it up to date with **all** of its input. If an order is corrected in silver, the gold totals change too.

```sql
CREATE OR REFRESH MATERIALIZED VIEW sdp_daily_revenue AS
SELECT order_date, category, count(*) AS orders, round(sum(amount), 2) AS revenue
FROM completed_orders                 -- no STREAM: a materialized view reads the whole input
GROUP BY order_date, category;
```

- On serverless the engine refreshes it **incrementally** when it can work out the change from the input changes, and recomputes it fully when that is cheaper or required.
- Either way the result is the same: the query over all input.
- Use them for aggregates, joins, and small reference data that is replaced rather than appended (our product list).

```docs
Materialized views | https://docs.databricks.com/aws/en/ldp/concepts/materialized-views
CREATE MATERIALIZED VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-materialized-view
Incremental refresh for materialized views | https://docs.databricks.com/aws/en/ldp/incremental-refresh
```

## 👁️ Views and temporary views

```sql
-- Only inside this pipeline: a named helper step. Not stored, not in Unity Catalog.
CREATE TEMPORARY VIEW completed_orders AS
SELECT * FROM sdp_orders_silver WHERE status = 'COMPLETED';

-- Published to Unity Catalog: other users can query it. Not stored either.
CREATE VIEW sdp_open_orders AS
SELECT * FROM sdp_orders_silver WHERE status = 'OPEN';
```

A view runs its query every time it is read, so it costs nothing to keep but something on every read. A published view cannot be the streaming source of another dataset.

```docs
CREATE VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-view
CREATE TEMPORARY VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-temporary-view
```

## 🎮 Streaming table or materialized view?

Run both kinds on the same input, then change an old row and see who notices.

```sim pipelines-storyboard#stmv
title: Streaming table vs materialized view
height: 640
caption: The streaming table never revisits rows it has processed. The materialized view always reflects its whole input.
```

> 🎯 **Exam tip:** a streaming table does **not** pick up updates or deletes of rows it has already read: its source must be append-only. If the source rows change, use a materialized view, or AUTO CDC for a change feed.

## 🧭 Which one when?

| Situation | Choose |
|---|---|
| New files or events keep arriving | Streaming table |
| Each new row is cleaned and appended | Streaming table |
| An aggregate, a join of two big tables | Materialized view |
| A small list that is replaced, not appended | Materialized view |
| A helper step nobody else needs | Temporary view |
| A governed query for other users, no storage | View |

```sim lakeflow-storyboard#datasets
title: Pick the dataset type
height: 620
caption: Step through what an update reads for each kind of dataset.
```

## 🔁 Behind each dataset: a flow

Every streaming table and materialized view is filled by a **flow**: a query plus a target. Usually the flow is implicit: `CREATE ... AS SELECT` defines the table and its one flow together. You write flows yourself when one table has several sources (`CREATE FLOW ... INSERT INTO`) or for AUTO CDC (`CREATE FLOW ... AS AUTO CDC INTO`). The next lesson is about flows.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/concepts/flows
CREATE FLOW | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
```

## 🐍 The same datasets in Python

```python
from pyspark import pipelines as dp            # older code: import dlt, @dlt.table

@dp.table(comment="Raw orders")                # a streaming table: the function returns a streaming DataFrame
def sdp_py_orders_bronze():
    return (spark.readStream.format("cloudFiles").option("cloudFiles.format", "json")
            .load(spark.conf.get("source") + "/retail/fact_orders"))

@dp.materialized_view                          # a materialized view: a batch DataFrame
def sdp_py_products():
    return spark.read.format("json").load(spark.conf.get("source") + "/retail/dim_product")

@dp.temporary_view                             # pipeline-only helper
def completed_orders():
    return spark.read.table("sdp_py_orders_silver").where("status = 'COMPLETED'")
```

The dataset name is the function name unless you pass `name=`. The complete Python version of the course pipeline is in `pipelines/retail_python/orders.py`.

```docs
Pipelines Python language reference | https://docs.databricks.com/aws/en/ldp/developer/python-ref
@table decorator | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-table
@temporary_view decorator | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-view
```

## 🧪 Try it: look at the inputs

No pipeline runs in this lesson. Look at the inputs the datasets will read: the order files grow, the product file is a small list that is replaced.

```python run
# Orders: a folder that grows. Products: one small file.
for folder in ["retail/fact_orders", "retail/dim_product", "retail/dim_customer"]:
    files = dbutils.fs.ls(f"{VOLUME_PATH}/{folder}")
    print(f"{folder:22} {len(files)} file(s): {', '.join(f.name for f in files)}")
```

```python run
# A first look at the raw orders: the columns bronze will keep
display(spark.sql(f"SELECT * FROM read_files('{VOLUME_PATH}/retail/fact_orders', format => 'json') LIMIT 5"))
```

> Streaming tables and materialized views are defined in pipelines (or in Databricks SQL), not created from a notebook cell. So the dataset code in this lesson is display-only. The next demo creates and runs the pipeline.

## ⚠️ Common mistakes

- ❌ `FROM sdp_orders_bronze` in a streaming table. Without `STREAM` the query is a batch read, and a streaming table needs a streaming source.
- ❌ `FROM STREAM(...)` in a materialized view. Materialized views read their input as a whole.
- ❌ A streaming table on top of a source whose rows are updated in place. It only sees appends.
- ✅ Streaming tables for bronze and silver, materialized views for gold.

## 🧭 Cheat sheet

| Dataset | SQL | Python |
|---|---|---|
| Streaming table | `CREATE OR REFRESH STREAMING TABLE t AS SELECT ... FROM STREAM(src)` | `@dp.table` + `spark.readStream` |
| Materialized view | `CREATE OR REFRESH MATERIALIZED VIEW t AS SELECT ... FROM src` | `@dp.materialized_view` + `spark.read` |
| View (in UC) | `CREATE VIEW v AS SELECT ...` | (write it in SQL) |
| Temporary view | `CREATE TEMPORARY VIEW v AS SELECT ...` | `@dp.temporary_view` |
| Files as a stream | `STREAM read_files('path', format => 'json')` | `spark.readStream.format("cloudFiles")` |
