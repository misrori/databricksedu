-- ============================================================================
-- SILVER: typed, cleaned orders of all sources (in the silver schema).
-- Three quality rules with DROP ROW: a bad row is left out of silver and COUNTED in the event log.
-- It stays in bronze, so nothing is lost.
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE ${silver}.orders_silver (
  channel      STRING,
  order_id     BIGINT,
  order_ts     TIMESTAMP,
  order_date   DATE,
  customer_id  BIGINT,
  product      STRING,
  quantity     INT,
  unit_price   DOUBLE,
  amount       DOUBLE,
  source_file  STRING,
  CONSTRAINT valid_quantity  EXPECT (quantity IS NOT NULL AND quantity > 0)     ON VIOLATION DROP ROW,
  CONSTRAINT valid_price     EXPECT (unit_price IS NOT NULL AND unit_price > 0) ON VIOLATION DROP ROW,
  CONSTRAINT product_present EXPECT (product IS NOT NULL)                       ON VIOLATION DROP ROW
)
COMMENT 'Clean orders of all channels'
AS SELECT
  channel,
  TRY_CAST(order_id AS BIGINT)                   AS order_id,
  TRY_CAST(order_ts AS TIMESTAMP)                AS order_ts,
  CAST(TRY_CAST(order_ts AS TIMESTAMP) AS DATE)  AS order_date,
  TRY_CAST(customer_id AS BIGINT)                AS customer_id,
  NULLIF(trim(product), '')                      AS product,
  TRY_CAST(quantity AS INT)                      AS quantity,
  TRY_CAST(unit_price AS DOUBLE)                 AS unit_price,
  round(TRY_CAST(quantity AS INT) * TRY_CAST(unit_price AS DOUBLE), 2) AS amount,
  source_file
FROM STREAM(${bronze}.orders_bronze);
