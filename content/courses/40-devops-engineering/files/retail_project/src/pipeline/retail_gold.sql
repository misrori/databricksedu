-- Gold layer of the retail project, a Lakeflow Spark Declarative Pipeline (SQL source).
-- The pipeline's default catalog and schema come from the bundle variables, so the same file
-- builds dev.<schema>.revenue_by_category, staging.<schema>... and prod.<schema>...

CREATE OR REFRESH MATERIALIZED VIEW revenue_by_category (
  CONSTRAINT has_category EXPECT (category IS NOT NULL) ON VIOLATION DROP ROW
)
COMMENT 'Orders and revenue per product category'
AS SELECT category, count(*) AS orders, round(sum(net_amount), 2) AS revenue
FROM dv_orders_silver
GROUP BY category;

CREATE OR REFRESH MATERIALIZED VIEW daily_revenue
COMMENT 'Revenue per day'
AS SELECT order_date, count(*) AS orders, round(sum(net_amount), 2) AS revenue
FROM dv_orders_silver
GROUP BY order_date;
