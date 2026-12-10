---
title: "Demo: cost and cost attribution"
summary: Turn DBUs into dollars and give every dollar an owner. Join system.billing.usage to system.billing.list_prices on a billing snapshot you build yourself, rank cost by workload, user, team and product, avoid the expired-price trap, measure untagged serverless spend and see how serverless usage policies tag it, run the same query on your real billing data if you can read it, and use total_task_duration_ms from system.query.history as the immediate proxy.
icon: 💰
level: Advanced
minutes: 30
group: Compute and cost
kind: demo
tags: [Cost, system.billing.usage, list_prices, Tags, Serverless usage policies, Query history]
---
# Demo: cost and cost attribution

> Every lesson so far judged a change on two numbers: latency and DBUs per run. This demo turns the DBUs into dollars, and the dollars into a workload, a person and a team you can talk to.

**The one idea to remember:** cost is **one join**, `system.billing.usage` × `system.billing.list_prices`, and everything else is the `GROUP BY`. Whatever has no tag cannot be charged back, so tag serverless work with a usage policy **before** it runs.

## 💰 From DBUs to dollars

```viz flow
{"title": "The cost join",
 "nodes": [{"icon": "🧾", "title": "billing.usage", "sub": "DBUs per record", "color": "blue", "items": ["sku_name, cloud", "usage_quantity", "who, what, tags"]},
           {"icon": "🏷️", "title": "billing.list_prices", "sub": "price per DBU", "color": "amber", "items": ["per sku_name and cloud", "effective-dated rows"]},
           {"icon": "💵", "title": "Cost", "sub": "usage_quantity x pricing.default", "color": "green"},
           {"icon": "📊", "title": "GROUP BY", "sub": "the question", "color": "purple", "items": ["workload, user, team", "product, day, mode"]}],
 "edges": ["join on sku_name + cloud", "current price", "sum"],
 "steps": [
  {"label": "Usage", "focus": [0], "note": "One row per usage record: DBUs consumed (`usage_quantity`), the SKU, and metadata about who and what."},
  {"label": "Price", "focus": [1], "note": "Prices are rows with a start and an end time. The current price has `price_end_time IS NULL`."},
  {"label": "Multiply", "focus": [2], "note": "`SUM(usage_quantity * pricing.default)` is the estimated cost at list price. Your contract price can differ."},
  {"label": "Group", "focus": [3], "note": "Rank by workload to find where a tuning hour pays back most. Group by tags to charge teams."}
 ]}
```

```sim performance-storyboard#cost
title: From DBUs to dollars
height: 720
caption: Follow a usage record through the price join, then switch the tags off and watch the spend become unattributable.
```

```docs
Billable usage system table | https://docs.databricks.com/aws/en/admin/system-tables/billing
Pricing system table | https://docs.databricks.com/aws/en/admin/system-tables/pricing
```

## 🔑 Can you read the billing tables?

The system tables must be enabled, and an admin must grant you `SELECT`. Billing rows land hours after the work runs. This demo therefore uses a **snapshot you own**, with the same column names, and runs the real query at the end when you have access.

<!--HELPERS-->

```python run
# Which system tables can you read? Nothing fails: missing access is explained.
perf_tables()
for t in ["system.billing.usage", "system.billing.list_prices", "system.query.history"]:
    ok = safe_system_sql(f"SELECT 1 FROM {t} LIMIT 1", t) is not None
    print(f"{t:30} {'readable' if ok else 'not readable: the cells below use the snapshot'}")
```

Expected: either `readable` for each table, or an explanation for the ones you cannot read. Both are fine for this demo.

```docs
Monitor costs using system tables | https://docs.databricks.com/aws/en/admin/usage/system-tables
```

## 🧪 A billing snapshot you own

Eight workloads over 14 days, shaped like `system.billing.usage` (a subset of its columns). The prices are illustrative, not real list prices.

```sql run
-- po_billing_usage: 8 workloads x 14 days, columns named as in system.billing.usage
CREATE OR REPLACE TABLE po_billing_usage AS
WITH w AS (
  SELECT * FROM VALUES
    ('Nightly Orders ETL', 'job',       'JOBS',        'PREMIUM_JOBS_SERVERLESS_COMPUTE',        'etl-sp@example.com',  'data-eng',   'orders',    20.0, 'PERFORMANCE_OPTIMIZED', true),
    ('Hourly Events Load', 'job',       'JOBS',        'PREMIUM_JOBS_SERVERLESS_COMPUTE',        'etl-sp@example.com',  'data-eng',   'events',     6.0, 'STANDARD',              true),
    ('Sales Dashboards',   'warehouse', 'SQL',         'PREMIUM_SQL_SERVERLESS_COMPUTE',         'analyst@example.com', 'analytics',  'sales-bi',  10.0, NULL,                    true),
    ('Revenue Pipeline',   'pipeline',  'DLT',         'PREMIUM_DLT_SERVERLESS_COMPUTE',         'etl-sp@example.com',  'data-eng',   'revenue',    5.0, 'PERFORMANCE_OPTIMIZED', true),
    ('Perf Course',        'notebook',  'INTERACTIVE', 'PREMIUM_INTERACTIVE_SERVERLESS_COMPUTE', 'you@example.com',     'curriculum', 'perf',       3.0, NULL,                    true),
    ('Ad-hoc Exploration', 'notebook',  'INTERACTIVE', 'PREMIUM_INTERACTIVE_SERVERLESS_COMPUTE', 'analyst@example.com', NULL,         NULL,         3.0, NULL,                    true),
    ('Churn Scoring',      'job',       'JOBS',        'PREMIUM_JOBS_SERVERLESS_COMPUTE',        'ds-sp@example.com',   NULL,         NULL,         3.5, 'PERFORMANCE_OPTIMIZED', true),
    ('Legacy Scala Job',   'job',       'JOBS',        'PREMIUM_JOBS_COMPUTE',                   'etl-sp@example.com',  'data-eng',   'legacy',     5.0, NULL,                    false)
  AS w(name, kind, product, sku_name, run_as, team, project, base_dbu, perf_target, is_serverless)
), d AS (
  SELECT explode(sequence(DATE'2026-11-01', DATE'2026-11-14', INTERVAL 1 DAY)) AS usage_date
)
SELECT md5(concat(w.name, CAST(d.usage_date AS STRING)))                    AS record_id,
       'AWS'                                                                AS cloud,
       w.sku_name,
       d.usage_date,
       CAST(d.usage_date AS TIMESTAMP)                                      AS usage_start_time,
       CAST(d.usage_date AS TIMESTAMP) + INTERVAL 1 DAY                     AS usage_end_time,
       'DBU'                                                                AS usage_unit,
       CAST(round(w.base_dbu * (0.85 + pmod(hash(w.name, d.usage_date), 300) / 1000.0)
                  * CASE WHEN w.name = 'Sales Dashboards' AND d.usage_date = DATE'2026-11-14' THEN 3 ELSE 1 END, 4)
            AS DECIMAL(38,18))                                              AS usage_quantity,
       w.product                                                            AS billing_origin_product,
       CASE WHEN w.team IS NULL THEN CAST(map() AS MAP<STRING, STRING>)
            ELSE map('team', w.team, 'project', w.project) END              AS custom_tags,
       named_struct('run_as', w.run_as)                                     AS identity_metadata,
       named_struct(
         'job_id',          CASE WHEN w.kind = 'job' THEN concat('job-', lower(replace(w.name, ' ', '-'))) END,
         'job_name',        CASE WHEN w.kind = 'job' THEN w.name END,
         'warehouse_id',    CASE WHEN w.kind = 'warehouse' THEN concat('wh-', lower(replace(w.name, ' ', '-'))) END,
         'dlt_pipeline_id', CASE WHEN w.kind = 'pipeline' THEN concat('pl-', lower(replace(w.name, ' ', '-'))) END,
         'notebook_path',   CASE WHEN w.kind = 'notebook' THEN concat('/Workspace/Users/', w.run_as, '/', w.name) END,
         'usage_policy_id', CASE WHEN w.is_serverless AND w.team IS NOT NULL THEN concat('policy-', w.team) END
       )                                                                    AS usage_metadata,
       named_struct('is_serverless', w.is_serverless, 'is_photon', true,
                    'performance_target', w.perf_target)                    AS product_features
FROM w CROSS JOIN d;

-- po_list_prices: one current price per SKU, plus one expired price (a trap for later)
CREATE OR REPLACE TABLE po_list_prices AS
SELECT 'AWS' AS cloud, sku_name, 'USD' AS currency_code, 'DBU' AS usage_unit,
       CAST(start_ts AS TIMESTAMP) AS price_start_time,
       CAST(end_ts AS TIMESTAMP)   AS price_end_time,
       named_struct('default', CAST(price AS DECIMAL(38,18))) AS pricing
FROM VALUES
  ('PREMIUM_JOBS_SERVERLESS_COMPUTE',        0.35, '2026-01-01', NULL),
  ('PREMIUM_JOBS_SERVERLESS_COMPUTE',        0.45, '2025-01-01', '2026-01-01'),
  ('PREMIUM_SQL_SERVERLESS_COMPUTE',         0.70, '2026-01-01', NULL),
  ('PREMIUM_DLT_SERVERLESS_COMPUTE',         0.35, '2026-01-01', NULL),
  ('PREMIUM_INTERACTIVE_SERVERLESS_COMPUTE', 0.75, '2026-01-01', NULL),
  ('PREMIUM_JOBS_COMPUTE',                   0.15, '2026-01-01', NULL)
AS t(sku_name, price, start_ts, end_ts);

SELECT count(*) AS usage_rows, round(sum(usage_quantity), 1) AS dbus FROM po_billing_usage;
```

Expected: **112** usage rows (8 × 14) and about 800 DBUs.

## 🧮 The dollarize join

The workload name sits in a different field per product: `job_name` for jobs, `notebook_path` for serverless notebooks, `warehouse_id` and `dlt_pipeline_id` for warehouses and pipelines.

```sql run
-- Cost per workload: usage x current list price
SELECT COALESCE(u.usage_metadata.job_name, u.usage_metadata.notebook_path,
                u.usage_metadata.warehouse_id, u.usage_metadata.dlt_pipeline_id) AS workload,
       ROUND(SUM(u.usage_quantity), 1)                                         AS dbus,
       ROUND(SUM(u.usage_quantity * p.pricing.default), 2)                     AS est_usd
FROM po_billing_usage u
JOIN po_list_prices p
  ON u.sku_name = p.sku_name
 AND u.cloud = p.cloud
 AND p.price_end_time IS NULL
GROUP BY 1
ORDER BY est_usd DESC;
```

Expected: `wh-sales-dashboards` first with about 160 DBUs and about $112, then `Nightly Orders ETL` with about 280 DBUs but only about $98. The **dollar** ranking differs from the **DBU** ranking because SKUs have different prices per DBU. Rank on dollars.

> 🎯 **Exam tip:** "which job cost the most last month?" means `usage` joined to `list_prices` on `sku_name` **and** `cloud`, multiplied, grouped by `usage_metadata.job_id` or `job_name`. DBUs alone are not dollars.

```docs
Monitor job costs with system tables | https://docs.databricks.com/aws/en/admin/system-tables/jobs-cost
```

## 👤 Who and what: the attribution keys

| Column | Answers |
|---|---|
| `identity_metadata.run_as` | which user or service principal ran it |
| `usage_metadata.job_id`, `job_name`, `notebook_path`, `warehouse_id`, `dlt_pipeline_id` | which workload (only the fields of that product are filled) |
| `billing_origin_product` | which product: `JOBS`, `SQL`, `DLT`, `INTERACTIVE`, ... |
| `custom_tags`, `usage_metadata.usage_policy_id` | which team or project, and which serverless usage policy tagged it |

```sql run
-- Same join, three different GROUP BYs
WITH cost AS (
  SELECT u.*, u.usage_quantity * p.pricing.default AS usd
  FROM po_billing_usage u
  JOIN po_list_prices p ON u.sku_name = p.sku_name AND u.cloud = p.cloud AND p.price_end_time IS NULL
)
SELECT 'user' AS dimension, identity_metadata.run_as AS owner, ROUND(SUM(usd), 2) AS est_usd FROM cost GROUP BY 1, 2
UNION ALL
SELECT 'team', coalesce(custom_tags['team'], '(untagged)'), ROUND(SUM(usd), 2) FROM cost GROUP BY 1, 2
UNION ALL
SELECT 'product', billing_origin_product, ROUND(SUM(usd), 2) FROM cost GROUP BY 1, 2
ORDER BY dimension, est_usd DESC;
```

Expected: `etl-sp@example.com` is the most expensive identity (about $160), `data-eng` the most expensive team, and an `(untagged)` team row of about $50 that nobody owns.

## 🪤 The price filter trap

`list_prices` keeps old prices as rows with an end time. Join without a time condition and every usage row matches **every** price its SKU ever had.

```sql run
-- Three ways to pick the price; only two of them are right
SELECT
  (SELECT ROUND(SUM(u.usage_quantity * p.pricing.default), 2)
     FROM po_billing_usage u JOIN po_list_prices p
       ON u.sku_name = p.sku_name AND u.cloud = p.cloud AND p.price_end_time IS NULL)  AS current_price,
  (SELECT ROUND(SUM(u.usage_quantity * p.pricing.default), 2)
     FROM po_billing_usage u JOIN po_list_prices p
       ON u.sku_name = p.sku_name AND u.cloud = p.cloud
      AND u.usage_start_time >= p.price_start_time
      AND (p.price_end_time IS NULL OR u.usage_start_time < p.price_end_time))       AS price_at_usage_time,
  (SELECT ROUND(SUM(u.usage_quantity * p.pricing.default), 2)
     FROM po_billing_usage u JOIN po_list_prices p
       ON u.sku_name = p.sku_name AND u.cloud = p.cloud)                              AS no_filter_wrong;
```

Expected: the first two are equal (all usage is from November 2026, after the price change). `no_filter_wrong` is higher: every serverless jobs row was counted twice, at both prices. For history across a price change, use the time-range join.

## 🏷️ Tags and serverless usage policies

Classic clusters carry the tags you set on them. Serverless has no cluster you own, so the tags come from a **serverless usage policy** (formerly *budget policy*): an admin defines it with tags and assigns it to users and groups.

```viz flow
{"title": "How a policy tag reaches the bill",
 "nodes": [{"icon": "🛠️", "title": "Admin", "sub": "creates the policy", "color": "navy", "items": ["tags: team, project"]},
           {"icon": "👥", "title": "Users and groups", "sub": "assigned to it", "color": "blue"},
           {"icon": "☁️", "title": "Serverless work", "sub": "notebook, job, pipeline", "color": "teal"},
           {"icon": "🧾", "title": "billing.usage", "sub": "custom_tags", "color": "green", "items": ["usage_metadata.usage_policy_id"]}],
 "edges": ["assign", "run", "tags land"],
 "steps": [
  {"label": "Define", "focus": [0], "note": "Settings, Compute, Serverless usage policies: name the policy and add the tags you bill on. Keep the values few and normalized."},
  {"label": "Assign", "focus": [1], "note": "A user with one policy gets it on new notebooks, jobs and pipelines automatically. With several, they choose."},
  {"label": "Run", "focus": [2], "note": "The policy applies to usage that starts **after** it is set. Past usage stays untagged, and classic compute is not tagged by it."},
  {"label": "Report", "focus": [3], "note": "The tags appear in `custom_tags`; group by them to charge back."}
 ]}
```

```sql run
-- The attribution gap: serverless spend with and without a team tag
SELECT CASE WHEN u.custom_tags['team'] IS NULL THEN 'untagged: nobody owns it' ELSE 'tagged' END AS attribution,
       count(DISTINCT COALESCE(u.usage_metadata.job_name, u.usage_metadata.notebook_path,
                               u.usage_metadata.warehouse_id, u.usage_metadata.dlt_pipeline_id)) AS workloads,
       ROUND(SUM(u.usage_quantity * p.pricing.default), 2) AS est_usd
FROM po_billing_usage u
JOIN po_list_prices p ON u.sku_name = p.sku_name AND u.cloud = p.cloud AND p.price_end_time IS NULL
WHERE u.product_features.is_serverless
GROUP BY 1;
```

Expected: two untagged workloads (`Ad-hoc Exploration`, `Churn Scoring`), about $50 with no owner, next to about $300 tagged. The fix is organizational: a policy for those users, not a change to a query.

```docs
Serverless usage policies | https://docs.databricks.com/aws/en/admin/usage/budget-policies
Usage detail tags | https://docs.databricks.com/aws/en/admin/account-settings/usage-detail-tags
```

## 📡 Your real bill

The same join on the real tables, for your own usage of the last 30 days. Prices are matched to the time of use.

```python run
# Your own cost from system.billing (needs SELECT on system.billing.usage and system.billing.list_prices)
LIVE = """
SELECT u.usage_date, u.billing_origin_product AS product,
       COALESCE(u.usage_metadata.job_name, u.usage_metadata.notebook_path,
                u.usage_metadata.warehouse_id, u.usage_metadata.dlt_pipeline_id) AS workload,
       ROUND(SUM(u.usage_quantity), 3)                      AS dbus,
       ROUND(SUM(u.usage_quantity * p.pricing.default), 2)  AS est_list_usd
FROM system.billing.usage u
JOIN system.billing.list_prices p
  ON u.sku_name = p.sku_name AND u.cloud = p.cloud AND p.currency_code = 'USD'
 AND u.usage_start_time >= p.price_start_time
 AND (p.price_end_time IS NULL OR u.usage_start_time < p.price_end_time)
WHERE u.identity_metadata.run_as = current_user()
  AND u.usage_date >= current_date() - INTERVAL 30 DAYS
GROUP BY ALL
ORDER BY u.usage_date DESC, est_list_usd DESC
LIMIT 20"""
live = safe_system_sql(LIVE, "system.billing.usage and system.billing.list_prices")
if live is not None:
    display(live)
```

Expected with access: your notebook paths (this course among them) with small DBU amounts. Today's work is usually not there yet. Without access: the explanation, and the snapshot above stands in.

## ⏱️ The immediate proxy: total_task_duration_ms

Billing lands hours later. `system.query.history` lands in minutes and has `total_task_duration_ms`: the time all tasks ran, summed over all cores. On serverless the compute you pay for follows task time, not wall time.

```python run
# One query, timed: wall time vs summed task time
COST_SQL = """
SELECT c.country, round(sum(o.amount), 2) AS revenue
FROM po_orders o JOIN po_customers c ON o.customer_id = c.customer_id
GROUP BY c.country"""
timed("proxy: revenue by country", COST_SQL, runs=2)
```

```python run
# Read it back from system.query.history (run again if empty: it lags 5 to 10 minutes)
m = query_metrics("proxy: revenue by country")
if m is not None:
    display(m.selectExpr("start_time", "execution_duration_ms AS wall_ms", "total_task_duration_ms AS task_ms",
                         "round(try_divide(total_task_duration_ms, execution_duration_ms), 1) AS cores_busy_on_average"))
```

Expected: `task_ms` many times `wall_ms`: a few seconds of wall time can be a minute of task time spread over many cores. Compare two versions of a query on `task_ms`, then confirm in dollars when billing lands.

> 🎯 **Exam tip:** wall-clock time does not predict cost. A faster query that uses many more cores can cost more. Use `total_task_duration_ms` for the A/B test now, billing tables for the dollars later.

```docs
Query history system table | https://docs.databricks.com/aws/en/admin/system-tables/query-history
```

## Exercise 1: does standard mode pay off?

`po_billing_usage` has two serverless jobs with different performance modes. **Predict** which mode has the lower price per DBU in this snapshot, then compute DBUs, dollars and dollars per day per mode for the serverless `JOBS` rows.

```sql todo
-- TODO: for serverless JOBS rows, group by product_features.performance_target and show
--       distinct jobs, total DBUs, est_usd and est_usd per day (14 days)
```

```sql solution
SELECT u.product_features.performance_target AS mode,
       count(DISTINCT u.usage_metadata.job_name)               AS jobs,
       ROUND(SUM(u.usage_quantity), 1)                         AS dbus,
       ROUND(SUM(u.usage_quantity * p.pricing.default), 2)     AS est_usd,
       ROUND(SUM(u.usage_quantity * p.pricing.default) / 14, 2) AS est_usd_per_day
FROM po_billing_usage u
JOIN po_list_prices p ON u.sku_name = p.sku_name AND u.cloud = p.cloud AND p.price_end_time IS NULL
WHERE u.billing_origin_product = 'JOBS' AND u.product_features.is_serverless
GROUP BY 1
ORDER BY est_usd DESC;
-- Trick question: both modes use the same SKU and price per DBU here. Standard mode saves money by
-- consuming FEWER DBUs for the same work, so compare DBUs per run of the same job before and after the switch.

-- Clean up the snapshot of this demo:
-- DROP TABLE po_billing_usage; DROP TABLE po_list_prices;
```

## ⚠️ Common mistakes

- ❌ Reporting DBUs as cost. Multiply by the price of the right SKU and cloud.
- ❌ Joining `list_prices` without `price_end_time IS NULL` or a time range: old prices multiply the rows.
- ❌ Expecting serverless spend to tag itself, or a new policy to tag past usage. Tags apply from the moment the policy is set.
- ❌ Judging a cost fix on wall time. Use `total_task_duration_ms`, then the bill.
- ⚠️ List price is an estimate; discounts and contracts change the real number.
- ✅ Rank by dollars, find the owner, then profile the top workload.

## 🧭 Cheat sheet

| Question | Query |
|---|---|
| Cost of anything | `usage` ⋈ `list_prices` on `sku_name`, `cloud`, current or time-range price; `SUM(usage_quantity * pricing.default)` |
| Per job / notebook / warehouse | `usage_metadata.job_name`, `notebook_path`, `warehouse_id` |
| Per person | `identity_metadata.run_as` |
| Per team | `custom_tags['team']`, set by a serverless usage policy or cluster and job tags |
| Which mode ran | `product_features.performance_target` |
| Cost signal right now | `system.query.history.total_task_duration_ms` |
