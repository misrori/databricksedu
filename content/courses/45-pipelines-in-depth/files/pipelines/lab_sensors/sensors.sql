-- ============================================================================
-- CAPSTONE LAB: sensor readings from two regions, one pipeline.
-- Fill in every <FILL_IN>, then Dry run, then Run. Solution: pipelines/lab_sensors_solution/
--   ${source}/iot_eu/readings/*.json   Europe: JSON lines
--   ${source}/iot_us/readings/*.csv    United States: CSV with a header
--   devices, sites                     Delta tables of the course schema (not part of the pipeline)
-- Columns of a reading: reading_id, device_id, event_ts, ingest_ts, temperature, humidity, battery, status
-- Name every dataset with the prefix sdpx_lab_ (the checks in the notebook use these names).
-- ============================================================================

-- Task 1: one bronze table, two flows. All STRING; a literal column says which region sent the row.
CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_bronze (
  region STRING, reading_id STRING, device_id STRING, event_ts STRING,
  temperature STRING, humidity STRING, battery STRING, status STRING, source_file STRING
);

-- The Europe flow is complete: use it as the model.
CREATE FLOW sdpx_lab_eu_flow
AS INSERT INTO sdpx_lab_readings_bronze BY NAME
SELECT 'EU' AS region,
       CAST(reading_id AS STRING) AS reading_id, CAST(device_id AS STRING) AS device_id,
       CAST(event_ts AS STRING) AS event_ts, CAST(temperature AS STRING) AS temperature,
       CAST(humidity AS STRING) AS humidity, CAST(battery AS STRING) AS battery,
       CAST(status AS STRING) AS status, _metadata.file_name AS source_file
FROM STREAM read_files('${source}/iot_eu/readings', format => 'json');

-- Write the US flow: name it sdpx_lab_us_flow, region 'US', CSV files with a header.
<FILL_IN>

-- Task 2: every reading typed and judged once: warn-only rules + the inverse-logic flag.
--   has_device        : device_id is present
--   valid_temperature : temperature is present AND between -60 and 60
--   valid_humidity    : humidity is missing OR between 0 and 100
CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_checked (
  region STRING, reading_id BIGINT, device_id BIGINT, event_ts TIMESTAMP,
  temperature DOUBLE, humidity DOUBLE, battery DOUBLE, status STRING, source_file STRING,
  is_quarantined BOOLEAN, quarantine_reason STRING,
  CONSTRAINT has_device        EXPECT (<FILL_IN>),
  CONSTRAINT valid_temperature EXPECT (<FILL_IN>),
  CONSTRAINT valid_humidity    EXPECT (<FILL_IN>)
);

CREATE FLOW sdpx_lab_checked_flow
AS INSERT INTO sdpx_lab_readings_checked BY NAME
SELECT *,
  -- quarantined = NOT (all three rules). Make sure a NULL result counts as quarantined.
  <FILL_IN> AS is_quarantined,
  nullif(concat_ws('; ',
    CASE WHEN device_id IS NULL THEN 'Missing device_id' END,
    CASE WHEN temperature IS NULL THEN 'Missing temperature'
         WHEN temperature NOT BETWEEN -60 AND 60 THEN 'Impossible temperature' END,
    CASE WHEN humidity NOT BETWEEN 0 AND 100 THEN 'Invalid humidity' END), '') AS quarantine_reason
FROM (
  SELECT region,
         TRY_CAST(reading_id AS BIGINT) AS reading_id, TRY_CAST(device_id AS BIGINT) AS device_id,
         TRY_CAST(event_ts AS TIMESTAMP) AS event_ts, TRY_CAST(temperature AS DOUBLE) AS temperature,
         TRY_CAST(humidity AS DOUBLE) AS humidity, TRY_CAST(battery AS DOUBLE) AS battery,
         status, source_file
  FROM STREAM(sdpx_lab_readings_bronze)
);

-- Task 3: valid readings, enriched with the device (device_type) and its site (site_name, country),
--         clustered by event_ts; and the quarantine (all columns).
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

-- Task 4: gold. Daily temperature per country and device type:
--   day, country, device_type, readings, avg_temperature (2 decimals), max_temperature (2 decimals)
CREATE OR REFRESH MATERIALIZED VIEW sdpx_lab_daily_temperature
AS <FILL_IN>;
