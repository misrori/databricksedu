---
title: "Control flow: Run if, If/else and For each"
summary: Decide at run time what runs. Set Run if conditions for alert and clean-up tasks, branch on a task value with an If/else condition task, join the branches safely, and loop over regions with a For each task that runs iterations in parallel.
icon: 🔀
level: Intermediate
minutes: 25
group: Parameters and control flow
tags: [Lakeflow Jobs, Run if, If/else condition, For each, Task values]
kind: demo
---
# Control flow: Run if, If/else and For each

> Last night the quality check found 1,238 TEST orders. Some nights it finds none. When it finds some, the job should move them to a quarantine table; when a region report breaks, someone should hear about it; and there are four regions today but maybe six next year. A fixed chain of tasks cannot do that. Control flow can.

**The one idea to remember:** **Run if** decides whether a task starts given how its upstream tasks ended; an **If/else condition** task picks a branch from a value; a **For each** task runs one nested task once per input. None of the three needs compute of its own.

## 🚦 Run if: six conditions

Every task with dependencies has a `run_if`. The default is `ALL_SUCCESS`.

| `run_if` | UI name | The task runs when… |
|---|---|---|
| `ALL_SUCCESS` | All succeeded | every dependency succeeded (default) |
| `AT_LEAST_ONE_SUCCESS` | At least one succeeded | one or more succeeded |
| `NONE_FAILED` | None failed | nothing failed and at least one ran (skipped is fine) |
| `ALL_DONE` | All done | every dependency finished, whatever the result |
| `AT_LEAST_ONE_FAILED` | At least one failed | one or more failed |
| `ALL_FAILED` | All failed | every dependency failed |

A task whose condition is not met does not run: it is **Upstream failed** when a failure caused it, otherwise **Excluded**. Use `ALL_DONE` for clean-up, `AT_LEAST_ONE_FAILED` for an alert or rollback task.

```docs
Configure task dependencies (Run if) | https://docs.databricks.com/aws/en/jobs/run-if
```

## 🎮 Play with Run if

Click the upstream tasks to change how they ended and read the result of all six rules. The second step joins two If/else branches: find the one rule that lets `publish` run either way but not after a failure.

```sim jobs-storyboard#runif
title: Run if evaluator
height: 640
caption: Set the outcome of three upstream tasks, then join two If/else branches.
```

> 🎯 **Exam tip:** "A task must run after the others even if some of them failed" → **All done**. "Send an alert only when something failed" → **At least one failed**. Joining two If/else branches → **None failed**, because one branch is always skipped.

```docs
Configure task dependencies (Run if) | https://docs.databricks.com/aws/en/jobs/run-if
```

## 🔀 If/else condition task

A condition task compares two operands: `left`, `op`, `right`. Operands are usually references such as `{{tasks.quality_check.values.bad_rows}}` or `{{job.parameters.env}}`.

- `EQUAL_TO`, `NOT_EQUAL` compare **strings**: `"12.0"` is not equal to `"12"`.
- `GREATER_THAN`, `GREATER_THAN_OR_EQUAL`, `LESS_THAN`, `LESS_THAN_OR_EQUAL` compare **numbers**.
- The result is the outcome `true` or `false`. A downstream task picks a branch with `depends_on: [{"task_key": "has_bad_rows", "outcome": "true"}]`.
- The branch that is not taken is **Excluded**, and so is everything that depends only on it.

```docs
If/else condition task | https://docs.databricks.com/aws/en/jobs/tasks/if-else
```

## 🔁 For each task

A For each task runs one **nested task** once per element of `inputs`: a JSON array, or a reference to one (a task value or a job parameter).

The nested task is a normal task (here a notebook task) with its own parameters; the JSON is at the end of the demo. 
Inside the nested task, `{{input}}` is the current element; for an array of objects, `{{input.region}}` reads one field. `concurrency` (default 1, up to 100) is how many iterations run at once. If any iteration fails, the For each task fails, and tasks that depend on it follow their Run if.

```docs
For each task | https://docs.databricks.com/aws/en/jobs/tasks/for-each
```

## 🎮 Branch and loop

Compare a task value the way the condition task does (try `"12.0"` with EQUAL_TO and GREATER_THAN_OR_EQUAL), then change the concurrency of a loop and watch the timeline get shorter.

```sim jobs-storyboard#branch
title: If/else and For each
height: 680
caption: String versus numeric comparison, then iterations with a concurrency setting.
```

```docs
Control the flow of tasks | https://docs.databricks.com/aws/en/jobs/control-flow
```

## 🗺️ The job we build now

```viz flow
{"title": "dbxedu_lj_<you>_flow",
 "nodes": [{"icon": "🔎", "title": "quality_check", "sub": "sets task value bad_rows", "color": "blue"},
           {"icon": "🔀", "title": "has_bad_rows", "sub": "If/else: bad_rows > 0", "color": "purple"},
           {"icon": "🚧", "title": "quarantine | all_clean", "sub": "true branch | false branch", "color": "amber"},
           {"icon": "🥈", "title": "silver_orders", "sub": "run_if: NONE_FAILED", "color": "silver"},
           {"icon": "🔁", "title": "region_reports", "sub": "For each region, concurrency 2", "color": "green"}],
 "steps": [
  {"label": "Check", "focus": [0], "note": "Counts the rows with the status in job parameter `bad_status` (default TEST) and sets `bad_rows`."},
  {"label": "Branch", "focus": [1, 2], "note": "1,238 > 0: `quarantine` runs, `all_clean` is Excluded. With 0 bad rows it is the other way round."},
  {"label": "Join", "focus": [3], "note": "`silver_orders` depends on both branches. NONE_FAILED lets it run although one branch was skipped."},
  {"label": "Loop", "focus": [4], "note": "Four iterations, two at a time. A last task `notify_on_failure` (AT_LEAST_ONE_FAILED) watches silver and the loop."}
 ]}
```

```docs
Control the flow of tasks | https://docs.databricks.com/aws/en/jobs/control-flow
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

## 🧪 Step 1: the task notebooks

Five small notebooks. The job parameters `bad_status` and `break_region` let us steer the run from outside: which status counts as bad, and which region report should crash (none by default).

```python run
# Write the notebooks of the control-flow job
nb_check = put_notebook("lj_flow_quality_check", HEADER + '''
bad_status = dbutils.widgets.get("bad_status")
bad = spark.table("fact_orders").where(f"status = '{bad_status}'").count()
dbutils.jobs.taskValues.set(key="bad_rows", value=bad)
dbutils.notebook.exit(f"{bad} rows with status {bad_status}")
''')
nb_quarantine = put_notebook("lj_flow_quarantine", HEADER + '''
bad_status = dbutils.widgets.get("bad_status")
spark.sql(f"CREATE OR REPLACE TABLE lj_flow_quarantine AS SELECT *, current_timestamp() AS _quarantined_at FROM fact_orders WHERE status = '{bad_status}'")
dbutils.notebook.exit(f"lj_flow_quarantine: {spark.table('lj_flow_quarantine').count()} rows")
''')
nb_clean = put_notebook("lj_flow_all_clean", HEADER + '''
dbutils.notebook.exit("nothing to quarantine")
''')
nb_silver = put_notebook("lj_flow_silver", HEADER + '''
bad_status = dbutils.widgets.get("bad_status")
spark.sql(f"""CREATE OR REPLACE TABLE lj_flow_silver AS
SELECT o.*, round(o.quantity * p.unit_price * (1 - o.discount), 2) AS revenue, c.region
FROM fact_orders o JOIN dim_product p USING (product_id) JOIN dim_customer c USING (customer_id)
WHERE o.status <> '{bad_status}'""")
spark.sql("CREATE OR REPLACE TABLE lj_flow_region_revenue (region STRING, orders BIGINT, revenue DOUBLE, run_id STRING)")
dbutils.notebook.exit(f"lj_flow_silver: {spark.table('lj_flow_silver').count()} rows")
''')
nb_region = put_notebook("lj_flow_region_report", HEADER + '''
region = dbutils.widgets.get("region")
if region == dbutils.widgets.get("break_region"):
    raise RuntimeError(f"simulated bug in the report for {region}")
spark.sql(f"""INSERT INTO lj_flow_region_revenue
SELECT region, count(*), round(sum(revenue), 2), '{dbutils.widgets.get("job_run")}'
FROM lj_flow_silver WHERE status = 'COMPLETED' AND region = '{region}' GROUP BY region""")
dbutils.notebook.exit(f"{region}: done")
''')
nb_notify = put_notebook("lj_flow_notify", HEADER + '''
dbutils.notebook.exit("something failed upstream: this is where a message to the on-call channel would go")
''')
print("6 notebooks in", TASK_DIR)
```

Each iteration **appends** one row with `INSERT INTO`. Appends from parallel iterations do not conflict; four parallel `CREATE OR REPLACE` of the same table would.

## 🧪 Step 2: create the job

Look at three things in the code: `condition_task` and the `outcome` on the two branch dependencies, `run_if=NONE_FAILED` on the join, and the nested `task` inside `for_each_task`.

```python run
# Create the job "flow": If/else, a NONE_FAILED join, For each and an AT_LEAST_ONE_FAILED alert
def nb(key, path, deps=(), run_if=None, params=None):
    return jobs.Task(task_key=key, run_if=run_if, notebook_task=jobs.NotebookTask(notebook_path=path, base_parameters=params),
                     depends_on=[d if isinstance(d, jobs.TaskDependency) else jobs.TaskDependency(task_key=d) for d in deps])

REGIONS = ["EMEA", "North America", "APAC", "LATAM"]
job_id = recreate_job("flow",
    parameters=[jobs.JobParameterDefinition(name="bad_status", default="TEST"),
                jobs.JobParameterDefinition(name="break_region", default="none")],
    tasks=[
        nb("quality_check", nb_check),
        jobs.Task(task_key="has_bad_rows", depends_on=[jobs.TaskDependency(task_key="quality_check")],
                  condition_task=jobs.ConditionTask(left="{{tasks.quality_check.values.bad_rows}}",
                                                    op=jobs.ConditionTaskOp.GREATER_THAN, right="0")),
        nb("quarantine", nb_quarantine, [jobs.TaskDependency(task_key="has_bad_rows", outcome="true")]),
        nb("all_clean", nb_clean, [jobs.TaskDependency(task_key="has_bad_rows", outcome="false")]),
        nb("silver_orders", nb_silver, ["quarantine", "all_clean"], run_if=jobs.RunIf.NONE_FAILED),
        jobs.Task(task_key="region_reports", depends_on=[jobs.TaskDependency(task_key="silver_orders")],
                  for_each_task=jobs.ForEachTask(inputs=json.dumps(REGIONS), concurrency=2,
                      task=nb("region_reports_iteration", nb_region,
                              params={"region": "{{input}}", "job_run": "{{job.run_id}}"}))),
        nb("notify_on_failure", nb_notify, ["silver_orders", "region_reports"], run_if=jobs.RunIf.AT_LEAST_ONE_FAILED),
    ])
```

```docs
If/else condition task | https://docs.databricks.com/aws/en/jobs/tasks/if-else
For each task | https://docs.databricks.com/aws/en/jobs/tasks/for-each
```

## ▶️ Step 3: three runs, three paths

A helper prints what the control-flow tasks decided. Then we run the job three times: with the defaults, with no bad rows, and with a broken region.

```python run
# Run 1: defaults (TEST rows exist → quarantine branch)
def flow_summary(run):
    show_run(run)
    for t in run.tasks:
        if t.condition_task:
            print(f"  ↳ {t.task_key}: {t.condition_task.left} {t.condition_task.op.value} {t.condition_task.right} → {t.condition_task.outcome}")
        if t.for_each_task and t.for_each_task.stats and t.for_each_task.stats.task_run_stats:
            s = t.for_each_task.stats.task_run_stats
            print(f"  ↳ {t.task_key}: {s.succeeded_iterations}/{s.total_iterations} iterations succeeded, {s.failed_iterations or 0} failed")

run1 = w.jobs.run_now(job_id=job_id).result()
flow_summary(run1)
display(spark.sql("SELECT * FROM lj_flow_region_revenue ORDER BY revenue DESC"))
```

**Expected:** `has_bad_rows` → `true`, `quarantine` SUCCESS, `all_clean` EXCLUDED, `silver_orders` SUCCESS (thanks to NONE_FAILED), 4/4 iterations, `notify_on_failure` EXCLUDED, and four rows in the region table.

```python run
# Run 2: no row has status UNKNOWN → false branch.  Run 3: the APAC report crashes → the alert task runs
run2 = w.jobs.run_now(job_id=job_id, job_parameters={"bad_status": "UNKNOWN"}).result()
flow_summary(run2)
run3 = w.jobs.run_now(job_id=job_id, job_parameters={"break_region": "APAC"}).result()
flow_summary(run3)
```

**Expected:** run 2 takes the `false` branch (`quarantine` is EXCLUDED). In run 3, `region_reports` FAILED with 3/4 iterations, and `notify_on_failure` runs and succeeds. Open run 3 in the UI: the For each task shows a table of iterations, and you can open the failed one.

```docs
View For each task runs | https://docs.databricks.com/aws/en/jobs/monitor#view-foreach-task-runs
```

## 🧾 The control-flow parts in JSON

```viz code
title: the three control-flow ideas in the job settings
lang: json
---
{"task_key": "has_bad_rows",
 "condition_task": {"left": "{{tasks.quality_check.values.bad_rows}}",
                    "op": "GREATER_THAN", "right": "0"}},
{"task_key": "quarantine",
 "depends_on": [{"task_key": "has_bad_rows", "outcome": "true"}]},
{"task_key": "silver_orders", "run_if": "NONE_FAILED",
 "depends_on": [{"task_key": "quarantine"}, {"task_key": "all_clean"}]},
{"task_key": "region_reports",
 "for_each_task": {"inputs": "[\"EMEA\", \"North America\", \"APAC\", \"LATAM\"]",
   "concurrency": 2,
   "task": {"task_key": "region_reports_iteration",
            "notebook_task": {"base_parameters": {"region": "{{input}}"}}}}}
---
1-3 | condition | Numeric comparison of a task value with a constant. Outcome: true or false.
4-5 | branch | `outcome` is only allowed on a dependency on a condition task.
6-7 | join | One branch is always Excluded. NONE_FAILED still runs; ALL_SUCCESS would not.
8-12 | loop | A JSON array (or a reference to one), at most 2 iterations at a time, and the nested task that `{{input}}` feeds.
```

> 🎯 **Exam tip:** an If/else condition task does not run code and needs no compute. Questions that ask how to "run task B only if task A found bad records" want a **task value** plus an **If/else condition task**, not a notebook that calls the Jobs API.

```docs
If/else condition task | https://docs.databricks.com/aws/en/jobs/tasks/if-else
For each task | https://docs.databricks.com/aws/en/jobs/tasks/for-each
Run if | https://docs.databricks.com/aws/en/jobs/run-if
```

## 🧹 Clean up

```python run
# Delete the control-flow job (the lj_flow_ tables are small; drop them if you like)
delete_jobs("flow")
# for t in ["lj_flow_quarantine", "lj_flow_silver", "lj_flow_region_revenue"]: spark.sql(f"DROP TABLE IF EXISTS {t}")
```

## ⚠️ Common mistakes

- ❌ `ALL_SUCCESS` on the task that joins two If/else branches: it never runs.
- ❌ `ALL_DONE` on a publish task: it also runs after a failure and publishes bad data.
- ❌ `EQUAL_TO` to compare numbers: `"1238.0"` is not equal to `"1238"`. Use a numeric operator.
- ❌ Parallel iterations that each `CREATE OR REPLACE` the same table: they conflict. Append, or write one table per input.
- ✅ Small decisions as task values, the branching in the job, so the run page shows which path was taken.

## 🧭 Cheat sheet

| Goal | Setting |
|---|---|
| Alert / rollback | `run_if: AT_LEAST_ONE_FAILED` |
| Clean-up whatever happens | `run_if: ALL_DONE` |
| Join If/else branches | `run_if: NONE_FAILED` |
| Branch on a value | `condition_task` + `depends_on.outcome: "true"/"false"` |
| Loop | `for_each_task: {inputs, concurrency, task}` with `{{input}}` |
