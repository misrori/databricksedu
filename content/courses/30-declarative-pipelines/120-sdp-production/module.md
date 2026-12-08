---
title: "Demo: the pipeline in production"
summary: Switch the retail pipeline to production mode, schedule it with a Lakeflow Job that has a pipeline task, add failure notifications, decide who may view, run and manage it and as whom it runs, monitor the updates in the event log, and finally clean up every pipeline of the course.
icon: 🏭
level: Intermediate
minutes: 20
group: Production
kind: demo
tags: [Declarative Pipelines, Production mode, Lakeflow Jobs, Permissions, Run as, Monitoring]
---
# Demo: the pipeline in production

> The retail pipeline works. Now it has to run every morning without you: on a schedule, with retries, with an email when it fails, under an identity that does not leave the company, and with the right people allowed to touch it.

**The one idea to remember:** production is **settings, not code**: production mode, a **job with a pipeline task** for the schedule, notifications, permissions and a **run as** identity. The SQL files stay exactly as they are.

## 🏭 What changes for production

```viz compare
{"items": [
 {"icon": "🧪", "title": "While you build", "sub": "development mode", "color": "blue",
  "points": ["started by hand from the editor", "stops at the first error, no retries", "runs as you", "only you can see it"]},
 {"icon": "🏭", "title": "In production", "sub": "production mode", "color": "green",
  "points": ["started by a job on a schedule or trigger", "retries recoverable errors", "runs as a service principal", "team can view, on-call can run, admins manage"]}
]}
```

```docs
Production readiness for pipelines | https://docs.databricks.com/aws/en/ldp/best-practices/production-readiness
```

## 🧰 Helpers

<!--HELPERS-->

```python run
# The retail pipeline and a small function that changes some settings and keeps the rest
import re
retail_id = find_pipeline("retail") or make_pipeline("retail", "retail")
me = w.current_user.me().user_name
user = re.sub(r"[^a-z0-9]+", "_", me.split("@")[0].lower())

def set_pipeline_settings(pipeline_id, **changes):
    spec = w.pipelines.get(pipeline_id).spec.as_dict()
    spec.update(changes)
    w.api_client.do("PUT", f"/api/2.0/pipelines/{pipeline_id}", body=spec)
    return w.pipelines.get(pipeline_id).spec
```

## 🔧 Production mode and notifications

One settings change: `development: false`, plus an email to you when an update or a flow fails.

```python run
# Production mode + failure notifications for the retail pipeline
spec = set_pipeline_settings(
    retail_id,
    development=False,
    notifications=[{"email_recipients": [me],
                    "alerts": ["on-update-failure", "on-update-fatal-failure", "on-flow-failure"]}])
print("development:", spec.development, "| continuous:", spec.continuous, "| notifications:", spec.notifications)
```

> `make_pipeline` sends the whole settings document again. If you call it after this cell, the pipeline is back in development mode.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
Configure pipelines | https://docs.databricks.com/aws/en/ldp/configure-pipeline
```

## ⏰ Schedule it with a job

A pipeline has no scheduler of its own. The **Schedule** button on the pipeline page creates a **Lakeflow Job** with a **pipeline task**; here we create the same job with the SDK. The schedule is **paused**, so it costs nothing until you unpause it. In a team, the pipeline and its job live in a Declarative Automation Bundle instead (see the DevOps course).

```python run
# A job with one pipeline task, scheduled daily at 06:00 UTC (paused). Re-runnable: reset if it exists.
from databricks.sdk.service import jobs
job_name = f"dbxedu_sdp_{user}_retail_daily"
settings = dict(
    name=job_name,
    tasks=[jobs.Task(task_key="refresh_retail",
                     pipeline_task=jobs.PipelineTask(pipeline_id=retail_id, full_refresh=False))],
    schedule=jobs.CronSchedule(quartz_cron_expression="0 0 6 * * ?", timezone_id="UTC",
                               pause_status=jobs.PauseStatus.PAUSED),
    max_concurrent_runs=1,
    tags={"course": "dbxedu_sdp"})
job_id = next((j.job_id for j in w.jobs.list(name=job_name)), None)
if job_id:
    w.jobs.reset(job_id=job_id, new_settings=jobs.JobSettings(**settings))
else:
    job_id = w.jobs.create(**settings).job_id
print(f"{w.config.host}/jobs/{job_id}")
```

```viz flow
{"title": "One morning in production",
 "nodes": [
  {"icon": "⏰", "title": "Job trigger", "sub": "cron, file arrival, table update", "color": "navy"},
  {"icon": "🏗️", "title": "Pipeline task", "sub": "starts an update, waits", "color": "blue"},
  {"icon": "🔁", "title": "Production mode", "sub": "retries on its own", "color": "green"},
  {"icon": "📜", "title": "Event log", "sub": "every update recorded", "color": "purple"},
  {"icon": "📧", "title": "Notifications", "sub": "pipeline and job", "color": "red"}
 ],
 "steps": [
  {"label": "06:00", "focus": [0, 1], "note": "The job fires and its pipeline task starts a triggered update. The task succeeds or fails with the update."},
  {"label": "A hiccup", "focus": [2], "note": "A transient error: the pipeline retries the update itself before it gives up."},
  {"label": "Done", "focus": [3], "note": "Rows written, rule metrics and the final state land in the event log."},
  {"label": "Or not", "focus": [4], "note": "On failure, the pipeline emails the on-update-failure list and the job its own on-failure list."}
 ]}
```

```docs
Pipeline task for jobs | https://docs.databricks.com/aws/en/jobs/tasks/pipeline
Run jobs on a schedule | https://docs.databricks.com/aws/en/jobs/scheduled
tour: Lakeflow Jobs (Databricks Workflows) | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-workflows
```

## ▶️ Run the job once

⏳ About 3 to 5 minutes. The job starts an update of the pipeline, in production mode now, and waits for it.

```python run
# Run the job now and wait for the pipeline task to finish
run = w.jobs.run_now(job_id=job_id).result()
print("job run:", run.state.result_state, "|", run.run_page_url)
```

```sql run
-- The last updates: how long they took, how they ended, and what started them
SELECT u.update_id, u.started, u.seconds, u.final_state, c.cause
FROM (SELECT origin.update_id, min(timestamp) AS started,
             timestampdiff(SECOND, min(timestamp), max(timestamp)) AS seconds,
             max_by(details:update_progress.state, timestamp) AS final_state
      FROM sdp_retail_event_log WHERE event_type = 'update_progress' GROUP BY 1) AS u
LEFT JOIN (SELECT origin.update_id, details:create_update.cause AS cause
           FROM sdp_retail_event_log WHERE event_type = 'create_update') AS c USING (update_id)
ORDER BY u.started DESC LIMIT 5;
```

The newest update was started by the job (`cause` should be `JOB_TASK`); the earlier ones came from API calls in the course notebooks.

```docs
Run a job now | https://docs.databricks.com/aws/en/jobs/run-now
Monitor Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/monitor
```

## 🎮 A whole night of Lakeflow

A job runs an ingestion, a declarative pipeline and a dashboard refresh. Step through one night and see where to look the next morning.

```sim lakeflow-storyboard#together
title: All three in one night
height: 700
caption: The job orchestrates; the pipeline decides the order of its own tables; each writes its own log.
```

> 🎯 **Exam tip:** to run a pipeline on a schedule or after another task, put it in a **job** as a **pipeline task**. Set **full refresh** on the task only if you mean it: every scheduled run would then rebuild every table.

## ♾️ Continuous instead of scheduled

When minutes matter, set `continuous: true` instead of scheduling. The pipeline keeps running and processes new files as they land; there is nothing to schedule, and compute runs all the time. Display-only:

```python
# Continuous: same code, one setting. Do not run it in the course: it runs until you stop it.
# set_pipeline_settings(retail_id, continuous=True)
# w.pipelines.stop(retail_id)            # stop a running continuous pipeline
```

The configuration key `pipelines.trigger.interval` (for example `'1 minute'`) controls how often a continuous pipeline checks for new data; it can also be set as a table property on a single dataset.

```docs
Triggered vs. continuous pipeline mode | https://docs.databricks.com/aws/en/ldp/concepts/pipeline-mode
```

## 🔐 Who may do what, and as whom

```viz layers
{"layers": [
 {"icon": "🏗️", "title": "Pipeline permissions", "sub": "on the pipeline object", "color": "blue", "items": ["CAN VIEW: see runs and settings", "CAN RUN: start and stop updates", "CAN MANAGE: edit settings and permissions", "IS OWNER: one user or service principal"]},
 {"icon": "🤖", "title": "Run as", "sub": "the identity of every update", "color": "purple", "items": ["the owner by default", "a service principal in production", "needs read access to sources, write access to the schema"]},
 {"icon": "🛡️", "title": "Unity Catalog grants", "sub": "on the published tables", "color": "teal", "items": ["GRANT SELECT to readers", "only the pipeline writes to its tables"]}
]}
```

```python run
# Who has which permission on the retail pipeline now
for acl in w.pipelines.get_permissions(retail_id).access_control_list or []:
    who = acl.user_name or acl.group_name or acl.service_principal_name
    print(f"{who:45} {[p.permission_level.value for p in acl.all_permissions]}")
```

Display-only, because the groups and the service principal are examples:

```sql
GRANT SELECT ON TABLE sdp_daily_revenue TO `analysts`;        -- readers of gold
GRANT SELECT ON TABLE sdp_retail_event_log TO `data-team`;    -- the monitoring queries
```

```json
{"run_as": {"service_principal_name": "<application id of sp-retail-prod>"},
 "permissions": [{"group_name": "data-team", "permission_level": "CAN_VIEW"},
                 {"group_name": "on-call",   "permission_level": "CAN_RUN"}]}
```

> 🎯 **Exam tip:** **run as** decides whose privileges an update uses; **pipeline permissions** decide who may view, run or edit the pipeline; **Unity Catalog grants** decide who may read its tables. Three different questions.

```docs
Identities, permissions and privileges for pipelines | https://docs.databricks.com/aws/en/ldp/privileges
Use Unity Catalog with pipelines | https://docs.databricks.com/aws/en/ldp/unity-catalog
```

## 🧹 Clean-up: every course pipeline

This deletes the job and **every pipeline of this course** (`dbxedu_sdp_<you>_*`). Deleting a pipeline also drops the streaming tables and materialized views it created. Run it when you are done with the course.

```python run
# Delete the course job and all course pipelines (their tables go with them)
for j in w.jobs.list(name=job_name):
    w.jobs.delete(j.job_id)
    print("deleted job", j.settings.name)
prefix = f"dbxedu_sdp_{user}_"
for p in list(w.pipelines.list_pipelines(filter=f"name LIKE '{prefix}%'")):
    if p.name.startswith(prefix):
        w.pipelines.delete(p.pipeline_id)
        print("deleted pipeline", p.name)
for row in spark.sql("SHOW TABLES LIKE 'sdp_*event_log'").collect():   # published event logs
    try:
        spark.sql(f"DROP TABLE IF EXISTS {row.tableName}")
        print("dropped", row.tableName)
    except Exception as e:
        print("kept", row.tableName, "-", str(e).splitlines()[0][:120])
# Everything else (raw files, Delta tables, the schema): DA.cleanup(drop_schema=True)
```

## ⚠️ Common mistakes

- ❌ A scheduled pipeline left in development mode: no retries, so one network blip fails the morning run.
- ❌ Running production updates as a person. When they leave, their access goes and the pipeline breaks.
- ❌ `full_refresh: true` on a scheduled pipeline task: every run rebuilds every table and can lose data the source no longer has.
- ✅ Production mode, a job with a pipeline task, failure notifications, a service principal, `SELECT` grants for readers.

## 🧭 Cheat sheet

| Goal | Where | Setting |
|---|---|---|
| Retries, no dev shortcuts | pipeline | `development: false` |
| Run every morning | job | pipeline task + `schedule` (cron) |
| Near real time | pipeline | `continuous: true` |
| Email on failure | pipeline / job | `notifications` alerts / job email notifications |
| Identity of updates | pipeline | `run_as` (service principal) |
| Who can view, run, edit | pipeline | `CAN_VIEW`, `CAN_RUN`, `CAN_MANAGE`, `IS_OWNER` |
