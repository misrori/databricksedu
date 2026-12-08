---
title: "COPY INTO: incremental and idempotent"
summary: Load only the files you have not loaded yet, with one SQL command you can run as often as you like. See where COPY INTO keeps its memory, what force and mergeSchema do, and how to add lineage columns.
icon: 📋
level: Beginner
minutes: 18
group: Loading files
tags: [COPY INTO, Idempotency, Schema evolution]
kind: demo
---
# COPY INTO: incremental and idempotent

> CTAS rebuilt the whole table every time a file landed. `COPY INTO` does what you actually want: load the **new** files, skip the old ones, and do nothing at all when nothing is new.

**The one idea to remember:** `COPY INTO` records every file it loaded **in the target table**. Running it again skips those files, so a retry or a double schedule never creates duplicates. That property is called **idempotent**.

## 📋 The statement

```sql
COPY INTO lc_orders_copy                       -- an existing Delta table (may be empty, without columns)
FROM '/Volumes/shop/raw/landing/orders/'       -- a folder (or FROM (SELECT ... FROM 'path'))
FILEFORMAT = CSV                               -- CSV, JSON, PARQUET, AVRO, ORC, TEXT, BINARYFILE
FORMAT_OPTIONS ('header' = 'true',             -- how to PARSE the files: same options as read_files
                'inferSchema' = 'true')
COPY_OPTIONS ('mergeSchema' = 'true');         -- how the COPY behaves: mergeSchema, force
```

- `FORMAT_OPTIONS` = reader options (header, sep, dateFormat…).
- `COPY_OPTIONS` = behaviour of the load: `mergeSchema` (let new columns in), `force` (reload files already loaded).
- `PATTERN = 'part_*.csv'` or `FILES = ('a.csv', 'b.csv')` narrow the files.

```docs
COPY INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
Get started with COPY INTO | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/
```

## 🎮 Run it again (and again)

Land files, run each loader, land more, run again. Watch which files each loader reads, the row counts, and where the state is kept. Try `force` on COPY INTO, and delete the Auto Loader checkpoint.

```sim ingestion-storyboard#loaders
title: Run it again: the loader lab
height: 780
caption: COPY INTO and Auto Loader read only new files. CTAS re-reads all; INSERT INTO … read_files duplicates.
```

```docs
Get started with COPY INTO | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/
```

## 🧪 Try it: a clean landing folder

The demo uses its own folder `lc_copy/`, filled with copies of the course order files, so you control exactly what arrives.

```python run
# A fresh landing folder with one order file, and no target table
import shutil, os
src = DA.path("lc_copy")
shutil.rmtree(src, ignore_errors=True)
os.makedirs(src)
shutil.copy(DA.path("orders_csv", "fact_orders", "part_0001.csv"), src)
spark.sql("DROP TABLE IF EXISTS lc_orders_copy")
print(os.listdir(src))
```

## 🧱 An empty target table

`COPY INTO` needs the target to exist. It may be a **placeholder** without columns: the first load with `mergeSchema` gives it a schema.

```sql run
-- A Delta table with no columns yet
CREATE TABLE IF NOT EXISTS lc_orders_copy;
```

`COPY INTO` takes a literal path, so the next cells build the statement in Python with your volume path. The SQL inside is exactly what you would type in the SQL editor.

```python run
# COPY INTO with lineage columns, as a reusable function
def copy_orders(copy_options="'mergeSchema' = 'true'"):
    stmt = f"""
      COPY INTO lc_orders_copy
      FROM (SELECT *, _metadata.file_name AS source_file, current_timestamp() AS ingested_at
            FROM '{src}')
      FILEFORMAT = CSV
      FORMAT_OPTIONS ('header' = 'true', 'inferSchema' = 'true')
      COPY_OPTIONS ({copy_options})"""
    result = spark.sql(stmt)
    display(result)

copy_orders()
```

The result has three counters: `num_affected_rows`, `num_inserted_rows` (20,000) and `num_skipped_corrupt_files` (0).

```docs
COPY INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
COPY INTO examples | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/examples
```

## 🔁 Run it again

```python run
# Same statement, no new files
copy_orders()
```

0 rows inserted. Nothing was read twice. You can schedule this every five minutes and nothing bad happens.

```docs
Get started with COPY INTO | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/
```

## 📥 A new file lands

```python run
# The second order file arrives, then the same COPY INTO
shutil.copy(DA.path("orders_csv", "fact_orders", "part_0002.csv"), src)
copy_orders()
```

```sql run
-- One row group per loaded file
SELECT source_file, count(*) AS row_count FROM lc_orders_copy GROUP BY source_file ORDER BY source_file;
```

```docs
COPY INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
```

## 🧠 Where is the memory?

```sql run
-- Every COPY INTO is a commit in the table history
DESCRIBE HISTORY lc_orders_copy;
```

Each load is a `COPY INTO` operation with its metrics. The list of loaded files is part of the Delta table's state. That has two consequences:

- ✅ No extra checkpoint folder to manage.
- ❌ Drop or replace the table and the memory is gone: the next run loads everything again.

> 🎯 **Exam tip:** COPY INTO is **idempotent**: files already loaded are skipped, even if their content changed. To load them again you need `COPY_OPTIONS ('force' = 'true')`, which causes duplicates if the rows were already there.

```docs
Delta table history | https://docs.databricks.com/aws/en/tables/history
DESCRIBE HISTORY | https://docs.databricks.com/aws/en/sql/language-manual/delta-describe-history
```

## 🧬 A file with a new column

The web shop starts sending a `coupon` column. Load that file **without** `mergeSchema` first.

```python run
# A file with an extra column, loaded without mergeSchema
shutil.copy(DA.path("raw", "orders_extra", "orders_with_coupon.csv"), src)
try:
    copy_orders("'mergeSchema' = 'false'")
except Exception as e:
    print("COPY INTO failed:", str(e).splitlines()[0][:300])
```

The load fails with a schema mismatch: the target has no `coupon` column. Nothing was written, so you can simply fix and retry.

```python run
# Allow the schema to grow
copy_orders("'mergeSchema' = 'true'")
display(spark.sql("SELECT order_id, coupon, source_file FROM lc_orders_copy WHERE coupon IS NOT NULL OR order_id >= 900000"))
```

3 rows, a new `coupon` column, NULL for all older rows.

```docs
COPY INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
Update Delta table schema | https://docs.databricks.com/aws/en/tables/update-schema
```

## 💪 force: load it again anyway

```python run
# force = true ignores the memory: every file in the folder is loaded again
copy_orders("'force' = 'true', 'mergeSchema' = 'true'")
display(spark.sql("SELECT count(*) AS rows, count(DISTINCT order_id) AS distinct_orders FROM lc_orders_copy"))
```

Rows doubled, distinct order ids did not. `force` is for repairs, never for a schedule.

```docs
COPY INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
```

## ⚖️ When to use COPY INTO

| Good fit | Not a good fit |
|---|---|
| SQL-only teams, a SQL warehouse | millions of files per folder |
| thousands of files, a few loads per day | sub-minute latency |
| simple bronze loads with lineage | complex schema evolution rules |

Databricks now recommends **streaming tables** (Auto Loader in SQL) for most new loads. `COPY INTO` is still common and still on the exam.

```docs
Get started with COPY INTO | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/
Streaming tables | https://docs.databricks.com/aws/en/sql/mv-st/streaming
```

## Exercise 1: PATTERN

Create `lc_orders_pattern` as an empty table and load only `part_0002.csv` from the course folder `orders_csv/fact_orders/` with `PATTERN`. How many rows do you expect?

```python todo
# TODO: CREATE TABLE IF NOT EXISTS lc_orders_pattern, then COPY INTO it
#       FROM DA.path("orders_csv", "fact_orders") with PATTERN = 'part_0002.csv', header, inferSchema, mergeSchema
```

```python solution
src = DA.path("orders_csv", "fact_orders")
spark.sql("DROP TABLE IF EXISTS lc_orders_pattern")
spark.sql("CREATE TABLE IF NOT EXISTS lc_orders_pattern")
display(spark.sql(f"""
  COPY INTO lc_orders_pattern FROM '{src}'
  FILEFORMAT = CSV
  PATTERN = 'part_0002.csv'
  FORMAT_OPTIONS ('header' = 'true', 'inferSchema' = 'true')
  COPY_OPTIONS ('mergeSchema' = 'true')"""))   # 20,000 rows: one file
# Clean up when you are done
# spark.sql("DROP TABLE lc_orders_pattern"); spark.sql("DROP TABLE lc_orders_copy")
```

```docs
COPY INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
```

## 🧭 Cheat sheet

| I want to… | Write |
|---|---|
| Empty target | `CREATE TABLE IF NOT EXISTS t` |
| Load new files | `COPY INTO t FROM 'dir' FILEFORMAT = CSV FORMAT_OPTIONS (...)` |
| Let new columns in | `COPY_OPTIONS ('mergeSchema' = 'true')` |
| Reload everything | `COPY_OPTIONS ('force' = 'true')` |
| Only some files | `PATTERN = '*.csv'` or `FILES = (...)` |
| Lineage | `FROM (SELECT *, _metadata.file_name FROM 'dir')` |
| See past loads | `DESCRIBE HISTORY t` |
