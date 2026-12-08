---
title: "Lab: quarantine and quality reports"
summary: Extend your sensor pipeline with a quarantine table that keeps every dropped reading, prove that no row is lost, and write the event log queries a data team needs every morning - update history, rows per flow and expectation metrics.
icon: 🧯
level: Intermediate
minutes: 22
group: Data quality and monitoring
kind: lab
tags: [Declarative Pipelines, Lab, Expectations, Quarantine, Event log]
---
# Lab: quarantine and quality reports

> The factory asks: "how many readings did we throw away yesterday, and which ones?" Silver can tell how many. To tell **which**, you need a quarantine table. To tell **when**, you need the event log.

**The one idea to remember:** a quarantine uses the **inverse** of the drop rules, so **bronze = silver + quarantine**, row for row. The event log turns the counts into a report.

## 🗂️ Where you start

This lab extends the sensor pipeline of the first lab (`lab_iot`). If you skipped it, the cell after the helpers creates it from the solution folder.

```viz flow
{"title": "The sensor pipeline after this lab",
 "nodes": [
  {"icon": "📂", "title": "iot/readings", "sub": "JSON files", "color": "gray"},
  {"icon": "🥉", "title": "readings_bronze", "sub": "streaming table", "color": "bronze"},
  {"icon": "🥈", "title": "readings_silver", "sub": "rules: drop, warn, fail", "color": "silver"},
  {"icon": "🧯", "title": "readings_quarantine", "sub": "NEW: what silver drops", "color": "red"},
  {"icon": "🥇", "title": "temp_by_type", "sub": "materialized view", "color": "gold"}
 ],
 "steps": [
  {"label": "Today", "focus": [0, 1, 2, 4], "note": "Silver drops bad temperatures. Only their count survives."},
  {"label": "After task 1", "focus": [1, 3], "note": "A second streaming table reads bronze with the inverse rule and keeps every dropped reading, with a reason."}
 ]}
```

<!--HELPERS-->

```python run
# Use the folder you built in the first lab. Change to "lab_iot_solution" if you used the solution.
LAB_FOLDER = "lab_iot"
lab_id = find_pipeline("lab_iot") or make_pipeline("lab_iot", LAB_FOLDER)
if not spark.catalog.tableExists("sdp_lab_readings_silver"):
    run_pipeline(lab_id)                                   # ⏳ only if the first lab was skipped
```

## 🧩 Task 1: write the quarantine

Write a streaming table `sdp_lab_readings_quarantine` that reads `STREAM(sdp_lab_readings_bronze)` and keeps exactly the readings that `valid_temperature` drops. Add a column `reason`: `'missing'` when temperature is NULL, `'impossible'` otherwise. The cell saves your SQL as a new file in the pipeline folder: the pipeline picks up every file in its folder.

```python todo
# TODO: complete the SQL, then run the cell to save it as pipelines/<LAB_FOLDER>/quarantine.sql
QUARANTINE_SQL = """
CREATE OR REFRESH STREAMING TABLE sdp_lab_readings_quarantine
AS SELECT
  *,
  <FILL_IN> AS reason
FROM <FILL_IN>
WHERE <FILL_IN>;
"""
with open(f"{COURSE_DIR}/pipelines/{LAB_FOLDER}/quarantine.sql", "w") as f:
    f.write(QUARANTINE_SQL)
print(open(f"{COURSE_DIR}/pipelines/{LAB_FOLDER}/quarantine.sql").read())
```

```python solution
QUARANTINE_SQL = """
CREATE OR REFRESH STREAMING TABLE sdp_lab_readings_quarantine
AS SELECT
  *,
  CASE WHEN temperature IS NULL THEN 'missing' ELSE 'impossible' END AS reason
FROM STREAM(sdp_lab_readings_bronze)
WHERE NOT (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60);
"""
with open(f"{COURSE_DIR}/pipelines/{LAB_FOLDER}/quarantine.sql", "w") as f:
    f.write(QUARANTINE_SQL)
```

> The condition is the exact negation of the silver rule. Because the rule never returns NULL, `NOT (rule)` never returns NULL either, and every reading lands in exactly one of the two tables.

```docs
Expectation recommendations and advanced patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## 🧩 Task 2: run and prove that nothing is lost

Run the pipeline (dry run first if you like). A new dataset reads its source from the beginning, so the quarantine table gets the bad readings of **all** files that are already in bronze.

```python todo
# TODO: run an update of the lab pipeline (⏳ 2 to 4 minutes)
```

```python solution
run_pipeline(lab_id)
```

```sql todo
-- TODO: one row with bronze, silver and quarantine counts, and a column that is true when bronze = silver + quarantine
```

```sql solution
SELECT b, s, q, b = s + q AS nothing_lost
FROM (SELECT (SELECT count(*) FROM sdp_lab_readings_bronze)     AS b,
             (SELECT count(*) FROM sdp_lab_readings_silver)     AS s,
             (SELECT count(*) FROM sdp_lab_readings_quarantine) AS q);
```

Expected with only the first file: 4,999 = 4,906 + 93 (41 missing, 52 impossible). If you landed a second file in the first lab, the numbers are larger, and `nothing_lost` is still true.

```docs
Streaming tables | https://docs.databricks.com/aws/en/ldp/concepts/streaming-tables
```

## 🧩 Task 3: update history

Using the published event log `sdp_lab_iot_event_log`, list every update with its start time and final state, newest first.

```sql todo
-- TODO: update_id, started, final_state from sdp_lab_iot_event_log
```

```sql solution
SELECT origin.update_id,
       min(timestamp) AS started,
       max_by(details:update_progress.state, timestamp) AS final_state
FROM sdp_lab_iot_event_log
WHERE event_type = 'update_progress'
GROUP BY origin.update_id
ORDER BY started DESC;
```

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
```

## 🧩 Task 4: rows per flow in the latest update

Show the rows each flow wrote in the **latest** update only. Tip: the latest update is the one with the newest `create_update` event.

```sql todo
-- TODO: flow_name and rows_written for the latest update
```

```sql solution
WITH latest AS (
  SELECT max_by(origin.update_id, timestamp) AS update_id
  FROM sdp_lab_iot_event_log WHERE event_type = 'create_update')
SELECT origin.flow_name,
       max(details:flow_progress.metrics.num_output_rows::bigint) AS rows_written
FROM sdp_lab_iot_event_log, latest
WHERE event_type = 'flow_progress'
  AND origin.update_id = latest.update_id
  AND details:flow_progress.metrics.num_output_rows IS NOT NULL
GROUP BY ALL
ORDER BY origin.flow_name;
```

Look for `sdp_lab_readings_quarantine`: in its first update it read all of bronze. The other streaming tables read nothing new.

```docs
Event log schema | https://docs.databricks.com/aws/en/ldp/monitor-event-log-schema
```

## 🧩 Task 5: the quality report

One row per expectation with passed and failed records over all updates, and the failure rate in percent.

```sql todo
-- TODO: expectation, passed, failed, failed_pct
```

```sql solution
SELECT e.name AS expectation,
       sum(e.passed_records) AS passed,
       sum(e.failed_records) AS failed,
       round(100 * sum(e.failed_records) / (sum(e.passed_records) + sum(e.failed_records)), 2) AS failed_pct
FROM (
  SELECT explode(from_json(details:flow_progress.data_quality.expectations,
           'array<struct<name: string, dataset: string, passed_records: bigint, failed_records: bigint>>')) AS e
  FROM sdp_lab_iot_event_log
  WHERE event_type = 'flow_progress')
GROUP BY e.name
ORDER BY failed DESC;
```

Expected: `valid_temperature` fails for about 1.9% of the readings (93 of 4,999 in the first file), `valid_status` and `valid_device` never fail. Does the failed count of `valid_temperature` equal the quarantine row count? It should.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
```

## 🧩 Task 6: think

Answer for yourself, then check:

1. A sensor firmware bug starts sending `temperature = 0` for every reading. Which of your rules notices? Which table would tell you first?
2. Would you change `valid_device` from FAIL to DROP? What would you lose?

```sql solution
-- 1. None of the rules: 0 is inside -60..60. The gold average per device type would drift.
--    A warn rule such as EXPECT (temperature <> 0) would show the failure rate in the event log at once.
-- 2. With DROP the pipeline keeps running, but readings without a device silently move out of silver
--    (counted, but nobody is woken up). FAIL makes a person look. Choose by how often it happens.
```

## 🧹 Clean-up

Keep the pipeline until the end of the course; the last lesson deletes all course pipelines.

```python
# Optional: remove the quarantine file and the pipeline
# os.remove(f"{COURSE_DIR}/pipelines/{LAB_FOLDER}/quarantine.sql")
# w.pipelines.delete(find_pipeline("lab_iot"))
```
