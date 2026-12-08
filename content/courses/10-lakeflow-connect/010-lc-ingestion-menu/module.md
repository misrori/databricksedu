---
title: The ingestion menu
summary: Data can enter the lakehouse in five ways. Learn which one fits a source, the difference between batch, incremental batch and streaming, and where the bronze layer ends.
icon: 🧭
level: Beginner
minutes: 15
group: Getting data in
tags: [Lakeflow Connect, Ingestion, Medallion]
kind: lesson
---
# The ingestion menu

> Your shop gets data from everywhere: order files from the web shop, sensor readings from the warehouse fridges, customer changes from the CRM database, leads from Salesforce. Before you write a single line of code, decide **how** each source should come in.

**The one idea to remember:** start from the **most managed** option that fits the source, and move towards custom code only when you must. Managed options do the hard parts for you: incremental loads, retries, schema changes and governance.

## 🔌 What Lakeflow Connect is

Lakeflow is the data engineering family of Databricks. It has three members:

| Product | Its job |
|---|---|
| **Lakeflow Connect** | get data **in**: connectors for apps, databases, files and event streams |
| **Lakeflow Spark Declarative Pipelines** | transform it (formerly Delta Live Tables) |
| **Lakeflow Jobs** | orchestrate everything (formerly Workflows) |

This course is about the first one. Whatever path the data takes, it lands in **Unity Catalog**: as tables, and as files in **volumes**. That gives you one place for permissions, lineage and auditing.

```docs
Lakeflow Connect | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/
Lakeflow Spark Declarative Pipelines | https://docs.databricks.com/aws/en/ldp/
Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/
```

## 🍽️ The five options on the menu

```viz layers
{"layers": [
 {"icon": "🏭", "title": "Managed connectors", "sub": "most managed", "color": "teal", "items": ["SaaS apps: Salesforce, Workday, ServiceNow, Google Analytics", "Databases: SQL Server, PostgreSQL, MySQL, Oracle", "You pick objects; Databricks runs the pipeline"]},
 {"icon": "📂", "title": "Standard connectors", "sub": "you write a little SQL or Python", "color": "blue", "items": ["Cloud object storage: read_files, COPY INTO, Auto Loader", "Message buses: Kafka, Kinesis, Event Hubs, Pub/Sub"]},
 {"icon": "⬆️", "title": "Upload files", "sub": "a person, a file, once", "color": "green", "items": ["Add data → create a table from a CSV or JSON", "Upload to a volume"]},
 {"icon": "🤝", "title": "Partner Connect", "sub": "a partner tool does it", "color": "purple", "items": ["Fivetran, Qlik, Informatica, Rivery…", "For sources with no native connector"]},
 {"icon": "🛠️", "title": "Custom", "sub": "most work for you", "color": "amber", "items": ["Your own API or JDBC code in a notebook", "Zerobus: push events straight into a table", "Lakehouse Federation: query in place, no copy"]}
]}
```

Two more ways to *use* data without ingesting it: **Lakehouse Federation** queries a foreign database in place, and **Open Sharing** (formerly Delta Sharing) plus **Databricks Marketplace** give you live read access to someone else's tables.

```docs
Ingestion overview | https://docs.databricks.com/aws/en/ingestion/overview
Partner Connect | https://docs.databricks.com/aws/en/partner-connect/
Lakehouse Federation | https://docs.databricks.com/aws/en/query-federation/
```

## ⏱️ Batch, incremental batch, streaming

The second question is **how often** and **how much** you read each time.

```viz compare
{"items": [
 {"icon": "📦", "title": "Batch", "sub": "read everything, every run", "color": "gray", "points": ["`CREATE TABLE AS SELECT … read_files(…)`", "`spark.read…saveAsTable`", "✅ simple, one-off or small", "❌ re-reads old files every time"]},
 {"icon": "🧮", "title": "Incremental batch", "sub": "only what is new, on a schedule", "color": "blue", "points": ["`COPY INTO`", "Auto Loader with `availableNow`", "Streaming table with `REFRESH` or a schedule", "✅ the default for most file loads"]},
 {"icon": "🌊", "title": "Streaming", "sub": "always on, seconds of latency", "color": "teal", "points": ["Auto Loader in a continuous stream", "Kafka source", "Pipeline in continuous mode", "❌ compute runs all the time"]}
]}
```

Incremental batch and streaming use the **same code**. Only the trigger differs: run until nothing is new and stop, or keep running.

> 🎯 **Exam tip:** "only new files", "skip files already loaded", "idempotent" point to `COPY INTO` or Auto Loader. A plain `CREATE TABLE AS SELECT` re-reads everything and is **not** incremental.

```docs
Standard connectors | https://docs.databricks.com/aws/en/ingestion/
Streaming tables | https://docs.databricks.com/aws/en/sql/mv-st/streaming
Trigger intervals | https://docs.databricks.com/aws/en/structured-streaming/triggers
```

## 🎮 Pick the option for a source

Choose a source, then say how often it changes and whether rows are updated or deleted. Watch which rung of the ladder lights up.

```sim ingestion-storyboard#menu
title: The ingestion menu
height: 720
caption: Try the same source with "inserts only" and with "updates and deletes". The answer for databases changes.
```

```docs
Ingestion overview | https://docs.databricks.com/aws/en/ingestion/overview
```

## 🏭 Managed connectors in one paragraph

A managed connector is a **pipeline Databricks writes for you**. You create a **connection** (the credentials, stored as a Unity Catalog object), choose the objects (tables, reports) and a target catalog and schema. The first run copies a full snapshot, then each run applies only the **changes**, including updates and deletes. The result is a set of **streaming tables**. A later lesson opens the box and shows the ingestion gateway that database connectors need.

```docs
Lakeflow Connect | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/
Managed SaaS connectors | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/saas-overview
Managed database connectors | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/cdc-overview
```

## 📂 Standard connectors: files are the big one

Most of this course is about files in **cloud object storage**, because almost every company has them: exports from other systems, partner drops, logs. Three tools read them:

| Tool | Style | Remembers what it loaded? |
|---|---|---|
| `read_files` + CTAS | batch | no |
| `COPY INTO` | incremental batch, SQL | yes, in the target table |
| Auto Loader (`cloudFiles`, or `STREAM read_files` in a streaming table) | incremental or streaming | yes, in a checkpoint |

```docs
Ingest from cloud object storage | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/
COPY INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/
```

## 🥉 Ingestion fills the bronze layer

The **medallion architecture** names three layers. Ingestion owns the first.

```viz flow
{"nodes": [
 {"icon": "📥", "title": "Sources", "sub": "apps, databases, files, events", "color": "gray"},
 {"icon": "🥉", "title": "Bronze", "sub": "raw, as received, plus lineage columns", "color": "bronze"},
 {"icon": "🥈", "title": "Silver", "sub": "clean, typed, deduplicated, joined", "color": "silver"},
 {"icon": "🥇", "title": "Gold", "sub": "aggregates for BI and ML", "color": "gold"}],
 "edges": ["Lakeflow Connect", "pipelines", "pipelines"],
 "steps": [
  {"label": "Land", "focus": [0, 1], "note": "Bronze keeps the data **as it arrived**: every row, even the odd ones. Add where it came from (`_metadata.file_name`) and when (`current_timestamp()`)."},
  {"label": "Clean", "focus": [2], "note": "Silver fixes types, removes test rows and duplicates, and joins reference data. If silver has a bug, you rebuild it from bronze."},
  {"label": "Serve", "focus": [3], "note": "Gold answers business questions: revenue per day, churn risk per customer."}
 ]}
```

Keep bronze close to the source. If you clean too early, you cannot repair a mistake later, because the original value is gone.

```docs
Medallion architecture | https://docs.databricks.com/aws/en/lakehouse/medallion
```

## 🧪 Try it: what is already in your schema

The setup cell at the top of this notebook created your schema, a volume and the course data. Have a look.

```sql run
-- Where am I, and what tables do I have?
SELECT current_catalog(), current_schema();
```

```sql run
-- The Delta tables the setup created
SHOW TABLES;
```

```python run
# The landing folders: raw files waiting to be ingested
for folder in ["orders_csv/fact_orders", "readings_json/readings", "raw/web_events", "raw/products"]:
    files = [f.name for f in dbutils.fs.ls(DA.path(folder))]
    print(f"{folder:28s} {files}")
```

Tables are already ingested data. The folders are the work of this course.

```docs
SHOW TABLES | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-show-tables
Databricks Utilities (dbutils) | https://docs.databricks.com/aws/en/dev-tools/databricks-utils
```

## ⚠️ Common mistakes

- ❌ Writing a custom JDBC notebook for a database that has a managed connector. You rebuild incremental logic, retries and schema handling yourself.
- ❌ Using a nightly full reload for a folder that only grows. Each night costs more than the last.
- ❌ Cleaning and filtering inside the ingestion step. Bronze should keep what arrived.
- ✅ Land everything in Unity Catalog: tables for data, volumes for files.

> 🎯 **Exam tip:** Lakehouse Federation **does not copy** data; it runs your query against the foreign database. If a question says "without moving the data", think Federation or sharing, not ingestion.

## 🧭 Cheat sheet

| Source | First choice |
|---|---|
| SaaS app with a connector | managed connector |
| Operational database, with updates and deletes | managed database connector (gateway + CDC) |
| Files landing in cloud storage | Auto Loader in a streaming table, or `COPY INTO` |
| Kafka or another message bus | Structured Streaming source in a pipeline |
| One CSV on your laptop | Add data / upload to a volume |
| No connector exists | Partner Connect, then custom code |
| Query without copying | Lakehouse Federation |
