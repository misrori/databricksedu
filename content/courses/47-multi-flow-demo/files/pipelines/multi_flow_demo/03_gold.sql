-- ============================================================================
-- GOLD: small aggregates for the business (in the gold schema). Materialized views over silver.
-- ============================================================================

CREATE OR REFRESH MATERIALIZED VIEW ${gold}.revenue_by_channel
COMMENT 'Orders, items and revenue per day and channel'
AS SELECT
  order_date,
  channel,
  count(*)              AS orders,
  sum(quantity)         AS items,
  round(sum(amount), 2) AS revenue
FROM ${silver}.orders_silver
GROUP BY ALL;

CREATE OR REFRESH MATERIALIZED VIEW ${gold}.top_products
COMMENT 'Revenue per product, all channels'
AS SELECT
  product,
  count(*)              AS orders,
  round(sum(amount), 2) AS revenue
FROM ${silver}.orders_silver
GROUP BY product;
