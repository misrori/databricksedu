-- ============================================================================
-- Gold: what the business asks. Materialized views over silver.
-- dim_product is a Delta table of the course schema, NOT defined in this pipeline: a pipeline may read it.
-- ============================================================================

CREATE OR REFRESH MATERIALIZED VIEW sdpx_revenue_by_channel
  COMMENT 'Completed orders and revenue per day and channel'
  CLUSTER BY (order_date)        -- explicit clustering keys: dashboards filter by date
AS SELECT
  o.order_date,
  o.channel,
  count(*)                                                      AS orders,
  round(sum(o.quantity * p.unit_price * (1 - coalesce(o.discount, 0))), 2) AS revenue
FROM sdpx_orders_silver AS o
JOIN dim_product AS p ON o.product_id = p.product_id
WHERE o.status = 'COMPLETED'
GROUP BY ALL;

CREATE OR REFRESH MATERIALIZED VIEW sdpx_channel_summary
  COMMENT 'One row per channel: how many orders, from how many files'
AS SELECT
  channel,
  count(*)                    AS orders,
  count(DISTINCT source_file) AS files,
  min(order_date)             AS first_day,
  max(order_date)             AS last_day
FROM sdpx_orders_silver
GROUP BY channel;
