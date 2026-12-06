-- ============================================================================
-- Silver: typed, filtered and enriched orders. The rules decide what may pass.
--   FAIL UPDATE : stop the update, nothing is written by this flow
--   DROP ROW    : leave the row out, count it in the event log
--   (no action) : warn only, keep the row, count it in the event log
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdp_orders_silver (
  CONSTRAINT valid_order_id EXPECT (order_id IS NOT NULL)                               ON VIOLATION FAIL UPDATE,
  CONSTRAINT valid_customer EXPECT (customer_id IS NOT NULL)                            ON VIOLATION DROP ROW,
  CONSTRAINT valid_quantity EXPECT (quantity IS NOT NULL AND quantity BETWEEN 1 AND 20) ON VIOLATION DROP ROW,
  CONSTRAINT known_product  EXPECT (unit_price IS NOT NULL)                             ON VIOLATION DROP ROW,
  CONSTRAINT valid_discount EXPECT (discount IS NOT NULL AND discount BETWEEN 0 AND 0.5)
)
COMMENT 'Clean orders with product data and the order amount (TEST orders removed)'
TBLPROPERTIES ('quality' = 'silver')
AS SELECT
  o.order_id,
  CAST(o.order_date AS DATE) AS order_date,
  o.customer_id,
  o.product_id,
  p.category,
  o.quantity,
  o.discount,
  p.unit_price,
  round(o.quantity * p.unit_price * (1 - o.discount), 2) AS amount,
  o.status,
  o.source_file
FROM STREAM(sdp_orders_bronze) AS o              -- stream: only new bronze rows
LEFT JOIN sdp_products AS p                       -- static: the whole product list
  ON o.product_id = p.product_id
WHERE o.status <> 'TEST';                         -- a business filter, not a quality rule
