---
title: "The landing zone: volumes and storage paths"
summary: Files live in cloud object storage, but you read them through Unity Catalog volumes. Decode an S3 path and a /Volumes path, list a landing folder and peek into raw files with SQL.
icon: 🗂️
level: Beginner
minutes: 16
group: Getting data in
tags: [Unity Catalog, Volumes, Cloud storage]
kind: demo
---
# The landing zone: volumes and storage paths

> Before you load a file you have to **find** it. Files sit in a cloud bucket, but nobody should pass bucket keys around. Unity Catalog puts a governed name on top: a **volume**.

**The one idea to remember:** a volume is a Unity Catalog object for **files**, addressed as `/Volumes/<catalog>/<schema>/<volume>/<path>`. Permissions, auditing and lineage work the same as for tables.

## 🪣 Object storage is a flat key-value store

S3, ADLS and GCS do not have real folders. A "path" is just a long key, and the slashes are part of its name. A bucket holds billions of such objects, and listing a "folder" means asking for all keys with a prefix. That is why huge folders are slow to list, and why Auto Loader has smarter ways to find new files.

```sim delta-storyboard#bucket
title: What is a bucket?
height: 640
caption: Click through the objects. The folder view is something the console draws for you.
```

```docs
Connect to cloud object storage | https://docs.databricks.com/aws/en/connect/unity-catalog/cloud-storage/
```

## 🧭 Reading a storage path

The same file can be reached through different addresses. Only one of them should be in your code.

| Address | Example | Who uses it |
|---|---|---|
| Cloud URI | `s3://acme-lake/landing/orders/part_0001.csv` | the cloud, external locations |
| Volume path | `/Volumes/shop/raw/landing/orders/part_0001.csv` | you, in SQL and Python |
| Table name | `shop.bronze.orders` | everyone, after ingestion |

```sim delta-storyboard#paths
title: Storage path decoder
height: 640
caption: Paste or pick a path and see which part is the bucket, the catalog, the schema and the file.
```

```docs
Work with files in volumes | https://docs.databricks.com/aws/en/volumes/volume-files
External locations | https://docs.databricks.com/aws/en/connect/unity-catalog/cloud-storage/manage-external-locations
```

## 🗃️ Catalog, schema, and what lives inside

```viz tree
{"root": {"icon": "📚", "label": "catalog", "sub": "for example main or your team", "color": "navy", "children": [
  {"icon": "🗂️", "label": "schema dbxedu_connect", "sub": "your course schema", "color": "blue", "children": [
    {"icon": "🧊", "label": "tables", "sub": "fact_orders, customers_snapshot…", "color": "green"},
    {"icon": "👁️", "label": "views", "sub": "saved queries", "color": "teal"},
    {"icon": "📁", "label": "volume landing", "sub": "files: CSV, JSON, images, checkpoints", "color": "amber"},
    {"icon": "ƒ", "label": "functions, models", "sub": "", "color": "purple"}]}]}}
```

Tables and volumes sit side by side in a schema. You need `READ VOLUME` to read files and `WRITE VOLUME` to put files there, the same way you need `SELECT` on a table.

```docs
Database objects | https://docs.databricks.com/aws/en/database-objects/
Unity Catalog volumes | https://docs.databricks.com/aws/en/volumes/
tour: Unity Catalog Volumes | https://www.databricks.com/resources/demos/tours/data-engineering/volumes-in-unity-catalog
```

## 🏠 Managed or external volume

| | Managed volume | External volume |
|---|---|---|
| Where the files are | the schema's managed storage, chosen by Databricks | a path you choose in an **external location** |
| `DROP VOLUME` | deletes the files | keeps the files |
| Good for | course data, checkpoints, uploads | files that other systems write, e.g. a partner bucket |

Tables work the same way: a **managed table** loses its data on `DROP TABLE`, an **external table** keeps it.

> 🎯 **Exam tip:** "drop the table and keep the files" means **external**. Managed tables and volumes are recommended for new data because Unity Catalog can optimize and clean them for you.

```docs
Managed and external volumes | https://docs.databricks.com/aws/en/volumes/
Managed tables | https://docs.databricks.com/aws/en/tables/managed
External tables | https://docs.databricks.com/aws/en/tables/external
```

## 🧪 Try it: describe your volume

The setup cell at the top of this notebook created a managed volume called `landing`. First make its path available to SQL as a session variable. Every lesson of this course starts with this cell.

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
print(VOLUME_PATH)
```

```sql run
-- Volume type and storage location
DESCRIBE VOLUME landing;
```

Look at `volume_type` (MANAGED) and `storage_location`: the cloud URI behind the friendly `/Volumes/...` name.

```docs
DESCRIBE VOLUME | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-volume
DECLARE VARIABLE | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-declare-variable
```

## 📋 List a landing folder

`LIST` takes a literal path. In Python, `dbutils.fs.ls` takes any string, so it is easier with `VOLUME_PATH`.

```python run
# What is waiting in the orders landing folder?
display(dbutils.fs.ls(DA.path("orders_csv", "fact_orders")))
```

Two CSV files of about 1 MB each. Files whose names start with `_` or `.` are hidden from Spark readers: the generator keeps its bookkeeping in such a file.

```docs
LIST | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-list
Databricks Utilities (dbutils) | https://docs.databricks.com/aws/en/dev-tools/databricks-utils
```

## 👀 Peek into files without loading them

You can query a file by path. The prefix says the format: `text.`, `csv.`, `json.`, `parquet.`, `binaryFile.`.

```sql
-- display-only: the path must be a literal, typed out in full
SELECT * FROM text.`/Volumes/main/dbxedu_connect/landing/raw/products/products_messy.csv`;
```

Path queries need a **literal** path, so a variable does not work there. In this notebook build the statement in Python:

```python run
# text.`path` shows every line as one string column called value
display(spark.sql(f"SELECT * FROM text.`{DA.path('raw', 'products', 'products_messy.csv')}`"))
```

```docs
Query data in files | https://docs.databricks.com/aws/en/query/
Text files | https://docs.databricks.com/aws/en/query/formats/text
```

## 🔎 The quickest preview: read_files

`read_files` accepts expressions, so the `vol` variable works. It also detects the header, the delimiter and the types for you once you tell it a little.

```sql run
-- Preview the first order file with a header
SELECT * FROM read_files(vol || '/orders_csv/fact_orders/part_0001.csv', format => 'csv', header => true)
LIMIT 10;
```

The next lesson is all about `read_files`. For now notice the last column, `_rescued_data`. It is empty here, and it will save you later.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## ⚠️ Common mistakes

- ❌ Hard-coding `s3://…` paths in notebooks. They bypass Unity Catalog permissions and break when storage moves.
- ❌ Using DBFS paths such as `dbfs:/FileStore`. Use volumes; DBFS root is legacy.
- ❌ `csv.\`path\`` for a file that needs options. Path queries take no options: use `read_files`.
- ✅ One volume per purpose: landing files, checkpoints, exports.

## 🧭 Cheat sheet

| I want to… | Use |
|---|---|
| See the volume's storage | `DESCRIBE VOLUME landing` |
| List files | `LIST '/Volumes/c/s/v/dir'` or `dbutils.fs.ls(path)` |
| See raw lines | ``SELECT * FROM text.`/Volumes/…/file.csv` `` |
| Preview with options | `SELECT * FROM read_files(path, format => 'csv', header => true)` |
| Read files | `READ VOLUME` privilege |
| Keep files after DROP | external volume or table |
