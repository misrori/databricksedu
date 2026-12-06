-- ============================================================================
-- Quarantine: the rows that silver drops, with the rule they broke.
-- The conditions are the silver rules turned around. They never evaluate to NULL,
-- so every row lands in exactly one place: silver or quarantine.
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdp_orders_quarantine
  COMMENT 'Orders that broke a DROP ROW rule of sdp_orders_silver'
  TBLPROPERTIES ('quality' = 'quarantine')
AS SELECT
  o.order_id,
  o.order_date,
  o.customer_id,
  o.product_id,
  o.quantity,
  o.discount,
  o.status,
  o.source_file,
  CASE
    WHEN o.customer_id IS NULL                                   THEN 'valid_customer'
    WHEN NOT (o.quantity IS NOT NULL AND o.quantity BETWEEN 1 AND 20) THEN 'valid_quantity'
    WHEN p.unit_price IS NULL                                    THEN 'known_product'
  END AS broken_rule
FROM STREAM(sdp_orders_bronze) AS o
LEFT JOIN sdp_products AS p
  ON o.product_id = p.product_id
WHERE o.status <> 'TEST'
  AND (   o.customer_id IS NULL
       OR NOT (o.quantity IS NOT NULL AND o.quantity BETWEEN 1 AND 20)
       OR p.unit_price IS NULL);
