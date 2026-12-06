-- ============================================================================
-- Bronze: the raw order files, exactly as they land, plus where each row came from.
-- ${source} is a pipeline configuration parameter: the course volume path.
-- ============================================================================

-- A streaming table reads every new JSON file once. Files it has already read are skipped.
CREATE OR REFRESH STREAMING TABLE sdp_orders_bronze
  COMMENT 'Raw order events, one row per JSON line, appended as new files land'
  TBLPROPERTIES ('quality' = 'bronze')
AS SELECT
  *,
  _metadata.file_name AS source_file,
  current_timestamp() AS ingested_at
FROM STREAM read_files('${source}/retail/fact_orders', format => 'json');

-- Small reference data: re-read in full at every update, so a materialized view fits.
CREATE OR REFRESH MATERIALIZED VIEW sdp_products
  COMMENT 'Product list from the latest product file'
AS SELECT product_id, product_name, category, unit_price
FROM read_files('${source}/retail/dim_product', format => 'json');

CREATE OR REFRESH MATERIALIZED VIEW sdp_customers
  COMMENT 'Customer list from the latest customer file'
AS SELECT customer_id, customer_name, region, segment
FROM read_files('${source}/retail/dim_customer', format => 'json');
