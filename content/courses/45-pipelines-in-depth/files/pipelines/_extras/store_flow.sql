-- ============================================================================
-- A NEW SOURCE, added later: the physical stores.
-- Copy this file into pipelines/multi_flow/ and run an ordinary update.
-- The web and app flows keep their checkpoints: they read nothing again.
-- Only this new flow starts, and it reads every store file once.
-- ============================================================================

CREATE FLOW sdpx_store_orders_flow
AS INSERT INTO sdpx_orders_bronze BY NAME
SELECT
  'store'                       AS channel,
  CAST(order_id    AS STRING)   AS order_id,
  CAST(order_date  AS STRING)   AS order_date,
  CAST(customer_id AS STRING)   AS customer_id,
  CAST(product_id  AS STRING)   AS product_id,
  CAST(quantity    AS STRING)   AS quantity,
  CAST(discount    AS STRING)   AS discount,
  CAST(status      AS STRING)   AS status,
  _metadata.file_name           AS source_file,
  current_timestamp()           AS ingested_at
FROM STREAM read_files('${source}/shop_store/fact_orders', format => 'csv', header => true);
