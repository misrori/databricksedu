-- ============================================================================
-- Bronze: ONE streaming table, filled by SEVERAL flows (the multi-flow pattern).
-- Each sales channel delivers its own files in its own folder and format:
--   ${source}/shop_web/fact_orders/*.csv    the web shop      (CSV with a header)
--   ${source}/shop_app/fact_orders/*.json   the mobile app    (JSON lines)
-- A third channel (the stores) joins later: see pipelines/_extras/store_flow.sql.
-- ============================================================================

-- 1. The target. No AS SELECT: the table only declares its columns; the flows below fill it.
--    Everything is a STRING in bronze: the channels may disagree on types, bronze must never reject a row.
CREATE OR REFRESH STREAMING TABLE sdpx_orders_bronze (
  channel      STRING  COMMENT 'which flow wrote the row: web, app, store',
  order_id     STRING,
  order_date   STRING,
  customer_id  STRING,
  product_id   STRING,
  quantity     STRING,
  discount     STRING,
  status       STRING,
  source_file  STRING,
  ingested_at  TIMESTAMP
)
COMMENT 'Raw orders of every sales channel, one append flow per channel'
TBLPROPERTIES ('quality' = 'bronze');

-- 2. One flow per source. The flow NAME is its identity: it names the checkpoint that remembers
--    which files this flow has read. Rename a flow and it starts again from the first file.
CREATE FLOW sdpx_web_orders_flow
AS INSERT INTO sdpx_orders_bronze BY NAME
SELECT
  'web'                         AS channel,
  CAST(order_id    AS STRING)   AS order_id,
  CAST(order_date  AS STRING)   AS order_date,
  CAST(customer_id AS STRING)   AS customer_id,
  CAST(product_id  AS STRING)   AS product_id,
  CAST(quantity    AS STRING)   AS quantity,
  CAST(discount    AS STRING)   AS discount,
  CAST(status      AS STRING)   AS status,
  _metadata.file_name           AS source_file,
  current_timestamp()           AS ingested_at
FROM STREAM read_files('${source}/shop_web/fact_orders', format => 'csv', header => true);

CREATE FLOW sdpx_app_orders_flow
AS INSERT INTO sdpx_orders_bronze BY NAME
SELECT
  'app'                         AS channel,
  CAST(order_id    AS STRING)   AS order_id,
  CAST(order_date  AS STRING)   AS order_date,
  CAST(customer_id AS STRING)   AS customer_id,
  CAST(product_id  AS STRING)   AS product_id,
  CAST(quantity    AS STRING)   AS quantity,
  CAST(discount    AS STRING)   AS discount,
  CAST(status      AS STRING)   AS status,
  _metadata.file_name           AS source_file,
  current_timestamp()           AS ingested_at
FROM STREAM read_files('${source}/shop_app/fact_orders', format => 'json');
