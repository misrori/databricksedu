---
title: "Lab: a fan-out job for the nightly retail run"
summary: Extend the first job into a diamond. Write two new task notebooks, create a five-task job with the SDK where two gold tasks run in parallel and a publish task waits for both, run it, prove the parallelism from the task timestamps and clean up.
icon: 🌿
level: Beginner
minutes: 25
group: Build and run jobs
tags: [Lab, Lakeflow Jobs, Databricks SDK, DAG, Fan-out]
kind: lab
---
# Lab: a fan-out job for the nightly retail run

> The finance team liked the daily revenue table. Now sales wants **revenue per region** every morning too, and the BI team wants **one summary row** that says the night's run is complete. Both gold tables read the same silver table, so they should run side by side, not one after the other.

**The one idea to remember:** a task waits only for the tasks in its `depends_on`. Two tasks that depend on the same upstream task start **together**, and one task that depends on both waits for the slower one.

## 🗺️ The job you build

```viz flow
{"title": "dbxedu_lj_<you>_first_lab",
 "nodes": [{"icon": "🥉", "title": "bronze_orders", "sub": "copy fact_orders", "color": "bronze"},
           {"icon": "🥈", "title": "silver_orders", "sub": "drop TEST, add revenue", "color": "silver"},
           {"icon": "🥇", "title": "gold_daily_revenue", "sub": "revenue per day", "color": "gold"},
           {"icon": "🌍", "title": "gold_region_revenue", "sub": "revenue per region (you write it)", "color": "amber"},
           {"icon": "📣", "title": "publish_summary", "sub": "one row: the night is done (you write it)", "color": "green"}],
 "steps": [
  {"label": "Sequence", "focus": [0, 1], "note": "bronze, then silver: exactly as in the demo."},
  {"label": "Fan-out", "focus": [2, 3], "note": "Both gold tasks depend only on `silver_orders`, so they start at the same time."},
  {"label": "Funnel", "focus": [4], "note": "`publish_summary` depends on both gold tasks. It starts when the slower one is done."}
 ]}
```

The flow is drawn in a line, but the DAG is a diamond: silver fans out to two gold tasks, which funnel into publish.

```docs
Configure task dependencies | https://docs.databricks.com/aws/en/jobs/run-if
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

## Task 1: the three notebooks you already know

Run this cell. It writes the bronze, silver and daily revenue notebooks of the demo again (overwriting them is fine), so this lab does not depend on what you did before.

```python run
# Write the bronze, silver and gold_daily_revenue notebooks (same code as the demo)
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
nb_daily = put_notebook("lj_gold_daily_revenue", HEADER + '''
spark.sql("""
CREATE OR REPLACE TABLE lj_daily_revenue AS
SELECT order_date, count(*) AS orders, round(sum(revenue), 2) AS revenue
FROM lj_orders_silver WHERE status = 'COMPLETED'
GROUP BY order_date
""")
dbutils.notebook.exit(f"lj_daily_revenue: {spark.table('lj_daily_revenue').count()} days")
''')
print(nb_bronze, nb_silver, nb_daily, sep="\n")
```

```docs
Notebook task for jobs | https://docs.databricks.com/aws/en/jobs/tasks/notebook
```

## Task 2: write the region notebook

Write the notebook `lj_gold_region_revenue`. It joins `lj_orders_silver` with `dim_customer`, keeps COMPLETED orders and writes `lj_region_revenue` (`region`, `orders`, `revenue`). End it with `dbutils.notebook.exit(...)` so the run output says how many regions it wrote. Start from `HEADER`: it reads the `catalog` and `schema` widgets.

**Expected:** a path ending in `/lj_tasks/lj_gold_region_revenue`. Nothing runs yet: you only saved a notebook.

```python todo
# TODO: nb_region = put_notebook("lj_gold_region_revenue", HEADER + '''...''')
```

```python solution
nb_region = put_notebook("lj_gold_region_revenue", HEADER + '''
spark.sql("""
CREATE OR REPLACE TABLE lj_region_revenue AS
SELECT c.region, count(*) AS orders, round(sum(o.revenue), 2) AS revenue
FROM lj_orders_silver o JOIN dim_customer c USING (customer_id)
WHERE o.status = 'COMPLETED'
GROUP BY c.region
""")
dbutils.notebook.exit(f"lj_region_revenue: {spark.table('lj_region_revenue').count()} regions")
''')
print(nb_region)
```

## Task 3: write the publish notebook

`lj_publish_summary` writes one row into `lj_run_summary`: the number of days, the number of regions, the total revenue from **each** gold table and the time. Both totals come from the same silver rows, so they must be equal: that is a cheap consistency check. Make the notebook **fail** (raise an exception) when they differ by more than one cent.

```python todo
# TODO: nb_publish = put_notebook("lj_publish_summary", HEADER + '''...''')
#       compare sum(revenue) of lj_daily_revenue and lj_region_revenue, raise if they differ
```

```python solution
nb_publish = put_notebook("lj_publish_summary", HEADER + '''
row = spark.sql("""
SELECT (SELECT count(*) FROM lj_daily_revenue)            AS days,
       (SELECT count(*) FROM lj_region_revenue)           AS regions,
       (SELECT round(sum(revenue), 2) FROM lj_daily_revenue)  AS revenue_by_day,
       (SELECT round(sum(revenue), 2) FROM lj_region_revenue) AS revenue_by_region,
       current_timestamp()                                AS published_at
""")
r = row.first()
if abs(r.revenue_by_day - r.revenue_by_region) > 0.01:
    raise ValueError(f"gold tables disagree: {r.revenue_by_day} vs {r.revenue_by_region}")
row.write.mode("overwrite").saveAsTable("lj_run_summary")
dbutils.notebook.exit(f"published: {r.days} days, {r.regions} regions, revenue {r.revenue_by_day:,.2f}")
''')
print(nb_publish)
```

## Task 4: create the diamond

Create the job `first_lab` with `recreate_job` (it deletes an old copy, adds the `catalog` and `schema` job parameters and prints a link). Five notebook tasks: `bronze_orders` → `silver_orders` → (`gold_daily_revenue`, `gold_region_revenue`) → `publish_summary`. No compute settings: every task runs on serverless.

**Expected:** a job id and a link. Open it: the **Tasks** tab shows a diamond.

```python todo
# TODO: job_id = recreate_job("first_lab", tasks=[jobs.Task(...), ...], max_concurrent_runs=1)
```

```python solution
def nb_task(key, path, *upstream):
    return jobs.Task(task_key=key, notebook_task=jobs.NotebookTask(notebook_path=path),
                     depends_on=[jobs.TaskDependency(task_key=u) for u in upstream])

job_id = recreate_job("first_lab", max_concurrent_runs=1, tasks=[
    nb_task("bronze_orders", nb_bronze),
    nb_task("silver_orders", nb_silver, "bronze_orders"),
    nb_task("gold_daily_revenue", nb_daily, "silver_orders"),
    nb_task("gold_region_revenue", nb_region, "silver_orders"),
    nb_task("publish_summary", nb_publish, "gold_daily_revenue", "gold_region_revenue"),
])
```

```docs
Configure task dependencies | https://docs.databricks.com/aws/en/jobs/run-if
Create a job with the Python SDK | https://docs.databricks.com/aws/en/jobs/automate#example-create-a-job-using-the-python-sdk
```

## Task 5: predict, then run

Before you run: which tasks overlap in time? Write your answer as a comment. Then run the job, wait, and print every task with `show_run` and `outputs`.

**Expected:** `SUCCESS` for the run and all five tasks. Outputs: 60,000 bronze rows, 58,762 silver rows, 669 days, 4 regions, and a publish line with the total revenue.

```python todo
# My prediction: ...
# TODO: run = w.jobs.run_now(job_id=job_id).result(); show_run(run); outputs(run)
```

```python solution
# Prediction: only the two gold tasks overlap; everything else is a strict sequence.
run = w.jobs.run_now(job_id=job_id).result()
show_run(run)
outputs(run)
```

```docs
Run a job using the Python SDK | https://docs.databricks.com/aws/en/jobs/automate#run-a-job-using-the-python-sdk
```

## Task 6: prove the parallelism

Use the `start_time` and `end_time` (milliseconds) of the task runs. Print for each task how many seconds after the run start it began and ended, then check that the two gold tasks overlap and that `publish_summary` started after **both** ended.

**Expected:** the two gold tasks start within a few seconds of each other; `publish_summary` starts after the later of the two ends.

```python todo
# TODO: t0 = min(t.start_time for t in run.tasks); print offsets; check the overlap
```

```python solution
t0 = min(t.start_time for t in run.tasks)
span = {t.task_key: ((t.start_time - t0) / 1000, (t.end_time - t0) / 1000) for t in run.tasks}
for k, (s, e) in sorted(span.items(), key=lambda kv: kv[1]):
    print(f"{k:22} {s:7.1f}s → {e:7.1f}s")
d, r = span["gold_daily_revenue"], span["gold_region_revenue"]
print("gold tasks overlap:", d[0] < r[1] and r[0] < d[1])
print("publish waited for both:", span["publish_summary"][0] >= max(d[1], r[1]))
```

The two gold tasks may also run one after the other if they are very short and the first finishes before the second starts. The DAG allows parallelism; it does not force it.

```docs
Timeline view of a run | https://docs.databricks.com/aws/en/jobs/monitor#timeline-view
```

## Task 7: read the summary table

```sql run
-- The row the publish task wrote, and the region table
SELECT * FROM lj_run_summary;
```

```sql run
-- Revenue per region, largest first
SELECT * FROM lj_region_revenue ORDER BY revenue DESC;
```

You should see four regions: EMEA, North America, APAC and LATAM, and `revenue_by_day` equal to `revenue_by_region`.

> 🎯 **Exam tip:** in a fan-out, a failure stays in its branch. If `gold_region_revenue` failed, `gold_daily_revenue` would still run and succeed, and only `publish_summary` would be **Upstream failed**. The run result would be **Failed**, because the leaf task did not succeed.

## Task 8: clean up

Delete the lab job. Keep the tables if you like: the next lessons build their own.

```python todo
# TODO: delete the job "first_lab"
```

```python solution
delete_jobs("first_lab")
# spark.sql("DROP TABLE IF EXISTS lj_region_revenue"); spark.sql("DROP TABLE IF EXISTS lj_run_summary")
```

## 🧭 Cheat sheet

| Shape | How to write it |
|---|---|
| Sequence | B: `depends_on=[A]` |
| Fan-out | B and C: `depends_on=[A]` |
| Funnel | D: `depends_on=[B, C]` (waits for both) |
| No edge | tasks start in parallel at run start |
| Parallel proof | compare `start_time` / `end_time` of task runs |
