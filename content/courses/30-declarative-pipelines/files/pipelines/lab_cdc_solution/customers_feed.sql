-- ============================================================================
-- LAB SOLUTION: AUTO CDC on the generated CRM feed.
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdp_lab_changes_bronze
AS SELECT * FROM STREAM read_files('${source}/cdc_feed/customers_changes', format => 'json');

CREATE OR REFRESH STREAMING TABLE sdp_lab_changes (
  CONSTRAINT valid_key EXPECT (customer_id IS NOT NULL AND sequence_num IS NOT NULL) ON VIOLATION DROP ROW
)
AS SELECT
  arrival_order, sequence_num, upper(operation) AS operation,
  customer_id, customer_name, email, city, tier,
  CAST(changed_at AS TIMESTAMP) AS changed_at
FROM STREAM(sdp_lab_changes_bronze);

-- Task 1: SCD Type 1
CREATE OR REFRESH STREAMING TABLE sdp_lab_customers;

CREATE FLOW sdp_lab_customers_flow AS AUTO CDC INTO sdp_lab_customers
FROM STREAM(sdp_lab_changes)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY sequence_num
COLUMNS * EXCEPT (operation, arrival_order)
STORED AS SCD TYPE 1;

-- Task 2: SCD Type 2
CREATE OR REFRESH STREAMING TABLE sdp_lab_customers_history;

CREATE FLOW sdp_lab_customers_history_flow AS AUTO CDC INTO sdp_lab_customers_history
FROM STREAM(sdp_lab_changes)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY sequence_num
COLUMNS * EXCEPT (operation, arrival_order)
STORED AS SCD TYPE 2;
