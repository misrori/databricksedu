---
title: "Demo: one bundle, three environments"
summary: Deploy the multi_env_bundle to dev and stage from the workspace, compare what each target created (names, schema, schedule, tags, performance mode), run both jobs and prove from the run log that each wrote to its own schema. Read the prod target (production mode, permissions, merged overrides) without deploying it, and predict the merged prod job yourself.
icon: 🌍
level: Advanced
minutes: 40
group: Multiple environments
kind: demo
tags: [Declarative Automation Bundles, Targets, Deployment modes, Presets, Overrides]
---
# Demo: one bundle, three environments

> In the simple bundle every value pointed at dev. A real project runs the **same code** in dev, stage and prod, each with its own data. Here you deploy one bundle twice, change nothing in the code, and get two different jobs that write to two different schemas.

**The one idea to remember:** the job is written **once**. A target changes only three things: **variables** (which schema, which folder), **how** it is deployed (`mode` or `presets`) and a few **merged overrides** (keyed by job key and `task_key`).

## 🗺️ The plan

```viz flow
{"title": "multi_env_bundle: one job, three targets",
 "nodes": [{"icon": "📄", "title": "health_job.job.yml", "sub": "written once", "color": "navy"},
           {"icon": "🧪", "title": "dev", "sub": "mode: development · ad_dev", "color": "teal"},
           {"icon": "🎭", "title": "stage", "sub": "presets · ad_stage", "color": "amber"},
           {"icon": "🏭", "title": "prod", "sub": "mode: production · ad_prod", "color": "green"}],
 "edges": ["-t dev", "-t stage", "-t prod"],
 "steps": [{"label": "Write once", "focus": [0], "note": "The job names no schema and no environment. It uses `${var.schema}`, `${var.raw_path}` and `${bundle.target}`."},
           {"label": "dev", "focus": [0, 1], "note": "Your private copy: `[dev you]` prefix, schedule paused, reads 7,500 rows from `ad_dev`."},
           {"label": "stage", "focus": [0, 2], "note": "No mode. Presets add `[stage] `, pause the schedule and tag `env: stage`. Reads 35,000 rows from `ad_stage`."},
           {"label": "prod", "focus": [0, 3], "note": "Production mode, schedule running, retries and an alert merged in. Display-only in this course: CI deploys it in lesson 080."}]}
```

You deploy **dev** and **stage** from the workspace, run both, and compare. Prod you only read: deploying it starts a real daily schedule.

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
Bundle configuration: targets | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
```

## 📁 The bundle files

```viz tree
{"root": {"icon": "📦", "label": "multi_env_bundle/", "sub": "bundle ad_multi_env", "color": "navy",
  "children": [{"icon": "📄", "label": "databricks.yml", "sub": "variables + 3 targets + prod overrides", "color": "purple"},
               {"icon": "📁", "label": "resources/", "color": "blue", "children": [
                 {"icon": "🗓️", "label": "health_job.job.yml", "sub": "job key health_job, tasks bronze + silver", "color": "blue"}]},
               {"icon": "📁", "label": "src/", "color": "green", "children": [
                 {"icon": "🐍", "label": "bronze.py", "sub": "COPY INTO: loads only new files", "color": "bronze"},
                 {"icon": "🐍", "label": "silver.py", "sub": "typed table + a line in ad_menv_runs", "color": "silver"}]},
               {"icon": "🔒", "label": ".databricks/bundle/<target>/", "sub": "variable-overrides.json: your catalog", "color": "gray"}]}}
```

The Classroom Setup wrote your catalog into the overrides file of every target. Read the bundle from here:

```python run
# What does each target set? (the setup's resolve_vars models the CLI lookup)
import yaml
MENV = bundle_dir("multi_env_bundle")
cfg = yaml.safe_load(open(f"{MENV}/databricks.yml"))
for t, tc in cfg["targets"].items():
    tc = tc or {}
    how = tc.get("mode") or (f"presets {tc['presets']}" if tc.get("presets") else "-")
    vals = {k: v for k, (src, v) in resolve_vars("multi_env_bundle", t).items() if k in ("catalog", "schema")}
    print(f"{t:6} {how:68} {vals}  overrides: {list((tc.get('resources') or {}).get('jobs', {}))}")
```

Expected: `dev development {'catalog': '<yours>', 'schema': 'ad_dev'}`, `stage presets {...} ... 'ad_stage'`, `prod production ... 'ad_prod'  overrides: ['health_job']`.

## 🧩 How a target changes the job

```viz code
title: multi_env_bundle/databricks.yml (targets, shortened)
lang: yaml
---
targets:
  dev:
    mode: development
    default: true
    variables: {schema: ad_dev}
  stage:
    presets: {name_prefix: "[stage] ", trigger_pause_status: PAUSED, tags: {env: stage}}
    variables: {schema: ad_stage}
  prod:
    mode: production
    variables: {schema: ad_prod}
    resources:
      jobs:
        health_job: {performance_target: PERFORMANCE_OPTIMIZED, tasks: [{task_key: silver, max_retries: 2}]}
---
2-5 | dev | Development mode does the rest: prefix, paused schedule, your home folder.
6-8 | stage | No mode, so nothing is automatic. Presets give a prefix, pause triggers and add a tag to every resource.
9-11 | prod | Only the schema changes. `raw_path` follows, because its default is `/Volumes/${var.catalog}/${var.schema}/health`.
12-14 | merged override | Same job key, same `task_key`: the fields are **merged** into the job of `resources/`. A new `task_key` would **add** a task.
```

The real file also sets `workspace.root_path` for stage and prod, prod `permissions`, an email on failure, and a commented `run_as`.

```sim bundles-storyboard#targets
title: Merge a target into the resources
height: 680
caption: Pick a target and watch its variables and overrides merge into the job, key by key.
```

```docs
Override settings per target | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## ⚖️ Mode or presets: what each target gets

```viz table
{"title": "One job definition, deployed three times", "columns": ["setting", "dev", "stage", "prod"],
 "rows": [["name", "[dev anna] ad_menv_health_anna", "[stage] ad_menv_health_anna", "ad_menv_health_anna"],
          ["schema / rows read", "ad_dev · 7,500", "ad_stage · 35,000", "ad_prod · 3 × 10,000"],
          ["06:00 schedule", "PAUSED (mode)", "PAUSED (preset)", "UNPAUSED"],
          ["tags", "course, dev", "course, env: stage", "course"],
          ["performance / retries", "STANDARD · 0", "STANDARD · 0", "PERFORMANCE_OPTIMIZED · 2"],
          ["files in", "~/.bundle/ad_multi_env/dev", "~/.bundle/…/stage", "~/.bundle/…/prod"]],
 "steps": [{"label": "Names", "note": "Development mode adds `[dev <short name>]`, the preset adds `[stage] `. Prod keeps the plain name. The `_anna` comes from `${workspace.current_user.short_name}` in the job name.", "hl": [0]},
           {"label": "Data", "note": "Only `${var.schema}` differs. The code is the same file in all three.", "hl": [1]},
           {"label": "Schedule", "note": "The job file has a schedule without `pause_status`. Mode and preset pause it; prod leaves it as written, so it runs.", "hl": [2]},
           {"label": "Overrides", "note": "Prod's merged override sets the performance mode and the silver task's retries.", "hl": [4]}]}
```

> 🎯 **Exam tip:** settings written on a resource beat presets, and presets beat the mode's defaults. A schedule with `pause_status: UNPAUSED` in the job file stays unpaused even in a target with `trigger_pause_status: PAUSED`.

```sim bundles-storyboard#modes
title: Development vs production mode
height: 640
caption: Switch the mode and see what changes: name, schedule, concurrency, lock, pipeline development flag, checks.
```

```docs
Custom presets | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
Serverless jobs: performance mode | https://docs.databricks.com/aws/en/jobs/run-serverless-jobs
```

## 🔍 See the merged result before you deploy

`bundle validate` prints a summary. With `-o json` it prints the **whole merged configuration**, every `${...}` resolved. That is the fastest way to check an override.

```bash
cd multi_env_bundle
databricks bundle validate -t stage
databricks bundle validate -t prod -o json | jq '.resources.jobs.health_job | {name, performance_target, schedule, tasks: [.tasks[] | {task_key, max_retries}]}'
```

What the second command prints (shortened):

```json
{"name": "ad_menv_health_anna",
 "performance_target": "PERFORMANCE_OPTIMIZED",
 "schedule": {"quartz_cron_expression": "0 0 6 * * ?", "timezone_id": "UTC"},
 "tasks": [{"task_key": "bronze", "max_retries": null}, {"task_key": "silver", "max_retries": 2}]}
```

In the workspace, the **Deploy** button runs the same validation first and shows its result in a dialog.

```docs
bundle validate | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## 🚀 Deploy dev and stage

From the workspace (no laptop needed):

1. Open the `multi_env_bundle` folder next to this notebook and open `databricks.yml`.
2. Click the **deployments** icon (🚀). In the **Deployments** pane, pick target **dev**, click **Deploy**, confirm.
3. Pick target **stage**, **Deploy** again. Watch **Project output**; the job appears under **Bundle resources**.

From a terminal: `databricks bundle deploy -t dev`, then `-t stage` (add `--var="catalog=<yours>"` on a laptop). Then compare the two jobs:

```python run
# The two (or three) deployed copies of health_job, side by side
def menv_jobs(word="ad_menv_health_"):
    out = {}
    for j in w.jobs.list():
        n = (j.settings.name if j.settings else "") or ""
        if word in n and j.creator_user_name == ME:
            env = "dev" if n.startswith("[dev ") else "stage" if n.startswith("[stage] ") else "prod"
            out[env] = j.job_id
    return out

JOBS = menv_jobs()
rows = []
for env, jid in sorted(JOBS.items()):
    s = w.jobs.get(jid).settings
    p = {x.name: x.default for x in (s.parameters or [])}
    silver = next(t for t in s.tasks if t.task_key == "silver")
    rows.append((env, s.name, p.get("schema"), p.get("raw_path"),
                 s.schedule.pause_status.value if s.schedule and s.schedule.pause_status else "-",
                 str(s.tags), getattr(getattr(s, "performance_target", None), "value", "-"), silver.max_retries or 0))
display(spark.createDataFrame(rows, "target string, name string, schema string, raw_path string, "
                                    "schedule string, tags string, performance string, silver_retries int"))
```

Expected: two rows. dev: `[dev …] ad_menv_health_…`, `ad_dev`, `/Volumes/<catalog>/ad_dev/health`, `PAUSED`, tags with `dev`. stage: `[stage] …`, `ad_stage`, `PAUSED`, tags with `env: stage`. Both `STANDARD`, 0 retries.

```docs
Deploy bundles from the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-deploy
```

## ▶️ Run both and prove where they wrote

Each run appends one line to `ad_menv_runs` **in its own schema**. Serverless start-up included, each run takes one to three minutes.

```python run
# Run dev, then stage, and wait for both
for env in ("dev", "stage"):
    if env in JOBS:
        run_job(JOBS[env])
    else:
        print(f"no {env} job yet: deploy the {env} target first")
```

```python run
# The proof: one run log per schema, with that environment's row counts
for env in ("dev", "stage"):
    t = f"`{CATALOG}`.`{SCHEMAS[env]}`.ad_menv_runs"
    if spark.catalog.tableExists(t.replace("`", "")):
        display(spark.sql(f"SELECT target, schema_name, bronze_rows, silver_rows, files, run_ts FROM {t} ORDER BY run_ts DESC LIMIT 3"))
    else:
        print(f"{t}: no run yet")
```

Expected: `dev, ad_dev, 7500, 7500, 1` and `stage, ad_stage, 35000, 35000, 1`. Run dev **again** with the first cell: a new line, still **7500**. `COPY INTO` remembers loaded files, so a rerun loads nothing twice.

```docs
COPY INTO | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/
```

## 🏭 Prod: read it, do not deploy it

Production mode **refuses** some things and **checks** others:

- No `[dev]` prefix, schedules run as written, the deployment lock is on, pipelines must not be in development mode.
- Without a service principal it checks that `run_as` / `permissions` are set and that no path points at a single user's copy by accident. Here `permissions` gives you `CAN_MANAGE`, and `root_path` is set explicitly.
- `--cluster-id` overrides are not allowed. In the workspace, deployed resources cannot be edited in the UI.

In a team, CI deploys prod **as a service principal**: uncomment `run_as`, and the job runs as that principal, not as the person who merged. Lesson 080 does it with GitHub Actions. If you deploy prod here anyway, run it once, then destroy it: the 06:00 schedule would run every day. `land_prod_day("2026-12-04")` adds a fourth daily file, and the next prod run loads only that one.

> 🎯 **Exam tip:** "prod jobs must not run as the engineer who deployed them" → `run_as` with a service principal in the prod target, deployed by CI. `mode: production` alone does not change the run identity.

```docs
Bundle run identity | https://docs.databricks.com/aws/en/dev-tools/bundles/run-as
Bundle permissions | https://docs.databricks.com/aws/en/dev-tools/bundles/permissions
```

## Exercise 1: predict the prod job

Without deploying, compute what prod gets: merge `targets.prod.resources.jobs.health_job` into the job of `resources/health_job.job.yml`. Top-level keys replace, `tasks` merge by `task_key`. Predict the silver task's `max_retries` and the job's `performance_target` first.

```python todo
# The job as written, and prod's override
import copy, yaml
base = yaml.safe_load(open(f"{MENV}/resources/health_job.job.yml"))["resources"]["jobs"]["health_job"]
over = cfg["targets"]["prod"]["resources"]["jobs"]["health_job"]

# TODO: merged = merge(base, over): copy base; for every key in over: tasks merge by task_key,
#       mappings merge, anything else replaces. Print performance_target and each task's max_retries.
```

```python solution
def merge(base, over):
    out = copy.deepcopy(base)
    for k, v in over.items():
        if k == "tasks":
            by_key = {t["task_key"]: t for t in out.get("tasks", [])}
            for t in v:
                by_key[t["task_key"]] = {**by_key.get(t["task_key"], {}), **t}   # same key: merge, new key: add
            out["tasks"] = list(by_key.values())
        elif isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = merge(out[k], v)
        else:
            out[k] = v
    return out

merged = merge(base, over)
print("performance_target:", merged["performance_target"])            # PERFORMANCE_OPTIMIZED
print("email on failure  :", merged["email_notifications"])            # ${var.notify}, resolved at deploy
for t in merged["tasks"]:
    print(f"  {t['task_key']:7} max_retries={t.get('max_retries', 0)}")   # bronze 0, silver 2
```

## ⚠️ Common mistakes

- ❌ A schema or path typed into the job file (`ad_dev`): every target then writes to dev. Use `${var.schema}`.
- ❌ A new `task_key` in an override when you meant to change a task: it **adds** a task instead.
- ❌ Expecting a target without `mode` to pause schedules: only `mode: development` or the `trigger_pause_status` preset do that.
- ❌ Deploying prod as yourself "just to try": a production schedule starts running.
- ✅ `bundle validate -t <target> -o json` before every deploy you are unsure about.

```python run
# Clean-up of this demo. In a terminal: databricks bundle destroy -t dev --auto-approve (and -t stage)
# Without a terminal, uncomment to delete the jobs (the next deploy creates them again):
# for env, jid in menv_jobs().items(): w.jobs.delete(jid)
# for env in ("dev", "stage", "prod"):
#     for t in ("ad_menv_health_bronze", "ad_menv_health_silver", "ad_menv_runs"):
#         spark.sql(f"DROP TABLE IF EXISTS `{CATALOG}`.`{SCHEMAS[env]}`.{t}")
print("uncomment the lines above to clean up")
```

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| A different schema per environment | `variables: {schema: ad_stage}` in the target, `${var.schema}` in the job |
| Private copies, paused schedules | `mode: development` |
| Shared copy without a mode | `presets: {name_prefix, trigger_pause_status, tags}` |
| Change one task in one target | `targets.<t>.resources.jobs.<key>.tasks: [{task_key: same, …}]` |
| See the final result | `databricks bundle validate -t prod -o json` |
| Real prod | `mode: production` + `permissions` + `run_as` (service principal), deployed by CI |
