---
title: Jobs, tasks and the DAG
summary: What Lakeflow Jobs does, what a job and a task are, which task types exist, and how dependencies form a DAG. Build one in a simulator and look at the jobs in your workspace.
icon: 🕸️
level: Beginner
minutes: 16
group: Orchestration basics
tags: [Lakeflow Jobs, DAG, Task types, Orchestration]
kind: lesson
---
# Jobs, tasks and the DAG

> Your bronze, silver and gold code works when you run it by hand. Production needs more: run it **every night**, **in the right order**, on **cheap compute**, **retry** what breaks and **tell someone** when it fails. That is the job of an orchestrator, and on Databricks the orchestrator is **Lakeflow Jobs**.

**The one idea to remember:** a **job** is a graph of **tasks**. Each task declares which tasks it depends on, and that makes a **DAG** (directed acyclic graph): the engine starts every task as soon as its upstream tasks are done.

## 🧭 Where Lakeflow Jobs fits

Lakeflow is the data engineering family of Databricks. Three products, three jobs to do.

```viz layers
{"layers": [
  {"icon": "🕸️", "title": "Lakeflow Jobs", "sub": "orchestrate: what runs, in which order, when, on which compute", "color": "amber", "items": ["Triggers", "Dependencies", "Retries", "Alerts"]},
  {"icon": "🌊", "title": "Lakeflow Spark Declarative Pipelines", "sub": "transform: declare tables, the pipeline runs them in order", "color": "purple", "items": ["Streaming tables", "Materialized views", "Expectations"]},
  {"icon": "🔌", "title": "Lakeflow Connect", "sub": "ingest: managed connectors, files, databases", "color": "teal", "items": ["SaaS apps", "Databases (CDC)", "Cloud files"]},
  {"icon": "🛡️", "title": "Unity Catalog + Delta Lake", "sub": "governance and storage underneath everything", "color": "navy"}
]}
```

Lakeflow Jobs (formerly Databricks Workflows) runs **anything** on the platform: notebooks, Python, SQL, pipelines, dashboards, dbt, even other jobs. It is built in, so there is no extra server to run, and runs, lineage and permissions live in the same workspace as your data.

```docs
Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/
```

## 🧩 Job, task, run

| Word | Meaning | Example |
|---|---|---|
| **Job** | the definition: tasks, triggers, parameters, alerts, permissions | `nightly_retail` |
| **Task** | one unit of work inside a job, with a unique `task_key` | `silver_orders` (a notebook) |
| **Dependency** | "start me after that task", the edges of the graph | `gold` depends on `silver` |
| **Run** | one execution of the job, with one **task run** per task | run 918273645, 02:00 last night |

A job has **1 to 1,000 tasks**. Tasks without a dependency start **in parallel**. A task with dependencies waits until all of them are finished, then checks its **Run if** condition (you meet it in a later lesson).

```docs
Configure and edit jobs | https://docs.databricks.com/aws/en/jobs/configure-job
Configure and edit tasks | https://docs.databricks.com/aws/en/jobs/configure-task
```

## 🗂️ Task types

| Family | Task types | Typical use |
|---|---|---|
| Code | Notebook, Python script, Python wheel, JAR | ingestion, transformations, ML |
| SQL | SQL query, SQL file, dashboard, alert, dbt | reports, refreshes, checks |
| Other objects | Pipeline, Run Job | a declarative pipeline, another job |
| Control flow | If/else condition, For each | branches and loops, no compute of their own |

Notebook tasks can be Python, SQL, Scala or R notebooks. A **pipeline task** starts an update of a Lakeflow Spark Declarative Pipeline; the pipeline itself decides the order of its tables. A **Run Job** task starts another job, which lets you build big workflows from small jobs.

> 🎯 **Exam tip:** know which task type fits a scenario. "Refresh a declarative pipeline, then a dashboard" is a **pipeline task** followed by a **dashboard task**, not a notebook that calls an API.

```docs
Types of tasks | https://docs.databricks.com/aws/en/jobs/configure-task#types-of-tasks
Pipeline task | https://docs.databricks.com/aws/en/jobs/tasks/pipeline
Run Job task | https://docs.databricks.com/aws/en/jobs/tasks/run-job
```

## 🔀 Three shapes you will build again and again

```viz compare
{"title": "Common DAG patterns",
 "items": [
  {"icon": "➡️", "title": "Sequence", "sub": "bronze → silver → gold", "color": "bronze", "points": ["each step needs the previous one", "✅ simple to reason about", "❌ no parallelism"]},
  {"icon": "🌿", "title": "Fan-out", "sub": "one source → many tasks", "color": "green", "points": ["ingest once, then one report per region", "✅ parallel branches", "a failure stays in its branch"]},
  {"icon": "🔻", "title": "Funnel", "sub": "many sources → one task", "color": "blue", "points": ["load web, shop and app data, then combine", "✅ sources load in parallel", "the combine step waits for all"]}
 ]}
```

Real jobs mix the three. A **diamond** (one ingest, two parallel silver tasks, one gold task) is a fan-out followed by a funnel.

```docs
Configure task dependencies | https://docs.databricks.com/aws/en/jobs/run-if
Control the flow of tasks | https://docs.databricks.com/aws/en/jobs/control-flow
```

## 🎮 Build a DAG yourself

Pick a starting shape, add tasks, and draw dependencies with 🔗. Try to close a loop: the simulator refuses, exactly like the Jobs UI. Then run the job with a 🐞 planted in one task and watch who is skipped. The **JSON** and **YAML** tabs show the same job as code.

```sim jobs-storyboard#dag
title: DAG builder and runner
height: 700
caption: Add tasks, connect them, plant a bug, run, then repair. The JSON tab is what "View as code" shows.
```

Notice that `alert_on_failure` runs only because a task failed: it uses a different Run if condition. And notice the result **Succeeded with failures**: the run result looks at the **leaf** tasks (the ones nothing depends on).

```docs
Configure task dependencies | https://docs.databricks.com/aws/en/jobs/run-if
```

## 🆚 Why not cron plus scripts, or an external orchestrator?

You could schedule notebooks with an external tool. Teams that do usually meet the same problems:

- ❌ a second system to run, secure and pay for, and credentials that leave the platform
- ❌ the orchestrator sees "task failed", not which table, which run, which line of code
- ❌ no shared lineage, permissions or cost tracking with the data itself
- ✅ Lakeflow Jobs: runs, logs, lineage, permissions and cost data in one place, serverless compute without clusters to size, and repair runs that restart from the failure

An external orchestrator still makes sense when it already runs work across many systems. It can call the Jobs API to start a Databricks job and leave the inside of the job to Lakeflow Jobs.

```docs
Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/
```

## 🧪 Try it: the data our jobs will process

The setup cell at the top of this notebook created the retail tables. Every job in this course reads them. Look at the order statuses first: the TEST and CANCELLED rows matter later, when a quality check decides which branch of a job runs.

```sql run
-- Order statuses: what a quality check will look at
SELECT status, count(*) AS orders, min(order_date) AS first_day, max(order_date) AS last_day
FROM fact_orders
GROUP BY status
ORDER BY orders DESC;
```

You should see 52,766 COMPLETED, 3,596 CANCELLED, 2,400 OPEN and 1,238 TEST orders.

## 🧪 Try it: the jobs in your workspace

Notebooks on Databricks can call the workspace API through the **Databricks SDK** without a token. List the jobs you can see. The course uses the same client to create its own jobs.

```python run
# List up to 10 jobs you can see in this workspace
from databricks.sdk import WorkspaceClient

w = WorkspaceClient()
for j in w.jobs.list(limit=10):
    name = (j.settings.name or "")[:50]
    tasks = j.settings.tasks
    print(f"{j.job_id:>18}  {name:50}  tasks: {len(tasks) if tasks else '?'}")
print("You are:", w.current_user.me().user_name)
```

The task count can show `?`: the list call returns tasks only when you ask for them (`expand_tasks=True`). Run the cell again with that argument and compare.

```docs
View jobs and runs | https://docs.databricks.com/aws/en/jobs/monitor#view-jobs-list
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## ⚠️ Common mistakes

- ❌ One giant notebook that does everything: a failure at the end re-runs the whole thing. Split it into tasks.
- ❌ Chaining jobs with schedules 30 minutes apart "because it is usually done by then". Use dependencies, or a Run Job task.
- ❌ Making every task depend on the previous one out of habit: independent tasks should run in parallel.
- ✅ One task per logical step, named after what it produces (`silver_orders`, not `step_2`).

## 🧭 Cheat sheet

| Term | Remember |
|---|---|
| Job | the definition; tasks, triggers, parameters, alerts, permissions |
| Task | unit of work with a unique `task_key`; up to 1,000 per job |
| `depends_on` | the edges of the DAG; no edge = parallel |
| DAG | directed, acyclic: a cycle is refused |
| Leaf task | nothing depends on it; leaves decide the run result |
| Run / task run | one execution of the job / of one task |
