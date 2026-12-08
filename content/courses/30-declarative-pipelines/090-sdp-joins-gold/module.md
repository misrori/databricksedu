---
title: "Demo: joins and gold tables"
summary: Join a stream with a static table, join two streams with watermarks, and build gold materialized views. Add a gold file to the retail pipeline, run it, and read in the event log how each materialized view was refreshed.
icon: 🔗
level: Intermediate
minutes: 20
group: Joins and change data
kind: demo
tags: [Declarative Pipelines, Stream-static join, Stream-stream join, Watermarks, Materialized views]
---
# Demo: joins and gold tables

> Silver already joins every new order to the product list. Gold joins orders to customers and adds them up. Each join is a different kind, and each kind behaves differently when the data changes.

**The one idea to remember:** a **stream-static** join reads the static side **as it is now** and never revisits old rows; a **stream-stream** join keeps state and needs **watermarks**; a **materialized view** join is always correct for all rows.

## 🔗 Three ways to join in a pipeline

```viz compare
{"items": [
 {"icon": "⚡", "title": "Stream-static", "sub": "FROM STREAM(a) JOIN b", "color": "blue",
  "points": ["new rows of a, joined to all of b", "b is read at its latest version", "no state, cheap", "old rows keep the old match"]},
 {"icon": "🌊", "title": "Stream-stream", "sub": "STREAM(a) JOIN STREAM(b)", "color": "purple",
  "points": ["both sides arrive over time", "rows wait in state for a match", "watermarks + a time bound clean the state", "outer joins need them"]},
 {"icon": "🧮", "title": "Materialized view", "sub": "FROM a JOIN b", "color": "gold",
  "points": ["the join over all rows", "always matches both sides", "incremental refresh when possible", "for gold"]}
]}
```

```docs
Transform data with pipelines (joins) | https://docs.databricks.com/aws/en/ldp/transform
```

## ⚡ Stream-static: the silver join

Silver reads only new bronze rows and joins each micro-batch to the **whole** product list.

```viz code
title: pipelines/retail/silver.sql (the join)
lang: sql
---
SELECT o.order_id, o.product_id, p.category, p.unit_price,
       round(o.quantity * p.unit_price * (1 - o.discount), 2) AS amount
FROM STREAM(sdp_orders_bronze) AS o
LEFT JOIN sdp_products AS p
  ON o.product_id = p.product_id
WHERE o.status <> 'TEST';
---
3 | the stream | Only bronze rows that silver has not processed yet.
4 | the static side | No `STREAM`: `sdp_products` is read in full, at its latest version, in every update.
4 | LEFT JOIN | An unknown product keeps the order with a NULL price, so the `known_product` rule can count and drop it.
1-2 | frozen result | The price is copied into silver once. A later price change does **not** rewrite old silver rows.
```

> 🎯 **Exam tip:** in a stream-static join, a change to the static table only affects rows processed **after** the change. To apply it to old rows, run a **full refresh** of the streaming table, or do the join in a materialized view instead.

```docs
Transform data with pipelines (joins) | https://docs.databricks.com/aws/en/ldp/transform
Streaming tables | https://docs.databricks.com/aws/en/ldp/concepts/streaming-tables
```

## 🎮 Play with stream-static and stream-stream joins

Change a customer between batches and see which orders get the new value. Then join two streams and watch rows wait in state until the watermark lets them go.

```sim streaming-storyboard#joins
title: Streaming joins
height: 760
caption: Stream-static keeps no state. Stream-stream buffers both sides until the watermark says no match can come.
```

## 🌊 Stream-stream: orders and shipments

Our shop has no shipment feed, so this one is display-only. Two streams are joined on the key **and** a time range; each side gets a watermark.

```sql
CREATE OR REFRESH STREAMING TABLE sdp_order_shipments
AS SELECT o.order_id, o.order_ts, s.shipped_ts
FROM STREAM(orders_events)    WATERMARK order_ts   DELAY OF INTERVAL 1 HOUR o
LEFT JOIN STREAM(shipments)   WATERMARK shipped_ts DELAY OF INTERVAL 1 HOUR s
  ON  o.order_id = s.order_id
  AND s.shipped_ts BETWEEN o.order_ts AND o.order_ts + INTERVAL 2 DAYS;
```

- The **watermark** says how late an event may arrive. The **time bound** says how long a row can wait for a match.
- Together they let the engine drop old rows from state. For the left join, an order with no shipment after 2 days (plus the delay) is written with NULLs.
- Without them an inner join keeps every row in state forever, and an outer join is not allowed.

> 🎯 **Exam tip:** a stream-stream **outer** join needs a watermark on both sides and a time condition in `ON`. Unmatched rows are written only when the watermark passes, not in the batch in which they arrive.

```docs
Optimize stateful processing with watermarks | https://docs.databricks.com/aws/en/ldp/stateful-processing
Apply watermarks | https://docs.databricks.com/aws/en/structured-streaming/watermarks
```

## 🐍 The same join in Python

```python
from pyspark import pipelines as dp
from pyspark.sql import functions as F

@dp.table(name="sdp_order_shipments")
def order_shipments():
    o = spark.readStream.table("orders_events").withWatermark("order_ts", "1 hour").alias("o")
    s = spark.readStream.table("shipments").withWatermark("shipped_ts", "1 hour").alias("s")
    return o.join(s, F.expr("""o.order_id = s.order_id AND
                               s.shipped_ts BETWEEN o.order_ts AND o.order_ts + INTERVAL 2 DAYS"""),
                  "leftOuter").select("o.order_id", "o.order_ts", "s.shipped_ts")
```

The stream-static version is the same `join` with `spark.read.table(...)` on one side, as in `pipelines/retail_python/orders.py`.

```docs
Pipelines Python language reference | https://docs.databricks.com/aws/en/ldp/developer/python-ref
```

## 🥇 Gold: materialized views over silver

```viz flow
{"title": "Gold in the retail pipeline",
 "nodes": [
  {"icon": "🥈", "title": "sdp_orders_silver", "sub": "streaming table", "color": "silver"},
  {"icon": "👻", "title": "completed_orders", "sub": "temporary view", "color": "gray"},
  {"icon": "📅", "title": "sdp_daily_revenue", "sub": "per day and category", "color": "gold"},
  {"icon": "🌍", "title": "sdp_revenue_by_region", "sub": "JOIN sdp_customers", "color": "gold"},
  {"icon": "📦", "title": "sdp_product_sales", "sub": "NEW: JOIN sdp_products", "color": "amber"}
 ],
 "steps": [
  {"label": "Filter once", "focus": [0, 1], "note": "The temporary view keeps COMPLETED orders. It is a named query, shared by all files of the pipeline."},
  {"label": "Aggregate", "focus": [1, 2], "note": "A plain GROUP BY: no join needed, category is already in silver."},
  {"label": "Join and aggregate", "focus": [1, 3], "note": "A join to the customer list inside a materialized view: if a customer moves region, the totals follow."},
  {"label": "Add one", "focus": [1, 4], "note": "This demo adds a new file with one more materialized view. The pipeline picks it up because the folder is a glob."}
 ]}
```

Gold tables are materialized views because the answer must cover **all** completed orders, including corrections, and because a join inside a materialized view always matches the current state of both sides.

```docs
Materialized views | https://docs.databricks.com/aws/en/ldp/concepts/materialized-views
```

## 🧰 Helpers

<!--HELPERS-->

```python run
# The retail pipeline from the earlier demos (created again if it is missing)
retail_id = make_pipeline("retail", "retail")
```

## 📦 Add a gold file

The cell writes `pipelines/retail/gold_products.sql` and runs an update. ⏳ About 2 to 4 minutes. Silver reads nothing new; only the new view has work to do.

```python run
# A new gold materialized view: completed orders, units and revenue per product
GOLD_PRODUCTS_SQL = """
CREATE OR REFRESH MATERIALIZED VIEW sdp_product_sales
  COMMENT 'Completed orders, units and revenue per product'
  TBLPROPERTIES ('quality' = 'gold')
AS SELECT
  p.product_id, p.product_name, p.category,
  count(*)              AS orders,
  sum(o.quantity)       AS units,
  round(sum(o.amount), 2) AS revenue
FROM completed_orders AS o            -- the temporary view from gold.sql
JOIN sdp_products AS p ON o.product_id = p.product_id
GROUP BY p.product_id, p.product_name, p.category;
"""
with open(f"{COURSE_DIR}/pipelines/retail/gold_products.sql", "w") as f:
    f.write(GOLD_PRODUCTS_SQL)
run_pipeline(retail_id)
```

```sql run
-- The best-selling products by revenue
SELECT product_name, category, orders, units, revenue
FROM sdp_product_sales
ORDER BY revenue DESC
LIMIT 10;
```

Expected: one row per product (40 or fewer). Cheap Books sell most often, but expensive Electronics bring in more revenue per order.

```docs
CREATE MATERIALIZED VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-materialized-view
```

## 🧮 How was each view refreshed?

On serverless the engine plans every materialized view refresh: incremental when it can derive the change from the input changes, a full recompute when that is cheaper or required. The choice is in `planning_information` events.

```python run
# A new batch of orders, then an update (⏳ 2 to 4 minutes). Then read the refresh plans.
DA.land("retail")
run_pipeline(retail_id)
display(spark.sql("""
  SELECT timestamp, origin.flow_name, message
  FROM sdp_retail_event_log
  WHERE event_type = 'planning_information'
  ORDER BY timestamp DESC
  LIMIT 20"""))
```

The message names the technique, for example `COMPLETE_RECOMPUTE`, `GROUP_AGGREGATE`, `ROW_BASED` or `NO_OP`. The first refresh of `sdp_product_sales` was a full computation (there was nothing to build on). After the new batch you will often see an incremental technique for the aggregates; the result is the same either way.

```docs
Incremental refresh for materialized views | https://docs.databricks.com/aws/en/ldp/incremental-refresh
```

## ⚠️ Common mistakes

- ❌ Expecting a stream-static join to update old rows when the static table changes. Only new rows see the new version.
- ❌ A stream-stream join without watermarks: state grows until the pipeline slows down or runs out of memory.
- ❌ `FROM STREAM(...)` in a gold aggregate. Gold reads its input as a whole: use a materialized view.
- ✅ Stream-static joins for enrichment in silver, materialized views for joins and aggregates in gold.

## 🧭 Cheat sheet

| Join | SQL | Remember |
|---|---|---|
| Stream-static | `FROM STREAM(a) JOIN b` | `b` at its latest version, old rows not revisited |
| Stream-stream | `STREAM(a) WATERMARK t DELAY OF INTERVAL ... x JOIN STREAM(b) ...` | watermarks + time bound in `ON` |
| Python watermark | `.withWatermark("t", "1 hour")` | on each streaming side |
| In gold | `CREATE OR REFRESH MATERIALIZED VIEW ... JOIN ...` | always correct, incremental when possible |
| How it refreshed | `event_type = 'planning_information'` | the technique is in `message` |
