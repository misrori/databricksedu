-- ============================================================================
-- Customer master data from a CRM change feed, kept as SCD Type 2.
--   ${source}/cdc/customers/*.json   one change event per line:
--   customer_id, customer_name, email, city, tier, operation (INSERT/UPDATE/DELETE), changed_at
-- ============================================================================

-- Bronze: the change events as they arrive, cleaned just enough for AUTO CDC.
CREATE OR REFRESH STREAMING TABLE sdpx_customers_bronze (
  CONSTRAINT has_key        EXPECT (customer_id IS NOT NULL)                     ON VIOLATION DROP ROW,
  CONSTRAINT known_op       EXPECT (operation IN ('INSERT', 'UPDATE', 'DELETE')) ON VIOLATION DROP ROW,
  CONSTRAINT has_sequence   EXPECT (changed_at IS NOT NULL)                      ON VIOLATION FAIL UPDATE
)
COMMENT 'CRM change events, one row per event'
AS SELECT
  CAST(customer_id AS BIGINT)      AS customer_id,
  customer_name,
  email,
  city,
  tier,
  upper(operation)                 AS operation,     -- the CRM sometimes sends 'delete'
  CAST(changed_at AS TIMESTAMP)    AS changed_at,
  _metadata.file_name              AS source_file
FROM STREAM read_files('${source}/cdc/customers', format => 'json',
                       schemaHints => 'customer_id BIGINT, changed_at STRING');

-- Silver: every version of every customer. AUTO CDC needs an empty target and a named flow.
CREATE OR REFRESH STREAMING TABLE sdpx_customers_history
  COMMENT 'SCD Type 2: one row per version, __START_AT / __END_AT give its validity';

CREATE FLOW sdpx_customers_history_flow AS AUTO CDC INTO sdpx_customers_history
FROM STREAM(sdpx_customers_bronze)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY changed_at                      -- the true order of events, not the order they arrive in
COLUMNS * EXCEPT (operation, source_file)
STORED AS SCD TYPE 2
TRACK HISTORY ON * EXCEPT (email, changed_at);  -- a new email (or only a new timestamp) updates the current row, no new version

-- Gold: what the business asks of a Type 2 table.
CREATE OR REFRESH MATERIALIZED VIEW sdpx_customers_current
  COMMENT 'One row per active customer: the open version'
AS SELECT customer_id, customer_name, email, city, tier, __START_AT AS customer_since_version
FROM sdpx_customers_history
WHERE __END_AT IS NULL;

CREATE OR REFRESH MATERIALIZED VIEW sdpx_customers_deleted
  COMMENT 'Customers whose every version is closed: deleted in the CRM'
AS SELECT customer_id, max(__END_AT) AS deleted_at, count(*) AS versions
FROM sdpx_customers_history
GROUP BY customer_id
HAVING count_if(__END_AT IS NULL) = 0;
