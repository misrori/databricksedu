-- ============================================================================
-- LAB: a sensor pipeline. Fill in every <FILL_IN>, then Dry run, then Run.
-- Files: ${source}/iot/readings/*.json   (one JSON object per line)
--        ${source}/iot/devices/devices.json, ${source}/iot/sites/sites.json
-- Name every dataset with the prefix sdp_lab_ (the checks in the notebook use these names).
-- ============================================================================

-- Task 1: bronze. Read every new readings file exactly once, keep all columns,
--         and add the file name as source_file.
CREATE OR REFRESH <FILL_IN> sdp_lab_readings_bronze
AS SELECT
  *,
  _metadata.file_name AS source_file
FROM <FILL_IN> read_files('${source}/iot/readings', format => 'json');

-- Task 2: reference data. devices and sites are small files that are replaced, not appended.
CREATE OR REFRESH <FILL_IN> sdp_lab_devices
AS SELECT device_id, site_id, device_type, model
FROM read_files('${source}/iot/devices', format => 'json');

CREATE OR REFRESH <FILL_IN> sdp_lab_sites
AS SELECT site_id, site_name, country
FROM read_files('${source}/iot/sites', format => 'json');

-- Task 3: silver. Typed readings with three rules:
--   valid_temperature : temperature is present and between -60 and 60 -> drop the row
--   valid_status      : status is one of OK, WARN, ERROR             -> warn only
--   valid_device      : device_id is present                         -> fail the update
CREATE OR REFRESH STREAMING TABLE sdp_lab_readings_silver (
  CONSTRAINT valid_temperature EXPECT (<FILL_IN>) ON VIOLATION <FILL_IN>,
  CONSTRAINT valid_status      EXPECT (<FILL_IN>),
  CONSTRAINT valid_device      EXPECT (<FILL_IN>) ON VIOLATION <FILL_IN>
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
FROM <FILL_IN>;

-- Task 4: gold. Readings and average temperature per device type.
--         Join silver to sdp_lab_devices. Columns: device_type, readings, avg_temperature (rounded to 2).
CREATE OR REFRESH <FILL_IN> sdp_lab_temp_by_type
AS SELECT
  <FILL_IN>
FROM sdp_lab_readings_silver AS r
JOIN sdp_lab_devices AS d ON r.device_id = d.device_id
GROUP BY d.device_type;
