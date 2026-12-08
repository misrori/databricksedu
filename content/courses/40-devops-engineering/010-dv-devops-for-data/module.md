---
title: DevOps for data engineers
summary: See why a data pipeline needs the habits of software teams (version control, automated tests, reviewed changes, separate environments and machine-made deployments) and meet the retail project that runs through this course.
icon: 🚀
level: Intermediate
minutes: 12
group: Foundations
kind: lesson
tags: [DevOps, CI/CD, Testing, Environments, Git]
---
# DevOps for data engineers

> Friday, 16:40. Someone "quickly fixed" the revenue notebook that the nightly job runs in production. On Monday the dashboard shows 6 % more revenue than finance. Nobody knows what changed, who changed it, or how to undo it. This course is about never having that Monday.

**The one idea to remember:** every change takes the same road: **code in Git → automated tests → a reviewed pull request → a deployment made by a machine** to dev, staging and prod. Nobody edits production by hand.

## 💥 What went wrong on Friday

The fix replaced `status IN ('COMPLETED', 'OPEN')` with `status <> 'TEST'`. CANCELLED orders were counted as revenue. Four habits would each have stopped it:

- ❌ The notebook lived only in the workspace → ✅ code in **Git**, every change has an author and a diff.
- ❌ Nobody ran a test → ✅ a **unit test** for the filter fails in seconds.
- ❌ Nobody else looked → ✅ a **pull request** with a reviewer.
- ❌ It was edited in prod → ✅ prod is **deployed** by CI, from a tagged version, as a service principal.

## 🔁 The DevOps loop

DevOps is not a tool. It is a loop that makes small changes cheap and safe, so you can make many of them.

```viz flow
{"title": "One change, from idea to production",
 "nodes": [{"icon": "✍️", "title": "Code", "sub": "feature branch in a Git folder", "color": "blue"},
           {"icon": "🧪", "title": "Test", "sub": "pytest + quality checks", "color": "teal"},
           {"icon": "👀", "title": "Review", "sub": "pull request, CI checks", "color": "purple"},
           {"icon": "📦", "title": "Deploy", "sub": "bundle per target", "color": "amber"},
           {"icon": "📈", "title": "Operate", "sub": "runs, alerts, rollback", "color": "green"}],
 "edges": ["push", "green", "merge", "release"],
 "steps": [
  {"label": "Code", "focus": [0], "note": "You change `clean_orders` on a branch. `main` is untouched, so nobody else is affected."},
  {"label": "Test", "focus": [1], "note": "Unit tests check the function on a few hand-made rows. They take seconds and run on every push."},
  {"label": "Review", "focus": [2], "note": "A teammate reads the diff. The pull request cannot merge while a check is red."},
  {"label": "Deploy", "focus": [3], "note": "After the merge, CI deploys the same files to staging, and after an approval to prod. No human clicks in prod."},
  {"label": "Operate", "focus": [4], "note": "The nightly job runs, quality checks guard the data, alerts go to the on-call. A bad release is rolled back by redeploying the previous tag."}
 ]}
```

```docs
CI/CD on Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/
```

## 🧱 What is different about data

A web app is code plus configuration. A pipeline is code plus configuration **plus data that changes every night**, even when the code does not.

```viz compare
{"items": [
 {"icon": "🧩", "title": "Test the code", "sub": "unit tests", "color": "blue",
  "points": ["a few hand-made rows", "runs in seconds, anywhere", "catches logic bugs", "✅ every push"], "foot": "lessons 030 and 040"},
 {"icon": "🔎", "title": "Test the data", "sub": "quality checks", "color": "teal",
  "points": ["the real tables after a load", "uniqueness, ranges, keys", "catches bad input", "✅ every run of the job"], "foot": "lesson 050"},
 {"icon": "🗂️", "title": "Isolate the environments", "sub": "dev / staging / prod", "color": "purple",
  "points": ["one catalog per environment", "same code, other names", "prod written by a service principal", "✅ every deployment"], "foot": "lesson 060"}
]}
```

You need all three. Perfect code still breaks on a file with a European date in it.

```docs
Unit testing for notebooks | https://docs.databricks.com/aws/en/notebooks/testing
Pipeline expectations | https://docs.databricks.com/aws/en/ldp/expectations
Unity Catalog best practices | https://docs.databricks.com/aws/en/data-governance/unity-catalog/best-practices
```

## 📁 The retail project

One small project runs through every lesson. It cleans the retail orders and computes revenue per category. The course installed it next to these notebooks.

```viz tree
{"root": {"icon": "📁", "label": "retail_project/", "color": "navy", "children": [
  {"icon": "📄", "label": "databricks.yml", "sub": "the bundle: variables, targets dev / staging / prod", "color": "amber"},
  {"icon": "📂", "label": "resources/", "sub": "retail_job.yml, retail_pipeline.yml", "color": "amber"},
  {"icon": "📂", "label": "src/retail_etl/", "sub": "transforms.py, quality.py: the tested code", "color": "blue"},
  {"icon": "📂", "label": "src/notebooks/", "sub": "ingest_orders, run_quality_checks: thin notebooks", "color": "teal"},
  {"icon": "📂", "label": "src/pipeline/", "sub": "retail_gold.sql: the gold layer", "color": "gold"},
  {"icon": "📂", "label": "tests/", "sub": "conftest.py, test_*.py, run_unit_tests", "color": "green"}
 ]}}
```

A sibling folder `.github/workflows/deploy.yml` is the CI/CD workflow you will read in a later lesson.

```docs
Declarative Automation Bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/
tour: Declarative Automation Bundles (DAB) | https://www.databricks.com/resources/demos/tours/data-engineering/databricks-asset-bundles
```

## 🧪 Look inside

The project folder is ordinary workspace files. Python can walk it like any folder.

```python run
# Walk the retail project installed next to this notebook
import os
PROJECT = os.path.join(os.getcwd(), "retail_project")
for root, dirs, files in os.walk(PROJECT):
    dirs[:] = sorted(d for d in dirs if not d.startswith((".", "__")))
    depth = root[len(PROJECT):].count(os.sep)
    print("  " * depth + (os.path.basename(root) or "retail_project") + "/")
    for f in sorted(files):
        print("  " * (depth + 1) + f)
```

Files that start with `# Databricks notebook source` (`ingest_orders`, `run_quality_checks`, `run_unit_tests`) were imported as **notebooks**, so they appear without `.py`. Files like `transforms.py` stay plain Python files that other code can import.

```docs
Workspace files | https://docs.databricks.com/aws/en/files/workspace
```

## 🧩 The code under test

`src/retail_etl` is a normal Python package. Add `src` to the import path and use it.

```python run
# Import the package and list its functions
import sys, inspect
sys.path.insert(0, os.path.join(PROJECT, "src"))
import retail_etl
from retail_etl import transforms, quality

print("retail_etl", retail_etl.__version__)
for mod in (transforms, quality):
    for name, fn in inspect.getmembers(mod, inspect.isfunction):
        if fn.__module__ == mod.__name__:
            doc = (fn.__doc__ or "").strip().splitlines()
            print(f"  {mod.__name__.split('.')[-1]}.{name:22} {doc[0] if doc else ''}")
```

None of these functions reads or writes a table. That is the trick that makes them testable, and it is the topic of the next lesson.

```docs
Work with Python modules | https://docs.databricks.com/aws/en/files/workspace-modules
```

## 🎮 Where we are going

This simulator is the end of the road: a change travels through unit tests, a dev deployment, review, staging, an approval gate and prod. Push a change, break it on purpose, then roll back.

```sim devops-storyboard#cicd
title: CI/CD from push to prod
height: 660
caption: Push a change and follow it. Where would the Friday bug have been stopped?
```

```docs
GitHub Actions with Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/github
```

## 📐 Six habits

| Habit | In this course |
|---|---|
| Everything as code | package, tests, job and pipeline YAML in Git |
| Small, pure functions | `retail_etl.transforms` |
| Automated tests | pytest, `pyspark.testing`, quality checks |
| Isolated environments | catalogs `dev`, `staging`, `prod` |
| Machine-made deployments | Declarative Automation Bundles + GitHub Actions |
| Least privilege | prod runs as a service principal |

> 🎯 **Exam tip:** when a question asks how to move a pipeline "to production reliably", the answer is version-controlled code (Git folders), deployed with **Declarative Automation Bundles** (formerly Databricks Asset Bundles) by CI, running as a **service principal**. Copying notebooks by hand or running prod jobs as a person is the trap.

## ⚠️ Common mistakes

- ❌ "We will add tests later." Later never comes; start with one test for the function that hurts most.
- ❌ One workspace folder that everybody edits, used by the prod job.
- ❌ Hard-coded catalog names (`prod.sales.orders`) inside the logic: the code cannot run in dev.
- ❌ A personal access token of a colleague in the CI system. When they leave, prod stops.
- ✅ Small pull requests, merged often, deployed by a pipeline.

## 🧭 Cheat sheet

| Question | Answer |
|---|---|
| Where does the code live? | Git, worked on in a Git folder |
| What runs on every push? | unit tests (seconds) |
| What runs on every job run? | quality checks on the real tables |
| Who deploys to prod? | CI, as a service principal, after approval |
| How do you undo a release? | redeploy the previous Git tag |
