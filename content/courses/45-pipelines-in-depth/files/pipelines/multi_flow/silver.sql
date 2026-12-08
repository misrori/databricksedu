-- ============================================================================
-- Silver: typed orders of all channels, with rules and liquid clustering.
-- A fixed column list: a new column in one channel's files cannot change silver by accident.
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdpx_orders_silver (
  channel      STRING,
  order_id     BIGINT,
  order_date   DATE,
  customer_id  BIGINT,
  product_id   BIGINT,
  quantity     INT,
  discount     DOUBLE,
  status       STRING,
  source_file  STRING,
  CONSTRAINT valid_order_date EXPECT (order_date IS NOT NULL)                 ON VIOLATION FAIL UPDATE,
  CONSTRAINT valid_quantity   EXPECT (quantity BETWEEN 1 AND 20)              ON VIOLATION DROP ROW,
  CONSTRAINT valid_discount   EXPECT (discount IS NULL OR discount BETWEEN 0 AND 0.5) ON VIOLATION DROP ROW
)
COMMENT 'Clean orders of every channel. Key: (channel, order_id): each channel numbers its own orders.'
TBLPROPERTIES ('quality' = 'silver')
CLUSTER BY AUTO                  -- liquid clustering; Databricks picks the keys from the queries it sees
AS SELECT
  channel,
  TRY_CAST(order_id    AS BIGINT) AS order_id,
  TRY_CAST(order_date  AS DATE)   AS order_date,
  TRY_CAST(customer_id AS BIGINT) AS customer_id,
  TRY_CAST(product_id  AS BIGINT) AS product_id,
  TRY_CAST(quantity    AS INT)    AS quantity,
  TRY_CAST(discount    AS DOUBLE) AS discount,
  status,
  source_file
FROM STREAM(sdpx_orders_bronze)
WHERE status <> 'TEST';                -- a business filter, not a quality rule
