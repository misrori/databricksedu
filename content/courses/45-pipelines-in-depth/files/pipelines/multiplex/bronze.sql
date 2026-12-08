-- ============================================================================
-- Multiplex bronze: ONE table for EVERY business event, whatever its shape.
-- The files look like messages from a Kafka topic: an envelope (key, topic, partition, offset, timestamp)
-- and a JSON payload in `value` whose fields depend on the topic.
--   ${source}/events/business_events/*.json
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdpx_events_bronze
  COMMENT 'Every business event once, payload kept as VARIANT'
  TBLPROPERTIES (
    'quality' = 'bronze',
    -- a message bus keeps messages for a few days only: a full refresh could not read them again,
    -- so a full refresh of the pipeline must leave this table alone
    'pipelines.reset.allowed' = 'false'
  )
AS SELECT
  `key`                            AS event_id,
  topic,
  `partition`,
  `offset`,
  CAST(`timestamp` AS TIMESTAMP)   AS event_ts,
  parse_json(value)                AS payload,       -- VARIANT: any JSON shape, queried with payload:field
  _metadata.file_name              AS source_file,
  current_timestamp()              AS ingested_at
FROM STREAM read_files('${source}/events/business_events', format => 'json');
