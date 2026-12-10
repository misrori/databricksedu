---
title: "Lab: find and fix the cost regression"
summary: The monthly bill jumped and nobody knows why. Rank a billing snapshot by dollars, find the job and its owner, profile it and find the Python UDF that keeps it out of Photon, rewrite it with built-in functions, prove the answer is identical, and prove the saving twice, in task time from system.query.history and in dollars on the after snapshot.
icon: 🧾
level: Advanced
minutes: 35
group: Compute and cost
kind: lab
tags: [Lab, Cost, system.billing.usage, Python UDF, Photon, Query history]
---
# Lab: find and fix the cost regression

> You run the data platform of CloudField, a subscription business. The Databricks bill went up last month. No new workloads shipped and no new customers arrived. "Find out what happened and fix it."

**The one idea to remember:** measure, diagnose, fix, prove. Rank by **dollars** to find the target, read the **profile** to find the cause, and prove the fix with an **identical result** and a lower **task time**, then dollars.

## 🗂️ The scenario

The estate is a handful of serverless jobs, a pipeline, a warehouse and some ad-hoc notebooks. Billing lands hours late, so you get two snapshots shaped like `system.billing.usage`: **before** (October, the estate today) and **after** (November, a month after your fix ships). The dollar figures are illustrative.

```viz flow
{"title": "The loop you run in this lab",
 "nodes": [{"icon": "💵", "title": "Rank", "sub": "Tasks 1 and 2", "color": "green", "items": ["usage x prices", "who owns the top row"]},
           {"icon": "🔍", "title": "Diagnose", "sub": "Task 3", "color": "blue", "items": ["profile, plan"]},
           {"icon": "🛠️", "title": "Fix", "sub": "Task 4", "color": "amber", "items": ["same answer"]},
           {"icon": "🧾", "title": "Prove", "sub": "Tasks 5 and 6", "color": "purple", "items": ["task time, dollars"]}],
 "edges": ["the target", "the cause", "the saving"],
 "steps": [
  {"label": "Rank", "focus": [0], "note": "The dollarize join from the cost demo, on the before snapshot. One workload should stand out."},
  {"label": "Diagnose", "focus": [1], "note": "Run that job's query, open its profile, read the percent of task time in Photon and the most expensive operator."},
  {"label": "Fix", "focus": [2], "note": "Rewrite the cause. A cost fix that changes the result is a bug."},
  {"label": "Prove", "focus": [3], "note": "`total_task_duration_ms` drops now; the after snapshot shows the dollars."}
 ]}
```

## 🧪 Set up the lab data

Run the three cells. They create `po_invoice_lines` (10 million invoice lines), the two billing snapshots and a price table, and the nightly job's SQL.

<!--HELPERS-->

```sql run
-- po_invoice_lines: 10M subscription invoice lines (about 30 seconds)
CREATE OR REPLACE TABLE po_invoice_lines AS
SELECT concat('INV-', lpad(CAST(id AS STRING), 10, '0'))                                         AS invoice_id,
       pmod(hash(id, 11), 50000)                                                                AS account_key,
       element_at(array('us-east', 'us-west', 'eu-central', 'apac', 'latam'), CAST(pmod(hash(id, 2), 5) + 1 AS INT)) AS region,
       element_at(array('Free', 'Pro', 'Team', 'Enterprise'), CAST(pmod(hash(id, 3), 4) + 1 AS INT))                AS plan_tier,
       CAST(round(exp(pmod(hash(id, 4), 3500) / 1000.0 + 3.0), 2) AS DECIMAL(12,2))            AS amount,
       timestampadd(SECOND, CAST(pmod(hash(id, 5), 2592000) AS INT), TIMESTAMP'2026-10-01 00:00:00') AS invoice_ts
FROM range(0, 10000000, 1, 32);

-- The CloudField estate: DBUs per day before and after the fix
CREATE OR REPLACE TABLE po_lab_estate AS
SELECT * FROM VALUES
  ('Nightly Invoice Prep', 'job',       'JOBS',        'PREMIUM_JOBS_SERVERLESS_COMPUTE',        'invoice-prep-sp@example.com', 'billing',   44.0, 8.0),
  ('Billing Dashboards',   'warehouse', 'SQL',         'PREMIUM_SQL_SERVERLESS_COMPUTE',         'analyst@example.com',         'analytics',  7.0, 7.0),
  ('Revenue Pipeline',     'pipeline',  'DLT',         'PREMIUM_DLT_SERVERLESS_COMPUTE',         'data-eng@example.com',        'data-eng',   6.0, 6.0),
  ('Finance Ad-hoc',       'notebook',  'INTERACTIVE', 'PREMIUM_INTERACTIVE_SERVERLESS_COMPUTE', 'finance@example.com',         NULL,         4.0, 4.0),
  ('Fraud Scoring Job',    'job',       'JOBS',        'PREMIUM_JOBS_SERVERLESS_COMPUTE',        'data-eng@example.com',        'data-eng',   5.0, 5.0),
  ('Ledger Export',        'job',       'JOBS',        'PREMIUM_JOBS_SERVERLESS_COMPUTE',        'invoice-prep-sp@example.com', 'billing',    2.0, 2.0)
AS e(name, kind, product, sku_name, run_as, team, dbu_before, dbu_after);

-- Illustrative prices per DBU (current rows only)
CREATE OR REPLACE TABLE po_lab_prices AS
SELECT 'AWS' AS cloud, sku_name, 'USD' AS currency_code, TIMESTAMP'2026-01-01 00:00:00' AS price_start_time,
       CAST(NULL AS TIMESTAMP) AS price_end_time, named_struct('default', CAST(price AS DECIMAL(38,18))) AS pricing
FROM VALUES ('PREMIUM_JOBS_SERVERLESS_COMPUTE', 0.35), ('PREMIUM_SQL_SERVERLESS_COMPUTE', 0.70),
            ('PREMIUM_DLT_SERVERLESS_COMPUTE', 0.35), ('PREMIUM_INTERACTIVE_SERVERLESS_COMPUTE', 0.75) AS t(sku_name, price);
```

```python run
# Two snapshots with the columns of system.billing.usage: before (October) and after (November)
USAGE_SQL = """CREATE OR REPLACE TABLE {table} AS
SELECT md5(concat(e.name, CAST(d.usage_date AS STRING))) AS record_id, 'AWS' AS cloud, e.sku_name, d.usage_date,
       CAST(d.usage_date AS TIMESTAMP) AS usage_start_time, 'DBU' AS usage_unit,
       CAST(round(e.{dbu} * (0.9 + pmod(hash(e.name, d.usage_date), 200) / 1000.0), 4) AS DECIMAL(38,18)) AS usage_quantity,
       e.product AS billing_origin_product,
       CASE WHEN e.team IS NULL THEN CAST(map() AS MAP<STRING, STRING>) ELSE map('team', e.team) END AS custom_tags,
       named_struct('run_as', e.run_as) AS identity_metadata,
       named_struct('job_name',        CASE WHEN e.kind = 'job' THEN e.name END,
                    'warehouse_id',    CASE WHEN e.kind = 'warehouse' THEN concat('wh-', lower(replace(e.name, ' ', '-'))) END,
                    'dlt_pipeline_id', CASE WHEN e.kind = 'pipeline' THEN concat('pl-', lower(replace(e.name, ' ', '-'))) END,
                    'notebook_path',   CASE WHEN e.kind = 'notebook' THEN concat('/Workspace/Users/', e.run_as, '/', e.name) END
       ) AS usage_metadata,
       named_struct('is_serverless', true) AS product_features
FROM po_lab_estate e
CROSS JOIN (SELECT explode(sequence(DATE'{start}', DATE'{end}', INTERVAL 1 DAY)) AS usage_date) d"""
spark.sql(USAGE_SQL.format(table="po_lab_usage_before", dbu="dbu_before", start="2026-10-01", end="2026-10-30"))
spark.sql(USAGE_SQL.format(table="po_lab_usage_after",  dbu="dbu_after",  start="2026-11-01", end="2026-11-30"))

# The nightly job: a settlement-tier label from a registered Python UDF, then a rollup
def settlement_tier(region, amount):
    if region is None or amount is None:
        return None
    band = "A" if amount >= 500 else "B" if amount >= 100 else "C"
    return region[:2].upper() + "-" + band

from pyspark.sql.types import StringType
spark.udf.register("po_settlement_tier", settlement_tier, StringType())
BAD_SQL = """
SELECT po_settlement_tier(region, CAST(amount AS DOUBLE)) AS settlement_tier,
       count(*) AS invoice_lines, ROUND(SUM(amount), 2) AS total_amount
FROM po_invoice_lines
GROUP BY 1
ORDER BY total_amount DESC"""
for t in ["po_invoice_lines", "po_lab_usage_before", "po_lab_usage_after", "po_lab_prices"]:
    print(f"{t:22} {spark.table(t).count():>12,} rows")
```

Expected: 10,000,000 invoice lines, 180 usage rows in each snapshot (6 workloads × 30 days) and 4 prices.

## 💵 Task 1: rank the estate by dollars

Join the **before** snapshot to `po_lab_prices` on `sku_name` and `cloud` with the current price, and rank workloads by estimated dollars. Show the owner (`identity_metadata.run_as`) and the team tag next to each.

```sql todo
-- TODO: workload (COALESCE of job_name, notebook_path, warehouse_id, dlt_pipeline_id), run_as, team,
--       total DBUs and est_usd = SUM(usage_quantity * pricing.default), highest est_usd first
```

```sql solution
SELECT COALESCE(u.usage_metadata.job_name, u.usage_metadata.notebook_path,
                u.usage_metadata.warehouse_id, u.usage_metadata.dlt_pipeline_id) AS workload,
       u.identity_metadata.run_as                                              AS run_as,
       u.custom_tags['team']                                                   AS team,
       ROUND(SUM(u.usage_quantity), 1)                                         AS dbus,
       ROUND(SUM(u.usage_quantity * p.pricing.default), 2)                     AS est_usd
FROM po_lab_usage_before u
JOIN po_lab_prices p ON u.sku_name = p.sku_name AND u.cloud = p.cloud AND p.price_end_time IS NULL
GROUP BY ALL
ORDER BY est_usd DESC;
-- Nightly Invoice Prep: about 1,320 DBUs, about $462, run by invoice-prep-sp@example.com, team billing.
-- Next: wh-billing-dashboards at about $147. One job is three times the next workload.
```

```docs
Billable usage system table | https://docs.databricks.com/aws/en/admin/system-tables/billing
```

## 👤 Task 2: how big is the problem, and who owns the rest?

Put two numbers on it before you touch anything: the **share** of the monthly bill that the top workload takes, and the dollars with **no team tag**.

```sql todo
-- TODO 1: the top workload's est_usd as a percent of the whole before snapshot
-- TODO 2: est_usd of rows whose custom_tags has no 'team' key, and which workload that is
```

```sql solution
WITH cost AS (
  SELECT COALESCE(u.usage_metadata.job_name, u.usage_metadata.notebook_path,
                  u.usage_metadata.warehouse_id, u.usage_metadata.dlt_pipeline_id) AS workload,
         u.custom_tags['team'] AS team,
         u.usage_quantity * p.pricing.default AS usd
  FROM po_lab_usage_before u
  JOIN po_lab_prices p ON u.sku_name = p.sku_name AND u.cloud = p.cloud AND p.price_end_time IS NULL
)
SELECT ROUND(100 * SUM(CASE WHEN workload = 'Nightly Invoice Prep' THEN usd END) / SUM(usd), 1) AS top_pct_of_bill,
       ROUND(SUM(CASE WHEN team IS NULL THEN usd END), 2)                                        AS untagged_usd,
       array_join(collect_set(CASE WHEN team IS NULL THEN workload END), ', ')                    AS untagged_workloads
FROM cost;
-- About 55% of the bill is one job. About $90 (the Finance Ad-hoc notebook) has no team: a usage policy is missing.
```

## 🔍 Task 3: diagnose the nightly job

Read the job. The label is built by a registered Python UDF:

```viz code
title: settlement_tier, registered as po_settlement_tier
lang: python
---
def settlement_tier(region, amount):
    if region is None or amount is None:
        return None
    band = "A" if amount >= 500 else "B" if amount >= 100 else "C"
    return region[:2].upper() + "-" + band

spark.udf.register("po_settlement_tier", settlement_tier, StringType())
---
1 | Python | A plain Python function: it runs in a Python worker, not in the engine.
4 | The logic | Two thresholds on `amount`: three bands.
5 | The label | The first two letters of the region, upper-cased, plus the band: `US-A`, `EU-C`.
7 | Registered | Now SQL can call it, on every one of 10 million rows, every night.
```

Run it once, open its profile (**See performance** under the cell), and answer: where does the task time go, how much of it is in Photon, and what forces the fallback?

```python run
# The nightly job, once, so a query profile exists
display(spark.sql(BAD_SQL))
```

```python todo
# TODO: find where Python enters the plan. Run EXPLAIN FORMATTED on BAD_SQL and print the plan lines
#       that mention Python. Then write down your three answers as comments.
```

```python solution
tree = spark.sql("EXPLAIN FORMATTED " + BAD_SQL).first()[0].split("\n\n")[0]
print([line.strip(" +-:*") for line in tree.splitlines() if "Python" in line])
# -> an ArrowEvalPython (or BatchEvalPython) node: the UDF runs in a Python worker.
# 1. Where does the time go? The Python eval operator holds most of the task time; the scan is cheap.
# 2. Photon? The percent of task time in Photon is low, and the profile shows COVERAGE_PHOTON.
# 3. Why? A Python UDF cannot run in Photon. Its logic is UPPER, SUBSTRING and a CASE: all built-ins.
```

```docs
Photon | https://docs.databricks.com/aws/en/compute/photon
Query performance insights | https://docs.databricks.com/aws/en/sql/user/queries/performance-insights
```

## 🛠️ Task 4: rewrite it with built-ins

Write `GOOD_SQL`: the same rollup with `CONCAT`, `UPPER`, `SUBSTRING` and `CASE` instead of the UDF. Then run the check cell. A cost fix that changes the answer is a bug.

```python todo
# TODO: the same columns and grouping as BAD_SQL, without po_settlement_tier
GOOD_SQL = """
SELECT ... AS settlement_tier,
       count(*) AS invoice_lines, ROUND(SUM(amount), 2) AS total_amount
FROM po_invoice_lines
GROUP BY 1
ORDER BY total_amount DESC"""
```

```python solution
GOOD_SQL = """
SELECT concat(upper(substring(region, 1, 2)), '-',
              CASE WHEN amount >= 500 THEN 'A' WHEN amount >= 100 THEN 'B' ELSE 'C' END) AS settlement_tier,
       count(*) AS invoice_lines, ROUND(SUM(amount), 2) AS total_amount
FROM po_invoice_lines
GROUP BY 1
ORDER BY total_amount DESC"""
```

```python run
# Check Task 4: identical result, no Python in the plan
bad, good = spark.sql(BAD_SQL), spark.sql(GOOD_SQL)
same = bad.exceptAll(good).count() == 0 and good.exceptAll(bad).count() == 0
tree = spark.sql("EXPLAIN FORMATTED " + GOOD_SQL).first()[0].split("\n\n")[0]
print("✅ identical result" if same else "❌ the results differ: compare the tiers, counts and totals")
print("✅ no Python node in the plan" if "Python" not in tree else "❌ the plan still calls Python")
display(good)
```

Expected: two ✅ and **12** tiers, `AP-A` to `US-C`: `us-east` and `us-west` both become `US`, so 4 region prefixes × 3 bands.

## ⏱️ Task 5: prove it in task time

Benchmark both with `timed()`, then read `total_task_duration_ms` for each from `system.query.history` with `query_metrics()`.

```python todo
# TODO 1: timed("before: Python UDF", BAD_SQL, runs=2) and timed("after: built-in", GOOD_SQL, runs=3)
# TODO 2: a few minutes later, query_metrics("before: Python UDF") and query_metrics("after: built-in")
#         and compare total_task_duration_ms
```

```python solution
before_s = timed("before: Python UDF", BAD_SQL, runs=2)
after_s = timed("after: built-in", GOOD_SQL, runs=3)
print(f"wall time: {before_s:.1f}s -> {after_s:.1f}s ({before_s / after_s:.1f}x faster)")

# Run this part again after 5 to 10 minutes if it says "No rows yet"
for label in ["before: Python UDF", "after: built-in"]:
    m = query_metrics(label)
    if m is not None:
        display(m.select("start_time", "execution_duration_ms", "total_task_duration_ms"))
# Fewer task-milliseconds for the same answer means fewer DBUs, every night.
```

```viz compare
{"title": "What success looks like",
 "items": [
  {"icon": "🐌", "title": "Before", "sub": "Python UDF", "color": "red", "points": ["Python eval node holds the time", "low % task time in Photon", "`COVERAGE_PHOTON`", "high `total_task_duration_ms`"]},
  {"icon": "🚀", "title": "After", "sub": "built-in expressions", "color": "green", "points": ["✅ no Python node", "✅ Photon near 100%", "✅ same 12 rows", "✅ a fraction of the task time"]}
 ]}
```

```docs
Query history system table | https://docs.databricks.com/aws/en/admin/system-tables/query-history
```

## 🧾 Task 6: prove it in dollars

The after snapshot is November, a month after the fix shipped. Compare the cost per workload before and after: dollars saved and percent saved.

```sql todo
-- TODO: cost per workload in po_lab_usage_before and in po_lab_usage_after (same join),
--       joined on workload: before_usd, after_usd, saved_usd, pct_saved, biggest saving first
```

```sql solution
WITH cost AS (
  SELECT 'before' AS snap, u.* FROM po_lab_usage_before u
  UNION ALL
  SELECT 'after', u.* FROM po_lab_usage_after u
), by_workload AS (
  SELECT c.snap,
         COALESCE(c.usage_metadata.job_name, c.usage_metadata.notebook_path,
                  c.usage_metadata.warehouse_id, c.usage_metadata.dlt_pipeline_id) AS workload,
         SUM(c.usage_quantity * p.pricing.default) AS usd
  FROM cost c
  JOIN po_lab_prices p ON c.sku_name = p.sku_name AND c.cloud = p.cloud AND p.price_end_time IS NULL
  GROUP BY ALL
)
SELECT workload,
       ROUND(SUM(CASE WHEN snap = 'before' THEN usd END), 2) AS before_usd,
       ROUND(SUM(CASE WHEN snap = 'after'  THEN usd END), 2) AS after_usd,
       ROUND(SUM(CASE WHEN snap = 'before' THEN usd ELSE -usd END), 2) AS saved_usd,
       ROUND(100 * SUM(CASE WHEN snap = 'before' THEN usd ELSE -usd END)
                 / SUM(CASE WHEN snap = 'before' THEN usd END), 1) AS pct_saved
FROM by_workload
GROUP BY workload
ORDER BY saved_usd DESC;
-- Nightly Invoice Prep: about $462 -> $84, about $378 saved per month (about 82%). The rest barely moves.

-- Clean up the lab tables:
-- DROP TABLE po_invoice_lines; DROP TABLE po_lab_estate; DROP TABLE po_lab_prices;
-- DROP TABLE po_lab_usage_before; DROP TABLE po_lab_usage_after;
```

## ⚠️ Common mistakes

- ❌ Ranking by DBUs instead of dollars: a warehouse DBU and a jobs DBU have different prices.
- ❌ Tuning before you know the owner and the share of the bill. Two numbers first.
- ❌ "It returns the right answer every night, so it is fine." Correct and expensive is still a defect.
- ❌ Claiming a saving on one wall-clock run. Use a warm-up, several runs and `total_task_duration_ms`.
- ❌ Shipping a rewrite without `exceptAll` in both directions.
- ✅ Measure, diagnose, fix, prove: the same loop for every regression.

## 🧭 Cheat sheet

| Step | Tool |
|---|---|
| Find the target | `usage` ⋈ `list_prices`, `GROUP BY` workload, `ORDER BY` dollars |
| Find the owner | `identity_metadata.run_as`, `custom_tags['team']` |
| Find the cause | query profile: % Photon, top operator, insights; `EXPLAIN` for Python nodes |
| Fix | built-in functions instead of the Python UDF |
| Prove the result | `exceptAll` both ways |
| Prove the saving | `timed()`, `total_task_duration_ms`, then before vs after dollars |
