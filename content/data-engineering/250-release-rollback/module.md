---
title: "Failed releases: rolling back code and data"
summary: Promote one pipeline from dev to prod with a bundle, tell a failed deploy from a bad release, and recover a table that a bad release already wrote to, then prove the data is right again.
icon: ⏪
level: Advanced
minutes: 14
group: Reliability and recovery
tags: [Bundles, Rollback, Time travel, RESTORE, Rewind, Incident response]
---
# Failed releases: rolling back code and data

> Release v1.4.0 passed every check, deployed to prod, and ran overnight. In the morning one region is missing from the revenue report. Redeploying v1.3.0 takes two minutes. The wrong rows are still in the table.

**The one idea to remember:** rolling back code does **not** roll back data. Rows a bad release wrote stay in the table until you restore or repair them, and the cheap way to do that is prepared **before** the release.

## 💡 Two ways a release fails

```viz compare
{"title": "Which kind of failure is it?",
 "items": [
  {"icon": "🧱", "title": "The deploy fails", "sub": "validate or deploy returns an error", "color": "amber",
   "points": ["Bad YAML, a missing variable or permission", "An interrupted deploy leaves a lock behind", "✅ Nothing ran, so **no data changed**", "Fix and redeploy; `--force-lock` only for a stale lock"],
   "foot": "Annoying, but harmless to data"},
  {"icon": "🔥", "title": "The deploy succeeds, the logic is wrong", "sub": "a wrong filter, join or expectation", "color": "red",
   "points": ["All checks pass, the pipeline runs", "❌ Wrong rows land in prod tables", "❌ Gold tables and dashboards pick them up", "Needs a code rollback **and** a data rollback"],
   "foot": "The case this module is about"}
 ]}
```

The first kind is a build problem. The second kind is an incident: the cost grows with every run until someone stops it.

```docs
Bundle commands | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## 🚚 Promote one bundle with a release tag

The same bundle goes to every target. `dev` uses `mode: development`. `staging` and `prod` use `mode: production`, their own `catalog` and `schema` variables, and `run_as` a service principal. A release tag deploys one exact commit to prod.

```viz code
title: .github/workflows/release.yml
lang: yaml
---
name: release-prod
on: {push: {tags: ["v*"]}}
concurrency: prod-deploy
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: prod
    steps:
      - uses: actions/checkout@v4
      - uses: databricks/setup-cli@main
      - run: databricks bundle validate -t prod
      - run: databricks bundle plan -t prod
      - run: databricks bundle deploy -t prod
      - run: databricks bundle run -t prod orders_pipeline
---
2 | trigger | Pushing a tag such as `v1.4.0` starts the release. The tag is your **save point** for a later rollback.
3 | concurrency | Only one prod deploy at a time, so two releases never race.
7 | environment | A GitHub environment holds the service principal credentials (OAuth, ideally workload identity federation) and can require an approval.
10 | setup-cli | The official action installs the Databricks CLI.
11-12 | check | `validate` parses the bundle. `plan` lists what will be created, changed or **deleted** before anything happens.
13-14 | ship | Deploy the same files that ran in staging, then start the pipeline.
```

Declarative Automation Bundles were called Databricks Asset Bundles until March 2026. The CLI is still `databricks bundle`.

```docs
CI/CD with GitHub Actions | https://docs.databricks.com/aws/en/dev-tools/ci-cd/github
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
Bundle variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## ⏪ Rolling back code

There is no `bundle rollback` command. You either redeploy the last good tag or roll forward with a revert.

```bash
# Option 1: redeploy the last good release (or rerun the release workflow on that tag)
git checkout v1.3.0
databricks bundle deploy -t prod

# Option 2: roll forward: undo the bad commit and release a new tag
git revert <bad-commit-sha>
git tag v1.4.1 && git push origin v1.4.1

# Only if a crashed deploy left a stale lock behind
databricks bundle deploy -t prod --force-lock
```

- **Deployment history** (Beta, CLI 1.23.0+) shows who deployed which commit and which resources changed. It helps impact analysis. It cannot restore anything.
- Deploys are declarative: a resource missing from the old tag's config is **deleted** from the workspace.

```docs
Bundle deployment history | https://docs.databricks.com/aws/en/dev-tools/bundles/deployments
Bundles FAQ | https://docs.databricks.com/aws/en/dev-tools/bundles/faqs
```

## 🌙 A bad release night

Step through the incident. Watch what the code rollback fixes and what it does not.

```viz timeline
{"title": "v1.4.0: a wrong filter in the silver layer",
 "items": [
  {"label": "18:00", "title": "Tag v1.4.0", "sub": "CI all green", "color": "navy", "note": "Validate, unit tests, `plan` and the staging run all pass. The new filter keeps only three of the four regions, and no test covers **LATAM**."},
  {"label": "02:00", "title": "Nightly run", "sub": "writes to prod", "color": "red", "note": "Silver drops every LATAM order. Gold aggregates what is left. Dashboards refresh with the wrong numbers."},
  {"label": "08:30", "title": "Report looks wrong", "sub": "LATAM revenue is 0", "color": "amber", "note": "A business user notices first. Every hour of delay means more consumers have read bad data."},
  {"label": "08:40", "title": "Stop", "sub": "pause the schedule", "color": "gray", "note": "Pause the job or pipeline trigger before anything else, so no new bad rows are written."},
  {"label": "09:00", "title": "Code rollback", "sub": "redeploy v1.3.0", "color": "blue", "note": "The **code** is right again. The **tables** still hold last night's output. The next run only processes new data, so the missing LATAM rows never come back by themselves."},
  {"label": "09:30", "title": "Data rollback", "sub": "restore, then replay", "color": "purple", "note": "Return the tables to their pre-release state (Rewind, RESTORE, a snapshot or a full refresh), then rerun with v1.3.0 to reprocess the night."},
  {"label": "10:30", "title": "Validate, re-enable", "sub": "then tell consumers", "color": "green", "note": "Compare with the snapshot and the source, check the history, then resume the schedule and tell report owners which numbers changed."}
 ]}
```

```docs
Work with table history | https://docs.databricks.com/aws/en/tables/history
```

## 🧰 Data rollback depends on the table type

| Tool | Plain Delta table | Streaming table | Materialized view |
|---|---|---|---|
| Time travel read | ✅ | ⚠️ documented, test it first | ❌ |
| `RESTORE TABLE` | ✅ | ❌ reported as not allowed | ❌ |
| `DEEP CLONE` backup | ✅ | ⚠️ unclear: use CTAS | ⚠️ use CTAS |
| Rewind (Beta) | ❌ pipelines only | ✅ | ✅ |
| Full refresh of selected tables | ❌ not a pipeline table | ✅ if the source can be re-read | ✅ |
| Targeted `DELETE` / `MERGE` | ✅ | ⚠️ downstream streams need `skipChangeCommits` | ❌ next refresh overwrites it |

> The streaming table cells marked ⚠️ or "reported" come from mixed sources. Try them on a copy in your workspace before you put them in a runbook.

```docs
RESTORE | https://docs.databricks.com/aws/en/sql/language-manual/delta-restore
Clone a table | https://docs.databricks.com/aws/en/tables/operations/clone
Full refresh of streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
```

## ⏮️ Rewind (Beta): undo for a pipeline

`RESTORE` rolls back one table, but its flows still treat the data as processed, so you end up writing ad hoc backfills. Rewind rolls back **every table and flow of the pipeline together**: table versions, offsets, checkpoints and state. Fix the code first; the next update replays the rewound data, so a backfill is often unnecessary. Beta: Preview channel and `pipelines.rewind.betaEnabled = true`. The call below is display-only.

```viz code
title: rewind.json  (POST /api/2.0/pipelines/<pipeline-id>/updates)
lang: json
---
{
  "cause": "USER_ACTION",
  "rewind_spec": {
    "rewind_point_id": "<id of a rewind_summary event>",
    "datasets": [
      {"identifier": "prod_retail.sales.orders_silver",
       "cascade": true,
       "reset_checkpoints": true}
    ],
    "dry_run": true
  }
}
---
4 | point | A `rewind_summary` event in the event log. Points are made about once an hour and kept **7 days**. `rewind_timestamp` is the alternative.
6-8 | datasets | `cascade` rewinds everything downstream in the same pipeline. `reset_checkpoints` makes replay reprocess from the point.
10 | dry run | Validates without changing a table. Send it again with `false`, then start a normal update to replay.
1-12 | limits | Not past a full refresh, fails if `VACUUM` or source retention removed the data, one pipeline only. It restores **no** code, config, parameters or grants, and readers outside the pipeline see it as just another update: tell them.
```

```docs
Rewind and replay a pipeline | https://docs.databricks.com/aws/en/ldp/rewind
Blog: Incremental rewind for Spark Declarative Pipelines | https://www.databricks.com/blog/incremental-rewind-spark-declarative-pipelines
Pipeline updates and refresh selection | https://docs.databricks.com/aws/en/ldp/updates
```

## 📋 The runbook

```viz flow
{"title": "After a bad release",
 "nodes": [{"icon": "⏸️", "title": "Stop", "sub": "pause triggers", "color": "gray"},
           {"icon": "🔎", "title": "Assess", "sub": "what, since when", "color": "amber"},
           {"icon": "⏪", "title": "Code rollback", "sub": "last good tag", "color": "blue"},
           {"icon": "🩹", "title": "Data rollback", "sub": "per table type", "color": "purple"},
           {"icon": "✅", "title": "Validate", "sub": "then re-enable", "color": "green"}],
 "steps": [
  {"label": "Stop", "focus": [0], "note": "Pause the schedule or trigger. A running bad release keeps writing."},
  {"label": "Assess", "focus": [1], "note": "Deployment history: which commit, when. Event log and `DESCRIBE HISTORY`: which tables, which versions, how many rows. Lineage: who reads them."},
  {"label": "Code rollback", "focus": [2], "note": "Redeploy the previous tag to prod. If v1.4 changed a streaming query incompatibly, v1.3 may need a full refresh too."},
  {"label": "Data rollback", "focus": [3], "note": "In this order: **Rewind** to a pre-release point; else a **full refresh** of the affected silver and gold tables if the source can be re-read; plain Delta tables: **RESTORE** or a targeted `MERGE` from the pre-release version."},
  {"label": "Validate", "focus": [4], "note": "Expectation metrics, row counts against the source, `EXCEPT` against the snapshot, key checks. Only then resume the schedule and tell consumers."}
 ]}
```

```docs
Monitor the event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
```

## 🧪 Try it: a bad release on a gold table

```dataset retail
```

Pipelines and bundles are display-only here, so we act out the release on a plain Delta table. Two temp views stand for the code of v1.3 and v1.4.

```sql run
-- The code of two releases: v1.4 adds a region filter that forgets LATAM
CREATE OR REPLACE TEMP VIEW rb_v13 AS
SELECT c.region, trunc(o.order_date, 'MM') AS order_month, count(*) AS orders,
       round(sum(CAST(o.quantity * p.unit_price * (1 - o.discount) AS DECIMAL(18,4))), 2) AS revenue
FROM fact_orders o
JOIN dim_customer c USING (customer_id)
JOIN dim_product p USING (product_id)
WHERE o.status = 'COMPLETED'
GROUP BY ALL;

CREATE OR REPLACE TEMP VIEW rb_v14 AS
SELECT * FROM rb_v13 WHERE region IN ('EMEA', 'North America', 'APAC');
```

```sql run
-- v1.3 in prod: gold holds every month up to August 2026
CREATE OR REPLACE TABLE rb_gold_region_month AS
SELECT * FROM rb_v13 WHERE order_month < '2026-09-01';

-- Before the next release: a snapshot
CREATE OR REPLACE TABLE rb_gold_snapshot DEEP CLONE rb_gold_region_month;
```

```python run
# Write down the pre-release version for the release notes
pre_release = spark.sql("DESCRIBE HISTORY rb_gold_region_month").selectExpr("max(version)").first()[0]
print("pre-release version:", pre_release)
```

```sql run
-- Release v1.4 runs overnight and appends September and October
INSERT INTO rb_gold_region_month
SELECT * FROM rb_v14 WHERE order_month >= '2026-09-01';

DESCRIBE HISTORY rb_gold_region_month;
```

```sql run
-- Assess: what does v1.3 logic expect that the table does not have?
SELECT * FROM rb_v13 EXCEPT SELECT * FROM rb_gold_region_month
ORDER BY order_month;
```

```python run
# Data rollback: back to the pre-release version, then replay the nights with v1.3
spark.sql(f"RESTORE TABLE rb_gold_region_month TO VERSION AS OF {pre_release}")
spark.sql("INSERT INTO rb_gold_region_month SELECT * FROM rb_v13 WHERE order_month >= '2026-09-01'")
display(spark.sql("DESCRIBE HISTORY rb_gold_region_month").select("version", "operation", "operationMetrics"))
```

```sql run
-- Validate: both directions must return no rows
SELECT 'missing' AS problem, * FROM (SELECT * FROM rb_v13 EXCEPT SELECT * FROM rb_gold_region_month)
UNION ALL
SELECT 'extra', * FROM (SELECT * FROM rb_gold_region_month EXCEPT SELECT * FROM rb_v13);
```

> `RESTORE` is itself a new commit. The bad version stays in the history, so you can still read it to tell consumers what changed.

## 🛡️ Make the next rollback cheap

```viz compare
{"title": "Prepare before you release",
 "items": [
  {"icon": "🧪", "title": "Write-audit-publish", "sub": "staging first", "color": "teal",
   "points": ["Same bundle, a staging target or schema", "Run, compare with prod, then promote", "Not an official Databricks page: a team pattern"]},
  {"icon": "📸", "title": "Pre-release snapshot", "sub": "a known good copy", "color": "blue",
   "points": ["`DEEP CLONE` for plain Delta tables", "CTAS for pipeline tables", "Note versions and the rewind point in the release notes"]},
  {"icon": "⏳", "title": "Retention", "sub": "history must outlive detection", "color": "purple",
   "points": ["`delta.logRetentionDuration`: 30 days by default", "`delta.deletedFileRetentionDuration`: 7 days by default", "Longer than it takes to notice a bug"]},
  {"icon": "🚨", "title": "Fail fast, protect bronze", "sub": "stop bad writes", "color": "red",
   "points": ["`FAIL UPDATE` expectations on critical rules", "`pipelines.reset.allowed = false` on bronze", "A failed run is cheaper than wrong data"]}
 ]}
```

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
Pipeline properties | https://docs.databricks.com/aws/en/ldp/properties
VACUUM | https://docs.databricks.com/aws/en/sql/language-manual/delta-vacuum
```

## Exercise 1: what does a code-only rollback leave?

The starter acts out three nights: v1.3 up to August, the v1.4 bug in September, then v1.3 redeployed for October. **Before** you query, write your prediction as a comment: which `(region, order_month)` rows are missing now?

```sql todo
-- Three nights: v1.3, then the v1.4 bug, then v1.3 again (a code-only rollback)
CREATE OR REPLACE TEMP VIEW rb_ex_v13 AS
SELECT c.region, trunc(o.order_date, 'MM') AS order_month, count(*) AS orders
FROM fact_orders o JOIN dim_customer c USING (customer_id)
WHERE o.status = 'COMPLETED'
GROUP BY ALL;
CREATE OR REPLACE TEMP VIEW rb_ex_v14 AS
SELECT * FROM rb_ex_v13 WHERE region IN ('EMEA', 'North America', 'APAC');

CREATE OR REPLACE TABLE rb_ex_gold AS SELECT * FROM rb_ex_v13 WHERE order_month < '2026-09-01';
INSERT INTO rb_ex_gold SELECT * FROM rb_ex_v14 WHERE order_month = '2026-09-01';
INSERT INTO rb_ex_gold SELECT * FROM rb_ex_v13 WHERE order_month = '2026-10-01';

-- TODO 1: your prediction, as a comment
-- TODO 2: list the rows v1.3 would produce that rb_ex_gold does not have
-- TODO 3: repair only what is missing
```

```sql solution
-- Prediction: only LATAM for September. October ran with the fixed code.
SELECT * FROM rb_ex_v13 WHERE order_month < '2026-11-01'
EXCEPT SELECT * FROM rb_ex_gold;              -- 1 row: LATAM, 2026-09-01

-- A targeted repair: insert the one missing group
INSERT INTO rb_ex_gold
SELECT * FROM rb_ex_v13 WHERE region = 'LATAM' AND order_month = '2026-09-01';
-- The code rollback fixed the future, not September.
```

## Exercise 2: snapshot first, validate after

Add the pre-release snapshot **before** you run the cell, then restore from it and prove the table is right.

```sql todo
-- A gold table built by the last good release
CREATE OR REPLACE TABLE rb_ex_sales AS
SELECT p.category, count(*) AS orders
FROM fact_orders o JOIN dim_product p USING (product_id)
WHERE o.status = 'COMPLETED'
GROUP BY ALL;

-- TODO 1: take a pre-release snapshot called rb_ex_sales_snap

-- The bad release (do not change)
DELETE FROM rb_ex_sales WHERE category = 'Books';
UPDATE rb_ex_sales SET orders = orders * 2 WHERE category = 'Home';

-- TODO 2: restore rb_ex_sales from the snapshot
-- TODO 3: validate: EXCEPT in both directions returns 0 rows,
--         and the total equals the COMPLETED orders in fact_orders
```

```sql solution
CREATE OR REPLACE TABLE rb_ex_sales_snap DEEP CLONE rb_ex_sales;     -- TODO 1, before the bad release

INSERT OVERWRITE rb_ex_sales SELECT * FROM rb_ex_sales_snap;         -- TODO 2 (RESTORE TO VERSION works too)

SELECT 'missing' AS problem, * FROM (SELECT * FROM rb_ex_sales_snap EXCEPT SELECT * FROM rb_ex_sales)
UNION ALL
SELECT 'extra', * FROM (SELECT * FROM rb_ex_sales EXCEPT SELECT * FROM rb_ex_sales_snap);   -- 0 rows

SELECT (SELECT sum(orders) FROM rb_ex_sales) =
       (SELECT count(*) FROM fact_orders WHERE status = 'COMPLETED') AS totals_match;     -- true

-- Clean up the tables of this module when you are done
-- DROP TABLE rb_ex_sales_snap;
-- DROP TABLE rb_ex_sales;
-- DROP TABLE rb_ex_gold;
-- DROP TABLE rb_gold_snapshot;
-- DROP TABLE rb_gold_region_month;
```

## ⚠️ Common mistakes

- ❌ "We redeployed v1.3, so the data is fine." The rows v1.4 wrote are still there.
- ❌ Repairing while the schedule still runs, or resuming it before validation.
- ❌ Planning the data rollback during the incident. Snapshots, retention and rewind points must exist before the release.
- ❌ `RESTORE` on pipeline tables. Use Rewind or a full refresh of selected tables.
- ✅ Stop, assess, roll back code, roll back data, validate, then re-enable.
