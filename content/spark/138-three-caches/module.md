---
title: "Three caches: disk cache, Spark cache and result cache"
summary: Tell apart the three caches you meet on Databricks, what each stores, where, and who benefits. Know what works on serverless and SQL warehouses, why caches make benchmarks lie, and when to write an intermediate result to a Delta table instead.
icon: 🧊
level: Intermediate
minutes: 10
group: Monitoring and optimization
tags: [Apache Spark, Caching, Disk cache, Result cache, Serverless, Performance]
---
# Three caches: disk cache, Spark cache and result cache

> The second run of a query is faster. Was it your fix, or a cache? Databricks has three different caches that store three different things, and only one of them needs your code.

**The one idea to remember:** the **disk cache** keeps data files, the **Spark cache** keeps one DataFrame's result for your session, the **result cache** keeps a whole query's answer on a SQL warehouse. Two are automatic; for the third, a Delta table is usually the better tool.

## 🧊 Three caches, three things cached

```viz compare
{"items": [{"icon": "💽", "title": "Disk cache", "sub": "caches DATA FILES", "color": "teal",
            "points": ["copy of remote Parquet / Delta files on the node's local SSD", "✅ automatic, invalidated when files change", "helps any query that reads the same files"], "foot": "formerly Delta cache / DBIO cache"},
           {"icon": "🧠", "title": "Spark cache", "sub": "caches a DATAFRAME", "color": "purple",
            "points": ["`df.cache()`, `df.persist()`, `CACHE TABLE`", "⚠️ manual, needs code", "helps only DataFrames derived from the cached one"], "foot": "classic: executor memory; serverless: a session snapshot"},
           {"icon": "📋", "title": "Result cache", "sub": "caches a QUERY RESULT", "color": "amber",
            "points": ["the full answer of a query on a SQL warehouse", "✅ automatic, 24 hours, invalidated when tables change", "helps only an identical query"], "foot": "local + remote (serverless) result cache"}]}
```

## 💽 The disk cache

```viz flow
{"title": "Two queries reading the same files",
 "nodes": [{"icon": "🔎", "title": "Query 1", "sub": "SUM by region", "color": "blue"},
           {"icon": "☁️", "title": "Object storage", "sub": "S3 / ADLS / GCS", "color": "gray"},
           {"icon": "💽", "title": "Local SSD", "sub": "disk cache", "color": "teal"},
           {"icon": "🔎", "title": "Query 2", "sub": "COUNT by status", "color": "green"}],
 "edges": ["miss", "copy", "hit"],
 "steps": [
  {"label": "First read", "focus": [0, 1], "note": "The node does not have the file locally, so it fetches it from cloud storage: the slow path."},
  {"label": "Keep a copy", "focus": [1, 2], "note": "While reading, it stores a copy in a fast intermediate format on its local SSD (at most half of the disk)."},
  {"label": "Any later query", "focus": [2, 3], "note": "A **different** query that reads the same files is served locally. The query text does not matter, only the files."},
  {"label": "Files change", "focus": [2], "note": "When files are added, removed or overwritten, stale entries are invalidated automatically. A restart empties the cache."}
 ]}
```

On by default on serverless compute, SQL warehouses and cache-enabled instance types. `CACHE SELECT` is ignored on SQL warehouses and DBR 14.2+. In `system.query.history`, `read_io_cache_percent` shows how much was read from it.

```docs
Disk cache | https://docs.databricks.com/aws/en/optimizations/disk-cache
```

## 🧠 The Spark cache: classic versus serverless

| | Classic compute | Serverless compute |
|---|---|---|
| `df.cache()` / `persist()` | lazy; filled by the next action, kept in executor memory (and disk) | Public Preview, environment 5+: computed at once, stored as a snapshot for your session (max 7 days) |
| Data changes later | the cache keeps the old rows until `unpersist()` | the snapshot is fixed by design |
| Autoscaling removes a worker | its cached blocks are lost and recomputed | not affected |
| `CACHE TABLE`, `spark.catalog.cacheTable` | supported | not supported (`NOT_SUPPORTED_WITH_SERVERLESS`) |

Only DataFrames **derived from** the cached variable use it; the same query typed again does not. Where the serverless preview is off, or with older clients, `cache()` is not available. Either way, a cache is private to one session: nobody else, and no later job, can read it.

```docs
Cache DataFrames on serverless compute | https://docs.databricks.com/aws/en/compute/serverless/dataframe-cache
CACHE TABLE | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-cache-cache-table
```

## 📋 The result cache on SQL warehouses

```viz flow
{"title": "A query arrives at a SQL warehouse",
 "nodes": [{"icon": "📨", "title": "Query", "sub": "same text as before?", "color": "blue"},
           {"icon": "⚡", "title": "Local cache", "sub": "warehouse memory", "color": "amber"},
           {"icon": "🌐", "title": "Remote cache", "sub": "serverless, workspace-wide", "color": "purple"},
           {"icon": "⚙️", "title": "Execute", "sub": "scan, join, aggregate", "color": "gray"}],
 "edges": ["look up", "miss", "miss"],
 "steps": [
  {"label": "Local", "focus": [0, 1], "note": "First the warehouse's in-memory result cache. It lives as long as the warehouse runs."},
  {"label": "Remote", "focus": [2], "note": "Serverless warehouses also check the remote result cache: persisted, shared by **all warehouses** of the workspace, it survives restarts."},
  {"label": "Execute", "focus": [3], "note": "Only if neither cache has the result does the query run. Entries live 24 hours and are invalidated when an underlying table changes."},
  {"label": "Proof", "focus": [1, 2], "note": "A hit shows `from_result_cache = true` in `system.query.history`, and the query has **no query profile**: nothing ran."}
 ]}
```

`SET use_cached_result = false` turns result reuse off for your session. Use it for testing and benchmarking only.

```docs
Query caching | https://docs.databricks.com/aws/en/sql/user/queries/query-caching
use_cached_result | https://docs.databricks.com/aws/en/sql/language-manual/parameters/use_cached_result
Query history system table | https://docs.databricks.com/aws/en/admin/system-tables/query-history
```

## 📏 Why caches make benchmarks lie

You change a query and run it again. It is 10 times faster. Before you celebrate:

| Run | What may have helped | How to tell |
|---|---|---|
| 1st, cold | nothing, plus start-up | the honest baseline |
| 2nd, identical text | result cache: nothing ran | `from_result_cache = true`, no profile |
| 2nd, changed query | disk cache: files already local | `read_io_cache_percent` high |
| Your "optimized" version | maybe only the warm cache | compare with an equally warm baseline |

- Turn the result cache off (`use_cached_result = false`) when you measure.
- Compare warm with warm, or cold with cold, and run each version several times.
- Compare `total_task_duration_ms` and bytes read, not only wall-clock time.

## 🧱 Materialise to Delta instead

When several steps, jobs or people reuse an expensive intermediate result, write it to a table.

```viz compare
{"items": [{"icon": "🧠", "title": "df.cache()", "sub": "Spark cache", "color": "purple",
            "points": ["❌ one session only", "❌ gone after the session or 7 days", "⚠️ only for derived DataFrames", "✅ no table to manage"]},
           {"icon": "🧱", "title": "CREATE OR REPLACE TABLE", "sub": "a Delta table", "color": "green",
            "points": ["✅ any session, job, user or dashboard", "✅ governed by Unity Catalog, with lineage", "✅ stats and layout help later queries", "⚠️ storage; drop or overwrite it yourself"]}]}
```

On serverless, a session-local **temporary table** is the SQL alternative for one session. For a result that must stay fresh automatically, use a materialized view.

## 🎮 Play: which cache answered?

```sim performance-storyboard#caching
title: Three caches
height: 680
caption: Run the same query, a changed query and a query after an update, and see which cache answers each time.
```

## 🧪 Try it: cold, warm and materialised

```dataset retail
```

```python run
# Run the same query three times and time it
import time

q = """SELECT c.region, p.category, sum(o.quantity * p.unit_price) AS revenue
       FROM fact_orders o JOIN dim_customer c USING (customer_id) JOIN dim_product p USING (product_id)
       GROUP BY ALL"""
for i in range(3):
    t0 = time.perf_counter()
    spark.sql(q).collect()
    print(f"run {i + 1}: {time.perf_counter() - t0:.2f} s")
```

```python run
# What does df.cache() do here?
df = spark.sql(q)
try:
    df.cache()
    print("storageLevel after cache():", df.storageLevel)
    print("rows:", df.count())
    df.unpersist()
except Exception as e:
    print(type(e).__name__, "-", str(e).splitlines()[0])

try:
    spark.sql("CACHE TABLE dim_product")
    print("CACHE TABLE worked: this is classic compute")
    spark.sql("UNCACHE TABLE dim_product")
except Exception as e:
    print(type(e).__name__, "-", str(e).splitlines()[0])
```

```sql run
-- Materialise the expensive part once, then reuse it from anywhere
CREATE OR REPLACE TABLE cache_revenue AS
SELECT c.region, p.category, sum(o.quantity * p.unit_price) AS revenue
FROM fact_orders o JOIN dim_customer c USING (customer_id) JOIN dim_product p USING (product_id)
GROUP BY ALL;

SELECT region, round(sum(revenue)) AS revenue FROM cache_revenue GROUP BY region ORDER BY revenue DESC;
```

> On a serverless notebook the timings vary with start-up and the disk cache. `CACHE TABLE` reports `NOT_SUPPORTED_WITH_SERVERLESS`; `cache()` either stores a `DISK_ONLY` snapshot (the preview) or reports that it is not supported.

## Exercise 1: was it the cache?

On a **SQL warehouse** (the SQL editor), run the query below twice, then a third time after `SET use_cached_result = false`. Predict the three durations, then check `from_result_cache` in the query history. This is display-only for the notebook: `use_cached_result` is a SQL warehouse setting.

```sql
SELECT category, count(*) AS orders FROM fact_orders JOIN dim_product USING (product_id) GROUP BY category;
-- run 2: from_result_cache = true, almost no time, no query profile
SET use_cached_result = false;
-- run 3: executes again; the disk cache may still make it faster than run 1

SELECT start_time, total_duration_ms, from_result_cache, read_io_cache_percent
FROM system.query.history
WHERE executed_by = current_user() ORDER BY start_time DESC LIMIT 5;   -- needs access to system tables
```

In the notebook, answer the same question with what you can run: does `df.cache()` help a DataFrame that is **not** derived from the cached one?

```python todo
# TODO 1: base = spark.table("fact_orders").where("status = 'COMPLETED'"); base.cache() (inside try/except)
# TODO 2: derived = base.groupBy("product_id").count()  -> uses the snapshot?
# TODO 3: again = spark.table("fact_orders").where("status = 'COMPLETED'")  -> uses the snapshot?
```

```python solution
base = spark.table("fact_orders").where("status = 'COMPLETED'")
try:
    base.cache()
    print(base.storageLevel)
except Exception as e:
    print("cache() not available here:", type(e).__name__)

derived = base.groupBy("product_id").count()                  # derived from base: reads the cached result
again = spark.table("fact_orders").where("status = 'COMPLETED'")   # same logic, new DataFrame: reads the table
print(derived.count(), again.count())
# On serverless only DataFrames derived from the cached variable use the snapshot.
```

## Exercise 2: share a result with a table, not a cache

A dashboard and two jobs need revenue per customer segment and month. Write it once as `cache_segment_month`, then answer "which segment grew most from the first to the last month?" from the table.

```sql todo
-- TODO 1: CREATE OR REPLACE TABLE cache_segment_month: segment, month (date_trunc), revenue
-- TODO 2: from it, revenue of the first and last month per segment
```

```sql solution
CREATE OR REPLACE TABLE cache_segment_month AS
SELECT c.segment, date_trunc('MONTH', o.order_date) AS month, sum(o.quantity * p.unit_price) AS revenue
FROM fact_orders o JOIN dim_customer c USING (customer_id) JOIN dim_product p USING (product_id)
WHERE o.status NOT IN ('CANCELLED', 'TEST')
GROUP BY ALL;

SELECT segment,
       max_by(revenue, month) AS last_month,
       min_by(revenue, month) AS first_month,
       round(max_by(revenue, month) - min_by(revenue, month)) AS growth
FROM cache_segment_month GROUP BY segment ORDER BY growth DESC;
-- Any session, job or dashboard can read this table. A df.cache() would live in one session only.

-- Clean up the demo tables when you are done
-- DROP TABLE cache_revenue; DROP TABLE cache_segment_month;
```

## ⚠️ Common mistakes

- ❌ "The second run was faster, so my change worked." Check `from_result_cache` and compare with an equally warm baseline.
- ❌ Sprinkling `.cache()` everywhere. A plain table read is already helped by the disk cache; a single pass gains nothing.
- ❌ Expecting a cached DataFrame to see new data. Classic caches go stale; serverless snapshots are fixed on purpose.
- ❌ Sizing a cluster with extra memory "for the cache". The disk cache uses local SSD, not executor memory.
- ✅ Let the disk and result caches work, and write reused intermediate results to Delta tables.

## 🧭 Cheat sheet

| I want to… | Use |
|---|---|
| Speed up repeated reads of the same files | nothing: the disk cache is automatic |
| Reuse an expensive result in one session | `df.cache()`, then derive from `df` |
| Reuse a result across sessions, jobs or users | `CREATE OR REPLACE TABLE ... AS SELECT` |
| Benchmark on a SQL warehouse | `SET use_cached_result = false` |
| Prove a result-cache hit | `system.query.history.from_result_cache` |
| See disk cache use | `read_io_cache_percent` in query history |
