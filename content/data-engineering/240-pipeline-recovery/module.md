---
title: "Pipeline recovery: retry, backfill or rebuild"
summary: Work through a data incident from start to end. Find what broke with the event log and the table history, choose between retry, backfill and rebuild, repair a bad batch in a Delta table, and prove the data is right before anyone reads it again.
icon: 🚑
level: Advanced
minutes: 14
group: Reliability and recovery
tags: [Lakeflow, Declarative Pipelines, Recovery, Backfill, Full refresh, Time travel, Data quality]
---
# Pipeline recovery: retry, backfill or rebuild

> A source adds a column, files arrive three days late, or a bad batch lands in silver. The pipeline is red, or worse, green with wrong data. This module is the playbook: **assess, decide, repair, validate**.

**The one idea to remember:** pick the **smallest repair** that makes the data correct. Retry when nothing is wrong with the data, backfill when something is missing, rebuild only when the existing rows are wrong and the source can still give them back.

## 🧭 Retry, backfill or rebuild

Every incident goes through the same loop. The decision in the middle depends on one question: **is the data already in the table good?**

```viz flow
{"title": "The recovery loop",
 "nodes": [{"icon": "🔎", "title": "Assess", "sub": "event log, history, lineage", "color": "navy"},
           {"icon": "🔁", "title": "Retry", "sub": "normal update", "color": "green"},
           {"icon": "➕", "title": "Backfill", "sub": "add what is missing", "color": "amber"},
           {"icon": "🏗️", "title": "Rebuild", "sub": "full refresh of selected tables", "color": "red"},
           {"icon": "✅", "title": "Validate", "sub": "before consumers read", "color": "teal"}],
 "edges": ["transient error", "data missing", "data wrong", "check"],
 "steps": [
  {"label": "Assess", "focus": [0], "note": "Which flow failed, since when, how many rows did it write, and which tables read from it? Stop the schedule first so it does not write more."},
  {"label": "Transient error", "focus": [0, 1], "note": "A timeout, a quota, one broken file that is fixed now. The rows in the table are fine: run a **normal update** or **Refresh failed tables**."},
  {"label": "Data missing", "focus": [0, 2], "note": "Late files or a gap in one period. Existing rows are fine: **backfill** with a one-time flow or a checkpoint reset from a start point. Watch for duplicates."},
  {"label": "Data wrong", "focus": [0, 3], "note": "The logic changed, or a bad release wrote wrong rows. **Rebuild** only the affected tables with a full refresh, if the source still holds the history."},
  {"label": "Validate", "focus": [4], "note": "Expectation metrics, row counts per layer, a diff between versions, key checks. Only then resume the schedule."}
 ]}
```

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates/
Recover from checkpoint failure | https://docs.databricks.com/aws/en/ldp/recover-streaming/
```

## 🔎 Assess the impact

Pipeline tables keep their story in the **event log**: one `flow_progress` event per flow and update, and a `flow_definition` event that holds the lineage. For plain Delta tables, `DESCRIBE HISTORY` plays the same role.

```viz code
title: impact.sql (display-only)
lang: sql
---
SELECT timestamp, details:flow_progress.status AS status,
       details:flow_progress.metrics.num_output_rows::bigint AS rows_out,
       details:flow_progress.data_quality.dropped_records::bigint AS dropped
FROM event_log(TABLE(main.sales.orders_silver))
WHERE event_type = 'flow_progress'
ORDER BY timestamp DESC;

SELECT details:flow_definition.output_dataset AS output,
       details:flow_definition.input_datasets AS inputs
FROM event_log(TABLE(main.sales.orders_silver))
WHERE event_type = 'flow_definition';
---
1-3 | per update | Status, rows written and rows dropped by expectations, for each flow run.
4-6 | when it went wrong | Newest first: find the last good update and add up the rows written since.
8-11 | lineage | Which datasets feed which. Everything downstream of the broken table is affected too.
```

```docs
Monitor pipelines with the event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs/
event_log function | https://docs.databricks.com/aws/en/sql/language-manual/functions/event_log
```

## ➕ Backfill: add what is missing

Two tools add data without touching the rows already there. A **one-time flow** loads a batch once. A **checkpoint reset** makes one streaming flow read again from a start point you choose.

```sql
-- One-time backfill into an existing streaming table (Python: @dp.append_flow(once=True))
CREATE FLOW orders_backfill_2026_11
AS INSERT ONCE INTO orders_bronze BY NAME
SELECT * FROM read_files('/Volumes/main/sales/late/2026-11/', format => 'json');
```

```bash
# Reset the checkpoint of one flow (REST API). Set the start point in the source first:
# modifiedAfter (Auto Loader), startingVersion (Delta), startingOffsets (Kafka)
curl -X POST -H "Authorization: Bearer $TOKEN" \
  -d '{"reset_checkpoint_selection": ["main.sales.orders_bronze"]}' \
  https://<workspace>/api/2.0/pipelines/<pipeline-id>/updates
```

> Display-only: pipelines and the REST API do not run from a notebook cell. Both tools can **append the same rows twice**. Deduplicate downstream (`AUTO CDC`, `MERGE`) or choose the start point carefully.

```docs
Backfill historical data with flows | https://docs.databricks.com/aws/en/ldp/flows-backfill/
Reset selected checkpoints | https://docs.databricks.com/aws/en/ldp/updates/
```

## 🏗️ Rebuild, or avoid it

A **full refresh** empties a table, drops its checkpoints and re-reads the source. It is the right tool when the logic changed (aggregation, join, dedup keys) or the source moved. Downstream tables need a full refresh too. Limit it to the affected tables, and protect bronze with `pipelines.reset.allowed = false`: Kafka or files that expired cannot be read again.

```viz compare
{"title": "Three ways to fix the rows already written",
 "items": [
  {"icon": "🏗️", "title": "Full refresh selection", "sub": "full_refresh_selection", "color": "red",
   "points": ["✅ rebuilds from the current code", "❌ loses what the source no longer keeps", "⚠️ downstream tables refresh too"],
   "foot": "logic or incompatible schema change"},
  {"icon": "🛠️", "title": "ALTER in place", "sub": "streaming tables", "color": "blue",
   "points": ["✅ add, drop, rename, widen: metadata only", "⚠️ needs external metadata; drop and rename need column mapping", "❌ not in the code: the next full refresh undoes it"],
   "foot": "copy every ALTER into the pipeline code"},
  {"icon": "⏮️", "title": "Rewind (Beta)", "sub": "the pipeline's undo", "color": "purple",
   "points": ["✅ restores tables, offsets and state together", "✅ replay skips what flows already read: no duplicates", "⚠️ Beta, Preview channel, rewind points kept 7 days", "❌ does not restore code or config"],
   "foot": "bad release: see the release-rollback module"}
 ]}
```

```docs
When to run a full refresh | https://docs.databricks.com/aws/en/ldp/full-refresh-st/
Change a streaming table's schema | https://docs.databricks.com/aws/en/ldp/streaming-table-schema-evolution/
Rewind a pipeline (Beta) | https://docs.databricks.com/aws/en/ldp/rewind/
```

## 🧬 When the source schema changes

A new column at the source is the most common incident. What Auto Loader does depends on `cloudFiles.schemaEvolutionMode`.

| Mode | New column | Stream | Usual path |
|---|---|---|---|
| `addNewColumns` (default without a schema) | added to the schema | stops once, then runs | ✅ Retry |
| `addNewColumnsWithTypeWidening` | added, types widen | stops once, then runs | ✅ Retry |
| `rescue` | goes to `_rescued_data` | keeps running | ⚠️ Backfill the column later |
| `failOnNewColumns` | not added | stays stopped | ❌ fix schema or file |
| `none` (default with a schema) | ignored | keeps running | ⚠️ data silently dropped |

An incompatible type change (`STRING` to `INT`) needs an in-place migration (new column, backfill, drop, rename) or a rebuild.

```docs
Auto Loader schema evolution | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
Change a streaming table's schema | https://docs.databricks.com/aws/en/ldp/streaming-table-schema-evolution/
```

## 🕰️ Late data

Late rows are not always an incident. Each table type has its own rule, and only one of them loses data by design.

| Where the late row lands | What happens | Path |
|---|---|---|
| `AUTO CDC ... SEQUENCE BY` | ordered by the sequence column; an old update never overwrites a newer one | ✅ nothing to do |
| SCD Type 2 target | the late event is placed between the right versions | ✅ nothing to do |
| Materialized view | the next refresh gives the same result as a full recompute | ✅ Retry |
| Streaming aggregation with a watermark | after the watermark the window is closed; the row may be dropped | ⚠️ Backfill once |

```docs
AUTO CDC | https://docs.databricks.com/aws/en/ldp/cdc
Watermarks in pipelines | https://docs.databricks.com/aws/en/ldp/stateful-processing
```

## 🧪 Try it: find the bad batch

```dataset retail
```

> Pipelines are display-only here. A plain Delta table shows the same assess and validate steps. A bad batch re-sends a week of September orders with a wrong 95% discount, and a good October batch lands **after** it.

```viz timeline
{"title": "History of rec_orders",
 "items": [{"label": "v0", "title": "CREATE", "sub": "54,402 rows to August", "color": "navy", "note": "The history up to the end of August."},
           {"label": "v1", "title": "INSERT", "sub": "+2,790 September", "color": "green", "note": "The last good version before the incident."},
           {"label": "v2", "title": "Bad batch", "sub": "+646 duplicates", "color": "red", "note": "September 1-7 again, with `discount = 0.95`. Same `order_id`s, wrong values."},
           {"label": "v3", "title": "INSERT", "sub": "+2,808 October", "color": "green", "note": "A good write after the bad one. A repair must keep it."},
           {"label": "v4", "title": "RESTORE to v1", "sub": "option A", "color": "amber", "note": "The bad rows are gone, and so is October."},
           {"label": "v5", "title": "RESTORE to v3", "sub": "undo option A", "color": "gray", "note": "RESTORE is a new commit, so it can be undone."},
           {"label": "v6", "title": "MERGE ... DELETE", "sub": "option B", "color": "teal", "note": "Only the 646 bad rows are removed. October stays."}]}
```

```sql run
-- Build the incident: v0 to August, v1 September, v2 the bad batch, v3 October
DROP TABLE IF EXISTS rec_orders;
CREATE TABLE rec_orders AS SELECT * FROM fact_orders WHERE order_date < '2026-09-01';
INSERT INTO rec_orders SELECT * FROM fact_orders WHERE order_date >= '2026-09-01' AND order_date < '2026-10-01';
INSERT INTO rec_orders
  SELECT order_id, order_date, customer_id, product_id, quantity, 0.95 AS discount, status
  FROM fact_orders WHERE order_date >= '2026-09-01' AND order_date < '2026-09-08';
INSERT INTO rec_orders SELECT * FROM fact_orders WHERE order_date >= '2026-10-01';
```

```python run
# Assess: which version wrote how many rows?
display(spark.sql("DESCRIBE HISTORY rec_orders")
        .selectExpr("version", "timestamp", "operation", "operationMetrics['numOutputRows'] AS rows_written")
        .orderBy("version"))
```

```sql run
-- Reconcile with the source, then measure what v2 added (v2 EXCEPT v1)
SELECT 'source: fact_orders' AS item, count(*) AS n FROM fact_orders
UNION ALL SELECT 'rec_orders: rows', count(*) FROM rec_orders
UNION ALL SELECT 'rec_orders: distinct order_id', count(DISTINCT order_id) FROM rec_orders
UNION ALL SELECT 'added by v2', count(*) FROM (
  SELECT * FROM rec_orders VERSION AS OF 2 EXCEPT SELECT * FROM rec_orders VERSION AS OF 1);
```

> 60,646 rows but only 60,000 order ids: 646 duplicate keys, all written by v2. You found the batch, its size and its version.

## 🔧 Try it: RESTORE or a targeted fix

`RESTORE` brings back a whole version, good writes included. A targeted `MERGE` removes only the bad rows. Run option A, look at October, then option B.

```sql run
-- Option A: RESTORE to v1, the last version before the bad batch
RESTORE TABLE rec_orders TO VERSION AS OF 1;
SELECT count(*) AS orders, count_if(order_date >= '2026-10-01') AS october_orders FROM rec_orders;
```

```sql run
-- Option B: go back to v3, then delete exactly the rows v2 added
RESTORE TABLE rec_orders TO VERSION AS OF 3;
MERGE INTO rec_orders t
USING (SELECT * FROM rec_orders VERSION AS OF 2 EXCEPT SELECT * FROM rec_orders VERSION AS OF 1) bad
ON t.order_id = bad.order_id AND t.discount = bad.discount
WHEN MATCHED THEN DELETE;
```

```sql run
-- Validate: every number must match before consumers read the table again
SELECT (SELECT count(*) FROM rec_orders) AS rec_rows,
       (SELECT count(*) FROM fact_orders) AS source_rows,
       (SELECT count(*) FROM (SELECT order_id FROM rec_orders GROUP BY order_id HAVING count(*) > 1)) AS duplicate_keys,
       (SELECT count(*) FROM (SELECT * FROM rec_orders EXCEPT SELECT * FROM fact_orders)) AS rows_not_in_source;
```

> Option A: 57,192 rows, no October. Option B: 60,000 rows, 0 duplicates, 0 unknown rows. Pipeline tables need the pipeline tools: materialized views have no time travel, and `RESTORE` on streaming tables is reported to fail (test it first).

```docs
Work with table history | https://docs.databricks.com/aws/en/delta/history
RESTORE | https://docs.databricks.com/aws/en/sql/language-manual/delta-restore
```

## Exercise 1: classify the incidents

For each scenario choose `"RETRY"`, `"BACKFILL"` or `"REBUILD"`. Ask first: are the rows already in the table good? The cell checks only that every answer is filled in.

```python todo
# TODO: replace each None with "RETRY", "BACKFILL" or "REBUILD"
answers = {
    "a_update_failed_on_a_storage_timeout_the_files_are_fine_now": None,
    "b_auto_loader_addNewColumns_stopped_on_a_new_column_nothing_else_wrong": None,
    "c_a_partner_sends_last_months_files_that_were_never_loaded": None,
    "d_rows_arrived_after_the_watermark_and_their_windows_are_closed": None,
    "e_the_silver_aggregation_now_groups_by_region_instead_of_country": None,
    "f_a_join_bug_wrote_wrong_silver_rows_for_two_weeks_bronze_still_has_all_raw_data": None,
}

assert all(v in ("RETRY", "BACKFILL", "REBUILD") for v in answers.values()), "Fill in every answer"
print("All answered:", answers)
```

```python solution
answers = {
    "a_update_failed_on_a_storage_timeout_the_files_are_fine_now": "RETRY",          # transient, data is fine
    "b_auto_loader_addNewColumns_stopped_on_a_new_column_nothing_else_wrong": "RETRY",  # restart picks up the new schema
    "c_a_partner_sends_last_months_files_that_were_never_loaded": "BACKFILL",       # INSERT ONCE INTO / once=True
    "d_rows_arrived_after_the_watermark_and_their_windows_are_closed": "BACKFILL",  # a one-time flow brings them in
    "e_the_silver_aggregation_now_groups_by_region_instead_of_country": "REBUILD",  # new grouping keys: full refresh
    "f_a_join_bug_wrote_wrong_silver_rows_for_two_weeks_bronze_still_has_all_raw_data": "REBUILD",  # full_refresh_selection of silver and gold
}

assert answers["a_update_failed_on_a_storage_timeout_the_files_are_fine_now"] == "RETRY"
assert answers["b_auto_loader_addNewColumns_stopped_on_a_new_column_nothing_else_wrong"] == "RETRY"
assert answers["c_a_partner_sends_last_months_files_that_were_never_loaded"] == "BACKFILL"
assert answers["d_rows_arrived_after_the_watermark_and_their_windows_are_closed"] == "BACKFILL"
assert answers["e_the_silver_aggregation_now_groups_by_region_instead_of_country"] == "REBUILD"
assert answers["f_a_join_bug_wrote_wrong_silver_rows_for_two_weeks_bronze_still_has_all_raw_data"] == "REBUILD"
print("All correct. For f, Rewind (Beta) is the smaller repair if it is enabled and the bug is less than 7 days old.")
```

## Exercise 2: a validation query that catches duplicates

The cell builds `rec_ex_orders` from `fact_orders` (v0), then a bug multiplies quantity by 10 on one day (v1) and a re-run appends orders 1 to 50 again (v2). Write one query that returns the row count, the source count, duplicate keys, and the rows not in v0, once with `EXCEPT` and once with `EXCEPT ALL`. **Predict** which check misses the duplicates.

```sql todo
-- Given: a correct v0, a bad update (v1) and a duplicate batch (v2)
DROP TABLE IF EXISTS rec_ex_orders;
CREATE TABLE rec_ex_orders AS SELECT * FROM fact_orders;
UPDATE rec_ex_orders SET quantity = quantity * 10 WHERE order_date = '2026-06-15';
INSERT INTO rec_ex_orders SELECT * FROM fact_orders WHERE order_id <= 50;

-- TODO 1: write your prediction for the five numbers
-- TODO 2: one SELECT that returns rows_now, source_rows, duplicate_keys,
--         changed_except (EXCEPT against VERSION AS OF 0) and changed_except_all (EXCEPT ALL)
```

```sql solution
SELECT (SELECT count(*) FROM rec_ex_orders) AS rows_now,                 -- 60,050
       (SELECT count(*) FROM fact_orders) AS source_rows,                -- 60,000
       (SELECT count(*) FROM (SELECT order_id FROM rec_ex_orders
                              GROUP BY order_id HAVING count(*) > 1)) AS duplicate_keys,   -- 50
       (SELECT count(*) FROM (SELECT * FROM rec_ex_orders
                              EXCEPT SELECT * FROM rec_ex_orders VERSION AS OF 0)) AS changed_except,       -- 101
       (SELECT count(*) FROM (SELECT * FROM rec_ex_orders
                              EXCEPT ALL SELECT * FROM rec_ex_orders VERSION AS OF 0)) AS changed_except_all; -- 151
-- EXCEPT is a set operation: an exact copy of an existing row disappears, so it shows only the 101 changed rows.
-- EXCEPT ALL counts copies, and the duplicate-key check names them. Use both kinds of check.

-- Clean up when you are done
-- DROP TABLE IF EXISTS rec_orders; DROP TABLE IF EXISTS rec_ex_orders;
```

## ⚠️ Common mistakes

- ❌ Full refresh first. It drops rows the source may no longer have.
- ❌ Bronze over Kafka or expiring files without `pipelines.reset.allowed = false`.
- ❌ A backfill or checkpoint reset without dedup. The overlap lands twice.
- ❌ `ALTER TABLE` on a streaming table, but not in the code. A full refresh undoes it.
- ❌ `RESTORE` past good writes that came after the bad batch. They are lost too.
- ✅ Stop the schedule, assess, repair the smallest scope, validate, then resume.

## 🧭 Cheat sheet

| Step | Pipeline tables | Plain Delta tables |
|---|---|---|
| Assess | `event_log(TABLE(t))`: `flow_progress`, `flow_definition` | `DESCRIBE HISTORY t` |
| Retry | normal update, **Refresh failed tables** | re-run the job |
| Backfill | `INSERT ONCE INTO`, `reset_checkpoint_selection` | `INSERT` or `MERGE` of the missing rows |
| Rebuild or undo | `full_refresh_selection`, Rewind (Beta) | `RESTORE`, targeted `MERGE` / `DELETE` |
| Validate | expectation metrics in `flow_progress` | counts, `EXCEPT ALL` between versions, duplicate keys |
