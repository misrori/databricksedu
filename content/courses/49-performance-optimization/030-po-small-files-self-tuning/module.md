---
title: "Demo: small files and self-tuning tables"
summary: Stage a real small-file explosion on a non-managed Delta path, read the damage with DESCRIBE DETAIL (numFiles, sizeInBytes) and DESCRIBE HISTORY, compact it with OPTIMIZE, then watch a Unity Catalog managed table right-size itself. Learn what optimized writes, auto compaction, file-size autotuning and predictive optimization do for you, why partitioning is now the exception, and which legacy knobs to retire.
icon: 🧹
level: Advanced
minutes: 30
group: Layout
kind: demo
tags: [Small files, OPTIMIZE, DESCRIBE DETAIL, Predictive optimization, Auto compaction, Managed tables]
---
# Demo: small files and self-tuning tables

> Thousands of tiny files, or a few giant ones, slow down every scan, shuffle and `MERGE`. On Unity Catalog managed tables the platform now fixes this for you. Here you make the problem on purpose, measure it, fix it by hand once, and then see the managed table do it on its own.

**The one idea to remember:** on managed tables you **verify** the layout with `DESCRIBE DETAIL` instead of tuning it. File count and average file size tell you in one line whether the table is healthy.

## 🧰 Helpers and data

The helper cell defines the course functions. `perf_tables()` reuses the `po_` tables if an earlier lesson built them.

<!--HELPERS-->

```python run
# Reuse (or build) the po_ tables
perf_tables()
```

You should see every table marked `kept` if you ran the previous demo, otherwise `built` after 2 to 4 minutes.

## 🐜 The small-file problem

The engine packs file bytes into read tasks of about 128 MB and pays a fixed cost to open every file. Files far below that size spend more time being opened than being read.

```viz compare
{"title": "The same rows, three layouts",
 "items": [
  {"icon": "🐜", "title": "Thousands of tiny files", "sub": "KB each", "color": "red",
   "points": ["❌ thousands of tiny tasks", "❌ time goes to opening and listing files", "❌ more metadata to track for DML"]},
  {"icon": "📦", "title": "Right-sized files", "sub": "256 MB and up on managed tables", "color": "green",
   "points": ["✅ full tasks, real work", "✅ per-file statistics still skip data", "✅ what autotuning aims for"]},
  {"icon": "🐘", "title": "One giant file", "sub": "repartition(1)", "color": "amber",
   "points": ["❌ one set of min/max statistics", "❌ few tasks, idle cores", "❌ every filter opens it"]}
 ]}
```

Small files come from high-parallelism writes, frequent small appends and streaming micro-batches, over-partitioning, and many small DML operations on tables nobody compacts.

```sim performance-storyboard#layout
title: Life of a table's files
height: 720
caption: Append small batches, run OPTIMIZE, and watch the file count, average size and task count change.
```

## 💥 Stage a file explosion

To see the problem, write 10 million orders to a **non-managed** Delta path in your volume, forced into 300 files. A managed table would quietly compact them before you could look.

```python run
# Write po_orders to a plain Delta path as 300 files (the "before")
SMALL_PATH = f"{VOLUME_PATH}/po_small_files/orders"
(spark.table("po_orders")
      .repartition(300)
      .write.format("delta").mode("overwrite").save(SMALL_PATH))
before = file_report(SMALL_PATH)
```

Expect **300 files**, about **200 MB** in total, so an average of about **0.7 MB per file**. The platform targets 256 MB or more per file on managed tables: these files are hundreds of times too small.

```docs
Review Delta table details with DESCRIBE DETAIL | https://docs.databricks.com/aws/en/tables/operations/table-details
```

## 📜 Read the commit in the history

`DESCRIBE DETAIL` shows the current state. `DESCRIBE HISTORY` shows how it got there, one row per commit, with metrics in `operationMetrics`.

```python run
# One row per commit; operationMetrics holds numFiles, numOutputRows, ...
display(spark.sql(f"DESCRIBE HISTORY delta.`{SMALL_PATH}`")
             .select("version", "timestamp", "operation", "operationMetrics")
             .orderBy("version", ascending=False))
```

The top row is a `WRITE` with `numFiles` = **300** and `numOutputRows` = **10000000**. If you ran the cell before, older versions sit below it: an overwrite adds a commit, it does not erase history.

```docs
Table history | https://docs.databricks.com/aws/en/tables/history
DESCRIBE HISTORY | https://docs.databricks.com/aws/en/sql/language-manual/delta-describe-history
```

## 🏠 The same rows in a managed table

Now write the exact same rows to a Unity Catalog managed table. No file-size property, no `OPTIMIZE`.

```python run
# Same rows, written as a managed table
spark.read.format("delta").load(SMALL_PATH).write.mode("overwrite").saveAsTable("po_orders_managed")
after = file_report("po_orders_managed")
```

Expect far fewer files than 300 (often fewer than 20), each tens of MB, and the same 10 million rows. Two things help: the reader packs small inputs into full tasks, and managed tables use optimized writes and file-size autotuning. You set nothing and you check the result.

## 🧹 Compact it by hand with OPTIMIZE

Nothing maintains a plain path for you: predictive optimization only covers Unity Catalog managed tables. So run `OPTIMIZE` yourself.

```python run
# OPTIMIZE the path, then measure again
try:
    display(spark.sql(f"OPTIMIZE delta.`{SMALL_PATH}`"))
    after_opt = file_report(SMALL_PATH)
    print(f"{before['numFiles']} files -> {after_opt['numFiles']} files")
except Exception as e:
    print(f"OPTIMIZE on a volume path was refused here: {type(e).__name__}: {str(e).splitlines()[0][:200]}")
    print("The managed-table steps below show the same effect.")
```

Expect the 300 files to become **1 or 2** files of about 100 to 200 MB. The `OPTIMIZE` result shows `numFilesRemoved` 300 and `numFilesAdded` 1 or 2. The 300 small files are only marked removed; `VACUUM` deletes them later.

```docs
OPTIMIZE | https://docs.databricks.com/aws/en/sql/language-manual/delta-optimize
Optimize data file layout | https://docs.databricks.com/aws/en/delta/optimize
```

## 🧩 Many small appends, then OPTIMIZE

The common real-life cause is many small writes. Append 16 small batches to a managed table and count the files after each step.

```python run
# 1 create + 15 small INSERTs of 20,000 orders each
spark.sql("CREATE OR REPLACE TABLE po_small_appends AS SELECT * FROM po_orders WHERE order_id <= 20000")
for b in range(1, 16):
    spark.sql(f"""INSERT INTO po_small_appends SELECT * FROM po_orders
                  WHERE order_id > {b * 20000} AND order_id <= {(b + 1) * 20000}""")
file_report("po_small_appends")
```

Expect about **16 files** of well under 1 MB: each commit wrote at least one file. Synchronous auto compaction waits for more small files than this (about 50) before it acts. If your count is already lower, background compaction got there first.

```sql run
-- Compact the managed table, then look at its history
OPTIMIZE po_small_appends;
DESCRIBE HISTORY po_small_appends;
```

The newest history row is `OPTIMIZE` with `numRemovedFiles` about **16** and `numAddedFiles` **1**. On a real managed table, predictive optimization runs this for you when it pays off.

```viz files
{"title": "po_small_appends/",
 "steps": [
  {"label": "CREATE", "note": "The first 20,000 orders: one small file.", "add": [{"path": "part-00000.parquet", "tag": "0.4 MB"}, {"path": "_delta_log/00000000000000000000.json", "tag": "v0"}]},
  {"label": "15 INSERTs", "note": "Each commit adds at least one more small file.", "add": [{"path": "part-00001.parquet", "tag": "0.4 MB"}, {"path": "part-00002.parquet", "tag": "0.4 MB"}, {"path": "part-00015.parquet", "tag": "0.4 MB"}, {"path": "_delta_log/00000000000000000015.json", "tag": "v15"}]},
  {"label": "OPTIMIZE", "note": "One new file replaces them. The old files leave the table but stay on disk.", "add": [{"path": "part-opt-00000.parquet", "tag": "7 MB"}, {"path": "_delta_log/00000000000000000016.json", "tag": "v16 · OPTIMIZE"}], "remove": ["part-00000.parquet", "part-00001.parquet", "part-00002.parquet", "part-00015.parquet"]},
  {"label": "VACUUM", "note": "After the retention period, VACUUM deletes the unreferenced files.", "delete": ["part-00000.parquet", "part-00001.parquet", "part-00002.parquet", "part-00015.parquet"]}
 ]}
```

## ⚙️ What managed tables tune for you

Four mechanisms work on Unity Catalog managed tables without a property. Step through a write.

```viz flow
{"title": "One write to a managed table",
 "nodes": [{"icon": "✍️", "title": "Write", "sub": "INSERT, MERGE, CTAS", "color": "gray"},
           {"icon": "🔀", "title": "Optimized writes", "sub": "during the write", "color": "blue"},
           {"icon": "🧲", "title": "Auto compaction", "sub": "after the commit", "color": "teal"},
           {"icon": "📐", "title": "Autotuned size", "sub": "256 MB to 1 GB", "color": "purple"},
           {"icon": "🕒", "title": "Ingestion time clustering", "sub": "unpartitioned tables", "color": "green"}],
 "edges": ["rows shuffled", "commit", "target", "order kept"],
 "steps": [
  {"label": "Write", "focus": [0], "note": "Your code writes as usual. No file-size property, no repartition."},
  {"label": "Optimized writes", "focus": [1], "note": "Rows are shuffled just before writing so each file lands near the target size, instead of one file per task."},
  {"label": "Auto compaction", "focus": [2], "note": "After the commit, small files that were never compacted are merged. Always on for MERGE, UPDATE and DELETE."},
  {"label": "Autotuning", "focus": [3], "note": "The target is 256 MB below 2.56 TB of table size, growing to 1 GB at 10 TB and above."},
  {"label": "Clustering by load time", "focus": [4], "note": "Rows stay grouped by when they arrived, so time filters prune well without partitions."}]}
```

Each file carries min and max statistics per column. Right-sized files keep those statistics selective, which is what data skipping uses.

```sim performance-storyboard#stats
title: File statistics and data skipping
height: 720
caption: Change the filter and see which files the min/max statistics let the engine skip.
```

```docs
Control data file size | https://docs.databricks.com/aws/en/delta/tune-file-size
Unity Catalog managed tables | https://docs.databricks.com/aws/en/tables/managed
```

## 🤖 Predictive optimization runs the maintenance

Predictive optimization decides when `OPTIMIZE`, `VACUUM` and `ANALYZE` pay off on managed tables and runs them on serverless compute. It is asynchronous, so do not expect a compaction the moment you write.

```python run
# Is predictive optimization on for this table? Which operations did it run in this schema?
display(spark.sql("DESCRIBE TABLE EXTENDED po_orders_managed")
             .filter("col_name ILIKE '%predictive%'"))
po_ops = safe_system_sql(f"""
SELECT start_time, table_name, operation_type, operation_status, usage_unit, usage_quantity
FROM system.storage.predictive_optimization_operations_history
WHERE catalog_name = current_catalog() AND schema_name = current_schema()
ORDER BY start_time DESC LIMIT 20""", "system.storage.predictive_optimization_operations_history")
if po_ops is not None:
    display(po_ops)
```

Expect a `Predictive Optimization` row such as `ENABLE (inherited from METASTORE ...)`. The history may be empty for hours: the table lags, and new tables wait to be picked. `operation_type` uses `COMPACTION`, `CLUSTERING`, `VACUUM` and `ANALYZE`, not the word `OPTIMIZE`; cost is in `ESTIMATED_DBU`.

> 🎯 **Exam tip:** predictive optimization covers **Unity Catalog managed** tables only. External tables (and plain paths like the one above) still need your own `OPTIMIZE`, `VACUUM` and `ANALYZE` jobs. And when it runs `OPTIMIZE`, it never runs `ZORDER`.

```docs
Predictive optimization | https://docs.databricks.com/aws/en/optimizations/predictive-optimization
Predictive optimization system table | https://docs.databricks.com/aws/en/admin/system-tables/predictive-optimization
```

## 📏 Partitioning is now the exception

Partitioning a column with many values scatters data into tiny per-value folders: a direct cause of small files. Current guidance by table size:

| Table size | Layout |
|---|---|
| under 1 TB | do not partition: ingestion time clustering and self-tuning |
| 1 TB to 100 TB | liquid clustering instead of partitioning |
| 100 TB and more | partitioning might help; try liquid clustering first |
| any partitioned table | each partition should hold at least 1 GB |

> 🎯 **Exam tip:** "partition by date" on a 50 GB table is the wrong answer in a scenario question. It creates many small partitions; the expected answer is no partitioning or liquid clustering.

```docs
When to partition tables | https://docs.databricks.com/aws/en/tables/partitions
```

## ⚠️ Common mistakes and legacy habits

- ❌ Nightly `OPTIMIZE` and `VACUUM` crons on managed tables: predictive optimization already runs them.
- ❌ `delta.targetFileSize` by habit, or `.repartition(1)` / `coalesce(n)` before a write: autotuning and optimized writes size files for you.
- ❌ Partitioning small and mid-size tables by date out of habit.
- ❌ Expecting predictive optimization to maintain an external table or a volume path.
- ❌ Reading `numFiles` without `sizeInBytes`: judge the **average** file size.
- ❌ Expecting `OPTIMIZE` to free storage at once (that is `VACUUM`), or looking for `operation_type = 'OPTIMIZE'` (it is `COMPACTION` or `CLUSTERING`).

```sql run
-- Optional clean-up of this demo (the po_ base tables are kept for later lessons)
-- DROP TABLE IF EXISTS po_orders_managed; DROP TABLE IF EXISTS po_small_appends;
SELECT 'uncomment the line above to clean up' AS note;
```

## 🧭 Cheat sheet

| Need | Command |
|---|---|
| File count and size now | `DESCRIBE DETAIL t` → `numFiles`, `sizeInBytes` |
| How it got there | `DESCRIBE HISTORY t` → `operationMetrics` |
| Compact by hand | `OPTIMIZE t` (external tables, paths) |
| Is predictive optimization on? | `DESCRIBE TABLE EXTENDED t` → Predictive Optimization |
| What it ran | `system.storage.predictive_optimization_operations_history` |
| Target file size on managed tables | autotuned: 256 MB up to 1 GB |
| Partition? | not under 1 TB; at least 1 GB per partition |
