---
title: "From write to OPTIMIZE: the life of a table's files"
summary: Follow the data files of a Delta table from the first write to compaction and clean-up. See the statistics Delta records for every file, why small files pile up, and what optimized writes, auto compaction, OPTIMIZE, predictive optimization and VACUUM each do about it.
icon: 🗂️
level: Intermediate
minutes: 12
group: Delta Lake internals
tags: [Delta Lake, Statistics, Data skipping, OPTIMIZE, Predictive optimization, VACUUM]
---
# From write to OPTIMIZE: the life of a table's files

> Every write leaves new Parquet files behind, and every file arrives with a small report card in the transaction log. How many files there are, and what their report cards say, decides how fast the table reads.

**The one idea to remember:** Delta collects **min, max and null counts per file at write time**, and readers skip files with them. Small files and wide value ranges both weaken that, so the platform keeps rewriting files: on write, after write, and in the background.

## 🗂️ Every write adds files

A file is written by one task. A batch job with 4 write tasks makes at least 4 files; a stream that commits every 30 seconds makes new files every 30 seconds. Nothing is ever appended to an existing file.

```viz files
{"title": "orders/  (a table that is written all day)",
 "steps": [
  {"label": "CREATE TABLE", "note": "Version 0: schema only, no data files.", "add": [{"path": "_delta_log/00000000000000000000.json", "tag": "v0 · metaData"}]},
  {"label": "Nightly batch", "note": "4 write tasks, so 4 files. Each `add` action carries the file's statistics.",
   "add": [{"path": "part-00000-a1.parquet", "tag": "180 MB"}, {"path": "part-00001-a2.parquet", "tag": "175 MB"},
           {"path": "part-00002-a3.parquet", "tag": "190 MB"}, {"path": "part-00003-a4.parquet", "tag": "170 MB"},
           {"path": "_delta_log/00000000000000000001.json", "tag": "v1 · add ×4 + stats"}]},
  {"label": "Micro-batch 1", "note": "A stream commits a few thousand rows. Two tasks wrote, so two tiny files.",
   "add": [{"path": "part-00000-b1.parquet", "tag": "310 KB"}, {"path": "part-00001-b2.parquet", "tag": "290 KB"},
           {"path": "_delta_log/00000000000000000002.json", "tag": "v2 · add ×2"}]},
  {"label": "Micro-batch 2", "note": "Again: new files, a new version.",
   "add": [{"path": "part-00000-c1.parquet", "tag": "280 KB"}, {"path": "part-00001-c2.parquet", "tag": "305 KB"},
           {"path": "_delta_log/00000000000000000003.json", "tag": "v3 · add ×2"}]},
  {"label": "A day later", "note": "2,880 micro-batches later the table has thousands of files under 1 MB. Each one costs a file open, a listing entry and its own statistics in the log.",
   "tag": {"part-00001-c2.parquet": "… ×5,760 small files"}}
 ]}
```

Other small-file sources: `MERGE`, `UPDATE` and `DELETE` that rewrite a few rows at a time, partitioning on a high-cardinality column, and `repartition(1000)` before a write.

## 📊 Statistics are written with the file

The writer computes statistics while it writes the file, and stores them in the file's `add` action. No extra scan, no `ANALYZE`.

```viz code
title: _delta_log/00000000000000000002.json (one add action, formatted)
lang: json
---
{"add": {"path": "part-00000-b1.parquet", "size": 317440,
  "modificationTime": 1765380000000, "dataChange": true,
  "stats": "{\"numRecords\": 4210,
             \"minValues\": {\"order_id\": 60001, \"order_date\": \"2026-12-09\"},
             \"maxValues\": {\"order_id\": 64210, \"order_date\": \"2026-12-09\"},
             \"nullCount\": {\"order_id\": 0, \"order_date\": 0, \"discount\": 37}}"}}
---
1 | The file | Path relative to the table folder, and its size in bytes.
2 | dataChange | true for new data. OPTIMIZE writes false: same rows, new files.
3 | numRecords | Row count of this file. `count(*)` without a filter can be answered from the log.
4-5 | min and max | Per column. A filter on `order_date = '2026-11-01'` can skip this file without opening it.
6 | nullCount | `WHERE discount IS NULL` can skip files whose nullCount is 0.
```

- By default stats cover the **first 32 columns** of the schema. Change it with `delta.dataSkippingNumIndexedCols` (a count, depends on column order) or `delta.dataSkippingStatsColumns` (a list of names, wins over the count).
- On Unity Catalog managed tables, predictive optimization also collects stats on frequently filtered columns beyond the first 32.

```docs
Data skipping | https://docs.databricks.com/aws/en/delta/data-skipping
Table properties | https://docs.databricks.com/aws/en/delta/table-properties
```

## 🔍 How a reader uses the stats

`SELECT ... WHERE order_date = '2026-03-15'`. The planner reads the log, compares the filter with every file's range, and only schedules tasks for files that **could** contain a match.

```viz table
{"title": "Files of orders and their order_date range", "columns": ["file", "min order_date", "max order_date", "read?"],
 "rows": [["f1", "2026-01-01", "2026-01-31", ""], ["f2", "2026-02-01", "2026-02-28", ""], ["f3", "2026-03-01", "2026-03-31", ""],
          ["f4", "2026-01-01", "2026-12-31", ""], ["f5", "2026-04-01", "2026-04-30", ""]],
 "steps": [
  {"label": "The ranges", "note": "f1, f2, f3 and f5 were written month by month, so their ranges are narrow. f4 came from a backfill and spans the whole year."},
  {"label": "Apply the filter", "note": "2026-03-15 is outside f1, f2 and f5: **skipped**. It is inside f3 and inside f4.", "upd": {"0": {"read?": "skip"}, "1": {"read?": "skip"}, "4": {"read?": "skip"}, "2": {"read?": "read"}, "3": {"read?": "read"}}, "hl": [2, 3]},
  {"label": "Wide ranges hurt", "note": "f4 has to be read although it may hold no row of that day. A file whose range covers everything can never be skipped. Clustering makes ranges narrow; compaction alone does not.", "hl": [3]}
 ]}
```

The query profile shows this as **files read** versus **files pruned** on the scan node.

## ✍️ Optimized writes and auto compaction

```viz compare
{"items": [{"icon": "🧲", "title": "Optimized writes", "sub": "before the commit", "color": "teal",
            "points": ["Shuffles rows just before writing so each file lands near the target size", "Fewer, bigger files per write, slightly slower write", "✅ always on for MERGE, UPDATE, DELETE", "⚠️ don't add `repartition(n)` before such a write"], "foot": "autoOptimize.optimizeWrite"},
           {"icon": "🧹", "title": "Auto compaction", "sub": "right after the commit", "color": "blue",
            "points": ["Combines small files that were not compacted before", "Runs synchronously on the cluster that wrote", "Appears in history as OPTIMIZE with `auto = true`", "✅ background auto compaction on all UC managed tables"], "foot": "autoOptimize.autoCompact"}]}
```

On **Unity Catalog managed tables** you set none of this: file sizes are tuned automatically, from 256 MB for tables under 2.56 TB up to 1 GB above 10 TB. The properties matter for external tables and legacy workloads.

```docs
Control data file size | https://docs.databricks.com/aws/en/delta/tune-file-size
```

## 📦 OPTIMIZE: bin-packing

`OPTIMIZE` reads small files and writes them back as files close to the target size, filling each new file like a bin. Rows do not change, so readers see the same data before and after.

```viz files
{"title": "orders/  (OPTIMIZE packs small files into bins)",
 "steps": [
  {"label": "Before", "note": "Six small files from the day's micro-batches.",
   "add": [{"path": "part-b1.parquet", "tag": "310 KB"}, {"path": "part-b2.parquet", "tag": "290 KB"}, {"path": "part-c1.parquet", "tag": "280 KB"},
           {"path": "part-c2.parquet", "tag": "305 KB"}, {"path": "part-d1.parquet", "tag": "295 KB"}, {"path": "part-d2.parquet", "tag": "300 KB"},
           {"path": "_delta_log/00000000000000000007.json", "tag": "v7 · add ×2"}]},
  {"label": "OPTIMIZE", "note": "One commit: `remove` for the six files, `add` for one bigger file, all with `dataChange: false`. The new file gets fresh statistics.",
   "add": [{"path": "part-opt-01.parquet", "tag": "1.7 MB, all rows"}, {"path": "_delta_log/00000000000000000008.json", "tag": "v8 · remove ×6, add ×1"}],
   "remove": ["part-b1.parquet", "part-b2.parquet", "part-c1.parquet", "part-c2.parquet", "part-d1.parquet", "part-d2.parquet"]},
  {"label": "OPTIMIZE again", "note": "Nothing to do: bin-packing is idempotent. A second run on the same data rewrites nothing.",
   "tag": {"part-opt-01.parquet": "1.7 MB, unchanged"}},
  {"label": "VACUUM (7 days later)", "note": "The removed files are still on disk for time travel until `VACUUM` deletes those older than the retention window (7 days by default).",
   "delete": ["part-b1.parquet", "part-b2.parquet", "part-c1.parquet", "part-c2.parquet", "part-d1.parquet", "part-d2.parquet"]}
 ]}
```

```docs
Optimize data file layout | https://docs.databricks.com/aws/en/delta/optimize
VACUUM | https://docs.databricks.com/aws/en/sql/language-manual/delta-vacuum
```

## 🤖 Predictive optimization does the maintenance

```viz timeline
{"title": "A managed table on an ordinary day",
 "items": [
  {"label": "00:00", "title": "Writes", "sub": "batches, streams, MERGE", "color": "blue", "note": "Optimized writes size the new files; stats are recorded in each commit."},
  {"label": "00:01", "title": "Auto compaction", "sub": "on the writer", "color": "teal", "note": "Small files left by the write are combined right after the commit."},
  {"label": "later", "title": "OPTIMIZE", "sub": "predictive optimization", "color": "green", "note": "When it predicts a benefit, predictive optimization runs OPTIMIZE on serverless compute: compaction, and incremental clustering for clustered tables. It never runs ZORDER."},
  {"label": "later", "title": "ANALYZE", "sub": "statistics", "color": "purple", "note": "Collects the statistics the optimizer uses for join choices and data skipping."},
  {"label": "+7 days", "title": "VACUUM", "sub": "storage clean-up", "color": "amber", "note": "Deletes files no version inside `delta.deletedFileRetentionDuration` (7 days by default) still needs."}
 ]}
```

It is on by default for Unity Catalog managed tables, runs asynchronously, and is billed as serverless jobs usage. External tables do not get it: schedule `OPTIMIZE`, `VACUUM` and `ANALYZE` yourself there. With predictive optimization, remove your scheduled `OPTIMIZE` jobs.

```docs
Predictive optimization | https://docs.databricks.com/aws/en/optimizations/predictive-optimization
```

## 🎮 Play: files and their statistics

The first frame writes, compacts and vacuums a table. The second filters it and shows which files the statistics let the engine skip.

```sim performance-storyboard#layout
title: Life of a table's files
height: 680
caption: Write batches and micro-batches, then run auto compaction, OPTIMIZE and VACUUM, and watch files appear, become tombstones and disappear.
```

```sim performance-storyboard#stats
title: Statistics and data skipping
height: 680
caption: Change the filter and see which files the min and max values rule out before a single byte is read.
```

## 🧪 Try it: watch files and stats appear

```dataset retail
```

A managed table hides its folder, so this demo writes a Delta table into a **volume**, where Python can list it. Five batches, one month each.

```python run
# Write five monthly batches, then list the data files
import os, json
from pyspark.sql import functions as F

path = data.volume(CATALOG, SCHEMA) + "/life_orders"
dbutils.fs.rm(path, True)   # start fresh when you re-run
for m in range(1, 6):
    batch = spark.table("fact_orders").where(F.year("order_date") == 2025).where(F.month("order_date") == m)
    batch.coalesce(1).write.format("delta").mode("append").save(path)

print(sorted(f for f in os.listdir(path) if f.endswith(".parquet")))
```

```python run
# Print the statistics of every add action in the log
log = path + "/_delta_log"
for name in sorted(f for f in os.listdir(log) if f.endswith(".json")):
    for line in open(os.path.join(log, name)):
        action = json.loads(line)
        if "add" in action:
            s = json.loads(action["add"].get("stats") or "{}")
            print(name[-8:-5], action["add"]["path"][:24], s.get("numRecords"),
                  s.get("minValues", {}).get("order_date"), "->", s.get("maxValues", {}).get("order_date"))
```

Open **See performance** on the first result below to read files read and files pruned on the scan.

```python run
# Filter, compact, and look at the history
display(spark.sql(f"SELECT count(*) AS orders_on_day FROM delta.`{path}` WHERE order_date = '2025-03-15'"))
spark.sql(f"OPTIMIZE delta.`{path}`")
display(spark.sql(f"DESCRIBE HISTORY delta.`{path}`").select("version", "operation", "operationParameters", "operationMetrics"))
display(spark.sql(f"VACUUM delta.`{path}` DRY RUN"))   # nothing yet: the removed files are younger than 7 days
```

## Exercise 1: predict the file count of a managed table

Create a managed table and insert five single-row batches. Predict `numFiles` after the inserts and after `OPTIMIZE`, then check. If the number is already lower than you expected, look for an `OPTIMIZE` with `auto = true` in the history.

```sql todo
-- TODO 1: CREATE OR REPLACE TABLE life_managed from 1,000 orders
-- TODO 2: five INSERT INTO life_managed of one order each
-- TODO 3: DESCRIBE DETAIL, OPTIMIZE, DESCRIBE DETAIL, DESCRIBE HISTORY
```

```sql solution
CREATE OR REPLACE TABLE life_managed AS SELECT * FROM fact_orders WHERE order_id <= 1000;
INSERT INTO life_managed SELECT * FROM fact_orders WHERE order_id = 1001;
INSERT INTO life_managed SELECT * FROM fact_orders WHERE order_id = 1002;
INSERT INTO life_managed SELECT * FROM fact_orders WHERE order_id = 1003;
INSERT INTO life_managed SELECT * FROM fact_orders WHERE order_id = 1004;
INSERT INTO life_managed SELECT * FROM fact_orders WHERE order_id = 1005;

DESCRIBE DETAIL life_managed;   -- numFiles: about 6 (1 + one per insert), unless compaction already ran
OPTIMIZE life_managed;
DESCRIBE DETAIL life_managed;   -- numFiles: 1
DESCRIBE HISTORY life_managed;  -- OPTIMIZE rows; operationParameters.auto tells automatic from manual
```

## Exercise 2: choose the statistics columns

Write one month into a new Delta table, tell Delta to collect statistics only on `order_date` and `customer_id`, append a second month, and print the stats of both commits. Predict what happens to the stats of the **first** file.

```python todo
import os, json
path = data.volume(CATALOG, SCHEMA) + "/life_stats"
dbutils.fs.rm(path, True)
# TODO 1: append January 2025 of fact_orders to path (coalesce(1), format delta)
# TODO 2: ALTER TABLE delta.`{path}` SET TBLPROPERTIES ('delta.dataSkippingStatsColumns' = 'order_date,customer_id')
# TODO 3: append February 2025
# TODO 4: print the stats of every add action in path + "/_delta_log"
```

```python solution
import os, json
path = data.volume(CATALOG, SCHEMA) + "/life_stats"
dbutils.fs.rm(path, True)

def month(m):
    return spark.table("fact_orders").where(f"year(order_date) = 2025 AND month(order_date) = {m}").coalesce(1)

month(1).write.format("delta").mode("append").save(path)
spark.sql(f"ALTER TABLE delta.`{path}` SET TBLPROPERTIES ('delta.dataSkippingStatsColumns' = 'order_date,customer_id')")
month(2).write.format("delta").mode("append").save(path)

log = path + "/_delta_log"
for name in sorted(f for f in os.listdir(log) if f.endswith(".json")):
    for line in open(os.path.join(log, name)):
        action = json.loads(line)
        if "add" in action:
            print(name[-8:-5], sorted(json.loads(action["add"]["stats"])["minValues"]))
# Commit 0: min values for every column. Commit 2: only customer_id and order_date.
# Old files keep their old stats: the property applies to new writes, existing files are not rewritten.

# Clean up the demo data when you are done
# dbutils.fs.rm(path, True); spark.sql("DROP TABLE life_managed")
```

## ⚠️ Common mistakes

- ❌ "OPTIMIZE frees storage." It adds files and only marks the old ones removed. `VACUUM` deletes them later.
- ❌ Filtering on column 40 of a wide table and expecting skipping. Without stats on that column, nothing can be skipped.
- ❌ `repartition(1)` before every write "to avoid small files". One giant file has one wide range and one task to read it.
- ❌ Keeping a nightly `OPTIMIZE` job on a managed table with predictive optimization. You pay twice for the same work.
- ✅ Check `numFiles` and average file size in `DESCRIBE DETAIL`, and files pruned in the query profile.

## 🧭 Cheat sheet

| I want to… | Use |
|---|---|
| Count files and size | `DESCRIBE DETAIL t` |
| See writes, compactions (`auto`) and metrics | `DESCRIBE HISTORY t` |
| Choose stats columns | `delta.dataSkippingStatsColumns` or `delta.dataSkippingNumIndexedCols` |
| Compact now | `OPTIMIZE t` |
| Delete files no version needs | `VACUUM t` (retention: `delta.deletedFileRetentionDuration`) |
| Let the platform do it | Unity Catalog managed table + predictive optimization |
