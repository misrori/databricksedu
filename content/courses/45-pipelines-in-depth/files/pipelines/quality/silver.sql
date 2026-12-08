-- ============================================================================
-- Silver with a quarantine that loses nothing: the inverse-logic pattern.
-- 1. sdpx_sales_checked : EVERY row, with expectations that only warn (metrics in the event log)
--                         and an is_quarantined flag + the reasons, computed by the flow
-- 2. sdpx_sales_valid / sdpx_sales_quarantine : two streaming tables that split it by the flag
-- ============================================================================

CREATE OR REFRESH STREAMING TABLE sdpx_sales_checked (
  order_id        STRING,
  order_ts        TIMESTAMP,
  order_date      DATE,
  customer_id     STRING,
  region          STRING,
  country         STRING,
  city            STRING,
  sku             STRING,
  category        STRING,
  qty             INT,
  qty_raw         STRING,
  unit_price      DOUBLE,
  discount_pct    DOUBLE,
  total_amount    DOUBLE,
  order_status    STRING,
  shipping_cost   DOUBLE,
  _rescued_data   STRING,
  source_file     STRING,
  is_quarantined  BOOLEAN,
  quarantine_reason STRING,
  -- warn-only rules: every row is kept, every violation is counted.
  -- Each rule says what NULL means: "IS NULL OR ..." accepts a missing value, "IS NOT NULL AND ..." does not.
  CONSTRAINT has_customer     EXPECT (customer_id IS NOT NULL),
  CONSTRAINT has_sku          EXPECT (sku IS NOT NULL),
  CONSTRAINT valid_qty        EXPECT (qty IS NOT NULL AND qty > 0),
  CONSTRAINT valid_discount   EXPECT (discount_pct IS NULL OR discount_pct BETWEEN 0 AND 100),
  CONSTRAINT valid_order_date EXPECT (order_date IS NULL OR order_date BETWEEN DATE'2024-01-01' AND DATE'2026-12-31'),
  CONSTRAINT valid_shipping   EXPECT (shipping_cost IS NULL OR (shipping_cost > 0 AND shipping_cost < 100))
)
COMMENT 'Every sales row with its quality verdict'
TBLPROPERTIES ('quality' = 'silver')
CLUSTER BY (is_quarantined);

CREATE FLOW sdpx_sales_checked_flow
AS INSERT INTO sdpx_sales_checked BY NAME
SELECT
  *,
  -- inverse logic: quarantined = NOT (all rules hold). coalesce: a rule that evaluates to NULL counts as broken,
  -- otherwise NOT(NULL) is NULL and the row would land in neither table.
  NOT coalesce(
        customer_id IS NOT NULL
    AND sku IS NOT NULL
    AND (qty IS NOT NULL AND qty > 0)
    AND (discount_pct IS NULL OR discount_pct BETWEEN 0 AND 100)
    AND (order_date IS NULL OR order_date BETWEEN DATE'2024-01-01' AND DATE'2026-12-31')
    AND (shipping_cost IS NULL OR (shipping_cost > 0 AND shipping_cost < 100)),
    FALSE) AS is_quarantined,
  nullif(concat_ws('; ',
    CASE WHEN customer_id IS NULL THEN 'Missing customer_id' END,
    CASE WHEN sku IS NULL THEN 'Missing sku' END,
    CASE WHEN qty IS NULL OR qty <= 0 THEN concat('Invalid qty: ', coalesce(qty_raw, 'NULL')) END,
    CASE WHEN discount_pct < 0 OR discount_pct > 100 THEN 'Invalid discount_pct' END,
    CASE WHEN order_date NOT BETWEEN DATE'2024-01-01' AND DATE'2026-12-31' THEN 'Invalid order_date' END,
    CASE WHEN shipping_cost <= 0 OR shipping_cost >= 100 THEN 'Invalid shipping_cost' END
  ), '') AS quarantine_reason
FROM STREAM(sdpx_sales_typed);

CREATE OR REFRESH STREAMING TABLE sdpx_sales_valid
  COMMENT 'Rows that pass every rule: ready for analytics'
AS SELECT * EXCEPT (is_quarantined, quarantine_reason, qty_raw)
FROM STREAM(sdpx_sales_checked)
WHERE NOT is_quarantined;

CREATE OR REFRESH STREAMING TABLE sdpx_sales_quarantine
  COMMENT 'Rows that break at least one rule, with the reasons: fix at the source and resend'
AS SELECT *
FROM STREAM(sdpx_sales_checked)
WHERE is_quarantined;
