---
title: "Demo: Inside a checkpoint"
summary: "Run the three flows yourself as Auto Loader streams with their checkpoints in your volume, and open them: metadata, offsets, commits and the file index. Add a file and see only one checkpoint move, let a bad file stop a stream and find the offsets file without its commit, see why a good file waits, and watch the commit appear after the fix."
icon: 🗂️
level: Advanced
minutes: 8
group: Multi-flow demo
kind: demo
tags: [Structured Streaming, Checkpoints, Auto Loader, Flows]
---
# Demo: Inside a checkpoint

> A flow remembers what it has read in its **checkpoint**. In a pipeline you cannot open it. So here we run the same three flows ourselves, with each checkpoint in a folder of the volume, and look inside.

**The one idea to remember:** a batch writes **offsets/n** (what it will read) **before** it runs and **commits/n after** its rows are in the table. offsets/n without commits/n means: this batch failed, and it is replayed first.

## 🔒 Why our own streams

> In Lakeflow Spark Declarative Pipelines there is a checkpoint for each flow, but "these checkpoint locations are internal to the pipeline and are not accessible to the users". A flow is a Structured Streaming query, so its checkpoint has the same layout as the one below.

The Setup gave us `run_stream(src)`: an Auto Loader stream from `_checkpoint_demo/<src>/` into `cp_orders_bronze`, with the same rule as the pipeline (no `order_id`: stop) and its checkpoint in `_checkpoints/<src>_flow/`.

```docs
Recover from streaming checkpoint failure | https://docs.databricks.com/aws/en/ldp/recover-streaming
Structured Streaming checkpoints | https://docs.databricks.com/aws/en/structured-streaming/checkpoints
```

## 🗂️ What a checkpoint holds

```viz tree
{"root": {"icon": "🗂️", "label": "_checkpoints/web_flow/", "sub": "one folder per flow", "color": "navy", "children": [
   {"icon": "📄", "label": "metadata", "sub": "the stream id, written once", "color": "gray"},
   {"icon": "📁", "label": "offsets/0, 1, 2 ...", "sub": "BEFORE a batch: what it will read", "color": "blue"},
   {"icon": "📁", "label": "commits/0, 1, 2 ...", "sub": "AFTER a batch: its rows are in the table", "color": "green"},
   {"icon": "📁", "label": "sources/0/", "sub": "Auto Loader's index of discovered files (RocksDB)", "color": "purple"},
   {"icon": "📁", "label": "state/", "sub": "only for aggregations, joins, dedup", "color": "amber"}]}}
```

```sim pipelines-storyboard#checkpoint
title: Inside a checkpoint
height: 760
caption: The same three flows in the storyboard. Run updates, add a bad store file, then a good one.
```

## ▶️ Three flows, three checkpoints

Start from scratch: one good file per source, then run each flow once.

```python run
# Fresh sources, then one run of each flow
reset_checkpoint_demo()
for src in SOURCES:
    run_stream(src)
for src in SOURCES:
    show_checkpoint(src)
```

> **Expected:** three folders, each with `metadata`, `offsets/` and `commits/` holding batch `0`, and `sources/`. `cp_orders_bronze` has 1,500 rows.

## 📄 metadata and a commit

```python run
# The stream id, and the commit of batch 0 of web_flow
cat(f"{CP_ROOT}/web_flow/metadata")
cat(f"{CP_ROOT}/web_flow/commits/0")
```

`metadata` holds the stream's id. A commit file is tiny: a version line and a little JSON. It means only one thing: **batch 0 is done**, its rows are in the table.

## 📜 An offsets file, line by line

```python run
# What batch 0 of web_flow planned to read
cat(f"{CP_ROOT}/web_flow/offsets/0")
```

```viz code
title: offsets/0 (the shape; your values differ)
lang: text
---
v1
{"batchWatermarkMs":0,"batchTimestampMs":1765270000000,"conf":{...}}
{...the source offset of Auto Loader...}
---
1 | version | The format of this file.
2 | batch metadata | When the batch was planned, and the settings it ran with.
3 | source offset | One line per source: where in Auto Loader's file index this batch ends. The files up to it are this batch's input.
```

The source offset points into `sources/0/`, the file index. Together they pin the exact list of files of batch 0.

## 📋 Which files has a flow read?

`cloud_files_state` reads the file index of an Auto Loader checkpoint.

```python run
# The files web_flow knows about, and when they were committed
display(spark.sql(f"SELECT path, commit_time FROM cloud_files_state('{CP_ROOT}/web_flow')"))
```

> **Expected:** one file, with a commit time. A file that is discovered but not yet committed has no commit time.

```docs
cloud_files_state | https://docs.databricks.com/aws/en/sql/language-manual/functions/cloud_files_state
```

## 📥 A new web file: only web_flow moves

```python run
# One new web file, then run all three flows
land_good("web", base=CP_LANDING)
for src in SOURCES:
    run_stream(src)
for src in SOURCES:
    show_checkpoint(src)
display(spark.sql(f"SELECT path, commit_time FROM cloud_files_state('{CP_ROOT}/web_flow')"))
```

> **Expected:** `web_flow` now has `offsets/0, 1` and `commits/0, 1`. `app_flow` and `store_flow` still end at `0`: they found nothing new and wrote no batch. The web file index lists two files, both committed.

## 💥 A bad store file: offsets without a commit

```python run
# 3 of 300 store rows have no order_id: the batch fails
land_breaking("store", base=CP_LANDING)
run_stream("store")
show_checkpoint("store")
cat(f"{CP_ROOT}/store_flow/offsets/1")
```

> **Expected:** `💥 store_flow failed`. `offsets/0, 1` but `commits/0` only: batch 1 was planned, then failed, so it was never committed. None of its 300 rows is in `cp_orders_bronze`.

## ➕ A good store file waits

```python run
# A correct file arrives. Run again.
land_good("store", base=CP_LANDING)
run_stream("store")
show_checkpoint("store")
cat(f"{CP_ROOT}/store_flow/offsets/1")
display(spark.sql(f"SELECT path, commit_time FROM cloud_files_state('{CP_ROOT}/store_flow')"))
```

> **Expected:** failed again. On restart the stream finds offsets/1 without commits/1 and **re-runs batch 1 with the same input**: the bad file. offsets/1 is unchanged. The good file waits for batch 2. In the file index, the store files after the first have no commit time.

## 🛠️ Fix the code, watch the commits appear

Same checkpoint, new code: the rule now filters out rows without an id instead of stopping.

```python run
# rule DROP: rows without order_id are left out; batch 1 can complete, then batch 2
run_stream("store", rule="DROP")
show_checkpoint("store")
display(spark.sql(f"SELECT channel, count(*) AS rows, count(DISTINCT source_file) AS files FROM {CP_TABLE} GROUP BY channel ORDER BY channel"))
```

> **Expected:** `commits/1` appears (batch 1: 297 rows), then batch 2 reads the good file (500 rows). Store: 1,297 rows. The checkpoint did not change; the code did. That is why "fix the code, rerun" works.

```docs
Structured Streaming triggers (failed batches) | https://docs.databricks.com/aws/en/structured-streaming/triggers
Auto Loader in production | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/production
```

## 🧭 Cheat sheet

| You see | It means |
|---|---|
| offsets/n and commits/n | batch n is done |
| offsets/n, no commits/n | batch n failed; it runs first next time |
| no new offsets after a run | no new files for this flow |
| a renamed flow / new folder | a new checkpoint: everything is read again |

```python run
# Clean-up of the deep-dive (the pipeline demo is not touched)
# shutil.rmtree(CP_LANDING, ignore_errors=True); shutil.rmtree(CP_ROOT, ignore_errors=True)
# spark.sql(f"DROP TABLE IF EXISTS {CP_TABLE}")
```
