---
title: Environments, Git folders and pull requests
summary: Isolate dev, staging and prod with one Unity Catalog catalog per environment (or one workspace per environment), keep catalog names out of the code, and move a change from a feature branch in a Git folder through a pull request to a release tag.
icon: 🌿
level: Intermediate
minutes: 16
group: Environments and Git
kind: lesson
tags: [Environments, Unity Catalog, Git folders, Branching, Pull requests]
---
# Environments, Git folders and pull requests

> Anna is changing `order_size`. Her half-finished code must not touch the tables finance reads, Ben must be able to review it, and the release must be the exact commit that was tested. Environments give her a safe place to work; Git gives the team a safe way to merge.

**The one idea to remember:** the **same code** runs in every environment; only **parameters** (catalog, schema, paths, who runs it) change. Code moves between environments through **Git**: branch, pull request, merge, tag. Never by copying notebooks.

## 🏗️ Three environments

| | dev | staging | prod |
|---|---|---|---|
| Purpose | build and try | release test, prod-like | the real thing |
| Data | small or anonymized | prod-sized copy | real |
| Who writes | each developer | CI service principal | CI service principal only |
| Deployed from | your branch | `main` | a release tag (`v1.4.0`) |

The sample bundle has exactly these targets: `dev` (mode: development), `staging` and `prod` (mode: production, run as a service principal).

```docs
Bundle deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
CI/CD on Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/
```

## 🗄️ Isolation with Unity Catalog

The cheapest isolation is one **catalog per environment**. Schema and table names stay the same, so the code only needs the catalog as a parameter.

```viz tree
{"root": {"icon": "🗄️", "label": "metastore", "sub": "one per region", "color": "navy", "children": [
  {"icon": "🧪", "label": "dev", "sub": "developers: ALL PRIVILEGES", "color": "blue", "children": [
    {"icon": "📂", "label": "dbxedu_devops", "color": "blue", "children": [{"icon": "📄", "label": "dv_orders_silver", "color": "blue"}]}]},
  {"icon": "🚧", "label": "staging", "sub": "CI writes, team reads", "color": "amber", "children": [
    {"icon": "📂", "label": "dbxedu_devops", "color": "amber", "children": [{"icon": "📄", "label": "dv_orders_silver", "color": "amber"}]}]},
  {"icon": "🏭", "label": "prod", "sub": "service principal writes, people SELECT", "color": "green", "children": [
    {"icon": "📂", "label": "dbxedu_devops", "color": "green", "children": [{"icon": "📄", "label": "dv_orders_silver", "color": "green"}]}]}
 ]}}
```

```docs
What are catalogs? | https://docs.databricks.com/aws/en/catalogs/
Unity Catalog best practices | https://docs.databricks.com/aws/en/data-governance/unity-catalog/best-practices
```

## 🧱 Catalogs or workspaces?

```viz compare
{"items": [
 {"icon": "🗂️", "title": "Catalog per environment", "sub": "one workspace", "color": "blue",
  "points": ["✅ cheap, simple", "✅ grants separate the data", "❌ dev and prod share one workspace: jobs, users, compute"]},
 {"icon": "🏢", "title": "Workspace per environment", "sub": "dev, staging, prod workspaces", "color": "purple",
  "points": ["✅ strong isolation of jobs, users, network", "✅ bind the prod catalog to the prod workspace only", "❌ more to administer"]}
]}
```

Many teams combine them: one workspace per environment **and** one catalog per environment, with **workspace-catalog binding** (Catalog Explorer → catalog → Workspaces) so `prod` is not even visible from the dev workspace.

```docs
Workspace-catalog binding | https://docs.databricks.com/aws/en/data-governance/unity-catalog/access-control/workspace-catalog-binding
```

## 🔐 Grants per environment

Display only: these need a metastore admin or the catalog owner. A service principal is named by its application id.

```sql
-- dev: developers build freely
GRANT USE CATALOG, CREATE SCHEMA ON CATALOG dev TO `data-engineers`;
-- prod: people may read, nobody may write by hand
GRANT USE CATALOG, USE SCHEMA, SELECT ON CATALOG prod TO `data-engineers`;
-- prod: the CI/CD service principal owns the writes
GRANT ALL PRIVILEGES ON CATALOG prod TO `6f2c1b7e-3d4a-4a5b-9c1d-8e2f0a7b5c31`;
```

```docs
Manage privileges in Unity Catalog | https://docs.databricks.com/aws/en/data-governance/unity-catalog/manage-privileges/
Privileges reference | https://docs.databricks.com/aws/en/data-governance/unity-catalog/access-control/privileges-reference
Service principals | https://docs.databricks.com/aws/en/admin/users-groups/service-principals
```

## 🧪 Where am I right now?

Your course notebooks use one catalog and one schema, set by the setup cell. A job does the same from **parameters**.

```sql run
-- The current catalog and schema of this notebook, and the catalogs you can see
SELECT current_catalog() AS catalog, current_schema() AS schema, current_user() AS me;
```

```sql run
SHOW CATALOGS;
```

```docs
USE CATALOG | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-use-catalog
current_catalog function | https://docs.databricks.com/aws/en/sql/language-manual/functions/current_catalog
```

## 🎛️ Parameters, not names

The thin notebooks never type a catalog. They read it from a job parameter (or widget) and `USE` it, then work with plain table names:

```viz code
title: src/notebooks/ingest_orders (cell 2)
lang: python
---
dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "")
catalog = dbutils.widgets.get("catalog") or spark.sql("SELECT current_catalog()").first()[0]
schema = dbutils.widgets.get("schema") or spark.sql("SELECT current_schema()").first()[0]
spark.sql(f"USE CATALOG `{catalog}`")
spark.sql(f"USE SCHEMA `{schema}`")
---
1-2 | widgets | Job parameters with the same names arrive here. No parameter: an empty string.
3-4 | fallback | Interactive runs use the notebook's current catalog and schema.
5-6 | USE | From now on `saveAsTable("dv_orders_silver")` lands in the right environment.
```

Who sets `catalog`? The bundle, per target. Look at the file:

```python run
# The targets of the bundle: each sets its own catalog
import os
yml = open(os.path.join(os.getcwd(), "retail_project", "databricks.yml")).read()
print(yml[yml.index("targets:"):])
```

`dev` keeps the default `catalog: dev`; `staging` and `prod` override it. The job passes `${var.catalog}` to every task as the `catalog` parameter.

```docs
Parameterize jobs | https://docs.databricks.com/aws/en/jobs/parameters
Databricks widgets | https://docs.databricks.com/aws/en/notebooks/widgets
Bundle variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🌿 Git folders

A **Git folder** (formerly Repos) is a workspace folder that is a clone of a remote repository.

- Create: **Workspace** → **Create** → **Git folder**, paste the repository URL. Credentials (a provider token or the GitHub app) live in **Settings** → **Linked accounts**.
- In the Git dialog: create or switch a **branch**, see the **diff**, **commit & push**, **pull**, **merge** or **rebase**, and resolve **conflicts**.
- **Pull requests, reviews and branch protection** live at the Git provider (GitHub, GitLab, Azure DevOps, Bitbucket), not in Databricks.

```python run
# Is this course folder a Git folder? And which Git folders can you see?
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
here = os.getcwd().removeprefix("/Workspace")        # the Workspace API uses /Users/... paths
print(here, "→", w.workspace.get_status(here).object_type)
for r in list(w.repos.list())[:10]:
    print(f"  {r.path}  branch={r.branch}  {r.url}")
```

The installed course is a plain `DIRECTORY`. In a real team, `retail_project` would be a Git folder of its own.

```docs
Databricks Git folders | https://docs.databricks.com/aws/en/repos/
Configure Git integration | https://docs.databricks.com/aws/en/repos/repos-setup
Create and manage Git folders | https://docs.databricks.com/aws/en/repos/git-operations-with-repos
```

## 🔀 One change, the team way

```viz timeline
{"title": "order_size(), from idea to release",
 "items": [
  {"label": "1", "title": "branch", "sub": "feature/order-size", "color": "blue", "note": "Created from `main` in Anna's Git folder. `main` is unchanged."},
  {"label": "2", "title": "commit & push", "sub": "small commits", "color": "blue", "note": "Edit `transforms.py` and add a test in the same commit."},
  {"label": "3", "title": "pull request", "sub": "on GitHub", "color": "purple", "note": "CI runs `pytest` and `bundle validate`. Branch protection: checks must pass."},
  {"label": "4", "title": "review", "sub": "one approval", "color": "purple", "note": "Ben reads the diff. A review finds what tests miss: names, a missing edge case."},
  {"label": "5", "title": "merge to main", "sub": "deploy staging", "color": "amber", "note": "The workflow deploys `main` to the `staging` target and runs the job there."},
  {"label": "6", "title": "tag v1.4.0", "sub": "deploy prod", "color": "green", "note": "A tag starts the prod deployment, after a required reviewer approves."}
 ]}
```

```docs
Git operations in Git folders | https://docs.databricks.com/aws/en/repos/git-operations-with-repos
GitHub pull requests | https://docs.github.com/en/pull-requests/reference/pull-requests
```

## 🎮 Branch, PR, merge

Push buttons from left to right. Then try the bug and the teammate on purpose: a red check and a merge conflict both block the merge.

```sim devops-storyboard#git
title: Branch, pull request, merge
height: 680
caption: Create a branch, push, open a PR, survive a failing check and a conflict, merge, update prod.
```

> 🎯 **Exam tip:** the exam knows what Git folders can do (clone, branch, commit, push, pull, merge, rebase, resolve conflicts) and what they cannot: **pull requests and approvals happen in the Git provider**. "Approve the change in the Databricks Git dialog" is a wrong answer.

## 🚚 How prod gets the code

```viz compare
{"items": [
 {"icon": "📦", "title": "Bundle deploy", "sub": "recommended, this course", "color": "green",
  "points": ["CI runs `databricks bundle deploy -t prod`", "code and job definition together", "prod folder written only by the SP"]},
 {"icon": "🏷️", "title": "Job with git_source", "sub": "code fetched at run time", "color": "blue",
  "points": ["task reads a branch, tag or commit", "`\"source\": \"GIT\"` on the task", "job definition managed separately"]},
 {"icon": "📁", "title": "Prod Git folder", "sub": "older pattern", "color": "gray",
  "points": ["CI pulls `main` via the Repos API", "jobs point at the folder", "easy to edit by hand: lock it down"]}
]}
```

> 🎯 **Exam tip:** for a "deploy jobs, pipelines and code together, the same way to every environment" scenario, pick **Declarative Automation Bundles** with targets. A job with `git_source` runs code from Git, but its own definition is not versioned with it.

```docs
Use Git with Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/git
CI/CD with Git folders | https://docs.databricks.com/aws/en/repos/ci-cd
Declarative Automation Bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/
```

## ⚠️ Common mistakes

- ❌ `prod.dbxedu_devops.orders` typed in a notebook: dev runs write to prod.
- ❌ Developers with `MODIFY` on prod "for emergencies": every fix skips review.
- ❌ Long-lived feature branches: big, painful merges. Merge small changes often.
- ❌ Secrets or tokens committed to Git. Use secret scopes or CI secrets.
- ✅ One catalog (and ideally one workspace) per environment, names from parameters, releases from tags.

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| Isolate data | one catalog per environment, grants per group |
| Hide prod from dev | workspace-catalog binding |
| Pick the environment | job parameter `catalog` → `USE CATALOG` |
| Work on a change | Git folder → new branch → commit & push |
| Review and approve | pull request at the Git provider |
| Release | merge to `main` (staging), tag `v*` (prod) |
