---
title: Why declarative pipelines?
summary: See where Lakeflow Spark Declarative Pipelines fit among the data engineering tools of Databricks, what a hand-built pipeline makes you own, and how a medallion pipeline processes only new data on every run.
icon: 🧭
level: Intermediate
minutes: 14
group: Foundations
kind: lesson
tags: [Lakeflow, Declarative Pipelines, Medallion architecture, Incremental processing]
---
# Why declarative pipelines?

> An online shop sends its orders as JSON files, a few thousand at a time. Analysts want clean orders and daily revenue, always up to date. This course builds that pipeline, and this lesson explains why we build it declaratively.

**The one idea to remember:** in a declarative pipeline you describe **what each table should contain**. The pipeline works out the order, remembers what it already processed, retries failures and counts bad rows.

## 🗺️ Data engineering on Databricks

Every layer below builds on the one under it. This course lives in the top layer.

```viz layers
{"layers": [
 {"icon": "🌊", "title": "Lakeflow", "sub": "the data engineering family", "color": "teal", "items": ["Connect: get data in", "Spark Declarative Pipelines: transform it", "Jobs: orchestrate everything"]},
 {"icon": "⚙️", "title": "Apache Spark and Structured Streaming", "sub": "the engine that runs batch and streaming queries", "color": "blue"},
 {"icon": "🛡️", "title": "Unity Catalog", "sub": "governance", "color": "purple", "items": ["access control", "lineage", "audit", "discovery"]},
 {"icon": "🗄️", "title": "Delta Lake on cloud storage", "sub": "open table format: Parquet files plus a transaction log", "color": "navy"}
]}
```

Lakeflow Spark Declarative Pipelines (we say **SDP** or "the pipeline") turn raw data into clean tables. The tables they create are ordinary Delta tables in Unity Catalog: anyone with access can query them.

```docs
Data engineering with Databricks | https://docs.databricks.com/aws/en/data-engineering/
Lakeflow Spark Declarative Pipelines | https://docs.databricks.com/aws/en/ldp/
```

## 🧩 Three products, three jobs

Lakeflow has three members. Click the scenarios in the simulator: the product that handles each one lights up.

```sim lakeflow-storyboard#family
title: Who does what in Lakeflow?
height: 640
caption: Connect ingests, Spark Declarative Pipelines transform, Jobs orchestrate. They nest - a job can run a pipeline.
```

> 🎯 **Exam tip:** the exam likes "which tool for this scenario" questions. Ingest from a SaaS app or a database: **Lakeflow Connect**. Clean and transform with quality rules: **Spark Declarative Pipelines**. Run a notebook, then a pipeline, then refresh a dashboard every night: **Lakeflow Jobs**.

```docs
Lakeflow Connect | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/
Lakeflow Spark Declarative Pipelines | https://docs.databricks.com/aws/en/ldp/
Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/
```

## 🔧 What a hand-built pipeline makes you own

You can build bronze, silver and gold with notebooks and a job. It works, but then all of this is yours:

- the **order** of the steps, and keeping it right when a table is added
- one **checkpoint** folder per stream, and remembering which files were read
- **retries** and restarts after a failure
- **data quality** checks and the counters for bad rows
- a separate code path for **batch** and for **streaming**
- **monitoring**: what ran, how many rows, how long

```viz compare
{"title": "The same three tables, two ways",
 "items": [
  {"icon": "📓", "title": "Notebooks + a job", "sub": "imperative: you write the steps", "color": "red",
   "points": ["❌ you order the tasks", "❌ you manage checkpoints", "❌ you count bad rows", "✅ full control over every step"]},
  {"icon": "🌊", "title": "A declarative pipeline", "sub": "you write the tables", "color": "green",
   "points": ["✅ order from table references", "✅ checkpoints managed per flow", "✅ expectations with metrics", "✅ retries, lineage, event log"]}
 ]}
```

```docs
Procedural vs. declarative data processing | https://docs.databricks.com/aws/en/data-engineering/procedural-vs-declarative
```

## ⚖️ Steps or declarations?

Flip the switch and count who is responsible for each task.

```sim lakeflow-storyboard#declarative
title: Imperative or declarative?
height: 600
caption: The transformation logic is the only thing you still write in both versions.
```

## 🥉🥈🥇 The medallion architecture

Most pipelines move data through three layers. The names are a convention, not a product feature, but the exam and every Databricks course use them.

```viz flow
{"title": "Our shop pipeline",
 "nodes": [
  {"icon": "📂", "title": "Raw files", "sub": "JSON in a volume", "color": "gray"},
  {"icon": "🥉", "title": "Bronze", "sub": "sdp_orders_bronze", "color": "bronze", "items": ["as it arrived", "+ source_file, ingested_at"]},
  {"icon": "🥈", "title": "Silver", "sub": "sdp_orders_silver", "color": "silver", "items": ["typed, filtered", "quality rules", "+ product price"]},
  {"icon": "🥇", "title": "Gold", "sub": "sdp_daily_revenue", "color": "gold", "items": ["aggregated", "ready for BI and ML"]}
 ],
 "edges": ["new files only", "new rows only", "always correct"],
 "steps": [
  {"label": "Bronze", "focus": [0, 1], "note": "Keep the raw data as it arrived, plus where it came from. If silver logic is wrong, you can rebuild silver from bronze."},
  {"label": "Silver", "focus": [1, 2], "note": "Cast types, drop test orders, enforce quality rules, enrich with reference data. One clean row per order."},
  {"label": "Gold", "focus": [2, 3], "note": "Business answers: revenue per day and category, per region. Small, aggregated, fast to query."}
 ]}
```

```docs
Medallion lakehouse architecture | https://docs.databricks.com/aws/en/lakehouse/medallion
```

## ➕ Incremental: only what is new

The real win is that every run does only the necessary work. Step through two runs of our pipeline.

```viz flow
{"title": "Two runs of the same pipeline",
 "nodes": [
  {"icon": "📄", "title": "part_0001.json", "sub": "5,000 orders", "color": "gray"},
  {"icon": "📄", "title": "part_0002.json", "sub": "5,000 orders", "color": "gray"},
  {"icon": "📄", "title": "part_0003.json", "sub": "lands later", "color": "amber"},
  {"icon": "🥉", "title": "Bronze", "sub": "streaming table", "color": "bronze"},
  {"icon": "🥇", "title": "Gold", "sub": "materialized view", "color": "gold"}
 ],
 "steps": [
  {"label": "Run 1", "focus": [0, 1, 3, 4], "note": "Bronze reads both files (10,000 rows) and records them in its checkpoint. Gold is computed from silver."},
  {"label": "Run 2, no new file", "focus": [3], "note": "The checkpoint already lists both files. Bronze reads **0 rows**. Nothing to do."},
  {"label": "Run 3, one new file", "focus": [2, 3, 4], "note": "Bronze reads only part_0003.json (5,000 rows). Silver reads only those new bronze rows. Gold is refreshed, incrementally when the engine finds that cheaper."}
 ]}
```

> 🎯 **Exam tip:** "a table that must process each new input row **exactly once**, appending to the result" is a **streaming table**. "A table whose result must always match its query, for example an aggregate" is a **materialized view**.

```docs
How do pipelines refresh? | https://docs.databricks.com/aws/en/ldp/concepts/refresh
Incremental refresh for materialized views | https://docs.databricks.com/aws/en/ldp/incremental-refresh
```

## 🧪 Try it: what a plain batch job re-reads

The setup cell at the top of this notebook created the raw files. Count the orders in each file: this is what the pipeline will ingest.

```python run
# The raw order files and how many orders each holds
display(spark.sql(f"""
  SELECT _metadata.file_name AS file, count(*) AS orders, min(order_id) AS first_id, max(order_id) AS last_id
  FROM read_files('{VOLUME_PATH}/retail/fact_orders', format => 'json')
  GROUP BY ALL ORDER BY file"""))
```

A plain `CREATE OR REPLACE TABLE ... AS SELECT ... FROM read_files(...)` re-reads **every** file on every run. Run it twice and both runs read 10,000 rows.

```python run
# A batch table: every run re-reads all files
spark.sql(f"""
  CREATE OR REPLACE TABLE sdp_batch_orders AS
  SELECT *, _metadata.file_name AS source_file
  FROM read_files('{VOLUME_PATH}/retail/fact_orders', format => 'json')""")
display(spark.sql("DESCRIBE HISTORY sdp_batch_orders").selectExpr("version", "operation", "operationMetrics['numOutputRows'] AS output_rows"))
```

> Run the cell again: a new version appears and `numOutputRows` is 10,000 again. With 1,000 files it would still re-read all of them. A streaming table in a pipeline reads each file once.

```docs
read_files function | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
Work with table history | https://docs.databricks.com/aws/en/tables/history
```

## 📜 Old names you will still meet

- The product was called **Delta Live Tables** (DLT), then Lakeflow Declarative Pipelines. Today it is **Lakeflow Spark Declarative Pipelines**, and the engine is open source as **Apache Spark Declarative Pipelines**.
- Old SQL used `CREATE LIVE TABLE` and `CREATE STREAMING LIVE TABLE`. They still run. New code uses `CREATE OR REFRESH MATERIALIZED VIEW` and `CREATE OR REFRESH STREAMING TABLE`.
- Python moved from `import dlt` to `from pyspark import pipelines as dp`.

```docs
What happened to Delta Live Tables? | https://docs.databricks.com/aws/en/ldp/concepts/where-is-dlt
```

## ⚠️ Common mistakes

- ❌ Thinking a pipeline is a notebook you run cell by cell. It is a set of files that the pipeline reads as a whole.
- ❌ Putting the execution order into file names. The order comes from table references.
- ❌ Using a materialized view for raw ingestion of a growing file folder. A streaming table reads each file once.
- ✅ Keep bronze raw, put rules in silver, aggregate in gold.

## 🧭 Cheat sheet

| Need | Answer |
|---|---|
| Get data in from apps, databases, files | Lakeflow Connect |
| Transform with quality rules, incrementally | Spark Declarative Pipelines |
| Run tasks in order, on a schedule | Lakeflow Jobs |
| Raw, as it arrived | bronze streaming table |
| Aggregates that are always correct | gold materialized view |

```sql
-- Clean-up of this lesson (optional)
-- DROP TABLE IF EXISTS sdp_batch_orders;
```
