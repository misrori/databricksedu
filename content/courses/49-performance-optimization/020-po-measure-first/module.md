---
title: "Demo: measure first"
summary: Build the course's big tables, run a deliberately slow four-table query and read its query profile end to end (two clocks, the operator graph, files pruned, shuffle, skew), let performance insights name the bottleneck, rank the worst queries in system.query.history, and run an honest before-and-after benchmark (warm-up, unique query text, median) that proves why a better filter needs a better layout too.
icon: 🔬
level: Advanced
minutes: 40
group: Measure
kind: demo
tags: [Query profile, Performance insights, system.query.history, Benchmarking, Data skipping]
---
# Demo: measure first

> Before any layout change, join rewrite or compute swap, you open the same three tools: the **query profile**, its **performance insights**, and the `system.query.history` table. Then you prove a change worked with a benchmark that cannot be fooled by a cache.

**The one idea to remember:** never guess the bottleneck. Profile first, change one thing, and judge it on the median of several runs with the result cache out of the way, plus the task time that drives DBUs.

## 🧰 Build the course data

The helper cell defines `perf_tables()`, `timed()`, `file_report()` and `query_metrics()`. It creates nothing by itself.

<!--HELPERS-->

The first call builds five `po_` tables with `spark.range`-style SQL. It takes about 2 to 4 minutes the first time; later lessons reuse the tables in seconds.

```python run
# Build (or reuse) the po_ tables and print a row-count report
perf_tables()
```

You should see roughly: `po_customers` 200,000 rows, `po_products` 2,000, `po_orders` 10,000,000, `po_order_items` 20,000,000, `po_events` 20,000,000, and **about 25%** of `po_orders` on customers 1 to 5. That skew is on purpose.

## 🐌 The query we profile

A revenue report for 2025: four tables, a grouping, and a filter that **wraps the column in a function**. Run it once so a profile exists.

```python run
# The deliberately slow query (A) and its fixed filter (B). Run A once.
BAD_SQL = """
SELECT c.customer_id, c.segment, p.category,
       SUM(i.qty * p.price) AS revenue, COUNT(*) AS line_items
FROM po_orders o
JOIN po_order_items i ON o.order_id = i.order_id
JOIN po_products p    ON i.product_id = p.product_id
JOIN po_customers c   ON o.customer_id = c.customer_id
WHERE date_format(o.order_ts, 'yyyy') = '2025'
GROUP BY c.customer_id, c.segment, p.category
ORDER BY revenue DESC"""
GOOD_SQL = BAD_SQL.replace("date_format(o.order_ts, 'yyyy') = '2025'",
                           "o.order_ts >= TIMESTAMP'2025-01-01' AND o.order_ts < TIMESTAMP'2026-01-01'")

rows = spark.sql(BAD_SQL).count()   # count() forces the whole query to run
print(f"A returned {rows:,} groups. Now click 'See performance' under this cell and open the query profile.")
```

Expect about **1.6 million** groups after 10 to 40 seconds. The `.count()` makes the engine do all the joins and the grouping without sending rows back to the notebook.

```docs
Query profile | https://docs.databricks.com/aws/en/sql/user/queries/query-profile
```

## 🩻 Anatomy of a query profile

The profile has a **Details** panel on the left and the **operator graph** on the right. Read the graph bottom-up: scans at the leaves, the result at the top.

| Where | What to read | Why |
|---|---|---|
| Details: two clocks | wall-clock duration vs aggregated task time | task time is the work, and the cost proxy |
| Details: IO | files read, files and bytes pruned, bytes from cache | 0% pruned means every file was opened |
| Graph colors | time spent, memory peak, rows | hot path, spill risk, fan-out |
| Top operators | costliest operators ranked | jump straight to the bottleneck |

A query answered from the **result cache** has no profile at all: "Query profile is not available". Nothing ran.

```sim performance-storyboard#profile
title: Read a query profile
height: 720
caption: Switch between time, memory and rows, open the Scan and the Shuffle, and compare the two clocks.
```

## 🚩 What this profile shows

The query was built to fail in three visible ways. Step through the graph and find each one in your profile.

```viz flow
{"title": "Bottom-up through query A",
 "nodes": [{"icon": "📂", "title": "Scan po_orders", "sub": "files read, 0% pruned", "color": "red"},
           {"icon": "📂", "title": "Scan po_order_items", "sub": "20M rows", "color": "gray"},
           {"icon": "🔀", "title": "Shuffle + join", "sub": "orders x items on order_id", "color": "amber"},
           {"icon": "🧮", "title": "Shuffle + aggregate", "sub": "GROUP BY customer, category", "color": "amber"},
           {"icon": "🏁", "title": "Result", "sub": "count", "color": "green"}],
 "edges": ["filter applied row by row", "both sides shuffled", "redistributed again", "1 row"],
 "steps": [
  {"label": "No pruning", "focus": [0], "note": "A one-year filter on two years of data could skip about half the files. `date_format(order_ts, ...)` hides the column from the file statistics, so **every file is read**."},
  {"label": "Big input", "focus": [1], "note": "The full 20M-row items table is scanned: there is no filter on it."},
  {"label": "Heavy shuffle", "focus": [2], "note": "Both sides of the big join move by `order_id`. Color the graph by **memory peak**: the Shuffle nodes are the darkest. The small products and customers tables are broadcast instead."},
  {"label": "Skew", "focus": [3], "note": "25% of the orders belong to five customers. In the hottest Shuffle or Aggregate, compare **max** and **median** task time: 5x or more is skew."},
  {"label": "Collapse", "focus": [4], "note": "Rows fall from tens of millions to one. Your numbers will differ run to run; the patterns stay."}]}
```

> On serverless you will usually see **0 bytes spilled**: memory is sized generously. A high memory peak in a Shuffle is the warning that the same query would spill on smaller compute.

## 💡 Let performance insights name it

When a query has a known bad pattern, the profile and the query history show **performance insights**: short, ranked explanations. Some workspaces also show an **Optimize** button that asks the assistant for a rewrite.

```viz compare
{"title": "Insights this query can trigger",
 "items": [
  {"icon": "📉", "title": "Statistics not used", "sub": "read less", "color": "blue",
   "points": ["The filter converts the column", "File min/max cannot be compared", "Fix: compare the bare column"]},
  {"icon": "⚖️", "title": "Data skew", "sub": "move less", "color": "amber",
   "points": ["A few tasks run far longer", "Hot keys: customers 1 to 5", "Fix: AQE skew handling, salting"]},
  {"icon": "💥", "title": "Exploding join / spill", "sub": "move less", "color": "red",
   "points": ["Join output far above its inputs", "Or memory overflowing to disk", "Fix: aggregate earlier, better keys"]}
 ]}
```

> 🎯 **Exam tip:** a filter like `WHERE year(order_date) = 2025` or `date_format(...)` blocks data skipping, because file statistics hold the raw column. `WHERE order_date >= '2025-01-01' AND order_date < '2026-01-01'` can use them. Expect this as a "why does the query read every file" question.

```docs
Query performance insights | https://docs.databricks.com/aws/en/sql/user/queries/performance-insights
Data skipping | https://docs.databricks.com/aws/en/tables/data-skipping
```

## 🏆 Find the worst offenders

One profile is one query. To decide **which** query to fix, rank them from `system.query.history`. The cell explains instead of failing if the table is not enabled or granted to you.

```python run
# Your 10 slowest finished statements of the last day (excludes result-cache hits)
worst = safe_system_sql("""
SELECT start_time, statement_id, total_duration_ms, total_task_duration_ms,
       read_files, pruned_files, round(read_bytes / 1e6) AS read_mb,
       round(shuffle_read_bytes / 1e6) AS shuffle_mb, spilled_local_bytes, read_io_cache_percent
FROM system.query.history
WHERE executed_by = current_user()
  AND start_time > current_timestamp() - INTERVAL 1 DAY
  AND execution_status = 'FINISHED' AND from_result_cache = false
ORDER BY total_duration_ms DESC
LIMIT 10""", "system.query.history")
if worst is not None:
    display(worst)
```

Rows arrive with a delay (often minutes, up to about an hour), so query A may not be there yet. By default only admins can read this table; others need a grant or a dynamic view. `statement_text` shows `<REDACTED>` unless you are an account admin or in `databricks_pii_access`: use `statement_id` and time windows instead. Rank by the symptom you hunt: `spilled_local_bytes`, `shuffle_read_bytes`, or `read_files` against `pruned_files`.

```docs
Query history system table | https://docs.databricks.com/aws/en/admin/system-tables/query-history
```

## 🧪 The honest benchmark recipe

Serverless is not deterministic: two runs of the same query rarely take the same time. One measurement proves nothing.

```viz timeline
{"title": "Four rules, built into timed()",
 "items": [
  {"label": "1", "title": "No result cache", "sub": "unique query text", "color": "blue", "note": "Identical text can be answered from the result cache. `timed()` adds a unique comment to every run. On a SQL warehouse you can also run `SET use_cached_result = false`."},
  {"label": "2", "title": "Warm up", "sub": "discard run 1", "color": "teal", "note": "The first run pays cold disk-cache reads and planning. Throw it away. Leave the disk cache on: production has it too."},
  {"label": "3", "title": "Median", "sub": "of several runs", "color": "purple", "note": "The median resists one odd slow run. Not the best run, not the average."},
  {"label": "4", "title": "Cost too", "sub": "task time, DBUs", "color": "amber", "note": "`total_task_duration_ms` in query history is the immediate DBU proxy on serverless. Change one thing, same data, nothing else running."}
 ]}
```

```docs
Query caching | https://docs.databricks.com/aws/en/sql/user/queries/query-caching
```

## 🅰️ Phase 1: fix the filter only

Benchmark A (function filter) against B (bare range) on the **same unclustered** table. Each cell runs one warm-up and three timed runs.

```python run
# A: the function-wrapped filter
median_a = timed("A bad filter", BAD_SQL)
```

```python run
# B: the same query with a range filter on the bare column
median_b = timed("B good filter", GOOD_SQL)
print(f"A {median_a:.1f}s vs B {median_b:.1f}s")
```

Expect the two medians to be **close**, sometimes B a little faster, sometimes not. `po_orders` was written in `order_id` order with random timestamps, so every file holds every month: even a perfect filter has nothing to skip. A speed-up here would be a warmer cache, not a better query.

## 🧱 Phase 2: give the filter a layout

Pruning needs **both** a usable filter and files that hold narrow ranges of the filter column. Build a copy of the orders clustered by `order_ts`. A small target file size gives this 10M-row table enough files to show pruning.

```sql run
-- A copy of po_orders, clustered by order_ts, with ~16 MB files
CREATE OR REPLACE TABLE po_orders_by_ts
CLUSTER BY (order_ts)
TBLPROPERTIES ('delta.targetFileSize' = '16mb')
AS SELECT * FROM po_orders;

OPTIMIZE po_orders_by_ts FULL;
```

```python run
# Compare the layouts, then benchmark B on the clustered copy
file_report("po_orders")
file_report("po_orders_by_ts")
median_b2 = timed("B clustered", GOOD_SQL.replace("FROM po_orders o", "FROM po_orders_by_ts o"))
print(f"A {median_a:.1f}s | B unclustered {median_b:.1f}s | B clustered {median_b2:.1f}s")
```

Expect `po_orders_by_ts` (about 200 MB) to have about **10 to 15 files** with `clustered by ['order_ts']`, and B on it to be faster than A. The wall-clock gain may look modest: the big items table and the shuffle still dominate. The proof is in the files.

> `delta.targetFileSize` is a deliberate demo setting. On managed tables, autotuning picks the file size (256 MB and up), and only `OPTIMIZE` respects this property.

```docs
Liquid clustering | https://docs.databricks.com/aws/en/delta/clustering
Control data file size | https://docs.databricks.com/aws/en/delta/tune-file-size
```

## 📊 Prove it with the numbers

Wall-clock time is the weakest signal. Pull files read, files pruned and task time for each benchmark from `system.query.history` (rows can take minutes, up to about an hour, to arrive).

```python run
# Files pruned and task time for each timed() label (guarded: explains if not readable or not ingested yet)
for label in ["A bad filter", "B good filter", "B clustered"]:
    df = query_metrics(label)
    if df is not None:
        display(df)
```

What you should see:

| Run | read_files | pruned_files | task time |
|---|---|---|---|
| A bad filter | all files of both tables | 0 | highest |
| B good filter | about the same | 0 | about the same |
| B clustered | fewer files of the orders copy | **above 0** | lower |

No access to system tables? Open the profile of each run: **Files pruned** in the Details panel shows the same story.

## ⚠️ Common mistakes

- ❌ Re-running the same SQL text and celebrating the second run: it may be a result-cache hit with no work done.
- ❌ Reporting the best run, or a single run.
- ❌ Fixing the filter and expecting pruning on a table whose files all span the full date range.
- ❌ Wrapping filter columns in functions (`year()`, `date_format()`, `CAST`) and wondering why every file is read.
- ❌ Changing the filter and the layout at once, then not knowing which helped.
- ✅ Profile, name the bottleneck, change one thing, benchmark the median, confirm with files pruned and task time.

## 🧭 Cheat sheet

| Need | Where |
|---|---|
| Open a profile | **See performance** under the cell, or Query History → the query |
| Was a file skipped? | Details: files pruned, bytes pruned; `pruned_files` in `system.query.history` |
| Cost proxy | aggregated task time, `total_task_duration_ms` |
| Shuffle and spill | `shuffle_read_bytes`, `spilled_local_bytes`, Shuffle nodes by memory peak |
| Skew | max vs median task time in the hottest operator |
| Avoid the result cache | unique query text per run; `SET use_cached_result = false` on a SQL warehouse |
| Cache hit? | `from_result_cache = true`, no profile available |
