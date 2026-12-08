---
title: "Demo: a sales pipeline that survives drift and loses nothing"
summary: Create the quality pipeline, run it on a clean file, then send a second file with three new columns and ten bad rows. See the announced columns fill in, the unannounced one land in _rescued_data, every bad row in the quarantine with its reasons, the per-rule metrics in the event log, and prove that bronze = valid + quarantine. Then discuss how fixed rows come back.
icon: 🧯
level: Advanced
minutes: 30
group: Advanced data quality
kind: demo
tags: [Declarative Pipelines, Expectations, Quarantine, Schema evolution, Rescued data, Event log]
---
# Demo: a sales pipeline that survives drift and loses nothing

> The sales system sends a clean file of 40 orders. Two days later the next file arrives with three more columns and ten broken rows. Nobody changes the pipeline code in between. You watch what happens to every row.

**The one idea to remember:** the pipeline separates **keeping** from **judging**. Bronze keeps every byte (all STRING, hints, rescue); silver judges with WARN rules and a NULL-safe flag; two tables split by the flag. So the drift never stops the update, and **bronze = valid + quarantine** after every run.

## 📁 The pipeline folder

Open `pipelines/quality` next to this notebook. Three files, six datasets.

```viz tree
{"root": {"icon": "📁", "label": "pipelines/quality/", "sub": "reads ${source}/sales/orders", "color": "navy", "children": [
  {"icon": "📄", "label": "bronze.sql", "sub": "sdpx_sales_bronze (all STRING), sdpx_sales_typed (TRY_CAST)", "color": "bronze"},
  {"icon": "📄", "label": "silver.sql", "sub": "sdpx_sales_checked (WARN rules + flag + reasons), sdpx_sales_valid, sdpx_sales_quarantine", "color": "silver"},
  {"icon": "📄", "label": "gold.sql", "sub": "sdpx_sales_by_category, sdpx_sales_quality_report (MVs)", "color": "gold"}
 ]}}
```

The previous lesson explained the patterns. Here you see them in the real files and in real numbers.

```docs
Expectation recommendations and advanced patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## 🥉 bronze.sql: keep everything

```viz code
title: pipelines/quality/bronze.sql
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdpx_sales_bronze
AS SELECT *, _metadata.file_name AS source_file
FROM STREAM read_files(
  '${source}/sales/orders',
  format              => 'csv',
  header              => true,
  inferColumnTypes    => false,
  schemaHints         => 'order_status STRING, shipping_cost STRING',
  schemaEvolutionMode => 'rescue'
);
-- sdpx_sales_typed:  TRY_CAST(qty AS INT) AS qty,  qty AS qty_raw, ...
---
2 | source_file | `_metadata.file_name`: the quality report groups by it later.
5-6 | CSV | Columns are matched by the header line of each file.
7 | all STRING | No type inference: `two` in `qty` cannot be a type mismatch.
8 | schemaHints | The two columns the source team announced exist from the first update, NULL until they arrive.
9 | rescue | The schema never changes and the stream never fails. Anything else goes to `_rescued_data`.
11 | typed | The next table converts with `TRY_CAST` and keeps `qty_raw`, the original text.
```

```docs
Schema inference and evolution in Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## ⚖️ silver.sql: judge, flag, split

```viz code
title: pipelines/quality/silver.sql (the flow and the split)
lang: sql
---
CREATE FLOW sdpx_sales_checked_flow
AS INSERT INTO sdpx_sales_checked BY NAME
SELECT *,
  NOT coalesce(customer_id IS NOT NULL AND sku IS NOT NULL
    AND (qty IS NOT NULL AND qty > 0) AND (discount_pct IS NULL OR ...) ..., FALSE) AS is_quarantined,
  nullif(concat_ws('; ',
    CASE WHEN customer_id IS NULL THEN 'Missing customer_id' END,
    CASE WHEN qty IS NULL OR qty <= 0 THEN concat('Invalid qty: ', coalesce(qty_raw, 'NULL')) END,
    ...), '') AS quarantine_reason
FROM STREAM(sdpx_sales_typed);
-- sdpx_sales_valid:      ... FROM STREAM(sdpx_sales_checked) WHERE NOT is_quarantined
-- sdpx_sales_quarantine: ... FROM STREAM(sdpx_sales_checked) WHERE is_quarantined
---
1-2 | a flow | The target declares the columns and six WARN-only `CONSTRAINT`s; this flow fills it. Rules belong to the table, not the flow.
4-5 | the flag | The same conditions as the rules, AND-ed, inverted. `coalesce(..., FALSE)`: a NULL verdict counts as broken.
6-9 | the reasons | One `CASE` per rule. `concat_ws` skips NULLs, so only broken rules are listed; `nullif` turns "" into NULL.
8 | raw text | `qty_raw` makes the reason say `Invalid qty: two`, not `Invalid qty: NULL`.
11-12 | the split | Two streaming tables on the flag. The table is `CLUSTER BY (is_quarantined)`, so each side reads its own files.
```

```docs
CREATE FLOW | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 🧰 Helpers

<!--HELPERS-->

```python run
# Create (or update) the quality pipeline from pipelines/quality, then dry run it (⏳ 1 to 2 minutes)
quality_id = make_pipeline("quality", "quality")
run_pipeline(quality_id, validate_only=True)
```

The dry run resolves all six datasets and the flow, and writes nothing. Open the printed link and look at the graph: `sdpx_sales_checked` has two children.

## ▶️ Run 1: the clean file

`sales/orders/` holds one file, `part_0001.csv`: 40 orders, 13 columns. ⏳ **About 2 to 5 minutes** for the first update.

```python run
# First update
run_pipeline(quality_id)
```

```sql run
-- Row counts after run 1
SELECT (SELECT count(*) FROM sdpx_sales_bronze)     AS bronze,
       (SELECT count(*) FROM sdpx_sales_checked)    AS checked,
       (SELECT count(*) FROM sdpx_sales_valid)      AS valid,
       (SELECT count(*) FROM sdpx_sales_quarantine) AS quarantine;
```

Expected: **40, 40, 40, 0**. (If you run this demo a second time, you already see the numbers of run 2.)

Bronze already has columns that file 1 does not:

```sql run
-- The bronze schema: 13 file columns, 2 hinted columns, _rescued_data, source_file. All STRING.
DESCRIBE TABLE sdpx_sales_bronze;
```

```sql run
-- The hinted columns exist, but file 1 has no values for them
SELECT count(*) AS rows_file_1, count(order_status) AS with_status, count(shipping_cost) AS with_shipping,
       count(_rescued_data) AS with_rescued_data
FROM sdpx_sales_bronze WHERE source_file = 'part_0001.csv';
```

Expected: 40, **0, 0, 0**. `order_status` and `shipping_cost` are ready before the source sends them. In rescue mode this schema will **not** change in run 2.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 📦 Run 2: the drifting file arrives

`staging/sales_part_0002.csv` has 40 rows and three more columns: `order_status`, `shipping_cost` (announced) and `gift_wrap` (not announced). Ten rows break a rule on purpose. ⏳ About 2 to 4 minutes.

```python run
# The second delivery lands in the folder the pipeline reads, then the second update
dbutils.fs.cp(f"{VOLUME_PATH}/staging/sales_part_0002.csv", f"{VOLUME_PATH}/sales/orders/sales_part_0002.csv")
run_pipeline(quality_id)
```

```sql run
-- Row counts after run 2
SELECT (SELECT count(*) FROM sdpx_sales_bronze)     AS bronze,
       (SELECT count(*) FROM sdpx_sales_checked)    AS checked,
       (SELECT count(*) FROM sdpx_sales_valid)      AS valid,
       (SELECT count(*) FROM sdpx_sales_quarantine) AS quarantine;
```

Expected: **80, 80, 70, 10**. The update **completed**: a new column, a word in a number column and ten bad rows, and nothing stopped.

## 🛟 What happened to the new columns

```sql run
-- File 2 in bronze: the announced columns are filled, gift_wrap is in _rescued_data
SELECT order_id, order_status, shipping_cost,
       _rescued_data:gift_wrap AS gift_wrap,
       _rescued_data
FROM sdpx_sales_bronze
WHERE source_file = 'sales_part_0002.csv'
ORDER BY order_id
LIMIT 10;
```

`_rescued_data` is a JSON **string** like `{"gift_wrap":"no","_file_path":"..."}`: the rescued column and the file it came from. The `:` path syntax reads a JSON string directly; `from_json(_rescued_data, 'gift_wrap STRING')` does the same with a schema.

```sql run
-- How many orders want gift wrap?
SELECT _rescued_data:gift_wrap AS gift_wrap, count(*) AS orders
FROM sdpx_sales_bronze
WHERE _rescued_data IS NOT NULL
GROUP BY ALL;
```

Expected: **yes 7, no 33**. All 40 rows of file 2 have rescued data. When the business wants `gift_wrap` for real, add it to `schemaHints` and to silver; the rescued values let you backfill the old rows.

```docs
Query JSON strings | https://docs.databricks.com/aws/en/semi-structured/json
from_json function | https://docs.databricks.com/aws/en/sql/language-manual/functions/from_json
```

## 🧯 The quarantine, with reasons

```sql run
-- Every quarantined row and why
SELECT order_id, customer_id, sku, qty_raw, discount_pct, order_date, shipping_cost, quarantine_reason
FROM sdpx_sales_quarantine
ORDER BY order_id;
```

Expected, 10 rows: SO-10043 and SO-10047 `Missing customer_id`, SO-10050 `Missing sku`, SO-10054 and SO-10058 `Invalid discount_pct` (120 and -5), SO-10062 `Invalid order_date` (2031), SO-10066 and SO-10070 `Invalid shipping_cost` (0 and 250), SO-10074 `Invalid qty: two`, and SO-10078 with **two** reasons: `Missing customer_id; Invalid discount_pct`.

The 8 rows without a shipping cost and the 5 without a discount are in `sdpx_sales_valid`: the NULL-tolerant rules let them pass.

## 📊 The quality report

`gold.sql` builds `sdpx_sales_by_category` from `sdpx_sales_valid` only, so a 120% discount never reaches a dashboard. `sdpx_sales_quality_report` reads `sdpx_sales_checked`, the table with every row, and counts per `source_file`: total, valid, quarantined, and rows with rescued data.

```viz table
{"title": "sdpx_sales_quality_report", "columns": ["source_file", "total_rows", "valid_rows", "quarantined_rows", "rows_with_rescued_data"],
 "rows": [["part_0001.csv", 40, 40, 0, 0]],
 "steps": [
  {"label": "After run 1", "note": "One file, all clean. The materialized view recomputes after every update."},
  {"label": "After run 2", "note": "File 2: 10 of 40 rows quarantined, and **every** row carries rescued data: the source added a column you do not read yet. Two signals for the source team in one row.", "add": [["sales_part_0002.csv", 40, 30, 10, 40]], "hl": [1]}
 ]}
```

```sql run
-- The report the data owners read
SELECT * FROM sdpx_sales_quality_report ORDER BY source_file;
```

```docs
Materialized views | https://docs.databricks.com/aws/en/ldp/concepts/materialized-views
```

## 📜 Rule metrics in the event log

The WARN rules removed nothing, but they counted. The counts live in `flow_progress` events of the published event log `sdpx_quality_event_log`.

```sql run
-- Passed and failed records per rule, over all updates
SELECT e.dataset, e.name AS expectation,
       sum(e.passed_records) AS passed,
       sum(e.failed_records) AS failed
FROM (
  SELECT explode(from_json(details:flow_progress.data_quality.expectations,
           'array<struct<name: string, dataset: string, passed_records: bigint, failed_records: bigint>>')) AS e
  FROM sdpx_quality_event_log
  WHERE event_type = 'flow_progress')
GROUP BY ALL
ORDER BY failed DESC, expectation;
```

Expected failed: `has_customer` 3, `valid_discount` 3, `valid_shipping` 2, `has_sku` 1, `valid_qty` 1, `valid_order_date` 1; passed = 80 minus failed. That is **11** violations for **10** quarantined rows: SO-10078 breaks two rules. Metrics count per rule; the flag counts per row.

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
Event log schema | https://docs.databricks.com/aws/en/ldp/monitor-event-log-schema
```

## ⚖️ Prove that nothing is lost

```sql run
-- Every bronze row is in exactly one of the two tables
SELECT b, v, q, b = v + q AS nothing_lost,
       (SELECT count(*) FROM sdpx_sales_valid sv JOIN sdpx_sales_quarantine sq USING (order_id)) AS in_both
FROM (SELECT (SELECT count(*) FROM sdpx_sales_bronze)     AS b,
             (SELECT count(*) FROM sdpx_sales_valid)      AS v,
             (SELECT count(*) FROM sdpx_sales_quarantine) AS q);
```

Expected: 80 = 70 + 10, `nothing_lost` true, `in_both` **0**. Equal counts alone could hide a lost row plus a duplicate; `in_both` = 0 rules that out. Put this query in a SQL alert.

> 🎯 **Exam tip:** a quarantine built from the inverse of the rules must be checked like this. If `b = v + q` is false, look for a rule that returns NULL (the NOT(NULL) hole), or for a DROP ROW rule on the table that computes the flag.

## 🔁 Fix and resend

The quarantine is a to-do list, not a recycle bin: the pipeline never moves a row out of it. Two cases:

- **The data was wrong** (missing customer). The source fixes it and sends a corrected file with the same `order_id`. Bronze appends it, it passes, it lands in valid. The old row stays in quarantine as history; report only **open** items:

```sql run
-- Open quarantine items: rows whose order_id has not arrived valid since
SELECT q.order_id, q.quarantine_reason, q.source_file
FROM sdpx_sales_quarantine q
LEFT ANTI JOIN sdpx_sales_valid v USING (order_id)
ORDER BY q.order_id;
```

- **The rule was wrong** (250 is a legal freight cost). Change the rule, then **full refresh only the silver tables**: bronze still has every row, so they are judged again. Display-only:

```python
w.pipelines.start_update(quality_id, full_refresh_selection=[
    "sdpx_sales_typed", "sdpx_sales_checked", "sdpx_sales_valid", "sdpx_sales_quarantine"])
```

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
Full refresh for streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
```

## 🧹 Clean-up

Keep the pipeline if you want to come back to it. Otherwise:

```python
# Optional: delete the pipeline (its tables go with it) and take the second file out again
# drop_pipeline("quality")
# dbutils.fs.rm(f"{VOLUME_PATH}/sales/orders/sales_part_0002.csv")
```

## ⚠️ Common mistakes

- ❌ Expecting the quarantine to empty itself when the source resends: streaming tables only append. Report open items with an anti join.
- ❌ Reading `_rescued_data` as a struct (`_rescued_data.gift_wrap`): it is a JSON string, use `_rescued_data:gift_wrap`.
- ❌ Summing failed records and calling it "bad rows": one row can break several rules.
- ❌ Full-refreshing the whole pipeline to re-judge rows: bronze would re-read every file, and files that are gone are lost.
- ✅ After each run: report MV, rule metrics, and the `b = v + q` check.

## 🧭 Cheat sheet

| Question | Query |
|---|---|
| What did the unknown column contain? | `_rescued_data:gift_wrap` (or `from_json`) |
| Which rows are bad and why? | `sdpx_sales_quarantine.quarantine_reason` |
| Which rule fails most? | event log, `flow_progress`, `data_quality.expectations` |
| Per file health | `sdpx_sales_quality_report` |
| Nothing lost? | `bronze = valid + quarantine`, and no key in both |
| Rule was wrong | fix it, `full_refresh_selection` of the silver tables |
