---
title: Ways to deploy a Databricks project
summary: "Review CI/CD for data in one page, then compare the six ways to put a project into a workspace: the UI, the REST API, the SDK, the CLI, Terraform and Declarative Automation Bundles. See that all of them end in the same REST calls, find out which of your own jobs were deployed by a bundle, and learn why bundles are the tool for projects."
icon: 🧭
level: Advanced
minutes: 15
group: Foundations
kind: lesson
tags: [DevOps, CI/CD, REST API, Databricks CLI, Databricks SDK, Terraform, Declarative Automation Bundles]
---
# Ways to deploy a Databricks project

> A job that works in your notebook is not yet a product. It has to reach stage and prod, again and again, the same way each time. This lesson lines up the tools that can do that and shows where each one fits.

**The one idea to remember:** the UI, curl, the CLI, the SDK, Terraform and bundles all end in the **same REST API**. They differ in *who keeps track of what exists*: you, a script, or a declarative tool with a state.

## 🔁 CI/CD for data, in one page

The **DevOps Engineering for Data Engineers** course built this loop step by step: modular code, unit tests, Git folders, the REST API, bundles and a GitHub Actions workflow. Here is the short version, because the rest of this course automates every arrow in it.

```viz flow
{"title": "From a commit to production",
 "nodes": [{"icon": "🌿", "title": "Git", "sub": "branch, pull request", "color": "gray"},
           {"icon": "🧪", "title": "CI", "sub": "unit tests + bundle validate", "color": "blue"},
           {"icon": "🛠️", "title": "dev", "sub": "your own copy", "color": "teal"},
           {"icon": "🧫", "title": "stage", "sub": "prod-like data", "color": "amber"},
           {"icon": "🏭", "title": "prod", "sub": "service principal, schedule", "color": "green"}],
 "edges": ["push", "deploy", "merge", "release"],
 "steps": [{"label": "Change", "focus": [0], "note": "Every change starts as a commit on a branch. Nobody edits prod by hand."},
           {"label": "Check", "focus": [1], "note": "**CI** (continuous integration) runs the tests and validates the configuration on every pull request. It fails in minutes, before anything is deployed."},
           {"label": "Try", "focus": [2], "note": "Each developer deploys an isolated copy to dev and runs it on small data."},
           {"label": "Promote", "focus": [3, 4], "note": "**CD** (continuous delivery) deploys the *same* files to stage, then prod. Only the configuration differs: data, compute, identity, schedule."}]}
```

```docs
CI/CD on Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/
```

## 🧩 What a project is made of

A Databricks project is more than code. To deploy it, you must reproduce three things in every environment.

```viz tree
{"root": {"icon": "📁", "label": "a Databricks project", "color": "navy",
  "children": [{"icon": "📜", "label": "code", "sub": "notebooks, .py, .sql, wheels, dbt", "color": "blue"},
               {"icon": "⚙️", "label": "resources", "sub": "the objects that run the code", "color": "purple",
                "children": [{"icon": "🗓️", "label": "Lakeflow Jobs", "color": "purple"},
                             {"icon": "🔀", "label": "Lakeflow Spark Declarative Pipelines", "color": "purple"},
                             {"icon": "📊", "label": "dashboards, models, apps …", "color": "purple"}]},
               {"icon": "🏗️", "label": "execution environment", "sub": "workspace, catalog, compute, identity", "color": "teal"}]}}
```

The **deliverable** decides the parts: a daily report is one notebook and one job; an MLOps project adds models, serving endpoints and monitors.

```docs
What are Declarative Automation Bundles? | https://docs.databricks.com/aws/en/dev-tools/bundles/
```

## 🛤️ The same project, three environments

The code is the same in every environment. The configuration is not.

| | dev | stage | prod |
|---|---|---|---|
| Data | `ad_dev`: 7,500 rows, no PII | `ad_stage`: 35,000 rows | `ad_prod`: daily files |
| Runs as | you | a service principal | a service principal |
| Schedule | paused | paused or on demand | every day |
| Names | `[dev you] …` | `[stage] …` | the real name |

The Classroom Setup built exactly this: one schema per environment, each with its own `health` volume. Every deployment in the course has a place to write to, and you can prove that it wrote to the right one.

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🔌 Everything is a REST call

Click **Run now** on a job, and the browser sends `POST /api/2.2/jobs/run-now`. Every tool in this lesson speaks the same API; they only wrap it differently.

```viz layers
{"layers": [{"icon": "🧑‍💻", "title": "What you use", "sub": "UI · curl · databricks CLI · Python SDK · Terraform · bundles", "color": "blue"},
            {"icon": "📨", "title": "HTTPS + a token", "sub": "Authorization: Bearer …", "color": "amber"},
            {"icon": "🔌", "title": "Databricks REST API", "sub": "/api/2.2/jobs, /api/2.1/unity-catalog, /api/2.0/sql/statements …", "color": "purple"},
            {"icon": "🏢", "title": "Your workspace", "sub": "jobs, pipelines, catalogs, warehouses", "color": "navy"}]}
```

```sim workspace-api-storyboard#layers
title: Five tools, one API
height: 620
caption: Pick a tool and an action, and watch it become the same HTTP request.
```

The next module, **Control your workspace remotely**, sends these requests yourself: with curl, the CLI and the SDK, from a terminal in VS Code.

```docs
Databricks REST API reference | https://docs.databricks.com/aws/en/dev-tools/api/
Developer tools | https://docs.databricks.com/aws/en/dev-tools/
```

## 🧪 Try it: the API behind the SDK

The SDK in a notebook needs no token. `w.api_client.do` sends a raw REST request with the notebook's credentials, the same request `w.catalogs.list()` sends for you.

```python run
# The same answer twice: a raw REST call and the typed SDK call
raw = w.api_client.do("GET", "/api/2.1/unity-catalog/catalogs")
typed = list(w.catalogs.list())
print("raw REST :", len(raw.get("catalogs", [])), "catalogs, first:", [c["name"] for c in raw.get("catalogs", [])][:3])
print("SDK      :", len(typed), "catalogs, first:", [c.name for c in typed][:3])
print("your course catalog is there:", CATALOG in [c.name for c in typed])
```

Expected: the same number twice, and `True`. The raw call returns a Python dict from the JSON; the SDK returns typed objects and fetches every page for you.

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## 🧰 Six ways, one table

| Tool | Good for | Weak for | Who tracks what exists? |
|---|---|---|---|
| UI | learning, one-off fixes | repeating it in prod | ❌ nobody |
| REST API / curl | any language, scripts, debugging | many calls, paging, waiting | ⚠️ your script |
| SDK / CLI | automation, admin tasks, tests | a whole project per environment | ⚠️ your script |
| Terraform | platform: workspaces, groups, UC, policies | fast iteration on data code | ✅ Terraform state |
| Bundles | projects: code + jobs + pipelines, per target | account-level infrastructure | ✅ bundle state |

The CLI and the SDK are one row because they are two faces of the same idea: typed commands over the REST API.

> 🎯 **Exam tip:** "Deploy the same jobs and pipelines, with their code, to dev, stage and prod from Git" → **Declarative Automation Bundles**. "Create workspaces, metastores and account groups" → **Terraform**. "Start a run from a script" → the **CLI or SDK**.

```docs
Databricks Terraform provider | https://docs.databricks.com/aws/en/dev-tools/terraform/
Databricks CLI | https://docs.databricks.com/aws/en/dev-tools/cli/
```

## 📐 Imperative or declarative

A script says **how**: "create a job". Run it twice and you have two jobs, unless you wrote the code that looks first. A bundle says **what**: "this job should exist, like this". The tool compares that with its **state** and sends only the difference.

```viz compare
{"title": "Run it twice",
 "items": [{"icon": "📜", "title": "SDK script", "sub": "imperative", "color": "amber",
            "points": ["`w.jobs.create(...)` every time", "❌ second run: a duplicate job", "⚠️ you write find-or-update, delete, rename", "✅ full control, any logic"]},
           {"icon": "📦", "title": "Bundle", "sub": "declarative", "color": "teal",
            "points": ["`databricks bundle deploy`", "✅ second run: no change", "✅ removed from YAML → deleted on deploy", "⚠️ only what bundles support"]}]}
```

Since CLI 1.20, bundles deploy with the **direct engine**, which calls the REST API through the Go SDK. Earlier versions used Terraform under the hood; you no longer need it installed.

```docs
Direct deployment engine | https://docs.databricks.com/aws/en/dev-tools/bundles/direct
```

## 📦 Why bundles for projects

- ✅ **One folder in Git**: the code, the jobs, the pipelines and every environment's settings, reviewed in one pull request.
- ✅ **Targets**: `dev`, `stage`, `prod` change catalogs, schedules and identities; the resources are written once.
- ✅ **Isolation**: development mode gives every developer a prefixed copy, with schedules paused.
- ✅ **CI-friendly**: `validate`, `deploy`, `run`, `destroy` are four commands a pipeline can call as a service principal.
- ✅ **Same fields as the API**: a job in YAML has the keys of the Jobs API, so the UI's **View as code** and the API docs apply.

Bundles have their own vocabulary (resource keys, targets, modes, state), and the next modules teach it.

```docs
Bundle configuration | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
tour: Declarative Automation Bundles (DAB) | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-asset-bundles
```

## Exercise 1: which of your jobs came from a bundle?

A job deployed by a bundle carries a `deployment` field (kind `BUNDLE`) that points at the bundle's metadata in the workspace. List the jobs you created and split them into "bundle" and "by hand or by script". Predict first: how many do you have of each?

```python todo
# TODO 1: for j in w.jobs.list(): keep the jobs with j.creator_user_name == ME
# TODO 2: j.settings.deployment is None -> by hand / script; otherwise print deployment.kind and metadata_file_path
```

```python solution
by_bundle, by_hand = [], []
for j in w.jobs.list():
    if j.creator_user_name != ME:
        continue
    dep = getattr(j.settings, "deployment", None)
    (by_bundle if dep else by_hand).append((j.settings.name, dep))
print(f"{len(by_bundle)} from a bundle, {len(by_hand)} by hand or by script")
for name, dep in by_bundle:
    print(f"  📦 {name}  ({dep.kind.value})  {dep.metadata_file_path}")
for name, _ in by_hand[:10]:
    print(f"  ✋ {name}")
# After lesson 020 you will find "[dev <you>] ad_simple_health_etl" in the bundle list.
```

## ⚠️ Common mistakes

- ❌ "Bundles replace the REST API." They **use** it. When a deploy fails, the error is an API error, and the API docs explain it.
- ❌ Building a whole project with an SDK script: create works, but rename, delete and drift become your code to maintain.
- ❌ Managing workspaces and metastores with bundles. That is platform infrastructure: Terraform or the account console.
- ❌ Fixing prod in the UI. The next deploy overwrites the fix, or the bundle and the workspace silently disagree.
- ✅ The UI to learn and to copy YAML from (**View as code**), bundles to deploy, the CLI and SDK to script and check.

## 🧭 Cheat sheet

| Need | Reach for |
|---|---|
| Try a request, debug an error | curl, or the CLI with `--debug` |
| A script: list, start, check | Databricks SDK or CLI |
| Jobs + pipelines + code, per environment | Declarative Automation Bundles |
| Workspaces, groups, metastores | Terraform |
| YAML of a job you built in the UI | job ⋮ → **View as code** |
| Is this job bundle-managed? | `settings.deployment.kind == BUNDLE` |
