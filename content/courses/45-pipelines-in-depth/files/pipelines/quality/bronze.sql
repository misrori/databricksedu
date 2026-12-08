-- ============================================================================
-- Resilient bronze: never lose a row, never stop on a surprise.
--   ${source}/sales/orders/*.csv
-- 1. inferColumnTypes => false   every column is a STRING: '12,5' or 'two' cannot break the read
-- 2. schemaHints                 columns we KNOW are coming (order_status, shipping_cost) exist from day one
-- 3. schemaEvolutionMode rescue  columns nobody announced land in _rescued_data, the stream never fails
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdpx_sales_bronze
  COMMENT 'Raw sales rows, all STRING, plus _rescued_data for unexpected columns'
  TBLPROPERTIES ('quality' = 'bronze')
AS SELECT
  *,
  _metadata.file_name AS source_file
FROM STREAM read_files(
  '${source}/sales/orders',
  format              => 'csv',
  header              => true,
  inferColumnTypes    => false,
  schemaHints         => 'order_status STRING, shipping_cost STRING',
  schemaEvolutionMode => 'rescue'
);

-- Typed, but not judged yet: TRY_CAST turns what does not parse into NULL instead of failing.
CREATE OR REFRESH STREAMING TABLE sdpx_sales_typed
  COMMENT 'Sales with real types; no rules yet'
AS SELECT
  order_id,
  TRY_CAST(order_ts      AS TIMESTAMP) AS order_ts,
  TRY_CAST(order_date    AS DATE)      AS order_date,
  customer_id,
  region, country, city, sku, category,
  TRY_CAST(qty           AS INT)       AS qty,
  qty                                  AS qty_raw,       -- keep the original text for the quarantine
  TRY_CAST(unit_price    AS DOUBLE)    AS unit_price,
  TRY_CAST(discount_pct  AS DOUBLE)    AS discount_pct,
  TRY_CAST(total_amount  AS DOUBLE)    AS total_amount,
  order_status,
  TRY_CAST(shipping_cost AS DOUBLE)    AS shipping_cost,
  _rescued_data,
  source_file
FROM STREAM(sdpx_sales_bronze);
