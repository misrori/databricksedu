---
title: "Lab: a job that plans its own work"
summary: Read the sales regions from a config file in a planning task, loop over them with a For each task fed by a task value, compare each region with its target, and branch on the result. Then add a region without touching the job.
icon: 🧭
level: Intermediate
minutes: 30
group: Parameters and control flow
tags: [Lab, For each, Task values, If/else condition, Job parameters]
kind: lab
---
# Lab: a job that plans its own work

> Sales keeps its regions and revenue targets in `config/regions.json` in the course volume. Every night they want to know which regions reached their target for 2025, and they want an escalation when one did not. Next quarter they will add regions, and nobody wants to edit the job when that happens.

**The one idea to remember:** a planning task turns configuration into a **task value**; a **For each** task loops over `{{tasks.plan.values.regions}}`, so the shape of the run follows the data, not the job definition.

## 🗺️ The job you build

```viz flow
{"title": "dbxedu_lj_<you>_dynamic",
 "nodes": [{"icon": "🗒️", "title": "plan", "sub": "reads regions.json, sets task value regions", "color": "blue"},
           {"icon": "🔁", "title": "region_targets", "sub": "For each {{tasks.plan.values.regions}}", "color": "green"},
           {"icon": "📊", "title": "check_targets", "sub": "sets task value missed", "color": "teal"},
           {"icon": "🔀", "title": "any_missed", "sub": "If/else: missed > 0", "color": "purple"},
           {"icon": "🚨", "title": "escalate", "sub": "only on the true branch", "color": "red"}],
 "steps": [
  {"label": "Plan", "focus": [0], "note": "The job parameter `config_path` says which file to read. The task stores the list of regions as a task value."},
  {"label": "Loop", "focus": [1], "note": "One iteration per region object. `{{input.region}}` and `{{input.target}}` become the nested task's parameters."},
  {"label": "Check", "focus": [2], "note": "Counts the regions below target and stores the number."},
  {"label": "Branch", "focus": [3, 4], "note": "If any region missed, `escalate` runs; otherwise it is Excluded and the run is still a success."}
 ]}
```

```docs
For each task | https://docs.databricks.com/aws/en/jobs/tasks/for-each
If/else condition task | https://docs.databricks.com/aws/en/jobs/tasks/if-else
```

## 📄 The configuration

```python run
# What the planning task will read: one object per region, with a revenue target in USD
CONFIG_PATH = DA.path("config", "regions.json")
print(CONFIG_PATH)
print(open(CONFIG_PATH).read())
```

Files in a Unity Catalog volume are plain files for Python on serverless: `open()` and `json.load()` work on `/Volumes/...` paths, in a job task too.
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

## Task 1: the planning notebook

Write `lj_dyn_plan`. It reads the job parameter `config_path`, loads the JSON list, creates (or replaces) the empty result table `lj_dyn_targets` (`region STRING, target DOUBLE, revenue_2025 DOUBLE, hit BOOLEAN`), sets the task value `regions` to the list and exits with a short message.

**Expected:** a notebook path. A task value can hold the whole list: it is four small objects, far below the 48 KiB limit.

```python todo
# TODO: nb_plan = put_notebook("lj_dyn_plan", HEADER + '''...''')
#       json.load(open(config_path)); CREATE OR REPLACE TABLE lj_dyn_targets (...); dbutils.jobs.taskValues.set(...)
```

```python solution
nb_plan = put_notebook("lj_dyn_plan", HEADER + '''
import json
config_path = dbutils.widgets.get("config_path")
with open(config_path) as f:
    regions = json.load(f)
spark.sql("CREATE OR REPLACE TABLE lj_dyn_targets (region STRING, target DOUBLE, revenue_2025 DOUBLE, hit BOOLEAN)")
dbutils.jobs.taskValues.set(key="regions", value=regions)
dbutils.notebook.exit(f"{len(regions)} regions: " + ", ".join(r["region"] for r in regions))
''')
print(nb_plan)
```

```docs
Use task values to pass information | https://docs.databricks.com/aws/en/jobs/task-values
```

## Task 2: the notebook of one iteration

Write `lj_dyn_region_target`. It reads the parameters `region` and `target`, computes the 2025 revenue of COMPLETED orders of customers in that region (`quantity * unit_price * (1 - discount)`), and **appends** one row to `lj_dyn_targets`. Make it return a row even for a region without orders (revenue 0).

Why append and not `CREATE OR REPLACE`? Several iterations run at the same time.

```python todo
# TODO: nb_region = put_notebook("lj_dyn_region_target", HEADER + '''...''')
#       an aggregate without GROUP BY always returns one row: coalesce(sum(...), 0)
```

```python solution
nb_region = put_notebook("lj_dyn_region_target", HEADER + '''
region = dbutils.widgets.get("region")
target = float(dbutils.widgets.get("target"))
rev = spark.sql(f"""
SELECT coalesce(round(sum(o.quantity * p.unit_price * (1 - o.discount)), 2), 0) AS revenue
FROM fact_orders o JOIN dim_product p USING (product_id) JOIN dim_customer c USING (customer_id)
WHERE c.region = '{region}' AND o.status = 'COMPLETED' AND year(o.order_date) = 2025
""").first().revenue
spark.sql(f"INSERT INTO lj_dyn_targets VALUES ('{region}', {target}, {rev}, {str(rev >= target).lower()})")
dbutils.notebook.exit(f"{region}: {rev:,.0f} of {target:,.0f}")
''')
print(nb_region)
```

```docs
For each task | https://docs.databricks.com/aws/en/jobs/tasks/for-each
Dynamic value references | https://docs.databricks.com/aws/en/jobs/dynamic-value-references
```

## Task 3: the check and the escalation

These two are given. Run the cell.

```python run
# check_targets sets the task value "missed"; escalate lists the regions below target
nb_check = put_notebook("lj_dyn_check_targets", HEADER + '''
missed = spark.sql("SELECT count_if(NOT hit) AS m FROM lj_dyn_targets").first().m
dbutils.jobs.taskValues.set(key="missed", value=missed)
dbutils.notebook.exit(f"{missed} region(s) below target")
''')
nb_escalate = put_notebook("lj_dyn_escalate", HEADER + '''
rows = spark.sql("SELECT region FROM lj_dyn_targets WHERE NOT hit ORDER BY region").collect()
dbutils.notebook.exit("ESCALATE: below target: " + ", ".join(r.region for r in rows))
''')
print(nb_check, nb_escalate, sep="\n")
```

```docs
If/else condition task | https://docs.databricks.com/aws/en/jobs/tasks/if-else
Run if | https://docs.databricks.com/aws/en/jobs/run-if
```

## Task 4: create the job

Create the job `dynamic` with a job parameter `config_path` (default `CONFIG_PATH`) and five tasks:

- `plan` (notebook)
- `region_targets`: a For each task, `inputs` = `{{tasks.plan.values.regions}}`, `concurrency` 4, nested notebook task with `region` = `{{input.region}}`, `target` = `{{input.target}}`
- `check_targets` after the loop
- `any_missed`: a condition task, `{{tasks.check_targets.values.missed}}` GREATER_THAN `0`
- `escalate` on the `true` outcome

**Expected:** a job id and a link. In the **Tasks** tab the For each task shows its nested task inside it.

```python todo
# TODO: job_id = recreate_job("dynamic", parameters=[jobs.JobParameterDefinition(name="config_path", default=CONFIG_PATH)], tasks=[...])
```

```python solution
def dep(key, outcome=None):
    return jobs.TaskDependency(task_key=key, outcome=outcome)

job_id = recreate_job("dynamic",
    parameters=[jobs.JobParameterDefinition(name="config_path", default=CONFIG_PATH)],
    tasks=[
        jobs.Task(task_key="plan", notebook_task=jobs.NotebookTask(notebook_path=nb_plan)),
        jobs.Task(task_key="region_targets", depends_on=[dep("plan")],
                  for_each_task=jobs.ForEachTask(inputs="{{tasks.plan.values.regions}}", concurrency=4,
                      task=jobs.Task(task_key="region_targets_iteration",
                                     notebook_task=jobs.NotebookTask(notebook_path=nb_region, base_parameters={
                                         "region": "{{input.region}}", "target": "{{input.target}}"})))),
        jobs.Task(task_key="check_targets", depends_on=[dep("region_targets")],
                  notebook_task=jobs.NotebookTask(notebook_path=nb_check)),
        jobs.Task(task_key="any_missed", depends_on=[dep("check_targets")],
                  condition_task=jobs.ConditionTask(left="{{tasks.check_targets.values.missed}}",
                                                    op=jobs.ConditionTaskOp.GREATER_THAN, right="0")),
        jobs.Task(task_key="escalate", depends_on=[dep("any_missed", "true")],
                  notebook_task=jobs.NotebookTask(notebook_path=nb_escalate)),
    ])
```

```docs
For each task | https://docs.databricks.com/aws/en/jobs/tasks/for-each
If/else condition task | https://docs.databricks.com/aws/en/jobs/tasks/if-else
```

## Task 5: run it and read the result

Run the job, show the tasks and outputs, print the iteration statistics of the For each task and display `lj_dyn_targets`.

**Expected:** `plan` says 4 regions, the loop has 4/4 succeeded iterations, `lj_dyn_targets` has 4 rows. Whether `escalate` runs or is EXCLUDED depends on the numbers: check that it matches the `hit` column.

```python todo
# TODO: run = w.jobs.run_now(job_id=job_id).result(); show_run(run); outputs(run)
#       for_each_task.stats.task_run_stats of the task "region_targets"
```

```python solution
run = w.jobs.run_now(job_id=job_id).result()
show_run(run)
outputs(run)
loop = next(t for t in run.tasks if t.task_key == "region_targets")
s = loop.for_each_task.stats.task_run_stats
print(f"iterations: {s.succeeded_iterations}/{s.total_iterations} succeeded")
display(spark.sql("SELECT *, round(revenue_2025 / target * 100, 1) AS pct_of_target FROM lj_dyn_targets ORDER BY region"))
```

```docs
View For each task runs | https://docs.databricks.com/aws/en/jobs/monitor#view-foreach-task-runs
```

## Task 6: a new region, no change to the job

Sales opens a fifth region, **Nordics**, with a target of 250,000, but no customer is assigned to it yet. Write a new file `config/regions_q1.json` with five regions, then run the **same** job with `config_path` overridden for this run.

**Expected:** 5/5 iterations, Nordics with revenue 0 and `hit` false, so `any_missed` is `true` and `escalate` runs and names Nordics. The job definition did not change.

```python todo
# TODO: write DA.path("config", "regions_q1.json") with the four regions + Nordics
# TODO: run_now(job_id=job_id, job_parameters={"config_path": ...})
```

```python solution
regions = json.load(open(CONFIG_PATH)) + [{"region": "Nordics", "target": 250000}]
q1_path = DA.path("config", "regions_q1.json")
with open(q1_path, "w") as f:
    json.dump(regions, f, indent=1)
run_q1 = w.jobs.run_now(job_id=job_id, job_parameters={"config_path": q1_path}).result()
show_run(run_q1)
outputs(run_q1)
display(spark.sql("SELECT * FROM lj_dyn_targets ORDER BY region"))
```

> 🎯 **Exam tip:** For each `inputs` can be a literal JSON array, a job parameter or a task value. When the list is only known at run time, a task sets it as a task value and the For each task references it.

## Task 7: concurrency and time

Open both runs in the UI and look at the iterations table of `region_targets`. With `concurrency` 4, the four iterations overlap. What would a concurrency of 1 change, and what would it not change? Answer in a comment, then clean up.

```python todo
# Answer: ...
# TODO: delete the job "dynamic"
```

```python solution
# concurrency 1 runs the iterations one after the other: the loop takes about 4x longer,
# but the results are the same. Higher concurrency costs more compute at the same moment.
delete_jobs("dynamic")
# spark.sql("DROP TABLE IF EXISTS lj_dyn_targets")
```

```docs
For each task | https://docs.databricks.com/aws/en/jobs/tasks/for-each
```

## 🧭 Cheat sheet

| Goal | Setting |
|---|---|
| A list known at run time | `taskValues.set(key="regions", value=[...])` |
| Loop over it | `for_each_task.inputs: "{{tasks.plan.values.regions}}"` |
| One field of the element | `{{input.region}}` (scalar element: `{{input}}`) |
| Parallel iterations | `concurrency` (up to 100) |
| Change the input for one run | override a job parameter in `run_now` |
