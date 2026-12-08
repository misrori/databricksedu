---
title: "Demo: your first multi-task job, in the UI and as code"
summary: Build a three-task bronze, silver, gold job. See how it is created in the Jobs UI, then create it for real with the Databricks SDK, read its JSON, run it, read each task's output and find it in the UI.
icon: 🛠️
level: Beginner
minutes: 22
group: Build and run jobs
tags: [Lakeflow Jobs, Databricks SDK, Notebook task, View as code]
kind: demo
---
# Demo: your first multi-task job, in the UI and as code

> Clicking a job together in the UI is how most people start. Writing it as code is how it survives: you can review it, copy it to another workspace and rebuild it in seconds. In this demo you do both for the same job.

**The one idea to remember:** a job **is** its JSON definition. The UI, the SDK, the CLI and Declarative Automation Bundles are only different ways to write that same definition, and **View as code** shows it at any time.

## 🗺️ What we build

```viz flow
{"title": "dbxedu_lj_<you>_first_job",
 "nodes": [{"icon": "🥉", "title": "bronze_orders", "sub": "notebook: copy fact_orders", "color": "bronze"},
           {"icon": "🥈", "title": "silver_orders", "sub": "notebook: drop TEST, add revenue", "color": "silver"},
           {"icon": "🥇", "title": "gold_daily_revenue", "sub": "notebook: revenue per day", "color": "gold"}],
 "edges": ["depends_on", "depends_on"],
 "steps": [
  {"label": "Run now", "focus": [0], "note": "The job parameters `catalog` and `schema` reach every task as widgets. `bronze_orders` has no dependency, so it starts first."},
  {"label": "silver", "focus": [1], "note": "`silver_orders` starts when bronze succeeded. It drops the 1,238 TEST orders and computes revenue from `dim_product`."},
  {"label": "gold", "focus": [2], "note": "`gold_daily_revenue` aggregates completed orders per day: 669 rows."},
  {"label": "Outputs", "focus": [0, 1, 2], "note": "Each notebook ends with `dbutils.notebook.exit(...)`. The SDK reads those strings back with `get_run_output`."}
 ]}
```

```docs
Create your first job | https://docs.databricks.com/aws/en/jobs/jobs-quickstart
```

## 🖱️ The same job in the Jobs UI

You will not click this today (the SDK does it), but you should know the path, because the exam describes it:

1. Sidebar **Jobs & Pipelines** → **Create** → **Job**. Rename "New Job …" at the top.
2. First task: **Task name** `bronze_orders`, **Type** Notebook, **Source** Workspace, **Path** the notebook, **Compute** Serverless. **Create task**.
3. **＋ Add task** → Notebook: `silver_orders`, **Depends on** `bronze_orders`. Same for `gold_daily_revenue`.
4. Job details panel on the right: **Job parameters** (`catalog`, `schema`), **Schedules & Triggers**, **Performance optimized**, notifications, permissions.
5. **Run now**. The **Runs** tab shows each run as a column and each task as a cell.

The menu next to **Run now** has **View as code** (YAML, Python, JSON), **Edit as YAML**, **Clone job** and **Delete job**.

```docs
Configure and edit jobs | https://docs.databricks.com/aws/en/jobs/configure-job
tour: Databricks Workflows product tour | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-workflows
```

## 🧾 The definition behind it

This is what **View as code → JSON** shows for our job (paths shortened).

```viz code
title: job settings (Jobs API 2.2)
lang: json
---
{"name": "dbxedu_lj_you_first_job",
 "parameters": [{"name": "catalog", "default": "main"},
                {"name": "schema", "default": "dbxedu_jobs"}],
 "max_concurrent_runs": 1,
 "tasks": [
  {"task_key": "bronze_orders",
   "notebook_task": {"notebook_path": "/Users/you/databricksedu/lj_tasks/lj_bronze_orders"}},
  {"task_key": "silver_orders",
   "depends_on": [{"task_key": "bronze_orders"}],
   "notebook_task": {"notebook_path": "/Users/you/databricksedu/lj_tasks/lj_silver_orders"}},
  {"task_key": "gold_daily_revenue",
   "depends_on": [{"task_key": "silver_orders"}],
   "notebook_task": {"notebook_path": "/Users/you/databricksedu/lj_tasks/lj_gold_daily_revenue"}}]}
---
1 | name | The job name. Names do not have to be unique, so our helper deletes old copies first.
2-3 | parameters | Job parameters with defaults. They are pushed down to every task.
4 | max_concurrent_runs | 1 is the default: a second run cannot start while one is active.
6-7 | first task | No `depends_on`: it starts at once. No compute block: it runs on serverless.
8-10 | an edge | `depends_on` is the edge of the DAG: silver waits for bronze.
```

```docs
View jobs as code | https://docs.databricks.com/aws/en/jobs/automate#view-jobs-as-code
```

## 🎮 Warm up: a job run in pictures

Before the real run, play with a small job: make a task fail, see which tasks are skipped, change when the `Notify` task runs, and repair.

```sim lakeflow-storyboard#jobs
title: A job: DAG, failure, repair
height: 640
caption: Turn on the bug, run, then repair. Change the Run if of Notify and run again.
```

```docs
Monitor and observe jobs | https://docs.databricks.com/aws/en/jobs/monitor
```

## 🧪 Step 1: the SDK client and a folder for task notebooks

`WorkspaceClient()` picks up your identity from the notebook, so no token is needed. The helper `put_notebook` saves Python source as a notebook that a job can run.

```python run
# The SDK client, a folder for task notebooks, and a notebook writer
import base64, json
from databricks.sdk import WorkspaceClient
from databricks.sdk.service import jobs, workspace

w = WorkspaceClient()
me = w.current_user.me().user_name
user = me.split("@")[0].replace(".", "_").replace("-", "_")
TASK_DIR = f"/Users/{me}/databricksedu/lj_tasks"
w.workspace.mkdirs(TASK_DIR)
JOB_NAME = f"dbxedu_lj_{user}_first_job"

def put_notebook(name, source):
    """Save Python source as a notebook in TASK_DIR and return its path."""
    path = f"{TASK_DIR}/{name}"
    w.workspace.import_(path=path, format=workspace.ImportFormat.SOURCE, language=workspace.Language.PYTHON,
                        content=base64.b64encode(source.encode()).decode(), overwrite=True)
    return path

print("user:", me, "| catalog.schema:", f"{CATALOG}.{SCHEMA}", "| job name:", JOB_NAME)
```

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## 🧪 Step 2: write the three task notebooks

Each notebook reads the job parameters `catalog` and `schema` as widgets, so the same notebook works in any schema. `# COMMAND ----------` separates notebook cells.

```python run
# Write the bronze, silver and gold notebooks
HEADER = '''# Databricks notebook source
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
spark.sql(f"USE CATALOG `{catalog}`")
spark.sql(f"USE SCHEMA `{schema}`")

# COMMAND ----------
'''
nb_bronze = put_notebook("lj_bronze_orders", HEADER + '''
spark.sql("CREATE OR REPLACE TABLE lj_orders_bronze AS SELECT *, current_timestamp() AS _loaded_at FROM fact_orders")
dbutils.notebook.exit(f"lj_orders_bronze: {spark.table('lj_orders_bronze').count()} rows")
''')
nb_silver = put_notebook("lj_silver_orders", HEADER + '''
spark.sql("""
CREATE OR REPLACE TABLE lj_orders_silver AS
SELECT o.order_id, o.order_date, o.customer_id, o.product_id, o.quantity, o.discount, o.status,
       round(o.quantity * p.unit_price * (1 - o.discount), 2) AS revenue
FROM lj_orders_bronze o JOIN dim_product p USING (product_id)
WHERE o.status <> 'TEST'
""")
dbutils.notebook.exit(f"lj_orders_silver: {spark.table('lj_orders_silver').count()} rows")
''')
nb_gold = put_notebook("lj_gold_daily_revenue", HEADER + '''
spark.sql("""
CREATE OR REPLACE TABLE lj_daily_revenue AS
SELECT order_date, count(*) AS orders, round(sum(revenue), 2) AS revenue
FROM lj_orders_silver WHERE status = 'COMPLETED'
GROUP BY order_date
""")
dbutils.notebook.exit(f"lj_daily_revenue: {spark.table('lj_daily_revenue').count()} days")
''')
print(nb_bronze, nb_silver, nb_gold, sep="\n")
```

Open `lj_tasks` in your workspace folder: three real notebooks are there now.

```docs
Notebook task for jobs | https://docs.databricks.com/aws/en/jobs/tasks/notebook
```

## 🧪 Step 3: create the job with the SDK

The typed SDK classes mirror the JSON: `jobs.Task` is one element of `tasks`, `jobs.TaskDependency` one element of `depends_on`. We delete jobs with the same name first, so the cell can be re-run.

```python run
# Create the job: three notebook tasks in a sequence, on serverless
for old in w.jobs.list(name=JOB_NAME):
    w.jobs.delete(old.job_id)

perf = {"performance_target": jobs.PerformanceTarget.PERFORMANCE_OPTIMIZED} if hasattr(jobs, "PerformanceTarget") else {}
created = w.jobs.create(
    name=JOB_NAME,
    parameters=[jobs.JobParameterDefinition(name="catalog", default=CATALOG),
                jobs.JobParameterDefinition(name="schema", default=SCHEMA)],
    tasks=[
        jobs.Task(task_key="bronze_orders", notebook_task=jobs.NotebookTask(notebook_path=nb_bronze)),
        jobs.Task(task_key="silver_orders", depends_on=[jobs.TaskDependency(task_key="bronze_orders")],
                  notebook_task=jobs.NotebookTask(notebook_path=nb_silver)),
        jobs.Task(task_key="gold_daily_revenue", depends_on=[jobs.TaskDependency(task_key="silver_orders")],
                  notebook_task=jobs.NotebookTask(notebook_path=nb_gold)),
    ],
    max_concurrent_runs=1,
    **perf,
)
job_id = created.job_id
print("job_id:", job_id, "→", f"{w.config.host}/jobs/{job_id}")
```

`perf` asks for **performance optimized** serverless, so the demo does not wait minutes for compute. In a nightly production job you would choose standard mode.

```docs
Create a job with the Python SDK | https://docs.databricks.com/aws/en/jobs/automate#example-create-a-job-using-the-python-sdk
```

## 🔍 Step 4: View as code, from the notebook

`w.jobs.get` returns the stored settings. `as_dict()` gives exactly the JSON the API and **View as code** use.

```python run
# The job definition as JSON
settings = w.jobs.get(job_id).settings.as_dict()
print(json.dumps(settings, indent=2)[:2500])
```

Look for fields you did not set: defaults such as `email_notifications: {}`, `format: MULTI_TASK`, or `timeout_seconds: 0` (no timeout). In a bundle, the same job is YAML:

```yaml
resources:
  jobs:
    lj_first_job:
      name: dbxedu_lj_you_first_job
      parameters:
        - {name: catalog, default: main}
        - {name: schema, default: dbxedu_jobs}
      tasks:
        - task_key: bronze_orders
          notebook_task: {notebook_path: ../src/lj_bronze_orders.py}
        - task_key: silver_orders
          depends_on: [{task_key: bronze_orders}]
          notebook_task: {notebook_path: ../src/lj_silver_orders.py}
```

```docs
View jobs as code | https://docs.databricks.com/aws/en/jobs/automate#view-jobs-as-code
```

## ▶️ Step 5: run it and wait

`run_now` starts a run and returns a waiter. `.result()` polls until the run is finished. This takes one to three minutes.

```python run
# Run now, wait, then show each task's state
run = w.jobs.run_now(job_id=job_id).result()
print("run", run.run_id, "→", run.state.result_state, "|", run.run_page_url)
for t in sorted(run.tasks, key=lambda t: t.start_time or 0):
    secs = ((t.end_time or 0) - (t.start_time or 0)) / 1000
    print(f"  {t.task_key:20} {t.state.result_state.value if t.state.result_state else '-':10} {secs:6.1f}s  task run {t.run_id}")
```

Every task has its **own run id**. The job run id groups them.

```docs
Run a job using the Python SDK | https://docs.databricks.com/aws/en/jobs/automate#run-a-job-using-the-python-sdk
Run a job now | https://docs.databricks.com/aws/en/jobs/run-now
```

## 📤 Step 6: read the task outputs and the tables

`get_run_output` needs the **task** run id. For a notebook task it returns the value of `dbutils.notebook.exit`.

```python run
# What did each notebook return?
for t in run.tasks:
    out = w.jobs.get_run_output(t.run_id)
    print(f"{t.task_key:20} → {out.notebook_output.result if out.notebook_output else out.error}")
```

```sql run
-- The tables the job wrote
SELECT 'lj_orders_bronze' AS t, count(*) AS n FROM lj_orders_bronze
UNION ALL SELECT 'lj_orders_silver', count(*) FROM lj_orders_silver
UNION ALL SELECT 'lj_daily_revenue', count(*) FROM lj_daily_revenue;
```

Expected: 60,000 bronze rows, 58,762 silver rows (the TEST orders are gone) and 669 days of revenue.

```docs
View job run details | https://docs.databricks.com/aws/en/jobs/monitor#view-job-run-details
```

## 🖥️ Step 7: find it in the UI

Open the link printed in step 3. Then look at:

- **Tasks** tab: the DAG you just created in code. Click a task to see its settings.
- **Runs** tab: one column per run, one cell per task, colored by result. Click the start time for the run page.
- **Run page**: the graph with task states, and each task's output, logs and compute.
- The kebab menu: **View as code**. Compare it with the JSON printed in step 4.

> 🎯 **Exam tip:** questions often describe the UI path ("from the job's Runs tab, click the failed run…"). Know the names: **Tasks** tab, **Runs** tab, **Run now**, **Run now with different settings**, **Repair run**, **View as code**.

```docs
Monitor and observe jobs | https://docs.databricks.com/aws/en/jobs/monitor
tour: Databricks Workflows product tour | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-workflows
```

## 🧹 Clean up

The job is small and has no trigger, so leaving it costs nothing. The lab in the next lesson creates its own job. Delete this one when you are done exploring.

```python run
# Delete the demo job (the tables stay; they are tiny)
for old in w.jobs.list(name=JOB_NAME):
    w.jobs.delete(old.job_id)
    print("deleted job", old.job_id)
# spark.sql("DROP TABLE IF EXISTS lj_orders_bronze"); spark.sql("DROP TABLE IF EXISTS lj_orders_silver"); spark.sql("DROP TABLE IF EXISTS lj_daily_revenue")
```

## 🧭 Cheat sheet

| Goal | SDK call |
|---|---|
| Create a job | `w.jobs.create(name=..., tasks=[jobs.Task(...)], parameters=[...])` |
| Read its definition | `w.jobs.get(job_id).settings.as_dict()` |
| Start a run and wait | `w.jobs.run_now(job_id=...).result()` |
| Task states | `run.tasks[i].task_key`, `.state.result_state`, `.run_id` |
| Notebook exit value | `w.jobs.get_run_output(task_run_id).notebook_output.result` |
| Find / delete | `w.jobs.list(name=...)`, `w.jobs.delete(job_id)` |
