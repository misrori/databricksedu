---
title: Compute for job tasks
summary: Serverless (performance optimized or standard), job compute, all-purpose clusters and SQL warehouses. Learn which task can run where, what each choice costs in start-up time and money, and how it looks in the job JSON.
icon: 🖥️
level: Beginner
minutes: 12
group: Orchestration basics
tags: [Lakeflow Jobs, Serverless, Job compute, SQL warehouse]
kind: lesson
---
# Compute for job tasks

> A job says what runs and when. Every task also needs something to run **on**. The choice decides how fast a run starts, how much it costs, and how much you have to manage.

**The one idea to remember:** compute is chosen **per task**. Use **serverless** for most code tasks, a **SQL warehouse** for SQL and dashboard tasks, **job compute** when you need control over the cluster, and keep **all-purpose clusters** for development.

## 🖥️ Four kinds of compute

| Compute | What it is | Use it for |
|---|---|---|
| **Serverless (jobs)** | Databricks runs the machines; no cluster to size | most notebook and Python tasks |
| **Job compute** | a classic cluster created for the run and deleted after it | special node types, GPUs, init scripts, custom networking |
| **All-purpose cluster** | an interactive cluster people share | development and debugging only |
| **SQL warehouse** | compute for SQL; serverless by default | SQL file, SQL query, dashboard and alert tasks |

Control-flow tasks (If/else, For each) need no compute of their own. A **pipeline task** has no compute setting in the job: the pipeline uses the compute defined in its own settings.

```docs
Configure compute for jobs | https://docs.databricks.com/aws/en/jobs/compute
Serverless compute for jobs | https://docs.databricks.com/aws/en/jobs/run-serverless-jobs
```

## ⚡ Serverless: performance optimized or standard

Serverless jobs have a job-level setting called **Performance optimized**.

```viz compare
{"title": "The two serverless modes",
 "items": [
  {"icon": "⚡", "title": "Performance optimized", "sub": "performance_target: PERFORMANCE_OPTIMIZED", "color": "amber", "points": ["✅ starts in seconds, runs faster", "❌ costs more per run", "for time-sensitive runs and short SLAs"]},
  {"icon": "🐢", "title": "Standard", "sub": "performance_target: STANDARD", "color": "green", "points": ["✅ lower cost", "❌ start-up can take several minutes (often 4 to 6)", "for batch work nobody waits for"]}
 ]}
```

The setting applies only to tasks that run on serverless compute. You switch it in the job details panel, or set `performance_target` in the job JSON.

```docs
Select a performance mode | https://docs.databricks.com/aws/en/jobs/run-serverless-jobs#select-a-performance-mode
```

## 🧱 Job compute: one cluster, shared by tasks

With classic compute you define **job clusters** once and point tasks at them with `job_cluster_key`. Several tasks can share one job cluster, so they do not each wait for a new cluster.

```json
{"name": "nightly_retail",
 "job_clusters": [{"job_cluster_key": "etl",
                   "new_cluster": {"spark_version": "<a current LTS version>", "node_type_id": "<node type>",
                                   "num_workers": 2}}],
 "tasks": [{"task_key": "silver", "job_cluster_key": "etl", "notebook_task": {"notebook_path": "/Repos/etl/silver"}},
           {"task_key": "gold", "job_cluster_key": "etl", "depends_on": [{"task_key": "silver"}],
            "notebook_task": {"notebook_path": "/Repos/etl/gold"}}]}
```

The cluster starts when the first task needs it and is terminated when the job run ends. You pay the cloud VMs too, and you wait for them to start.

```docs
Share compute across tasks | https://docs.databricks.com/aws/en/jobs/compute#share-compute-across-tasks
```

## 💸 Why not an all-purpose cluster?

When you pick an existing all-purpose cluster for a task, the UI warns you. Three reasons:

- ❌ All-purpose compute is billed at a **higher rate** than job compute.
- ❌ It is **shared**: other people's notebooks compete with your production run, and someone can restart it.
- ❌ It stays on between runs, or your run waits while it starts.

> 🎯 **Exam tip:** "What is the most cost-effective way to run a scheduled production job?" The answer is **job compute or serverless**, never an all-purpose (interactive) cluster.

```docs
Recommended compute for each task | https://docs.databricks.com/aws/en/jobs/compute#recommended-compute-for-each-task
Classic compute overview | https://docs.databricks.com/aws/en/compute/use-compute
```

## 🎮 Compare the options

Pick a task type and a workload, then try each compute. Watch the start-up bar, the relative cost and the JSON. A SQL task can only use a SQL warehouse; a pipeline task has no choice at all.

```sim jobs-storyboard#compute
title: Compute chooser
height: 660
caption: The numbers are illustrative. The point is the trade-off between start-up time, cost and control.
```

```docs
Configure compute for jobs | https://docs.databricks.com/aws/en/jobs/compute
```

## 📦 Serverless environments

A serverless notebook task uses the notebook's own environment. Python script and wheel tasks on serverless use a job **environment**: a base environment version plus your dependencies.

```json
{"environments": [{"environment_key": "default",
                   "spec": {"environment_version": "4", "dependencies": ["requests==2.32.3"]}}],
 "tasks": [{"task_key": "score", "environment_key": "default",
            "spark_python_task": {"python_file": "/Workspace/Shared/etl/score.py"}}]}
```

Pin the versions of your dependencies, so tomorrow's run uses the same libraries as today's.

```docs
Configure the serverless environment | https://docs.databricks.com/aws/en/compute/serverless/dependencies#configure-environment-for-job-tasks
```

## 🧪 Try it: SQL warehouses you can use

SQL tasks need a warehouse. List the ones you can see; the course uses a warehouse only in display-only examples, so an empty list is fine.

```python run
# SQL warehouses you can see: SQL, dashboard and alert tasks run on one of these
from databricks.sdk import WorkspaceClient

w = WorkspaceClient()
whs = list(w.warehouses.list())
for wh in whs:
    print(f"{wh.id}  {wh.name[:40]:40}  size={wh.cluster_size}  serverless={wh.enable_serverless_compute}  state={wh.state.value if wh.state else '?'}")
print(len(whs), "warehouse(s)")
```

```docs
SQL warehouses | https://docs.databricks.com/aws/en/compute/sql-warehouse/
SQL task for jobs | https://docs.databricks.com/aws/en/jobs/tasks/sql
```

## 🧪 Try it: what does a run cost?

The billing system table records what every job run used. Reading it needs `SELECT` on `system.billing.usage`, which an admin may have to grant, so the cell catches the error.

```python run
# DBUs per job in the last 7 days (needs access to system.billing.usage)
q = """
SELECT usage_metadata.job_id AS job_id, sku_name, round(sum(usage_quantity), 2) AS dbus
FROM system.billing.usage
WHERE usage_metadata.job_id IS NOT NULL AND usage_date >= current_date() - INTERVAL 7 DAYS
GROUP BY ALL ORDER BY dbus DESC LIMIT 10
"""
try:
    display(spark.sql(q))
except Exception as e:
    print("No access to system.billing.usage here:", str(e).splitlines()[0][:160])
```

The `sku_name` tells you whether a job ran on serverless, job compute or all-purpose compute.

```docs
Monitor job costs with system tables | https://docs.databricks.com/aws/en/admin/system-tables/jobs-cost
Billable usage system table | https://docs.databricks.com/aws/en/admin/system-tables/billing
```

## ⚠️ Common mistakes

- ❌ Production tasks on an all-purpose cluster "because it is already running".
- ❌ Performance optimized for every nightly batch: you pay for speed nobody needs.
- ❌ A new job cluster per task when five tasks could share one.
- ✅ Serverless by default; job compute when you need control; a SQL warehouse for SQL.

## 🧭 Cheat sheet

| Task type | Where it runs | JSON field |
|---|---|---|
| Notebook, Python script, wheel | serverless or job compute | none (serverless), `job_cluster_key`, `environment_key` |
| SQL, dashboard, alert | SQL warehouse | `warehouse_id` |
| Pipeline | the pipeline's own compute | `pipeline_task.pipeline_id` |
| If/else, For each | no compute | `condition_task`, `for_each_task` |
| Speed vs cost (serverless) | job setting | `performance_target` |
