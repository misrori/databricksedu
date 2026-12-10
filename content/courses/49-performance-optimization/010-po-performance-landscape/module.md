---
title: The performance landscape
summary: Learn what fast and cheap mean (latency, throughput and DBUs per run), how Spark turns your code into stages and tasks, why distributed queries are slow (they read too much or move too much), the levers you control, what the platform already does for you, and the platform-first method the course follows. Read a plan with EXPLAIN and find the shuffle yourself.
icon: 🗺️
level: Advanced
minutes: 20
group: Measure
kind: lesson
tags: [Performance, Spark execution, Shuffle, AQE, Photon, Predictive optimization]
---
# The performance landscape

> Most slow Databricks workloads are not slow because of a missing setting. They read data they do not need, move data across the network they could have kept local, or compute in the wrong place. This lesson gives you the words and the method for the rest of the course.

**The one idea to remember:** let the platform defaults work, **measure** what actually happened in the query profile, and only then change **one** thing. Judge every change on two numbers: latency and DBUs per run.

## ⏱️ What fast and cheap mean

Three numbers judge every change in this course.

```viz compare
{"title": "The scorecard",
 "items": [
  {"icon": "⏱️", "title": "Latency", "sub": "one run, wall clock", "color": "blue",
   "points": ["What a user waits for", "Dashboards, ad hoc SQL", "Measure as a median of several runs"]},
  {"icon": "📦", "title": "Throughput", "sub": "work per unit of time", "color": "teal",
   "points": ["Rows or runs per hour", "Pipelines and concurrency", "Many small queries at once"]},
  {"icon": "💰", "title": "Cost", "sub": "DBUs per run, as a trend", "color": "amber",
   "points": ["What the run consumed", "Attributed per job, warehouse, user", "Watched over time, not at month end"]}
 ]}
```

A query that is 10% faster but costs twice as much is **not** a win. Bigger compute makes almost anything faster while the bill grows quietly. Record both numbers on every run.

## ⚙️ How the engine runs your query

Transformations (`filter`, `join`, `groupBy`) are **lazy**: they only build a plan. An **action** (`count`, `display`, `write`) starts the work. Step through what happens next.

```viz flow
{"title": "From code to tasks",
 "nodes": [{"icon": "✍️", "title": "Your code", "sub": "lazy transformations", "color": "gray"},
           {"icon": "▶️", "title": "Action", "sub": "count, display, write", "color": "blue"},
           {"icon": "🧠", "title": "Optimizer", "sub": "logical to physical plan", "color": "purple"},
           {"icon": "🧱", "title": "Stages", "sub": "cut at every shuffle", "color": "amber"},
           {"icon": "⚡", "title": "Tasks", "sub": "one per partition, per core", "color": "green"}],
 "edges": ["builds a plan", "triggers", "picks joins, pushes filters", "split into tasks"],
 "steps": [
  {"label": "Plan", "focus": [0], "note": "Nothing runs yet. A DataFrame is a description of work, not data in memory."},
  {"label": "Trigger", "focus": [1], "note": "The action forces a result. Only now does a query profile exist."},
  {"label": "Optimize", "focus": [2], "note": "The optimizer pushes filters down, prunes columns and chooses join strategies."},
  {"label": "Stages", "focus": [3], "note": "The plan is cut into stages wherever rows must move between machines (an **Exchange**)."},
  {"label": "Tasks", "focus": [4], "note": "Each task processes one **partition** on one core. The slowest task decides when the stage ends."}]}
```

```sim performance-storyboard#engine
title: The engine at work
height: 720
caption: Watch a query become stages and tasks. Count the tasks per stage and find the one that finishes last.
```

## 🔀 Narrow and wide: where the shuffle comes from

A **narrow** step (`filter`, `select`) works on each partition alone. A **wide** step (`groupBy`, `join`, `distinct`, `orderBy`) needs all rows with the same key in one place, so rows cross the network: the **shuffle**. Find it in a real plan.

```sql run
-- Find the shuffle: look for "Exchange" in the physical plan
EXPLAIN FORMATTED
SELECT c.region, count(*) AS orders
FROM fact_orders o
JOIN dim_customer c ON o.customer_id = c.customer_id
WHERE o.status = 'COMPLETE'
GROUP BY c.region;
```

Look for a shuffle exchange with `hashpartitioning(region, ...)` for the `GROUP BY` (Photon names it `PhotonShuffleExchangeSink` / `Source`, plain Spark `Exchange`), and a broadcast exchange feeding the join with the small `dim_customer`: a broadcast copies the small side instead of shuffling the big one. Exact operator names vary by runtime.

```docs
EXPLAIN | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-explain
```

## 🐢 Why distributed queries are slow

On any distributed engine, a query is slow for one of two physical reasons, often both. Three things make them worse.

| Cause | What happens | You see it as |
|---|---|---|
| **Reading too much** | files and rows you do not need are scanned | many files read, 0% pruned |
| **Moving too much** | wide steps shuffle rows over the network | big Shuffle operators |
| ⚠️ Skew | a few keys hold most rows, a few tasks do most work | one task far longer than the median |
| ⚠️ Spill | a task runs out of memory and writes to disk | bytes spilled > 0 |
| ⚠️ Exploding join | a join multiplies rows before an aggregate | rows jump up after a join |

The layout lessons attack the first row. The shuffle, skew, spill and join lessons attack the rest.

## 🎚️ The levers: read less, move less, compute faster

Every recommendation in this course maps to one lever. When a workload is slow, ask first which lever it needs.

```viz layers
{"layers": [
  {"icon": "📖", "title": "Read less", "sub": "I/O: touch fewer bytes and files", "color": "blue",
   "items": ["Right-sized files", "Liquid clustering and statistics for skipping", "Filters the engine can use", "Disk cache for repeated reads"]},
  {"icon": "🚚", "title": "Move less", "sub": "network: shuffle fewer rows", "color": "amber",
   "items": ["Broadcast small sides", "Aggregate before you join", "Handle skew", "Avoid shuffles you do not need"]},
  {"icon": "⚡", "title": "Compute faster", "sub": "CPU: stay in the fast engine", "color": "green",
   "items": ["Photon for scans, joins, aggregations", "Built-in functions instead of Python UDFs", "No driver-side loops", "Serverless sizing"]}
 ]}
```

The first two are yours to pull with layout and query shape. The third is mostly the platform's job, as long as your code does not push work out of Photon.

## 🤖 What the platform already does

Much of what people used to hand-tune is now automatic. Your job moves from tuning to **verifying** that it engaged.

| Feature | Lever | What it does for you |
|---|---|---|
| Adaptive Query Execution (AQE) | move less | re-plans at runtime: coalesces small shuffle partitions, splits skewed ones, switches to broadcast when a side turns out small |
| Auto-optimized shuffle | move less | sizes shuffle partitions from the data (`spark.sql.shuffle.partitions` is `auto` on serverless) |
| Predictive optimization | read less | runs `OPTIMIZE`, `VACUUM` and `ANALYZE` on Unity Catalog managed tables |
| Liquid clustering (and `CLUSTER BY AUTO`) | read less | keeps rows with similar keys together, so filters skip files |
| Disk cache, Photon, serverless | read less, compute faster | local SSD copies of files; vectorized C++ engine; compute you do not size |

> Automatic is not unconditional. Most of this needs **Unity Catalog managed tables**, and several features need predictive optimization to be on. Verify before you give it credit.

```docs
Adaptive query execution | https://docs.databricks.com/aws/en/optimizations/aqe
Predictive optimization | https://docs.databricks.com/aws/en/optimizations/predictive-optimization
Photon | https://docs.databricks.com/aws/en/compute/photon
```

## 🧭 Platform first, verify, then tune

The order matters. Tune before the platform has had its chance and you fight the defaults or fix what was already fixed.

```viz timeline
{"title": "The loop every lesson follows",
 "items": [
  {"label": "1", "title": "Platform first", "sub": "managed tables, serverless", "color": "navy", "note": "Start where the defaults apply: Unity Catalog managed tables, serverless compute, Photon."},
  {"label": "2", "title": "Measure", "sub": "query profile, query history", "color": "blue", "note": "Open the query profile. Rank your worst queries in `system.query.history`. Find the real bottleneck."},
  {"label": "3", "title": "Name it", "sub": "performance insights", "color": "purple", "note": "Read, move or compute? Skew, spill or an exploding join? A name picks the fix."},
  {"label": "4", "title": "Change one thing", "sub": "one fix per round", "color": "amber", "note": "Two changes at once and you cannot tell which one helped, or which one hurt."},
  {"label": "5", "title": "Benchmark honestly", "sub": "median, no result cache", "color": "green", "note": "Warm up, run several times, report the median and the DBUs. Then go round again if needed."}
 ]}
```

> 🎯 **Exam tip:** when a question offers "increase the cluster size" next to "fix the filter so files can be skipped", the exam wants the root-cause fix. More compute hides a layout or query problem and raises the cost.

## 🗑️ Old advice you will meet online

Recognize these in blog posts and old runbooks, and know why they no longer apply on serverless and managed tables.

- ❌ `spark.conf.set("spark.sql.shuffle.partitions", 200)` everywhere. AQE and auto-optimized shuffle size partitions from the real data.
- ❌ Choosing executor sizes and memory flags. Serverless and Photon manage resources.
- ❌ Sprinkling `.cache()` and `.persist()`. The disk cache and the result cache handle repeats; on serverless, Spark caching is limited (lesson 5).
- ❌ Nightly `OPTIMIZE` and `VACUUM` jobs on managed tables. Predictive optimization already runs them.
- ✅ Start on the defaults, measure in the query profile, tune only the gap you can see.

```docs
Serverless best practices | https://docs.databricks.com/aws/en/compute/serverless/best-practices
Performance efficiency best practices | https://docs.databricks.com/aws/en/lakehouse-architecture/performance-efficiency/best-practices
```

## 🔎 Where the time goes

Every query profile splits wall-clock time into three phases, and shows a second clock for the work all cores did.

| Phase | Long here means | Look at |
|---|---|---|
| Scheduling | waiting for compute: sizing or concurrency, not your query | warehouse or serverless queueing |
| Optimization and pruning | slow planning: metadata or statistics problem | number of files, missing stats |
| Execution | the real work | the operator graph, top operators |
| Aggregated task time | total core time: the cost proxy | compare it with wall clock |

Task time far above wall clock means healthy parallelism. Task time close to wall clock means the work squeezed through a few tasks or the driver. The next lesson reads a real profile.

```docs
Query profile | https://docs.databricks.com/aws/en/sql/user/queries/query-profile
```

## ⚠️ Common mistakes

- ❌ Judging a change by one run. Serverless runs vary; use the median of several.
- ❌ Calling a change a win because it is faster, without checking DBUs per run.
- ❌ Confusing a runtime **partition** (a chunk of data a task processes) with a table **partition** on disk (a folder per value).
- ❌ Tuning configs before opening the query profile.
- ✅ Ask which lever a slow query needs before you touch anything.

## 🧭 Cheat sheet

| Question | Answer |
|---|---|
| Two physical reasons a query is slow | reads too much (I/O), moves too much (shuffle) |
| What makes them worse | skew, spill, exploding joins |
| Where a stage ends | at an Exchange (shuffle) |
| Unit of cost in this course | DBUs per run, trended |
| The method | platform first, measure, name, change one thing, benchmark |
| What the platform automates | AQE, auto-optimized shuffle, predictive optimization, liquid clustering, disk cache, Photon, serverless |
