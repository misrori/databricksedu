---
title: "Lab: the nightly retail job, end to end"
summary: Put the whole course together in one production-shaped job. A quality check sets task values, an If/else quarantines TEST orders, the branches join with None failed, a For each builds one report per region, and retries, a timeout, a health rule, alerts, a queue and a paused 02:00 schedule make it ready for the night. Then break it, repair it and read its history.
icon: 🏁
level: Intermediate
minutes: 40
group: Capstone
tags: [Lab, Lakeflow Jobs, If/else, For each, Repair run, System tables]
kind: lab
---
# Lab: the nightly retail job, end to end

> The retail team wants one job that runs every night at 02:00: load the orders, check them, move TEST orders aside, build silver, and write one revenue report per sales region against its target. It must survive a flaky start, warn when it is slow, tell you when it breaks, and be cheap to fix.

**The one idea to remember:** a production job is a DAG **plus** its safety net. The tasks do the work; Run if, retries, timeouts, health rules, notifications, the queue and repair runs decide what happens when the night does not go to plan.

```viz flow
{"title": "dbxedu_lj_<you>_nightly",
 "nodes": [{"icon": "🥉", "title": "bronze → quality_check", "sub": "retries · sets test_rows", "color": "bronze"},
           {"icon": "🔀", "title": "has_test_rows", "sub": "If/else → quarantine", "color": "amber"},
           {"icon": "🥈", "title": "silver", "sub": "Run if: None failed", "color": "silver"},
           {"icon": "🔁", "title": "plan → report_regions", "sub": "For each region, 2 at a time", "color": "gold"},
           {"icon": "📣", "title": "publish / notify", "sub": "notify: At least one failed", "color": "red"}],
 "edges": ["task value", "true / false", "regions", "done"],
 "steps": [
  {"label": "Load and check", "focus": [0], "note": "`bronze` copies `fact_orders` (60,000 rows) with two retries. `quality_check` counts TEST and CANCELLED orders and publishes them as task values."},
  {"label": "Branch", "focus": [1], "note": "`{{tasks.quality_check.values.test_rows}} > 0` is true (1,238), so `quarantine` runs."},
  {"label": "Join", "focus": [2], "note": "`silver` depends on the false edge and on `quarantine`. One of them is always skipped, so it needs **None failed**."},
  {"label": "Loop", "focus": [3], "note": "`plan` reads `config/regions.json` and sets the task value `regions`. The For each task runs one report per region."},
  {"label": "Finish", "focus": [4], "note": "`publish` runs when the reports succeeded. `notify` runs only when silver or the reports failed."}
 ]}
```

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

## Task 1: write the task notebooks

Write six notebooks with `put_notebook` (each starts with `HEADER`), all reading and writing `lj_cap_*` tables:

| Notebook | Does |
|---|---|
| `bronze`, `quarantine` | copy `fact_orders`; copy its TEST rows |
| `quality_check` | count TEST and CANCELLED rows, set task values `test_rows`, `cancelled_rows` |
| `silver` | raise if the job parameter `fail_silver` is `yes`; else non-TEST rows with `revenue` and `region` |
| `plan` | read the JSON at job parameter `config_path`, create an empty report table, set task value `regions` |
| `region_report` | widgets `region`, `target`: **append** one row with COMPLETED revenue and % of target |

**Expected:** six paths printed. Appending (instead of DELETE + INSERT) matters: two iterations write at the same time, and blind appends to a Delta table do not conflict.

```python todo
# TODO: nb = {} ; nb["bronze"] = put_notebook("lj_cap_bronze", HEADER + '''...''') ; ... six notebooks
```

```python solution
nb = {}
nb["bronze"] = put_notebook("lj_cap_bronze", HEADER + '''
spark.sql("CREATE OR REPLACE TABLE lj_cap_bronze AS SELECT *, current_timestamp() AS _loaded_at FROM fact_orders")
dbutils.notebook.exit(f"lj_cap_bronze: {spark.table('lj_cap_bronze').count()} rows")
''')
nb["quality_check"] = put_notebook("lj_cap_quality_check", HEADER + '''
r = spark.sql("SELECT count_if(status = 'TEST') AS t, count_if(status = 'CANCELLED') AS c FROM lj_cap_bronze").first()
dbutils.jobs.taskValues.set(key="test_rows", value=int(r.t))
dbutils.jobs.taskValues.set(key="cancelled_rows", value=int(r.c))
dbutils.notebook.exit(f"test_rows={r.t}, cancelled_rows={r.c}")
''')
nb["quarantine"] = put_notebook("lj_cap_quarantine", HEADER + '''
spark.sql("CREATE OR REPLACE TABLE lj_cap_quarantine AS SELECT * FROM lj_cap_bronze WHERE status = 'TEST'")
dbutils.notebook.exit(f"lj_cap_quarantine: {spark.table('lj_cap_quarantine').count()} rows")
''')
nb["silver"] = put_notebook("lj_cap_silver", HEADER + '''
if dbutils.widgets.get("fail_silver") == "yes":
    raise RuntimeError("silver failed on purpose (fail_silver=yes)")
spark.sql("""
CREATE OR REPLACE TABLE lj_cap_silver AS
SELECT o.order_id, o.order_date, o.status, c.region,
       round(o.quantity * p.unit_price * (1 - o.discount), 2) AS revenue
FROM lj_cap_bronze o JOIN dim_product p USING (product_id) JOIN dim_customer c USING (customer_id)
WHERE o.status <> 'TEST'""")
dbutils.notebook.exit(f"lj_cap_silver: {spark.table('lj_cap_silver').count()} rows")
''')
nb["plan"] = put_notebook("lj_cap_plan", HEADER + '''
import json
regions = json.load(open(dbutils.widgets.get("config_path")))
spark.sql("CREATE OR REPLACE TABLE lj_cap_region_report (region STRING, target DOUBLE, revenue DOUBLE, pct_of_target DOUBLE, run_id STRING)")
dbutils.jobs.taskValues.set(key="regions", value=regions)
dbutils.notebook.exit(f"{len(regions)} regions: {[r['region'] for r in regions]}")
''')
nb["region_report"] = put_notebook("lj_cap_region_report", HEADER + '''
region, target, run_id = dbutils.widgets.get("region"), float(dbutils.widgets.get("target")), dbutils.widgets.get("run_id")
rev = spark.sql(f"SELECT coalesce(sum(revenue), 0) AS r FROM lj_cap_silver WHERE status = 'COMPLETED' AND region = '{region}'").first().r
spark.sql(f"INSERT INTO lj_cap_region_report VALUES ('{region}', {target}, {round(rev, 2)}, {round(100 * rev / target, 1)}, '{run_id}')")
dbutils.notebook.exit(f"{region}: {rev:,.0f} of {target:,.0f}")
''')
for k, v in nb.items():
    print(f"{k:14} {v}")
```

```docs
Notebook task for jobs | https://docs.databricks.com/aws/en/jobs/tasks/notebook
Use task values to pass information | https://docs.databricks.com/aws/en/jobs/task-values
```

## Task 2: create the job

Create `nightly` with `recreate_job`. Extra job parameters: `fail_silver` (default `no`) and `config_path` (default `DA.path("config", "regions.json")`). Tasks and settings:

- `bronze` with `max_retries=2`, `min_retry_interval_millis=60000`; `quality_check` after it.
- `has_test_rows`: a condition task, `{{tasks.quality_check.values.test_rows}}` GREATER_THAN `0`; `quarantine` on its `true` outcome.
- `silver`: depends on `has_test_rows` (outcome `false`) and `quarantine`, `run_if` NONE_FAILED, `timeout_seconds=1800`.
- `plan` after silver; `report_regions`: For each over `{{tasks.plan.values.regions}}`, `concurrency=2`, nested task passing `{{input.region}}`, `{{input.target}}` and `{{job.run_id}}`.
- `publish` after the loop and `notify` with `run_if` AT_LEAST_ONE_FAILED on `silver` and `report_regions` (two one-line notebooks).
- Job: `timeout_seconds=3600`, a health rule RUN_DURATION_SECONDS > 1200, email on failure and on duration warning to `me`, queue enabled, `max_concurrent_runs=1`, a **PAUSED** schedule `0 0 2 * * ?` in `Europe/Berlin`.

**Expected:** a job link. On its **Tasks** tab: the If/else diamond, the For each box and two leaf tasks.

```python todo
# TODO: nb["publish"], nb["notify"] = put_notebook(...), put_notebook(...)
# TODO: job_id = recreate_job("nightly", parameters=[...], tasks=[...], schedule=..., health=..., email_notifications=..., queue=..., ...)
```

```python solution
nb["publish"] = put_notebook("lj_cap_publish", HEADER + 'dbutils.notebook.exit(f"report rows: {spark.table(\'lj_cap_region_report\').count()}")\n')
nb["notify"] = put_notebook("lj_cap_notify", HEADER + 'print("Something failed tonight. Here an alert could open a ticket.")\ndbutils.notebook.exit("notified")\n')
nt = lambda k: jobs.NotebookTask(notebook_path=nb[k])
dep = lambda *keys: [jobs.TaskDependency(task_key=k) for k in keys]

job_id = recreate_job(
    "nightly",
    parameters=[jobs.JobParameterDefinition(name="fail_silver", default="no"),
                jobs.JobParameterDefinition(name="config_path", default=DA.path("config", "regions.json"))],
    tasks=[
        jobs.Task(task_key="bronze", notebook_task=nt("bronze"), max_retries=2, min_retry_interval_millis=60000),
        jobs.Task(task_key="quality_check", depends_on=dep("bronze"), notebook_task=nt("quality_check")),
        jobs.Task(task_key="has_test_rows", depends_on=dep("quality_check"),
                  condition_task=jobs.ConditionTask(left="{{tasks.quality_check.values.test_rows}}",
                                                    op=jobs.ConditionTaskOp.GREATER_THAN, right="0")),
        jobs.Task(task_key="quarantine", depends_on=[jobs.TaskDependency(task_key="has_test_rows", outcome="true")],
                  notebook_task=nt("quarantine")),
        jobs.Task(task_key="silver", notebook_task=nt("silver"), run_if=jobs.RunIf.NONE_FAILED, timeout_seconds=1800,
                  depends_on=[jobs.TaskDependency(task_key="has_test_rows", outcome="false"),
                              jobs.TaskDependency(task_key="quarantine")]),
        jobs.Task(task_key="plan", depends_on=dep("silver"), notebook_task=nt("plan")),
        jobs.Task(task_key="report_regions", depends_on=dep("plan"),
                  for_each_task=jobs.ForEachTask(inputs="{{tasks.plan.values.regions}}", concurrency=2,
                      task=jobs.Task(task_key="report_regions_iteration", notebook_task=jobs.NotebookTask(
                          notebook_path=nb["region_report"],
                          base_parameters={"region": "{{input.region}}", "target": "{{input.target}}",
                                           "run_id": "{{job.run_id}}"})))),
        jobs.Task(task_key="publish", depends_on=dep("report_regions"), notebook_task=nt("publish")),
        jobs.Task(task_key="notify", depends_on=dep("silver", "report_regions"), run_if=jobs.RunIf.AT_LEAST_ONE_FAILED,
                  notebook_task=nt("notify")),
    ],
    timeout_seconds=3600,
    health=jobs.JobsHealthRules(rules=[jobs.JobsHealthRule(metric=jobs.JobsHealthMetric.RUN_DURATION_SECONDS,
                                                           op=jobs.JobsHealthOperator.GREATER_THAN, value=1200)]),
    email_notifications=jobs.JobEmailNotifications(on_failure=[me], on_duration_warning_threshold_exceeded=[me]),
    queue=jobs.QueueSettings(enabled=True),
    max_concurrent_runs=1,
    schedule=jobs.CronSchedule(quartz_cron_expression="0 0 2 * * ?", timezone_id="Europe/Berlin",
                               pause_status=jobs.PauseStatus.PAUSED),
)
```

```docs
Configure task dependencies (Run if) | https://docs.databricks.com/aws/en/jobs/run-if
Set a retry policy | https://docs.databricks.com/aws/en/jobs/configure-task#retries
Run jobs on a schedule | https://docs.databricks.com/aws/en/jobs/scheduled
```

## Task 3: run it and check every task

Run the job now (the schedule stays paused), print the tasks and the outputs, and look at the report table.

**Expected:** run result SUCCESS. `quality_check` returns `test_rows=1238, cancelled_rows=3596`; `has_test_rows` is SUCCESS with outcome true; `quarantine` 1,238 rows; `silver` 58,762 rows; `plan` 4 regions; `publish` 4 report rows; `notify` EXCLUDED. The For each task shows 4 iterations on the run page.

```python todo
# TODO: run = w.jobs.run_now(job_id=...).result(); show_run(run); outputs(run)
# TODO: display lj_cap_region_report
```

```python solution
run = w.jobs.run_now(job_id=job_id).result()
show_run(run)
outputs(run)
fe = [t for t in run.tasks if t.task_key == "report_regions"][0]
if fe.for_each_task and fe.for_each_task.stats and fe.for_each_task.stats.task_run_stats:
    s = fe.for_each_task.stats.task_run_stats
    print("iterations:", s.total_iterations, "succeeded:", s.succeeded_iterations)
display(spark.sql("SELECT region, target, revenue, pct_of_target FROM lj_cap_region_report ORDER BY region"))
```

```docs
View job run details | https://docs.databricks.com/aws/en/jobs/monitor#view-job-run-details
```

## Task 4: break it, then repair it

Start a run with `fail_silver=yes`. Predict the state of every task first. Then repair the run: re-run `silver` and everything after it, with the override `fail_silver=no`. You get a failure email: that is the notification working.

**Expected:** first `silver` FAILED, `plan`, `report_regions`, `publish` UPSTREAM_FAILED, `notify` SUCCESS, run FAILED. After the repair: the same run id, `bronze` to `quarantine` **not** re-run, `silver` to `publish` SUCCESS, `notify` EXCLUDED, run SUCCESS.

```python todo
# TODO: bad = w.jobs.run_now(job_id=..., job_parameters={...}).result(); show_run(bad)
# TODO: rep = w.jobs.repair_run(run_id=..., rerun_tasks=[...], rerun_dependent_tasks=True, job_parameters={...})
# TODO: poll w.jobs.get_run(..., include_history=True) until the repair with id rep.response.repair_id is TERMINATED
```

```python solution
bad = w.jobs.run_now(job_id=job_id, job_parameters={"fail_silver": "yes"}).result()
show_run(bad)

rep = w.jobs.repair_run(run_id=bad.run_id, rerun_tasks=["silver"], rerun_dependent_tasks=True,
                        job_parameters={"fail_silver": "no"})
repair_id = rep.response.repair_id
DONE = (jobs.RunLifeCycleState.TERMINATED, jobs.RunLifeCycleState.SKIPPED, jobs.RunLifeCycleState.INTERNAL_ERROR)
for _ in range(120):                       # up to about 20 minutes
    time.sleep(10)
    fixed = w.jobs.get_run(bad.run_id, include_history=True)
    item = [h for h in fixed.repair_history or [] if h.id == repair_id]
    if item and item[0].state and item[0].state.life_cycle_state in DONE:
        break
print("repair", repair_id, "→", item[0].state.result_state if item else "?")
show_run(fixed)
```

The task list now shows the original attempts and the repaired ones: same run, a new repair in its history.

> 🎯 **Exam tip:** a repair run uses the **current** job settings and notebook code, so the usual fix is: correct the code, then **Repair run** from the failed task. You can also change job parameters for the repair, as you did here.

```docs
Troubleshoot and repair job failures | https://docs.databricks.com/aws/en/jobs/repair-job-failures
```

## Task 5: read the history from the system tables

Query `system.lakeflow.job_task_run_timeline` for your job: one row per task run (long runs are split into hourly slices), with `task_key`, `result_state` and the period. Wrap it in `try`: the table needs access to the `system.lakeflow` schema, and new runs can take a while to appear.

**Expected:** rows for today's runs; `silver` appears once with a failed and once with a succeeded result.

```python todo
# TODO: SELECT job_run_id, task_key, result_state, period_start_time, period_end_time
#       FROM system.lakeflow.job_task_run_timeline WHERE job_id = '<job_id>' ...
```

```python solution
q = f"""
SELECT job_run_id, task_key, result_state, period_start_time, period_end_time,
       timestampdiff(SECOND, period_start_time, period_end_time) AS seconds
FROM system.lakeflow.job_task_run_timeline
WHERE job_id = '{job_id}' AND period_start_time >= current_date() - INTERVAL 1 DAY
ORDER BY period_start_time
"""
try:
    df = spark.sql(q)
    display(df) if df.count() else print("No rows yet: system tables can lag behind. Try again later.")
except Exception as e:
    print("No access to system.lakeflow here:", str(e).splitlines()[0][:160])
```

```docs
Jobs system tables | https://docs.databricks.com/aws/en/admin/system-tables/jobs
```

## ⚠️ Common mistakes

- ❌ Joining If/else branches with All succeeded: one branch is always skipped, so the join never runs.
- ❌ DELETE + INSERT into one table from parallel For each iterations: concurrent writes conflict. Append, or write per-iteration tables.
- ❌ An unpaused schedule on a lab job: it runs (and costs) every night.
- ❌ Re-running the whole job after a late failure instead of a repair run.

## 🧹 Clean up

Delete the job: it has a paused schedule, but nothing should stay behind from a lab.

```python run
# Delete the capstone job (the tables stay; uncomment to drop them)
delete_jobs("nightly")
# for t in ["lj_cap_bronze", "lj_cap_quarantine", "lj_cap_silver", "lj_cap_region_report"]:
#     spark.sql(f"DROP TABLE IF EXISTS {t}")
```
