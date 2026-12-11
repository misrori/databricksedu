---
title: "Inside databricks.yml: jobs, pipelines, variables and target overrides"
summary: Read and write the configuration of a Declarative Automation Bundle. Learn every top-level mapping, describe a job and a pipeline as YAML, get the YAML of a job you already have, and follow how variables and target overrides produce a different final configuration for dev, stage and prod.
icon: 🧾
level: Intermediate
minutes: 20
group: Orchestration and DevOps
tags: [Bundles, databricks.yml, YAML, Variables, Targets, Lakeflow Jobs, Declarative Pipelines]
---
# Inside databricks.yml: jobs, pipelines, variables and target overrides

> A bundle is a folder with a `databricks.yml`. That one file (and the files it includes) says what to deploy, where, and with which values. Once you can read it line by line, every deploy result stops being a surprise.

**The one idea to remember:** a resource in YAML **is** the API payload of that job or pipeline. Variables fill in the values, the chosen **target** merges its overrides on top, and `databricks bundle validate -t <target> -o json` shows you the final result before anything is deployed.

## 🗺️ The top-level mappings

```viz tree
{"title": "What can sit at the top of databricks.yml",
 "root": {"icon": "📄", "label": "databricks.yml", "color": "navy", "children": [
   {"icon": "🏷️", "label": "bundle", "sub": "name (required), git, deployment, cluster_id", "color": "purple"},
   {"icon": "🧩", "label": "include", "sub": "more YAML files: resources/*.yml", "color": "purple"},
   {"icon": "🔤", "label": "variables", "sub": "name: default, description, lookup, type", "color": "teal"},
   {"icon": "🏗️", "label": "resources", "sub": "jobs, pipelines, schemas, volumes, dashboards, apps…", "color": "blue"},
   {"icon": "🎯", "label": "targets", "sub": "dev / stage / prod: mode, workspace, variables, resources", "color": "amber"},
   {"icon": "🏢", "label": "workspace", "sub": "host, root_path, profile", "color": "gray"},
   {"icon": "🔐", "label": "permissions · run_as", "sub": "who may see / runs the resources", "color": "red"},
   {"icon": "🎛️", "label": "presets · sync · artifacts · scripts", "sub": "name prefix and tags, extra files, wheels, hooks", "color": "green"}
 ]}}
```

Everything except `bundle` is optional. Most top-level mappings can be repeated inside a target, where they override the top-level value for that target only. `environments` is the old name of `targets`; do not use it.

```sim bundles-storyboard#anatomy
title: Anatomy of databricks.yml
height: 680
caption: Click a mapping in the tree to see what it does, what it accepts and an example.
```

```docs
Bundle configuration | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
Configuration reference | https://docs.databricks.com/aws/en/dev-tools/bundles/reference
```

## 📄 A complete databricks.yml

A small clinic project: one pipeline, one job that runs it, three targets. The resources live in separate files (next sections).

```yaml
bundle:
  name: clinic_etl                       # used in paths: .bundle/clinic_etl/<target>

include:
  - resources/*.yml                      # the job and the pipeline

variables:
  catalog:
    description: Catalog to write to
    default: main
  schema:
    description: Schema to write to
    default: ad_dev
  notify:
    description: Who hears about failures
    default: ann.smith@example.com
  warehouse_id:
    description: SQL warehouse for the report task
    lookup:
      warehouse: Serverless Starter Warehouse   # resolved to its id at deploy time

targets:
  dev:
    mode: development                    # [dev <you>] prefix, schedules paused
    default: true                        # used when you leave out -t
    workspace:
      host: https://dbc-a1b2c3d4-e5f6.cloud.databricks.com
  stage:
    mode: development
    workspace:
      host: https://dbc-a1b2c3d4-e5f6.cloud.databricks.com
    variables:
      schema: ad_stage
  prod:
    mode: production
    workspace:
      host: https://dbc-a1b2c3d4-e5f6.cloud.databricks.com
      root_path: /Workspace/Shared/.bundle/${bundle.name}/${bundle.target}
    variables:
      schema: ad_prod
    run_as:
      service_principal_name: 6f1c2a9e-0000-0000-0000-000000000000
    permissions:
      - group_name: data-engineers
        level: CAN_VIEW
    resources:                           # merged into the top-level resources, for prod only
      jobs:
        clinic_daily:
          schedule:
            pause_status: UNPAUSED
```

```docs
Bundle configuration | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🗓️ A job resource

The key under `jobs:` (`clinic_daily`) is the **resource key**: it is how the bundle, `bundle run` and substitutions refer to the job. `name` is only the display name.

```viz code
title: resources/clinic.job.yml
lang: yaml
---
resources:
  jobs:
    clinic_daily:
      name: clinic-daily-${bundle.target}
      schedule: {quartz_cron_expression: "0 0 6 * * ?", timezone_id: Europe/Budapest, pause_status: PAUSED}
      email_notifications: {on_failure: ["${var.notify}"]}
      parameters:
        - {name: schema, default: "${var.schema}"}
      tasks:
        - task_key: refresh
          pipeline_task: {pipeline_id: "${resources.pipelines.clinic_pipeline.id}"}
        - task_key: report
          depends_on: [{task_key: refresh}]
          notebook_task: {notebook_path: ../src/report.py}
---
3 | resource key | Stable id inside the bundle. Rename it and the bundle deletes the old job and creates a new one.
4 | name | Display name. With a substitution, each target gets its own name.
5 | schedule | A cron schedule. `trigger:` instead starts on `periodic`, `file_arrival` or `table_update`.
6 | notifications | `on_start`, `on_success`, `on_failure`: lists of addresses.
7-8 | job parameters | Every task sees `{{job.parameters.schema}}`. Values that change per run belong here.
10-11 | pipeline task | Runs the pipeline of the same bundle. The id is known only after deploy, so the bundle fills it in.
12-14 | notebook task | `depends_on` sets the order. The path is relative to this YAML file.
```

No `job_clusters` and no `existing_cluster_id`: the tasks run on **serverless** compute. For Python script or wheel tasks on serverless, add `environments:` (`environment_key: default`, `spec: {environment_version: "4", dependencies: [...]}`) and `environment_key: default` on the task. For classic compute, define `job_clusters:` with a `job_cluster_key` and point tasks at it.

```docs
Bundle resources | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
Jobs API: create (every field) | https://docs.databricks.com/api/workspace/jobs/create
```

## 🌊 A pipeline resource

```viz code
title: resources/clinic.pipeline.yml
lang: yaml
---
resources:
  pipelines:
    clinic_pipeline:
      name: clinic-pipeline-${bundle.target}
      catalog: ${var.catalog}
      schema: ${var.schema}
      serverless: true
      root_path: ../src/pipeline
      libraries:
        - glob:
            include: ../src/pipeline/transformations/**
      configuration:
        raw_path: /Volumes/${var.catalog}/${var.schema}/health
---
3 | resource key | Referenced from the job as `${resources.pipelines.clinic_pipeline.id}`.
5-6 | where tables go | Default catalog and schema of the pipeline. `schema` replaces the older `target` key.
7 | serverless | No cluster block needed. Set `false` and add `clusters:` for classic compute.
8 | root_path | The pipeline's source folder in the workspace, for the editor and for imports.
9-11 | libraries | Which source files belong to the pipeline. A `glob` picks up every file in the folder.
12-13 | configuration | Key/value settings the code reads with `spark.conf.get("raw_path")`.
```

In development mode the bundle also sets `development: true` on the pipeline; production mode checks that it is not set.

```docs
Bundle resources | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
Bundle configuration examples | https://docs.databricks.com/aws/en/dev-tools/bundles/examples
```

## 🔁 From YAML to the API payload

The body of a job resource has the same fields as a `POST /api/2.2/jobs/create` request, written in YAML. On deploy the CLI:

```viz flow
{"title": "What deploy does with a resource",
 "nodes": [{"icon": "🧾", "title": "YAML", "sub": "resources/*.yml", "color": "purple"},
           {"icon": "🔤", "title": "Resolve", "sub": "variables, target overrides", "color": "teal"},
           {"icon": "📁", "title": "Upload", "sub": ".bundle/<name>/<target>/files", "color": "blue"},
           {"icon": "📨", "title": "API call", "sub": "create or update (reset)", "color": "navy"},
           {"icon": "🗃️", "title": "State", "sub": "key → id", "color": "amber"}],
 "edges": ["merge", "sync", "JSON", "remember"],
 "steps": [
  {"label": "Read", "focus": [0], "note": "Every file from `include` is merged into one configuration."},
  {"label": "Resolve", "focus": [1], "note": "`${var.*}`, `${bundle.*}`, `${workspace.*}` and lookups are filled in; the target's mappings are merged on top."},
  {"label": "Upload", "focus": [2], "note": "Source files go to `${workspace.file_path}`. Relative paths such as `../src/report.py` become workspace paths such as `/Workspace/Users/<you>/.bundle/clinic_etl/dev/files/src/report`."},
  {"label": "Call", "focus": [3], "note": "A new key → `jobs/create` or `pipelines` create. A known key → update. Now `${resources.pipelines.clinic_pipeline.id}` has a value."},
  {"label": "Remember", "focus": [4], "note": "The state file in `.bundle/.../state` maps each resource key to its id. A key you delete from the YAML is deleted from the workspace on the next deploy."}
 ]}
```

```sim bundles-storyboard#resources
title: YAML to job
height: 680
caption: Edit a job in YAML, watch the API payload and the created job change. Then generate YAML from an existing job.
```

```docs
Bundle deployment | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## 🗂️ One file per resource: `include`

`databricks.yml` stays short; every job and pipeline gets its own file. `include` takes paths or glob patterns, relative to `databricks.yml`.

```viz tree
{"title": "clinic_etl/",
 "root": {"icon": "📦", "label": "clinic_etl/", "color": "navy", "children": [
   {"icon": "📄", "label": "databricks.yml", "sub": "bundle, include, variables, targets", "color": "purple"},
   {"icon": "🗂️", "label": "resources/", "sub": "include: resources/*.yml", "color": "blue", "children": [
     {"icon": "🗓️", "label": "clinic.job.yml", "sub": "resources.jobs.clinic_daily", "color": "blue"},
     {"icon": "🌊", "label": "clinic.pipeline.yml", "sub": "resources.pipelines.clinic_pipeline", "color": "blue"},
     {"icon": "🔤", "label": "variables.yml", "sub": "optional: variables in their own file", "color": "teal"}]},
   {"icon": "🐍", "label": "src/", "sub": "report.py, pipeline/transformations/", "color": "green"},
   {"icon": "🙈", "label": ".databricks/", "sub": "local cache, never commit", "color": "gray"}
 ]}}
```

⚠️ Paths inside a resource file (`notebook_path`, `libraries`, `root_path`) are relative to **that file**, not to `databricks.yml`. That is why the examples start with `../src/`.

```docs
Bundle configuration: include | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
```

## 🧲 Get the YAML of a job you already have

Nobody writes a 40-task job from scratch. Build or open it in the UI, then take its YAML:

- **Job, in the UI**: **Jobs & Pipelines** → the job → ⋮ next to **Run now** → **View as code** → **YAML** → **Copy**. (**Edit as YAML** edits the job in place.)
- **Pipeline, in the UI**: the pipeline → ⋮ → **View settings YAML** → copy.
- **With the CLI**, from inside the bundle folder: it writes the YAML and downloads the notebooks and files.

```bash
databricks bundle generate job --existing-job-id 123456789 --key clinic_daily
databricks bundle generate pipeline --existing-pipeline-id 0a1b2c3d-4e5f-6789-abcd-ef0123456789 --key clinic_pipeline
# -> resources/clinic_daily.job.yml, resources/clinic_pipeline.pipeline.yml, src/...

databricks bundle deployment bind clinic_daily 123456789 -t dev   # manage THIS job from now on
databricks bundle deploy -t dev                                     # updates it instead of creating a copy
# databricks bundle deployment unbind clinic_daily -t dev            # let it go again
```

Without `bind`, the first deploy creates a **second** job next to the old one. `--bind` on `generate` does both steps at once.

> 🎯 **Exam tip:** `generate` only writes files; `deployment bind` links a resource key to an existing workspace object so the next deploy updates it. Bind once per target.

```docs
Migrate existing resources to a bundle | https://docs.databricks.com/aws/en/dev-tools/bundles/migrate-resources
View jobs as code | https://docs.databricks.com/aws/en/jobs/automate#view-code
```

## 🔤 Variables: where does the value come from?

A variable gets its value from the **first** source that has one. Here: `schema` for `-t prod`, with every source filled in.

```viz table
{"title": "${var.schema} with -t prod", "columns": ["#", "source", "value"],
 "rows": [[1, "--var=\"schema=hotfix\"", "hotfix"],
          [2, "BUNDLE_VAR_schema=from_env", "from_env"],
          [3, ".databricks/bundle/prod/variable-overrides.json", "from_file"],
          [4, "targets.prod.variables.schema", "ad_prod"],
          [5, "variables.schema.default", "ad_dev"]],
 "steps": [
  {"label": "Only a default", "note": "With nothing else set, every target gets `ad_dev`.", "hl": [4]},
  {"label": "Target value", "note": "`targets.prod.variables` wins over the default, for prod only.", "hl": [3]},
  {"label": "Overrides file", "note": "A local JSON file per target, handy for complex values. Not in Git.", "hl": [2]},
  {"label": "Environment", "note": "CI sets `BUNDLE_VAR_schema`: it beats everything in the YAML.", "hl": [1]},
  {"label": "Flag", "note": "`--var=\"schema=hotfix\"` on the command line wins over all.", "hl": [0]}
 ]}
```

A `lookup` turns a **name** into an **id** at deploy time (warehouse, cluster, cluster_policy, job, pipeline, service_principal, alert, dashboard, instance_pool, metastore, notification_destination, query). `type: complex` lets a variable hold a whole mapping, such as a cluster spec. Built-ins need no declaration: `${bundle.name}`, `${bundle.target}`, `${workspace.current_user.userName}`, `${workspace.current_user.short_name}`, `${workspace.file_path}`, `${resources.jobs.<key>.id}`.

```sim bundles-storyboard#variables
title: Variable resolver
height: 660
caption: Set a value at each level and pick a target. See which one wins and the resolved YAML.
```

```docs
Bundle variables and substitutions | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🎯 Target overrides are merged, not replaced

A target's `resources:` is **merged** into the top-level resources. Lists of tasks are matched by `task_key` (job clusters by `job_cluster_key`, pipeline clusters by `label`); a field set in both places takes the target's value; everything else is kept.

```viz code
title: clinic_daily, top level + targets.prod = what prod gets
lang: yaml
---
# top level (resources/clinic.job.yml)
schedule: {quartz_cron_expression: "0 0 6 * * ?", pause_status: PAUSED}
tasks:
  - {task_key: refresh, pipeline_task: {...}}
  - {task_key: report, notebook_task: {...}, timeout_seconds: 600}
# targets.prod.resources.jobs.clinic_daily
schedule: {pause_status: UNPAUSED}
tasks:
  - {task_key: report, timeout_seconds: 1800}
# merged result for -t prod
schedule: {quartz_cron_expression: "0 0 6 * * ?", pause_status: UNPAUSED}
tasks:
  - {task_key: refresh, pipeline_task: {...}}
  - {task_key: report, notebook_task: {...}, timeout_seconds: 1800}
---
1-5 | top level | The job as every target sees it.
6-9 | override | prod sets only two fields. It does not repeat the cron, the notebook or the other task.
11 | schedule | Merged field by field: the cron is kept, `pause_status` comes from prod.
13 | untouched | `refresh` is not in the override, so it stays as it is.
14 | matched by task_key | `report` keeps its `notebook_task`; `timeout_seconds` is the target's value.
```

Development mode changes things on top: names get a `[dev <short_name>]` prefix, jobs and pipelines get a `dev` tag, schedules and triggers are paused, concurrent runs are allowed, pipelines run in development mode. `presets` (`name_prefix`, `tags`, `trigger_pause_status`, `jobs_max_concurrent_runs`, `pipelines_development`) let you set these yourself.

```sim bundles-storyboard#targets
title: Targets and overrides
height: 680
caption: Switch between dev, stage and prod and watch the merged job: name, schedule, schema and tasks.
```

```docs
Override with target settings | https://docs.databricks.com/aws/en/dev-tools/bundles/job-task-override
Deployment modes and presets | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🔬 See the final result before you deploy

`validate` resolves everything and checks it without deploying. With `-o json` it prints the merged configuration. Ask it questions with `jq`:

```bash
databricks bundle validate -t prod                                   # "Validation OK!" or the errors
databricks bundle validate -t prod -o json | jq '.variables.schema.value'
databricks bundle validate -t prod -o json \
  | jq '.resources.jobs.clinic_daily | {name, schedule, tasks: [.tasks[] | {task_key, timeout_seconds}]}'
databricks bundle validate -t dev  -o json | jq -r '.resources.jobs.clinic_daily.name'
# "[dev ann_smith] clinic-daily-dev"
BUNDLE_VAR_schema=hotfix databricks bundle validate -t prod -o json | jq -r '.variables.schema.value'
# "hotfix"
```

`${resources.pipelines.clinic_pipeline.id}` is still a literal string in the output: ids exist only after deploy. Relative paths are already rewritten to workspace paths. `databricks bundle plan -t prod` goes one step further and lists what a deploy would create, update or delete.

```docs
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
Bundle variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## Exercise 1: who wins?

Write `resolve(name, target, config, env, flags)` that returns a variable's value with the bundle's precedence (flag, `BUNDLE_VAR_` environment variable, target `variables`, `default`). Predict the four printed values before you run it.

```python todo
config = {
    "variables": {"schema": {"default": "ad_dev"}, "catalog": {"default": "main"}},
    "targets": {"dev": {}, "stage": {"variables": {"schema": "ad_stage"}}, "prod": {"variables": {"schema": "ad_prod"}}},
}

def resolve(name, target, config, env={}, flags={}):
    # TODO: flags, then env["BUNDLE_VAR_" + name], then the target's variables, then the default
    return None

print(resolve("schema", "dev", config))
print(resolve("schema", "prod", config))
print(resolve("schema", "prod", config, env={"BUNDLE_VAR_schema": "from_ci"}))
print(resolve("catalog", "stage", config, flags={"catalog": "hotfix"}))
```

```python solution
config = {
    "variables": {"schema": {"default": "ad_dev"}, "catalog": {"default": "main"}},
    "targets": {"dev": {}, "stage": {"variables": {"schema": "ad_stage"}}, "prod": {"variables": {"schema": "ad_prod"}}},
}

def resolve(name, target, config, env={}, flags={}):
    if name in flags:
        return flags[name]
    if "BUNDLE_VAR_" + name in env:
        return env["BUNDLE_VAR_" + name]
    target_vars = config["targets"].get(target, {}).get("variables", {})
    if name in target_vars:
        return target_vars[name]
    return config["variables"][name].get("default")

print(resolve("schema", "dev", config))                                         # ad_dev
print(resolve("schema", "prod", config))                                        # ad_prod
print(resolve("schema", "prod", config, env={"BUNDLE_VAR_schema": "from_ci"}))  # from_ci
print(resolve("catalog", "stage", config, flags={"catalog": "hotfix"}))         # hotfix
```

## Exercise 2: merge a target override

Write `merge_tasks(top, override)` that merges two task lists the way a target does: match by `task_key`, let the override's fields win, keep everything else, and append tasks that exist only in the override. What does prod's `report` task look like?

```python todo
top = [{"task_key": "refresh", "pipeline_task": {"pipeline_id": "${resources.pipelines.clinic_pipeline.id}"}},
       {"task_key": "report", "notebook_task": {"notebook_path": "../src/report.py"}, "timeout_seconds": 600}]
prod = [{"task_key": "report", "timeout_seconds": 1800}]

def merge_tasks(top, override):
    # TODO: return a new list, merged by task_key
    return top

for t in merge_tasks(top, prod):
    print(t)
```

```python solution
top = [{"task_key": "refresh", "pipeline_task": {"pipeline_id": "${resources.pipelines.clinic_pipeline.id}"}},
       {"task_key": "report", "notebook_task": {"notebook_path": "../src/report.py"}, "timeout_seconds": 600}]
prod = [{"task_key": "report", "timeout_seconds": 1800}]

def merge_tasks(top, override):
    by_key = {t["task_key"]: dict(t) for t in top}
    order = [t["task_key"] for t in top]
    for t in override:
        if t["task_key"] in by_key:
            by_key[t["task_key"]].update(t)          # the target's fields win
        else:
            by_key[t["task_key"]] = dict(t)
            order.append(t["task_key"])
    return [by_key[k] for k in order]

for t in merge_tasks(top, prod):
    print(t)
# report keeps its notebook_task and gets timeout_seconds 1800; refresh is unchanged.
# (The real merge is deep: nested mappings are merged field by field, too.)
# Pure Python, nothing was created: nothing to clean up.
```

## ⚠️ Common mistakes

- ❌ Renaming a resource key to "tidy up". The bundle sees a new key: it deletes the old job (and its run history) and creates a new one.
- ❌ Paths relative to `databricks.yml` inside `resources/*.yml`. They are relative to the file they are written in.
- ❌ Copying a whole job into a target to change one field. Override only that field; the rest is merged.
- ❌ `bundle generate` without `bind`: the first deploy creates a duplicate job.
- ❌ Putting a token or password in `variables` defaults. Use secrets, or `BUNDLE_VAR_` from the CI secret store.
- ✅ `bundle validate -t <target> -o json | jq …` before every deploy you are unsure about.

## 🧭 Cheat sheet

| I want to… | Write or run |
|---|---|
| Split the config | `include: [resources/*.yml]` |
| Run the bundle's pipeline from its job | `pipeline_task: {pipeline_id: ${resources.pipelines.<key>.id}}` |
| A value per environment | `variables.x.default` + `targets.<t>.variables.x`, used as `${var.x}` |
| Override at deploy time | `--var="x=v"` or `BUNDLE_VAR_x=v` |
| YAML of an existing job | UI **View as code → YAML**, or `bundle generate job --existing-job-id <id> --key <key>` |
| See the final config | `databricks bundle validate -t <target> -o json` |
