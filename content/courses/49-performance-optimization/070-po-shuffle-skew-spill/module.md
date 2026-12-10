---
title: "Demo: shuffle, skew, spill and row explosion"
summary: Run deliberately shaped queries over the po_ tables and read four slow-down patterns. Find the Exchange nodes of a shuffle in the plan, measure skew as max vs median rows per key, remove a null-key straggler, check spill in system.query.history, predict a row explosion before it happens, and replace explode with higher-order functions. You also learn what AQE and Photon already fix and where you still step in.
icon: 🔀
level: Advanced
minutes: 40
group: Workload patterns
kind: demo
tags: [Shuffle, Skew, Spill, Row explosion, AQE, Query profile, Higher-order functions]
---
# Demo: shuffle, skew, spill and row explosion

> Once the scan is fast, most of the remaining time goes to moving rows between tasks. Four patterns cause most of that pain, and they share one root: a **shuffle** that carries too much data, or carries it unevenly.

**The one idea to remember:** a shuffle is the only step where rows cross the network, so skew, spill and row explosion all show up **at the Exchange**. Read the pattern in the profile, check whether AQE and Photon already absorbed it, and change code only for the gap that is left.

## 🔀 What a shuffle moves

Joins, `GROUP BY`, `DISTINCT`, window functions and a global `ORDER BY` need all rows with the same key on the same task. These are *wide* transformations. `select`, `filter` and `withColumn` are *narrow*: they never shuffle.

```viz flow
{"title": "One shuffle, two phases",
 "nodes": [{"icon": "📖", "title": "Map tasks", "sub": "read and filter", "color": "blue", "items": ["compute hash(key) mod N"]},
           {"icon": "💾", "title": "Shuffle files", "sub": "one block per target", "color": "amber", "items": ["written locally"]},
           {"icon": "🌐", "title": "Network", "sub": "shuffle_read_bytes", "color": "red"},
           {"icon": "🧮", "title": "Reduce tasks", "sub": "join or aggregate", "color": "teal", "items": ["AQE sizes them"]},
           {"icon": "📤", "title": "Result", "sub": "next stage", "color": "green"}],
 "edges": ["write", "pull", "co-located keys", "output"],
 "steps": [
  {"label": "Write", "focus": [0, 1], "note": "Each map task sorts its rows into blocks by `hash(key) mod N` and writes them out. This is the **write phase**."},
  {"label": "Pull", "focus": [2], "note": "Each reduce task pulls its block from **every** map task. These bytes are `shuffle_read_bytes` in `system.query.history`: the costly part."},
  {"label": "Process", "focus": [3], "note": "All rows of a key are now on one task. If one key owns most rows, one task owns most work: **skew**. If they do not fit in memory: **spill**."},
  {"label": "Continue", "focus": [4], "note": "In the plan this boundary is an **Exchange** node. More rows going in (a row explosion) means more bytes through the next Exchange."}
 ]}
```

On serverless you do not set the number of shuffle partitions: `spark.sql.shuffle.partitions` is `auto` and AQE coalesces small partitions after the write phase. More compute does not shrink a shuffle either: the total bytes stay the same. Only **less data** helps: filter earlier, pre-aggregate, or broadcast the small side.

```sim performance-storyboard#shuffle
title: What a shuffle really does
height: 720
caption: Step through the write and read phases, then make one key hot and watch a single reducer take the load.
```

```docs
Adaptive query execution | https://docs.databricks.com/aws/en/optimizations/aqe
Spark properties on serverless | https://docs.databricks.com/aws/en/spark/conf
```

## 🧪 The data for this demo

The helper cell defines `perf_tables()`, `timed()` (a warm-up, then several runs, the median) and `safe_system_sql()`. `perf_tables()` builds the shared `po_` tables once and keeps them for later lessons. `po_orders` has 10 million rows, and a few customers own a large share of them on purpose.

<!--HELPERS-->

```python run
# Build (or reuse) the course tables: po_customers, po_products, po_orders, po_order_items, po_events
perf_tables()
```

Expected: a report with 200,000 customers, 2,000 products, 10 million orders, 20 million order items (two per order) and 20 million events, and the skew check: **25%** of the orders belong to customers 1 to 5. The first build takes a few minutes; later runs print `kept`.

## 🔎 Find the Exchange in the plan

`EXPLAIN` shows the plan without running it. The cell lists the Exchange and join nodes of two queries: four tables joined, and the big fact joined to the 2,000-row product table.

```python run
# Exchange and join nodes in two plans (EXPLAIN runs nothing)
SHUFFLE_SQL = """
SELECT c.segment, p.category, sum(i.qty * p.price) AS revenue, count(*) AS line_items
FROM po_orders o
JOIN po_order_items i ON o.order_id = i.order_id
JOIN po_products p    ON i.product_id = p.product_id
JOIN po_customers c   ON o.customer_id = c.customer_id
GROUP BY c.segment, p.category"""
BROADCAST_SQL = """
SELECT p.category, count(*) AS orders
FROM po_orders o JOIN po_products p ON o.product_id = p.product_id
GROUP BY p.category"""

def plan_nodes(label, sql):
    tree = spark.sql("EXPLAIN FORMATTED " + sql).first()[0].split("\n\n")[0]
    hits = [line.strip(" +-:*") for line in tree.splitlines() if "Exchange" in line or "Join" in line]
    print(f"{label}: {sum('Exchange' in h for h in hits)} Exchange node(s)")
    for h in hits:
        print("    ", h)

plan_nodes("Four-table join", SHUFFLE_SQL)
plan_nodes("Fact + tiny products", BROADCAST_SQL)
```

Expected: the four-table join has shuffle Exchanges on **both** sides of the orders-to-items join, plus one for the `GROUP BY`. The products join shows a **broadcast** exchange and no shuffle of `po_orders` for the join. The names differ slightly with Photon (`PhotonShuffleExchange...`), the word Exchange does not.

```python run
# Run both, then open each profile (See performance under the cell) and colour the graph by Memory peak
t_shuffle = timed("four-table join (shuffles)", SHUFFLE_SQL, runs=1)
t_bcast   = timed("fact + products (broadcast)", BROADCAST_SQL, runs=1)
```

| In the query profile | What it tells you |
|---|---|
| Exchange nodes on both join inputs | a shuffle join (sort-merge or shuffle hash) |
| Broadcast exchange, one input only | a broadcast hash join: the big side stayed put |
| Shuffle bytes, Memory peak at an Exchange | how much moved, and how close it came to spilling |
| `EXPLAIN` vs profile | `EXPLAIN` is the plan *before* AQE; the profile is the final plan |

> 🎯 **Exam tip:** on serverless you cannot set `spark.sql.autoBroadcastJoinThreshold`. To force a broadcast you use a hint, `/*+ BROADCAST(p) */` or `broadcast(df)`. AQE can still switch a sort-merge join to a broadcast at runtime, but only after the first shuffle was paid. The next three library modules take the joins apart step by step.

```docs
Query profile | https://docs.databricks.com/aws/en/sql/user/queries/query-profile
EXPLAIN | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-explain
Join hints | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-select-hints
```

## 🐘 Skew: measure it in the data

Skew means a few keys own most of the rows. After a shuffle on that key, one task gets most of the work and the stage waits for it. In the profile you see it as a **max task time many times the median**, and the `DATA_SKEW` performance insight.

```sql run
-- How uneven is customer_id in po_orders?
WITH per_key AS (
  SELECT customer_id, count(*) AS n FROM po_orders GROUP BY customer_id
), ranked AS (
  SELECT n, row_number() OVER (ORDER BY n DESC) AS rk FROM per_key
)
SELECT count(*)                                         AS customers,
       max(n)                                           AS max_orders,
       percentile_approx(n, 0.5)                        AS median_orders,
       round(max(n) / percentile_approx(n, 0.5))        AS max_vs_median,
       round(100 * sum(CASE WHEN rk <= 10 THEN n END) / sum(n), 1) AS top10_pct_of_rows
FROM ranked;
```

Expected: `max_orders` about 500,000 against a median of about 37, and the top 10 customers out of 200,000 hold about **25%** of all rows (the data puts a quarter of the orders on customers 1 to 5). A join on `customer_id` sends each hot customer's rows to a single task.

A `GROUP BY` suffers less than a join: Spark aggregates partially on each map task first, so each hot key arrives as a few partial sums, not millions of rows.

```sim performance-storyboard#skew
title: Skew: one task does all the work
height: 720
caption: Make one key hot, watch the straggler, then let AQE split the partition or salt the key.
```

```docs
Query performance insights | https://docs.databricks.com/aws/en/sql/user/queries/performance-insights
```

## 🧹 Skew: the fix order

Fix skew cheapest first. Step through the order.

```viz timeline
{"title": "Skew: cheapest fix first",
 "items": [
  {"label": "1", "title": "Let AQE handle it", "sub": "on by default", "color": "green", "note": "AQE splits a join partition that is larger than **256 MB** and more than **5x** the median partition. No code change. Check whether it already did."},
  {"label": "2", "title": "Remove junk keys", "sub": "NULL, 'unknown', -1", "color": "amber", "note": "All NULL keys hash to one partition. Filter them, or handle them apart, **before** the join."},
  {"label": "3", "title": "Salt the hot key", "sub": "last resort", "color": "red", "note": "Add a random bucket to the hot side and copy the other side into every bucket. It works, but it adds data, a shuffle and complexity."},
  {"label": "✗", "title": "Bigger compute", "sub": "the anti-pattern", "color": "gray", "note": "More cores do not help when one task holds the hot key. You pay for idle cores waiting on the straggler."}
 ]}
```

Step 2 in practice. `po_items_dirty` is half of the order items, about 15% with a NULL `order_id`, as a broken extract would deliver.

```sql run
-- po_items_dirty: about 10M line items, roughly 15% with a NULL order_id
CREATE OR REPLACE TABLE po_items_dirty AS
SELECT CASE WHEN pmod(hash(order_id, line_no, 7), 100) < 15 THEN NULL ELSE order_id END AS order_id,
       line_no, product_id, qty
FROM po_order_items
WHERE pmod(hash(order_id, line_no), 2) = 0;

SELECT count(*) AS line_items, count_if(order_id IS NULL) AS null_keys FROM po_items_dirty;
```

```python run
# The LEFT JOIN keeps the NULL-key rows, so they all shuffle to one task. Then filter them first.
DIRTY_SQL = """
SELECT o.status, count(*) AS lines, sum(d.qty) AS units
FROM po_items_dirty d LEFT JOIN po_orders o ON d.order_id = o.order_id
GROUP BY o.status"""
FIXED_SQL = DIRTY_SQL.replace("GROUP BY", "WHERE d.order_id IS NOT NULL\nGROUP BY")
t_dirty = timed("NULL keys kept", DIRTY_SQL, runs=2)
t_fixed = timed("NULL keys filtered", FIXED_SQL, runs=2)
display(spark.sql(DIRTY_SQL))
```

Expected: the result of the first query has a row with `status` NULL: about 1.5 million lines that could never match. In its profile the join stage has one task far longer than the rest. The filtered version has no straggler. If the NULL rows matter to the business, count them in a separate cheap query instead of pushing them through the join.

Salting, for a hot key that is real data, is display-only here:

```sql
-- Display-only: salt the skewed side into 16 buckets, copy the small side into every bucket
WITH salted_orders AS (
  SELECT *, CAST(rand() * 16 AS INT) AS salt FROM po_orders
), salted_customers AS (
  SELECT c.*, s.salt FROM po_customers c
  CROSS JOIN (SELECT explode(sequence(0, 15)) AS salt) s
)
SELECT c.segment, count(*) AS orders
FROM salted_orders o
JOIN salted_customers c ON o.customer_id = c.customer_id AND o.salt = c.salt
GROUP BY c.segment;
```

> 🎯 **Exam tip:** "one task runs 20 minutes, the other 199 finish in 30 seconds, adding workers did not help" is skew. The answers in order: confirm AQE skew handling, filter NULL or junk keys, then salt. Never "add more workers".

```docs
Adaptive query execution | https://docs.databricks.com/aws/en/optimizations/aqe
Skew join optimization using skew hints | https://docs.databricks.com/aws/en/optimizations/skew-join
```

## 💧 Spill and its precursor

Spill happens when a task's working set does not fit in its memory, so it writes the overflow to local disk and reads it back. Disk is far slower than memory.

```viz compare
{"title": "Spill: what you see, what causes it, what fixes it",
 "items": [
  {"icon": "📈", "title": "Precursor", "sub": "Memory peak in the profile", "color": "amber", "points": ["the high-water mark of one task", "on serverless at demo scale you usually see this, not spill", "colour the graph by Memory peak"]},
  {"icon": "💾", "title": "Real spill", "sub": "spilled_local_bytes > 0", "color": "red", "points": ["❌ serialize, write, read back", "the `DATA_SPILL` insight", "common on fixed-memory classic clusters"]},
  {"icon": "🛠️", "title": "Fixes", "sub": "fewer bytes per task", "color": "green", "points": ["✅ fix the skew or explosion that fed it", "✅ AQE right-sizes partitions", "❌ more workers: same memory per task"]}
 ]}
```

Your recent queries, ranked by bytes shuffled. Reading `system.query.history` needs `SELECT` on it (granted by an admin), and rows arrive 5 to 10 minutes after a query.

```python run
# Your recent queries by shuffle and spill (needs SELECT on system.query.history)
q = """
SELECT date_format(start_time, 'HH:mm:ss')      AS started,
       execution_duration_ms                    AS wall_ms,
       total_task_duration_ms                   AS task_ms,
       round(shuffle_read_bytes / 1e6, 1)       AS shuffle_mb,
       round(spilled_local_bytes / 1e6, 1)      AS spill_mb,
       produced_rows
FROM system.query.history
WHERE executed_by = current_user()
  AND start_time >= current_timestamp() - INTERVAL 2 HOURS
  AND execution_status = 'FINISHED'
ORDER BY shuffle_read_bytes DESC
LIMIT 10"""
rows = safe_system_sql(q, "system.query.history")      # explains what is missing instead of failing
if rows is not None:
    if rows.count() == 0:
        print("No rows yet: query history lags 5 to 10 minutes. Run this cell again later.")
    display(rows)
```

Expected: the four-table join and the dirty join near the top with hundreds of MB shuffled, and `spill_mb` at **0**. Serverless gives tasks enough memory at this scale; the Memory peak of the biggest Exchange is your early warning.

```sim performance-storyboard#spill
title: Spill and row explosion
height: 720
caption: Push more rows into one task until it spills, then shrink the input the cheap way.
```

```docs
Query history system table | https://docs.databricks.com/aws/en/admin/system-tables/query-history
```

## 💥 Row explosion in joins

A join whose key repeats on **both** sides multiplies rows: a customer with 50 orders and 100 events gives 5,000 joined rows. You can compute that number before you run the join.

```sql run
-- Predict the output of po_orders JOIN po_events ON customer_id, without running it
WITH o AS (SELECT customer_id, count(*) AS n_orders FROM po_orders GROUP BY customer_id),
     e AS (SELECT customer_id, count(*) AS n_events FROM po_events GROUP BY customer_id)
SELECT sum(o.n_orders)            AS orders_in,
       sum(e.n_events)            AS events_in,
       sum(o.n_orders * e.n_events) AS rows_out_of_join
FROM o JOIN e USING (customer_id);
```

Expected: about **a billion** rows out of 10 million orders and 20 million events, a quarter of them from the five hot customers alone. Never run that join. The `EXPLODING_JOIN` insight flags joins like it.

A legitimate one-to-many join explodes less, but it still pays to shrink the many side first:

```python run
# Join, then aggregate vs aggregate, then join. Same answer, fewer rows through the join.
JOIN_FIRST = """
SELECT o.customer_id, sum(i.qty) AS units
FROM po_orders o JOIN po_order_items i ON o.order_id = i.order_id
GROUP BY o.customer_id"""
PREAGG = """
WITH per_order AS (SELECT order_id, sum(qty) AS units FROM po_order_items GROUP BY order_id)
SELECT o.customer_id, sum(p.units) AS units
FROM po_orders o JOIN per_order p ON o.order_id = p.order_id
GROUP BY o.customer_id"""
timed("join, then aggregate", JOIN_FIRST, runs=2)
timed("aggregate, then join", PREAGG, runs=2)
same = [spark.sql(f"SELECT sum(units) FROM ({s})").first()[0] for s in (JOIN_FIRST, PREAGG)]
print("Same total units:", same[0] == same[1], same)
```

Expected: the same total. Colour both profiles by **Rows**: about 20 million rows leave the join in the first, about 10 million in the second. With two items per order the time gain is modest; the bigger the fan-out, the bigger the gain. When the repeat is a bug (a dimension with duplicate keys), deduplicate before the join.

```docs
Query performance insights | https://docs.databricks.com/aws/en/sql/user/queries/performance-insights
```

## 🧮 Arrays: explode or higher-order functions

`explode` turns one row with an array into one row per element. Exploding only to aggregate back is a row explosion you can skip: higher-order functions work on the array in place.

```sql run
-- po_baskets: one row per order with arrays of product ids and quantities (a tenth of the orders)
CREATE OR REPLACE TABLE po_baskets AS
SELECT order_id, collect_list(product_id) AS product_ids, collect_list(qty) AS qtys
FROM po_order_items
WHERE pmod(order_id, 10) = 0
GROUP BY order_id;

SELECT count(*) AS baskets, sum(size(qtys)) AS items FROM po_baskets;
```

```python run
# Explode and re-aggregate vs compute on the array in place
EXPLODE_SQL = """
SELECT order_id, count(*) AS items, sum(q) AS units, count_if(q >= 3) AS bulk_lines
FROM po_baskets, LATERAL explode(qtys) AS t(q)
GROUP BY order_id"""
HOF_SQL = """
SELECT order_id, size(qtys) AS items,
       aggregate(qtys, CAST(0 AS BIGINT), (acc, x) -> acc + CAST(x AS BIGINT)) AS units,
       size(filter(qtys, q -> q >= 3)) AS bulk_lines
FROM po_baskets"""
timed("explode + GROUP BY", EXPLODE_SQL, runs=2)
timed("higher-order functions", HOF_SQL, runs=2)
same = [spark.sql(f"SELECT sum(units), sum(bulk_lines) FROM ({s})").first() for s in (EXPLODE_SQL, HOF_SQL)]
print("Same answer:", tuple(same[0]) == tuple(same[1]), tuple(same[0]))
```

Expected: the same totals. The explode version multiplies rows and then shuffles them for the `GROUP BY`; the higher-order version has no Exchange at all and keeps one row per basket.

```docs
Higher-order functions | https://docs.databricks.com/aws/en/semi-structured/higher-order-functions
explode | https://docs.databricks.com/aws/en/sql/language-manual/functions/explode
```

## 🤖 What the platform already does, and where you step in

| Pattern | Absorbed by the platform | Still your job |
|---|---|---|
| Shuffle | ✅ AQE coalesces partitions; Photon shuffle; runtime switch to broadcast | filter early, pre-aggregate, broadcast hint when stats are wrong |
| Skew | ✅ AQE splits skewed join partitions | ⚠️ NULL and junk keys; salt a real hot key |
| Spill | ✅ AQE sizes partitions; serverless sizes memory | fix the skew or explosion behind it |
| Explosion | ❌ nothing: the rows are your logic | pre-aggregate, dedupe keys, higher-order functions |

> 🎯 **Exam tip:** the legacy reflex `spark.conf.set("spark.sql.shuffle.partitions", 200)` is not a fix. On serverless the default is `auto`, and a fixed number can create fewer, larger partitions that spill more.

## Exercise 1: predict the fan-out

The `po_` tables from this demo are enough. Use the counting trick, not the join, for the hottest customer.

```sql todo
-- TODO 1: predict how many rows po_orders JOIN po_events USING (customer_id) returns
--         for the customer with the MOST orders. Do not run the join for that customer!
-- TODO 2: check your method on an ordinary customer (rank 1000 by orders):
--         compare the predicted count with the real join count for that customer
```

```sql solution
-- 1. Prediction for the hottest customer: orders x events, two cheap counts
WITH hot AS (SELECT customer_id FROM po_orders GROUP BY customer_id ORDER BY count(*) DESC LIMIT 1)
SELECT (SELECT customer_id FROM hot) AS customer_id,
       (SELECT count(*) FROM po_orders WHERE customer_id IN (SELECT customer_id FROM hot)) *
       (SELECT count(*) FROM po_events WHERE customer_id IN (SELECT customer_id FROM hot)) AS predicted_rows;
-- about 500,000 orders x about 100 events = about 50 million rows for ONE customer

-- 2. Same method vs the real join for an ordinary customer (rank 1000 by orders)
WITH ranked AS (SELECT customer_id, row_number() OVER (ORDER BY count(*) DESC) AS rk
                FROM po_orders GROUP BY customer_id),
     c AS (SELECT customer_id FROM ranked WHERE rk = 1000),
     o AS (SELECT customer_id, count(*) AS n_orders FROM po_orders
           WHERE customer_id IN (SELECT customer_id FROM c) GROUP BY customer_id),
     e AS (SELECT customer_id, count(*) AS n_events FROM po_events
           WHERE customer_id IN (SELECT customer_id FROM c) GROUP BY customer_id),
     j AS (SELECT po.customer_id, count(*) AS actual_rows
           FROM po_orders po JOIN po_events pe ON po.customer_id = pe.customer_id
           WHERE po.customer_id IN (SELECT customer_id FROM c) GROUP BY po.customer_id)
SELECT o.customer_id, o.n_orders, e.n_events, o.n_orders * e.n_events AS predicted_rows, j.actual_rows
FROM o JOIN e ON o.customer_id = e.customer_id JOIN j ON o.customer_id = j.customer_id;
-- predicted_rows = actual_rows: for an inner equi-join the output per key is left count x right count.

-- Clean up the tables of this demo (the shared po_ tables stay for the next lessons):
-- DROP TABLE po_items_dirty; DROP TABLE po_baskets;
```

## ⚠️ Common mistakes

- ❌ Adding workers for skew or spill. The hot task keeps the same memory and the same rows.
- ❌ Setting `spark.sql.shuffle.partitions` or broadcast thresholds by habit. On serverless the first is `auto` and the second cannot be set.
- ❌ Joining on keys that repeat on both sides without counting first. Predict the rows, then decide.
- ❌ `explode` followed by `GROUP BY` back to one row per array, when `aggregate`, `filter` or `size` would do.
- ⚠️ Filtering NULL keys changes the result of an outer join. Know whether those rows matter.
- ✅ Read the Exchange, the max vs median task time and the Rows count before changing code.

## 🧭 Cheat sheet

| Pattern | Signature | Cheapest fix |
|---|---|---|
| Shuffle | Exchange nodes, `shuffle_read_bytes` | less data in: filter, pre-aggregate, broadcast the small side |
| Skew | max task ≫ median, `DATA_SKEW` | AQE first, then drop NULL or junk keys, salt last |
| Spill | `spilled_local_bytes > 0`, `DATA_SPILL` | fix the skew or explosion behind it |
| Explosion | rows out ≫ rows in, `EXPLODING_JOIN` | pre-aggregate, dedupe keys, higher-order functions |
