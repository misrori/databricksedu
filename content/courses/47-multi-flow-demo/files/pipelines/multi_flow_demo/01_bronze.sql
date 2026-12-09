-- ============================================================================
-- BRONZE: one streaming table, three flows (one per source).
--   ${landing}/web/    web shop orders     JSON lines
--   ${landing}/app/    mobile app orders   JSON lines
--   ${landing}/store/  store till exports  CSV with a header
-- Every column is a STRING here: bronze keeps what the sources send.
-- ============================================================================

-- 1. The target. No AS SELECT: the table declares its columns and ONE rule; the flows below fill it.
--    The rule is checked for every row of every flow. FAIL UPDATE = stop this flow, write nothing.
CREATE OR REFRESH STREAMING TABLE ${bronze}.orders_bronze (
  channel      STRING  COMMENT 'which flow wrote the row: web, app or store',
  order_id     STRING,
  order_ts     STRING,
  customer_id  STRING,
  product      STRING,
  quantity     STRING,
  unit_price   STRING,
  source_file  STRING,
  ingested_at  TIMESTAMP,
  CONSTRAINT order_id_present EXPECT (order_id IS NOT NULL) ON VIOLATION FAIL UPDATE
)
COMMENT 'Raw orders of all three sources, one append flow per source';

-- 2. One flow per source. The flow NAME is its identity: each flow has its own checkpoint,
--    which remembers which files this flow has already read.
CREATE FLOW web_flow
AS INSERT INTO ${bronze}.orders_bronze BY NAME
SELECT 'web' AS channel, order_id, order_ts, customer_id, product, quantity, unit_price,
       _metadata.file_name AS source_file, current_timestamp() AS ingested_at
FROM STREAM read_files('${landing}/web', format => 'json',
  schema => 'order_id STRING, order_ts STRING, customer_id STRING, product STRING, quantity STRING, unit_price STRING');

CREATE FLOW app_flow
AS INSERT INTO ${bronze}.orders_bronze BY NAME
SELECT 'app' AS channel, order_id, order_ts, customer_id, product, quantity, unit_price,
       _metadata.file_name AS source_file, current_timestamp() AS ingested_at
FROM STREAM read_files('${landing}/app', format => 'json',
  schema => 'order_id STRING, order_ts STRING, customer_id STRING, product STRING, quantity STRING, unit_price STRING');

CREATE FLOW store_flow
AS INSERT INTO ${bronze}.orders_bronze BY NAME
SELECT 'store' AS channel, order_id, order_ts, customer_id, product, quantity, unit_price,
       _metadata.file_name AS source_file, current_timestamp() AS ingested_at
FROM STREAM read_files('${landing}/store', format => 'csv', header => true,
  schema => 'order_id STRING, order_ts STRING, customer_id STRING, product STRING, quantity STRING, unit_price STRING');
