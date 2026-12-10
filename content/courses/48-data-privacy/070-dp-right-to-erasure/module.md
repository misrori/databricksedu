---
title: "Demo: the right to erasure, delete, propagate, purge"
summary: Erase one customer from a small bronze, silver and gold estate. See that DELETE with deletion vectors only hides the row and that time travel still returns it, push the delete downstream with Change Data Feed, then purge the files with REORG TABLE ... APPLY (PURGE) and VACUUM. Learn why streaming tables need skipChangeCommits.
icon: 🧽
level: Advanced
minutes: 35
group: Manage
kind: demo
tags: [Data privacy, Right to erasure, Deletion vectors, REORG, VACUUM, Change Data Feed]
---
# Demo: the right to erasure, delete, propagate, purge

> Customer 42 asks to be forgotten. A `DELETE` takes a second and the row disappears from every query. The bytes do not: they sit in the old data file, in time travel, in the change feed and in every downstream copy until you deal with each one.

**The one idea to remember:** erasure has three steps: **delete** in the source, **propagate** to every copy, **purge** the old files with `REORG TABLE ... APPLY (PURGE)` and `VACUUM`. A `DELETE` alone proves the current state, not that the data is gone.

## 🗺️ The erasure path

```viz flow
{"title": "One request, five steps",
 "nodes": [{"icon": "🔍", "title": "Find", "sub": "every table with the subject", "color": "blue"},
           {"icon": "🗑️", "title": "Delete", "sub": "in the source tables", "color": "red"},
           {"icon": "📡", "title": "Propagate", "sub": "silver, gold, other copies", "color": "amber"},
           {"icon": "🧹", "title": "Purge", "sub": "REORG, then VACUUM", "color": "purple"},
           {"icon": "🧾", "title": "Prove", "sub": "counts and table history", "color": "green"}],
 "edges": ["scope", "Change Data Feed", "rewrite files", "evidence"],
 "steps": [{"label": "Find", "focus": [0], "note": "Lineage and tags list the tables. Here: two bronze tables, one silver copy, one gold aggregate."},
           {"label": "Delete", "focus": [1], "note": "`DELETE ... WHERE customer_id = 42`. With deletion vectors the file is not rewritten."},
           {"label": "Propagate", "focus": [2], "note": "The change feed lists the deleted keys, and a `MERGE ... WHEN MATCHED THEN DELETE` removes them downstream."},
           {"label": "Purge", "focus": [3], "note": "`REORG TABLE ... APPLY (PURGE)` rewrites the files; `VACUUM` deletes the old ones after the retention window."},
           {"label": "Prove", "focus": [4], "note": "Zero rows now, and a history that shows DELETE, MERGE, REORG and VACUUM. Lesson 080 builds on this."}]}
```

```docs
GDPR and CCPA compliance with Delta Lake | https://docs.databricks.com/aws/en/security/privacy/gdpr-delta
```

```sim privacy-storyboard#erasure
title: Right to erasure
height: 720
caption: Step through DELETE, time travel, REORG PURGE and VACUUM, then propagate with Change Data Feed.
```

## 🧪 Build a small estate and find the subject

Each table is dropped and created again, so its history starts at **version 0** every time you run the cell. Deletion vectors and Change Data Feed are switched on explicitly.

```sql run
-- Bronze copies (deletion vectors, change feed on customers), a silver join with PII, a gold aggregate
DROP TABLE IF EXISTS dp_er_customers;
CREATE TABLE dp_er_customers
  TBLPROPERTIES ('delta.enableDeletionVectors' = 'true', 'delta.enableChangeDataFeed' = 'true')
AS SELECT * FROM dim_customer;

DROP TABLE IF EXISTS dp_er_orders;
CREATE TABLE dp_er_orders TBLPROPERTIES ('delta.enableDeletionVectors' = 'true')
AS SELECT * FROM fact_orders;

DROP TABLE IF EXISTS dp_er_customer_orders;
CREATE TABLE dp_er_customer_orders TBLPROPERTIES ('delta.enableDeletionVectors' = 'true') AS
SELECT o.order_id, o.order_date, o.status, o.quantity, o.discount, p.unit_price,
       c.customer_id, c.customer_name, c.email, c.region
FROM dp_er_orders o JOIN dp_er_customers c USING (customer_id) JOIN dim_product p USING (product_id);

CREATE OR REPLACE TABLE dp_er_region_sales AS
SELECT region, count(DISTINCT customer_id) AS customers, count(*) AS completed_orders,
       round(sum(quantity * unit_price * (1 - discount)), 2) AS revenue
FROM dp_er_customer_orders WHERE status = 'COMPLETED' GROUP BY region;

SELECT 'dp_er_customers' AS table_name, count(*) AS subject_rows FROM dp_er_customers WHERE customer_id = 42
UNION ALL SELECT 'dp_er_orders', count(*) FROM dp_er_orders WHERE customer_id = 42
UNION ALL SELECT 'dp_er_customer_orders', count(*) FROM dp_er_customer_orders WHERE customer_id = 42;
```

Expected: **1**, **121** and **121**. The gold table has no `customer_id`, but customer 42 (APAC) is inside its numbers: APAC shows **75** customers and **7,830** completed orders.

```docs
Deletion vectors | https://docs.databricks.com/aws/en/delta/deletion-vectors
Change Data Feed | https://docs.databricks.com/aws/en/delta/delta-change-data-feed
```

## 🗑️ Delete in the source

```sql run
-- Delete customer 42 from both bronze tables, then compare now with version 0
DELETE FROM dp_er_customers WHERE customer_id = 42;
DELETE FROM dp_er_orders WHERE customer_id = 42;

SELECT 'now' AS read_as, count(*) AS rows_for_42 FROM dp_er_customers WHERE customer_id = 42
UNION ALL
SELECT 'VERSION AS OF 0', count(*) FROM dp_er_customers VERSION AS OF 0 WHERE customer_id = 42;
```

Expected: `now` **0**, `VERSION AS OF 0` **1**. Anyone with `SELECT` on the table can still read the person through time travel. The `DELETE` changed the current version only.

> 🎯 **Exam tip:** "the customer was deleted, but an analyst still found them" usually means **time travel** or a **downstream copy**. The fix is propagation plus `REORG ... APPLY (PURGE)` and `VACUUM`, not a second `DELETE`.

```docs
DELETE FROM | https://docs.databricks.com/aws/en/sql/language-manual/delta-delete-from
Work with table history | https://docs.databricks.com/aws/en/delta/history
```

## 🔬 Why the bytes are still there

With **deletion vectors**, a `DELETE` writes a small file that marks row positions as deleted. Readers skip those rows, but the Parquet file still holds them. Step through the table folder.

```viz files
{"title": "dp_er_customers/",
 "steps": [
  {"label": "CREATE (v0)", "note": "One Parquet file with all 500 customers, customer 42 included.", "add": [{"path": "part-00000-a1.snappy.parquet", "tag": "500 rows, incl. 42"}, {"path": "_delta_log/00000000000000000000.json", "tag": "v0 · add"}]},
  {"label": "DELETE (v1)", "note": "No rewrite: a deletion vector marks the row. The file still contains customer 42.", "add": [{"path": "deletion_vector_7f2c.bin", "tag": "marks row of 42"}, {"path": "_delta_log/00000000000000000001.json", "tag": "v1 · DELETE"}]},
  {"label": "REORG PURGE (v2)", "note": "A new file without customer 42 replaces the old one. The old file leaves the table but stays on disk for time travel.", "add": [{"path": "part-00001-b7.snappy.parquet", "tag": "499 rows"}, {"path": "_delta_log/00000000000000000002.json", "tag": "v2 · REORG"}], "remove": ["part-00000-a1.snappy.parquet", "deletion_vector_7f2c.bin"]},
  {"label": "VACUUM", "note": "After the retention window (7 days by default) VACUUM deletes the unreferenced files. Now v0 and v1 cannot be read any more.", "delete": ["part-00000-a1.snappy.parquet", "deletion_vector_7f2c.bin"]}
 ]}
```

File names are shortened. New tables may get deletion vectors by default, depending on workspace settings.

## 🔍 The history confirms a soft delete

```python run
# DELETE metrics: rows deleted, deletion vectors added, files removed
display(spark.sql("DESCRIBE HISTORY dp_er_customers")
        .selectExpr("version", "operation",
                    "operationMetrics['numDeletedRows'] AS deleted_rows",
                    "operationMetrics['numDeletionVectorsAdded'] AS dvs_added",
                    "operationMetrics['numRemovedFiles'] AS files_removed")
        .orderBy("version"))
```

Expected: version 0 is the `CREATE TABLE AS SELECT`; version 1 is the `DELETE` with **1** deleted row, **1** deletion vector added and **0** files removed. No file was rewritten, so nothing was physically erased yet.

```docs
DESCRIBE HISTORY | https://docs.databricks.com/aws/en/sql/language-manual/delta-describe-history
```

## 📡 Propagate with Change Data Feed

The change feed of `dp_er_customers` lists every deleted row with `_change_type = 'delete'`. One `MERGE` per downstream table applies them, and a re-run matches nothing.

```sql run
-- Which keys were deleted since version 1? Delete them downstream, then rebuild gold
SELECT customer_id, _change_type, _commit_version FROM table_changes('dp_er_customers', 1)
WHERE _change_type = 'delete';

MERGE INTO dp_er_customer_orders t
USING (SELECT DISTINCT customer_id FROM table_changes('dp_er_customers', 1)
       WHERE _change_type = 'delete') d
ON t.customer_id = d.customer_id
WHEN MATCHED THEN DELETE;

CREATE OR REPLACE TABLE dp_er_region_sales AS
SELECT region, count(DISTINCT customer_id) AS customers, count(*) AS completed_orders,
       round(sum(quantity * unit_price * (1 - discount)), 2) AS revenue
FROM dp_er_customer_orders WHERE status = 'COMPLETED' GROUP BY region;

SELECT * FROM dp_er_region_sales WHERE region = 'APAC';
```

Expected: one change row (customer 42, `delete`, version 1); the `MERGE` deletes **121** rows; APAC now has **74** customers and **7,724** orders. A materialized view would do the same at its next refresh.

```docs
table_changes function | https://docs.databricks.com/aws/en/sql/language-manual/functions/table_changes
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
```

## 🧹 Purge the files with REORG

`REORG TABLE ... APPLY (PURGE)` rewrites every file that holds soft-deleted rows. It does **not** delete the old files.

```sim delta-storyboard#reorg
title: What REORG rewrites
height: 700
caption: Run REORG on four files: only the ones with a deletion vector are rewritten. Then compare it with OPTIMIZE and VACUUM, and follow one customer through DELETE, REORG and VACUUM.
```

```sql run
-- Rewrite the files of all three tables that held customer 42, then try time travel again
REORG TABLE dp_er_customers APPLY (PURGE);
REORG TABLE dp_er_orders APPLY (PURGE);
REORG TABLE dp_er_customer_orders APPLY (PURGE);

SELECT count(*) AS rows_for_42_in_v0 FROM dp_er_customers VERSION AS OF 0 WHERE customer_id = 42;
```

Expected: each `REORG` reports files removed and added; `rows_for_42_in_v0` is still **1**. The current files are clean, but version 0 still points at the old file, which is still in storage. A second `REORG` on the same table has no effect.

```docs
REORG TABLE | https://docs.databricks.com/aws/en/sql/language-manual/delta-reorg-table
```

## ⏳ VACUUM and the retention window

`VACUUM` deletes unreferenced files older than `delta.deletedFileRetentionDuration` (**7 days** by default). Right after the `REORG`, `VACUUM ... DRY RUN` lists nothing: the old files are minutes old. The demo then lowers the window to zero, **only on these demo tables**.

```python run
# DRY RUN first; then, demo only, a zero-hour window so VACUUM removes the old files now
display(spark.sql("VACUUM dp_er_customers DRY RUN"))
for t in ["dp_er_customers", "dp_er_orders", "dp_er_customer_orders"]:
    try:
        spark.sql(f"ALTER TABLE {t} SET TBLPROPERTIES ('delta.deletedFileRetentionDuration' = 'interval 0 hours')")
        spark.sql(f"VACUUM {t}")
    except Exception as e:
        print(f"{t}: VACUUM refused here, the files go after the normal window.", str(e).splitlines()[0][:150])
    finally:
        spark.sql(f"ALTER TABLE {t} SET TBLPROPERTIES ('delta.deletedFileRetentionDuration' = 'interval 7 days')")
try:
    n = spark.sql("SELECT count(*) FROM dp_er_customers VERSION AS OF 0 WHERE customer_id = 42").first()[0]
    print("Version 0 is still readable:", n, "row(s) for customer 42")
except Exception as e:
    print("Version 0 cannot be read any more: its files are gone.", str(e).splitlines()[0][:150])
```

Expected: the dry run shows no files, then **"Version 0 cannot be read any more"**. In production, never lower the window: wait 7 days (predictive optimization may run `VACUUM` for you), then check.

```docs
Remove unused data files with VACUUM | https://docs.databricks.com/aws/en/delta/vacuum
VACUUM | https://docs.databricks.com/aws/en/sql/language-manual/delta-vacuum
```

## 🌊 Streaming tables and materialized views

A stream from a Delta table expects **appends only**. A `DELETE` in its source makes the stream fail, unless the read skips change commits. Skipping is not propagating: delete from the streaming table yourself.

```viz compare
{"items": [
  {"icon": "🌊", "title": "Streaming table", "sub": "reads its source as a stream", "color": "blue", "points": ["❌ fails on a DELETE in the source", "✅ read with `skipChangeCommits`", "⚠️ then `DELETE` from the streaming table too"]},
  {"icon": "🧮", "title": "Materialized view", "sub": "recomputed on refresh", "color": "teal", "points": ["✅ handles source deletes by itself", "⚠️ the row stays until the next refresh", "⚠️ purge its old files like any table"]},
  {"icon": "🔁", "title": "Full refresh", "sub": "rebuild a streaming table", "color": "amber", "points": ["⚠️ reprocesses everything", "❌ data past the source's retention is lost"]}
 ]}
```

```python
# Display-only, in a pipeline source file: keep streaming appends, skip commits that delete or update
from pyspark import pipelines as dp

@dp.table(name="dp_customers_stream")
def dp_customers_stream():
    return spark.readStream.option("skipChangeCommits", "true").table("dp_er_customers")
```

```docs
Delta table streaming reads | https://docs.databricks.com/aws/en/structured-streaming/delta-lake
Materialized views | https://docs.databricks.com/aws/en/ldp/concepts/materialized-views
```

## 🧾 The evidence trail

```python run
# The whole erasure, one line per commit, on the source table
display(spark.sql("DESCRIBE HISTORY dp_er_customers")
        .selectExpr("version", "timestamp", "operation", "userName", "operationMetrics")
        .orderBy("version"))
```

Expected, oldest first: `CREATE TABLE AS SELECT`, `DELETE`, the `REORG` rewrite (recorded as an optimize-type operation), `SET TBLPROPERTIES`, `VACUUM START` and `VACUUM END`, then the reset. Each row has the user and the time: this is evidence you can attach to the request. Lesson 080 adds who **read** the table.

## ⚠️ Common mistakes

- ❌ Stopping after `DELETE`: time travel, the change feed and the old files still hold the person.
- ❌ Running `REORG` and calling it done: old files stay until `VACUUM` after the retention window.
- ❌ Deleting in bronze only. Silver copies, feature tables and exports keep the person.
- ❌ Forgetting the sources outside Delta: landing files in a volume, a Kafka topic, backups.
- ❌ Lowering `delta.deletedFileRetentionDuration` on production tables: long readers and streams break.

## 🧭 Cheat sheet

| Step | Command | What it proves |
|---|---|---|
| Delete | `DELETE FROM t WHERE id = 42` | gone from the current version |
| Propagate | `MERGE ... USING (table_changes(...) WHERE _change_type = 'delete') ... WHEN MATCHED THEN DELETE` | gone from the copies |
| Rewrite | `REORG TABLE t APPLY (PURGE)` | current files hold no deleted rows |
| Purge | `VACUUM t` after 7 days | old files deleted, time travel to them fails |
| Prove | `count(*) = 0` and `DESCRIBE HISTORY t` | evidence for the request |

```sql
-- Clean-up (optional)
-- DROP TABLE dp_er_customers; DROP TABLE dp_er_orders; DROP TABLE dp_er_customer_orders; DROP TABLE dp_er_region_sales;
```
