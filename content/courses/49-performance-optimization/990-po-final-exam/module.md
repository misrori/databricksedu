---
title: "Final exam: Databricks Performance Optimization"
summary: Review what exam questions ask about measuring, file layout, liquid clustering, caching, shuffle, skew, spill, joins, Python UDFs, serverless, Photon and cost, learn the traps they like, and test yourself with 20 scenario questions across the whole course.
icon: 🎓
level: Advanced
minutes: 30
group: Final exam
kind: exam
tags: [Performance, Exam, Data Engineer Professional, Query profile, Liquid clustering, Joins, Photon, Cost]
---
# Final exam: Databricks Performance Optimization

> Performance questions rarely ask for a setting. They describe a slow or expensive workload, give you one symptom, and offer four fixes: one addresses the cause, the others add compute, add a knob or add a cache.

**The one idea to remember:** for every scenario ask **what the profile shows** (the symptom), **what the platform already did** (AQE, Photon, predictive optimization) and **what is left** (less data read, less data moved, work kept in the engine). The wrong answers usually skip the first question and buy compute.

## 📋 What the exam asks

| Topic | Typical question |
|---|---|
| Measure | which metric, which tool, how to benchmark fairly |
| Layout | small files, managed tables, partitioning vs liquid clustering, data skipping |
| Caching | which cache answered, why `.cache()` is rarely the answer |
| Workload patterns | shuffle, skew, spill, row explosion: name it from the symptom |
| Joins | broadcast hash vs sort-merge vs shuffled hash vs nested loop, hints |
| Code and compute | driver traps, UDF choice, serverless gates, Photon, cost |

## 🔄 The course in one picture

```viz flow
{"nodes": [{"icon": "📏", "title": "Measure", "sub": "profile, insights, history", "color": "blue"},
           {"icon": "🗂️", "title": "Layout", "sub": "files, clustering, caches", "color": "teal"},
           {"icon": "🔀", "title": "Workload", "sub": "shuffle, joins, skew", "color": "amber"},
           {"icon": "🐍", "title": "Code and compute", "sub": "driver, UDFs, Photon", "color": "purple"},
           {"icon": "💰", "title": "Cost", "sub": "DBUs to dollars", "color": "green"}],
 "steps": [{"label": "Measure", "focus": [0], "note": "Lessons 010 and 020: the query profile, performance insights, `system.query.history`, warm-up and median."},
           {"label": "Layout", "focus": [1], "note": "Lessons 030 to 060: small files, self-tuning managed tables, liquid clustering, the cache stack."},
           {"label": "Workload", "focus": [2], "note": "Lesson 070 and the three join modules: what a shuffle moves, how each join strategy works, skew, spill, explosion."},
           {"label": "Code and compute", "focus": [3], "note": "Lessons 080 and 090: work on the driver, Python UDFs off Photon, serverless prerequisites, Photon checks."},
           {"label": "Cost", "focus": [4], "note": "Lessons 100 and 110: usage × list prices, tags and usage policies, task time as the immediate proxy."}]}
```

## 📏 Measure: the traps

- **Profile first.** The query profile names the slow operator; performance insights name the pattern (`DATA_SKEW`, `DATA_SPILL`, `EXPLODING_JOIN`, `COVERAGE_PHOTON`, `DATA_FILE_SIZE`).
- **Honest benchmark:** unique query text (or `use_cached_result = false` on a warehouse), a discarded warm-up, several runs, the **median**, one change at a time.
- `system.query.history` ranks the estate: `total_task_duration_ms`, `read_files` vs `pruned_files`, `shuffle_read_bytes`, `spilled_local_bytes`. It lags minutes, and `statement_text` is redacted for most users.
- A function on a filter column (`year(order_date) = 2025`) blocks data skipping. Write a range on the bare column.

> 🎯 **Exam tip:** a query that returns instantly and has no query profile came from the **result cache**. Benchmarking it measures nothing.

```docs
Query profile | https://docs.databricks.com/aws/en/sql/user/queries/query-profile
Query performance insights | https://docs.databricks.com/aws/en/sql/user/queries/performance-insights
```

## 🗂️ Layout and caching: the traps

```viz compare
{"title": "How should this table be laid out?",
 "items": [
  {"icon": "💧", "title": "Liquid clustering", "sub": "the default choice", "color": "teal", "points": ["✅ cluster by the columns you filter on", "✅ change keys without a rewrite (`OPTIMIZE FULL` reclusters old files)", "✅ `CLUSTER BY AUTO` picks keys on managed tables"]},
  {"icon": "📁", "title": "Partitioning", "sub": "the exception", "color": "amber", "points": ["⚠️ only for very large tables with a low-cardinality filter column", "❌ small partitions = small files", "❌ prunes only on the partition column"]},
  {"icon": "🫙", "title": "Nothing", "sub": "small tables", "color": "gray", "points": ["✅ managed tables compact and size files themselves", "predictive optimization runs OPTIMIZE, VACUUM, ANALYZE"]}
 ]}
```

- Small files: `DESCRIBE DETAIL` shows `numFiles` and `sizeInBytes`. Managed tables use optimized writes and auto compaction; **external** tables still need your own maintenance.
- Caches: **result cache** (whole results, identical text), **disk cache** (data files on local SSD, automatic, `read_io_cache_percent`), **Spark cache** (manual, limited on serverless, almost never the answer).

> 🎯 **Exam tip:** "partition the 50 GB table by date" and "add `.cache()`" are classic wrong answers. Liquid clustering on the filter columns, and the disk cache that is already on, are the expected ones.

```docs
Liquid clustering | https://docs.databricks.com/aws/en/delta/clustering
Predictive optimization | https://docs.databricks.com/aws/en/optimizations/predictive-optimization
```

## 🔀 Shuffle, skew, spill, explosion: the traps

| Symptom in the profile | Pattern | First fix |
|---|---|---|
| Exchange nodes, high shuffle bytes | shuffle | filter earlier, pre-aggregate, broadcast the small side |
| one task ≫ median, adding workers did nothing | skew | AQE skew handling, then NULL or junk keys, salting last |
| `spilled_local_bytes > 0`, high Memory peak | spill | remove the skew or explosion behind it; not more workers |
| rows out ≫ rows in at a join | explosion | count keys first, pre-aggregate, dedupe, higher-order functions |

> 🎯 **Exam tip:** on serverless `spark.sql.shuffle.partitions` is `auto` and the broadcast thresholds cannot be set. An answer that "tunes" them on serverless is wrong; a broadcast **hint** is allowed.

```docs
Adaptive query execution | https://docs.databricks.com/aws/en/optimizations/aqe
```

## 🤝 Joins: the traps

```viz table
{"title": "Which strategy, and what moves?", "columns": ["strategy", "when", "what moves", "plan node"],
 "rows": [["Broadcast hash", "one side small (estimate ≤ 10 MB, AQE ≤ 30 MB at runtime, or a hint)", "small side copied to every task", "BroadcastHashJoin"],
          ["Sort-merge", "two large tables, equi-join", "both sides shuffled, then sorted and merged", "SortMergeJoin"],
          ["Shuffled hash", "two large tables, Photon's choice when cheaper than sorting", "both sides shuffled, hash table per partition", "ShuffledHashJoin"],
          ["Broadcast nested loop", "no equality condition (range, inequality)", "small side copied, every pair compared", "BroadcastNestedLoopJoin"]],
 "steps": [
  {"label": "Broadcast", "note": "The big side never moves. In `big LEFT JOIN small` only `small` can be broadcast; a full outer join never can. A hint on a side that cannot be built is ignored.", "hl": [0]},
  {"label": "Sort-merge", "note": "Hash both sides by the key into the same partition numbers, sort each partition, walk both in order. Works at any size and can spill, but shuffles everything.", "hl": [1]},
  {"label": "Shuffled hash", "note": "Same two Exchanges as sort-merge, no sort step. You do not need to force it.", "hl": [2]},
  {"label": "Nested loop", "note": "Quadratic. Give a range join a `RANGE_JOIN` hint with a bin size, or turn it into an equi-join on a bucket key.", "hl": [3]}
 ]}
```

AQE can turn a planned sort-merge join into a broadcast at runtime, but the first shuffle is already paid. Fresh statistics (predictive optimization runs `ANALYZE` on managed tables) let the planner broadcast up front.

> 🎯 **Exam tip:** "which join avoids shuffling the large table?" Broadcast hash join. "Which joins shuffle both tables?" Sort-merge and shuffled hash.

```docs
Join hints | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-select-hints
Range join optimization | https://docs.databricks.com/aws/en/optimizations/range-join
```

## 🐍 Driver and UDFs: the traps

- `collect()`, `toPandas()`, pandas on the driver, Python loops of small jobs: the cluster idles while one thread works. Keep the aggregation in Spark; collect the summary.
- UDF ladder: **built-in** functions → **SQL UDF** → pandas UDF / Arrow Python UDF → pickled Python UDF. Only the first two stay in Photon.
- Arrow (on by default for Python UDFs from serverless environment 5) makes the trip to Python cheaper. It does **not** bring the operator back into Photon.
- Verify: `EXPLAIN` shows `ArrowEvalPython` / `BatchEvalPython`; the profile shows the percent of task time in Photon and `COVERAGE_PHOTON`.

> 🎯 **Exam tip:** "upsize the driver" is never the fix for a `toPandas()` on a fact table. Rewrite so the work stays distributed.

```docs
User-defined functions (UDFs) | https://docs.databricks.com/aws/en/udf/
```

## ⚡ Serverless, Photon and cost: the traps

- Serverless gates: **standard access mode**, **Unity Catalog only**, **Spark Connect** code (no RDDs, no `sparkContext`). R, init scripts and OS packages keep a workload on classic.
- **Standard** performance mode for batch jobs and pipelines: fewer DBUs, a few minutes of start-up. Notebooks cannot use it.
- Photon falls back for UDFs, RDD and Dataset APIs. "Photon is on" is not "my query ran in Photon": check the profile.
- Cost = `system.billing.usage` ⋈ `system.billing.list_prices` on `sku_name` and `cloud` with the valid price, `SUM(usage_quantity * pricing.default)`. Serverless tags come from **serverless usage policies**, for future usage only. `total_task_duration_ms` is the proxy until billing lands.

> 🎯 **Exam tip:** a faster query is not always cheaper. Compare task time (or DBUs per run), not wall time.

```docs
Serverless compute limitations | https://docs.databricks.com/aws/en/compute/serverless/limitations
Photon | https://docs.databricks.com/aws/en/compute/photon
Billable usage system table | https://docs.databricks.com/aws/en/admin/system-tables/billing
```

## 🏁 The checklist

Walk through the whole course as one checklist before you start the questions.

```sim performance-storyboard#recap
title: The checklist
height: 720
caption: The order to work in: measure, read less, move less, stay in the engine, choose the compute, attribute the cost.
```

## 🧭 Cheat sheet

| If the scenario says... | Answer |
|---|---|
| slow query, no idea why | open the query profile and the performance insights first |
| one task runs far longer than the rest | skew: AQE, then NULL or junk keys, salting last |
| fact joined to a small dimension shuffles the fact | broadcast hint (or fresh statistics) |
| filter on a column, every file is read | cluster by that column; no function around it in the filter |
| Python UDF, low % Photon | rewrite with built-in functions (or a SQL UDF) |
| nightly serverless batch job too expensive | standard performance mode; find the top cost with usage × list prices |
| serverless spend without an owner | serverless usage policy with tags |
