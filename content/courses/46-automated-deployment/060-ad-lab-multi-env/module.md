---
title: "Lab: add a stage environment"
summary: Take a bundle that only knows dev, remove the hardcoded schema from its job, add a stage target with presets and a stage-only check task, deploy both targets and prove with the run logs that dev wrote to ad_dev and stage to ad_stage. A check cell after every task tells you whether the YAML is right before you deploy.
icon: 🧪
level: Advanced
minutes: 40
group: Multiple environments
kind: lab
tags: [Declarative Automation Bundles, Lab, Targets, Variables, Overrides]
---
# Lab: add a stage environment

> The team's bundle `multi_env_lab` deploys a health job to dev. Now the testers want a **stage** copy that reads the bigger stage file, is clearly named, never runs on a schedule, and checks that the data really is the stage data.

**The one idea to remember:** adding an environment is a **target**, not a copy of the job. If the job still names `ad_dev` anywhere, the new target silently writes to dev, so prove where every target wrote.

## 🗂️ The scenario

```viz flow
{"title": "What you change in multi_env_lab",
 "nodes": [{"icon": "🔧", "title": "Task 1", "sub": "no hardcoded ad_dev", "color": "red"},
           {"icon": "🎯", "title": "Task 2", "sub": "target stage", "color": "amber"},
           {"icon": "➕", "title": "Task 3", "sub": "stage-only check task", "color": "purple"},
           {"icon": "🚀", "title": "Tasks 4-5", "sub": "deploy, run both", "color": "blue"},
           {"icon": "🧾", "title": "Task 6", "sub": "prove it", "color": "green"}],
 "steps": [{"label": "Fix", "focus": [0], "note": "The job file types `ad_dev` twice. Deployed to stage, it would read and write dev."},
           {"label": "Add", "focus": [1, 2], "note": "A new target in `databricks.yml`, and a third task that only stage gets, through a merged override."},
           {"label": "Ship", "focus": [3], "note": "Validate and deploy both targets from the workspace, then run both jobs."},
           {"label": "Prove", "focus": [4], "note": "Each run wrote one line into `ad_lab_runs` of its own schema."}]}
```

Open the folder `multi_env_lab` next to this notebook in a second tab. You edit two files there: `databricks.yml` and `resources/lab_health.job.yml`. The solutions are in `solution/`.

```python run
# The lab bundle, and the data of both environments
LAB = bundle_dir("multi_env_lab")
print(open(f"{LAB}/resources/lab_health.job.yml").read())
for env in ("dev", "stage"):
    n = spark.read.option("header", True).csv(HEALTH[env]).count()
    print(f"{env:6} {HEALTH[env]}: {n:,} rows")
```

Expected: the job file, then `dev ... 7,500 rows` and `stage ... 35,000 rows`.

```docs
Bundle configuration | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
```

## 🔧 Task 1: no environment in the job

In `resources/lab_health.job.yml`, the job parameters `schema` and `raw_path` hardcode dev. Replace them with the bundle variables that already exist in `databricks.yml`. Save, then run the check.

```python run
# Check Task 1: the job file uses variables, not ad_dev
import yaml
job = yaml.safe_load(open(f"{LAB}/resources/lab_health.job.yml"))["resources"]["jobs"]["lab_health_job"]
params = {p["name"]: p["default"] for p in job["parameters"]}
ok = params.get("schema") == "${var.schema}" and params.get("raw_path") == "${var.raw_path}"
print("✅ no hardcoded environment" if ok else f"❌ schema={params.get('schema')!r}, raw_path={params.get('raw_path')!r}")
```

```python solution
# resources/lab_health.job.yml, the two parameters:
#         - name: schema
#           default: ${var.schema}
#         - name: raw_path
#           default: ${var.raw_path}
# Or copy the solution file over yours:
import shutil
shutil.copy(f"{LAB}/solution/solution_lab_health.job.yml", f"{LAB}/resources/lab_health.job.yml")
```

```docs
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🎯 Task 2: the stage target

In `databricks.yml`, under `targets:`, add **stage**:

- no `mode`; `presets`: `name_prefix: "[stage] "`, `trigger_pause_status: PAUSED`, `tags: {env: stage}`
- `workspace.root_path: /Workspace/Users/${workspace.current_user.userName}/.bundle/${bundle.name}/${bundle.target}`
- `variables: {schema: ad_stage}`

Then run the check. It also writes your catalog into the stage overrides file, which the setup could not do: stage did not exist yet.

```python run
# Check Task 2, and write {"catalog": CATALOG} for the new target
cfg = yaml.safe_load(open(f"{LAB}/databricks.yml"))
st = (cfg.get("targets") or {}).get("stage") or {}
pre = st.get("presets") or {}
checks = {"no mode": "mode" not in st,
          "name_prefix": pre.get("name_prefix") == "[stage] ",
          "paused": pre.get("trigger_pause_status") == "PAUSED",
          "tag env=stage": (pre.get("tags") or {}).get("env") == "stage",
          "schema ad_stage": (st.get("variables") or {}).get("schema") == "ad_stage",
          "root_path": "${bundle.target}" in str((st.get("workspace") or {}).get("root_path"))}
for k, v in checks.items():
    print("✅" if v else "❌", k)
if st:
    print("overrides:", write_bundle_overrides("multi_env_lab", "stage", catalog=CATALOG))
```

```python solution
# databricks.yml, under targets: (next to dev)
#   stage:
#     presets:
#       name_prefix: "[stage] "
#       trigger_pause_status: PAUSED
#       tags:
#         env: stage
#     workspace:
#       root_path: /Workspace/Users/${workspace.current_user.userName}/.bundle/${bundle.name}/${bundle.target}
#     variables:
#       schema: ad_stage
# solution/solution_databricks.yml has this AND Task 3. To take both:
# import shutil; shutil.copy(f"{LAB}/solution/solution_databricks.yml", f"{LAB}/databricks.yml")
```

> 🎯 **Exam tip:** a target without `mode` gets **no** automatic prefix and **no** paused schedules. If stage must not fire, say so: `trigger_pause_status: PAUSED`, or `mode: development`.

```docs
Custom presets | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## ➕ Task 3: a task only stage gets

Stage data has 35,000 rows, so a stage run that produces fewer is reading the wrong files. Inside the **stage** target, add a `resources:` block for the job key `lab_health_job` with one task:

- `task_key: check_rows`, `depends_on: [{task_key: silver}]`
- `notebook_task.notebook_path`: the notebook `src/lab_check_rows.py`, **relative to `databricks.yml`**
- `base_parameters: {min_rows: "30000"}`

```python run
# Check Task 3: the merged stage job has three tasks, dev keeps two
job = yaml.safe_load(open(f"{LAB}/resources/lab_health.job.yml"))["resources"]["jobs"]["lab_health_job"]
cfg = yaml.safe_load(open(f"{LAB}/databricks.yml"))
over = (((cfg["targets"].get("stage") or {}).get("resources") or {}).get("jobs") or {}).get("lab_health_job") or {}
extra = {t["task_key"]: t for t in over.get("tasks", [])}
cr = extra.get("check_rows", {})
path = (cr.get("notebook_task") or {}).get("notebook_path", "")
print("stage tasks:", [t["task_key"] for t in job["tasks"]] + [k for k in extra if k not in ("bronze", "silver")])
print("✅ check_rows after silver" if {"task_key": "silver"} in cr.get("depends_on", []) else "❌ depends_on silver")
print("✅ path" if path in ("./src/lab_check_rows.py", "src/lab_check_rows.py") else f"❌ path {path!r}: relative to databricks.yml")
print("✅ min_rows" if str((cr.get("notebook_task") or {}).get("base_parameters", {}).get("min_rows")) == "30000" else "❌ min_rows")
```

```python solution
# databricks.yml, inside the stage target:
#     resources:
#       jobs:
#         lab_health_job:
#           tasks:
#             - task_key: check_rows
#               depends_on:
#                 - task_key: silver
#               notebook_task:
#                 notebook_path: ./src/lab_check_rows.py
#                 base_parameters:
#                   min_rows: "30000"
import shutil
shutil.copy(f"{LAB}/solution/solution_databricks.yml", f"{LAB}/databricks.yml")
write_bundle_overrides("multi_env_lab", "stage", catalog=CATALOG)
```

A new `task_key` **adds** a task. The same key as an existing task would **merge** into it.

```docs
Override job tasks per target | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
```

## 🚀 Task 4: validate and deploy both targets

1. In the `multi_env_lab` tab, open `databricks.yml`, click the **deployments** icon (🚀).
2. Target **dev** → **Deploy**. Read the validation dialog, confirm.
3. Target **stage** → **Deploy**.

Terminal alternative: `databricks bundle validate -t stage`, then `databricks bundle deploy -t dev` and `-t stage`. Then check what was created:

```python todo
# TODO: list YOUR jobs whose name contains "ad_lab_health_" (w.jobs.list(), creator_user_name == ME)
#       and print for each: name, the schema parameter, and the task keys (w.jobs.get(job_id).settings)
```

```python solution
LAB_JOBS = {}
for j in w.jobs.list():
    n = (j.settings.name if j.settings else "") or ""
    if "ad_lab_health_" in n and j.creator_user_name == ME:
        s = w.jobs.get(j.job_id).settings
        env = "dev" if n.startswith("[dev ") else "stage" if n.startswith("[stage] ") else "?"
        LAB_JOBS[env] = j.job_id
        schema = {p.name: p.default for p in s.parameters}["schema"]
        print(f"{env:6} {n:40} schema={schema:9} tasks={[t.task_key for t in s.tasks]}")
# dev    [dev you] ad_lab_health_you        schema=ad_dev    tasks=['bronze', 'silver']
# stage  [stage] ad_lab_health_you          schema=ad_stage  tasks=['bronze', 'silver', 'check_rows']
```

```docs
Deploy bundles from the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-deploy
```

## ▶️ Task 5: run both

**Predict first:** if you had skipped Task 1, which task of the stage run would fail, and why?

```python run
# Run dev and stage (uses LAB_JOBS from Task 4's solution, or finds the jobs again)
try:
    LAB_JOBS
except NameError:
    LAB_JOBS = {("dev" if j.settings.name.startswith("[dev ") else "stage"): j.job_id for j in w.jobs.list()
                if j.settings and "ad_lab_health_" in (j.settings.name or "") and j.creator_user_name == ME}
for env in ("dev", "stage"):
    run_job(LAB_JOBS[env]) if env in LAB_JOBS else print(f"no {env} job: deploy the {env} target first")
```

Expected: both `SUCCESS`; stage lists three tasks. The answer to the question: **check_rows**. Without Task 1 the stage job reads and writes `ad_dev`, so silver has 7,500 rows, fewer than 30,000.

```docs
Run a bundle job | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## 🧾 Task 6: prove it

One query over both run logs. Each line must show its own schema, its own raw folder and its own row count.

```python todo
# TODO: one DataFrame with the ad_lab_runs rows of ad_dev and ad_stage (CATALOG, SCHEMAS from the setup),
#       latest first: spark.sql(f"SELECT ... FROM `{CATALOG}`.`{SCHEMAS['dev']}`.ad_lab_runs UNION ALL ...")
```

```python solution
display(spark.sql(f"""
    SELECT * FROM `{CATALOG}`.`{SCHEMAS['dev']}`.ad_lab_runs
    UNION ALL
    SELECT * FROM `{CATALOG}`.`{SCHEMAS['stage']}`.ad_lab_runs
    ORDER BY run_ts DESC"""))
# dev   ad_dev   /Volumes/<catalog>/ad_dev/health    7500
# stage ad_stage /Volumes/<catalog>/ad_stage/health  35000
```

If a line of `stage` shows `ad_dev` or 7,500 rows, Task 1 was not deployed: deploy stage again and rerun it.

## 🧹 Clean up

Destroy both targets: in a terminal `databricks bundle destroy -t dev --auto-approve` and `-t stage`. Without a terminal, the cell below deletes the jobs and the tables.

```python run
# Uncomment to delete the lab jobs and tables
# for jid in LAB_JOBS.values(): w.jobs.delete(jid)
# for env in ("dev", "stage"):
#     for t in ("ad_lab_health_bronze", "ad_lab_health_silver", "ad_lab_runs"):
#         spark.sql(f"DROP TABLE IF EXISTS `{CATALOG}`.`{SCHEMAS[env]}`.{t}")
print("uncomment the lines above to clean up")
```

## 🧭 Cheat sheet

| Step | What you wrote |
|---|---|
| No environment in the job | `default: ${var.schema}`, `default: ${var.raw_path}` |
| New environment | `targets.stage` with `variables`, `presets`, `workspace.root_path` |
| Stage-only task | `targets.stage.resources.jobs.lab_health_job.tasks: [{task_key: check_rows, …}]` |
| Paths in an override | relative to the file they are written in |
| Proof | one run-log row per schema, with the expected row count |
