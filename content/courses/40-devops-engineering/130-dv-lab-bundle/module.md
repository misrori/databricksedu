---
title: "Lab: deploy your own copy of the retail bundle"
summary: Add a personal development target that points at your schema, add a new job resource file, check the configuration from a notebook, deploy the bundle from the workspace, verify and run what it created with the SDK, and destroy it again.
icon: 🚀
level: Intermediate
minutes: 35
group: Ship it
kind: lab
tags: [Lab, Declarative Automation Bundles, Targets, Bundles in the workspace, Databricks SDK]
---
# Lab: deploy your own copy of the retail bundle

> The `dev` target writes to a catalog called `dev`, which your workspace may not have. You will give yourself a **personal** development target that uses your catalog and schema, add a small job to the bundle, deploy it from the workspace, and prove with the SDK that it did what the YAML says.

**The one idea to remember:** you change the workspace by changing **files**, then deploying. The YAML is the source of truth; the SDK is only used here to check the result.

## 🗺️ What you will deploy

```viz flow
{"title": "databricks bundle deploy -t personal",
 "nodes": [{"icon": "📄", "title": "databricks.yml", "sub": "+ target personal", "color": "purple"},
           {"icon": "🗓️", "title": "[dev you] retail_nightly", "sub": "4 tasks, schedule paused", "color": "blue"},
           {"icon": "🔀", "title": "[dev you] retail_gold", "sub": "pipeline, development: true", "color": "teal"},
           {"icon": "✅", "title": "[dev you] retail_quality_only", "sub": "your new resource file", "color": "green"}],
 "edges": ["deploy", "pipeline_task", ""],
 "steps": [{"label": "Edit", "focus": [0], "note": "Tasks 1 to 3: files only. Nothing in the workspace changes yet."},
           {"label": "Deploy", "focus": [1, 2, 3], "note": "Task 4: one deploy creates two jobs and a pipeline, all prefixed and paused."},
           {"label": "Run", "focus": [1, 2], "note": "Task 6: the nightly job runs unit tests, ingest, checks and the gold pipeline in your schema."}]}
```

```docs
What are Declarative Automation Bundles? | https://docs.databricks.com/aws/en/dev-tools/bundles/
tour: Declarative Automation Bundles (DAB) | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-asset-bundles
```

## 🧰 Before you start

Run this cell. It finds your copy of `retail_project` and loads its YAML.

```python run
# Find the project, the SDK client and your user
import os, glob, re, yaml
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
me = w.current_user.me().user_name
cands = [os.getcwd()]
try:
    cands.append("/Workspace" + os.path.dirname(dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()))
except Exception:
    pass
PROJECT = next(os.path.join(c, "retail_project") for c in cands if os.path.exists(os.path.join(c, "retail_project", "databricks.yml")))
BUNDLE_YML = f"{PROJECT}/databricks.yml"
print("project:", PROJECT, "| you:", me, "| your schema:", f"{CATALOG}.{SCHEMA}")
```

## Task 1: why not just `-t dev`?

Load `databricks.yml` and print what `-t dev` would use for `catalog` and `schema`. Then check whether that catalog exists for you.

**Expected:** catalog `dev`, schema `dbxedu_devops`. In most training workspaces `dev` does not exist, so the pipeline and the ingest task would fail.

```python todo
# TODO: root = yaml.safe_load(open(BUNDLE_YML)); print the defaults of catalog and schema
# TODO: try w.catalogs.get("dev") and print whether it exists
```

```python solution
root = yaml.safe_load(open(BUNDLE_YML))
print("dev uses:", root["variables"]["catalog"]["default"], root["variables"]["schema"]["default"])
try:
    w.catalogs.get("dev")
    print("catalog dev exists")
except Exception as e:
    print("catalog dev is not available:", type(e).__name__)
```

```docs
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## Task 2: add a personal target

`targets:` is the last block of `databricks.yml`, so you can append a target to the end of the file. Add `personal` with `mode: development` and the variables `catalog` and `schema` set to your `CATALOG` and `SCHEMA`. Make the cell safe to re-run.

```python todo
# TODO 1: read the file, cut off an old "  personal:" block if there is one
# TODO 2: append the new block (2-space indent under targets) and write the file
# TODO 3: yaml.safe_load it again and print root["targets"]["personal"]
```

```python solution
text = open(BUNDLE_YML).read()
text = text.split("\n  # your own copy (added by the lab)")[0].rstrip() + "\n"
text += f"""
  # your own copy (added by the lab)
  personal:
    mode: development
    variables:
      catalog: {CATALOG}
      schema: {SCHEMA}
"""
open(BUNDLE_YML, "w").write(text)
root = yaml.safe_load(open(BUNDLE_YML))
print(root["targets"]["personal"])
```

```docs
Bundle configuration (targets) | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## Task 3: add a job as a new resource file

Because of `include: - resources/*.yml`, a new file in `resources/` joins the bundle without touching `databricks.yml`. Write `resources/dv_quality_job.yml` with a job (key `quality_only`, name `retail_quality_only`) that runs `../src/notebooks/run_quality_checks.py` on `dv_orders_silver`, takes `catalog` and `schema` job parameters from the variables, emails `${var.notify}` on failure, has a 06:00 schedule and the tag `project: retail`. Then check every `${var.…}` is declared.

```python todo
# TODO: write the YAML text to f"{PROJECT}/resources/dv_quality_job.yml"
# TODO: re.findall(r"\$\{var\.(\w+)\}", ...) over resources/*.yml, compare with root["variables"]
```

```python solution
job_yml = """resources:
  jobs:
    quality_only:
      name: retail_quality_only
      tags:
        project: retail
      schedule:
        quartz_cron_expression: "0 0 6 * * ?"
        timezone_id: Europe/Budapest
      email_notifications:
        on_failure:
          - ${var.notify}
      parameters:
        - name: catalog
          default: ${var.catalog}
        - name: schema
          default: ${var.schema}
      tasks:
        - task_key: quality_checks
          notebook_task:
            notebook_path: ../src/notebooks/run_quality_checks.py
            base_parameters:
              table: dv_orders_silver
"""
open(f"{PROJECT}/resources/dv_quality_job.yml", "w").write(job_yml)
used = set()
for f in glob.glob(f"{PROJECT}/resources/*.yml"):
    yaml.safe_load(open(f))                       # fails loudly on a YAML syntax error
    used |= set(re.findall(r"\$\{var\.(\w+)\}", open(f).read()))
print("resources:", sorted(os.path.basename(f) for f in glob.glob(f"{PROJECT}/resources/*.yml")))
print("undeclared variables:", sorted(used - set(root["variables"])) or "none")
```

```docs
Bundle configuration (include) | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
Bundle resources | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
```

## Task 4: deploy from the workspace

This step happens in the UI (or a terminal), not in a cell:

1. In the workspace browser, open the `retail_project` folder. It is recognised as a bundle because it contains `databricks.yml`.
2. Open the **Deployments** panel (🚀), choose the target **personal**, and click **Deploy**. Read the plan: two jobs and one pipeline will be created.
3. Or, in the web terminal or on a laptop with the CLI:

```bash
cd retail_project
databricks bundle validate -t personal
databricks bundle deploy   -t personal
databricks bundle summary  -t personal
```

Predict before you look: what are the three names, and is the 03:00 schedule active?

```docs
Deploy bundles from the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-deploy
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## Task 5: verify what the bundle created

List the jobs you created whose names start with `[dev ` and print the name, the schedule's pause status and the tags. Check the deploy folder under your home.

**Expected:** `[dev <you>] retail_nightly` and `[dev <you>] retail_quality_only`, both `PAUSED`, with a `dev` tag; files under `/Workspace/Users/<you>/.bundle/retail_project/personal`.

```python todo
# TODO: for j in w.jobs.list(): keep creator_user_name == me and name starting with "[dev "
# TODO: print name, settings.schedule.pause_status, settings.tags; os.path.exists of the .bundle folder
```

```python solution
mine = {}
for j in w.jobs.list():
    s = j.settings
    if j.creator_user_name == me and s.name.startswith("[dev ") and "retail" in s.name:
        mine[s.name] = j.job_id
        pause = s.schedule.pause_status.value if s.schedule and s.schedule.pause_status else "-"
        print(f"{s.name:40} {pause:9} tags={s.tags}")
root_path = f"/Workspace/Users/{me}/.bundle/retail_project/personal"
print(root_path, "exists:", os.path.exists(root_path))
print(mine or "nothing yet: deploy first (Task 4)")
```

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## Task 6: run the nightly job

Run your `[dev …] retail_nightly` and wait. It runs the unit tests, the ingest, the quality checks and the gold pipeline, all in your schema. Expect five to ten minutes.

**Expected:** four tasks `SUCCESS`, and `revenue_by_category` exists in your schema.

```python todo
# TODO: job_id = the id of the job whose name ends with "retail_nightly" (from Task 5)
# TODO: run = w.jobs.run_now(job_id=job_id).result(); print each task's state
```

```python solution
job_id = next(v for k, v in mine.items() if k.endswith("retail_nightly"))
run = w.jobs.run_now(job_id=job_id).result()
print(run.state.result_state, run.run_page_url)
for t in sorted(run.tasks, key=lambda t: t.start_time or 0):
    print(f"  {t.task_key:16} {t.state.result_state.value if t.state.result_state else '-'}")
display(spark.table("revenue_by_category"))
```

`bundle run -t personal retail_job` does the same from the CLI. Now change the job's `description` in `resources/retail_job.yml`, deploy again and check that the job id stays the same.

```docs
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
Monitor Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/monitor
```

## Task 7: clean up

Destroy the deployment, then put the project files back as they were.

```bash
databricks bundle destroy -t personal --auto-approve    # jobs, pipeline and the .bundle folder
```

```python todo
# TODO: remove resources/dv_quality_job.yml and the personal target block
```

```python solution
p = f"{PROJECT}/resources/dv_quality_job.yml"
if os.path.exists(p):
    os.remove(p)
text = open(BUNDLE_YML).read()
open(BUNDLE_YML, "w").write(text.split("\n  # your own copy (added by the lab)")[0].rstrip() + "\n")
print("personal" in yaml.safe_load(open(BUNDLE_YML))["targets"])   # False
# Without a CLI: delete what the deploy created (the bundle state in .bundle/ then goes stale)
# for name, jid in mine.items(): w.jobs.delete(jid)
# for p in w.pipelines.list_pipelines(filter="name LIKE '[dev %retail_gold'"): w.pipelines.delete(p.pipeline_id)
# spark.sql("DROP MATERIALIZED VIEW IF EXISTS revenue_by_category"); spark.sql("DROP MATERIALIZED VIEW IF EXISTS daily_revenue")
```

```docs
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## 🏁 What you practised

- ✅ A target per need: `personal` in development mode with your own catalog and schema.
- ✅ New resources by adding a file; `include` picks it up.
- ✅ Deploy, then verify names, paused schedules, tags and root path.
- ✅ Destroy removes the deployed objects. The pipeline's materialized views go with the pipeline; `dv_orders_silver`, written by a notebook, stays.

> 🎯 **Exam tip:** a developer deploys the same bundle as a teammate and nothing collides. Why? **Development mode** prefixes names with each user and deploys to each user's home folder.
