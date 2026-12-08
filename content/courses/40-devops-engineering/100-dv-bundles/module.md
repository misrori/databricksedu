---
title: "Declarative Automation Bundles: one project, three targets"
summary: Read the retail project's databricks.yml line by line - bundle, include, variables, targets, mode development vs production, presets, run_as and permissions - and learn the bundle commands init, validate, deploy, run and destroy, from a laptop or from the workspace.
icon: 📦
level: Intermediate
minutes: 28
group: Ship it
tags: [Declarative Automation Bundles, databricks.yml, Targets, Variables, Databricks CLI]
---
# Declarative Automation Bundles: one project, three targets

> In the SDK lab you wrote code that **creates** a job. A bundle goes one step further: you **declare** the job, the pipeline and the code in YAML files next to your source, and the CLI makes the workspace match, per environment.

**The one idea to remember:** a **Declarative Automation Bundle** (formerly Databricks Asset Bundles, DABs) is one folder of source + YAML. The same files deploy to dev, staging and prod; only the **target** changes names, catalogs, schedules and identities.

## 🗂️ What is in the bundle

```viz tree
{"root": {"icon": "📦", "label": "retail_project/", "sub": "the bundle root", "color": "navy",
  "children": [{"icon": "📄", "label": "databricks.yml", "sub": "name, variables, targets", "color": "purple"},
               {"icon": "📁", "label": "resources/", "color": "blue", "children": [
                 {"icon": "🗓️", "label": "retail_job.yml", "sub": "job retail_nightly, 4 tasks", "color": "blue"},
                 {"icon": "🔀", "label": "retail_pipeline.yml", "sub": "pipeline retail_gold", "color": "blue"}]},
               {"icon": "🐍", "label": "src/", "sub": "retail_etl package, notebooks, pipeline SQL", "color": "green"},
               {"icon": "🧪", "label": "tests/", "sub": "pytest + run_unit_tests notebook", "color": "teal"}]}}
```

`include: - resources/*.yml` pulls every resource file in. Paths inside a resource file (`../src/notebooks/ingest_orders.py`) are relative to that file.

```docs
What are Declarative Automation Bundles? | https://docs.databricks.com/aws/en/dev-tools/bundles/
Bundle configuration | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
tour: Declarative Automation Bundles (DAB) | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-asset-bundles
```

## 🔤 Variables: what differs per environment

```viz code
title: retail_project/databricks.yml (top)
lang: yaml
---
bundle:
  name: retail_project
include:
  - resources/*.yml
variables:
  catalog:
    default: dev
  schema:
    default: dbxedu_devops
  notify:
    default: anna@retail.example
  cicd_sp:
    default: 00000000-0000-0000-0000-000000000000
---
1-2 | bundle.name | The name appears in the deploy folder: `.bundle/retail_project/<target>`.
3-4 | include | Every YAML file in resources/ is merged into this configuration.
5-9 | variables | Used as `${var.catalog}` and `${var.schema}` in the job parameters and the pipeline.
10-13 | more variables | The failure email and the application id of the CI service principal.
```

A value comes from, first match wins: `--var="catalog=main"` on the command line, the environment variable `BUNDLE_VAR_catalog`, the target's `variables:` block, then `default`.

```docs
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🎯 Targets: dev, staging, prod

```viz code
title: retail_project/databricks.yml (targets)
lang: yaml
---
targets:
  dev:
    mode: development
    default: true
  staging:
    presets:
      name_prefix: "[staging] "
      trigger_pause_status: PAUSED
    variables: {catalog: staging}
  prod:
    mode: production
    variables: {catalog: prod, notify: data-oncall@retail.example}
    run_as: {service_principal_name: "${var.cicd_sp}"}
---
2-4 | dev | Development mode, and the target used when you omit `-t`.
5-9 | staging | No mode: presets add a prefix and pause the 03:00 schedule. Catalog `staging`.
10-13 | prod | Production mode, catalog `prod`, on-call email, and the job runs as the service principal.
```

The real file writes these blocks over more lines and also sets `workspace.root_path: /Workspace/Shared/.bundle/${bundle.name}/${bundle.target}` for staging and prod, plus prod `permissions` (group `data-engineers` CAN_VIEW, the service principal CAN_MANAGE).

```docs
Bundle configuration (targets) | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
Run identity (run_as) | https://docs.databricks.com/aws/en/dev-tools/bundles/run-as
Bundle permissions | https://docs.databricks.com/aws/en/dev-tools/bundles/permissions
```

## ⚖️ What `mode` changes

| | `mode: development` | no mode + presets | `mode: production` |
|---|---|---|---|
| Names | `[dev anna] retail_nightly` | `[staging] retail_nightly` | `retail_nightly` |
| Schedules | paused | paused by the preset | as written (03:00) |
| Pipelines | `development: true` | as written | development not allowed |
| Files and runs as | your home folder, you | shared root_path, deployer | shared root_path, `run_as` |

Development mode also tags resources with `dev`, allows concurrent runs and skips the deployment lock, so ten developers can each deploy their own copy without clashing.

> 🎯 **Exam tip:** "each developer needs an isolated copy, schedules must not fire" → `mode: development`. "Run as a service principal, refuse dev settings" → `mode: production`. `presets` tune names, triggers and tags without a mode.

```docs
Deployment modes and presets | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🎮 Play: resolve the bundle per target

Switch the target and who deploys, override the catalog, add the prod typo, then validate and deploy twice to read the plan.

```sim devops-storyboard#bundle
title: Resolve a bundle per target
height: 700
caption: Pick a target, validate, deploy, deploy again (no changes), then destroy.
```

## ⌨️ The bundle commands

```viz timeline
{"title": "The life of a bundle",
 "items": [{"label": "init", "title": "databricks bundle init", "color": "gray", "note": "Starts a project from a template (default-python, default-sql, and others). The retail project already exists, so you skip this."},
           {"label": "validate", "title": "bundle validate -t prod", "color": "blue", "note": "Resolves variables and includes, checks the schema and references such as `${var.cicd_sp}`. Changes nothing in the workspace."},
           {"label": "deploy", "title": "bundle deploy -t dev", "color": "teal", "note": "Uploads files to the target's root path and creates or updates the job and the pipeline. Deploy again: only differences are applied, ids and run history stay."},
           {"label": "run", "title": "bundle run -t dev retail_job", "color": "green", "note": "Runs a resource by its **key** (`retail_job`), not its display name, and waits for the result."},
           {"label": "destroy", "title": "bundle destroy -t dev", "color": "red", "note": "Deletes the deployed job, pipeline and files of that target. Deleting a pipeline also drops the tables it manages; tables a notebook wrote stay."}]}
```

```bash
databricks bundle validate -t dev
databricks bundle deploy   -t dev --var="catalog=main" --var="schema=dbxedu_devops"
databricks bundle summary  -t dev            # what is deployed, with links
databricks bundle run      -t dev retail_job
databricks bundle destroy  -t dev --auto-approve
```

```docs
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
Develop bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/work-tasks
```

## 🖥️ Bundles in the workspace

You do not need a laptop. Open the installed `retail_project` folder in the workspace: because it contains `databricks.yml`, the workspace shows it as a bundle with a **Deployments** panel (🚀). Pick a target (dev is the default), **Deploy**, then run the job from the same panel. The workspace **web terminal** also has the CLI installed. Both deploy as **you**, so they are meant for dev. Staging and prod are deployed by CI, as the next lesson shows.

```docs
Collaborate on bundles in the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace
Deploy bundles from the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-deploy
```

## 🧪 Read the bundle from this notebook

The project was installed next to this notebook, so Python can read its YAML.

```python run
# Load databricks.yml and list targets and resources
import os, glob, subprocess, sys
try:
    import yaml
except ImportError:                                    # PyYAML is normally preinstalled
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "pyyaml"]); import yaml
cands = [os.getcwd()]
try:
    cands.append("/Workspace" + os.path.dirname(dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()))
except Exception:
    pass
PROJECT = next(os.path.join(c, "retail_project") for c in cands if os.path.exists(os.path.join(c, "retail_project", "databricks.yml")))
root = yaml.safe_load(open(f"{PROJECT}/databricks.yml"))
res = {}
for f in sorted(glob.glob(f"{PROJECT}/resources/*.yml")):
    for kind, items in (yaml.safe_load(open(f)).get("resources") or {}).items():
        res.update({f"{kind}.{k}": v["name"] for k, v in items.items()})
print("bundle   :", root["bundle"]["name"])
print("variables:", {k: v.get("default") for k, v in root["variables"].items()})
print("targets  :", {t: (c or {}).get("mode", "-") for t, c in root["targets"].items()})
print("resources:", res)
```

```docs
Bundle configuration reference | https://docs.databricks.com/aws/en/dev-tools/bundles/reference
```

## Exercise 1: resolve the job name and catalog per target

Write `resolve(target, user)` that returns the job display name and the catalog, using `root` and the rules of the mode table. Predict the three answers before you run it.

```python todo
# Load the bundle (the same code as in the lesson), then resolve it
import os, glob, yaml
cands = [os.getcwd()]
try:
    cands.append("/Workspace" + os.path.dirname(dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()))
except Exception:
    pass
PROJECT = next(os.path.join(c, "retail_project") for c in cands if os.path.exists(os.path.join(c, "retail_project", "databricks.yml")))
root = yaml.safe_load(open(f"{PROJECT}/databricks.yml"))
res = {f"{kind}.{k}": v["name"] for f in glob.glob(f"{PROJECT}/resources/*.yml")
       for kind, items in yaml.safe_load(open(f))["resources"].items() for k, v in items.items()}

# TODO: def resolve(target, user="anna"): ... return name, catalog
# for t in ["dev", "staging", "prod"]: print(t, resolve(t))
```

```python solution
def resolve(target, user="anna"):
    t = root["targets"][target] or {}
    catalog = (t.get("variables") or {}).get("catalog", root["variables"]["catalog"]["default"])
    if t.get("mode") == "development":
        prefix = f"[dev {user}] "
    else:
        prefix = (t.get("presets") or {}).get("name_prefix", "")
    return prefix + res["jobs.retail_job"], catalog

for t in ["dev", "staging", "prod"]:
    print(f"{t:8}", resolve(t))
# dev      ('[dev anna] retail_nightly', 'dev')
# staging  ('[staging] retail_nightly', 'staging')
# prod     ('retail_nightly', 'prod')
```

## Exercise 2: find every variable reference

List every `${var.…}` used in the resource files, and check that each one is declared in `variables`. This is a small part of what `bundle validate` does.

```python todo
# TODO: re.findall(r"\$\{var\.(\w+)\}", text) over resources/*.yml and databricks.yml
```

```python solution
import re
used = set()
for f in [f"{PROJECT}/databricks.yml"] + glob.glob(f"{PROJECT}/resources/*.yml"):
    used |= set(re.findall(r"\$\{var\.(\w+)\}", open(f).read()))
declared = set(root["variables"])
print("used    :", sorted(used))
print("missing :", sorted(used - declared) or "none - validate would pass this check")
```

## ⚠️ Common mistakes

- ❌ `bundle run -t dev retail_nightly`: run takes the resource **key** (`retail_job`), not the name.
- ❌ Deploying prod from a laptop. Prod is deployed by CI as the service principal.
- ❌ Treating `destroy` as harmless in a shared target: the pipeline's materialized views go with the pipeline.
- ✅ Run `bundle validate` in every pull request: a typo fails in seconds, before anyone deploys.

## 🧭 Cheat sheet

| Goal | Command or key |
|---|---|
| Check config | `databricks bundle validate -t <target>` |
| Deploy / run | `bundle deploy -t dev`, `bundle run -t dev retail_job` |
| Override a variable | `--var="catalog=main"` or `BUNDLE_VAR_catalog=main` |
| Personal copies | `mode: development` |
| Shared, tuned | `presets: {name_prefix, trigger_pause_status, tags}` |
| Real prod | `mode: production` + `run_as` + `permissions` |
