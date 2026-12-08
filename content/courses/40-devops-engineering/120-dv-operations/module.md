---
title: "Operations: monitor runs, alert, and track cost"
summary: Keep the deployed retail job healthy - failure and duration notifications in the bundle, run history from the SDK, job and task history from the system.lakeflow tables, cost per job and tag from system.billing.usage, and SQL alerts that page on-call.
icon: 📈
level: Intermediate
minutes: 24
group: Ship it
tags: [Operations, Monitoring, System tables, Alerts, Cost]
---
# Operations: monitor runs, alert, and track cost

> Deploying is the start, not the end. The last two stages of the DevOps loop are **operate** and **monitor**: know within minutes that the 03:00 run failed or ran long, find out why, and know what each pipeline costs.

**The one idea to remember:** put the alerts **in the bundle** (notifications, health rules, tags) so every environment gets them, and answer questions about history and cost from the **system tables**, not by clicking through run pages.

## 🧱 What to watch

```viz layers
{"layers": [{"icon": "🚨", "title": "Alerts", "sub": "someone is told", "color": "red", "items": ["job email / webhook on failure", "duration health rule", "SQL alert on a query"]},
            {"icon": "✅", "title": "Data quality", "sub": "the data is right", "color": "green", "items": ["quality_checks task", "pipeline expectations", "row counts vs yesterday"]},
            {"icon": "⏱️", "title": "Runs", "sub": "the job did its work", "color": "blue", "items": ["result state", "duration", "retries, repairs"]},
            {"icon": "💰", "title": "Cost", "sub": "what it took", "color": "amber", "items": ["DBUs per job", "tags: project, owner, env"]}]}
```

```docs
Monitor Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/monitor
```

## 🔔 Alerts as code

The retail job already sends `email_notifications.on_failure` to `${var.notify}`: Anna in dev, `data-oncall@retail.example` in prod. These keys can be added to `resources/retail_job.yml` (display-only):

```yaml
      tags:
        project: retail
        cost_center: analytics
      health:
        rules:
          - metric: RUN_DURATION_SECONDS
            op: GREATER_THAN
            value: 3600                     # warn when a run takes more than an hour
      email_notifications:
        on_failure: [ "${var.notify}" ]
        on_duration_warning_threshold_exceeded: [ "${var.notify}" ]
      webhook_notifications:
        on_failure:
          - id: <notification destination id>   # Slack, Teams or PagerDuty, set up by an admin
```

Because the value is a variable, dev pages nobody important and prod pages on-call. Bundle `presets.tags` adds tags to every resource of a target in one place.

```docs
Job notifications | https://docs.databricks.com/aws/en/jobs/notifications
Bundle resources | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
Deployment modes and presets | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🐍 Run history from the SDK

`list_runs` returns the newest runs first, for one job or for every job you can see.

```python run
# The last 25 completed runs you can see: state and duration
from databricks.sdk import WorkspaceClient
import itertools, collections
w = WorkspaceClient()
runs = list(itertools.islice(w.jobs.list_runs(completed_only=True, limit=25), 25))
stats = collections.Counter()
for r in runs[:10]:
    state = r.state.result_state.value if r.state and r.state.result_state else "-"
    mins = ((r.end_time or 0) - (r.start_time or 0)) / 60000
    print(f"{(r.run_name or '-')[:40]:40} {state:10} {mins:6.1f} min")
for r in runs:
    stats[r.state.result_state.value if r.state and r.state.result_state else "-"] += 1
print(dict(stats) or "no completed runs yet: run the automation lab first")
```

This is fine for one job. For "every failed run of the last week, across all jobs and workspaces" you want SQL.

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
Jobs API: runs/list | https://docs.databricks.com/api/jobs/v2/list-runs
```

## 🗄️ The jobs system tables

```viz table
{"title": "system.lakeflow.job_run_timeline (simplified)", "columns": ["job_id", "run_id", "period_end_time", "result_state"],
 "rows": [[802, 9101, "2026-11-03 03:41", "SUCCEEDED"], [802, 9188, "2026-11-04 03:39", "SUCCEEDED"], [802, 9264, "2026-11-05 03:12", "FAILED"], [790, 9270, "2026-11-05 10:02", "SUCCEEDED"]],
 "steps": [{"label": "One row per run", "note": "Each run of each job, with start and end time. Long runs are split into hourly slices; the final slice carries the result."},
           {"label": "The failure", "note": "The prod job 802 failed on 5 Nov. `job_task_run_timeline` tells which task: here `quality_checks`.", "hl": [2]},
           {"label": "Names", "note": "Join `system.lakeflow.jobs` on job_id for the name, tags and run_as. It keeps a row per change, so take the latest.", "hl": [0, 1, 2]}]}
```

The system tables are in the `system` catalog. An admin must grant you `USE` and `SELECT` on them, so the next cell catches the error.

```python run
# Failed runs in the last 7 days, with the job name (needs SELECT on system.lakeflow)
q = """
WITH runs AS (
  SELECT workspace_id, job_id, run_id, min(period_start_time) AS started,
         max(period_end_time) AS ended, max_by(result_state, period_end_time) AS result_state
  FROM system.lakeflow.job_run_timeline
  WHERE period_start_time >= current_timestamp() - INTERVAL 7 DAYS
  GROUP BY ALL),
names AS (
  SELECT workspace_id, job_id, name, tags FROM system.lakeflow.jobs
  QUALIFY row_number() OVER (PARTITION BY workspace_id, job_id ORDER BY change_time DESC) = 1)
SELECT n.name, r.run_id, r.started, r.result_state, n.tags
FROM runs r LEFT JOIN names n USING (workspace_id, job_id)
WHERE r.result_state NOT IN ('SUCCEEDED', 'SKIPPED') OR r.result_state IS NULL
ORDER BY r.started DESC LIMIT 20
"""
try:
    display(spark.sql(q))
except Exception as e:
    print("No access to system.lakeflow yet. Ask an admin to grant USE CATALOG system and SELECT on the schema.")
    print(str(e).splitlines()[0][:200])
```

> 🎯 **Exam tip:** the run result in `job_run_timeline` is `SUCCEEDED`, `FAILED`, `CANCELLED`…, while the Jobs API says `SUCCESS`. Questions about "history across all jobs" or "cost per job" point to **system tables**; questions about one run point to the run page or the API.

```docs
Jobs system table reference | https://docs.databricks.com/aws/en/admin/system-tables/jobs
System tables reference | https://docs.databricks.com/aws/en/admin/system-tables/
```

## 💰 Cost per job and per tag

`system.billing.usage` has one row per usage record: `usage_date`, `sku_name`, `usage_quantity` (DBUs), `usage_metadata.job_id` and `custom_tags`. Join it to the jobs table to group by the job's own tags.

```python run
# DBUs per job in the last 30 days (needs SELECT on system.billing)
q = """
SELECT j.name, j.tags['project'] AS project, round(sum(u.usage_quantity), 2) AS dbus
FROM system.billing.usage u
LEFT JOIN (SELECT workspace_id, job_id, name, tags FROM system.lakeflow.jobs
           QUALIFY row_number() OVER (PARTITION BY workspace_id, job_id ORDER BY change_time DESC) = 1) j
  ON u.workspace_id = j.workspace_id AND u.usage_metadata.job_id = j.job_id
WHERE u.usage_date >= current_date() - INTERVAL 30 DAYS AND u.usage_metadata.job_id IS NOT NULL
GROUP BY ALL ORDER BY dbus DESC LIMIT 20
"""
try:
    display(spark.sql(q))
except Exception as e:
    print("No access to system.billing yet:", str(e).splitlines()[0][:200])
```

Multiply DBUs by `system.billing.list_prices` for an estimated amount. For serverless, an admin can also attach a **budget policy** whose tags land in `custom_tags`.

```docs
Billable usage system table | https://docs.databricks.com/aws/en/admin/system-tables/billing
Monitor job costs with system tables | https://docs.databricks.com/aws/en/admin/system-tables/jobs-cost
Pricing system table | https://docs.databricks.com/aws/en/admin/system-tables/pricing
```

## 📣 SQL alerts

A **Databricks SQL alert** runs a saved query on a schedule and notifies when a condition is true, for example "failed runs of `retail_nightly` in the last 24 hours > 0" or "rows in `revenue_by_category` < 5". Create it in **Alerts → Create alert**: pick the query, the column and condition, a schedule, and a notification destination. It needs a SQL warehouse, so it is display-only here. Recent CLI versions can also declare SQL alerts as bundle resources, so they deploy with the job.

```docs
Databricks SQL alerts | https://docs.databricks.com/aws/en/sql/user/alerts/
```

## Exercise 1: a failure rate per job

From the SDK runs, compute per `run_name` the number of runs and the share that did not succeed. Predict: which of your jobs has the worst rate?

```python todo
from databricks.sdk import WorkspaceClient
import itertools
w = WorkspaceClient()
runs = list(itertools.islice(w.jobs.list_runs(completed_only=True, limit=25), 100))
# TODO: group by run_name, count runs and non-SUCCESS results, print the rate
```

```python solution
import collections
total, bad = collections.Counter(), collections.Counter()
for r in runs:
    name = r.run_name or "-"
    total[name] += 1
    if not (r.state and r.state.result_state and r.state.result_state.value == "SUCCESS"):
        bad[name] += 1
for name, n in total.most_common():
    print(f"{name[:40]:40} runs={n:3}  failed={bad[name]:3}  rate={bad[name] / n:.0%}")
```

## Exercise 2: the alert query

Write the query a SQL alert would use: the number of failed runs of jobs whose name ends with `retail_nightly` in the last 24 hours. The alert fires when it is greater than 0.

```sql todo
-- TODO: count runs in system.lakeflow.job_run_timeline (last 24 h, result_state = 'FAILED')
--       joined to the latest row of system.lakeflow.jobs, name LIKE '%retail_nightly'
```

```sql solution
SELECT count(DISTINCT r.run_id) AS failed_runs
FROM system.lakeflow.job_run_timeline r
JOIN (SELECT workspace_id, job_id, name FROM system.lakeflow.jobs
      QUALIFY row_number() OVER (PARTITION BY workspace_id, job_id ORDER BY change_time DESC) = 1) j
  USING (workspace_id, job_id)
WHERE r.period_end_time >= current_timestamp() - INTERVAL 24 HOURS
  AND r.result_state = 'FAILED'
  AND j.name LIKE '%retail_nightly';
```

## ⚠️ Common mistakes

- ❌ Notifications clicked into a bundle-managed prod job: the next deploy overwrites them. Put them in the YAML.
- ❌ One email address in every target: dev failures wake up on-call.
- ❌ Reading `system.lakeflow.jobs` without taking the latest row per job: renamed jobs appear twice.
- ✅ Tag every job with project, owner and env, so cost questions have an answer.

## 🧭 Cheat sheet

| Question | Where |
|---|---|
| Did last night's run fail? | email/webhook `on_failure`, run page |
| Which runs failed this week? | `system.lakeflow.job_run_timeline` |
| Which task failed? | `system.lakeflow.job_task_run_timeline` |
| What did a job cost? | `system.billing.usage` + `list_prices` |
| Page someone on a data rule | SQL alert on a saved query |
