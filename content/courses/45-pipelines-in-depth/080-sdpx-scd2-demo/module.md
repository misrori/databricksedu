---
title: "Demo: a customer dimension as SCD Type 2"
summary: Build the customers_scd2 pipeline (bronze rules, an AUTO CDC flow with TRACK HISTORY ON * EXCEPT (email, changed_at), current and deleted views), run it on three CRM batches and predict every history row before you query it. Find the dropped event in the event log and ask who was Silver tier on a past date.
icon: 🗂️
level: Advanced
minutes: 30
group: Change data capture
kind: demo
tags: [Declarative Pipelines, AUTO CDC, SCD Type 2, TRACK HISTORY, Event log]
---
# Demo: a customer dimension as SCD Type 2

> The CRM sends three deliveries of change events: a city change, an email-only change, a lowercase delete, two updates in the wrong order, a broken event, a customer who comes back. One pipeline turns them into a history table that analysts can trust, and you check every row by hand.

**The one idea to remember:** clean the events **before** AUTO CDC (keys, operations, sequence), let the flow decide versions with `SEQUENCE BY` and `TRACK HISTORY ON`, and answer business questions with **materialized views** over `__START_AT` / `__END_AT`.

## 🗺️ What we build

```viz flow
{"nodes": [{"icon": "📨", "title": "cdc/customers/", "sub": "JSON change events", "color": "gray"},
           {"icon": "🥉", "title": "sdpx_customers_bronze", "sub": "ST · 3 rules, upper(operation)", "color": "bronze"},
           {"icon": "🕰️", "title": "sdpx_customers_history", "sub": "ST · AUTO CDC, SCD Type 2", "color": "silver"},
           {"icon": "🏆", "title": "current · deleted", "sub": "2 materialized views", "color": "gold"}],
 "edges": ["read_files (Auto Loader)", "flow sdpx_customers_history_flow", "WHERE / GROUP BY on __END_AT"],
 "steps": [{"label": "Bronze", "focus": [0, 1], "note": "Every event once. Events without a key or with an unknown operation are dropped here, a NULL changed_at stops the update."},
           {"label": "History", "focus": [1, 2], "note": "One row per version of each customer. An email change does not make a version."},
           {"label": "Gold", "focus": [2, 3], "note": "Who is a customer now, who was deleted and when. Both recomputed from the history at each update."}]}
```

Batch 1 is already in `cdc/customers/` (6 events for 5 customers). Batches 2 and 3 wait in `staging/`.

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🥉 Bronze: rules before AUTO CDC

Open `pipelines/customers_scd2/customers.sql`. The first statement prepares the events so that AUTO CDC never sees a bad one.

```viz code
title: pipelines/customers_scd2/customers.sql (bronze)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdpx_customers_bronze (
  CONSTRAINT has_key        EXPECT (customer_id IS NOT NULL)                     ON VIOLATION DROP ROW,
  CONSTRAINT known_op       EXPECT (operation IN ('INSERT', 'UPDATE', 'DELETE')) ON VIOLATION DROP ROW,
  CONSTRAINT has_sequence   EXPECT (changed_at IS NOT NULL)                      ON VIOLATION FAIL UPDATE
)
AS SELECT
  CAST(customer_id AS BIGINT)      AS customer_id,
  customer_name, email, city, tier,
  upper(operation)                 AS operation,     -- the CRM sometimes sends 'delete'
  CAST(changed_at AS TIMESTAMP)    AS changed_at,
  _metadata.file_name              AS source_file
FROM STREAM read_files('${source}/cdc/customers', format => 'json',
                       schemaHints => 'customer_id BIGINT, changed_at STRING');
---
2 | has_key | An event without a key cannot belong to any customer: drop it, count it.
3 | known_op | Checked on the **output**, after `upper()`: a lowercase `delete` passes.
4 | has_sequence | No order, no history. A NULL `changed_at` stops the update instead of guessing.
9 | upper() | Normalise once here, so `APPLY AS DELETE WHEN operation = 'DELETE'` stays simple.
10 | changed_at | Read as a string by the hint, cast to a timestamp: this is the `SEQUENCE BY` column.
12-13 | read_files | Auto Loader on the folder: each new batch file is read once.
```

(The `COMMENT` line is left out above.)

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 🕰️ The AUTO CDC flow and the gold views

```viz code
title: pipelines/customers_scd2/customers.sql (history and gold)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdpx_customers_history;
CREATE FLOW sdpx_customers_history_flow AS AUTO CDC INTO sdpx_customers_history
FROM STREAM(sdpx_customers_bronze)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY changed_at
COLUMNS * EXCEPT (operation, source_file)
STORED AS SCD TYPE 2
TRACK HISTORY ON * EXCEPT (email, changed_at);
CREATE OR REFRESH MATERIALIZED VIEW sdpx_customers_current AS SELECT customer_id, customer_name,
  email, city, tier, __START_AT AS customer_since_version FROM sdpx_customers_history WHERE __END_AT IS NULL;
CREATE OR REFRESH MATERIALIZED VIEW sdpx_customers_deleted AS SELECT customer_id, max(__END_AT) AS deleted_at,
  count(*) AS versions FROM sdpx_customers_history GROUP BY customer_id HAVING count_if(__END_AT IS NULL) = 0;
---
1-3 | target and flow | An empty streaming table, filled by a named flow that reads bronze as a stream.
5-6 | deletes, order | Upper-cased deletes close a version; `changed_at` gives the true order.
7 | COLUMNS | Bookkeeping columns stay in bronze.
8-9 | history | Type 2, but a change of only `email` (or only the timestamp) is written into the open version. Leave the `SEQUENCE BY` column out of the tracked list: it changes with every event.
10-11 | current | The open versions. `__START_AT` says since when this version holds.
12-13 | deleted | Keys whose every version is closed, with the time of the last close.
```

Both gold datasets are materialized views: the history table rewrites rows when it closes a version, so it cannot be read with `STREAM`. (Formatting condensed; the file has comments.)

```docs
AUTO CDC INTO (SQL) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-apply-changes-into
Materialized views | https://docs.databricks.com/aws/en/ldp/concepts/materialized-views
```

## 🧰 Helpers, create, dry run

<!--HELPERS-->

```python run
# Create (or update) the pipeline from pipelines/customers_scd2, then a dry run (⏳ 1 to 2 minutes)
scd2_id = make_pipeline("customers_scd2", "customers_scd2")
run_pipeline(scd2_id, validate_only=True)
```

The dry run resolves the three tables, checks that every column used by the flow and the views exists, and writes nothing. Expected: `COMPLETED`. If it fails, the pipeline page shows the file and line.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## ▶️ Run 1: five customers, one change

`batch_001.json`: five INSERTs on 11-01, then Anna (1) goes from Bronze to Silver on 11-02 10:00. ⏳ **About 2 to 5 minutes** for the first update.

```python run
# First update: batch 1
run_pipeline(scd2_id)
display(spark.sql("""
  SELECT 'bronze' AS dataset, count(*) AS row_count FROM sdpx_customers_bronze
  UNION ALL SELECT 'history', count(*) FROM sdpx_customers_history
  UNION ALL SELECT 'current', count(*) FROM sdpx_customers_current
  UNION ALL SELECT 'deleted', count(*) FROM sdpx_customers_deleted"""))
```

Expected: bronze **6**, history **6**, current **5**, deleted **0**. Customer 1 has two rows: Bronze from 11-01 09:00 to 11-02 10:00, Silver from 11-02 10:00 with `__END_AT` NULL.

```sql run
-- The history of customers 1, 3, 4 and 5 (run again after each update)
SELECT customer_id, city, tier, email, changed_at, __START_AT, __END_AT
FROM sdpx_customers_history
WHERE customer_id IN (1, 3, 4, 5)
ORDER BY customer_id, __START_AT;
```

## 🔮 Batch 2: predict before you run

`staging/cdc_batch_002.json` has 7 events. Ben (2) moves from Dublin to London, Femi (6) is new, one event has no `customer_id`. Step through what should happen to customers 1, 3, 4 and 5.

```viz table
{"title": "sdpx_customers_history (customers 1, 3, 4, 5)", "columns": ["id", "city · tier · email", "__START_AT", "__END_AT"],
 "rows": [[1, "Budapest · Bronze", "11-01 09:00", "11-02 10:00"], [1, "Budapest · Silver", "11-02 10:00", null],
          [3, "Berlin · Bronze · @example.com", "11-01 09:20", null], [4, "Prague · Gold", "11-01 09:30", null],
          [5, "Milan · Bronze", "11-01 09:40", null]],
 "steps": [
  {"label": "After run 1", "note": "Six history rows in total (customer 2 has one, not shown)."},
  {"label": "3: new email (11-03 15:00)", "note": "email is not tracked: the open row is updated in place. Still one row for Chen, still starting 11-01 09:20.", "upd": {"2": {"city · tier · email": "Berlin · Bronze · @newmail.example"}}, "hl": [2]},
  {"label": "4: 'delete' (11-03 12:00)", "note": "upper() made it DELETE. Dora's open row closes at 11-03 12:00. No row of customer 4 is open now.", "upd": {"3": {"__END_AT": "11-03 12:00"}}, "hl": [3]},
  {"label": "5: Gold (11-05 10:00) listed first", "note": "Bronze would close at 11-05 10:00 and Gold open...", "upd": {"4": {"__END_AT": "11-05 10:00"}}, "add": [[5, "Milan · Gold", "11-05 10:00", null]], "hl": [4, 5]},
  {"label": "5: Silver (11-04 09:00) listed second", "note": "...but Silver happened earlier. SEQUENCE BY puts it in between: Bronze ends 11-04 09:00, Silver runs to 11-05 10:00, Gold stays open.", "upd": {"4": {"__END_AT": "11-04 09:00"}}, "add": [[5, "Milan · Silver", "11-04 09:00", "11-05 10:00"]], "hl": [4, 6]},
  {"label": "Totals", "note": "History: 6 + 1 (Ben London) + 1 (Femi) + 2 (Eva) = 10 rows. Current: 1, 2, 3, 5, 6. Deleted: 4."}
 ]}
```

Both events of Eva arrive in the same file, so AUTO CDC sorts them by `changed_at` before applying them: the result is the last step either way.

## 📨 Run 2: apply batch 2

```python run
# The CRM delivers batch 2, then an update (⏳ about 2 to 4 minutes)
dbutils.fs.cp(f"{VOLUME_PATH}/staging/cdc_batch_002.json", f"{VOLUME_PATH}/cdc/customers/batch_002.json")
run_pipeline(scd2_id)
display(spark.sql("""
  SELECT 'bronze' AS dataset, count(*) AS row_count FROM sdpx_customers_bronze
  UNION ALL SELECT 'history', count(*) FROM sdpx_customers_history
  UNION ALL SELECT 'current', count(*) FROM sdpx_customers_current
  UNION ALL SELECT 'deleted', count(*) FROM sdpx_customers_deleted"""))
display(spark.sql("SELECT * FROM sdpx_customers_deleted"))
```

Expected: bronze **12** (7 events, 1 dropped), history **10**, current **5** (1, 2, 3, 5, 6), deleted **1**: customer 4, `deleted_at` 2026-11-03 12:00, 1 version. Now re-run the history cell of run 1 and compare with the table above: customer 3 has **one** row with the new email, and its `changed_at` (11-03 15:00) is later than its `__START_AT` (11-01 09:20). That is what an in-place update looks like.

```docs
Track a column subset with SCD Type 2 | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🚦 Where did the event without a key go?

It never reached AUTO CDC: `has_key` dropped it in bronze. The count is in the event log, which the helper publishes as `sdpx_customers_scd2_event_log`.

```sql run
-- Passed and failed records per expectation, per update
SELECT origin.update_id, min(timestamp) AS update_time, e.dataset, e.name AS expectation,
       sum(e.passed_records) AS passed, sum(e.failed_records) AS failed
FROM (
  SELECT origin, timestamp, explode(from_json(details:flow_progress.data_quality.expectations,
           'array<struct<name: string, dataset: string, passed_records: bigint, failed_records: bigint>>')) AS e
  FROM sdpx_customers_scd2_event_log
  WHERE event_type = 'flow_progress'
)
GROUP BY origin.update_id, e.dataset, e.name
ORDER BY update_time, expectation;
```

Expected for run 2: `has_key` **1 failed**; `known_op` and `has_sequence` 0 failed (the lowercase `delete` passed thanks to `upper()`). Run 1 has no failures. For the AUTO CDC flow's own numbers, select `details:flow_progress.metrics` from the same log `WHERE origin.flow_name = 'sdpx_customers_history_flow'`: an AUTO CDC flow reports `num_upserted_rows` and `num_deleted_rows`, not `num_output_rows`.

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
AUTO CDC processing metrics | https://docs.databricks.com/aws/en/ldp/cdc-advanced
```

## 🔮 Batch 3: a customer comes back

`staging/cdc_batch_003.json` has 3 events: Dora (4) is inserted again, now in Brno; Chen (3) goes Bronze to Silver; Femi (6) is deleted. **Predict first**, then step.

```viz table
{"title": "sdpx_customers_history (customers 1, 3, 4, 5)", "columns": ["id", "city · tier · email", "__START_AT", "__END_AT"],
 "rows": [[1, "Budapest · Bronze", "11-01 09:00", "11-02 10:00"], [1, "Budapest · Silver", "11-02 10:00", null],
          [3, "Berlin · Bronze · @newmail.example", "11-01 09:20", null], [4, "Prague · Gold", "11-01 09:30", "11-03 12:00"],
          [5, "Milan · Bronze", "11-01 09:40", "11-04 09:00"], [5, "Milan · Silver", "11-04 09:00", "11-05 10:00"],
          [5, "Milan · Gold", "11-05 10:00", null]],
 "steps": [
  {"label": "After run 2", "note": "Seven rows for these four customers."},
  {"label": "4: INSERT Brno (11-06 09:00)", "note": "Newer than the delete, so a new open version. The gap from 11-03 12:00 to 11-06 09:00 stays empty.", "add": [[4, "Brno · Bronze", "11-06 09:00", null]], "hl": [3, 7]},
  {"label": "3: Silver (11-06 10:00)", "note": "tier is tracked: the row closes and a Silver row opens, carrying the new email.", "upd": {"2": {"__END_AT": "11-06 10:00"}}, "add": [[3, "Berlin · Silver · @newmail.example", "11-06 10:00", null]], "hl": [2, 8]},
  {"label": "1 and 5 untouched", "note": "No events for them. Femi's DELETE closes his only row (not shown). History: 10 + 1 + 1 = 12 rows.", "hl": [1, 6]}
 ]}
```

## 📨 Run 3: apply batch 3

```python run
# Batch 3, then an update (⏳ about 2 to 4 minutes)
dbutils.fs.cp(f"{VOLUME_PATH}/staging/cdc_batch_003.json", f"{VOLUME_PATH}/cdc/customers/batch_003.json")
run_pipeline(scd2_id)
display(spark.sql("""
  SELECT 'bronze' AS dataset, count(*) AS row_count FROM sdpx_customers_bronze
  UNION ALL SELECT 'history', count(*) FROM sdpx_customers_history
  UNION ALL SELECT 'current', count(*) FROM sdpx_customers_current
  UNION ALL SELECT 'deleted', count(*) FROM sdpx_customers_deleted"""))
display(spark.sql("SELECT * FROM sdpx_customers_deleted"))
```

Expected: bronze **15**, history **12**, current **5** (1, 2, 3, 4, 5), deleted **1**: now customer **6** (`deleted_at` 2026-11-06 11:00, 1 version). Customer 4 left the deleted view because she has an open row again. Run the history cell once more and check it against the last step above.

## ⏪ Who was Silver tier on 2026-11-04 12:00?

```sql run
-- The customers in Silver tier at a past moment, from the history table
SELECT customer_id, customer_name, city, __START_AT, __END_AT
FROM sdpx_customers_history
WHERE tier = 'Silver'
  AND __START_AT <= TIMESTAMP'2026-11-04 12:00:00'
  AND (__END_AT > TIMESTAMP'2026-11-04 12:00:00' OR __END_AT IS NULL)
ORDER BY customer_id;
```

Expected: **3** customers: Anna (1, Silver since 11-02), Ben (2, London, Silver all along) and Eva (5, Silver from 11-04 09:00 until 11-05 10:00). Chen became Silver only on 11-06; Dora was not a customer at that moment. The `sdpx_customers_current` view could never answer this: its Eva is Gold.

> 🎯 **Exam tip:** a point-in-time question is a filter on the Type 2 target, `__START_AT <= t AND (__END_AT > t OR __END_AT IS NULL)`, never a query on a Type 1 table or on the current view.

## 🔍 Under the hood

```python run
# Columns of the target, and its Delta history next to bronze's
display(spark.sql("DESCRIBE TABLE sdpx_customers_history"))
for t in ["sdpx_customers_bronze", "sdpx_customers_history"]:
    display(spark.sql(f"DESCRIBE HISTORY {t}").selectExpr(f"'{t}' AS tbl", "version", "operation", "operationMetrics"))
```

- `__START_AT` and `__END_AT` are real columns of type **TIMESTAMP**, the type of `changed_at`. AUTO CDC added them; you never selected them.
- In Unity Catalog you see one streaming table. The engine keeps its CDC state itself; the `__apply_changes_storage_<name>` backing table you may meet in old docs exists only for Hive metastore pipelines.
- Compare the two histories: bronze only appends, while the history table's commits also change existing rows (closing a version is an update). Read `operation` and `operationMetrics` yourself rather than expecting plain appends. That is also why a downstream `STREAM` read of it fails.

```docs
What data objects are used for CDC processing | https://docs.databricks.com/aws/en/ldp/cdc-advanced
Work with table history | https://docs.databricks.com/aws/en/tables/history
```

## ⚠️ Common mistakes

- ❌ Copying a batch file in again under a new name to "replay" it: Auto Loader reads it as new events, bronze grows, and AUTO CDC receives the same changes twice.
- ❌ Filtering bad events after AUTO CDC. A NULL key or a lowercase `delete` must be fixed or dropped in bronze, where the event log counts it.
- ❌ Reading `sdpx_customers_history` with `STREAM(...)` in a downstream streaming table: it is not append-only.
- ✅ Predict the rows before every run. With a feed this small, any surprise is a bug in your understanding or in the pipeline.

## 🧭 Cheat sheet and clean-up

| Question | Query on `sdpx_customers_history` |
|---|---|
| Who is a customer now? | `WHERE __END_AT IS NULL` |
| Who was deleted, when? | `GROUP BY customer_id HAVING count_if(__END_AT IS NULL) = 0`, `max(__END_AT)` |
| Who was Silver at t? | `tier = 'Silver' AND __START_AT <= t AND (__END_AT > t OR __END_AT IS NULL)` |
| How many versions per customer? | `GROUP BY customer_id`, `count(*)` |

```python run
# Clean-up (optional): deletes the pipeline with its two streaming tables and two materialized views
# drop_pipeline("customers_scd2")
```
