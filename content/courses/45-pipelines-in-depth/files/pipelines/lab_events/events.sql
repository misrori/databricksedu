-- ============================================================================
-- LAB: the payments team gets its own table, a daily report and an export.
-- Fill in every <FILL_IN>, then Dry run, then Run. Solution: pipelines/lab_events_solution/
-- Files: ${source}/events/business_events/*.json  (envelope: key, topic, partition, offset, timestamp, value)
-- Name every dataset with the prefix sdpx_lab_ (the checks in the notebook use these names).
-- ============================================================================

-- Task 1: a multiplex bronze for every event.
--   * keep the payload as VARIANT (one function turns a JSON string into a VARIANT)
--   * a message bus forgets old messages: protect this table from a full refresh
CREATE OR REFRESH STREAMING TABLE sdpx_lab_events_bronze
  TBLPROPERTIES (<FILL_IN>)
AS SELECT
  `key`                          AS event_id,
  topic,
  CAST(`timestamp` AS TIMESTAMP) AS event_ts,
  <FILL_IN>(value)               AS payload,
  _metadata.file_name            AS source_file
FROM STREAM read_files('${source}/events/business_events', format => 'json');

-- Task 2: fan out the payments topic. Payload fields: payment_id, method, amount_eur, currency.
--   positive_amount : amount_eur > 0                       -> drop the row
--   known_method    : method is card, transfer or wallet   -> warn only
CREATE OR REFRESH STREAMING TABLE sdpx_lab_payments (
  CONSTRAINT positive_amount EXPECT (<FILL_IN>) ON VIOLATION <FILL_IN>,
  CONSTRAINT known_method    EXPECT (<FILL_IN>)
)
AS SELECT
  event_id,
  event_ts,
  <FILL_IN>                   AS payment_id,
  <FILL_IN>                   AS method,
  <FILL_IN>                   AS amount_eur,
  <FILL_IN>                   AS currency
FROM STREAM(sdpx_lab_events_bronze)
WHERE <FILL_IN>;

-- Task 3: a daily report per payment method: day, method, payments (count), amount_eur (sum, 2 decimals).
--   Pick the dataset type: the report must always show the totals over ALL payments.
CREATE OR REFRESH <FILL_IN> sdpx_lab_payments_daily
AS SELECT
  <FILL_IN>
FROM sdpx_lab_payments
GROUP BY ALL;
