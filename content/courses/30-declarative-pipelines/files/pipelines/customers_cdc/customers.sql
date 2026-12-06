-- ============================================================================
-- Customers from a CRM change feed: INSERT, UPDATE and DELETE events that can
-- arrive late and out of order. changed_at is the true order of the changes.
-- ============================================================================

-- 1. Bronze: every change event as it arrived, plus the file it came in.
CREATE OR REFRESH STREAMING TABLE sdp_customer_changes_bronze
  COMMENT 'Raw CRM change events, in arrival order'
AS SELECT
  *,
  _metadata.file_name AS source_file
FROM STREAM read_files('${source}/cdc/customers', format => 'json');

-- 2. Silver: typed events. Bad events stop here, before they can touch the customer table.
CREATE OR REFRESH STREAMING TABLE sdp_customer_changes (
  CONSTRAINT valid_key       EXPECT (customer_id IS NOT NULL)                   ON VIOLATION DROP ROW,
  CONSTRAINT valid_operation EXPECT (operation IN ('INSERT', 'UPDATE', 'DELETE')) ON VIOLATION DROP ROW,
  CONSTRAINT valid_sequence  EXPECT (changed_at IS NOT NULL)                    ON VIOLATION DROP ROW
)
COMMENT 'Clean change events: one row per change'
AS SELECT
  customer_id,
  customer_name,
  email,
  city,
  tier,
  upper(operation)            AS operation,     -- the CRM sometimes sends 'delete'
  CAST(changed_at AS TIMESTAMP) AS changed_at,
  source_file
FROM STREAM(sdp_customer_changes_bronze);

-- 3a. SCD Type 1: one row per customer, the latest values, deleted customers gone.
CREATE OR REFRESH STREAMING TABLE sdp_customers_current
  COMMENT 'Current customers (SCD Type 1)';

CREATE FLOW sdp_customers_current_flow AS AUTO CDC INTO sdp_customers_current
FROM STREAM(sdp_customer_changes)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY changed_at
COLUMNS * EXCEPT (operation, source_file)
STORED AS SCD TYPE 1;

-- 3b. SCD Type 2: every version of every customer, with __START_AT and __END_AT.
CREATE OR REFRESH STREAMING TABLE sdp_customers_history
  COMMENT 'Customer history (SCD Type 2)';

CREATE FLOW sdp_customers_history_flow AS AUTO CDC INTO sdp_customers_history
FROM STREAM(sdp_customer_changes)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY changed_at
COLUMNS * EXCEPT (operation, source_file)
STORED AS SCD TYPE 2;
