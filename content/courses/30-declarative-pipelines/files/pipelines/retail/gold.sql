-- ============================================================================
-- Gold: business answers. Materialized views always match their sources.
-- ============================================================================

-- A temporary view: a named helper query inside this pipeline. Not stored, not in Unity Catalog.
CREATE TEMPORARY VIEW completed_orders AS
SELECT * FROM sdp_orders_silver
WHERE status = 'COMPLETED';

CREATE OR REFRESH MATERIALIZED VIEW sdp_daily_revenue
  COMMENT 'Completed orders and revenue per day and category'
  TBLPROPERTIES ('quality' = 'gold')
AS SELECT
  order_date,
  category,
  count(*)              AS orders,
  round(sum(amount), 2) AS revenue
FROM completed_orders
GROUP BY order_date, category;

CREATE OR REFRESH MATERIALIZED VIEW sdp_revenue_by_region
  COMMENT 'Completed orders and revenue per region and segment'
  TBLPROPERTIES ('quality' = 'gold')
AS SELECT
  c.region,
  c.segment,
  count(*)                AS orders,
  round(sum(o.amount), 2) AS revenue
FROM completed_orders AS o
JOIN sdp_customers AS c
  ON o.customer_id = c.customer_id
GROUP BY c.region, c.segment;
