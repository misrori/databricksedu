---
title: "Demo: repair a failed run, then monitor every run"
summary: Break the silver task of the nightly job, repair only what failed with a corrected parameter, and prove that bronze was not re-run. Then monitor runs in the Jobs UI, with the SDK and with the system.lakeflow tables.
icon: 🩹
level: Intermediate
minutes: 24
group: Operate jobs
tags: [Lakeflow Jobs, Repair run, Monitoring, System tables, system.lakeflow]
kind: demo
---
# Demo: repair a failed run, then monitor every run

> 03:10, the nightly run failed in `silver_orders`. Bronze took 40 minutes and is fine. You fix the cause and want tonight's tables, without loading bronze again, without a new run that hides the old one. That is a **repair run**.

**The one idea to remember:** a **repair** re-runs only the failed tasks and the tasks after them, **inside the same run** (same run id), with the **current** job settings and code and optional new parameters. Successful tasks keep their results.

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

## 🩹 What a repair does

```viz table
{"title": "run 918273645 of dbxedu_lj_you_repair", "columns": ["task", "first attempt", "repair 1"],
 "rows": [["bronze_orders", "Succeeded", "-"], ["customers_by_region", "Succeeded", "-"], ["silver_orders", "Failed", "-"], ["gold_daily_revenue", "Upstream failed", "-"]],
 "steps": [
  {"label": "Run fails", "note": "silver raised an error, so gold never started: **Upstream failed**. The parallel task succeeded. Run result: Failed.", "hl": [2, 3]},
  {"label": "Fix the cause", "note": "Change the code, a setting or a parameter. The repair uses the **current** job definition and notebooks."},
  {"label": "Repair run", "note": "Only silver and the tasks that depend on it run again. bronze and customers keep their output.", "upd": {"0": {"repair 1": "kept"}, "1": {"repair 1": "kept"}, "2": {"repair 1": "Succeeded"}, "3": {"repair 1": "Succeeded"}}, "hl": [2, 3]},
  {"label": "Same run", "note": "The run id stays the same; the run page shows a repair history. Run result: Succeeded."}
 ]}
```

In the UI: open the failed run, click **Repair run**, check the tasks (failed ones and their dependents are preselected), optionally change parameters, **Repair run**.

```docs
Troubleshoot and repair job failures | https://docs.databricks.com/aws/en/jobs/repair-job-failures
```

## 🎮 Repair in the simulator

Plant a bug, run, then fix it and repair: only red and grey tasks run again.

```sim jobs-storyboard#dag
title: Run, fail, repair
height: 680
caption: Plant a 🐞 in silver_orders, run, fix it, then press Repair. Count the tasks that run twice.
```

```docs
Re-run failed and skipped tasks | https://docs.databricks.com/aws/en/jobs/repair-job-failures#re-run-failed-and-skipped-tasks
```

## 🧪 Step 1: a job with a switch that breaks silver

The job parameter `break_silver` defaults to `yes`, so the first run fails in silver. Bronze returns its load time, and every task run has an id, so we can prove later what ran again.

```python run
# Four task notebooks: bronze, a parallel task, a silver that can break, and gold
nb_bronze = put_notebook("lj_rep_bronze", HEADER + '''
spark.sql("CREATE OR REPLACE TABLE lj_rep_bronze AS SELECT *, current_timestamp() AS _loaded_at FROM fact_orders")
dbutils.notebook.exit(f"loaded at {spark.table('lj_rep_bronze').first()['_loaded_at']}")
''')
nb_cust = put_notebook("lj_rep_customers", HEADER + '''
spark.sql("CREATE OR REPLACE TABLE lj_rep_customers AS SELECT region, count(*) AS customers FROM dim_customer GROUP BY region")
dbutils.notebook.exit(f"{spark.table('lj_rep_customers').count()} regions")
''')
nb_silver = put_notebook("lj_rep_silver", HEADER + '''
if dbutils.widgets.get("break_silver") == "yes":
    raise ValueError("silver_orders: unexpected status 'TEST' in 1238 rows (simulated bug)")
spark.sql("CREATE OR REPLACE TABLE lj_rep_silver AS SELECT * FROM lj_rep_bronze WHERE status <> 'TEST'")
dbutils.notebook.exit(f"lj_rep_silver: {spark.table('lj_rep_silver').count()} rows")
''')
nb_gold = put_notebook("lj_rep_gold", HEADER + '''
spark.sql("""CREATE OR REPLACE TABLE lj_rep_daily AS
SELECT order_date, count(*) AS orders FROM lj_rep_silver WHERE status = 'COMPLETED' GROUP BY order_date""")
dbutils.notebook.exit(f"lj_rep_daily: {spark.table('lj_rep_daily').count()} days")
''')
nb = lambda p: jobs.NotebookTask(notebook_path=p)
job_id = recreate_job("repair", max_concurrent_runs=1,
    parameters=[jobs.JobParameterDefinition(name="break_silver", default="yes")],
    tasks=[jobs.Task(task_key="bronze_orders", notebook_task=nb(nb_bronze)),
           jobs.Task(task_key="customers_by_region", notebook_task=nb(nb_cust)),
           jobs.Task(task_key="silver_orders", notebook_task=nb(nb_silver),
                     depends_on=[jobs.TaskDependency(task_key="bronze_orders")]),
           jobs.Task(task_key="gold_daily_revenue", notebook_task=nb(nb_gold),
                     depends_on=[jobs.TaskDependency(task_key="silver_orders")])])
```

```docs
Job parameters | https://docs.databricks.com/aws/en/jobs/job-parameters
```

## 💥 Step 2: the nightly run fails

```python run
# Run and wait: expect FAILED, with gold UPSTREAM_FAILED
run = w.jobs.run_now(job_id=job_id).result()
show_run(run)
outputs(run)
before = {t.task_key: t.run_id for t in run.tasks}
```

`silver_orders` is **FAILED**, `gold_daily_revenue` **UPSTREAM_FAILED**, the other two **SUCCESS**. The failed task's output shows the error message: that is where you start reading.

```docs
Identify the cause of failure | https://docs.databricks.com/aws/en/jobs/repair-job-failures#identify-the-cause-of-failure
```

## 🔧 Step 3: repair with a corrected parameter

`repair_run` starts the repair and returns its `repair_id`. Its waiter may return at once, because the run was already terminated, so we wait for **this repair** in the run's repair history.

```python run
# Repair the failed tasks and their dependents, with break_silver = no
def wait_for_repair(run_id, repair_id, timeout_s=1200):
    """Poll the run until the repair with this id is finished, then return the run (with history)."""
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        r = w.jobs.get_run(run_id, include_history=True)
        item = [h for h in (r.repair_history or []) if h.id == repair_id]
        state = item[0].state.life_cycle_state.value if item and item[0].state and item[0].state.life_cycle_state else None
        if state in ("TERMINATED", "SKIPPED", "INTERNAL_ERROR"):
            return r
        time.sleep(10)
    raise TimeoutError("repair still running; check the run page")

repair = w.jobs.repair_run(run_id=run.run_id, rerun_all_failed_tasks=True, rerun_dependent_tasks=True,
                           job_parameters={"break_silver": "no"})
repaired = wait_for_repair(run.run_id, repair.response.repair_id)
print("same run id:", repaired.run_id == run.run_id, "| result:", repaired.state.result_state)
for h in repaired.repair_history:
    print(f"  {h.type.value if h.type else '?':9} id={h.id}  {h.state.result_state.value if h.state and h.state.result_state else '-':10} task runs {h.task_run_ids}")
```

```docs
Re-run failed and skipped tasks | https://docs.databricks.com/aws/en/jobs/repair-job-failures#re-run-failed-and-skipped-tasks
```

## 🔍 Step 4: prove what ran again

```python run
# Latest task run per task: bronze keeps its task run id, silver and gold have new ones
after = {}
for t in sorted(repaired.tasks, key=lambda t: t.start_time or 0):
    after[t.task_key] = t
for key, t in after.items():
    again = "re-run" if t.run_id != before.get(key) else "kept"
    print(f"{key:22} {t.state.result_state.value if t.state.result_state else '-':10} {again}")
outputs(repaired)
```

Expected: bronze and customers **kept**, silver and gold **re-run** and successful; gold reports 669 days. The `loaded_at` of bronze is the time of the first attempt.

> 🎯 **Exam tip:** "A task in the middle of a long job failed; rerun it **without** re-running the tasks that succeeded" is a **repair run**. A new **Run now** starts from the beginning. During a repair you may change parameters, and the repair uses the **latest** job settings, so a fixed notebook is picked up.

```docs
View job run details | https://docs.databricks.com/aws/en/jobs/monitor#view-job-run-details
```

## 📊 Three places to watch runs

```viz compare
{"title": "Monitoring, from one run to all jobs",
 "items": [
  {"icon": "🖥️", "title": "Jobs UI", "sub": "Runs tab, Job runs page", "color": "blue", "points": ["matrix: one column per run, one cell per task", "Job runs: every job you can see, filter by status", "run page: graph, output, logs, repair history"]},
  {"icon": "🐍", "title": "Jobs API / SDK", "sub": "w.jobs.list_runs, get_run", "color": "green", "points": ["live state of a run", "good for scripts and checks", "one job at a time"]},
  {"icon": "🗄️", "title": "System tables", "sub": "system.lakeflow", "color": "purple", "points": ["every job and run in the account", "SQL, dashboards, alerts", "arrives with a delay"]}
 ]}
```

```python run
# The last runs of the demo job, from the API
for r in w.jobs.list_runs(job_id=job_id, limit=5):
    print(r.run_id, r.trigger, r.state.result_state, f"{((r.end_time or 0) - (r.start_time or 0)) / 1000:.0f}s", r.run_page_url)
```

```docs
Monitor and observe jobs | https://docs.databricks.com/aws/en/jobs/monitor
Jobs system tables | https://docs.databricks.com/aws/en/admin/system-tables/jobs
tour: Databricks Workflows product tour | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-workflows
```

## 🗄️ The system.lakeflow tables

| Table | One row per | Key columns |
|---|---|---|
| `jobs` | job **version** (SCD type 2) | `job_id`, `name`, `change_time`, `delete_time` |
| `job_tasks` | task version | `job_id`, `task_key`, `depends_on_keys` |
| `job_run_timeline` | run, per time slice | `run_id`, `period_start_time`, `period_end_time`, `result_state`, `trigger_type` |
| `job_task_run_timeline` | task run, per time slice | `job_run_id`, `task_key`, `result_state` |

Long runs are split into **hourly slices**; `result_state` is set only on the last slice. For the current name of a job, take its latest row by `change_time`. Rows arrive with a delay (often minutes, sometimes hours), so today's demo run may not be there yet. Reading them needs `SELECT` on the `system.lakeflow` schema, which an admin grants.

```docs
Jobs system tables | https://docs.databricks.com/aws/en/admin/system-tables/jobs
```

## 🧪 Step 5: query the run history

```python run
# Failed runs, success rate and slowest tasks from system.lakeflow (needs SELECT on the schema)
def sysq(title, q):
    print("──", title)
    try:
        display(spark.sql(q))
    except Exception as e:
        print("   not available here:", str(e).splitlines()[0][:150])

sysq("failed runs, last 7 days", """
WITH latest AS (SELECT * FROM system.lakeflow.jobs
                QUALIFY row_number() OVER (PARTITION BY workspace_id, job_id ORDER BY change_time DESC) = 1)
SELECT l.name, r.run_id, r.period_end_time, r.result_state, r.termination_code, r.trigger_type
FROM system.lakeflow.job_run_timeline r JOIN latest l USING (workspace_id, job_id)
WHERE r.period_start_time >= current_date() - INTERVAL 7 DAYS
  AND r.result_state IS NOT NULL AND r.result_state <> 'SUCCEEDED'
ORDER BY r.period_end_time DESC LIMIT 20""")

sysq("success rate per job, last 30 days", """
SELECT job_id, count(*) AS runs, round(100 * avg(IF(result_state = 'SUCCEEDED', 1, 0)), 1) AS success_pct
FROM system.lakeflow.job_run_timeline
WHERE result_state IS NOT NULL AND period_start_time >= current_date() - INTERVAL 30 DAYS
GROUP BY job_id ORDER BY runs DESC LIMIT 20""")

sysq("slowest task runs, last 7 days", """
SELECT job_id, task_key, run_id, sum(timestampdiff(SECOND, period_start_time, period_end_time)) AS seconds
FROM system.lakeflow.job_task_run_timeline
WHERE period_start_time >= current_date() - INTERVAL 7 DAYS
GROUP BY ALL ORDER BY seconds DESC LIMIT 10""")
```

The durations are summed over the slices of each task run. Put such queries in a dashboard or a SQL alert, and the whole team sees failing jobs without opening each one.

> 🎯 **Exam tip:** "Report the failure rate of all jobs in the workspace over the last month" is a query on **`system.lakeflow.job_run_timeline`** (joined to `system.lakeflow.jobs` for names), not a loop over the Jobs UI.

```docs
Jobs system tables: example queries | https://docs.databricks.com/aws/en/admin/system-tables/jobs#common-join-patterns
Monitor job costs with system tables | https://docs.databricks.com/aws/en/admin/system-tables/jobs-cost
```

## ⚠️ Common mistakes

- ❌ **Run now** after a failure: bronze loads again, and the failed run stays red in the history.
- ❌ Repairing without fixing the cause: the same task fails again.
- ❌ Summing `job_run_timeline` rows as if each row were one run: long runs have several slices.
- ❌ Reading the job name from any row of `system.lakeflow.jobs`: take the latest version.
- ✅ Read the error of the failed task, fix the code or parameter, repair, then check the repair history.

## 🧹 Clean up

```python run
# Delete the demo job (the lj_rep_* tables stay; they are small)
delete_jobs("repair")
# for t in ["lj_rep_bronze", "lj_rep_customers", "lj_rep_silver", "lj_rep_daily"]: spark.sql(f"DROP TABLE IF EXISTS {t}")
```

## 🧭 Cheat sheet

| Goal | SDK / SQL |
|---|---|
| repair failed tasks and dependents | `w.jobs.repair_run(run_id, rerun_all_failed_tasks=True, rerun_dependent_tasks=True)` |
| repair chosen tasks | `w.jobs.repair_run(run_id, rerun_tasks=["silver_orders"])` |
| new parameters for the repair | `job_parameters={"break_silver": "no"}` |
| repair history | `w.jobs.get_run(run_id, include_history=True).repair_history` |
| recent runs | `w.jobs.list_runs(job_id=..., limit=...)` |
| all jobs, all runs | `system.lakeflow.job_run_timeline`, `job_task_run_timeline` |
