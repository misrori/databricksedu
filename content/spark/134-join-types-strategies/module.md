---
title: Join types and join strategies
summary: Separate the two questions behind every join. The join type decides which rows come out, the strategy decides how Spark computes them. Learn which strategies support which types, how Spark chooses, how hints work, and find each strategy in EXPLAIN.
icon: 🧭
level: Advanced
minutes: 12
group: Monitoring and optimization
tags: [Apache Spark, Joins, Join hints, Broadcast, EXPLAIN, Performance]
---
# Join types and join strategies

> "Left join" and "broadcast join" sound like the same kind of word, but they answer different questions. The **type** is part of your query's meaning. The **strategy** is Spark's choice of algorithm, and the type limits which algorithms are allowed.

**The one idea to remember:** the join **type** fixes the result, the join **strategy** fixes the cost. Change the strategy and the answer stays the same; change the type and you get a different answer.

## 🧭 Two questions about every join

```viz compare
{"items": [{"icon": "🔗", "title": "Join type", "sub": "what comes out", "color": "blue",
            "points": ["inner, left / right / full outer", "left semi, left anti, cross", "You choose it: it is part of the SQL", "Changing it changes the result"], "foot": "JOIN, LEFT JOIN, EXISTS, NOT EXISTS ..."},
           {"icon": "⚙️", "title": "Join strategy", "sub": "how it is computed", "color": "amber",
            "points": ["broadcast hash, shuffled hash, sort-merge", "broadcast nested loop, cartesian product", "Spark chooses it from sizes and the condition", "Changing it changes only the cost"], "foot": "visible in EXPLAIN and the query profile"}]}
```

You influence the strategy with statistics and **hints**. You cannot pick a strategy that does not support your join type: Spark silently uses another one.

## 🔗 Seven join types on two tiny tables

`customers`: 1 Ann, 2 Bob, 3 Cy. `orders`: o1 and o2 for customer 1, o3 for customer 4 (unknown). Step through the types; customers are on the left.

```viz table
{"title": "customers c ? JOIN orders o ON c.id = o.customer_id", "columns": ["type", "rows", "result"],
 "rows": [],
 "steps": [
  {"label": "INNER", "note": "Only pairs that match. Bob, Cy and o3 disappear.", "add": [["INNER", 2, "Ann+o1, Ann+o2"]]},
  {"label": "LEFT OUTER", "note": "Every customer, matched or not. Unmatched ones get NULL order columns.", "add": [["LEFT", 4, "Ann+o1, Ann+o2, Bob+NULL, Cy+NULL"]]},
  {"label": "RIGHT OUTER", "note": "Every order. o3 has no customer, so its customer columns are NULL.", "add": [["RIGHT", 3, "Ann+o1, Ann+o2, NULL+o3"]]},
  {"label": "FULL OUTER", "note": "Both sides keep their unmatched rows.", "add": [["FULL", 5, "Ann+o1, Ann+o2, Bob+NULL, Cy+NULL, NULL+o3"]]},
  {"label": "LEFT SEMI", "note": "Customers that **have** an order, each once, with customer columns only. `WHERE EXISTS` and `IN` become this.", "add": [["LEFT SEMI", 1, "Ann"]]},
  {"label": "LEFT ANTI", "note": "Customers **without** an order. `WHERE NOT EXISTS` becomes this.", "add": [["LEFT ANTI", 2, "Bob, Cy"]]},
  {"label": "CROSS", "note": "Every customer with every order: 3 × 3. No condition at all.", "add": [["CROSS", 9, "every pair"]]}
 ]}
```

```docs
JOIN | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-select-join
```

## ⚙️ Five strategies

| Strategy | Needs `a.k = b.k`? | What moves | Plan node |
|---|---|---|---|
| Broadcast hash | yes | small side copied to every executor | `BroadcastHashJoin` |
| Shuffled hash | yes | both sides shuffled, hash table per partition | `ShuffledHashJoin` |
| Sort-merge | yes | both sides shuffled and sorted | `SortMergeJoin` |
| Broadcast nested loop | no | small side copied, every pair compared | `BroadcastNestedLoopJoin` |
| Cartesian product | no | both sides, every pair compared | `CartesianProduct` |

The three hash or sort strategies need an **equality** on the key. Ranges, inequalities and `OR` conditions leave only the two nested-loop strategies, which compare every pair and get slow fast.

## ✅ Which strategy can run which type

The **build** side is the one held in memory. It cannot report its unmatched rows, because no single task sees all of the other side.

| Strategy | Join types | Build side |
|---|---|---|
| Broadcast hash | all except **full outer** | inner: either · left outer / semi / anti: right · right outer: left |
| Shuffled hash | all equi-joins, full outer too (Spark 3.1+) | usually the smaller side |
| Sort-merge | all equi-joins | none: both sides stream |
| Broadcast nested loop | all, any condition | the broadcast side, by the same rule |
| Cartesian product | inner and cross only | none |

So `a FULL OUTER JOIN b` can never be a broadcast hash join, and in `big LEFT JOIN small` only `small` can be broadcast. `small LEFT JOIN big` cannot broadcast `small`.

```docs
Join strategy hints and AQE | https://spark.apache.org/docs/latest/sql-performance-tuning.html
```

## 🚦 How Spark decides

```viz flow
{"title": "Choosing a strategy for one join",
 "nodes": [{"icon": "🏷️", "title": "Hint?", "sub": "valid for this type", "color": "purple"},
           {"icon": "=", "title": "Equi-join?", "sub": "a.k = b.k", "color": "navy"},
           {"icon": "📏", "title": "Small side?", "sub": "estimate ≤ 10 MB", "color": "teal"},
           {"icon": "🪢", "title": "Shuffle join", "sub": "sort-merge or shuffled hash", "color": "amber"},
           {"icon": "🔁", "title": "Nested loop", "sub": "broadcast NL or cartesian", "color": "red"}],
 "edges": ["no hint", "yes", "no"],
 "steps": [
  {"label": "Hints first", "focus": [0], "note": "A hint wins if the strategy supports the join type. Priority when both sides are hinted: `BROADCAST` > `MERGE` > `SHUFFLE_HASH` > `SHUFFLE_REPLICATE_NL`."},
  {"label": "Equality?", "focus": [1], "note": "Without an equality condition only the nested-loop strategies are possible."},
  {"label": "Broadcast", "focus": [2], "note": "If a buildable side's estimated size is below `spark.sql.autoBroadcastJoinThreshold` (10 MB), it is broadcast. Estimates come from table statistics."},
  {"label": "Shuffle join", "focus": [3], "note": "Otherwise both sides are shuffled. Apache Spark prefers sort-merge; Photon often picks shuffled hash."},
  {"label": "Last resort", "focus": [4], "note": "Non-equi: broadcast nested loop if one side is small, a cartesian product for inner joins, else a broadcast nested loop that may run out of memory."}
 ]}
```

**At runtime AQE** can still turn a sort-merge join into a broadcast hash join when a shuffled side turns out smaller than 30 MB (`spark.databricks.adaptive.autoBroadcastJoinThreshold`).

```docs
Adaptive query execution | https://docs.databricks.com/aws/en/optimizations/aqe
Cost-based optimizer and statistics | https://docs.databricks.com/aws/en/optimizations/cbo
```

## 🏷️ Join hints

```sql
SELECT /*+ BROADCAST(p) */ ...    FROM fact_orders o JOIN dim_product p ON ...   -- aliases: BROADCASTJOIN, MAPJOIN
SELECT /*+ MERGE(c) */ ...        FROM fact_orders o JOIN dim_customer c ON ...  -- aliases: SHUFFLE_MERGE, MERGEJOIN
SELECT /*+ SHUFFLE_HASH(c) */ ... FROM fact_orders o JOIN dim_customer c ON ...
SELECT /*+ SHUFFLE_REPLICATE_NL(b) */ ... FROM dim_product p JOIN bands b ON p.unit_price < b.hi
```

- Use the **alias** if the table has one: `/*+ BROADCAST(p) */`, not the table name.
- A hint that the join type does not allow is **ignored with a warning**, not an error.
- In Python: `F.broadcast(df)` or `df.hint("merge")`, `df.hint("shuffle_hash")`.
- On serverless, `spark.sql.autoBroadcastJoinThreshold` cannot be set; hints and good statistics are your levers.

```docs
Hints | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-select-hints
Range join optimization | https://docs.databricks.com/aws/en/optimizations/range-join
```

## 🎮 Play: type versus strategy

Pick a join type and a strategy and see which combinations Spark allows, which side becomes the build side, and what moves over the network.

```sim performance-storyboard#joins
title: Join types and join strategies
height: 720
caption: Combine a join type with a strategy. Unsupported pairs fall back to another strategy, exactly as Spark does with an ignored hint.
```

## 🧪 Try it: every strategy in EXPLAIN

```dataset retail
```

On serverless the node names start with `Photon` (`PhotonBroadcastHashJoin`, `PhotonShuffledHashJoin`). Search the plan for `Join` and `Exchange`.

```sql run
-- 1. No hint: dim_product is tiny, so expect a broadcast hash join (BuildRight)
EXPLAIN FORMATTED
SELECT p.category, count(*) FROM fact_orders o JOIN dim_product p ON o.product_id = p.product_id GROUP BY p.category;
```

```sql run
-- 2. and 3. The same join forced to sort-merge, then to shuffled hash
EXPLAIN FORMATTED
SELECT /*+ MERGE(c) */ c.region, count(*) FROM fact_orders o JOIN dim_customer c ON o.customer_id = c.customer_id GROUP BY c.region;

EXPLAIN FORMATTED
SELECT /*+ SHUFFLE_HASH(c) */ c.region, count(*) FROM fact_orders o JOIN dim_customer c ON o.customer_id = c.customer_id GROUP BY c.region;
```

```sql run
-- 4. A range condition: no equality, so a nested-loop join
CREATE OR REPLACE TABLE jts_bands AS
SELECT * FROM VALUES ('cheap', 0.0, 20.0), ('mid', 20.0, 100.0), ('premium', 100.0, 100000.0) AS t(band, lo, hi);

EXPLAIN FORMATTED
SELECT b.band, count(*) FROM dim_product p JOIN jts_bands b ON p.unit_price >= b.lo AND p.unit_price < b.hi GROUP BY b.band;
```

```sql run
-- 5. Semi and anti joins hide inside EXISTS and NOT EXISTS
EXPLAIN FORMATTED
SELECT c.customer_id FROM dim_customer c
WHERE NOT EXISTS (SELECT 1 FROM fact_orders o WHERE o.customer_id = c.customer_id);
```

> Plan 5 shows a join of type `LeftAnti` although the query has no `JOIN`. Try `SHUFFLE_REPLICATE_NL(b)` on plan 4: classic Spark shows `CartesianProduct`; Photon may keep a nested-loop join.

## Exercise 1: which hints survive?

Predict the strategy and build side of each plan, then check. `fact_orders` is on the left in all three.

```sql todo
-- TODO 1: fact_orders LEFT JOIN dim_product, hint BROADCAST(p)
-- TODO 2: fact_orders LEFT JOIN dim_product, hint BROADCAST(o)
-- TODO 3: fact_orders FULL OUTER JOIN dim_product, hint BROADCAST(p)
```

```sql solution
EXPLAIN FORMATTED SELECT /*+ BROADCAST(p) */ count(*) FROM fact_orders o LEFT JOIN dim_product p ON o.product_id = p.product_id;
-- broadcast hash join, BuildRight: the right side of a left join can be built

EXPLAIN FORMATTED SELECT /*+ BROADCAST(o) */ count(*) FROM fact_orders o LEFT JOIN dim_product p ON o.product_id = p.product_id;
-- the hint is ignored: the left side of a left join must keep unmatched rows, so it cannot be built.
-- Spark still broadcasts dim_product, because it is under the threshold.

EXPLAIN FORMATTED SELECT /*+ BROADCAST(p) */ count(*) FROM fact_orders o FULL OUTER JOIN dim_product p ON o.product_id = p.product_id;
-- no broadcast hash join: both sides keep unmatched rows. Expect a shuffle join (sort-merge or shuffled hash).
```

## Exercise 2: turn a range join into an equi-join

The band join in plan 4 compares every product with every band. Give each product its band with an expression, then join on equality, and compare the two plans.

```sql todo
-- TODO 1: add a column band to dim_product with CASE WHEN on unit_price
-- TODO 2: join that result to jts_bands ON equality of band, EXPLAIN FORMATTED
```

```sql solution
EXPLAIN FORMATTED
WITH p AS (
  SELECT *, CASE WHEN unit_price < 20 THEN 'cheap' WHEN unit_price < 100 THEN 'mid' ELSE 'premium' END AS band
  FROM dim_product
)
SELECT b.band, count(*) FROM p JOIN jts_bands b ON p.band = b.band GROUP BY b.band;
-- Now there is an equality key, so a hash join (here a broadcast hash join) replaces the nested loop.
-- For real interval joins at scale, see the RANGE_JOIN hint (range join optimization).

-- Clean up the demo table when you are done
-- DROP TABLE jts_bands;
```

## ⚠️ Common mistakes

- ❌ "A broadcast join is a join type." It is a strategy. `LEFT JOIN` with a broadcast and `LEFT JOIN` with a sort-merge return the same rows.
- ❌ Hinting `BROADCAST` on the left side of a left join, or on any side of a full outer join. The hint is silently ignored.
- ❌ Writing a range or `OR` condition on two big tables. Without an equality key, Spark can only compare every pair.
- ❌ `NOT IN (subquery)` when the subquery can return NULL: the result is empty. Use `NOT EXISTS`, a clean left anti join.
- ✅ Read the join node in EXPLAIN: the strategy is the name, the type is the first word after the keys (`Inner`, `LeftOuter`, `LeftAnti`).

## 🧭 Cheat sheet

| Situation | Expect |
|---|---|
| Equi-join, one side small and buildable | `BroadcastHashJoin` |
| Equi-join, both sides large | `SortMergeJoin` (Photon: often `ShuffledHashJoin`) |
| Full outer, any size | shuffle join, never broadcast hash |
| No equality in the condition | `BroadcastNestedLoopJoin` or `CartesianProduct` |
| `EXISTS` / `NOT EXISTS` | `LeftSemi` / `LeftAnti` join |
| Force a strategy | `BROADCAST`, `MERGE`, `SHUFFLE_HASH`, `SHUFFLE_REPLICATE_NL` |
