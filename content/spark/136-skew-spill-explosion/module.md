---
title: Skew, spill and row explosion
summary: Recognise the three classic slow-downs after a shuffle in the Spark UI and the query profile, measure them on your own data, and apply the cheapest fix first. AQE skew join, filtering hot and NULL keys, pre-aggregation, deduplication and salting.
icon: 🐘
level: Advanced
minutes: 12
group: Monitoring and optimization
tags: [Apache Spark, Skew, Spill, Shuffle, AQE, Query profile, Performance]
---
# Skew, spill and row explosion

> A query is fine on Monday and crawls on Friday. The scan did not change; something after the shuffle did. Three patterns cause most of that pain, and each one leaves its own fingerprint in the profile.

**The one idea to remember:** skew, spill and explosion are all **too many rows in the wrong place**. Find the signature first, then reduce the rows that enter the shuffle. Bigger clusters rarely help.

## 🩺 Three patterns, three signatures

```viz compare
{"items": [{"icon": "🐘", "title": "Skew", "sub": "one task does the work", "color": "amber",
            "points": ["Max task time ≫ median or 75th percentile", "Max shuffle read ≫ median", "Insight: **DATA_SKEW**"], "foot": "hot keys or NULL keys"},
           {"icon": "💧", "title": "Spill", "sub": "a task outgrew its memory", "color": "blue",
            "points": ["Spill (memory) and spill (disk) > 0", "Peak memory near the limit", "Insight: **DATA_SPILL**"], "foot": "big partitions, wide rows"},
           {"icon": "💥", "title": "Explosion", "sub": "rows out ≫ rows in", "color": "red",
            "points": ["A join or explode with far more output rows than input", "The next Exchange carries the inflated volume", "Insight: **EXPLODING_JOIN**"], "foot": "fan-out or duplicate keys"}]}
```

They feed each other: skew concentrates rows on one task, which then spills; an explosion multiplies rows right before a shuffle, which inflates both.

## 🐘 Skew: one straggler task

All rows of one key go to one shuffle partition (`pmod(hash(key), N)`). If 40% of orders belong to one customer, one task gets 40% of the work. Every NULL key also hashes to the same value.

```viz table
{"title": "One stage after a shuffle on customer_id (6 of its tasks)", "columns": ["task", "shuffle read", "duration", "spill"],
 "rows": [["0", "22 MB", "4 s", "0"], ["1", "25 MB", "5 s", "0"], ["2", "2.1 GB", "6.5 min", "3.4 GB"], ["3", "24 MB", "4 s", "0"],
          ["4", "21 MB", "4 s", "0"], ["5", "23 MB", "5 s", "0"]],
 "steps": [
  {"label": "Summary metrics", "note": "The stage page lists min, 25th, median, 75th percentile and max per metric. Here median is about 4 s, max 6.5 min."},
  {"label": "The straggler", "note": "Task 2 read 100 times more shuffle data than its peers. The other cores finished and sat idle.", "hl": [2]},
  {"label": "Rule of thumb", "note": "The Databricks guide: if **max duration exceeds the 75th percentile by 50% or more**, suspect skew."},
  {"label": "Skew causes spill", "note": "The same task also spilled: its partition did not fit in memory. Fix the skew and the spill usually disappears.", "upd": {"2": {"spill": "3.4 GB ⚠️"}}, "hl": [2]}
 ]}
```

```docs
Skew and spill on the stage page | https://docs.databricks.com/aws/en/optimizations/spark-ui-guide/long-spark-stage-page
Query profile | https://docs.databricks.com/aws/en/sql/user/queries/query-profile
```

## 🧹 Fix skew, cheapest first

```viz flow
{"title": "The skew fix order",
 "nodes": [{"icon": "⚡", "title": "AQE skew join", "sub": "already on", "color": "green"},
           {"icon": "🧹", "title": "Drop junk keys", "sub": "NULL, -1, 'unknown'", "color": "teal"},
           {"icon": "📉", "title": "Pre-aggregate", "sub": "fewer rows per key", "color": "blue"},
           {"icon": "🧂", "title": "Salt", "sub": "last resort", "color": "amber"}],
 "edges": ["still skewed?", "still skewed?", "still skewed?"],
 "steps": [
  {"label": "AQE", "focus": [0], "note": "In sort-merge and shuffled hash joins, AQE splits a partition larger than **5× the median and 256 MB**, and copies the matching partition of the other side. Check the plan for `isSkew=true`. It does not split a skewed `GROUP BY`, and broadcast joins are never skew-optimized."},
  {"label": "Junk keys", "focus": [1], "note": "NULL keys cannot match an equi-join but still pile into one partition in outer joins and aggregations. `WHERE key IS NOT NULL` before the join is a one-line fix."},
  {"label": "Pre-aggregate", "focus": [2], "note": "Aggregate the big side per key before the join, so the hot key arrives as one row instead of millions."},
  {"label": "Salt", "focus": [3], "note": "Split the hot key into N sub-keys. It works, but it replicates the other side N times and makes the query harder to read."}
 ]}
```

If the other side is small, broadcast it: no shuffle, so no skewed partition. Databricks also has a `SKEW` hint for Delta tables, but AQE makes it rarely needed.

```docs
Adaptive query execution: skew join | https://docs.databricks.com/aws/en/optimizations/aqe
Skew join hints | https://docs.databricks.com/aws/en/optimizations/skew-join
```

## 🧂 Salting, step by step

Customer 7 owns 40% of the orders. Both tables are large, so neither can be broadcast.

```viz table
{"title": "Salting with N = 3", "columns": ["side", "customer_id", "salt", "goes to"],
 "rows": [["orders", 7, "", "one partition, 40% of rows"], ["customers", 7, "", "one partition"]],
 "steps": [
  {"label": "Before", "note": "Every order of customer 7 hashes to the same partition."},
  {"label": "Salt the big side", "note": "Give each order a random salt from 0 to N-1. `(7, 0)`, `(7, 1)` and `(7, 2)` hash to different partitions.", "upd": {"0": {"salt": "rand 0..2", "goes to": "3 partitions, ~13% each"}}},
  {"label": "Replicate the other side", "note": "The customer row must meet every salt, so it is copied N times: one row per salt value.", "upd": {"1": {"salt": "0, 1, 2", "goes to": "3 copies"}}, "add": [["customers", 7, "1", "copy"], ["customers", 7, "2", "copy"]]},
  {"label": "Join on key + salt", "note": "`ON o.customer_id = c.customer_id AND o.salt = c.salt`. The hot key is spread over 3 tasks. The price: N copies of one side and a more complex query.", "hl": [0, 1, 2, 3]}
 ]}
```

For a skewed **aggregation**, salt, aggregate per `(key, salt)`, then aggregate again per key. Exercise 2 does exactly that.

## 💧 Spill: a task outgrew its memory

Shuffles, sorts, hash joins and aggregations work in **execution memory**. When a task's working set does not fit, it serializes data to local disk and reads it back later. Disk is 10 to 100 times slower than memory.

| Cause | Fix |
|---|---|
| A few huge partitions (often skew) | Fix the skew; let AQE and auto shuffle partitions size the tasks |
| Too few shuffle partitions on classic compute | `spark.sql.shuffle.partitions = auto` (cluster setting) |
| Wide rows: long strings, arrays, structs | Select fewer columns before the shuffle |
| An explosion before the shuffle | Pre-aggregate or deduplicate first |

**More workers do not fix spill**: each task still gets the same memory. On serverless you rarely see real spill at demo scale; the **memory peak** in the query profile is the early warning.

```docs
Spark memory issues | https://docs.databricks.com/aws/en/optimizations/spark-ui-guide/spark-memory-issues
```

## 💥 Row explosion: rows out ≫ rows in

A join on a key that is not unique on either side multiplies rows: k matches on the left times m on the right give k × m rows.

```viz table
{"title": "orders JOIN orders ON customer_id (self-join)", "columns": ["step", "rows in", "rows out", "fix"],
 "rows": [],
 "steps": [
  {"label": "Fan-out", "note": "60,000 orders, 500 customers, about 120 orders each. Every order meets all orders of its customer: about 120 × 120 rows per customer.", "add": [["join", "60,000 + 60,000", "about 7,200,000", ""]]},
  {"label": "Then aggregate", "note": "A `GROUP BY customer_id` collapses it back to 500 rows. The 7 million rows were shuffled for nothing.", "add": [["aggregate", "7,200,000", "500", ""]]},
  {"label": "Pre-aggregate", "note": "Aggregate one side per customer **first**: 500 rows. Now the join outputs 60,000 rows, one per order.", "upd": {"0": {"fix": "aggregate first → 60,000 out"}}, "hl": [0]},
  {"label": "Or no join at all", "note": "\"Each order with its customer's total\" is a window function: `sum(quantity) OVER (PARTITION BY customer_id)`. One shuffle, no fan-out.", "upd": {"1": {"fix": "window function"}}, "hl": [1]}
 ]}
```

Duplicate keys by mistake (a dimension loaded twice) explode the same way: **deduplicate before the join**. For array columns, higher-order functions (`aggregate`, `filter`, `transform`) work in place, where `explode` plus `GROUP BY` multiplies rows.

```docs
Higher-order functions | https://docs.databricks.com/aws/en/semi-structured/higher-order-functions
```

## 🎮 Play: skew and spill

The first frame splits a skewed partition the way AQE does. The second fills a task's memory until it spills, then multiplies rows with a fan-out join.

```sim performance-storyboard#skew
title: Skew
height: 680
caption: One hot key, one straggler task. Try AQE's split, a NULL-key filter and salting, and watch the task times even out.
```

```sim performance-storyboard#spill
title: Spill and row explosion
height: 680
caption: Push more rows into one task until memory runs out, then see how a fan-out join inflates the next shuffle.
```

## 🧪 Try it: make skew and explosion, then measure them

```dataset retail
```

```sql run
-- A skewed copy: 40% of orders belong to customer 7, 10% have no customer
CREATE OR REPLACE TABLE skew_orders AS
SELECT order_id, order_date, product_id, quantity, status,
       CASE WHEN order_id % 10 < 4 THEN 7L
            WHEN order_id % 10 = 4 THEN NULL
            ELSE customer_id END AS customer_id
FROM fact_orders;

-- Simulate an 8-partition shuffle on customer_id: rows per partition
SELECT pmod(hash(customer_id), 8) AS partition, count(*) AS row_count
FROM skew_orders GROUP BY ALL ORDER BY row_count DESC;
```

```sql run
-- Max versus median partition: the skew ratio
WITH p AS (SELECT pmod(hash(customer_id), 8) AS partition, count(*) AS row_count FROM skew_orders GROUP BY ALL)
SELECT max(row_count) AS max_rows, median(row_count) AS median_rows,
       round(max(row_count) / median(row_count), 1) AS skew_ratio
FROM p;
```

```sql run
-- Row explosion: rows in versus rows out of a self-join on customer_id
SELECT (SELECT count(*) FROM fact_orders) AS rows_in, count(*) AS rows_out
FROM fact_orders a JOIN fact_orders b ON a.customer_id = b.customer_id;
```

```sql run
-- The fix: aggregate first, so the join meets one row per customer
WITH per_customer AS (SELECT customer_id, sum(quantity) AS customer_units FROM fact_orders GROUP BY customer_id)
SELECT count(*) AS rows_out FROM fact_orders o JOIN per_customer pc ON o.customer_id = pc.customer_id;
```

> Click **See performance** under the self-join cell and color the profile by **Rows**: the count jumps at the join. All NULL keys share one partition because `hash(NULL)` is always the seed, 42.

## Exercise 1: remove the junk keys

Predict how the skew ratio changes when you drop the NULL keys, then when you also leave out customer 7. Which of the two is a "free" fix, and which changes the answer?

```sql todo
-- TODO 1: the skew ratio query on skew_orders WHERE customer_id IS NOT NULL
-- TODO 2: the same, also excluding customer_id = 7
```

```sql solution
WITH p AS (SELECT pmod(hash(customer_id), 8) AS partition, count(*) AS row_count
           FROM skew_orders WHERE customer_id IS NOT NULL GROUP BY ALL)
SELECT max(row_count) AS max_rows, median(row_count) AS median_rows, round(max(row_count) / median(row_count), 1) AS skew_ratio FROM p;

WITH p AS (SELECT pmod(hash(customer_id), 8) AS partition, count(*) AS row_count
           FROM skew_orders WHERE customer_id IS NOT NULL AND customer_id <> 7 GROUP BY ALL)
SELECT max(row_count) AS max_rows, median(row_count) AS median_rows, round(max(row_count) / median(row_count), 1) AS skew_ratio FROM p;
-- Dropping NULLs is free for an inner join: they could never match.
-- Customer 7 is real data. Removing it changes the result, so handle it with AQE, a broadcast or salting.
```

## Exercise 2: a salted two-stage aggregation

Count orders per customer in two stages: first per `(customer_id, salt)` with a random salt from 0 to 7, then per `customer_id`. Check that the result matches a plain `GROUP BY`.

```python todo
from pyspark.sql import functions as F

orders = spark.table("skew_orders").where("customer_id IS NOT NULL")
# TODO 1: add a column salt = (rand(seed=1) * 8) cast to int
# TODO 2: stage 1: groupBy customer_id, salt -> count as n
# TODO 3: stage 2: groupBy customer_id -> sum(n) as orders
# TODO 4: compare with orders.groupBy("customer_id").count() for customer 7
```

```python solution
from pyspark.sql import functions as F

orders = spark.table("skew_orders").where("customer_id IS NOT NULL")
salted = orders.withColumn("salt", (F.rand(seed=1) * 8).cast("int"))
stage1 = salted.groupBy("customer_id", "salt").agg(F.count("*").alias("n"))   # the hot key is split 8 ways
stage2 = stage1.groupBy("customer_id").agg(F.sum("n").alias("orders"))      # at most 8 rows per key left

display(stage2.where("customer_id = 7"))
display(orders.groupBy("customer_id").count().where("customer_id = 7"))      # same number
# Spark already pre-aggregates inside each task (partial aggregation), so salting a count rarely pays off.
# It helps for aggregations that cannot be computed partially, such as collect_list or exact distinct counts.

# Clean up the demo table when you are done
# spark.sql("DROP TABLE skew_orders")
```

## ⚠️ Common mistakes

- ❌ Adding workers to fix a straggler. One task holds the hot partition; more cores only wait longer.
- ❌ Salting first. Check AQE, junk keys, pre-aggregation and a broadcast before you rewrite the query.
- ❌ Joining to a dimension that has duplicate keys. Every duplicate multiplies the fact rows; deduplicate first.
- ❌ `explode` then `GROUP BY` to compute something per array. Use `aggregate`, `filter` or `size` on the array.
- ✅ Compare max with median (or 75th percentile) task time, check spill, and compare rows out with rows in at every join.

## 🧭 Cheat sheet

| Symptom | Where | First fix |
|---|---|---|
| Max task time ≫ 75th percentile | Spark UI stage page, DATA_SKEW | AQE skew join, drop NULL keys, broadcast |
| Spill > 0, high memory peak | stage page, query profile | fix skew, fewer columns, auto shuffle partitions |
| Rows out ≫ rows in at a join | query profile colored by Rows, EXPLODING_JOIN | pre-aggregate, deduplicate, window function |
| Hot key in a big ⋈ big join | plan without `isSkew=true` | salt key + replicate the other side |
| Measure skew without a cluster UI | `pmod(hash(key), N)` + `GROUP BY` | — |
