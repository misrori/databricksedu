-- ============================================================================
-- Fan out: one streaming table per event type, each reading the multiplex bronze as a stream.
-- Each table extracts and types only the fields of its own event type.
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdpx_marketing_events (
  CONSTRAINT has_campaign  EXPECT (campaign_id IS NOT NULL)            ON VIOLATION DROP ROW,
  CONSTRAINT clicks_le_imp EXPECT (clicks <= impressions)
)
COMMENT 'Campaign statistics from the marketing topic'
AS SELECT
  event_id,
  event_ts,
  payload:campaign_id::STRING    AS campaign_id,
  payload:channel::STRING        AS channel,
  payload:impressions::BIGINT    AS impressions,
  payload:clicks::BIGINT         AS clicks,
  payload:conversions::BIGINT    AS conversions,
  payload:spend_usd::DOUBLE      AS spend_usd
FROM STREAM(sdpx_events_bronze)
WHERE topic = 'marketing';

CREATE OR REFRESH STREAMING TABLE sdpx_logistics_events (
  CONSTRAINT has_warehouse EXPECT (warehouse_id IS NOT NULL)           ON VIOLATION DROP ROW
)
COMMENT 'Shipments dispatched, from the logistics topic'
AS SELECT
  event_id,
  event_ts,
  payload:warehouse_id::STRING        AS warehouse_id,
  payload:carrier::STRING             AS carrier,
  payload:batch_id::STRING            AS batch_id,
  payload:num_packages::INT           AS num_packages,
  payload:destination_region::STRING  AS destination_region
FROM STREAM(sdpx_events_bronze)
WHERE topic = 'logistics';

CREATE OR REFRESH STREAMING TABLE sdpx_store_events
COMMENT 'Store openings and closings, from the store_ops topic'
AS SELECT
  event_id,
  event_ts,
  payload:event_type::STRING   AS event_type,
  payload:store_id::STRING     AS store_id,
  payload:city::STRING         AS city,
  payload:region::STRING       AS region,
  payload:employee_id::STRING  AS employee_id
FROM STREAM(sdpx_events_bronze)
WHERE topic = 'store_ops';

-- Everything no table above claims. Without it, a new topic would vanish without a trace.
CREATE OR REFRESH STREAMING TABLE sdpx_unrouted_events
COMMENT 'Events of topics no fan-out table handles yet: watch this table'
AS SELECT event_id, topic, event_ts, payload
FROM STREAM(sdpx_events_bronze)
WHERE topic IS NULL OR topic NOT IN ('marketing', 'logistics', 'store_ops');
