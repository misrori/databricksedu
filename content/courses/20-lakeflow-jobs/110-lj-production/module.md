---
title: Jobs in production
summary: Who a job runs as, where its code comes from, who may touch it, and how to split a big workflow into small jobs. Run a real parent job that calls a child job with a Run Job task, then break the child and watch the failure travel up.
icon: 🏭
level: Intermediate
minutes: 22
group: Production
tags: [Lakeflow Jobs, Run as, Service principal, Git source, Run Job task, Permissions]
kind: lesson
---
# Jobs in production

> Your nightly retail job works when you run it. Production asks harder questions: what happens when you leave the company, which version of the code ran last night, who is allowed to press **Run now**, and how do two teams share one cleaning step without copying it?

**The one idea to remember:** a production job **runs as a service principal**, takes its code from a **pinned Git reference** or a deployed bundle, gives people **only the permission they need**, and is built from **small jobs** joined with **Run Job** tasks.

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

## 👤 Owner and Run as

Every job has an **owner** (exactly one user or service principal) and a **Run as** identity. By default the job runs as its creator. That is fine in development and wrong in production: when the person leaves or loses access, the job breaks, and every table it writes looks like that person's work.

```viz compare
{"title": "Who does the job run as?",
 "items": [
  {"icon": "🧑", "title": "Run as: a user", "sub": "the default", "color": "amber", "points": ["✅ fine for development", "❌ breaks when the user leaves or loses a grant", "❌ the job can read everything that user can read"]},
  {"icon": "🤖", "title": "Run as: a service principal", "sub": "production", "color": "green", "points": ["✅ survives team changes", "✅ grants exactly what the job needs", "needs the Service Principal User role on it to set"]}
 ]}
```

In the UI: job details panel → **Run as** → **Edit**. As code the field is write-only (the SDK class is `jobs.JobRunAs`):

```python
# Display-only: set a service principal as Run as (needs the Service Principal User role on it)
w.jobs.update(job_id, new_settings=jobs.JobSettings(
    run_as=jobs.JobRunAs(service_principal_name="6f1c0d2e-1234-4b5c-9d8e-abcdef012345")))   # the application id
```

> 🎯 **Exam tip:** "A production job failed after its creator left the company. What should the team have done?" Run the job **as a service principal**, and make the service principal (or a group) own the job. Also remember: a scheduled production job belongs on **job compute or serverless**, never on an all-purpose cluster.

```docs
Job owner and Run as | https://docs.databricks.com/aws/en/jobs/privileges#configure-the-run-as-user-for-job-runs
```

## 🌿 Where the code comes from: Git source

A notebook task can read its notebook from the workspace, or from a **remote Git repository**. With a Git source the job checks out the repository at the start of every run and resolves task paths relative to the repository root.

```viz code
title: job settings with a Git source
lang: json
---
{"name": "nightly_retail",
 "git_source": {"git_url": "https://github.com/acme/retail-etl",
                "git_provider": "gitHub",
                "git_tag": "v1.4.0"},
 "tasks": [
  {"task_key": "silver_orders",
   "notebook_task": {"notebook_path": "notebooks/silver_orders",
                     "source": "GIT"}}]}
---
2-4 | git_source | One repository for the whole job. git_provider is gitHub, gitLab, azureDevOpsServices, bitbucketCloud, ...
4 | the reference | git_branch, git_tag or git_commit. A tag or commit pins exactly what runs in production.
7-8 | relative path | No /Workspace prefix and no file extension: the path is inside the repository.
```

A branch is convenient for a test job; a production job should run a **tag or a commit**, so that the code of last night's run is known. In the SDK this is `jobs.GitSource(git_url=..., git_provider=jobs.GitProvider.GIT_HUB, git_tag="v1.4.0")` and `jobs.NotebookTask(..., source=jobs.Source.GIT)`.

```docs
Use Git with jobs | https://docs.databricks.com/aws/en/jobs/git
```

## 📦 Jobs as code: Declarative Automation Bundles

The most common production setup does not point jobs at Git directly. A **bundle** (formerly Databricks Asset Bundles) keeps the job YAML next to the code, and CI deploys both to a workspace: `databricks bundle deploy -t prod`.

```yaml
# databricks.yml (display-only)
bundle: {name: retail_nightly}
resources:
  jobs:
    nightly:
      name: nightly_retail
      tasks:
        - task_key: silver_orders
          notebook_task: {notebook_path: ./src/silver_orders.py}
targets:
  dev:  {mode: development, default: true}
  prod:
    mode: production
    run_as: {service_principal_name: 6f1c0d2e-1234-4b5c-9d8e-abcdef012345}
```

`mode: production` checks that the deployment is clean and that the job runs as a service principal. `mode: development` prefixes resource names with your user name and pauses schedules, so your copy does not fire at 02:00.

```docs
Declarative Automation Bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/
Develop a job with bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/jobs-tutorial
Bundle resources | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
```

## 🔐 Who may do what

| Permission | Can | Typical holder |
|---|---|---|
| **CAN_VIEW** | see the job, its runs and results | analysts, auditors |
| **CAN_MANAGE_RUN** | everything above, plus Run now, cancel and repair runs | on-call engineers |
| **CAN_MANAGE** | everything, including edit settings, permissions and delete | the data engineering team (a group) |
| **IS_OWNER** | one principal; the default identity for Run as | a service principal |

Workspace admins can manage every job. Grant permissions to **groups**, not people. Tags (`"tags": {"team": "retail", "cost_center": "4711"}`) flow into the billing system table, so cost reports can be split per team.

```docs
Job permissions | https://docs.databricks.com/aws/en/jobs/privileges#configure-job-permissions
```

## 🧪 Try it: read the permissions of a job

The lab job of this course does not exist any more, so create a tiny one and read its access list. You will see yourself as owner and the admins group with CAN_MANAGE (inherited).

```python run
# A tiny job, only to look at its permissions
nb_ping = put_notebook("lj_prod_ping", HEADER + 'dbutils.notebook.exit("ok")\n')
ping_id = recreate_job("prod_ping", tasks=[jobs.Task(task_key="ping", notebook_task=jobs.NotebookTask(notebook_path=nb_ping))],
                       tags={"course": "lakeflow-jobs", "team": "retail"})
for acl in w.jobs.get_permissions(str(ping_id)).access_control_list or []:
    who = acl.user_name or acl.group_name or acl.service_principal_name
    levels = ", ".join(f"{p.permission_level.value}{' (inherited)' if p.inherited else ''}" for p in acl.all_permissions or [])
    print(f"{who:40} {levels}")
```

Granting a group would be `w.jobs.update_permissions(str(ping_id), access_control_list=[jobs.JobAccessControlRequest(group_name="retail-oncall", permission_level=jobs.JobPermissionLevel.CAN_MANAGE_RUN)])`. We do not run it: the group may not exist in your workspace.

```docs
Job permissions | https://docs.databricks.com/aws/en/jobs/privileges#configure-job-permissions
```

## 🧩 Modular jobs: the Run Job task

Two pipelines need the same "daily revenue" step. Copying the tasks into both jobs means two places to fix. A **Run Job** task starts another job, waits for it, and succeeds or fails with it. The child keeps its own runs, history and permissions; the parent passes values down with `job_parameters`.

```sim jobs-storyboard#modular
title: Parent and child jobs
height: 640
caption: Break a child task, run the parent, then repair: the Run Job task starts a whole new child run.
```

```docs
Run Job task | https://docs.databricks.com/aws/en/jobs/tasks/run-job
```

## 🧪 Try it: a child job and a parent job

The child computes daily revenue for one order `status` and refuses unknown values. The parent checks its input, calls the child and passes its own parameters down with dynamic value references.

```python run
# The child job (one notebook) and the parent job (notebook → Run Job → notebook)
nb_gold = put_notebook("lj_prod_child_gold", HEADER + '''
status = dbutils.widgets.get("status")
if status not in ("COMPLETED", "CANCELLED", "OPEN"):
    raise ValueError(f"unknown status {status!r}")
spark.sql(f"""
CREATE OR REPLACE TABLE lj_prod_daily_revenue AS
SELECT o.order_date, count(*) AS orders, round(sum(o.quantity * p.unit_price * (1 - o.discount)), 2) AS revenue
FROM fact_orders o JOIN dim_product p USING (product_id)
WHERE o.status = '{status}' GROUP BY o.order_date""")
dbutils.notebook.exit(f"{status}: {spark.table('lj_prod_daily_revenue').count()} days")
''')
nb_check = put_notebook("lj_prod_check_inputs", HEADER + 'dbutils.notebook.exit(f"fact_orders: {spark.table(\'fact_orders\').count()} rows")\n')
nb_pub = put_notebook("lj_prod_publish", HEADER + 'dbutils.notebook.exit(f"published {spark.table(\'lj_prod_daily_revenue\').count()} days")\n')

child_id = recreate_job("child_gold", parameters=[jobs.JobParameterDefinition(name="status", default="COMPLETED")],
                        tasks=[jobs.Task(task_key="gold_daily_revenue", notebook_task=jobs.NotebookTask(notebook_path=nb_gold))])
parent_id = recreate_job("parent", parameters=[jobs.JobParameterDefinition(name="status", default="COMPLETED")], tasks=[
    jobs.Task(task_key="check_inputs", notebook_task=jobs.NotebookTask(notebook_path=nb_check)),
    jobs.Task(task_key="run_child", depends_on=[jobs.TaskDependency(task_key="check_inputs")],
              run_job_task=jobs.RunJobTask(job_id=child_id, job_parameters={
                  "catalog": "{{job.parameters.catalog}}", "schema": "{{job.parameters.schema}}",
                  "status": "{{job.parameters.status}}"})),
    jobs.Task(task_key="publish", depends_on=[jobs.TaskDependency(task_key="run_child")],
              notebook_task=jobs.NotebookTask(notebook_path=nb_pub)),
])
```

```docs
Run Job task | https://docs.databricks.com/aws/en/jobs/tasks/run-job
```

## ▶️ Run the parent, find the child run

```python run
# Run the parent; the Run Job task's output holds the child's run id
run = w.jobs.run_now(job_id=parent_id).result()
show_run(run)
outputs(run)
rj = [t for t in run.tasks if t.task_key == "run_child"][0]
try:
    child_run_id = w.jobs.get_run_output(rj.run_id).run_job_output.run_id
    child = w.jobs.get_run(child_run_id)
    print("child run", child_run_id, "→", child.state.result_state, "|", child.run_page_url)
except Exception as e:
    print("Open run_child on the run page to follow the link to the child run.", str(e)[:80])
```

**Expected:** three tasks SUCCESS, `publish` reports 669 days, and the child job has a run of its own (open the child job's **Runs** tab). The run page of the parent links to it.

```docs
Run Job task | https://docs.databricks.com/aws/en/jobs/tasks/run-job
View job run details | https://docs.databricks.com/aws/en/jobs/monitor#view-job-run-details
```

## 💥 Break the child

Start the parent with an override that the child refuses.

```python run
# A bad status: the child fails, so run_child fails and publish is Upstream failed
bad = w.jobs.run_now(job_id=parent_id, job_parameters={"status": "SHIPPED"}).result()
show_run(bad)
```

**Expected:** `check_inputs` SUCCESS, `run_child` FAILED, `publish` UPSTREAM_FAILED, and the child job shows a FAILED run with `unknown status 'SHIPPED'`. Repairing the parent re-runs `run_child`, which starts a **new** child run (the child job runs from the start).

```docs
Configure task dependencies (Run if) | https://docs.databricks.com/aws/en/jobs/run-if
```

## ⚠️ Common mistakes

- ❌ Production jobs that run as the developer who created them.
- ❌ A Git source on a branch for production: the code that runs changes when someone merges.
- ❌ Copying the same tasks into five jobs instead of one child job called with Run Job.
- ❌ Granting CAN_MANAGE to everyone who only needs to re-run failures (CAN_MANAGE_RUN is enough).
- ✅ Service principal as Run as and owner, a bundle or pinned tag, permissions to groups, tags for cost.

## 🧹 Clean up

```python run
# Delete the jobs of this lesson (the small table stays)
delete_jobs("prod_ping", "parent", "child_gold")
# spark.sql("DROP TABLE IF EXISTS lj_prod_daily_revenue")
```

## 🧭 Cheat sheet

| Goal | Setting | SDK |
|---|---|---|
| Run as a service principal | `run_as.service_principal_name` | `jobs.JobRunAs(...)` |
| Code from Git, pinned | `git_source.git_tag` / `git_commit`, `source: GIT` | `jobs.GitSource(...)` |
| Call another job | `run_job_task.job_id`, `job_parameters` | `jobs.RunJobTask(...)` |
| Let on-call re-run | `CAN_MANAGE_RUN` | `w.jobs.update_permissions(...)` |
| Deploy as code | bundle `resources.jobs`, `targets.prod` | `databricks bundle deploy -t prod` |
