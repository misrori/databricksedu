---
title: CSV pitfalls and the rescued data column
summary: CSV has no types and many dialects. Pin the schema you expect, let values that do not fit go to _rescued_data instead of disappearing, then find and repair them.
icon: 🛟
level: Beginner
minutes: 18
group: Loading files
tags: [CSV, _rescued_data, Schema, schemaHints]
kind: demo
---
# CSV pitfalls and the rescued data column

> A CSV file is just text. It does not say which column is a number, which separator it uses, or how it writes dates. When a value does not fit, a careless loader either fails the whole job or quietly turns the value into NULL. Both are bad.

**The one idea to remember:** give the loader the types you **expect** (a schema or schema hints) and keep a **rescued data column**. Values that do not fit become NULL in their column, and the original text is kept as JSON in `_rescued_data`, so nothing is lost.

## 🧨 Five ways a CSV bites

| Pitfall | Example | Fix |
|---|---|---|
| Wrong delimiter | `a;b;c` read with `,` | `sep => ';'` |
| No header option | names become a data row | `header => true` |
| Delimiter inside a value | `"Desk Lamp, LED"` | quotes, handled by default (`quote => '"'`) |
| Dirty values | `$4.20`, `n/a` | schema + rescued data |
| Local formats | `20/06/2025`, `19,90` | `dateFormat`, or repair from `_rescued_data` |

```docs
CSV files | https://docs.databricks.com/aws/en/query/formats/csv
```

## 👀 Meet the messy products file

```python run
# Give the SQL cells the path of your volume, and show the raw lines
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
print(open(DA.path("raw", "products", "products_messy.csv")).read())
```

Six products. Row 103 has a dollar sign in the price, row 104 says `n/a`, row 105 writes the date the European way, and row 102 has a comma inside a quoted name.

## 🤷 Inference hides the problem

```sql run
-- No schema: inference decides
SELECT * FROM read_files(vol || '/raw/products/products_messy.csv', format => 'csv', header => true);
```

Every row loads and `_rescued_data` is NULL everywhere. Looks fine? Run `DESCRIBE QUERY` on it: `unit_price` and `launched_on` are **STRING**. Nothing failed, because every value fits a STRING. Your bronze table now has prices you cannot sum.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
DESCRIBE QUERY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-query
```

## 📌 Say what you expect

```sql run
-- An explicit schema plus a rescued data column
SELECT * FROM read_files(vol || '/raw/products/products_messy.csv',
  format => 'csv', header => true,
  schema => 'product_id INT, product_name STRING, category STRING, unit_price DOUBLE, launched_on DATE',
  rescuedDataColumn => '_rescued_data');
```

Now `unit_price` is a DOUBLE. Rows 103 and 104 have a NULL price, and `_rescued_data` holds `{"unit_price":"$4.20","_file_path":"…"}`. Row 105 keeps its price, but its date is rescued.

> 🎯 **Exam tip:** with an explicit `schema`, `read_files` adds **no** rescued column unless you ask for it with `rescuedDataColumn`. Without a schema it adds `_rescued_data` on its own.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
Rescued data column | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## 🎮 Try every switch

Load the messy products preset in the playground. Compare: no schema, explicit schema without rescue (values silently lost), explicit schema with rescue, and `mode` FAILFAST.

```sim ingestion-storyboard#options
title: read_files options playground
height: 760
caption: Count the values that would be lost without a rescued data column.
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🧷 Schema hints: pin only what matters

A full schema breaks when the source adds a column. **Schema hints** pin the types you care about and infer the rest.

```sql run
-- Infer everything, but price must be a DOUBLE and the date a DATE
SELECT * FROM read_files(vol || '/raw/products/products_messy.csv',
  format => 'csv', header => true,
  schemaHints => 'unit_price DOUBLE, launched_on DATE');
```

Same rescued rows as before, and `_rescued_data` appeared by itself, because the rest of the schema is still inferred.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
Schema hints | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## 🎚️ What happens to bad rows: the mode option

| `mode` | A row that does not parse |
|---|---|
| `PERMISSIVE` (default) | loads it; bad fields NULL (and rescued, if a rescue column exists) |
| `DROPMALFORMED` | drops the row silently |
| `FAILFAST` | stops the read with an error |

A rescued data column makes PERMISSIVE safe: you keep the row **and** the evidence.

```docs
CSV files | https://docs.databricks.com/aws/en/query/formats/csv
Handle bad records | https://docs.databricks.com/aws/en/ingestion/bad-records
```

## 🔦 Find the rescued rows

`_rescued_data` is a JSON string. Read a field from it with the colon syntax.

```sql run
-- Which rows need attention, and what was the original text?
SELECT product_id, unit_price, launched_on,
       _rescued_data:unit_price  AS raw_price,
       _rescued_data:launched_on AS raw_date,
       _rescued_data:_file_path  AS file
FROM read_files(vol || '/raw/products/products_messy.csv', format => 'csv', header => true,
  schemaHints => 'unit_price DOUBLE, launched_on DATE')
WHERE _rescued_data IS NOT NULL;
```

Three rows. The colon returns a STRING; cast it when you need a number.

```docs
Rescued data column | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
Query JSON strings | https://docs.databricks.com/aws/en/semi-structured/json
```

## 🩹 Repair what you can

Repairing belongs to silver, but it is good to know it is possible. Strip the dollar sign and parse the other date format.

```sql run
-- Repair from the rescued text: COALESCE keeps good values
SELECT product_id,
       coalesce(unit_price, try_cast(replace(_rescued_data:unit_price, '$', '') AS DOUBLE))     AS unit_price_fixed,
       coalesce(launched_on, try_to_date(_rescued_data:launched_on, 'dd/MM/yyyy'))              AS launched_on_fixed
FROM read_files(vol || '/raw/products/products_messy.csv', format => 'csv', header => true,
  schemaHints => 'unit_price DOUBLE, launched_on DATE')
ORDER BY product_id;
```

103 gets 4.2 and 105 gets 2025-06-20. 104 stays NULL: `n/a` really is unknown, and that is the honest answer.

```docs
try_cast | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_cast
try_to_date | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_to_date
coalesce | https://docs.databricks.com/aws/en/sql/language-manual/functions/coalesce
```

## 🐍 In Python

```python run
# DataFrame reader with a schema and a rescued data column
df = (spark.read.format("csv")
        .option("header", "true")
        .option("rescuedDataColumn", "_rescued_data")
        .schema("product_id INT, product_name STRING, category STRING, unit_price DOUBLE, launched_on DATE")
        .load(DA.path("raw", "products", "products_messy.csv")))
display(df)
```

```docs
CSV files | https://docs.databricks.com/aws/en/query/formats/csv
Handle bad records | https://docs.databricks.com/aws/en/ingestion/bad-records
```

## ⚠️ Common mistakes

- ❌ Accepting inferred STRING columns in bronze "for now". Every later query has to cast and guess.
- ❌ An explicit schema without `rescuedDataColumn`: bad values turn into NULL and the original is gone.
- ❌ `DROPMALFORMED` in production: rows vanish and nobody notices.
- ✅ Monitor `count_if(_rescued_data IS NOT NULL)` after each load.

## 🧭 Cheat sheet

| Goal | Option |
|---|---|
| All types fixed | `schema => 'a INT, b DOUBLE'` + `rescuedDataColumn => '_rescued_data'` |
| Some types fixed | `schemaHints => 'b DOUBLE'` (rescue column automatic) |
| Everything as STRING | `inferColumnTypes => false` |
| Other date format | `dateFormat => 'dd/MM/yyyy'` |
| Read a rescued value | `_rescued_data:col` (STRING) |
| Find bad rows | `WHERE _rescued_data IS NOT NULL` |
