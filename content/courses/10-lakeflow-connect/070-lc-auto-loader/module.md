---
title: "Auto Loader: streaming tables and cloudFiles"
summary: Auto Loader finds new files and loads each one exactly once, at any scale. Write it as a streaming table in SQL or as a cloudFiles stream in Python, and look inside the checkpoint that remembers what was loaded.
icon: 🌀
level: Beginner
minutes: 20
group: Incremental ingestion
tags: [Auto Loader, Streaming tables, cloudFiles, Checkpoint]
kind: lesson
---
# Auto Loader: streaming tables and cloudFiles

> The warehouse fridges send a JSON file of sensor readings every few minutes. Thousands of files a day, forever. You need each file loaded **once**, quickly, without listing a huge folder over and over.

**The one idea to remember:** Auto Loader is a **streaming source for files**. It discovers new files, loads them, and records them in a **checkpoint**. In SQL you write it as `STREAM read_files(...)` inside a **streaming table**; in Python as `spark.readStream.format("cloudFiles")`.

## 🌀 What Auto Loader adds over COPY INTO

| | COPY INTO | Auto Loader |
|---|---|---|
| Memory of loaded files | in the target table | in a **checkpoint** (RocksDB key-value store) |
| Finding new files | lists the folder | directory listing, or **file events** (no listing) |
| Scale | thousands of files | millions per hour, backfills of billions |
| Schema | `mergeSchema` | inference, hints, evolution modes, rescue |
| Runs as | a SQL command | a stream: `availableNow` (batch) or continuous |

```docs
Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/
Auto Loader file detection modes | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/file-detection-modes
```

## 🧾 In SQL: a streaming table

```sql
CREATE OR REFRESH STREAMING TABLE lc_readings_st
SCHEDULE EVERY 1 HOUR                                    -- optional
AS SELECT *,
          _metadata.file_path AS source_file,
          current_timestamp() AS ingested_at
FROM STREAM read_files('/Volumes/main/dbxedu_connect/landing/readings_json/readings',
                       format => 'json',
                       schemaHints => 'event_ts TIMESTAMP, ingest_ts TIMESTAMP');
```

- `STREAM` makes `read_files` incremental: that **is** Auto Loader.
- Databricks creates and runs a small serverless **pipeline** for the table; you never manage the checkpoint.
- `REFRESH STREAMING TABLE lc_readings_st` loads what is new; the schedule does it for you.
- The path must be a literal: no variables inside a streaming table definition.

```docs
Streaming tables | https://docs.databricks.com/aws/en/sql/mv-st/streaming
CREATE STREAMING TABLE | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-streaming-table
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🖥️ Try the SQL version in the SQL editor

Streaming tables are created from the **SQL editor** on a SQL warehouse (or inside a pipeline), not from this Python notebook. This cell prints the statement with your own path, ready to paste.

```python run
# Print the streaming table statement for your schema, to run in the SQL editor
print(f"""USE CATALOG {CATALOG};
USE SCHEMA {SCHEMA};

CREATE OR REFRESH STREAMING TABLE lc_readings_st
AS SELECT *, _metadata.file_path AS source_file, current_timestamp() AS ingested_at
FROM STREAM read_files('{DA.path("readings_json", "readings")}',
                       format => 'json',
                       schemaHints => 'event_ts TIMESTAMP, ingest_ts TIMESTAMP');

SELECT count(*) FROM lc_readings_st;
DESCRIBE HISTORY lc_readings_st;          -- STREAMING UPDATE commits
REFRESH STREAMING TABLE lc_readings_st;   -- after DA.land("readings_json")
-- DROP TABLE lc_readings_st;             -- clean up""")
```

> 🎯 **Exam tip:** `CREATE OR REFRESH STREAMING TABLE ... FROM STREAM read_files(...)` is the recommended way to ingest files in Databricks SQL, and the recommended replacement for `COPY INTO`. Without the `STREAM` keyword you get a batch read.

```docs
SQL editor | https://docs.databricks.com/aws/en/sql/user/sql-editor/
Streaming tables | https://docs.databricks.com/aws/en/sql/mv-st/streaming
```

## 🐍 In Python: the cloudFiles source

```python
(spark.readStream
    .format("cloudFiles")                                  # Auto Loader
    .option("cloudFiles.format", "json")                   # the file format
    .option("cloudFiles.schemaLocation", "<schema dir>")   # where the inferred schema is kept
    .load("<landing dir>")
 .writeStream
    .option("checkpointLocation", "<checkpoint dir>")      # which files and batches are done
    .trigger(availableNow=True)                            # load what is new, then stop
    .toTable("lc_readings_bronze"))
```

Two folders to remember: **schemaLocation** (the schema and its versions) and **checkpointLocation** (progress). They may be the same folder. One stream, one checkpoint: never share it.

```docs
Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/
Auto Loader options | https://docs.databricks.com/aws/en/spark/api-options
```

## 🧪 Try it: start clean

```python run
# A clean start: no table, no checkpoint
import shutil
checkpoint = DA.checkpoint("lc_readings")
shutil.rmtree(checkpoint, ignore_errors=True)
spark.sql("DROP TABLE IF EXISTS lc_readings_bronze")
source = DA.path("readings_json", "readings")
display(dbutils.fs.ls(source))
```

```docs
Structured Streaming checkpoints | https://docs.databricks.com/aws/en/structured-streaming/checkpoints
```

## ▶️ Run the stream

```python run
# Auto Loader: load all new files, then stop
from pyspark.sql import functions as F

def load_readings():
    q = (spark.readStream
            .format("cloudFiles")
            .option("cloudFiles.format", "json")
            .option("cloudFiles.schemaLocation", checkpoint)
            .option("cloudFiles.schemaHints", "event_ts TIMESTAMP, ingest_ts TIMESTAMP")
            .load(source)
            .select("*",
                    F.col("_metadata.file_name").alias("source_file"),
                    F.current_timestamp().alias("ingested_at"))
         .writeStream
            .option("checkpointLocation", checkpoint)
            .trigger(availableNow=True)
            .toTable("lc_readings_bronze"))
    q.awaitTermination()
    display(spark.sql("SELECT source_file, count(*) AS row_count FROM lc_readings_bronze GROUP BY ALL ORDER BY 1"))

load_readings()
```

5,000 rows per file. The schema has a `_rescued_data` column you did not ask for: Auto Loader adds it whenever it infers.

```docs
Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/
Trigger intervals | https://docs.databricks.com/aws/en/structured-streaming/triggers
```

## 🔁 New file, same code

```python run
# The fridges send another file; run exactly the same stream again
DA.land("readings_json")
load_readings()
```

Only the new file was read. Run `load_readings()` a third time: no new rows, nothing read.

```docs
Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/
```

## 🔬 Inside the checkpoint

```python run
# The checkpoint and the schema location are plain folders in your volume
import os
for root, dirs, files in os.walk(checkpoint):
    depth = root[len(checkpoint):].count(os.sep)
    if depth <= 2:
        print("  " * depth + os.path.basename(root) + "/", sorted(files)[:4])
```

| Folder | What it holds |
|---|---|
| `offsets/N` | what batch N planned to read |
| `commits/N` | batch N is finished |
| `sources/0/rocksdb` | every file name already seen |
| `_schemas/0` | the inferred schema (version 0) |

A crash between `offsets/N` and `commits/N` means batch N is redone, and the Delta sink makes sure its rows are not written twice. Delete the checkpoint and the stream forgets everything: it loads every file again.

```sim streaming-storyboard#micro
title: Micro-batches and the checkpoint
height: 680
caption: The same mechanism inside every Structured Streaming query, Auto Loader included.
```

```docs
Structured Streaming checkpoints | https://docs.databricks.com/aws/en/structured-streaming/checkpoints
Structured Streaming concepts | https://docs.databricks.com/aws/en/structured-streaming/concepts
```

## 🔎 How Auto Loader finds new files

| Mode | How | When |
|---|---|---|
| Directory listing (default) | lists the input path, compares with RocksDB | simple; cost grows with the folder |
| File notifications | cloud events go to a queue | very large folders (`cloudFiles.useNotifications`) |
| Managed file events | events set up once on the Unity Catalog external location | recommended where available |

```docs
Auto Loader file detection modes | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/file-detection-modes
Directory listing mode | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/directory-listing-mode
File notification mode | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/file-notification-mode
```

## ⏱️ Triggers

| Trigger | Behaviour |
|---|---|
| `availableNow=True` | everything new, in batches, then stop: incremental batch |
| `processingTime="1 minute"` | a micro-batch every minute, forever (not on serverless) |
| none | the next micro-batch starts as soon as the previous one ends |

On serverless compute use `availableNow` and schedule the notebook with a job, or use a pipeline in continuous mode.

> 🎯 **Exam tip:** `cloudFiles.format` (not `format`) sets the file format, `cloudFiles.schemaLocation` keeps the schema, `checkpointLocation` belongs to `writeStream`. `trigger(once=True)` is the old form of `availableNow`.

```docs
Trigger intervals | https://docs.databricks.com/aws/en/structured-streaming/triggers
```

## ⚠️ Common mistakes

- ❌ Deleting the checkpoint to "fix" something: every file is loaded again.
- ❌ Two streams writing with one checkpoint.
- ❌ Putting the checkpoint inside the landing folder: it would be read as data. Keep it in its own folder.
- ✅ Lineage columns from `_metadata`, exactly as in batch.

## 🧭 Cheat sheet

| I want to… | Write |
|---|---|
| Auto Loader in SQL | `CREATE OR REFRESH STREAMING TABLE t AS SELECT * FROM STREAM read_files(...)` |
| Load new files now | `REFRESH STREAMING TABLE t` |
| Auto Loader in Python | `spark.readStream.format("cloudFiles").option("cloudFiles.format", "json")` |
| Keep the schema | `.option("cloudFiles.schemaLocation", dir)` |
| Keep progress | `.writeStream.option("checkpointLocation", dir)` |
| Run like a batch | `.trigger(availableNow=True)` |
