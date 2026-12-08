---
title: "Lab: a bronze table from messy price lists"
summary: Two monthly price lists from a supplier, semicolon separated, with decimal commas, a European date and a column that appears in November. Build a bronze table that keeps every value and knows its source file.
icon: 🧾
level: Beginner
minutes: 22
group: Loading files
tags: [Lab, CSV, read_files, _rescued_data, _metadata]
kind: lab
---
# Lab: a bronze table from messy price lists

> The purchasing team drops the supplier's price list into `raw/price_lists/` once a month. October and November are there. Your job: a bronze table `lc_price_lists_bronze` that keeps **every** row and value, has the right types, and records which file each row came from.

**The one idea to remember:** look at the raw text first, pin the types you need, and let `_rescued_data` catch the rest. A good bronze table is honest about what arrived.

## 🧰 Before you start

Run this cell. It makes your volume path available to SQL as `vol`.

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
print(VOLUME_PATH)
```

## Task 1: read the raw text

Print both files as plain text. Write down three things that will cause trouble.

```python todo
# TODO: print the content of the two files in DA.path("raw", "price_lists")
```

```python solution
import os
folder = DA.path("raw", "price_lists")
for name in sorted(os.listdir(folder)):
    print("=====", name)
    print(open(os.path.join(folder, name)).read())
# 1. the delimiter is a semicolon
# 2. some prices use a decimal comma (19,90 and 18,50), one says n/a
# 3. November has an extra column promo, and one date is written 01.11.2026
```

```docs
Work with files in volumes | https://docs.databricks.com/aws/en/volumes/volume-files
```

## Task 2: preview the whole folder

Read the **folder** (not one file) with `read_files`: CSV, header, the right delimiter. Then run `DESCRIBE QUERY` on the same statement.

**Expected:** 10 rows and 6 columns (`product_id`, `valid_from`, `list_price`, `currency`, `promo`, `_rescued_data`). `promo` is NULL for the October rows: the schemas of both files were merged by column name. `list_price` and `valid_from` are STRING.

```sql todo
-- TODO: SELECT * FROM read_files(vol || '/raw/price_lists', ...)
-- TODO: DESCRIBE QUERY <the same SELECT>
```

```sql solution
SELECT * FROM read_files(vol || '/raw/price_lists', format => 'csv', sep => ';', header => true);

DESCRIBE QUERY
SELECT * FROM read_files(vol || '/raw/price_lists', format => 'csv', sep => ';', header => true);
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
CSV files | https://docs.databricks.com/aws/en/query/formats/csv
```

## Task 3: pin the types

Add schema hints so that `list_price` is a DOUBLE and `valid_from` a DATE. Show only the rows with something in `_rescued_data`.

**Expected:** 4 rows. October product 3 (`19,90`) and product 5 (`n/a`), November product 3 (`18,50`) and product 7 (date `01.11.2026`).

```sql todo
-- TODO: the same read_files with schemaHints, WHERE _rescued_data IS NOT NULL
```

```sql solution
SELECT product_id, valid_from, list_price, _rescued_data
FROM read_files(vol || '/raw/price_lists', format => 'csv', sep => ';', header => true,
                schemaHints => 'list_price DOUBLE, valid_from DATE')
WHERE _rescued_data IS NOT NULL;
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
Rescued data column | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## Task 4: create the bronze table

Create `lc_price_lists_bronze` from the Task 3 query (all rows), plus `source_file` (`_metadata.file_name`), `source_modified_at` and `ingested_at`.

**Expected:** 10 rows; 5 per source file.

```sql todo
-- TODO: CREATE OR REPLACE TABLE lc_price_lists_bronze AS SELECT ...
-- TODO: SELECT source_file, count(*) ... GROUP BY source_file
```

```sql solution
CREATE OR REPLACE TABLE lc_price_lists_bronze AS
SELECT *,
       _metadata.file_name              AS source_file,
       _metadata.file_modification_time AS source_modified_at,
       current_timestamp()              AS ingested_at
FROM read_files(vol || '/raw/price_lists', format => 'csv', sep => ';', header => true,
                schemaHints => 'list_price DOUBLE, valid_from DATE');

SELECT source_file, count(*) AS row_count, count_if(_rescued_data IS NOT NULL) AS rescued
FROM lc_price_lists_bronze GROUP BY source_file ORDER BY source_file;
```

```docs
CREATE TABLE [USING] | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-table-using
File metadata column | https://docs.databricks.com/aws/en/ingestion/file-metadata-column
```

## Task 5: how much would you have lost?

Run the Task 4 SELECT with a full `schema` (all five columns) and **no** `rescuedDataColumn`. Count the rows with a NULL `list_price`, and compare with the bronze table.

**Expected:** 3 NULL prices (October 3 and 5, November 3). Two of them were real prices that are now gone for good, and the bad date of product 7 is silently NULL too.

```sql todo
-- TODO: read_files with schema => 'product_id INT, valid_from DATE, list_price DOUBLE, currency STRING, promo STRING'
--       count the NULL prices
```

```sql solution
SELECT count_if(list_price IS NULL) AS null_prices, count_if(valid_from IS NULL) AS null_dates
FROM read_files(vol || '/raw/price_lists', format => 'csv', sep => ';', header => true,
                schema => 'product_id INT, valid_from DATE, list_price DOUBLE, currency STRING, promo STRING');
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
Rescued data column | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## Task 6 (challenge): repair in a query

Without changing the bronze table, write a query with `list_price_fixed` (decimal comma → dot) and `valid_from_fixed` (also accept `dd.MM.yyyy`).

**Expected:** October 3 → 19.9, November 3 → 18.5, product 7 → 2026-11-01, October 5 stays NULL.

```sql todo
-- TODO: coalesce(list_price, try_cast(replace(_rescued_data:list_price, ',', '.') AS DOUBLE)) ...
```

```sql solution
SELECT source_file, product_id,
       coalesce(list_price, try_cast(replace(_rescued_data:list_price, ',', '.') AS DOUBLE)) AS list_price_fixed,
       coalesce(valid_from, try_to_date(_rescued_data:valid_from, 'dd.MM.yyyy'))            AS valid_from_fixed,
       promo
FROM lc_price_lists_bronze
ORDER BY source_file, product_id;

-- Clean up when you are done
-- DROP TABLE lc_price_lists_bronze;
```

```docs
try_cast | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_cast
try_to_date | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_to_date
Query JSON strings | https://docs.databricks.com/aws/en/semi-structured/json
```

## 🏁 What you practised

- ✅ Read the raw text before choosing options.
- ✅ Read a folder: schemas of several files are merged by column name.
- ✅ Pin types with hints, keep everything else inferred, catch bad values in `_rescued_data`.
- ✅ Lineage columns in every bronze table.

> 🎯 **Exam tip:** a question that asks how to "avoid losing malformed values" while "enforcing types" wants a schema (or hints) **plus** the rescued data column, not `DROPMALFORMED` and not all-STRING columns.
