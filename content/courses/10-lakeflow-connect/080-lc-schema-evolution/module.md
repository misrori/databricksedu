---
title: "Schema evolution in Auto Loader"
summary: Sources change their columns without asking. Learn how Auto Loader infers a schema, keeps it in the schema location, and what each schemaEvolutionMode does when a new column arrives, then watch a stream fail on purpose and recover.
icon: 🧬
level: Beginner
minutes: 20
group: Incremental ingestion
tags: [Auto Loader, Schema evolution, schemaEvolutionMode, _rescued_data]
kind: demo
---
# Schema evolution in Auto Loader

> On 5 November the web shop team ships a coupon feature. From now on every order file has an extra column, `coupon`. Nobody told you. Your Auto Loader stream finds out at the next run.

**The one idea to remember:** Auto Loader keeps the schema it inferred in the **schema location**. When a file brings a new column, the default mode `addNewColumns` **stops the stream once on purpose**, saves a new schema version, and loads the column after a restart. Other modes rescue, ignore or refuse the column.

## 🔍 How Auto Loader infers a schema

| Step | What happens |
|---|---|
| First run | samples the first files (up to 50 GB or 1,000 files) |
| Types | CSV and JSON columns are **STRING** unless `cloudFiles.inferColumnTypes` is `true` |
| Hints | `cloudFiles.schemaHints` pins the types you know |
| Saved | the schema goes to `<schemaLocation>/_schemas/0` |
| Later runs | read the saved schema; no new inference |

The saved schema is what makes the stream stable: a file with odd values tomorrow does not change today's types.

> 🎯 **Exam tip:** in the Python `cloudFiles` source, CSV and JSON columns come in as **STRING** by default. `read_files` in SQL infers types by default. Questions about "all columns are strings" point to `cloudFiles.inferColumnTypes`.

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
Auto Loader options | https://docs.databricks.com/aws/en/spark/api-options
```

## 🧬 The four evolution modes

```viz compare
{"title": "cloudFiles.schemaEvolutionMode, when a new column appears",
 "items": [
  {"icon": "➕", "title": "addNewColumns", "sub": "default without a schema", "color": "green", "points": ["stream fails once", "new schema version saved", "✅ after a restart the column is loaded", "older rows: NULL"]},
  {"icon": "🛟", "title": "rescue", "sub": "schema never changes", "color": "teal", "points": ["stream keeps running", "new column's values go to `_rescued_data`", "✅ nothing lost, nothing breaks"]},
  {"icon": "⛔", "title": "failOnNewColumns", "sub": "a human decides", "color": "red", "points": ["stream fails on every run", "until you change the schema or remove the file", "❌ needs someone to act"]},
  {"icon": "🙈", "title": "none", "sub": "default with a full schema", "color": "gray", "points": ["stream keeps running", "new column ignored", "❌ values dropped silently"]}
 ]}
```

A **type** mismatch (`"n/a"` in a DOUBLE) never adds a column, in any mode: the value goes to `_rescued_data`. Newer runtimes also have `addNewColumnsWithTypeWidening`, which additionally widens types such as INT to BIGINT; check that your runtime supports it before you rely on it.

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## 🎮 Make a stream fail on purpose

Pick a mode, land a normal file, run, then land a file with a new column and run again. Restart. Watch `_schemas/` and the table.

```sim ingestion-storyboard#evolve
title: Schema evolution modes
height: 760
caption: In addNewColumns the failure is the feature: it stops before writing rows with a schema the table does not know.
```

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## 🔁 Why "fail, then restart"?

```viz flow
{"nodes": [
 {"icon": "📄", "title": "New file", "sub": "has a coupon column", "color": "gray"},
 {"icon": "🛑", "title": "Stream stops", "sub": "UnknownFieldException", "color": "red"},
 {"icon": "🧬", "title": "_schemas/1", "sub": "schema + coupon", "color": "purple"},
 {"icon": "▶️", "title": "Restart", "sub": "same code", "color": "green"},
 {"icon": "🥉", "title": "Bronze", "sub": "coupon column added", "color": "bronze"}],
 "steps": [
  {"label": "Detect", "focus": [0, 1], "note": "The micro-batch sees a column that is not in the saved schema. It stops **before** writing anything, so the table never holds rows with a half-known schema."},
  {"label": "Save", "focus": [2], "note": "Before stopping, Auto Loader merges the new column into the schema and writes the next version to the schema location."},
  {"label": "Restart", "focus": [3, 4], "note": "The restarted stream reads the new schema, adds `coupon` to the Delta table (with `mergeSchema` on the writer) and loads the file. Jobs with retries and Lakeflow pipelines restart on their own."}
 ]}
```

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
Production considerations for Structured Streaming | https://docs.databricks.com/aws/en/structured-streaming/production
```

## 🧪 Try it: a clean landing folder

The demo uses its own folder `lc_evolve/`, starting with one ordinary order file.

```python run
# A fresh landing folder with one order file, no table, no checkpoint
import shutil, os
src = DA.path("lc_evolve")
checkpoint = DA.checkpoint("lc_evolve")
for p in (src, checkpoint):
    shutil.rmtree(p, ignore_errors=True)
os.makedirs(src)
shutil.copy(DA.path("orders_csv", "fact_orders", "part_0001.csv"), src)
spark.sql("DROP TABLE IF EXISTS lc_orders_evolve")
print(os.listdir(src))
```

## ▶️ The stream, in default mode

```python run
# Auto Loader on CSV with inferred types; returns instead of raising when the stream stops
from pyspark.sql import functions as F

def load_orders(mode="addNewColumns"):
    q = (spark.readStream.format("cloudFiles")
            .option("cloudFiles.format", "csv")
            .option("header", "true")
            .option("cloudFiles.inferColumnTypes", "true")
            .option("cloudFiles.schemaHints", "order_date DATE")
            .option("cloudFiles.schemaLocation", checkpoint)
            .option("cloudFiles.schemaEvolutionMode", mode)
            .load(src)
            .withColumn("source_file", F.col("_metadata.file_name"))
         .writeStream
            .option("checkpointLocation", checkpoint)
            .option("mergeSchema", "true")          # let the Delta table take new columns
            .trigger(availableNow=True)
            .toTable("lc_orders_evolve"))
    try:
        q.awaitTermination()
        print("✅ finished:", spark.table("lc_orders_evolve").count(), "rows")
    except Exception as e:
        print("🛑 stream stopped:", str(e).splitlines()[0][:300])

load_orders()
```

20,000 rows. The table has the seven order columns, `_rescued_data` and `source_file`.

```docs
Auto Loader options | https://docs.databricks.com/aws/en/spark/api-options
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## 🎟️ The coupon file arrives

```python run
# The web shop starts sending a coupon column
shutil.copy(DA.path("raw", "orders_extra", "orders_with_coupon.csv"), src)
load_orders()
print(sorted(os.listdir(checkpoint + "/_schemas")))
```

The stream stopped with an error about a new field, and `_schemas/` now holds two versions: `0` and `1`. No coupon row was written yet.

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## ♻️ Restart: the same code

```python run
# Run exactly the same stream again
load_orders()
display(spark.sql("""SELECT order_id, status, coupon, source_file
                     FROM lc_orders_evolve WHERE order_id >= 900000 OR coupon IS NOT NULL"""))
```

3 rows with the new column, `coupon` is NULL for 900002 (an empty value) and for all 20,000 older rows. In production a job with a retry, or a pipeline, does this restart for you.

> 🎯 **Exam tip:** "the stream failed after a new column appeared; what should you do?" In `addNewColumns` mode: **restart it** (or let the job retry). Do not delete the checkpoint, and do not change the code.

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
Update Delta table schema | https://docs.databricks.com/aws/en/tables/update-schema
```

## Exercise 1: rescue instead of evolve

Repeat the demo with `schemaEvolutionMode = rescue` in a new folder `lc_evolve_r/` and a new checkpoint. Predict: does the stream stop? Where does `AUTUMN10` end up?

```python todo
# TODO 1: fresh folder lc_evolve_r/ with part_0001.csv, checkpoint DA.checkpoint("lc_evolve_r"), drop lc_orders_rescue
# TODO 2: an Auto Loader stream like load_orders, with mode "rescue", into lc_orders_rescue
# TODO 3: copy orders_with_coupon.csv, run again, then look at _rescued_data for order_id >= 900000
```

```python solution
import shutil, os
from pyspark.sql import functions as F
src_r, ckpt_r = DA.path("lc_evolve_r"), DA.checkpoint("lc_evolve_r")
for p in (src_r, ckpt_r):
    shutil.rmtree(p, ignore_errors=True)
os.makedirs(src_r)
shutil.copy(DA.path("orders_csv", "fact_orders", "part_0001.csv"), src_r)
spark.sql("DROP TABLE IF EXISTS lc_orders_rescue")

def load_rescue():
    (spark.readStream.format("cloudFiles")
        .option("cloudFiles.format", "csv").option("header", "true")
        .option("cloudFiles.inferColumnTypes", "true")
        .option("cloudFiles.schemaLocation", ckpt_r)
        .option("cloudFiles.schemaEvolutionMode", "rescue")
        .load(src_r)
     .writeStream.option("checkpointLocation", ckpt_r)
        .trigger(availableNow=True).toTable("lc_orders_rescue")).awaitTermination()

load_rescue()
shutil.copy(DA.path("raw", "orders_extra", "orders_with_coupon.csv"), src_r)
load_rescue()   # no failure
display(spark.sql("SELECT order_id, _rescued_data, _rescued_data:coupon AS coupon "
                  "FROM lc_orders_rescue WHERE order_id >= 900000"))
# The schema did not change; AUTUMN10 is inside _rescued_data as {"coupon":"AUTUMN10", ...}
```

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## Exercise 2: predict, then explain

Without running anything: the same stream, but with a **full** `.schema(...)` of the seven order columns and no `schemaEvolutionMode`. Which mode is used, and what happens to `coupon`?

```python solution
# With a schema provided, the default mode is "none": the stream keeps running and the coupon
# column is ignored. Nothing fails and nothing warns you, which is why a rescued data column
# (or rescue mode) is worth adding even when you know the schema.
# Clean up when you are done
# spark.sql("DROP TABLE IF EXISTS lc_orders_evolve"); spark.sql("DROP TABLE IF EXISTS lc_orders_rescue")
```

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## ⚠️ Common mistakes

- ❌ Deleting the checkpoint to "fix" an evolution failure: every file is loaded again.
- ❌ Forgetting `mergeSchema` on the Delta writer: the restarted stream then fails at the table instead.
- ❌ Expecting a type change to evolve the schema: bad types go to `_rescued_data`.
- ✅ Pin known types with hints, and alert on `count_if(_rescued_data IS NOT NULL)`.

## 🧭 Cheat sheet

| I want to… | Option |
|---|---|
| Real types, not STRING | `cloudFiles.inferColumnTypes = true` |
| Pin some types | `cloudFiles.schemaHints = "order_date DATE"` |
| Keep the schema | `cloudFiles.schemaLocation = <dir>` |
| New columns join the table | `schemaEvolutionMode = addNewColumns` (default) + restart |
| Never change the schema | `schemaEvolutionMode = rescue` |
| Let the table grow | `.writeStream.option("mergeSchema", "true")` |
