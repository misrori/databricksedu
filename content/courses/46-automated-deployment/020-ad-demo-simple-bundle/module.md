---
title: "Demo: deploy a simple bundle"
summary: "Take the simple_bundle project (one job, a bronze and a silver task on serverless, reading the dev health CSV) through its whole life: validate, deploy, look at what was created, run, change and redeploy, destroy. Do it from the workspace UI, or from a terminal with the CLI, and check every step with the SDK."
icon: 🚀
level: Advanced
minutes: 30
group: Bundle basics
kind: demo
tags: [Declarative Automation Bundles, bundle deploy, Development mode, Bundles in the workspace, Databricks SDK]
---
# Demo: deploy a simple bundle

> The previous module showed what `databricks.yml` can hold. Now one small bundle goes all the way: from a folder of files to a job in the workspace, a run, a change, and nothing left behind. After each step a notebook cell checks what really happened.

**The one idea to remember:** you never edit the deployed job. You edit the **files**, then `deploy` makes the workspace match them. The resource **key** (`health_etl`) ties the YAML to the same job, deploy after deploy.

## 🗺️ What you will deploy

```viz flow
{"title": "ad_simple_bundle → [dev you] ad_simple_health_etl",
 "nodes": [{"icon": "📄", "title": "dev_health.csv", "sub": "/Volumes/<catalog>/ad_dev/health", "color": "gray", "items": ["7,500 visits"]},
           {"icon": "🥉", "title": "create_bronze_table", "sub": "task 1 · serverless", "color": "bronze", "items": ["ad_simple_health_bronze"]},
           {"icon": "🥈", "title": "create_silver_table", "sub": "task 2 · after task 1", "color": "silver", "items": ["ad_simple_health_silver"]},
           {"icon": "🥇", "title": "create_gold_summary", "sub": "task 3 · added later", "color": "gold", "items": ["ad_simple_health_gold"]}],
 "edges": ["read_files", "depends_on", "depends_on"],
 "steps": [{"label": "Deploy 1", "focus": [0, 1, 2], "note": "The first deploy creates a job with two tasks. It reads the dev volume, because `schema` defaults to `ad_dev`."},
           {"label": "Run", "focus": [1, 2], "note": "Bronze reads every CSV of the volume with `read_files`; silver casts, labels and leaves out the PII."},
           {"label": "Redeploy", "focus": [3], "note": "You uncomment a third task in `databricks.yml` and deploy again. The **same** job gets a new task."}]}
```

```docs
Develop a job with a bundle | https://docs.databricks.com/aws/en/dev-tools/bundles/jobs-tutorial
```

## 📂 The bundle folder

`simple_bundle/` sits next to this notebook. A folder is a bundle because it has a `databricks.yml` at its root.

```viz tree
{"root": {"icon": "📦", "label": "simple_bundle/", "sub": "bundle ad_simple_bundle", "color": "navy",
  "children": [{"icon": "📄", "label": "databricks.yml", "sub": "bundle, variables, resources, targets", "color": "purple"},
               {"icon": "📁", "label": "src/", "color": "blue", "children": [
                 {"icon": "🐍", "label": "create_bronze_table.py", "sub": "notebook", "color": "bronze"},
                 {"icon": "🐍", "label": "create_silver_table.py", "sub": "notebook", "color": "silver"},
                 {"icon": "🐍", "label": "create_gold_summary.py", "sub": "notebook, used after the change", "color": "gold"}]},
               {"icon": "🙈", "label": ".databricks/bundle/dev/", "sub": "variable-overrides.json: your catalog", "color": "gray"}]}}
```

```python run
# The bundle's files, and the catalog the Classroom Setup wrote for the dev target
SIMPLE = bundle_dir("simple_bundle")
for base, dirs, files in os.walk(SIMPLE):
    for f in sorted(files):
        print(os.path.relpath(os.path.join(base, f), SIMPLE))
print("\nvariable-overrides.json for dev:")
cat(f"{SIMPLE}/.databricks/bundle/dev/variable-overrides.json")
```

Expected: `databricks.yml`, three files in `src/`, and `{"catalog": "<your catalog>"}`. Open `databricks.yml` in a new tab now: the next two sections read it.

```docs
Bundle configuration | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
```

## 📜 databricks.yml: name, variables, target

```viz code
title: simple_bundle/databricks.yml (outside resources)
lang: yaml
---
bundle:
  name: ad_simple_bundle
variables:
  catalog:
    description: Your catalog. No default, so every learner must give one.
  schema:
    description: The schema the job reads its CSV from and writes to
    default: ad_dev
targets:
  dev:
    mode: development
    default: true
---
1-2 | bundle.name | Required. It names the deploy folder: `~/.bundle/ad_simple_bundle/dev`.
3-5 | catalog | No `default`: a deploy fails until a value arrives. Here it comes from the overrides file; on a laptop from `--var`.
6-8 | schema | A default, so dev reads `ad_dev` unless someone overrides it.
9-12 | target dev | Development mode: the job is prefixed `[dev <you>]`, schedules are paused, and it is your private copy. `default: true` means no `-t` is needed.
```

No `workspace.host` is set: the bundle deploys to the workspace you are logged in to. No `root_path` either: the default is `/Workspace/Users/<you>/.bundle/<bundle name>/<target>`.

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🗓️ The job resource

```viz code
title: simple_bundle/databricks.yml (resources)
lang: yaml
---
resources:
  jobs:
    health_etl:
      name: ad_simple_health_etl
      parameters:
        - name: catalog
          default: ${var.catalog}
        - name: schema
          default: ${var.schema}
      tasks:
        - task_key: create_bronze_table
          notebook_task:
            notebook_path: ./src/create_bronze_table.py
---
3 | key | The **resource key**. `bundle run health_etl` uses it, and the bundle state maps it to a job id.
4 | name | The display name. Change it and deploy: the same job is renamed, not replaced.
5-9 | parameters | Job parameters with the variables as defaults. Each notebook reads them with `dbutils.widgets.get("catalog")`.
10-13 | tasks | A notebook task with a path **relative to this YAML file**. No cluster, no `job_cluster_key`: the task runs on serverless compute.
```

The real file also has a `description`, a tag, `max_concurrent_runs: 1`, a `display_target` parameter set to `${bundle.target}`, and the silver task with `depends_on`. These keys are the Jobs API's own keys, so the YAML of any job is a good start: in the jobs UI, job ⋮ → **View as code** → YAML, or `databricks bundle generate job --existing-job-id <id>`.

```docs
Job resource in a bundle | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
View jobs as code | https://docs.databricks.com/aws/en/jobs/automate
```

## ✅ Validate

`validate` loads the YAML, fills in variables and substitutions, applies the target's mode and checks the result. It changes nothing in the workspace.

**In the workspace:** open the `simple_bundle` folder, click `databricks.yml`, then the **deployments icon** (🚀). The **Deployments** pane opens; pick the target **dev**. Clicking **Deploy** validates first and shows the result.

**In a terminal** (VS Code on your laptop, or the workspace web terminal), from the bundle folder:

```bash
cd simple_bundle
databricks bundle validate --var="catalog=<your catalog>"
# Name: ad_simple_bundle
# Target: dev
# Workspace:
#   User: anna.kovacs@example.com
#   Path: /Workspace/Users/anna.kovacs@example.com/.bundle/ad_simple_bundle/dev
#
# Validation OK!

databricks bundle validate --var="catalog=<your catalog>" -o json | jq '.resources.jobs.health_etl.name'
# "[dev anna_kovacs] ad_simple_health_etl"
```

Leave out `--var` on a laptop and validate stops with an error that `catalog` has no value. That is the point of a variable without a default.

> 🎯 **Exam tip:** `bundle validate` needs a login (it resolves your user and the workspace), but it never creates, changes or deletes anything. It is the first command of every CI pipeline.

```docs
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## 🚀 Deploy

Deploy uploads what the job needs, creates or updates the resources through the REST API, and records the result in the **state**: which key is which job id. Step through it before you click.

```sim bundles-storyboard#deploy
title: Validate, deploy, run, destroy
height: 680
caption: Deploy, deploy again with no change, change a task, then destroy. Watch the state and the workspace.
```

**In the workspace:** in the Deployments pane, with target **dev**, click **Deploy**, read the **Deploy to dev** dialog and click **Deploy** again. The **Project output** shows the progress; when it ends, **Bundle resources** lists `health_etl`. If the Deployments pane does not appear (some workspaces only offer it inside a Git folder), use the terminal.

```bash
databricks bundle deploy --var="catalog=<your catalog>"
# (the output looks like this)
# Uploading bundle files to /Workspace/Users/anna.kovacs@example.com/.bundle/ad_simple_bundle/dev/files...
# Deploying resources...
# Updating deployment state...
# Deployment complete!
databricks bundle summary --var="catalog=<your catalog>"     # what is deployed, with links
```

```docs
Deploy bundles from the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-deploy
Bundles in the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace
```

## 🔍 What the deploy created

Check it with the SDK, not with your eyes. Three things to look for: the **prefixed name**, the **dev tag**, and the **deployment** field that marks the job as bundle-managed.

```python run
# The deployed job: name, tags, deployment, parameters, tasks
show_bundle_jobs("ad_simple_health_etl")
JOB_ID = find_job("ad_simple_health_etl")
if JOB_ID:
    s = w.jobs.get(JOB_ID).settings
    print("\nedit mode :", getattr(s, "edit_mode", None))
    print("parameters:", {p.name: p.default for p in s.parameters or []})
    for t in s.tasks:
        print(f"task {t.task_key:22} -> {t.notebook_task.notebook_path}")
show_deploy_folder("ad_simple_bundle")
```

Expected:

- the name `[dev <you>] ad_simple_health_etl`, a `dev` tag next to `course`, and deployment `BUNDLE`. The edit mode is normally `UI_LOCKED`: the jobs UI tells you the job is managed by a bundle and asks you to change the files instead;
- `catalog` = your catalog, `schema` = `ad_dev`, `display_target` = `dev`;
- deployed from a **terminal**, the notebook paths point to `.bundle/ad_simple_bundle/dev/files/src/…`, a copy. Deployed from the **workspace UI**, dev targets use a *source-linked* deployment: the paths point straight at `simple_bundle/src/…`, and the deploy folder holds only the `state`.

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## ▶️ Run it

**In the workspace:** in **Bundle resources**, click the run (▶) icon next to `health_etl`. **In a terminal:** `databricks bundle run --var="catalog=<your catalog>" health_etl`. Note the argument: the **key**, not the display name. Or run it from here:

```python run
# Run the deployed job, wait, then count the rows it wrote
run = run_job(find_job("ad_simple_health_etl"))
show_tables("dev", like="ad_simple")
```

Expected: two tasks `SUCCESS`, then `ad_simple_health_bronze` and `ad_simple_health_silver` with **7,500** rows each. A serverless job needs no cluster start; the run takes a minute or two.

```docs
bundle run | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## ✏️ Change it, deploy again

Open `simple_bundle/databricks.yml` and remove the `#` in front of the six `create_gold_summary` lines (keep the indentation). Save, then deploy again from the Deployments pane or with `databricks bundle deploy`. What will the job id be?

```viz table
{"title": "The bundle state, deploy after deploy", "columns": ["resource key", "job id", "tasks", "in the workspace"],
 "rows": [["health_etl", "8123…", "bronze, silver", "✅ created"]],
 "steps": [
  {"label": "Deploy 1", "note": "The state now maps the key `health_etl` to job **8123…**."},
  {"label": "Deploy again", "note": "Nothing changed in the files: the plan is empty, nothing is sent.", "hl": [0]},
  {"label": "Add a task", "note": "The key is the same, so the **same** job is updated in place. Its id and run history stay.", "upd": {"0": {"tasks": "bronze, silver, gold", "in the workspace": "✅ updated"}}},
  {"label": "Rename the key", "note": "Change `health_etl` to `etl` and deploy: to the bundle that is a new resource. It **deletes** job 8123… and **creates** a new one. Rename the `name`, never the key.", "del": [0], "add": [["etl", "9450…", "bronze, silver, gold", "⚠️ new job"]]},
  {"label": "Destroy", "note": "Every resource in the state is deleted, and so is the state.", "del": [1]}
 ]}
```

```python run
# Same job id as before? Three tasks now?
new_id = find_job("ad_simple_health_etl")
print("job id before:", JOB_ID, "| after:", new_id, "| same job:", new_id == JOB_ID)
print("tasks:", [t.task_key for t in w.jobs.get(new_id).settings.tasks] if new_id else "-")
run = run_job(new_id)
if spark.catalog.tableExists(f"`{CATALOG}`.ad_dev.ad_simple_health_gold"):
    display(spark.table(f"`{CATALOG}`.ad_dev.ad_simple_health_gold").orderBy("age_group"))
else:
    print("no gold table yet: uncomment the third task and deploy again first")
```

Expected: the same id, three tasks, and five age groups where the share of high cholesterol grows with age.

```docs
Bundle resources | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
```

## 💣 Destroy

`destroy` deletes every resource recorded in the state, then the deploy folder. Tables the notebooks wrote are **data**, not bundle resources: they stay.

```bash
databricks bundle destroy --var="catalog=<your catalog>" --auto-approve
# (the output looks like this)
# The following resources will be deleted:
#   delete job health_etl
# All files and directories at the following location will be deleted: /Workspace/Users/…/.bundle/ad_simple_bundle/dev
# Destroy complete!
```

From the workspace, run the same command in the web terminal, from the `simple_bundle` folder, or use the destroy action of the Deployments pane where your workspace offers one.

```python run
# After destroy: the job is gone, the deploy folder is gone, the tables stay
show_bundle_jobs("ad_simple_health_etl")
show_deploy_folder("ad_simple_bundle")
show_tables("dev", like="ad_simple")
# Clean-up of the data (the bundle never owned it):
# for t in ["ad_simple_health_bronze", "ad_simple_health_silver", "ad_simple_health_gold"]:
#     spark.sql(f"DROP TABLE IF EXISTS `{CATALOG}`.ad_dev.{t}")
# No CLI at all? Delete what the deploy made: w.jobs.delete(find_job("ad_simple_health_etl")), then the
# folder /Workspace/Users/<you>/.bundle/ad_simple_bundle (w.workspace.delete(path, recursive=True)).
```

Put the `#` back in front of the gold task if you want to repeat the demo from the start.

```docs
bundle destroy | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## ⚠️ Common mistakes

- ❌ Editing the deployed job in the UI. The next deploy puts the YAML back; that is why the job is locked.
- ❌ `bundle run ad_simple_health_etl`: run takes the **key** (`health_etl`).
- ❌ Renaming the resource key to "tidy up": the job is deleted and created again, with a new id and no history.
- ❌ Absolute notebook paths copied from **View as code**: make them relative to the YAML (`./src/…`), or the bundle only works in your folder.
- ⚠️ Mixing terminal and UI deploys for one target: one uploads a copy of the files, the other links the source folder. Pick one way per target.
- ✅ Validate before every deploy, check the result with `bundle summary` or the SDK.

## 🧭 Cheat sheet

| Step | Workspace UI | Terminal |
|---|---|---|
| Check | Deployments pane → Deploy (validates first) | `databricks bundle validate` |
| Deploy | Deploy → confirm | `databricks bundle deploy` |
| See | Bundle resources | `databricks bundle summary` |
| Run | ▶ next to the resource | `databricks bundle run health_etl` |
| Remove | destroy action, if offered | `databricks bundle destroy --auto-approve` |
| Values | overrides file (Classroom Setup) | `--var="catalog=…"` or `BUNDLE_VAR_catalog` |
