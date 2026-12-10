---
title: "REORG TABLE … APPLY (PURGE): apply the deletion vectors for real"
summary: See why rows deleted with deletion vectors are still inside the Parquet files, what REORG TABLE … APPLY (PURGE) rewrites and what it leaves alone, how it differs from OPTIMIZE and VACUUM, and how the three steps DELETE, REORG and VACUUM remove data from storage.
icon: 🧹
level: Intermediate
minutes: 10
group: Delta Lake internals
tags: [Delta Lake, Deletion vectors, REORG, VACUUM, Data privacy]
---
# REORG TABLE … APPLY (PURGE): apply the deletion vectors for real

> With deletion vectors, a `DELETE` only **marks** rows. Queries skip them, but the bytes stay inside the Parquet file. `REORG TABLE … APPLY (PURGE)` is the command that rewrites those files, so the deleted rows really leave the data files.

**The one idea to remember:** `REORG … APPLY (PURGE)` rewrites **exactly the files that hold soft-deleted data**, each one on its own, and leaves every other file alone. The old files stay on storage until `VACUUM` deletes them.

## 🧷 Soft-deleted is not deleted

A deletion vector is a small `.bin` file that lists the deleted row positions of one data file. Readers load both and skip the marked rows (merge-on-read). That makes `DELETE`, `UPDATE` and `MERGE` cheap, but it leaves two things behind:

- the deleted rows are **still stored** in the live Parquet files, and
- every read pays a little extra work to apply the vectors.

Data is also soft-deleted when you drop a column on a table with column mapping: `ALTER TABLE … DROP COLUMN` only changes the schema, and the column values stay in the files.

```sim delta-storyboard#reorg
title: REORG TABLE … APPLY (PURGE)
height: 700
caption: Run REORG on four files and see which ones it rewrites, compare it with OPTIMIZE and VACUUM, then follow one erased customer through DELETE, REORG and VACUUM.
```

## 🧹 What REORG does

```sql
REORG TABLE main.sales.orders APPLY (PURGE);

-- only some partitions of a partitioned table
REORG TABLE main.sales.orders WHERE order_date >= '2026-11-01' APPLY (PURGE);
```

```viz files
{"title": "orders/  (REORG TABLE orders APPLY (PURGE))",
 "steps": [
  {"label": "Before", "note": "Three data files. Two of them have a deletion vector: their marked rows are hidden, but still stored.",
   "add": [{"path": "part-00001.snappy.parquet", "tag": "1 GB · 3 rows marked"},
           {"path": "fJ/deletion_vector_1a.bin", "tag": "vector of part-00001"},
           {"path": "part-00002.snappy.parquet", "tag": "40 MB · no vector"},
           {"path": "part-00003.snappy.parquet", "tag": "1 GB · 1 row marked"},
           {"path": "fJ/deletion_vector_3c.bin", "tag": "vector of part-00003"},
           {"path": "_delta_log/00000000000000000007.json", "tag": "v7 · DELETE"}]},
  {"label": "Rewrite", "note": "REORG reads the log, finds the files with a deletion vector and rewrites **each one on its own** without the marked rows. `part-00002` has no vector and is not touched.",
   "add": [{"path": "part-00011.snappy.parquet", "tag": "new · part-00001 without 3 rows"},
           {"path": "part-00013.snappy.parquet", "tag": "new · part-00003 without 1 row"}]},
  {"label": "Commit", "note": "One commit, `operation: REORG`: a `remove` for each old file and its vector, an `add` for each new file, all with `dataChange: false`. The table shows the same rows as before.",
   "add": [{"path": "_delta_log/00000000000000000008.json", "tag": "v8 · REORG"}],
   "remove": ["part-00001.snappy.parquet", "fJ/deletion_vector_1a.bin", "part-00003.snappy.parquet", "fJ/deletion_vector_3c.bin"]},
  {"label": "VACUUM", "note": "After the retention period (7 days by default), `VACUUM` deletes the removed files. Only now are the deleted rows gone from storage.",
   "add": [{"path": "_delta_log/00000000000000000009.json", "tag": "v9 · VACUUM START"}],
   "delete": ["part-00001.snappy.parquet", "fJ/deletion_vector_1a.bin", "part-00003.snappy.parquet", "fJ/deletion_vector_3c.bin"]}
 ]}
```

Three details are worth knowing:

- **Each file is rewritten on its own.** REORG does not merge small files and does not re-sort rows. That is the job of `OPTIMIZE`.
- **It is safe to run again.** If no file has soft-deleted data, REORG writes no new version.
- **`dataChange: false`.** The rows the table returns do not change, so streams that read the table do not see the commit as new data.

## ⚖️ REORG, OPTIMIZE or VACUUM?

```viz compare
{"title": "Three maintenance commands, three questions",
 "items": [
  {"icon": "🧹", "title": "REORG … APPLY (PURGE)", "color": "purple", "points": ["Question: are deleted rows still in live files?", "Rewrites every file with soft-deleted data, whatever its size", "Leaves files without deleted rows alone", "Use it when data must leave the files: erasure, DROP COLUMN"]},
  {"icon": "🗜️", "title": "OPTIMIZE", "color": "blue", "points": ["Question: are the files the right size and layout?", "Compacts small files (and clusters them on liquid tables)", "Files it rewrites lose their vectors on the way", "A big file with a few deleted rows may be left as it is"]},
  {"icon": "🧽", "title": "VACUUM", "color": "teal", "points": ["Question: which old files can be deleted?", "Rewrites nothing", "Deletes files that no version inside the retention period uses", "The second half of every purge"]}
 ]}
```

`OPTIMIZE` and predictive optimization keep tables with many deletion vectors fast to read. They are not a promise that one particular deleted row is gone: use `REORG … APPLY (PURGE)` for that.

## 🗑️ Right to erasure in three commands

```viz flow
{"title": "Where is customer 42 still stored?",
 "nodes": [{"icon": "🗑️", "title": "DELETE", "sub": "row hidden by a vector", "color": "red", "items": ["still in the live file", "time travel returns it"]},
           {"icon": "🧹", "title": "REORG … PURGE", "sub": "live files are clean", "color": "purple", "items": ["still in removed files", "time travel still returns it"]},
           {"icon": "🧽", "title": "VACUUM", "sub": "after retention", "color": "green", "items": ["old files deleted", "gone from the table's storage"]}],
 "edges": ["rewrite the files", "delete the old files"],
 "steps": [{"label": "DELETE", "focus": [0], "note": "Queries no longer see the row, but the bytes are still in the live Parquet file."},
           {"label": "REORG", "focus": [1], "note": "New files without the row replace the old ones. The old files are only removed in the log."},
           {"label": "VACUUM", "focus": [2], "note": "Once no version inside the retention period needs them, the old files are deleted from storage."}]}
```

The table's files are only one copy. Change data feed files, shallow and deep clones, exports and the bronze source can still hold the same person. The Data Privacy course follows the whole path.

## 🧪 Try it

```sql run
-- A small table with deletion vectors, one DELETE, then REORG
CREATE OR REPLACE TABLE reorg_demo (id INT, customer STRING)
TBLPROPERTIES ('delta.enableDeletionVectors' = true);
INSERT INTO reorg_demo VALUES (1, 'Ann'), (2, 'Bob'), (3, 'Cy');
INSERT INTO reorg_demo VALUES (4, 'Dee'), (5, 'Eve');

DELETE FROM reorg_demo WHERE customer = 'Ann';
REORG TABLE reorg_demo APPLY (PURGE);

DESCRIBE HISTORY reorg_demo;
-- The REORG row: numDeletionVectorsRemoved = 1, one file removed and one added.
-- The file with Dee and Eve had no deletion vector, so REORG did not touch it.
```

```sql run
-- Time travel still finds Ann: the old file is removed in the log, not deleted from storage
SELECT * FROM reorg_demo VERSION AS OF 2 WHERE customer = 'Ann';

-- Clean up when you are done
-- DROP TABLE reorg_demo;
```

## Exercise 1: what REORG rewrites

A table has 200 data files. 30 of them have a deletion vector, and 12 of those 30 are smaller than 10 MB. You run `REORG TABLE t APPLY (PURGE)`. How many files does it rewrite, and how many data files does the current version have afterwards?

```sql solution
-- REORG rewrites the 30 files with a deletion vector, each on its own: 30 old files out, 30 new files in
-- (fewer only if a file had all of its rows deleted). The current version still has about 200 files.
-- It does not merge the 12 small files: compacting them is OPTIMIZE's job.
```

## ⚠️ Common mistakes

- ❌ "`REORG` deleted the data from storage." It wrote new files. The old ones stay until `VACUUM`, and time travel can read them.
- ❌ "`REORG` compacts my small files." It rewrites each file with soft-deleted data on its own. Use `OPTIMIZE` for file size.
- ❌ Relying on `OPTIMIZE` for an erasure request. It may leave a big file with a few deleted rows untouched.
- ✅ For data that must physically go: `DELETE`, `REORG … APPLY (PURGE)`, then `VACUUM` after the retention period.

```docs
REORG TABLE | https://docs.databricks.com/aws/en/sql/language-manual/delta-reorg-table
Deletion vectors | https://docs.databricks.com/aws/en/delta/deletion-vectors
GDPR and CCPA compliance with Delta Lake | https://docs.databricks.com/aws/en/security/privacy/gdpr-delta
```
