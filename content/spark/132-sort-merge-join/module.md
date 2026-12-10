---
title: Sort-merge join, step by step
summary: Follow a big-to-big equi-join through its three phases. Compute the shuffle partition of a key yourself, walk the merge with two pointers (duplicate keys included), see where it spills, and find SortMergeJoin, Exchange and Sort in EXPLAIN.
icon: 🪢
level: Advanced
minutes: 12
group: Monitoring and optimization
tags: [Apache Spark, Joins, Shuffle, Sort-merge join, AQE, EXPLAIN]
---
# Sort-merge join, step by step

> When neither table is small, Spark cannot copy one of them to every executor. It shuffles **both** tables so that equal keys meet in the same task, sorts each task's rows, and walks the two sorted lists side by side.

**The one idea to remember:** in a sort-merge join **both tables, including the big one, cross the network**, sorted by the same hash rule. That network trip is exactly the cost a broadcast hash join avoids.

## 🐘 Two big tables, one rule

`fact_orders JOIN dim_customer ON customer_id`, with both sides far too large to broadcast. Step through the three phases.

```viz flow
{"title": "orders JOIN customers, sort-merge",
 "nodes": [{"icon": "📦", "title": "Scan", "sub": "both tables, in place", "color": "blue", "items": ["rows of customer 8 sit in many tasks"]},
           {"icon": "#️⃣", "title": "Exchange", "sub": "pmod(hash(key), N)", "color": "amber", "items": ["map side: write blocks to local disk", "reduce side: fetch over the network"]},
           {"icon": "🔤", "title": "Sort", "sub": "each partition by key", "color": "purple", "items": ["spills to disk if it does not fit"]},
           {"icon": "🤝", "title": "Merge", "sub": "two pointers, one pass", "color": "green"}],
 "edges": ["hash", "fetch", "walk"],
 "steps": [
  {"label": "Scan", "focus": [0], "note": "Stage 1 reads both tables. The orders of customer 8 are spread over many tasks, so no task can join them yet."},
  {"label": "Exchange", "focus": [1], "note": "Every row gets a partition number from its key. Both sides use the **same** function and the **same** N, so customer 8 from either table lands in the same partition. All rows of **both** tables move."},
  {"label": "Sort", "focus": [2], "note": "Stage 2: each task now holds one partition of each side and sorts both by `customer_id`."},
  {"label": "Merge", "focus": [3], "note": "The task walks the two sorted lists once, like a zipper, and emits matching pairs. Only one key group is held in memory at a time."}
 ]}
```

The join needs an **equality** condition (`o.customer_id = c.customer_id`) and keys that can be sorted. Ranges and inequalities cannot be hashed, so they use other strategies.

## #️⃣ Same key, same partition number

The Exchange computes `pmod(hash(key), N)`. `hash` is Murmur3 (seed 42), the same function as SQL's `hash()`. `N` is `spark.sql.shuffle.partitions`: 200 by default on classic compute, after which AQE coalesces small partitions; serverless picks it for you. Here N = 4, with real `BIGINT` hash values.

```viz table
{"title": "pmod(hash(customer_id), 4) for BIGINT keys",
 "columns": ["side", "customer_id", "hash(customer_id)", "partition"],
 "rows": [],
 "steps": [
  {"label": "Order, key 8", "note": "`hash(8L)` is -1131184084. `pmod` keeps the result non-negative: partition **0**.", "add": [["orders", 8, "-1131184084", "0"]]},
  {"label": "Customer, key 8", "note": "The other side runs the identical function on the identical value. Partition **0** again: the two rows will meet.", "add": [["customers", 8, "-1131184084", "0"]]},
  {"label": "Key 3", "note": "A different key can land elsewhere: `hash(3L)` = 519220707, partition **3**.", "add": [["orders", 3, "519220707", "3"], ["customers", 3, "519220707", "3"]]},
  {"label": "Key 11", "note": "Partition **1**. Each reduce task fetches its partition from every map task of **both** tables.", "add": [["orders", 11, "-17979279", "1"]]},
  {"label": "Collisions are fine", "note": "Keys 2, 5, 8, 12 and 15 all hash to partition 0. A partition holds many keys; the sort and merge separate them.", "add": [["orders", 15, "-18083236", "0"]], "hl": [0, 1, 5]}
 ]}
```

```docs
Performance tuning: join strategy hints and AQE | https://spark.apache.org/docs/latest/sql-performance-tuning.html
Adaptive query execution | https://docs.databricks.com/aws/en/optimizations/aqe
```

## 🎮 Play: the shuffle, then the merge

The first frame moves rows through an Exchange. The second runs a whole sort-merge join: shuffle both sides, sort, then merge.

```sim performance-storyboard#shuffle
title: What a shuffle really does
height: 680
caption: Watch map tasks write one block per target partition, and reduce tasks fetch their block from every map task.
```

```sim performance-storyboard#smj
title: Sort-merge join, step by step
height: 720
caption: Shuffle both sides by the key, sort each partition, then walk the two sorted lists with two pointers.
```

## 🔤 Sort, and spill when it does not fit

Each reduce task sorts its partition of each side by the key. The plan shows this as `Sort [customer_id ASC NULLS FIRST]`. The sorter uses execution memory; when that runs out it writes sorted runs to local disk and merges them later.

```viz timeline
{"title": "One reduce task sorting a large partition",
 "items": [
  {"label": "1", "title": "Fetch", "sub": "blocks arrive", "color": "blue", "note": "The task pulls its partition from every map task, over the network."},
  {"label": "2", "title": "Sort in memory", "sub": "execution memory", "color": "purple", "note": "Rows are sorted in memory while they fit."},
  {"label": "3", "title": "Spill", "sub": "memory is full", "color": "red", "note": "The sorted run is serialized and written to local disk. The Spark UI counts it as **spill (memory)** and **spill (disk)**."},
  {"label": "4", "title": "Merge the runs", "sub": "read back", "color": "amber", "note": "The runs on disk are merged into one sorted stream. Correct, but every spilled byte was written and read again."},
  {"label": "5", "title": "Feed the merge", "sub": "streaming", "color": "green", "note": "The sorted stream goes to the join. Spill makes a sort-merge join slow, but it rarely makes it fail. That is why it is the safe default."}
 ]}
```

A skewed key makes one partition huge, so that one task spills while the others are idle. The "Skew, spill and row explosion" module covers the fixes.

## 🤝 The merge walk, with duplicate keys

Partition 0 after the sort. Left `orders` keys: 2, 5, 8, 8, 15. Right `tickets` keys: 2, 8, 8, 12, 15. One pointer per side, and both only move forward.

```viz table
{"title": "Merge walk on partition 0", "columns": ["left", "right", "compare", "result"],
 "rows": [],
 "steps": [
  {"label": "2 = 2", "note": "Keys equal: emit the pair, move on.", "add": [["o1 (2)", "t1 (2)", "2 = 2", "emit o1+t1"]]},
  {"label": "5 < 8", "note": "The left key is smaller, so it can never match anything further right. Advance the **left** pointer. An inner join drops o2.", "add": [["o2 (5)", "t2 (8)", "5 < 8", "advance left"]]},
  {"label": "8 = 8", "note": "Equal keys. The right side has **two** rows with key 8, so Spark buffers the whole group (t2, t3) and pairs it with o3.", "add": [["o3 (8)", "t2, t3 (8)", "8 = 8, buffer group", "emit o3+t2, o3+t3"]]},
  {"label": "8 again", "note": "The next left row has the same key. Replay the buffered group instead of moving the right pointer back. Two times two rows give **four** output rows.", "add": [["o4 (8)", "buffer (8)", "same key", "emit o4+t2, o4+t3"]]},
  {"label": "15 > 12", "note": "Now the right key is smaller. Advance the **right** pointer: t4 has no order.", "add": [["o5 (15)", "t4 (12)", "15 > 12", "advance right"]]},
  {"label": "15 = 15", "note": "Emit, and both lists are finished. 6 rows out, each input row read **once**, in order. Only the buffered group needs memory, and that buffer can also spill.", "add": [["o5 (15)", "t5 (15)", "15 = 15", "emit o5+t5"]]}
 ]}
```

NULL keys never match an equi-join, so Spark adds `isnotnull(customer_id)` filters before the shuffle of an inner join.

## 📋 Find it in EXPLAIN

```viz code
title: EXPLAIN of orders JOIN customers with a MERGE hint (simplified)
lang: text
---
AdaptiveSparkPlan isFinalPlan=false
+- SortMergeJoin [customer_id#3L], [customer_id#21L], Inner
   :- Sort [customer_id#3L ASC NULLS FIRST], false, 0
   :  +- Exchange hashpartitioning(customer_id#3L, 200), ENSURE_REQUIREMENTS
   :     +- Filter isnotnull(customer_id#3L)
   :        +- FileScan parquet fact_orders [order_id, customer_id, quantity]
   +- Sort [customer_id#21L ASC NULLS FIRST], false, 0
      +- Exchange hashpartitioning(customer_id#21L, 200), ENSURE_REQUIREMENTS
         +- Filter isnotnull(customer_id#21L)
            +- FileScan parquet dim_customer [customer_id, region]
---
2 | The strategy | `SortMergeJoin` on `customer_id`, inner join. No build side: both sides are streamed.
4,8 | Two Exchanges | `hashpartitioning(customer_id, 200)` on **each** side: the same key, the same N. Both tables are shuffled.
3,7 | Two Sorts | Each partition is sorted by the key before the merge.
5,9 | NULLs filtered | NULL keys can never match, so they are dropped before they are shuffled.
1 | AQE | Not final yet. At runtime AQE may coalesce the 200 partitions, split a skewed one, or turn the join into a broadcast.
```

> On serverless and SQL warehouses the plan is Photon's. Photon often picks `PhotonShuffledHashJoin` instead of a sort-merge join: the same two Exchanges, but a hash table per partition instead of the sort. The double shuffle is the same.

```docs
EXPLAIN | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-explain
Query profile | https://docs.databricks.com/aws/en/sql/user/queries/query-profile
```

## ⚖️ Three ways to join on a key

```viz compare
{"items": [{"icon": "📡", "title": "Broadcast hash join", "sub": "one side is small", "color": "green",
            "points": ["✅ the big table **never moves**", "✅ no sort", "❌ small side must fit in memory everywhere"], "foot": "BroadcastExchange + BroadcastHashJoin"},
           {"icon": "🪢", "title": "Sort-merge join", "sub": "both sides large", "color": "amber",
            "points": ["❌ **both** tables cross the network", "❌ both sides sorted", "✅ any size; sort and buffer can spill"], "foot": "Exchange ×2 + Sort ×2 + SortMergeJoin"},
           {"icon": "🧺", "title": "Shuffled hash join", "sub": "one side is medium", "color": "purple",
            "points": ["❌ same double shuffle", "✅ no sort: hash the smaller side per partition", "⚠️ each build partition must fit in memory"], "foot": "Exchange ×2 + ShuffledHashJoin"}]}
```

**AQE at runtime:** after the shuffle stages finish, AQE knows the real sizes. If one side is below `spark.databricks.adaptive.autoBroadcastJoinThreshold` (30 MB), it replaces the sort-merge join with a broadcast hash join. The shuffle has already been paid; only the sort and merge are saved. Fresh statistics or a `BROADCAST` hint avoid the shuffle from the start.

> 🎯 **Exam tip:** "Which join shuffles both tables?" Sort-merge join (and shuffled hash join). "Which join avoids shuffling the large table?" Broadcast hash join.

## 🧪 Try it: hash, shuffle and merge

```dataset retail
```

At demo scale every table is far below 10 MB, so Spark would broadcast. A `MERGE` hint forces the sort-merge join.

```sql run
-- Force a sort-merge join and read the plan
EXPLAIN FORMATTED
SELECT /*+ MERGE(c) */ c.region, sum(o.quantity) AS units
FROM fact_orders o JOIN dim_customer c ON o.customer_id = c.customer_id
GROUP BY c.region;
```

```sql run
-- Compute the partition number yourself, with N = 4
SELECT customer_id, hash(customer_id) AS h, pmod(hash(customer_id), 4) AS partition
FROM dim_customer
WHERE customer_id IN (2, 3, 5, 8, 11, 15)
ORDER BY partition, customer_id;
```

```python run
# Does a real hash repartition put each row where the formula says?
from pyspark.sql import functions as F

df = (spark.table("fact_orders")
      .repartition(4, "customer_id")
      .withColumn("actual", F.spark_partition_id())
      .withColumn("formula", F.expr("pmod(hash(customer_id), 4)")))
display(df.groupBy((F.col("actual") == F.col("formula")).alias("same_partition")).count())
```

> Expect every row in `same_partition = true`: `repartition(n, col)` uses the same hash partitioning as a join's Exchange. Now run the hinted join itself (drop `EXPLAIN FORMATTED`), click **See performance** under the cell and find the two shuffles in the query profile.

## Exercise 1: the type of the key matters

Predict the partition of the key 8 for N = 4 when it is an `INT` and when it is a `BIGINT`. Then explain why Spark casts both join keys to one common type before the Exchange.

```sql todo
-- TODO: pmod(hash(...), 4) for 8 as INT and for 8 as BIGINT (8L)
```

```sql solution
SELECT pmod(hash(8), 4)  AS int_partition,      -- 3
       pmod(hash(8L), 4) AS bigint_partition;   -- 0
-- Murmur3 hashes the bytes: a 4-byte INT and an 8-byte BIGINT give different hashes.
-- If one side hashed INT and the other BIGINT, equal keys would land in different
-- partitions and never meet. So the analyzer casts both keys to a common type first.
```

## Exercise 2: count the output of a merge

Build the two sorted lists from the merge walk as tiny tables and predict the row count of the inner join **before** you run it. Then predict a left join.

```sql todo
-- TODO 1: smj_orders with keys 2, 5, 8, 8, 15 and smj_tickets with keys 2, 8, 8, 12, 15 (VALUES)
-- TODO 2: count the inner join on the key
-- TODO 3: count the left join (orders on the left)
```

```sql solution
CREATE OR REPLACE TABLE smj_orders  AS SELECT * FROM VALUES (1, 2L), (2, 5L), (3, 8L), (4, 8L), (5, 15L) AS t(order_no, k);
CREATE OR REPLACE TABLE smj_tickets AS SELECT * FROM VALUES (1, 2L), (2, 8L), (3, 8L), (4, 12L), (5, 15L) AS t(ticket_no, k);

SELECT count(*) FROM smj_orders o JOIN smj_tickets t ON o.k = t.k;       -- 6: 1 + 2×2 + 1
SELECT count(*) FROM smj_orders o LEFT JOIN smj_tickets t ON o.k = t.k;  -- 7: plus order 2 (key 5) with NULLs
-- Duplicate keys multiply: 2 orders × 2 tickets for key 8 give 4 rows.

-- Clean up the demo tables when you are done
-- DROP TABLE smj_orders; DROP TABLE smj_tickets;
```

## ⚠️ Common mistakes

- ❌ "A sort-merge join only shuffles the smaller table." It shuffles **both**, the big one included. Only a broadcast join leaves the big table in place.
- ❌ "More shuffle partitions make the join cheaper." The bytes that cross the network stay the same; only the task size changes.
- ❌ "AQE's switch to broadcast saves the shuffle." It happens after the shuffle stages have run, so it saves the sort and merge.
- ❌ Expecting `SortMergeJoin` on serverless every time. Photon often shows `ShuffledHashJoin`; look for the two `Exchange hashpartitioning` nodes.
- ✅ Join on keys of the same type, filter and pre-aggregate before the join, and broadcast whatever is really small.

## 🧭 Cheat sheet

| I want to… | Use |
|---|---|
| See the strategy | `EXPLAIN FORMATTED SELECT ...` |
| Force a sort-merge join | `/*+ MERGE(t) */` (aliases `SHUFFLE_MERGE`, `MERGEJOIN`) |
| Know where key k goes | `pmod(hash(k), N)` with the key's real type |
| Spot the shuffle | `Exchange hashpartitioning(key, N)` on both sides |
| Spot spill | Spark UI stage page or query profile: spill size |
| Avoid the big-side shuffle | Broadcast the small side: `/*+ BROADCAST(t) */` |
