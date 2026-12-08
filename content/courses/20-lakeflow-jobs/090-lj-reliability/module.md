---
title: "Reliable jobs: retries, timeouts, alerts and the queue"
summary: Make the nightly job survive a flaky source, stop a task that hangs, warn when a run is slow, send the right notifications and decide what happens when runs overlap. Configure each setting with the SDK and watch it act.
icon: 🔁
level: Intermediate
minutes: 24
group: Reliability
tags: [Lakeflow Jobs, Retries, Timeouts, Notifications, Health rules, Queueing]
kind: lesson
---
# Reliable jobs: retries, timeouts, alerts and the queue

> At 02:00 the source API times out once, a report hangs on a lock, and yesterday's run is still busy when tonight's starts. Nobody is awake. The job settings decide whether that night ends with fresh tables, a clear alert, or silence.

**The one idea to remember:** **retries** fix short glitches, **timeouts** stop what hangs, **health rules and notifications** tell a person, and **max concurrent runs plus the queue** decide what happens when runs overlap. Set all four on every production job.

## 🧰 Before you start: the SDK client and the course helpers

The same client and notebook writer as in the first demo, plus a few short helpers that every lesson of this course uses.

```python run
# The SDK client and the course helpers (the same in every lesson that creates jobs)
import base64, json, time
from databricks.sdk import WorkspaceClient
from databricks.sdk.service import jobs, workspace

w = WorkspaceClient()
me = w.current_user.me().user_name
user = me.split("@")[0].replace(".", "_").replace("-", "_")
TASK_DIR = f"/Users/{me}/databricksedu/lj_tasks"
w.workspace.mkdirs(TASK_DIR)
PERF = {"performance_target": jobs.PerformanceTarget.PERFORMANCE_OPTIMIZED} if hasattr(jobs, "PerformanceTarget") else {}
HEADER = '''# Databricks notebook source
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
spark.sql(f"USE CATALOG `{catalog}`")
spark.sql(f"USE SCHEMA `{schema}`")

# COMMAND ----------
'''

def put_notebook(name, source):
    """Save Python source as a notebook in TASK_DIR and return its path."""
    path = f"{TASK_DIR}/{name}"
    w.workspace.import_(path=path, format=workspace.ImportFormat.SOURCE, language=workspace.Language.PYTHON,
                        content=base64.b64encode(source.encode()).decode(), overwrite=True)
    return path

def job_name(short):
    return f"dbxedu_lj_{user}_{short}"

def recreate_job(short, **settings):
    """Delete jobs with this name, create it again (with catalog/schema job parameters), return the job id."""
    for old in w.jobs.list(name=job_name(short)):
        w.jobs.delete(old.job_id)
    settings.setdefault("parameters", [])
    settings["parameters"] = [jobs.JobParameterDefinition(name="catalog", default=CATALOG),
                              jobs.JobParameterDefinition(name="schema", default=SCHEMA)] + settings["parameters"]
    job_id = w.jobs.create(name=job_name(short), **{**PERF, **settings}).job_id
    print("job", job_id, "→", f"{w.config.host}/jobs/{job_id}")
    return job_id

def show_run(run):
    """One line per task run: key, state, attempt, task run id."""
    print("run", run.run_id, "→", run.state.result_state, "|", run.run_page_url)
    for t in sorted(run.tasks or [], key=lambda t: (t.start_time or 0, t.task_key)):
        s = t.state.result_state or t.state.life_cycle_state if t.state else None
        print(f"  {t.task_key:26} {s.value if s else '-':18} attempt {t.attempt_number or 0}  task run {t.run_id}")

def outputs(run):
    """The dbutils.notebook.exit value of every notebook task that ran."""
    for t in run.tasks or []:
        if t.notebook_task:
            try:
                out = w.jobs.get_run_output(t.run_id)
                print(f"{t.task_key:26} → {out.notebook_output.result if out.notebook_output else out.error}")
            except Exception as e:
                print(f"{t.task_key:26} → (no output: {str(e)[:60]})")

def delete_jobs(*shorts):
    for s in shorts:
        for old in w.jobs.list(name=job_name(s)):
            w.jobs.delete(old.job_id)
            print("deleted", job_name(s), old.job_id)

print("user:", me, "| schema:", f"{CATALOG}.{SCHEMA}", "| notebooks in:", TASK_DIR)
```

## 🛡️ Four settings against four bad nights

| Bad night | Setting | Where |
|---|---|---|
| a source fails once, works a minute later | `max_retries`, `min_retry_interval_millis` | task |
| a task hangs for hours | `timeout_seconds` (+ `retry_on_timeout`) | task and job |
| the run is slow, or it failed | `health.rules`, `email_notifications`, `webhook_notifications` | job and task |
| tonight's run starts while yesterday's runs | `max_concurrent_runs`, `queue.enabled` | job |

By default a (non-continuous) job does **not** retry, has **no timeout** (`timeout_seconds: 0`), sends **no** notifications and allows **one** run at a time.

```docs
Set a retry policy | https://docs.databricks.com/aws/en/jobs/configure-task#retries
Configure maximum concurrent runs | https://docs.databricks.com/aws/en/jobs/configure-job#configure-maximum-concurrent-runs
Notifications | https://docs.databricks.com/aws/en/jobs/notifications
```

## 🔁 Retries and timeouts on a timeline

```viz timeline
{"title": "flaky_load: max_retries 2, min_retry_interval 10 s, timeout 600 s",
 "items": [
  {"label": "02:00", "title": "attempt 0", "sub": "Failed", "color": "red", "note": "The source API returns 503. The task fails, but it has retries left."},
  {"label": "+10 s", "title": "waiting for retry", "sub": "min_retry_interval_millis", "color": "gray", "note": "The task run is in WAITING_FOR_RETRY. Downstream tasks keep waiting too."},
  {"label": "02:01", "title": "attempt 1", "sub": "Succeeded", "color": "green", "note": "A retry is a new task run with a higher attempt number. Downstream tasks now start."},
  {"label": "02:03", "title": "slow_report", "sub": "hangs", "color": "amber", "note": "A lock is never released. Without a timeout this run would sit there until morning."},
  {"label": "02:13", "title": "timeout", "sub": "Timed out", "color": "purple", "note": "After `timeout_seconds` the task is stopped: result TIMEDOUT. It is retried only if `retry_on_timeout` is true."}
 ]}
```

Retries only help with **transient** errors. A bug in the code fails three times instead of once: fix it and **repair** the run (next lesson). Write tasks so a retry is safe: `CREATE OR REPLACE`, `MERGE`, or `INSERT OVERWRITE` instead of a blind `INSERT`.

```docs
Set a retry policy | https://docs.databricks.com/aws/en/jobs/configure-task#retries
Task timeout | https://docs.databricks.com/aws/en/jobs/configure-task#timeout-setting-task
```

## 🎮 Script the attempts

Decide what each attempt does (fail, succeed, hang), change retries, the retry interval, the timeout and the duration warning, and read the timeline and the notifications that would be sent.

```sim jobs-storyboard#retry
title: Retries, timeouts and alerts
height: 680
caption: Make attempt 1 fail and attempt 2 hang. Which notification arrives, and when?
```

```docs
Set a retry policy | https://docs.databricks.com/aws/en/jobs/configure-task#retries
```

## 🧪 Step 1: a flaky task and a slow task

`lj_rel_flaky` fails on purpose on its **first** execution. It knows which execution it is from `{{task.execution_count}}`, which counts retries and repairs. `lj_rel_slow` sleeps 90 seconds, longer than the timeout we will give it.

```python run
# Two task notebooks: one fails once, one is too slow
nb_flaky = put_notebook("lj_rel_flaky", HEADER + '''
execution = int(dbutils.widgets.get("execution"))
if execution == 1:
    raise RuntimeError("source API returned 503 (simulated, first execution only)")
spark.sql("CREATE OR REPLACE TABLE lj_rel_orders AS SELECT * FROM fact_orders WHERE status <> 'TEST'")
dbutils.notebook.exit(f"execution {execution}: lj_rel_orders has {spark.table('lj_rel_orders').count()} rows")
''')
nb_slow = put_notebook("lj_rel_slow", HEADER + '''
import time
time.sleep(90)   # waiting for a lock that never comes
dbutils.notebook.exit("finished, but too late")
''')
print(nb_flaky, nb_slow, sep="\n")
```

```docs
Set a retry policy | https://docs.databricks.com/aws/en/jobs/configure-task#retries
```

## ⚙️ Step 2: the job with retries, a timeout, a health rule and alerts

Read the settings from the top: two task-level policies, then the job-level warning, notifications and the queue. The emails go to you, so you will see what they look like.

```python run
# Create the job with every reliability setting of this lesson
job_id = recreate_job("reliable",
    tasks=[
        jobs.Task(task_key="flaky_load",
                  notebook_task=jobs.NotebookTask(notebook_path=nb_flaky,
                                                  base_parameters={"execution": "{{task.execution_count}}"}),
                  max_retries=2, min_retry_interval_millis=10_000, retry_on_timeout=False,
                  timeout_seconds=600),
        jobs.Task(task_key="slow_report", depends_on=[jobs.TaskDependency(task_key="flaky_load")],
                  notebook_task=jobs.NotebookTask(notebook_path=nb_slow),
                  timeout_seconds=45, max_retries=0),
    ],
    timeout_seconds=1800,                                  # the whole run: 30 minutes at most
    health=jobs.JobsHealthRules(rules=[jobs.JobsHealthRule(metric=jobs.JobsHealthMetric.RUN_DURATION_SECONDS,
                                                           op=jobs.JobsHealthOperator.GREATER_THAN, value=60)]),
    email_notifications=jobs.JobEmailNotifications(on_failure=[me], on_duration_warning_threshold_exceeded=[me]),
    notification_settings=jobs.JobNotificationSettings(no_alert_for_skipped_runs=True, no_alert_for_canceled_runs=True),
    max_concurrent_runs=1,
    queue=jobs.QueueSettings(enabled=True),
)
```

```docs
Set a retry policy | https://docs.databricks.com/aws/en/jobs/configure-task#retries
Run duration thresholds | https://docs.databricks.com/aws/en/jobs/configure-task#configure-thresholds-for-task-run-duration-or-streaming-backlog-metric
Notifications | https://docs.databricks.com/aws/en/jobs/notifications
```

## ▶️ Step 3: run it and read the attempts

The run takes three to four minutes: a failed attempt, a 10-second pause, a good attempt, then 45 seconds until the timeout.

```python run
# Run, wait, and show every task run with its attempt number
run = w.jobs.run_now(job_id=job_id).result()
show_run(run)
outputs(run)
```

What to look for:

- `flaky_load` failed on attempt 0 and **succeeded on attempt 1**: each retry is a new task run with its own id. The run page shows the attempts under the task.
- `slow_report` ended **TIMEDOUT** after 45 seconds and was not retried (`retry_on_timeout` is false and `max_retries` is 0).
- The run does not succeed: its leaf task timed out, so the result is **FAILED**. You get the `on_failure` email, and, because the run took longer than 60 seconds, a **duration warning** too.

> 🎯 **Exam tip:** "A task occasionally fails because of a network blip; make the job recover without anyone stepping in" means **task retries** (`max_retries` with a retry interval). Retries are set **per task**, not per job. A timeout is retried only with **retry on timeout**.

```docs
View task run history | https://docs.databricks.com/aws/en/jobs/monitor#view-task-run-history
```

## 📣 Who hears about it

```viz compare
{"title": "Notification channels",
 "items": [
  {"icon": "📧", "title": "Email", "sub": "email_notifications", "color": "blue", "points": ["on_start, on_success, on_failure", "on_duration_warning_threshold_exceeded", "on_streaming_backlog_exceeded"]},
  {"icon": "💬", "title": "System destinations", "sub": "webhook_notifications", "color": "purple", "points": ["Slack, Microsoft Teams, PagerDuty, generic webhook", "an admin creates the destination once", "the job refers to its id"]},
  {"icon": "🔕", "title": "Noise control", "sub": "notification_settings", "color": "gray", "points": ["no_alert_for_skipped_runs", "no_alert_for_canceled_runs", "set on the job or on a task"]}
 ]}
```

Notifications exist on the **job** (about the run) and on each **task**. A destination is display-only here because an admin creates it:

```json
{"webhook_notifications": {
   "on_failure": [{"id": "<notification destination id of #retail-alerts>"}],
   "on_duration_warning_threshold_exceeded": [{"id": "<same id>"}]}}
```

A **health rule** (`RUN_DURATION_SECONDS GREATER_THAN 60`) does not stop anything: it only marks the run and sends the duration warning. The streaming backlog metrics (`STREAMING_BACKLOG_BYTES`, `_RECORDS`, `_SECONDS`, `_FILES`) do the same for streaming tasks.

```docs
Add notifications on a job | https://docs.databricks.com/aws/en/jobs/notifications
Duration warnings | https://docs.databricks.com/aws/en/jobs/notifications#configure-notifications-for-slow-jobs
```

## 🚥 Overlapping runs: the limit and the queue

`max_concurrent_runs` (default 1) is how many runs of the job may be active at once. When a new run would go over the limit:

- with **queueing on**, it waits as **QUEUED** and starts when a slot is free (queued runs expire after a long wait, about 48 hours);
- with **queueing off**, it is **skipped** and never runs.

The UI turns queueing on for new jobs. In code, set `queue.enabled` explicitly, as we did.

```sim jobs-storyboard#queue
title: Max concurrent runs and the queue
height: 640
caption: The schedule fires every 10 minutes, a run takes 14. Turn the queue off, then raise the limit to 2.
```

```docs
Configure maximum concurrent runs | https://docs.databricks.com/aws/en/jobs/configure-job#configure-maximum-concurrent-runs
Enable queueing of job runs | https://docs.databricks.com/aws/en/jobs/configure-job#enable-queueing-of-job-runs
```

## 🧪 Step 4: see a run wait in the queue

Start two runs right after each other. The first one runs; the second waits, because the limit is 1 and the queue is on. Then cancel both.

```python run
# Two runs at once with max_concurrent_runs = 1 and queueing on
first = w.jobs.run_now(job_id=job_id).run_id
second = w.jobs.run_now(job_id=job_id).run_id
time.sleep(20)
for rid in (first, second):
    r = w.jobs.get_run(rid)
    print(rid, r.status.state.value if r.status and r.status.state else r.state.life_cycle_state)
w.jobs.cancel_all_runs(job_id=job_id, all_queued_runs=True)
print("cancelled both runs (no email: no_alert_for_canceled_runs is true)")
```

Expect `RUNNING` (or `PENDING`) for the first and `QUEUED` for the second. Without the queue, the second run would be skipped at once.

> 🎯 **Exam tip:** a schedule every 15 minutes and runs that sometimes take 20: with the default `max_concurrent_runs: 1`, overlapping runs are **queued** (queue on) or **skipped** (queue off). Raise the limit only when two runs can safely write at the same time.

```docs
Enable queueing of job runs | https://docs.databricks.com/aws/en/jobs/configure-job#enable-queueing-of-job-runs
```

## ⚠️ Common mistakes

- ❌ Retries on a task that appends with `INSERT`: every retry adds the rows again. Make the write idempotent.
- ❌ No timeout: one hung task blocks tonight's run and, with a limit of 1, the next nights too.
- ❌ Emailing a person instead of a team channel or on-call tool: alerts must survive holidays.
- ❌ `max_retries: 5` to hide a real bug. Read the error of attempt 0.
- ✅ Retries with an interval, a task timeout, a duration warning, `on_failure` to a destination, and queueing on.

## 🧹 Clean up

```python run
# Cancel anything still running and delete the job
for j in w.jobs.list(name=job_name("reliable")):
    w.jobs.cancel_all_runs(job_id=j.job_id, all_queued_runs=True)
delete_jobs("reliable")
# spark.sql("DROP TABLE IF EXISTS lj_rel_orders")
```

## 🧭 Cheat sheet

| Goal | Setting | Level |
|---|---|---|
| survive a short glitch | `max_retries`, `min_retry_interval_millis` | task |
| stop a hang | `timeout_seconds`, `retry_on_timeout` | task (and job) |
| warn when slow | `health.rules` + `on_duration_warning_threshold_exceeded` | job or task |
| alert on failure | `email_notifications.on_failure`, `webhook_notifications` | job or task |
| less noise | `notification_settings.no_alert_for_skipped_runs` / `_canceled_runs` | job or task |
| overlapping runs | `max_concurrent_runs`, `queue.enabled` | job |
