---
title: "Capstone lab: sensors from two regions"
summary: Build a whole pipeline from a starter file. Write a second flow into a shared bronze, judge every reading with warn-only rules and a NULL-safe quarantine flag, split valid and quarantined rows, enrich the valid ones with a stream-static join, cluster them, aggregate in gold, then prove that no row is lost and that a new US file is read by the US flow only.
icon: 📡
level: Advanced
minutes: 35
group: Capstone
kind: lab
tags: [Declarative Pipelines, Lab, Flows, Quarantine, Stream-static join, Liquid clustering, Event log]
---
# Capstone lab: sensors from two regions

> The same 200 devices report from Europe and the United States. Europe sends JSON, the US sends CSV, and both send broken readings: no temperature, or an impossible ±999. Operations wants one table of clean readings with the device and site attached, a daily summary, and every broken reading kept for the sensor team.

**The one idea to remember:** one flow per source, one place where every row is judged, and two tables that split on a flag that is never NULL. Then **bronze = valid + quarantine**, and you can prove it.

## 🗂️ The data and the starter file

Everything in this course comes together in one file: `pipelines/lab_sensors/sensors.sql`. Open it in a new tab. The EU flow and the reason column are written; you fill in every `<FILL_IN>`. The solution is in `pipelines/lab_sensors_solution/`.

```viz flow
{"title": "pipelines/lab_sensors/sensors.sql",
 "nodes": [
  {"icon": "🌍", "title": "iot_eu + iot_us", "sub": "JSON and CSV", "color": "gray"},
  {"icon": "🥉", "title": "sdpx_lab_readings_bronze", "sub": "Task 1: two flows", "color": "bronze"},
  {"icon": "⚖️", "title": "sdpx_lab_readings_checked", "sub": "Task 2: rules + flag", "color": "silver"},
  {"icon": "✅", "title": "valid / quarantine", "sub": "Task 3: split + join", "color": "teal"},
  {"icon": "🥇", "title": "sdpx_lab_daily_temperature", "sub": "Task 4: gold", "color": "gold"}
 ],
 "steps": [
  {"label": "Task 1", "focus": [0, 1], "note": "All STRING in bronze: two formats, one schema, nothing can fail on a type."},
  {"label": "Task 2", "focus": [1, 2], "note": "Types with `TRY_CAST`, three warn-only rules, one `is_quarantined` flag, one reason."},
  {"label": "Task 3", "focus": [2, 3], "note": "Valid rows join `devices` and `sites`; quarantined rows keep every column."},
  {"label": "Task 4", "focus": [3, 4], "note": "A materialized view over the valid readings only."}
 ]}
```

Explore first. Write down the numbers: they are your expected results.

```python run
# Both raw folders: readings, broken temperatures and devices per region
display(spark.sql(f"""
  WITH r AS (
    SELECT 'EU' AS region, TRY_CAST(device_id AS BIGINT) AS device_id,
           TRY_CAST(temperature AS DOUBLE) AS temperature, TRY_CAST(humidity AS DOUBLE) AS humidity
    FROM read_files('{VOLUME_PATH}/iot_eu/readings', format => 'json')
    UNION ALL
    SELECT 'US', TRY_CAST(device_id AS BIGINT), TRY_CAST(temperature AS DOUBLE), TRY_CAST(humidity AS DOUBLE)
    FROM read_files('{VOLUME_PATH}/iot_us/readings', format => 'csv', header => true))
  SELECT coalesce(region, 'ALL')                AS region,
         count(*)                               AS readings,
         count_if(temperature IS NULL)          AS no_temperature,
         count_if(abs(temperature) > 60)        AS impossible_temperature,
         count_if(device_id IS NULL)            AS no_device,
         count_if(humidity NOT BETWEEN 0 AND 100) AS bad_humidity,
         count(DISTINCT device_id)              AS devices
  FROM r GROUP BY ROLLUP(region) ORDER BY region"""))
```

About 3,000 readings per region from the same 200 devices; about 1% impossible and 1% missing temperatures; no missing device and no bad humidity. **Predict:** quarantine = `no_temperature + impossible_temperature`, valid = `readings` minus that.

```docs
read_files function | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🧩 Task 1: the US flow

Bronze is an empty streaming table with an explicit all-STRING schema, and the EU flow writes into it. Write `sdpx_lab_us_flow` the same way: region `'US'`, CSV files with a header, from `${source}/iot_us/readings`.

```sql
-- Write the US flow: name it sdpx_lab_us_flow, region 'US', CSV files with a header.
<FILL_IN>
```

```sql solution
CREATE FLOW sdpx_lab_us_flow
AS INSERT INTO sdpx_lab_readings_bronze BY NAME
SELECT 'US' AS region,
       CAST(reading_id AS STRING) AS reading_id, CAST(device_id AS STRING) AS device_id,
       CAST(event_ts AS STRING) AS event_ts, CAST(temperature AS STRING) AS temperature,
       CAST(humidity AS STRING) AS humidity, CAST(battery AS STRING) AS battery,
       CAST(status AS STRING) AS status, _metadata.file_name AS source_file
FROM STREAM read_files('${source}/iot_us/readings', format => 'csv', header => true);
```

Each flow has its own checkpoint, named after the flow. That is what Task 7 proves.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
CREATE FLOW (SQL) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
```

## 🧩 Task 2: warn-only rules and the flag

Fill in the three constraints and the `is_quarantined` expression of `sdpx_lab_readings_checked`. The rules only **warn**: they give per-rule numbers in the UI, while the flag does the routing.

```viz code
title: sdpx_lab_readings_checked: the part you fill in (solution)
lang: sql
---
CONSTRAINT has_device        EXPECT (device_id IS NOT NULL),
CONSTRAINT valid_temperature EXPECT (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60),
CONSTRAINT valid_humidity    EXPECT (humidity IS NULL OR humidity BETWEEN 0 AND 100)
...
SELECT *,
  NOT coalesce(device_id IS NOT NULL
               AND (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60)
               AND (humidity IS NULL OR humidity BETWEEN 0 AND 100), FALSE) AS is_quarantined,
---
1-3 | Warn only | No `ON VIOLATION`: every row is written. A drop rule here would remove rows before they could be quarantined.
3 | NULL-tolerant | Humidity is optional: a missing value passes, only a wrong one fails.
6-8 | Inverse logic | The flag is `NOT (rule1 AND rule2 AND rule3)`: the same three conditions, in one place.
6,8 | coalesce | If the combined condition were ever NULL, `NOT NULL` is NULL and the row would match neither `WHERE is_quarantined` nor `WHERE NOT is_quarantined`. `coalesce(..., FALSE)` sends it to quarantine.
```

```sql solution
CONSTRAINT has_device        EXPECT (device_id IS NOT NULL),
CONSTRAINT valid_temperature EXPECT (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60),
CONSTRAINT valid_humidity    EXPECT (humidity IS NULL OR humidity BETWEEN 0 AND 100)
-- and in the flow:
NOT coalesce(device_id IS NOT NULL
             AND (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60)
             AND (humidity IS NULL OR humidity BETWEEN 0 AND 100), FALSE) AS is_quarantined
```

```docs
Expectation patterns: quarantine | https://docs.databricks.com/aws/en/ldp/expectation-patterns
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 🎮 Why the coalesce matters

Route the trips once with the switch off, then on. Watch the row whose rule evaluates to NULL.

```sim pipelines-storyboard#quarantine
title: Quarantine with inverse logic
height: 700
caption: Route all eight trips with the NULL-safe switch off and count clean + quarantined, then switch it on and route again.
```

## 🧩 Task 3: valid and quarantine

Valid readings: read `checked` **as a stream**, keep the rows that are not quarantined, and cluster the table by `event_ts`. The device and site come from the Delta tables `devices` and `sites`: a **stream-static join**. The quarantine keeps all columns of the quarantined rows.

```sql
CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_valid
<FILL_IN>
AS SELECT r.region, r.reading_id, r.device_id, d.device_type, s.site_name, s.country,
          r.event_ts, r.temperature, r.humidity, r.battery, r.status
FROM <FILL_IN> AS r
LEFT JOIN devices AS d ON r.device_id = d.device_id
LEFT JOIN sites   AS s ON d.site_id   = s.site_id
WHERE <FILL_IN>;

CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_quarantine
AS <FILL_IN>;
```

```sql solution
CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_valid
CLUSTER BY (event_ts)
AS SELECT r.region, r.reading_id, r.device_id, d.device_type, s.site_name, s.country,
          r.event_ts, r.temperature, r.humidity, r.battery, r.status
FROM STREAM(sdpx_lab_readings_checked) AS r
LEFT JOIN devices AS d ON r.device_id = d.device_id
LEFT JOIN sites   AS s ON d.site_id   = s.site_id
WHERE NOT r.is_quarantined;

CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_quarantine
AS SELECT * FROM STREAM(sdpx_lab_readings_checked) WHERE is_quarantined;
```

In each update the new readings are joined to `devices` and `sites` **as they are at the start of the update**. `LEFT JOIN` keeps a reading of an unknown device (with NULL `device_type`) instead of losing it silently. `CLUSTER BY (event_ts)` lays the files out by time, the filter most readers use; `CLUSTER BY AUTO` would let Databricks choose.

> 🎯 **Exam tip:** in a stream-static join only the stream side is incremental. A later change in the static table is **not** applied to rows already written; only a full refresh of the target recomputes them.

```docs
Stream-static joins | https://docs.databricks.com/aws/en/ldp/transform
Liquid clustering | https://docs.databricks.com/aws/en/delta/clustering
```

## 🧩 Task 4: gold

`sdpx_lab_daily_temperature`: per day, country and device type the number of `readings`, `avg_temperature` and `max_temperature` (2 decimals), from the valid readings only.

```sql solution
CREATE OR REFRESH MATERIALIZED VIEW sdpx_lab_daily_temperature
AS SELECT CAST(event_ts AS DATE) AS day, country, device_type,
          count(*) AS readings, round(avg(temperature), 2) AS avg_temperature,
          round(max(temperature), 2) AS max_temperature
FROM sdpx_lab_readings_valid
GROUP BY ALL;
```

Gold reads `valid`, so a ±999 can never reach an average. A materialized view: the daily numbers must cover all readings, also the late ones.

```docs
CREATE MATERIALIZED VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-materialized-view
```

## 🧰 Task 5: helpers, create, dry run, run

Run the helper cell (`make_pipeline`, `run_pipeline`, `find_pipeline`, `drop_pipeline`). Then create the pipeline from your folder, dry run until it passes, and run it. Out of time? Use `"lab_sensors_solution"`. The event log goes to `sdpx_lab_sensors_event_log`.

<!--HELPERS-->

```python todo
# TODO: create the pipeline "lab_sensors" from pipelines/lab_sensors, dry run, then run (⏳ 2 to 5 minutes each)
lab_sensors_id = make_pipeline("lab_sensors", ...)
```

```python solution
lab_sensors_id = make_pipeline("lab_sensors", "lab_sensors")          # or "lab_sensors_solution"
if run_pipeline(lab_sensors_id, validate_only=True) == "COMPLETED":
    run_pipeline(lab_sensors_id)
```

```sql run
-- Rows per region in each table: compare with your exploration numbers
SELECT coalesce(region, 'ALL')  AS region,
       count(*)                  AS checked,
       count_if(NOT is_quarantined) AS valid,
       count_if(is_quarantined)  AS quarantined
FROM sdpx_lab_readings_checked
GROUP BY ROLLUP(region) ORDER BY region;
```

Expected: `checked` per region equals `readings` of the exploration cell (about 3,000 each), `quarantined` equals `no_temperature + impossible_temperature`. Did your prediction hold?

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🧩 Task 6: prove that nothing is lost

Write two queries: (a) the row counts of bronze, valid and quarantine side by side with a TRUE/FALSE column `nothing_lost`; (b) the quarantine per region and reason. Then check that the join lost nothing either: no valid reading without a `device_type`.

```sql todo
-- TODO (a) bronze = valid + quarantine?  (b) quarantine by region and reason  (c) valid rows without device_type
```

```sql solution
-- (a) the promise of the pattern
SELECT b.n AS bronze, v.n AS valid, q.n AS quarantine, b.n = v.n + q.n AS nothing_lost
FROM (SELECT count(*) AS n FROM sdpx_lab_readings_bronze) AS b,
     (SELECT count(*) AS n FROM sdpx_lab_readings_valid) AS v,
     (SELECT count(*) AS n FROM sdpx_lab_readings_quarantine) AS q;

-- (b) why each row is in quarantine
SELECT region, quarantine_reason, count(*) AS readings
FROM sdpx_lab_readings_quarantine
GROUP BY ALL ORDER BY region, quarantine_reason;

-- (c) every valid reading found its device and site
SELECT count_if(device_type IS NULL) AS no_device, count_if(country IS NULL) AS no_site
FROM sdpx_lab_readings_valid;
```

Expected: `nothing_lost` **true**; only two reasons, `Missing temperature` and `Impossible temperature`, with the counts of your exploration cell; (c) 0 and 0. The pipeline page shows the same numbers per rule: `valid_temperature` failed exactly as many rows as the quarantine holds.

```docs
Expectation patterns: quarantine | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## 🧩 Task 7: a new US file

The US gateway delivers a new file. **Predict:** which flows will read rows in the next update, and how many? Then land it, run, and answer from the event log: rows written per flow in the **latest** update.

```python todo
# TODO: DA.land("iot_us"), run the pipeline, then query sdpx_lab_sensors_event_log:
#       flow_progress events of the latest update, max num_output_rows per flow_name
```

```python solution
DA.land("iot_us")
run_pipeline(lab_sensors_id)
display(spark.sql("""
  WITH latest AS (
    SELECT origin.update_id AS update_id FROM sdpx_lab_sensors_event_log
    WHERE event_type = 'flow_progress' ORDER BY timestamp DESC LIMIT 1)
  SELECT origin.flow_name,
         max(details:flow_progress.metrics.num_output_rows::bigint) AS rows_written
  FROM sdpx_lab_sensors_event_log
  WHERE event_type = 'flow_progress'
    AND origin.update_id = (SELECT update_id FROM latest)
  GROUP BY ALL ORDER BY origin.flow_name"""))
display(spark.sql("SELECT region, source_file, count(*) AS readings FROM sdpx_lab_readings_bronze GROUP BY ALL ORDER BY ALL"))
```

Expected: `sdpx_lab_us_flow` about **3,000** rows, `sdpx_lab_eu_flow` **0** or no row at all; `sdpx_lab_checked_flow` the same 3,000; valid and quarantine split them (about 98% and 2%). Flow names may show with catalog and schema in front. Bronze now has two US files and still one EU file.

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
Event log schema | https://docs.databricks.com/aws/en/ldp/monitor-event-log-schema
```

## 🧩 Task 8: think

Two changes come next quarter. What do you do, and does anything need a full refresh?

```viz compare
{"title": "Two changes, two answers",
 "items": [
  {"icon": "🌏", "title": "A third region (APAC, Parquet)", "color": "teal",
   "points": ["✅ add `CREATE FLOW sdpx_lab_apac_flow` into the same bronze", "✅ only the new flow reads its folder from the start", "✅ EU and US keep their checkpoints", "✅ rules, split and gold apply automatically"],
   "foot": "no full refresh"},
  {"icon": "🔧", "title": "Devices move to another site", "color": "amber",
   "points": ["⚠️ new readings join the new `devices` row", "❌ valid rows already written keep the old site", "⚠️ fix old rows: full refresh of `sdpx_lab_readings_valid` only", "✅ or join the dimension in the gold view instead"],
   "foot": "stream-static: no re-join"}
 ]}
```

```sql solution
-- 1. Third region: one more CREATE FLOW with a literal 'APAC' region, into sdpx_lab_readings_bronze.
--    A normal update starts the new flow from the beginning of its folder; the other flows read only new files.
--    With a UNION in one query instead, adding a source would mean a new checkpoint and a full reload.
-- 2. devices changes: the stream-static join used the devices table as it was when each row was written.
--    Old rows are not re-joined. To restate them, fully refresh only the valid table
--    (w.pipelines.start_update(id, full_refresh_selection=["sdpx_lab_readings_valid"])): it is rebuilt from checked.
--    If devices change often, join them in the gold materialized view, which is recomputed from current data.
```

> 🎯 **Exam tip:** a new source for an existing streaming table is a new **append flow**: the existing flows keep their checkpoints. **Renaming** a flow is different: the new name means a new checkpoint, and the flow reads its whole source again.

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
Flow examples | https://docs.databricks.com/aws/en/ldp/flow-examples
```

## ⚠️ Common mistakes

- ❌ `ON VIOLATION DROP ROW` on the checked table: bad rows vanish before the quarantine sees them.
- ❌ A flag without `coalesce(..., FALSE)`: a NULL flag drops the row from **both** tables, and bronze ≠ valid + quarantine.
- ❌ `FROM sdpx_lab_readings_checked` without `STREAM(...)` in a streaming table: the query is not a streaming source.
- ❌ `INNER JOIN devices`: a reading from an unregistered device disappears without a count.
- ❌ Forgetting `header => true` for the US CSV: the header line becomes a reading.

## 🧭 Cheat sheet

| Need | Code |
|---|---|
| A second source into a table | `CREATE FLOW f AS INSERT INTO t BY NAME SELECT ...` |
| Rules for metrics only | `CONSTRAINT r EXPECT (cond)` (no `ON VIOLATION`) |
| Quarantine flag | `NOT coalesce(rule1 AND rule2 AND rule3, FALSE)` |
| Split | `WHERE NOT is_quarantined` / `WHERE is_quarantined` |
| Enrich with a dimension | `FROM STREAM(t) LEFT JOIN dim ...` |
| Cluster a pipeline table | `CLUSTER BY (event_ts)` or `CLUSTER BY AUTO` |

## 🧹 Clean-up

This is the last lab. When you are done, delete the pipeline: its tables go with it.

```python
# Optional clean-up
# drop_pipeline("lab_sensors")
```
