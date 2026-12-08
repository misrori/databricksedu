-- ============================================================================
-- LAB SOLUTION: the payments team gets its own table, a daily report and an export.
-- Files: ${source}/events/business_events/*.json  (envelope: key, topic, partition, offset, timestamp, value)
-- ============================================================================

-- Task 1: a multiplex bronze for every event, payload as VARIANT, protected from full refresh.
CREATE OR REFRESH STREAMING TABLE sdpx_lab_events_bronze
  TBLPROPERTIES ('pipelines.reset.allowed' = 'false')
AS SELECT
  `key`                          AS event_id,
  topic,
  CAST(`timestamp` AS TIMESTAMP) AS event_ts,
  parse_json(value)              AS payload,
  _metadata.file_name            AS source_file
FROM STREAM read_files('${source}/events/business_events', format => 'json');

-- Task 2: fan out the payments topic, with two rules.
CREATE OR REFRESH STREAMING TABLE sdpx_lab_payments (
  CONSTRAINT positive_amount EXPECT (amount_eur > 0)                            ON VIOLATION DROP ROW,
  CONSTRAINT known_method    EXPECT (method IN ('card', 'transfer', 'wallet'))
)
AS SELECT
  event_id,
  event_ts,
  payload:payment_id::STRING  AS payment_id,
  payload:method::STRING      AS method,
  payload:amount_eur::DOUBLE  AS amount_eur,
  payload:currency::STRING    AS currency
FROM STREAM(sdpx_lab_events_bronze)
WHERE topic = 'payments';

-- Task 3: a daily report per payment method.
CREATE OR REFRESH MATERIALIZED VIEW sdpx_lab_payments_daily
AS SELECT
  CAST(event_ts AS DATE)    AS day,
  method,
  count(*)                  AS payments,
  round(sum(amount_eur), 2) AS amount_eur
FROM sdpx_lab_payments
GROUP BY ALL;
