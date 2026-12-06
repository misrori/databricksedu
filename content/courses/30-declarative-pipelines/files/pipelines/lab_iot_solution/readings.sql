-- ============================================================================
-- LAB SOLUTION: the sensor pipeline.
-- ============================================================================

-- Task 1: bronze, a streaming table: each file is read once.
CREATE OR REFRESH STREAMING TABLE sdp_lab_readings_bronze
AS SELECT
  *,
  _metadata.file_name AS source_file
FROM STREAM read_files('${source}/iot/readings', format => 'json');

-- Task 2: small reference data that is replaced, not appended: materialized views.
CREATE OR REFRESH MATERIALIZED VIEW sdp_lab_devices
AS SELECT device_id, site_id, device_type, model
FROM read_files('${source}/iot/devices', format => 'json');

CREATE OR REFRESH MATERIALIZED VIEW sdp_lab_sites
AS SELECT site_id, site_name, country
FROM read_files('${source}/iot/sites', format => 'json');

-- Task 3: silver with three rules.
CREATE OR REFRESH STREAMING TABLE sdp_lab_readings_silver (
  CONSTRAINT valid_temperature EXPECT (temperature IS NOT NULL AND temperature BETWEEN -60 AND 60) ON VIOLATION DROP ROW,
  CONSTRAINT valid_status      EXPECT (status IN ('OK', 'WARN', 'ERROR')),
  CONSTRAINT valid_device      EXPECT (device_id IS NOT NULL) ON VIOLATION FAIL UPDATE
)
AS SELECT
  reading_id,
  device_id,
  CAST(event_ts AS TIMESTAMP)  AS event_ts,
  CAST(ingest_ts AS TIMESTAMP) AS ingest_ts,
  temperature,
  humidity,
  battery,
  status
FROM STREAM(sdp_lab_readings_bronze);

-- Task 4: gold, a materialized view (an aggregation over all rows).
CREATE OR REFRESH MATERIALIZED VIEW sdp_lab_temp_by_type
AS SELECT
  d.device_type,
  count(*)                     AS readings,
  round(avg(r.temperature), 2) AS avg_temperature
FROM sdp_lab_readings_silver AS r
JOIN sdp_lab_devices AS d ON r.device_id = d.device_id
GROUP BY d.device_type;
