-- ============================================================================
-- CAPSTONE SOLUTION: sensor readings from two regions, one pipeline.
--   ${source}/iot_eu/readings/*.json   Europe: JSON lines
--   ${source}/iot_us/readings/*.csv    United States: CSV with a header
--   devices, sites                     Delta tables of the course schema (not part of the pipeline)
-- Columns of a reading: reading_id, device_id, event_ts, ingest_ts, temperature, humidity, battery, status
-- ============================================================================

-- Task 1: one bronze table, two flows. All STRING; a literal column says which region sent the row.
CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_bronze (
  region STRING, reading_id STRING, device_id STRING, event_ts STRING,
  temperature STRING, humidity STRING, battery STRING, status STRING, source_file STRING
);

CREATE FLOW sdpx_lab_eu_flow
AS INSERT INTO sdpx_lab_readings_bronze BY NAME
SELECT 'EU' AS region,
       CAST(reading_id AS STRING) AS reading_id, CAST(device_id AS STRING) AS device_id,
       CAST(event_ts AS STRING) AS event_ts, CAST(temperature AS STRING) AS temperature,
       CAST(humidity AS STRING) AS humidity, CAST(battery AS STRING) AS battery,
       CAST(status AS STRING) AS status, _metadata.file_name AS source_file
FROM STREAM read_files('${source}/iot_eu/readings', format => 'json');

CREATE FLOW sdpx_lab_us_flow
AS INSERT INTO sdpx_lab_readings_bronze BY NAME
SELECT 'US' AS region,
       CAST(reading_id AS STRING) AS reading_id, CAST(device_id AS STRING) AS device_id,
       CAST(event_ts AS STRING) AS event_ts, CAST(temperature AS STRING) AS temperature,
       CAST(humidity AS STRING) AS humidity, CAST(battery AS STRING) AS battery,
       CAST(status AS STRING) AS status, _metadata.file_name AS source_file
FROM STREAM read_files('${source}/iot_us/readings', format => 'csv', header => true);

-- Task 2: every reading typed and judged once: warn-only rules + the inverse-logic flag.
CREATE OR REFRESH STREAMING TABLE sdpx_lab_readings_checked (
  region STRING, reading_id BIGINT, device_id BIGINT, event_ts TIMESTAMP,
  temperature DOUBLE, humidity DOUBLE, battery DOUBLE, status STRING, source_file STRING,
  is_quarantined BOOLEAN, quarantine_reason STRING,
  CONSTRAINT has_device        EXPECT (device_id IS NOT NULL),
  CONSTRAINT valid_temperature EXPECT (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60),
  CONSTRAINT valid_humidity    EXPECT (humidity IS NULL OR humidity BETWEEN 0 AND 100)
);

CREATE FLOW sdpx_lab_checked_flow
AS INSERT INTO sdpx_lab_readings_checked BY NAME
SELECT *,
  NOT coalesce(device_id IS NOT NULL
               AND (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60)
               AND (humidity IS NULL OR humidity BETWEEN 0 AND 100), FALSE) AS is_quarantined,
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

-- Task 3: valid readings, enriched with the device and its site (stream-static join),
--         and the quarantine with the reasons.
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

-- Task 4: gold. Daily temperature per country and device type.
CREATE OR REFRESH MATERIALIZED VIEW sdpx_lab_daily_temperature
AS SELECT CAST(event_ts AS DATE) AS day, country, device_type,
          count(*) AS readings, round(avg(temperature), 2) AS avg_temperature,
          round(max(temperature), 2) AS max_temperature
FROM sdpx_lab_readings_valid
GROUP BY ALL;
