---
title: "Lab: AUTO CDC on a real-size feed"
summary: Write two AUTO CDC flows yourself on a feed of 600 change events for 289 customers, some out of order. Prove the SCD Type 1 table is right by computing the answer by hand, query the SCD Type 2 history as of a date, and measure what goes wrong when you sequence by arrival order.
icon: 🧪
level: Intermediate
minutes: 28
group: Joins and change data
kind: lab
tags: [Declarative Pipelines, Lab, AUTO CDC, SCD Type 1, SCD Type 2]
---
# Lab: AUTO CDC on a real-size feed

> Six events can be checked by eye. Six hundred cannot. In this lab you write the CDC flows, then prove with an independent query that the result is right.

**The one idea to remember:** an SCD Type 1 target must equal **the latest event per key by `SEQUENCE BY`, minus the keys whose latest event is a delete**. If you can compute that by hand, you can test any CDC pipeline.

## 🗂️ The feed and the starter file

The setup wrote 3 files into `cdc_feed/customers_changes/`: 600 events (INSERT, UPDATE, DELETE) for 289 customers. `arrival_order` is the order they came in; `sequence_num` is the true order.

```viz flow
{"title": "pipelines/lab_cdc/customers_feed.sql",
 "nodes": [
  {"icon": "📂", "title": "customers_changes", "sub": "3 JSON files", "color": "gray"},
  {"icon": "🥉", "title": "sdp_lab_changes_bronze", "sub": "given", "color": "bronze"},
  {"icon": "🥈", "title": "sdp_lab_changes", "sub": "given: typed, valid_key", "color": "silver"},
  {"icon": "🕰️", "title": "sdp_lab_customers", "sub": "Task 1: SCD Type 1", "color": "blue"},
  {"icon": "📚", "title": "sdp_lab_customers_history", "sub": "Task 2: SCD Type 2", "color": "purple"}
 ],
 "steps": [
  {"label": "Given", "focus": [0, 1, 2], "note": "Bronze and silver are written. Silver upper-cases the operation and drops events without a key or a sequence number."},
  {"label": "Task 1", "focus": [2, 3], "note": "One AUTO CDC flow: the current customers."},
  {"label": "Task 2", "focus": [2, 4], "note": "A second flow from the same silver table: the full history."}
 ]}
```

Open `pipelines/lab_cdc/customers_feed.sql` next to this notebook in a new tab. The solution is in `pipelines/lab_cdc_solution/`.

<!--HELPERS-->

```python run
# A first look at the feed: events per operation, and events that arrive after a newer one
display(spark.sql(f"""
  SELECT operation, count(*) AS events, count(DISTINCT customer_id) AS customers,
         count_if(sequence_num <> arrival_order) AS not_in_place
  FROM read_files('{VOLUME_PATH}/cdc_feed/customers_changes', format => 'json')
  GROUP BY operation ORDER BY events DESC"""))
```

Expected: 428 UPDATE, 113 INSERT, 59 DELETE. Most updates are for customers 1 to 200, who were never inserted in the feed: AUTO CDC treats every non-delete event as an **upsert**, so they appear anyway.

```docs
What is change data capture (CDC)? | https://docs.databricks.com/aws/en/data-engineering/what-is-cdc
```

## 🧩 Task 1: SCD Type 1

Fill in the first flow in the file: key `customer_id`, true order `sequence_num`, `DELETE` events remove the customer, leave `operation` and `arrival_order` out of the target.

```sql solution
CREATE OR REFRESH STREAMING TABLE sdp_lab_customers;

CREATE FLOW sdp_lab_customers_flow AS AUTO CDC INTO sdp_lab_customers
FROM STREAM(sdp_lab_changes)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY sequence_num
COLUMNS * EXCEPT (operation, arrival_order)
STORED AS SCD TYPE 1;
```

> 🎯 **Exam tip:** every event that does not match `APPLY AS DELETE WHEN` is an **upsert**. An UPDATE for a key the target has never seen inserts it; there is no error for a missing INSERT.

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
AUTO CDC INTO (SQL) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-apply-changes-into
```

## 🧩 Task 2: SCD Type 2

Replace the `<FILL_IN>` comment at the end of the file with the history target `sdp_lab_customers_history` and its flow. Same rules, full history.

```sql solution
CREATE OR REFRESH STREAMING TABLE sdp_lab_customers_history;

CREATE FLOW sdp_lab_customers_history_flow AS AUTO CDC INTO sdp_lab_customers_history
FROM STREAM(sdp_lab_changes)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY sequence_num
COLUMNS * EXCEPT (operation, arrival_order)
STORED AS SCD TYPE 2;
```

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🧩 Task 3: create, dry run, run

Create the pipeline from your folder and dry run it until it passes, then run it. Out of time? Use `"lab_cdc_solution"` as the folder.

```python todo
# TODO: create the pipeline "lab_cdc" from pipelines/lab_cdc, dry run, then run (⏳ 2 to 4 minutes each)
lab_cdc_id = make_pipeline("lab_cdc", ...)
```

```python solution
lab_cdc_id = make_pipeline("lab_cdc", "lab_cdc")          # or "lab_cdc_solution"
if run_pipeline(lab_cdc_id, validate_only=True) == "COMPLETED":
    run_pipeline(lab_cdc_id)
```

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🧩 Task 4: prove SCD Type 1 is right

Compute the expected table from the raw files **without** AUTO CDC: the latest event per customer by `sequence_num`, keeping only customers whose latest event is not a delete. Then compare both ways with `EXCEPT`.

```python todo
# TODO: EXPECTED = latest event per customer_id by sequence_num, not a DELETE
#       Show the rows that are in EXPECTED but not in sdp_lab_customers, and the other way round
```

```python solution
EXPECTED = f"""
  SELECT customer_id, customer_name, email, city, tier FROM (
    SELECT *, row_number() OVER (PARTITION BY customer_id ORDER BY sequence_num DESC) AS rn
    FROM read_files('{VOLUME_PATH}/cdc_feed/customers_changes', format => 'json'))
  WHERE rn = 1 AND upper(operation) <> 'DELETE'"""
ACTUAL = "SELECT customer_id, customer_name, email, city, tier FROM sdp_lab_customers"
print("expected rows:", spark.sql(EXPECTED).count(), " actual rows:", spark.sql(ACTUAL).count())
display(spark.sql(f"({EXPECTED}) EXCEPT ({ACTUAL})"))
display(spark.sql(f"({ACTUAL}) EXCEPT ({EXPECTED})"))
```

Expected: **230** rows on both sides and two empty results. 59 customers were deleted.

## 🧩 Task 5: the history

Three questions for `sdp_lab_customers_history`: (a) how many open versions are there, (b) which customers have the most versions, (c) how many customers were **Gold** on 15 October 2026 at midnight? `__START_AT` and `__END_AT` are **sequence numbers** here (they take the type of `SEQUENCE BY`), so for (c) first find the last `sequence_num` before the date.

```sql todo
-- TODO (a) open versions  (b) top 5 customers by versions  (c) Gold customers as of 2026-10-15
```

```sql solution
-- (a) open versions: must equal the SCD Type 1 row count
SELECT count(*) AS open_versions FROM sdp_lab_customers_history WHERE __END_AT IS NULL;

-- (b) most versions
SELECT customer_id, count(*) AS versions
FROM sdp_lab_customers_history GROUP BY customer_id ORDER BY versions DESC, customer_id LIMIT 5;

-- (c) as of a date: turn the date into a sequence number, then the usual interval test
WITH t AS (SELECT max(sequence_num) AS s FROM sdp_lab_changes
           WHERE changed_at <= TIMESTAMP'2026-10-15 00:00:00')
SELECT tier, count(*) AS customers
FROM sdp_lab_customers_history, t
WHERE __START_AT <= t.s AND (__END_AT IS NULL OR __END_AT > t.s)
GROUP BY tier ORDER BY tier;
```

Expected: (a) 230. (c) 172 customers on 15 October: 80 Bronze, 63 Silver, **29 Gold** (45 Gold today). A version is valid from its `__START_AT` up to, not including, its `__END_AT`.

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🧩 Task 6: what if you sequence by arrival?

Predict first: if the flows used `SEQUENCE BY arrival_order`, how many current customers would be wrong? Answer with a query, without changing the pipeline.

```python todo
# TODO: the same EXPECTED query ordered by arrival_order instead of sequence_num, compared with sdp_lab_customers
```

```python solution
BY_ARRIVAL = EXPECTED.replace("ORDER BY sequence_num DESC", "ORDER BY arrival_order DESC")
display(spark.sql(f"""
  SELECT a.customer_id, a.city, a.tier AS tier_by_arrival, c.tier AS tier_correct
  FROM ({BY_ARRIVAL}) AS a JOIN sdp_lab_customers AS c USING (customer_id)
  WHERE a.city <> c.city OR a.tier <> c.tier"""))
```

Expected: **one** customer (111) would end as Silver instead of Bronze. Most late events belong to other customers, so they do no harm here. That is the danger: the error is rare, silent, and nobody notices it in a dashboard. The history of two customers would be wrong as well.

## 🧩 Task 7: think

1. Next week the CRM sends a correction for customer 42 with new values but an old `sequence_num` (from last month). What changes in each target?
2. Why are the quality rules on `sdp_lab_changes` and not on the targets?

```sql solution
-- 1. SCD Type 1: nothing, the event is older than the current version.
--    SCD Type 2: the correction becomes a historical version at its sequence position; the versions
--    around it get new __START_AT / __END_AT boundaries. The current version does not change.
-- 2. An event without a key or sequence number cannot be applied correctly. Dropping it before
--    AUTO CDC keeps the targets clean; a bad row in a CDC target can only be fixed with a new event
--    or a full refresh.
```

## 🧹 Clean-up

Keep the pipeline for now: the next lesson deletes all course pipelines at the end.

```python
# Optional: delete the lab pipeline and its tables
# w.pipelines.delete(find_pipeline("lab_cdc"))
```
