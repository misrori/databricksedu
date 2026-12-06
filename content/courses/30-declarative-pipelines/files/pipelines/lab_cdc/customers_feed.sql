-- ============================================================================
-- LAB: AUTO CDC on the generated CRM feed (600 events in 3 files).
-- Files: ${source}/cdc_feed/customers_changes/part_000N.json
-- Columns: arrival_order, sequence_num, operation, customer_id, customer_name,
--          email, city, tier, changed_at
-- arrival_order is the order the events came in. sequence_num is the true order.
-- ============================================================================

-- Given: bronze, all events as they arrived.
CREATE OR REFRESH STREAMING TABLE sdp_lab_changes_bronze
AS SELECT * FROM STREAM read_files('${source}/cdc_feed/customers_changes', format => 'json');

-- Given: silver, typed events with explicit columns (so _rescued_data is not carried along).
CREATE OR REFRESH STREAMING TABLE sdp_lab_changes (
  CONSTRAINT valid_key EXPECT (customer_id IS NOT NULL AND sequence_num IS NOT NULL) ON VIOLATION DROP ROW
)
AS SELECT
  arrival_order, sequence_num, upper(operation) AS operation,
  customer_id, customer_name, email, city, tier,
  CAST(changed_at AS TIMESTAMP) AS changed_at
FROM STREAM(sdp_lab_changes_bronze);

-- Task 1: SCD Type 1 target sdp_lab_customers. Key customer_id, true order sequence_num,
--         DELETE events remove the customer, leave operation and arrival_order out.
CREATE OR REFRESH STREAMING TABLE sdp_lab_customers;

CREATE FLOW sdp_lab_customers_flow AS AUTO CDC INTO sdp_lab_customers
FROM STREAM(sdp_lab_changes)
KEYS (<FILL_IN>)
APPLY AS DELETE WHEN <FILL_IN>
SEQUENCE BY <FILL_IN>
COLUMNS * EXCEPT (<FILL_IN>)
STORED AS SCD TYPE <FILL_IN>;

-- Task 2: SCD Type 2 target sdp_lab_customers_history, same rules, full history.
-- <FILL_IN>: the target table and its flow
