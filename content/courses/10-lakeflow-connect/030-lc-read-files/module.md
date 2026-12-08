---
title: "read_files and CTAS: look, then load"
summary: Use the read_files table-valued function to preview any file format with the right options, then turn the query into a bronze table with CREATE TABLE AS SELECT and lineage columns from _metadata.
icon: 📄
level: Beginner
minutes: 20
group: Loading files
tags: [read_files, CTAS, _metadata, CSV]
kind: lesson
---
# read_files and CTAS: look, then load

> The fastest way from a file to a table is two steps: **look** at the file with a `SELECT ... FROM read_files(...)`, adjust the options until the columns are right, then put `CREATE TABLE ... AS` in front of it.

**The one idea to remember:** `read_files` turns files into a result set. Options tell it **how to parse** (format, header, delimiter, schema). CTAS **stores** the result as a Delta table, but it reads every file again each time you run it.

## 📄 read_files in one statement

```sql
SELECT *
FROM read_files(
  '/Volumes/shop/raw/landing/suppliers/',   -- a file, a folder, or a glob like '.../*.csv'
  format      => 'csv',                       -- csv, json, xml, parquet, avro, orc, text, binaryFile
  header      => true,                        -- first line holds the column names
  sep         => '|'                          -- the delimiter (also called delimiter)
);
```

- It reads a single file, a whole folder or a glob pattern.
- Without `format` it guesses from the file extension. Say it anyway: guesses go wrong on `.txt` files.
- Without a schema it **infers** one by sampling the files, and it adds a `_rescued_data` column.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
Data format options | https://docs.databricks.com/aws/en/query/formats/
```

## 🎛️ The options you will use most

| Option | What it does | Default for CSV |
|---|---|---|
| `header` | first line = column names | `false` |
| `sep` | field delimiter | `,` |
| `schema` | a full DDL schema, no inference | none |
| `schemaHints` | fix the type of some columns, infer the rest | none |
| `inferColumnTypes` | infer INT, DOUBLE, DATE… instead of STRING | `true` |
| `rescuedDataColumn` | name of the column that keeps values that did not fit | `_rescued_data` when inferring |

JSON adds `multiLine`; XML needs `rowTag`; every format accepts `pathGlobFilter` and `recursiveFileLookup`.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
CSV files | https://docs.databricks.com/aws/en/query/formats/csv
JSON files | https://docs.databricks.com/aws/en/query/formats/json
```

## 🎮 Play with the options

Pick the pipe-delimited suppliers file and switch the delimiter to `,`. Then turn the header off. Then set a schema. Watch the columns, the types and `_rescued_data`.

```sim ingestion-storyboard#options
title: read_files options playground
height: 760
caption: The statement under the table always matches your settings. Try the messy products preset with and without an explicit schema.
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🧪 Try it: the suppliers file

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
```

```sql run
-- Default options: one column, and the header is treated as data
SELECT * FROM read_files(vol || '/raw/suppliers/suppliers.csv', format => 'csv');
```

All five fields are squeezed into `_c0`, because the default delimiter is a comma and the first line is not a header.

```sql run
-- The right options: pipe delimiter and a header
SELECT * FROM read_files(vol || '/raw/suppliers/suppliers.csv',
                         format => 'csv', sep => '|', header => true);
```

Five columns, `rating` is a DOUBLE, `since` is a date, and the quoted name `Lisboa Textiles, Lda` stayed in one piece. The empty rating is NULL.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
CSV files | https://docs.databricks.com/aws/en/query/formats/csv
```

## 🔍 Check what was inferred

Inference reads the data to decide types. Look at the result before you trust it.

```sql run
-- Which types did inference choose?
DESCRIBE QUERY
SELECT * FROM read_files(vol || '/raw/suppliers/suppliers.csv', format => 'csv', sep => '|', header => true);
```

Inference picks the narrowest type that fits **every** value. A single `n/a` in a numeric column makes the whole column a STRING. The next lesson deals with that.

```docs
DESCRIBE QUERY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-query
```

## 🏷️ _metadata: where did this row come from?

Every file source has a hidden `_metadata` column. It is not part of `*`: you must select it by name.

| Field | Example |
|---|---|
| `_metadata.file_path` | `/Volumes/…/fact_orders/part_0002.csv` |
| `_metadata.file_name` | `part_0002.csv` |
| `_metadata.file_size` | `1048213` |
| `_metadata.file_modification_time` | `2026-12-06 09:12:44` |

Together with `current_timestamp()` (when the load ran) these columns are the **lineage** of a bronze row.

```docs
File metadata column | https://docs.databricks.com/aws/en/ingestion/file-metadata-column
```

## 🧱 CTAS: from query to bronze table

```sql run
-- A bronze table of all landed orders, with lineage columns
CREATE OR REPLACE TABLE lc_orders_bronze AS
SELECT *,
       _metadata.file_name              AS source_file,
       _metadata.file_modification_time AS source_modified_at,
       current_timestamp()              AS ingested_at
FROM read_files(vol || '/orders_csv/fact_orders', format => 'csv', header => true);
```

```sql run
-- How many rows came from each file?
SELECT source_file, count(*) AS row_count
FROM lc_orders_bronze
GROUP BY source_file ORDER BY source_file;
```

20,000 rows per file. The table is a **managed Delta table**: `DESCRIBE TABLE EXTENDED lc_orders_bronze` shows `Type MANAGED` and `Provider delta`.

```docs
CREATE TABLE [USING] | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-table-using
File metadata column | https://docs.databricks.com/aws/en/ingestion/file-metadata-column
```

## 🔁 Run it again

Now a new file lands. `DA.land` drops one more order file into the folder, with new order ids.

```python run
# A new file arrives in the landing folder
DA.land("orders_csv")
```

Re-run the `CREATE OR REPLACE TABLE` cell above, then the count. Every file is read again and the table is rebuilt from scratch. The result is correct, but the work grows with the folder. With `INSERT INTO ... SELECT * FROM read_files(...)` instead, you would get **duplicates** of the old files. Both problems are why the next lessons use COPY INTO and Auto Loader.

> 🎯 **Exam tip:** CTAS infers the table schema from the query, so you **cannot** declare column types in a CTAS. Cast in the SELECT, or pass a `schema` to `read_files`.

```docs
CREATE TABLE [USING] | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-table-using
```

## 🐍 The same in Python

```python run
# DataFrame reader: same options, same _metadata column
from pyspark.sql import functions as F

df = (spark.read.format("csv")
        .option("header", "true")
        .option("inferSchema", "true")
        .load(DA.path("orders_csv", "fact_orders"))
        .select("*", F.col("_metadata.file_name").alias("source_file"), F.current_timestamp().alias("ingested_at")))

df.write.mode("overwrite").saveAsTable("lc_orders_bronze_py")
display(spark.table("lc_orders_bronze_py").groupBy("source_file").count().orderBy("source_file"))
```

`mode("overwrite")` is the Python CTAS: it rebuilds the table every run.

```docs
CSV files | https://docs.databricks.com/aws/en/query/formats/csv
File metadata column | https://docs.databricks.com/aws/en/ingestion/file-metadata-column
```

## Exercise 1: read the bad orders file

The file `orders_csv/fact_orders_bad/fact_orders_bad.csv` has four rows. Preview it with `read_files` and a header. Predict the type of `quantity` and `discount` before you run it. The exercises notebook starts with its own copy of the `vol` variable:

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
```

```sql todo
-- TODO: SELECT * FROM read_files(...) for the bad orders file, then DESCRIBE QUERY the same SELECT
```

```sql solution
SELECT * FROM read_files(vol || '/orders_csv/fact_orders_bad/fact_orders_bad.csv', format => 'csv', header => true);

DESCRIBE QUERY
SELECT * FROM read_files(vol || '/orders_csv/fact_orders_bad/fact_orders_bad.csv', format => 'csv', header => true);
-- quantity holds "five" and discount holds "ten percent": both columns are inferred as STRING,
-- and order_date is STRING because of "not-a-date". _rescued_data stays NULL: nothing failed to fit a STRING.
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
DESCRIBE QUERY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-query
```

## Exercise 2: one bronze table per source file

Build `lc_suppliers_bronze` from the suppliers file with the right options and the three lineage columns. Then answer: how many rows does `SELECT DISTINCT source_file` return, and why?

```sql todo
-- TODO: CREATE OR REPLACE TABLE lc_suppliers_bronze AS SELECT *, <3 lineage columns> FROM read_files(...)
```

```sql solution
CREATE OR REPLACE TABLE lc_suppliers_bronze AS
SELECT *, _metadata.file_name AS source_file, _metadata.file_modification_time AS source_modified_at,
       current_timestamp() AS ingested_at
FROM read_files(vol || '/raw/suppliers/suppliers.csv', format => 'csv', sep => '|', header => true);

SELECT DISTINCT source_file FROM lc_suppliers_bronze;   -- 1 row: there is only one file
-- Clean up when you are done
-- DROP TABLE lc_suppliers_bronze; DROP TABLE lc_orders_bronze_py;
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
File metadata column | https://docs.databricks.com/aws/en/ingestion/file-metadata-column
```

## 🧭 Cheat sheet

| I want to… | Write |
|---|---|
| Preview a CSV | `SELECT * FROM read_files(p, format => 'csv', header => true)` |
| Another delimiter | `sep => '\|'` |
| See inferred types | `DESCRIBE QUERY SELECT …` |
| Lineage columns | `_metadata.file_name`, `_metadata.file_modification_time`, `current_timestamp()` |
| Make it a table | `CREATE OR REPLACE TABLE t AS SELECT …` |
| Python equivalent | `spark.read.format(...).option(...).load(p)` + `saveAsTable` |
