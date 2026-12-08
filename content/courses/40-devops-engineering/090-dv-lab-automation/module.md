---
title: "Lab: automate the retail job with the SDK"
summary: Create a two-task job from the retail project's notebooks with the Databricks SDK, make the cell safe to re-run, add cost tags and failure alerts, start a run with parameters, read the result with the SDK and with raw REST, and write the CLI commands that do the same.
icon: 🤖
level: Intermediate
minutes: 30
group: Drive the workspace from outside
kind: lab
tags: [Lab, Databricks SDK, REST API, Lakeflow Jobs, Automation]
---
# Lab: automate the retail job with the SDK

> The retail team still starts the nightly load by hand. Your job: create it as code, from the project's own notebooks, so a script can rebuild it in seconds. You work as yourself in this notebook; the same code works unchanged for a service principal in CI.

**The one idea to remember:** automation code must be **idempotent**: running it twice leaves exactly one correct job, not two.

## 🗺️ What you build

```viz flow
{"title": "dbxedu_dv_<you>_automation",
 "nodes": [{"icon": "📥", "title": "ingest", "sub": "src/notebooks/ingest_orders", "color": "silver", "items": ["landing CSV → dv_orders_silver"]},
           {"icon": "✅", "title": "quality_checks", "sub": "src/notebooks/run_quality_checks", "color": "green", "items": ["7 checks, fail = task fails"]}],
 "edges": ["depends_on"],
 "steps": [{"label": "Parameters", "focus": [0, 1], "note": "Job parameters `catalog` and `schema` reach both notebooks as widgets."},
           {"label": "Ingest", "focus": [0], "note": "Calls the tested functions of `retail_etl.transforms` and writes `dv_orders_silver`."},
           {"label": "Check", "focus": [1], "note": "Runs `retail_etl.quality` on the new table. One failed check raises and fails the task."}]}
```

```docs
Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/
tour: Databricks Workflows | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-workflows
```

## 🧰 Before you start

Run this cell. It finds the `retail_project` folder that was installed next to this notebook and the two notebooks the job will run.

```python run
# Find the project and the two task notebooks
import os, json, time
from databricks.sdk import WorkspaceClient
from databricks.sdk.service import jobs

w = WorkspaceClient()
me = w.current_user.me().user_name
user = me.split("@")[0].replace(".", "_").replace("-", "_")
JOB_NAME = f"dbxedu_dv_{user}_automation"

def find_project():
    cands = [os.getcwd()]
    try:
        nb = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
        cands.append("/Workspace" + os.path.dirname(nb))
    except Exception:
        pass
    for c in cands:
        if os.path.exists(os.path.join(c, "retail_project", "databricks.yml")):
            return os.path.join(c, "retail_project")
    raise FileNotFoundError("retail_project not found next to this notebook: install the course again")

def task_path(rel):
    """Workspace path of a project notebook (imported notebooks lose their .py)."""
    p = os.path.join(PROJECT, rel).replace("/Workspace", "", 1)
    for cand in (p[:-3] if p.endswith(".py") else p, p):
        try:
            w.workspace.get_status(cand)
            return cand
        except Exception:
            pass
    raise FileNotFoundError(p)

PROJECT = find_project()
NB_INGEST = task_path("src/notebooks/ingest_orders.py")
NB_CHECKS = task_path("src/notebooks/run_quality_checks.py")
print(PROJECT, NB_INGEST, NB_CHECKS, JOB_NAME, sep="\n")
```

## Task 1: create the job, idempotently

Create `JOB_NAME` with two notebook tasks (`ingest` → `quality_checks`), job parameters `catalog` and `schema` (defaults `CATALOG`, `SCHEMA`), and `base_parameters={"table": "dv_orders_silver"}` on the checks task. Run the cell **twice**: there must still be exactly one job with that name.

```python todo
# TODO 1: delete every job named JOB_NAME (w.jobs.list(name=...))
# TODO 2: w.jobs.create(name=..., parameters=[...], tasks=[...], max_concurrent_runs=1)
# TODO 3: print the job id and the number of jobs with that name
```

```python solution
for old in w.jobs.list(name=JOB_NAME):
    w.jobs.delete(old.job_id)

job_id = w.jobs.create(
    name=JOB_NAME,
    parameters=[jobs.JobParameterDefinition(name="catalog", default=CATALOG),
                jobs.JobParameterDefinition(name="schema", default=SCHEMA)],
    tasks=[
        jobs.Task(task_key="ingest", notebook_task=jobs.NotebookTask(notebook_path=NB_INGEST)),
        jobs.Task(task_key="quality_checks", depends_on=[jobs.TaskDependency(task_key="ingest")],
                  notebook_task=jobs.NotebookTask(notebook_path=NB_CHECKS,
                                                  base_parameters={"table": "dv_orders_silver"})),
    ],
    max_concurrent_runs=1,
).job_id
print("job", job_id, "| jobs with this name:", len(list(w.jobs.list(name=JOB_NAME))))
```

Deleting and recreating changes the job id and loses the run history. Task 2 shows the gentler way.

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
Jobs API: create | https://docs.databricks.com/api/jobs/v2/create-job
Configure task dependencies | https://docs.databricks.com/aws/en/jobs/run-if
```

## Task 2: update in place, with tags and alerts

Use `w.jobs.reset` to replace the settings of the **same** job id. Add tags `project=retail`, `owner=<user>`, `env=dev` (they let you group cost and runs by project in the system tables), an email on failure to yourself, and a health rule that warns when a run takes longer than 30 minutes.

```python todo
# TODO: settings = jobs.JobSettings(... same tasks ..., tags={...},
#         email_notifications=jobs.JobEmailNotifications(on_failure=[me], on_duration_warning_threshold_exceeded=[me]),
#         health=jobs.JobsHealthRules(rules=[jobs.JobsHealthRule(...)]))
# TODO: w.jobs.reset(job_id=job_id, new_settings=settings), then print w.jobs.get(job_id).settings.tags
```

```python solution
current = w.jobs.get(job_id).settings
settings = jobs.JobSettings(
    name=JOB_NAME, parameters=current.parameters, tasks=current.tasks, max_concurrent_runs=1,
    tags={"project": "retail", "owner": user, "env": "dev"},
    email_notifications=jobs.JobEmailNotifications(on_failure=[me], on_duration_warning_threshold_exceeded=[me]),
    health=jobs.JobsHealthRules(rules=[jobs.JobsHealthRule(
        metric=jobs.JobsHealthMetric.RUN_DURATION_SECONDS, op=jobs.JobsHealthOperator.GREATER_THAN, value=1800)]),
)
w.jobs.reset(job_id=job_id, new_settings=settings)
s = w.jobs.get(job_id).settings
print("same id:", job_id, "| tags:", s.tags, "| on_failure:", s.email_notifications.on_failure)
```

`reset` replaces all settings; `update` changes only the fields you send. Both keep the job id.

```docs
Jobs API: reset | https://docs.databricks.com/api/jobs/v2/reset-job
Job notifications | https://docs.databricks.com/aws/en/jobs/notifications
Tags to attribute usage | https://docs.databricks.com/aws/en/admin/account-settings/usage-detail-tags
```

## Task 3: run it with a parameter and wait

Start a run with `job_parameters` (`catalog`, `schema`), wait for the end, and print each task's key, result state and duration. Serverless start-up makes this take two to four minutes.

**Expected:** both tasks `SUCCESS`; the checks task prints `all checks passed`.

```python todo
# TODO: run = w.jobs.run_now(job_id=..., job_parameters={...}).result()
# TODO: loop over run.tasks and print task_key, state.result_state, seconds
```

```python solution
run = w.jobs.run_now(job_id=job_id, job_parameters={"catalog": CATALOG, "schema": SCHEMA}).result()
print("run", run.run_id, "->", run.state.result_state, "|", run.run_page_url)
for t in sorted(run.tasks, key=lambda t: t.start_time or 0):
    secs = ((t.end_time or 0) - (t.start_time or 0)) / 1000
    print(f"  {t.task_key:16} {t.state.result_state.value if t.state.result_state else '-':10} {secs:6.1f}s")
print(spark.table("dv_orders_silver").count(), "rows in dv_orders_silver")
```

> 🎯 **Exam tip:** `run_now(...)` starts a run and returns at once; `.result()` is the SDK waiting for you. In the CLI, `databricks jobs run-now` waits by default and `--no-wait` returns at once. A CI step should wait, so a failed run fails the step.

```docs
Parameterize jobs | https://docs.databricks.com/aws/en/jobs/parameters
Jobs API: run-now | https://docs.databricks.com/api/jobs/v2/run-now
```

## Task 4: the same answer from raw REST

Read the last three runs of the job twice: with `requests` and the SDK's auth header, and with `w.api_client.do`. Compare one field.

```python todo
# TODO 1: headers = w.config.authenticate(); requests.get(f"{w.config.host}/api/2.2/jobs/runs/list", headers=..., params=...)
# TODO 2: w.api_client.do("GET", "/api/2.2/jobs/runs/list", query=...)
# TODO 3: print run_id and result_state of each, from both
```

```python solution
import requests
params = {"job_id": job_id, "limit": 3}
r = requests.get(f"{w.config.host}/api/2.2/jobs/runs/list", headers=w.config.authenticate(), params=params)
r.raise_for_status()
via_requests = r.json().get("runs", [])
via_sdk = w.api_client.do("GET", "/api/2.2/jobs/runs/list", query=params).get("runs", [])
for a, b in zip(via_requests, via_sdk):
    print(a["run_id"], a["state"].get("result_state"), "| sdk:", b["run_id"], b["state"].get("result_state"))
```

```docs
Jobs API: runs/list | https://docs.databricks.com/api/jobs/v2/list-runs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## Task 5: write the CLI version

The CLI cannot run in this notebook, but CI scripts use it. Write the four commands that list your job, start a run with `catalog` set, wait, and read the run. Print them, then check them in the web terminal or on your laptop if you have the CLI.

```python todo
# TODO: build the four command strings with JOB_NAME, job_id, CATALOG and print them
```

```python solution
cmds = [
    f'databricks jobs list --name "{JOB_NAME}" --output json',
    "databricks jobs run-now --json '" + json.dumps({"job_id": job_id, "job_parameters": {"catalog": CATALOG}}) + "'",
    f"databricks jobs list-runs --job-id {job_id} --limit 3",
    "databricks jobs get-run <run_id> --output json",
]
print("\n".join(cmds))
# with --json, job_id goes inside the JSON, not as a positional argument
# run-now without --no-wait blocks until the run ends and exits non-zero if it failed
```

```docs
jobs command group | https://docs.databricks.com/aws/en/dev-tools/cli/reference/jobs-commands
Web terminal | https://docs.databricks.com/aws/en/compute/web-terminal
```

## Task 6: clean up

Delete the job. Keep `dv_orders_silver`: the bundle lab reads it.

```python todo
# TODO: delete every job named JOB_NAME
```

```python solution
for old in w.jobs.list(name=JOB_NAME):
    w.jobs.delete(old.job_id)
    print("deleted job", old.job_id)
# spark.sql("DROP TABLE IF EXISTS dv_orders_silver")
```

```docs
Jobs API: delete | https://docs.databricks.com/api/jobs/v2/delete-job
```

## 🏁 What you practised

- ✅ Find-then-delete or `reset` so a create script is safe to re-run.
- ✅ Tags and notifications set in code, not clicked later.
- ✅ One API, three clients: SDK, raw REST, CLI.
- ✅ The SDK in a notebook needs no token. In CI the same code reads `DATABRICKS_CLIENT_ID/SECRET`.

> 🎯 **Exam tip:** job names are **not** unique. A script that only calls `create` makes a duplicate job on every run. Look the job up first, or let a bundle own it.
