-- ============================================================================
-- Gold: built ONLY from valid rows, plus a quality report for the data owners.
-- ============================================================================

CREATE OR REFRESH MATERIALIZED VIEW sdpx_sales_by_category
  COMMENT 'Revenue per day and category, valid rows only'
AS SELECT order_date, category, count(*) AS orders, round(sum(total_amount), 2) AS revenue,
          round(sum(coalesce(shipping_cost, 0)), 2) AS shipping
FROM sdpx_sales_valid
GROUP BY ALL;

CREATE OR REFRESH MATERIALIZED VIEW sdpx_sales_quality_report
  COMMENT 'Per file: rows, valid rows, quarantined rows'
AS SELECT source_file,
          count(*)                          AS total_rows,
          count_if(NOT is_quarantined)      AS valid_rows,
          count_if(is_quarantined)          AS quarantined_rows,
          count_if(_rescued_data IS NOT NULL) AS rows_with_rescued_data
FROM sdpx_sales_checked
GROUP BY source_file;
