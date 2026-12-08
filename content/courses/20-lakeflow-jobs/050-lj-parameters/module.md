---
title: Parameters, dynamic values and task values
summary: Make one job serve many runs. Define job and task parameters, see which value wins, override them for one run, use dynamic value references like {{job.start_time.iso_date}}, and pass results from one task to the next with task values.
icon: 🎛️
level: Beginner
minutes: 20
group: Parameters and control flow
tags: [Lakeflow Jobs, Job parameters, Task values, Dynamic value references]
kind: lesson
---
# Parameters, dynamic values and task values

> A nightly job that always does exactly the same thing is rare. Tonight it should process yesterday; for a backfill it should process March; in the test workspace it should write to a dev schema. Parameters let the **same job** do all of that, and task values let one task tell the next what it found.

**The one idea to remember:** **job parameters** are pushed down to every task and win over task parameters with the same key; **dynamic value references** (`{{...}}`) are filled in when the run starts; **task values** carry small results from an upstream task to the tasks after it.

## 🎛️ Where a task's value comes from

| Source | Set where | Reaches |
|---|---|---|
| **Job parameter** | job settings (`parameters`), key + default | every task of the job |
| **Task parameter** | one task (`base_parameters` of a notebook task) | that task only |
| **Run override** | **Run now with different settings**, `run_now(job_parameters=...)`, a repair | this run only |
| **Widget default** | the notebook: `dbutils.widgets.text("x", "default")` | only when nobody passes `x` |

A notebook task reads both kinds of parameters the same way: `dbutils.widgets.get("name")`. Values are always **strings**: convert them yourself (`int(...)`, `date.fromisoformat(...)`).

```docs
Parameterize jobs | https://docs.databricks.com/aws/en/jobs/parameters
Job parameters | https://docs.databricks.com/aws/en/jobs/job-parameters
Task parameters | https://docs.databricks.com/aws/en/jobs/task-parameters
```

## 🔢 The order of precedence

```viz flow
{"title": "Which value does dbutils.widgets.get(\"status\") return?",
 "nodes": [{"icon": "📓", "title": "widget default", "sub": "dbutils.widgets.text(\"status\", \"OPEN\")", "color": "gray"},
           {"icon": "🧩", "title": "task parameter", "sub": "base_parameters: status = CANCELLED", "color": "blue"},
           {"icon": "🎛️", "title": "job parameter", "sub": "parameters: status = COMPLETED", "color": "amber"},
           {"icon": "▶️", "title": "run override", "sub": "run_now(job_parameters={status: OPEN})", "color": "green"}],
 "edges": ["overridden by", "overridden by", "overridden by"],
 "steps": [
  {"label": "Notebook alone", "focus": [0], "note": "Run interactively, the notebook uses its widget default."},
  {"label": "Task parameter", "focus": [1], "note": "In a job, a task parameter with the same key replaces the widget default."},
  {"label": "Job parameter", "focus": [2], "note": "A job parameter with the same key **wins over** the task parameter. The task sees COMPLETED."},
  {"label": "Run override", "focus": [3], "note": "Run now with different settings changes the job parameter for one run. The definition stays the same."}
 ]}
```

This surprises people: the more specific task parameter does **not** win. If a value must differ per task, do not also define it as a job parameter.

```docs
Parameterize jobs | https://docs.databricks.com/aws/en/jobs/parameters
```

## 🎮 Resolve parameters yourself

Edit job parameters, task parameters and the override line, and watch the table on the right: which value each widget gets and where it came from. Type a broken reference like `{{jobs.id}}` and see that it stays literal text.

```sim jobs-storyboard#params
title: Which value does the task see?
height: 700
caption: Job parameters, task parameters, run overrides, widget defaults and {{dynamic references}}, resolved live.
```

```docs
Job parameters | https://docs.databricks.com/aws/en/jobs/job-parameters
```

## 🧷 Dynamic value references

A parameter value may contain `{{...}}` references. The job fills them in when the run (or the task) starts.

| Reference | Example value | Typical use |
|---|---|---|
| `{{job.start_time.iso_date}}` | `2026-12-06` (UTC) | process "today's" data |
| `{{job.run_id}}`, `{{job.id}}`, `{{job.name}}` | `918273645` | audit columns, file names |
| `{{job.parameters.env}}` | value of job parameter `env` | build a table name from another parameter |
| `{{task.execution_count}}`, `{{job.repair_count}}` | `2` | know you are in a retry or a repair |
| `{{tasks.quality_check.values.test_rows}}` | `1238` | a value set by an upstream task |
| `{{job.trigger.type}}` | `periodic`, `file_arrival` | behave differently per trigger |

In the UI, type `{{` in a parameter field (or press **{ } Dynamic values**) to pick from the list. Times are **UTC**: a run that starts at 00:30 in Budapest has yesterday's date.

```docs
Dynamic value references | https://docs.databricks.com/aws/en/jobs/dynamic-value-references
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

## 🧪 Step 1: a quality check that sets task values

`dbutils.jobs.taskValues.set(key, value)` stores a small, JSON-serializable value under the current task. Any task that runs **after** it in the same run can read it. The second notebook reads parameters, a dynamic value and the task value in two ways.

```python run
# Write two notebooks: quality_check sets task values, report reads parameters and task values
nb_check = put_notebook("lj_params_quality_check", HEADER + '''
counts = {r.status: r.n for r in spark.sql("SELECT status, count(*) AS n FROM fact_orders GROUP BY status").collect()}
dbutils.jobs.taskValues.set(key="test_rows", value=counts.get("TEST", 0))
dbutils.jobs.taskValues.set(key="cancelled_rows", value=counts.get("CANCELLED", 0))
dbutils.notebook.exit(f"set test_rows={counts.get('TEST', 0)}, cancelled_rows={counts.get('CANCELLED', 0)}")
''')
nb_report = put_notebook("lj_params_report", HEADER + '''
import json
dbutils.widgets.text("status", "OPEN")              # widget default: used only if nobody passes status
status = dbutils.widgets.get("status")
n = spark.table("fact_orders").where(f"status = '{status}'").count()
dbutils.notebook.exit(json.dumps({
    "status": status, "orders": n,
    "run_date": dbutils.widgets.get("run_date"),            # from {{job.start_time.iso_date}}
    "job_run": dbutils.widgets.get("job_run"),              # from {{job.run_id}}
    "test_rows_param": dbutils.widgets.get("test_rows"),    # from {{tasks.quality_check.values.test_rows}}
    "test_rows_api": dbutils.jobs.taskValues.get(taskKey="quality_check", key="test_rows", default=-1),
}))
''')
print(nb_check, nb_report, sep="\n")
```

```docs
Use task values to pass information | https://docs.databricks.com/aws/en/jobs/task-values
```

## 🧪 Step 2: a job with job and task parameters

The job parameter `status` defaults to `COMPLETED`. The `report` task **also** passes `status = CANCELLED` as a task parameter, plus three references. Predict: which status will the report count?

```python run
# Create the job "params": job parameter status, task parameters with {{references}}
job_id = recreate_job("params",
    parameters=[jobs.JobParameterDefinition(name="status", default="COMPLETED")],
    tasks=[
        jobs.Task(task_key="quality_check", notebook_task=jobs.NotebookTask(notebook_path=nb_check)),
        jobs.Task(task_key="report", depends_on=[jobs.TaskDependency(task_key="quality_check")],
                  notebook_task=jobs.NotebookTask(notebook_path=nb_report, base_parameters={
                      "status": "CANCELLED",                                   # loses against the job parameter
                      "run_date": "{{job.start_time.iso_date}}",
                      "job_run": "{{job.run_id}}",
                      "test_rows": "{{tasks.quality_check.values.test_rows}}"})),
    ])
print(json.dumps(w.jobs.get(job_id).settings.as_dict()["tasks"][1]["notebook_task"], indent=2))
```

```docs
Job parameters | https://docs.databricks.com/aws/en/jobs/job-parameters
Task parameters | https://docs.databricks.com/aws/en/jobs/task-parameters
```

## ▶️ Step 3: run with the defaults, then with an override

```python run
# Run 1: defaults. Run 2: Run now with different settings (status=CANCELLED for this run only)
run1 = w.jobs.run_now(job_id=job_id).result()
show_run(run1); outputs(run1)
run2 = w.jobs.run_now(job_id=job_id, job_parameters={"status": "CANCELLED"}).result()
show_run(run2); outputs(run2)
print("run 2 job parameters:", [(p.name, p.value) for p in (run2.job_parameters or [])])
```

**Expected:** run 1 counts **52,766 COMPLETED** orders: the job parameter beat the task parameter. Run 2 counts **3,596 CANCELLED** orders because the override changed the job parameter. Both runs show `test_rows` = 1238 twice: once from the reference, once from `taskValues.get`.

> 🎯 **Exam tip:** a task parameter and a job parameter with the same key: the **job parameter wins**. To change a value for one run, use **Run now with different settings** (it overrides job parameters); do not edit the job.

```docs
Run a job with different parameters | https://docs.databricks.com/aws/en/jobs/run-now
```

## 📦 Task values in the JSON and in code

```viz code
title: passing a value from quality_check to report
lang: python
---
# in task quality_check
dbutils.jobs.taskValues.set(key="test_rows", value=1238)

# in a later task, as a parameter (job settings)
"base_parameters": {"test_rows": "{{tasks.quality_check.values.test_rows}}"}

# in a later task, in code
dbutils.jobs.taskValues.get(taskKey="quality_check", key="test_rows",
                            default=0, debugValue=0)
---
2 | set | The value must be JSON-serializable and small (the limit is 48 KiB). It belongs to this task run.
4-5 | reference | Resolved when report starts. It works for any task type, and in If/else and For each tasks too.
7-9 | get | Reads it in a notebook. `debugValue` is returned when you run the notebook by hand, outside a job.
```

The reading task must run **after** the setting task (a direct or indirect dependency). Do not count on a reference to a task value that was never set: when a value is optional, read it in code with `taskValues.get(..., default=...)` instead.

```docs
Use task values to pass information | https://docs.databricks.com/aws/en/jobs/task-values
Dynamic value references | https://docs.databricks.com/aws/en/jobs/dynamic-value-references
```

## 🔗 Composing values

References can be combined, and job parameter defaults can contain references too:

```json
{"parameters": [
   {"name": "env", "default": "dev"},
   {"name": "run_date", "default": "{{job.start_time.iso_date}}"},
   {"name": "out_table", "default": "lj_report_{{job.parameters.env}}"}]}
```

A backfill then only overrides `run_date`: `run_now(job_id, job_parameters={"run_date": "2026-03-01"})`. Every task sees the same date, and the code stays the same.

```docs
Dynamic value references | https://docs.databricks.com/aws/en/jobs/dynamic-value-references
```

## 🧹 Clean up

```python run
# Delete the parameters job
delete_jobs("params")
```

## ⚠️ Common mistakes

- ❌ The same key as a job parameter and a task parameter, expecting the task value: the job parameter wins.
- ❌ Comparing a widget value like a number: `"10" > "9"` is False for strings. Convert first.
- ❌ Large data in task values: pass a table name, not the rows.
- ❌ `{{jobs.id}}` or `{{job.parameter.env}}`: a typo in the namespace is not resolved, it stays text.
- ✅ Job parameters for what every task needs (catalog, schema, date); task parameters for what is specific to one task.

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| Value for all tasks | job `parameters` (name + default) |
| Value for one task | notebook `base_parameters` |
| Change it for one run | `run_now(job_id, job_parameters={...})` |
| Read in a notebook | `dbutils.widgets.get("name")` (always a string) |
| Set / read a task value | `taskValues.set(key, value)` / `taskValues.get(taskKey, key, default)` |
| Reference it | `{{tasks.<task>.values.<key>}}` |
