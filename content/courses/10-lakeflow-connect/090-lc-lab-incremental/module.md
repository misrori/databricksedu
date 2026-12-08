---
title: "Lab: an incremental bronze table with Auto Loader"
summary: Turn the one-off price list load into a stream that picks up each month's file exactly once, survives the new promo column in November, and shows you what happens when a supplier re-sends a file.
icon: 🔁
level: Beginner
minutes: 25
group: Incremental ingestion
tags: [Lab, Auto Loader, Schema evolution, Checkpoint, Idempotency]
kind: lab
---
# Lab: an incremental bronze table with Auto Loader

> In the CSV lab you built `lc_price_lists_bronze` with CTAS: every run read both files again. Purchasing now wants the table refreshed every morning, and the supplier will keep sending one file a month for years. Time for Auto Loader.

**The one idea to remember:** an incremental load is judged by what happens on the **second** run. Same code, new file: only the new file is read. Same code, no new file: nothing happens. A new column: one controlled stop, then it is in.

## 🧰 Before you start

Run this cell. It creates an empty landing folder `lc_lab_prices/` that only you fill, so you control when each "month" arrives.

```python run
# A private landing folder, a checkpoint, and no target table yet
import shutil, os
landing = DA.path("lc_lab_prices")
checkpoint = DA.checkpoint("lc_lab_prices")
prices_raw = DA.path("raw", "price_lists")
for p in (landing, checkpoint):
    shutil.rmtree(p, ignore_errors=True)
os.makedirs(landing)
spark.sql("DROP TABLE IF EXISTS lc_prices_inc")
print("landing:   ", landing)
print("checkpoint:", checkpoint)
print("source:    ", sorted(os.listdir(prices_raw)))
```

```viz timeline
{"title": "What arrives, and what the stream should do",
 "items": [
  {"label": "Task 2", "title": "October file", "sub": "5 rows", "color": "blue", "note": "First run: infer the schema, save `_schemas/0`, load 5 rows."},
  {"label": "Task 3", "title": "Nothing new", "sub": "0 rows", "color": "gray", "note": "Second run with no new file: nothing is read, nothing is written."},
  {"label": "Task 4", "title": "November file", "sub": "+ promo column", "color": "purple", "note": "The stream stops once, saves `_schemas/1`; the restart loads 5 rows with `promo`."},
  {"label": "Task 5", "title": "October, re-sent", "sub": "a new file name", "color": "red", "note": "A new path is a new file for Auto Loader: 5 duplicate rows."}
 ]}
```

```docs
Structured Streaming checkpoints | https://docs.databricks.com/aws/en/structured-streaming/checkpoints
```

## Task 1: land October, write the loader

Copy `price_list_2026-10.csv` into `landing`. Then write a function `load_prices()` that runs an Auto Loader stream:

- CSV, header, delimiter `;`, inferred types, hints `list_price DOUBLE, valid_from DATE`
- schema location and checkpoint: `checkpoint`
- lineage columns `source_file` and `ingested_at`
- `mergeSchema` on the writer, `availableNow`, target `lc_prices_inc`
- it must **not** raise when the stream stops: print the first line of the error instead

```python todo
# TODO 1: shutil.copy(<October file>, landing)
# TODO 2: def load_prices(): ... spark.readStream.format("cloudFiles") ... .toTable("lc_prices_inc")
```

```python solution
from pyspark.sql import functions as F
shutil.copy(os.path.join(prices_raw, "price_list_2026-10.csv"), landing)

def load_prices():
    q = (spark.readStream.format("cloudFiles")
            .option("cloudFiles.format", "csv")
            .option("header", "true")
            .option("sep", ";")
            .option("cloudFiles.inferColumnTypes", "true")
            .option("cloudFiles.schemaHints", "list_price DOUBLE, valid_from DATE")
            .option("cloudFiles.schemaLocation", checkpoint)
            .load(landing)
            .select("*",
                    F.col("_metadata.file_name").alias("source_file"),
                    F.current_timestamp().alias("ingested_at"))
         .writeStream
            .option("checkpointLocation", checkpoint)
            .option("mergeSchema", "true")
            .trigger(availableNow=True)
            .toTable("lc_prices_inc"))
    try:
        q.awaitTermination()
        print("✅ finished:", spark.table("lc_prices_inc").count(), "rows in lc_prices_inc")
    except Exception as e:
        print("🛑 stream stopped:", str(e).splitlines()[0][:300])
```

```docs
Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/
Auto Loader options | https://docs.databricks.com/aws/en/spark/api-options
```

## Task 2: the first run

Run `load_prices()`. Then show every row with its `_rescued_data`.

**Expected:** 5 rows from one file. Two have a NULL `list_price` and something in `_rescued_data`: product 3 (`19,90`) and product 5 (`n/a`).

```python todo
# TODO: load_prices(), then display lc_prices_inc ordered by product_id
```

```python solution
load_prices()
display(spark.sql("SELECT product_id, valid_from, list_price, _rescued_data, source_file "
                  "FROM lc_prices_inc ORDER BY product_id"))
```

```docs
Rescued data column | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## Task 3: run it again

Run `load_prices()` once more, with no new file. Then look at the table history.

**Expected:** still 5 rows, and the history did not grow: a run with nothing new reads no file and writes no commit.

```python todo
# TODO: load_prices(); DESCRIBE HISTORY lc_prices_inc
```

```python solution
load_prices()
display(spark.sql("DESCRIBE HISTORY lc_prices_inc").select("version", "operation", "operationMetrics"))
```

```docs
Delta table history | https://docs.databricks.com/aws/en/tables/history
```

## Task 4: November brings a new column

Copy `price_list_2026-11.csv` into `landing` and run `load_prices()`. Read the message. List the files in `checkpoint + "/_schemas"`. Then run `load_prices()` again.

**Expected:** the first run stops because of the new field `promo`, and `_schemas/` holds `0` and `1`. The second run succeeds: 10 rows, `promo` is NULL for all October rows and `BLACKFRIDAY` for November products 1 and 7.

```python todo
# TODO 1: copy the November file, load_prices()
# TODO 2: print(sorted(os.listdir(checkpoint + "/_schemas")))
# TODO 3: load_prices() again, then show source_file, product_id, list_price, promo
```

```python solution
shutil.copy(os.path.join(prices_raw, "price_list_2026-11.csv"), landing)
load_prices()                                   # 🛑 stops: new column promo
print(sorted(os.listdir(checkpoint + "/_schemas")))
load_prices()                                   # ✅ 10 rows
display(spark.sql("SELECT source_file, product_id, list_price, promo FROM lc_prices_inc "
                  "ORDER BY source_file, product_id"))
```

```docs
Auto Loader schema inference and evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## Task 5: the supplier re-sends October

The supplier mails October again "just in case", and someone saves it as `price_list_2026-10_resent.csv`. Copy it into `landing` under that name, run the loader and count rows per file.

**Expected:** 15 rows, 3 files. Auto Loader tracks files by **path**: a new name is a new file, even with identical content. Removing such duplicates is a silver job.

```python todo
# TODO: copy the October file under the new name, load_prices(), count rows per source_file
```

```python solution
shutil.copy(os.path.join(prices_raw, "price_list_2026-10.csv"),
            os.path.join(landing, "price_list_2026-10_resent.csv"))
load_prices()
display(spark.sql("SELECT source_file, count(*) AS row_count, count_if(_rescued_data IS NOT NULL) AS rescued "
                  "FROM lc_prices_inc GROUP BY source_file ORDER BY source_file"))
```

```docs
Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/
File metadata column | https://docs.databricks.com/aws/en/ingestion/file-metadata-column
```

## Task 6 (challenge): find the duplicates in SQL

Write a query that finds price rows that arrived more than once, ignoring the lineage columns. Then a second query that keeps only the **first** arrival of each.

**Expected:** 5 duplicate groups (all October products). The deduplicated result has 10 rows.

```sql todo
-- TODO 1: GROUP BY product_id, valid_from, list_price, currency HAVING count(*) > 1
-- TODO 2: QUALIFY row_number() OVER (PARTITION BY ... ORDER BY ingested_at, source_file) = 1
```

```sql solution
SELECT product_id, valid_from, list_price, currency, count(*) AS copies, collect_set(source_file) AS files
FROM lc_prices_inc
GROUP BY product_id, valid_from, list_price, currency
HAVING count(*) > 1;

SELECT * FROM lc_prices_inc
QUALIFY row_number() OVER (PARTITION BY product_id, valid_from, list_price, currency
                           ORDER BY ingested_at, source_file) = 1
ORDER BY product_id, valid_from;

-- Clean up when you are done
-- DROP TABLE lc_prices_inc;
```

```docs
QUALIFY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-select-qualify
row_number | https://docs.databricks.com/aws/en/sql/language-manual/functions/row_number
```

## 🏁 What you practised

- ✅ One loader function, run many times: the checkpoint decides what is new.
- ✅ A new column: one controlled stop, a new schema version, then it is loaded.
- ✅ Bad values still land in `_rescued_data`, exactly as in batch.
- ✅ File identity is the path: re-sent files become duplicates, so keep `source_file` and deduplicate later.

> 🎯 **Exam tip:** Auto Loader guarantees each **file** is processed exactly once; it does not deduplicate **rows**. A question about duplicate rows after a file was re-sent under a new name is answered with deduplication downstream, not with a different trigger.
