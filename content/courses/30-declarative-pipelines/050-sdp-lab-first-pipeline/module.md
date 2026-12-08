---
title: "Lab: build a sensor pipeline"
summary: Write a pipeline yourself. Ingest sensor readings into a bronze streaming table, add reference data as materialized views, clean the readings with three expectations, aggregate them in gold, then run it twice and prove that the second run read only the new file.
icon: 📡
level: Intermediate
minutes: 28
group: Building pipelines
kind: lab
tags: [Declarative Pipelines, Lab, Streaming tables, Materialized views, Expectations]
---
# Lab: build a sensor pipeline

> A factory sends temperature readings from 200 devices on 12 sites. Some readings are broken: no temperature, or an impossible 999 degrees. Build the pipeline that turns the raw files into clean readings and a summary per device type.

**The one idea to remember:** you only write the datasets. Pick the right type for each, put the rules on silver, and let the pipeline do the rest.

## 🗂️ The data and the starter file

The setup cell at the top of this notebook wrote these files into the course volume:

| Path | What |
|---|---|
| `iot/readings/part_0001.json` | 4,999 readings: `reading_id`, `device_id`, `event_ts`, `ingest_ts`, `temperature`, `humidity`, `battery`, `status` |
| `iot/devices/devices.json` | 200 devices: `device_id`, `site_id`, `device_type`, `model`, ... |
| `iot/sites/sites.json` | 12 sites: `site_id`, `site_name`, `country`, ... |

Your file is `pipelines/lab_iot/readings.sql`, next to this notebook. Open it in a new browser tab. It has the structure; you fill in every `<FILL_IN>`. A complete solution is in `pipelines/lab_iot_solution/readings.sql`: look only when stuck.

```python run
# Look at the raw readings before you write the pipeline
display(spark.sql(f"""
  SELECT count(*) AS readings,
         count_if(temperature IS NULL) AS no_temperature,
         count_if(abs(temperature) > 60) AS impossible_temperature,
         count(DISTINCT device_id) AS devices
  FROM read_files('{VOLUME_PATH}/iot/readings', format => 'json')"""))
```

Write down the numbers. Before you build anything: how many rows do you expect in silver?

```docs
Load data in pipelines | https://docs.databricks.com/aws/en/ldp/load
read_files function | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🧩 Task 1: bronze

Make `sdp_lab_readings_bronze` read every new readings file **exactly once**. Two `<FILL_IN>`s: the dataset type and the keyword that makes the source a stream.

```sql
CREATE OR REFRESH <FILL_IN> sdp_lab_readings_bronze
AS SELECT *, _metadata.file_name AS source_file
FROM <FILL_IN> read_files('${source}/iot/readings', format => 'json');
```

```sql solution
CREATE OR REFRESH STREAMING TABLE sdp_lab_readings_bronze
AS SELECT *, _metadata.file_name AS source_file
FROM STREAM read_files('${source}/iot/readings', format => 'json');
```

```docs
CREATE STREAMING TABLE (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-streaming-table
```

## 🧩 Task 2: reference data

`devices.json` and `sites.json` are small lists that are **replaced**, not appended. Choose the dataset type for `sdp_lab_devices` and `sdp_lab_sites`.

```sql solution
CREATE OR REFRESH MATERIALIZED VIEW sdp_lab_devices
AS SELECT device_id, site_id, device_type, model
FROM read_files('${source}/iot/devices', format => 'json');

CREATE OR REFRESH MATERIALIZED VIEW sdp_lab_sites
AS SELECT site_id, site_name, country
FROM read_files('${source}/iot/sites', format => 'json');
```

```docs
CREATE MATERIALIZED VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-materialized-view
```

## 🧩 Task 3: silver with three rules

Fill in the three constraints and the source of `sdp_lab_readings_silver`:

- `valid_temperature`: temperature is present and between -60 and 60 → **drop** the row
- `valid_status`: status is one of `OK`, `WARN`, `ERROR` → **warn** only
- `valid_device`: `device_id` is present → **fail** the update

Write each condition so it is TRUE or FALSE, never NULL: test `IS NOT NULL` first.

```sql solution
CREATE OR REFRESH STREAMING TABLE sdp_lab_readings_silver (
  CONSTRAINT valid_temperature EXPECT (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60) ON VIOLATION DROP ROW,
  CONSTRAINT valid_status      EXPECT (status IN ('OK', 'WARN', 'ERROR')),
  CONSTRAINT valid_device      EXPECT (device_id IS NOT NULL) ON VIOLATION FAIL UPDATE
)
AS SELECT reading_id, device_id,
  CAST(event_ts AS TIMESTAMP) AS event_ts, CAST(ingest_ts AS TIMESTAMP) AS ingest_ts,
  temperature, humidity, battery, status
FROM STREAM(sdp_lab_readings_bronze);
```

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 🧩 Task 4: gold

`sdp_lab_temp_by_type`: one row per `device_type` with `readings` (count) and `avg_temperature` (rounded to 2 decimals). Join silver to `sdp_lab_devices`. Which dataset type fits an aggregate?

```sql solution
CREATE OR REFRESH MATERIALIZED VIEW sdp_lab_temp_by_type
AS SELECT d.device_type, count(*) AS readings, round(avg(r.temperature), 2) AS avg_temperature
FROM sdp_lab_readings_silver AS r
JOIN sdp_lab_devices AS d ON r.device_id = d.device_id
GROUP BY d.device_type;
```

```docs
Materialized views | https://docs.databricks.com/aws/en/ldp/concepts/materialized-views
```

## 🧩 Task 5: create, dry run, run

Run the helper cell, then create the pipeline from your folder and dry run it. Fix errors in the file and dry run again until it passes. If you are out of time, change `"lab_iot"` to `"lab_iot_solution"` in the folder argument.

<!--HELPERS-->

```python todo
# TODO: create the pipeline "lab_iot" from the folder pipelines/lab_iot, then dry run it.
#       When the dry run is COMPLETED, run a real update. (⏳ 2 to 5 minutes each)
lab_id = make_pipeline("lab_iot", ...)
```

```python solution
lab_id = make_pipeline("lab_iot", "lab_iot")          # or "lab_iot_solution"
if run_pipeline(lab_id, validate_only=True) == "COMPLETED":
    run_pipeline(lab_id)
```

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🧩 Task 6: check the results

Write one query that returns the row count of bronze and silver side by side, and look at the gold table.

```sql todo
-- TODO: row counts of sdp_lab_readings_bronze and sdp_lab_readings_silver, then the gold table
```

```sql solution
SELECT (SELECT count(*) FROM sdp_lab_readings_bronze) AS bronze_rows,
       (SELECT count(*) FROM sdp_lab_readings_silver) AS silver_rows;

SELECT * FROM sdp_lab_temp_by_type ORDER BY device_type;
```

Expected: bronze **4,999**, silver **4,906** (41 readings without temperature and 52 impossible ones dropped). Gold: air_quality 981 readings at about 23.05 °C, freezer 1,667 at about -17.94 °C, thermostat 2,258 at about 21.07 °C. The `WARN` and `ERROR` statuses are valid values, so `valid_status` warns about nothing.

## 🧩 Task 7: predict, then run again

The gateway delivers the next file. **Predict** before you run: how many rows will the bronze update read? Will the gold table be rebuilt from all readings or only from the new ones?

```python todo
# TODO: land a new readings file with DA.land("iot"), run the pipeline, and show how many bronze rows each file produced
```

```python solution
DA.land("iot")
run_pipeline(lab_id)
display(spark.sql("SELECT source_file, count(*) AS row_count FROM sdp_lab_readings_bronze GROUP BY ALL ORDER BY source_file"))
display(spark.sql("SELECT * FROM sdp_lab_temp_by_type ORDER BY device_type"))
```

Bronze read only the new file (about 5,000 rows); the counts of the first file did not change. Gold is a materialized view: its numbers now cover **all** clean readings of both files.

```docs
How do pipelines refresh? | https://docs.databricks.com/aws/en/ldp/concepts/refresh
```

## 🧹 Clean-up

Keep the pipeline: the data quality lab extends it. When you are done with the course, the last lesson deletes all course pipelines.

```python
# Optional clean-up: deleting a pipeline also drops the tables it created
# w.pipelines.delete(find_pipeline("lab_iot"))
```
