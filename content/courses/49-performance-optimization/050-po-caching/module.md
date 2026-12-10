---
title: "Demo: caching and intermediate results"
summary: Learn the cache stack (disk cache, the local and remote result caches, Spark cache) and what each one caches. Run a dashboard query cold and warm, prove from system.query.history which cache answered (from_result_cache vs read_io_cache_percent), see how .cache() and CACHE TABLE behave on serverless, and materialise a reused intermediate result as a Delta table instead of caching it.
icon: 🧊
level: Advanced
minutes: 30
group: Layout
kind: demo
tags: [Caching, Disk cache, Result cache, Serverless, Intermediate results, Benchmarking]
---
# Demo: caching and intermediate results

> A fast second run is not proof that your query got faster. Several caches sit between your query and cloud storage, and the platform manages almost all of them. Before you credit a change, find out which cache answered.

**The one idea to remember:** the **disk cache** keeps data files on local SSD and the **result cache** keeps whole results; both are automatic. Manual Spark caching is rarely the answer, and a result you reuse across queries belongs in a **Delta table**.

## 🧰 Helpers and the dashboard query

<!--HELPERS-->

```python run
# Reuse (or build) the po_ tables and define the dashboard query
perf_tables()
DASH_SQL = """
SELECT p.category, c.segment,
       SUM(i.qty * p.price) AS revenue, COUNT(DISTINCT o.order_id) AS orders
FROM po_order_items i
JOIN po_orders o    ON i.order_id = o.order_id
JOIN po_products p  ON i.product_id = p.product_id
JOIN po_customers c ON o.customer_id = c.customer_id
GROUP BY p.category, c.segment
ORDER BY revenue DESC"""
display(spark.sql(DASH_SQL))
```

Expect **32 rows** (8 categories × 4 segments). Every product category appears with every segment.

## 🧠 A DataFrame is a plan, not data

`spark.table(...)`, `filter` and `join` only describe work. Every **action** runs the plan again from storage unless a cache answers first.

```viz flow
{"title": "Two actions on the same DataFrame",
 "nodes": [{"icon": "📝", "title": "df = joins + groupBy", "sub": "a plan, no data", "color": "gray"},
           {"icon": "▶️", "title": "display(df)", "sub": "action 1", "color": "blue"},
           {"icon": "☁️", "title": "Cloud storage", "sub": "Parquet files", "color": "navy"},
           {"icon": "💽", "title": "Disk cache", "sub": "local SSD copy", "color": "teal"},
           {"icon": "▶️", "title": "df.count()", "sub": "action 2", "color": "blue"}],
 "edges": ["no work yet", "first read", "copy kept", "runs the plan again"],
 "steps": [
  {"label": "Plan", "focus": [0], "note": "Creating the DataFrame reads nothing."},
  {"label": "Action 1", "focus": [1, 2], "note": "The first action scans the files from cloud storage."},
  {"label": "Copy", "focus": [3], "note": "The disk cache stores a local copy of every file it read, automatically."},
  {"label": "Action 2", "focus": [4, 3], "note": "The second action re-runs joins and aggregation, but reads the files from local SSD."}]}
```

Caching pays off only for **repeated** access: iterative training, exploring the same data from many angles. A straight read-transform-write pipeline gains nothing.

## 🥞 The cache stack

```viz layers
{"layers": [
  {"icon": "🧾", "title": "Result cache", "sub": "whole results, SQL warehouses", "color": "purple",
   "items": ["Local: in the warehouse's memory, gone on restart", "Remote: serverless only, shared by all warehouses, about 24 hours", "Keys on the exact query text", "A hit has no query profile"]},
  {"icon": "💽", "title": "Disk cache", "sub": "data files, automatic", "color": "teal",
   "items": ["Copies files to local SSD on first read", "On for serverless, SQL warehouses, SSD nodes", "Invalidates itself when files change", "Shows as read_io_cache_percent"]},
  {"icon": "🧠", "title": "Spark cache", "sub": "manual .cache() / .persist()", "color": "gray",
   "items": ["In-memory blocks, lazy", "Competes for memory, does not see table updates", "Limited on serverless (see below)", "Almost never the answer now"]}
 ]}
```

```sim performance-storyboard#caching
title: Which cache answered?
height: 720
caption: Run the same query twice, change the text, update the table, and watch which layer serves each run.
```

```docs
Disk cache | https://docs.databricks.com/aws/en/optimizations/disk-cache
Query caching | https://docs.databricks.com/aws/en/sql/user/queries/query-caching
```

## ❄️ Cold and warm on serverless compute

`timed()` gives every run a unique text, so the result cache cannot answer: each run really executes. Here we keep the first run (no warm-up) to see the disk cache warm up.

```python run
# Three real executions of the dashboard query, first one included
timed("dashboard", DASH_SQL, runs=3, warmup=0)
```

Typically run 1 is the slowest and runs 2 and 3 are faster: the same work, but files come from local SSD. If earlier lessons already read these tables on this compute, run 1 is warm too. You will check `read_io_cache_percent` per run below.

```viz table
{"title": "What each run of timed() does (typical)", "columns": ["run", "executes?", "files from", "read_io_cache_percent"],
 "rows": [["run 1", "yes", "cloud storage", "low"], ["run 2", "yes", "mostly local SSD", "high"], ["run 3", "yes", "mostly local SSD", "high"]],
 "steps": [
  {"label": "Cold", "note": "Unique text, so no result cache. Files come from cloud storage and are copied to the disk cache.", "hl": [0]},
  {"label": "Warm", "note": "Still a full execution: joins, shuffle, aggregation. Only the file reads got cheaper.", "hl": [1, 2]}]}
```

## 🔁 The result cache on a SQL warehouse

The result cache serves SQL warehouses. This optional cell runs the dashboard query on a warehouse that is **already running**: once with a unique comment (cold), then the same text twice (the second is a cache hit).

```python run
# Optional: needs a RUNNING serverless SQL warehouse you can use. It never starts one.
import time, uuid
from databricks.sdk import WorkspaceClient
from databricks.sdk.service.sql import StatementState
w = WorkspaceClient()
WAREHOUSE_ID = None          # or paste the id of a warehouse you may use
cat, sch = spark.sql("SELECT current_catalog(), current_schema()").first()
if WAREHOUSE_ID is None:
    running = [x for x in w.warehouses.list() if x.enable_serverless_compute
               and getattr(x.state, "value", str(x.state)) == "RUNNING"]
    WAREHOUSE_ID = running[0].id if running else None

def on_warehouse(sql):
    t0 = time.perf_counter()
    r = w.statement_execution.execute_statement(warehouse_id=WAREHOUSE_ID, statement=sql,
                                                catalog=cat, schema=sch, wait_timeout="50s")
    while r.status.state in (StatementState.PENDING, StatementState.RUNNING):
        time.sleep(1)
        r = w.statement_execution.get_statement(r.statement_id)
    return time.perf_counter() - t0, r.status.state.value

if WAREHOUSE_ID is None:
    print("No running serverless SQL warehouse found: skip this cell, or paste a WAREHOUSE_ID.")
else:
    try:
        print("cold (unique text):", on_warehouse(DASH_SQL + f"\n-- cold {uuid.uuid4().hex[:8]}"))
        on_warehouse(DASH_SQL)                                   # fills the cache for this exact text
        print("warm (same text):  ", on_warehouse(DASH_SQL))
    except Exception as e:
        print(f"Could not use the warehouse: {type(e).__name__}: {str(e).splitlines()[0][:200]}")
```

Expect the cold run to take seconds and the warm run well under a second. The warm run did not get faster; it did not run. To benchmark on a warehouse, run `SET use_cached_result = false` first, or vary the text.

## 🧾 Prove which cache answered

`system.query.history` records both layers. Do not confuse them.

```python run
# Your statements of the last 30 minutes: from_result_cache vs read_io_cache_percent (guarded; rows arrive with a delay)
df = query_metrics(minutes=30)
if df is not None:
    display(df)
```

| Column | Means | In this demo |
|---|---|---|
| `from_result_cache` | whole result served, nothing executed | `true` for the warm warehouse run |
| `read_io_cache_percent` | share of bytes read from the disk cache | rises from run 1 to run 3 of `timed()` |
| `total_task_duration_ms` | work done, the cost proxy | near 0 for a result-cache hit |

> 🎯 **Exam tip:** a query that returns instantly with "Query profile is not available" was served from the **result cache**. `read_io_cache_percent` is the **disk** cache, a different layer that still executes the query.

## 🚫 Spark cache on serverless

On serverless, `df.cache()` only takes effect on environment version 5 and above with the **DataFrame caching on serverless** preview enabled; otherwise it does nothing. `CACHE TABLE` and `spark.catalog.cacheTable()` raise an error.

```python run
# What does manual caching do on your compute?
df = spark.sql(DASH_SQL)
try:
    df.cache(); df.count()
    print("df.cache() accepted, is_cached =", df.is_cached)
    df.unpersist()
except Exception as e:
    print(f"df.cache() raised {type(e).__name__}: {str(e).splitlines()[0][:150]}")
try:
    spark.sql("CACHE TABLE po_customers")
    print("CACHE TABLE worked (not serverless?)")
except Exception as e:
    print(f"CACHE TABLE raised {type(e).__name__}: {str(e).splitlines()[0][:150]}")
```

Expect `CACHE TABLE` to raise an error mentioning serverless. `is_cached` is `False` unless the preview is on. Either way the disk cache already covers rescans.

```docs
Serverless limitations: caching | https://docs.databricks.com/aws/en/compute/serverless/limitations
CACHE TABLE | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-cache-cache-table
```

## 💾 Reused results: materialise them

When several queries, reports or jobs need the same expensive intermediate result, write it **once** to a Delta table. It survives sessions, has statistics, and is read by everyone.

```sql run
-- Materialise daily revenue by category and country once (about 70,000 rows)
CREATE OR REPLACE TABLE po_daily_revenue AS
SELECT CAST(o.order_ts AS DATE) AS order_date, p.category, c.country,
       SUM(i.qty * p.price) AS revenue, COUNT(*) AS lines
FROM po_order_items i
JOIN po_orders o    ON i.order_id = o.order_id
JOIN po_products p  ON i.product_id = p.product_id
JOIN po_customers c ON o.customer_id = c.customer_id
GROUP BY ALL;
```

```python run
# The same monthly Books report from the raw tables and from the materialised table
RAW = """SELECT date_trunc('MONTH', o.order_ts) AS month, c.country, SUM(i.qty * p.price) AS revenue
FROM po_order_items i JOIN po_orders o ON i.order_id = o.order_id
JOIN po_products p ON i.product_id = p.product_id JOIN po_customers c ON o.customer_id = c.customer_id
WHERE p.category = 'Books' GROUP BY ALL"""
MAT = """SELECT date_trunc('MONTH', order_date) AS month, country, SUM(revenue) AS revenue
FROM po_daily_revenue WHERE category = 'Books' GROUP BY ALL"""
raw_s, mat_s = timed("report from raw", RAW), timed("report from materialised", MAT)
print(f"raw {raw_s:.2f}s vs materialised {mat_s:.2f}s")
```

Both return **288 rows** (24 months × 12 countries) with the same revenue. Expect the materialised version to take about a second or less, the raw one many seconds. A temporary view would not help: it is a saved query, re-run every time.

## 🗑️ Cache rituals to retire

- ❌ `CACHE SELECT ...` to pre-warm: ignored on SQL warehouses and Databricks Runtime 14.2 and above.
- ❌ `.cache()` on every DataFrame: the disk cache covers rescans, and stale cached data is a real risk.
- ❌ Benchmarking against a warm result cache: you measure the cache, not the query.
- ❌ Buying memory to hold a Spark cache: the disk cache uses local SSD.
- ✅ Let the disk and result caches work, and materialise results that are reused across queries or jobs.

## ⚠️ Common mistakes

- ❌ Crediting a fast second run to your change without checking `from_result_cache`.
- ❌ Reading `read_io_cache_percent` as a result-cache signal.
- ❌ Expecting a result-cache hit after the table changed: both result caches and the disk cache invalidate on table updates.
- ❌ Using a temp view as if it stored data.

```sql run
-- Optional clean-up (the po_ base tables are kept for later lessons)
-- DROP TABLE IF EXISTS po_daily_revenue;
SELECT 'uncomment the line above to clean up' AS note;
```

## 🧭 Cheat sheet

| Cache | Caches | Where | Prove it |
|---|---|---|---|
| Result cache (local, remote) | whole results, 24 h, exact text | SQL warehouses | `from_result_cache = true`, no profile |
| Disk cache | data files on SSD | serverless, warehouses, SSD nodes | `read_io_cache_percent`, bytes from cache |
| Spark cache | DataFrame blocks in memory | classic; serverless only with the preview | `df.is_cached` |
| Delta table | a reused intermediate result | everywhere, across sessions | it is a table |
