---
title: Develop locally with VS Code and Databricks Connect
summary: Set up the Databricks extension for Visual Studio Code on a bundle project, use its Project, Resources and Variables views to pick a target, deploy and run jobs and pipelines from the IDE, and run and debug PySpark on remote serverless compute with Databricks Connect. Learn what runs on your laptop and what runs in the workspace, and when to use which tool.
icon: 🧑‍💻
level: Advanced
minutes: 30
group: Shipping it
tags: [VS Code, Databricks extension, Databricks Connect, Declarative Automation Bundles, Debugging]
---
# Develop locally with VS Code and Databricks Connect

> The workspace is a good place to run things, not always the best place to write them. In VS Code you get Git, refactoring, a debugger, AI help and your own keyboard, and with the Databricks extension you still deploy and run the same bundle on the same workspace.

**The one idea to remember:** with **Databricks Connect** your Python runs **on your laptop**, and every Spark operation is sent to **remote compute**. The extension adds the bundle around it: targets, deploy, run, results.

## 🧰 Three tools, one workspace

```viz compare
{"title": "Working with Databricks from your machine",
 "items": [{"icon": "⌨️", "title": "Databricks CLI", "sub": "the terminal", "color": "navy",
            "points": ["✅ scripts and CI: bundle validate/deploy/run", "✅ unified auth: profiles, OAuth, env vars", "⚠️ no editor, no debugger"]},
           {"icon": "🧩", "title": "Databricks extension", "sub": "VS Code (and Cursor)", "color": "blue",
            "points": ["✅ bundle views: targets, resources, variables", "✅ deploy and run from the IDE", "✅ sets up Python and Databricks Connect with uv"]},
           {"icon": "🔌", "title": "Databricks Connect", "sub": "a Python package", "color": "teal",
            "points": ["✅ PySpark from a local process, run remotely", "✅ breakpoints, pytest, any IDE", "⚠️ only Spark code goes remote, not all of Python"]}]}
```

The extension uses the CLI under the hood, and Databricks Connect for running and debugging. All three use the same sign-in.

```docs
Databricks extension for VS Code | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/
Databricks Connect for Python | https://docs.databricks.com/aws/en/dev-tools/databricks-connect/python/
```

## 📦 Install and connect

1. In VS Code, **Extensions** → search **Databricks** → install the extension published by Databricks.
2. **File → Open Folder** → a bundle project (a folder with `databricks.yml` at its root), for example a clone of `cicd_project`.
3. Click the **Databricks** icon in the sidebar. Choose the host and the sign-in method in the **Command Palette** (OAuth for daily work, or an existing profile).
4. Let the extension set up the Python environment: it creates a virtual environment with **uv** and installs a matching **Databricks Connect**.

The profile it uses lives in `~/.databrickscfg`, the same file the CLI and the SDK read. This cell prints the lines for this workspace:

```python run
# A ~/.databrickscfg profile for this workspace, and the matching terminal commands
print(f"""# ~/.databrickscfg  (written for you by: databricks auth login --host {HOST} --profile ad-course)
[ad-course]
host      = {HOST}
auth_type = databricks-cli

# terminal, in the project folder:
databricks auth login --host {HOST} --profile ad-course
databricks bundle validate -p ad-course --var="catalog={CATALOG}"
""")
```

```docs
Install the extension | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/install
Configure a project | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/configure
```

## 🗂️ The extension's views

```viz tree
{"root": {"icon": "🧩", "label": "Databricks sidebar", "color": "navy",
  "children": [{"icon": "📦", "label": "Project", "sub": "the active bundle", "color": "blue", "children": [
                 {"icon": "🎯", "label": "Target", "sub": "dev / stage / prod from databricks.yml", "color": "blue"},
                 {"icon": "🗓️", "label": "Resources", "sub": "jobs and pipelines: deploy, run, validate, open", "color": "blue"},
                 {"icon": "🔤", "label": "Variables", "sub": "values set here override the YAML", "color": "purple"}]},
               {"icon": "🔑", "label": "Connection", "sub": "workspace + profile in use", "color": "teal"},
               {"icon": "🗄️", "label": "Workspace file system", "sub": "browse, open, upload", "color": "gray"},
               {"icon": "🛡️", "label": "Unity Catalog", "sub": "catalogs, schemas, tables", "color": "green"}]}}
```

The title bar of **Project** has **Deploy bundle** (cloud icon) and **Destroy bundle**. A folder with several bundles asks which one is active; run actions only work for files of the active bundle.

> 🎯 **Exam tip:** values typed into the extension's **Variables** view override the bundle files, like `--var` on the command line. They are local to your machine: CI never sees them.

```docs
Bundle and explorer features | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/bundles
```

## 🚀 Deploy and run from the IDE

```viz timeline
{"title": "One change, from editor to workspace",
 "items": [{"label": "edit", "title": "Change transforms.py", "color": "navy", "note": "Git shows the diff; the YAML schema gives completion and errors in `databricks.yml`."},
           {"label": "test", "title": "Run pytest", "color": "teal", "note": "The Testing panel runs `tests/` through Databricks Connect, or with local Spark."},
           {"label": "target", "title": "Target: dev", "color": "blue", "note": "The **Target** row of the Project view: dev while you work."},
           {"label": "deploy", "title": "Deploy bundle", "color": "amber", "note": "The cloud icon: validate, then deploy, as `databricks bundle deploy -t dev` would."},
           {"label": "run", "title": "Deploy and run the job", "color": "green", "note": "On the job's row in **Resources**. Expand it for the run status; **Open link externally** opens the run in the workspace."},
           {"label": "PR", "title": "Commit and open a PR", "color": "purple", "note": "From here CI takes over (lesson 080): nobody deploys stage or prod from the IDE."}]}
```

Pipelines get extra row actions: **Deploy the bundle and run the pipeline**, **…and validate the pipeline** (checks the graph without changing tables) and **…and select pipeline tables for partial update**. Failures appear in the **Problems** pane.

```docs
Bundle and explorer features | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/bundles
```

## 🔌 Databricks Connect: what runs where

```viz flow
{"title": "python etl_debug.py with Databricks Connect",
 "nodes": [{"icon": "💻", "title": "Your laptop", "sub": "Python process, debugger, pandas", "color": "navy"},
           {"icon": "📨", "title": "Spark Connect", "sub": "the query plan, over HTTPS", "color": "purple"},
           {"icon": "☁️", "title": "Serverless compute", "sub": "runs the Spark plan", "color": "teal"},
           {"icon": "🛡️", "title": "Unity Catalog", "sub": "tables, volumes, your permissions", "color": "green"}],
 "edges": ["plan", "execute", "read / write"],
 "steps": [{"label": "Build", "focus": [0], "note": "`spark.read.table(...)`, `withColumn(...)`: only a plan is built, locally. A breakpoint here shows the DataFrame's schema."},
           {"label": "Send", "focus": [0, 1, 2], "note": "An action (`count()`, `toPandas()`, `write`) sends the plan to the remote compute."},
           {"label": "Run", "focus": [2, 3], "note": "The compute reads and writes with **your** Unity Catalog permissions, exactly like a notebook."},
           {"label": "Back", "focus": [0], "note": "Results come back to the laptop. A `print`, a loop or `pandas` code runs locally."}]}
```

```sim workspace-api-storyboard#vscode
title: The extension and Databricks Connect
height: 640
caption: Step a script line by line and see which lines run locally and which ones go to the workspace.
```

```docs
Debug with Databricks Connect in the extension | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/dev-tasks/databricks-connect
```

## 🐍 A Databricks Connect script

Copy it into the project, set the host and profile as in the cell above, and run or debug it with **F5**:

```python
# etl_debug.py: run locally, Spark executes on serverless compute in the workspace
#   pip install "databricks-connect"   (the extension does this; match the version to your compute)
from databricks.connect import DatabricksSession
from pyspark.sql import functions as F

from health_etl import transforms                    # your own code, imported from src/

spark = DatabricksSession.builder.profile("ad-course").serverless().getOrCreate()

catalog = "<your catalog>"
raw = spark.read.csv(f"/Volumes/{catalog}/ad_dev/health/", header=True, schema=transforms.health_schema())
silver = transforms.to_silver(raw)                   # set a breakpoint here: inspect raw.columns
summary = silver.groupBy("age_group", "cholest_label").count().orderBy("age_group")

pdf = summary.toPandas()                             # the action: runs remotely, result comes back
print(pdf.head(10))                                  # plain Python: runs on your laptop
```

Without `.serverless()`, Databricks Connect uses a cluster: `DATABRICKS_CLUSTER_ID` or `cluster_id` in the profile. The client version must fit the compute's runtime version.

```docs
Install Databricks Connect | https://docs.databricks.com/aws/en/dev-tools/databricks-connect/python/install
```

## 🧪 Tests and notebooks in the IDE

- **pytest**: the project's `conftest.py` gives tests a `DatabricksSession` when Databricks Connect is set up, and local Spark otherwise. Run them from the **Testing** panel or `pytest -v`.
- **Notebooks**: `.py` files with `# Databricks notebook source` and `# COMMAND ----------` are notebooks. The extension runs and debugs them **cell by cell** with Databricks Connect.
- **Run on Databricks** (editor title bar): **Upload and Run File** runs a file on the selected cluster, output in the Debug Console; **Run File as Workflow** runs it as a one-time job and opens the run in a tab.

| Option | Where Python runs | Where Spark runs | Good for |
|---|---|---|---|
| Databricks Connect (F5) | laptop | remote compute | debugging, tests |
| Upload and Run File | the cluster | the cluster | a quick remote run |
| Run File as Workflow | a job run | the job's compute | the real job environment |

```docs
Run tests with pytest | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/pytest
Run a file on a cluster or as a job | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/run
Run and debug notebook cells | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/dev-tasks/notebooks
```

## 🤔 When to use what

| You want to… | Use |
|---|---|
| step through a transformation with breakpoints | Databricks Connect in VS Code |
| deploy dev and run the job while coding | the extension: Target dev, Deploy, run |
| deploy stage or prod | CI with the CLI (lesson 080), not the IDE |
| try a query on a table quickly | a notebook in the workspace |
| script the workspace (jobs, catalogs, SQL) | the CLI or the SDK (Workspace remote control module) |

> 🎯 **Exam tip:** "debug PySpark code with breakpoints in a local IDE against Unity Catalog data" → **Databricks Connect**. "Deploy the project's jobs to several environments" → **bundles** (CLI or extension). They solve different problems and are used together.

```docs
Databricks Connect for Python | https://docs.databricks.com/aws/en/dev-tools/databricks-connect/python/
```

## Exercise 1: laptop or workspace?

For each line of `etl_debug.py`, say where it executes: `"laptop"`, `"remote"` or `"both"` (a plan is built locally, executed remotely).

```python todo
where = {
    "spark = DatabricksSession.builder...getOrCreate()": None,
    "silver = transforms.to_silver(raw)": None,
    "pdf = summary.toPandas()": None,
    "print(pdf.head(10))": None,
}
```

```python solution
where = {
    "spark = DatabricksSession.builder...getOrCreate()": "laptop",   # opens a session to the remote compute
    "silver = transforms.to_silver(raw)": "laptop",                 # only builds a plan: nothing runs yet
    "pdf = summary.toPandas()": "both",                             # the plan runs remotely, the result arrives locally
    "print(pdf.head(10))": "laptop",                                # plain Python on a local pandas DataFrame
}
for k, v in where.items():
    print(f"{v:7} {k}")
```

## Exercise 2: debug the stage-only failure

The stage run of the lab job fails in `check_rows` with "only 7500 rows". In VS Code you open the project. **Predict** the two fastest checks, then compare.

```python todo
# TODO: list two checks (strings), the first one without running anything
checks = []
```

```python solution
checks = [
    "Variables view / `databricks bundle validate -t stage -o json`: does the job's schema parameter "
    "resolve to ad_stage, or is ad_dev typed into the job file?",
    "Databricks Connect script: count rows of /Volumes/<catalog>/ad_stage/health/ and of "
    "<catalog>.ad_stage.ad_lab_health_silver to see which side is wrong",
]
print("\n".join(checks))
# 7,500 is the dev row count: the stage job read dev. The resolved config shows it without a run.
```

## ⚠️ Common mistakes

- ❌ Opening a parent folder that is not a bundle root: the extension finds no `databricks.yml`, or several, and the run actions stay grey.
- ❌ A Databricks Connect version newer than the compute's runtime, or a missing `.serverless()` without a cluster id: the session does not start.
- ❌ Expecting `print()` or pandas inside a Databricks Connect script to run remotely. Only Spark operations do.
- ❌ Deploying prod from the IDE because the button is there. Prod is CI's job.
- ✅ The same profile for the CLI, the SDK, the extension and Databricks Connect: `~/.databrickscfg`.

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| Sign in | Command Palette → host + OAuth, or `databricks auth login --host … --profile …` |
| Pick a target | Project view → **Target** |
| Deploy / run | **Deploy bundle** (cloud icon), job row → **Deploy the bundle and run the job** |
| Override a variable locally | **Variables** view |
| Remote Spark from local Python | `DatabricksSession.builder.serverless().getOrCreate()` |
| Run a file remotely | **Run on Databricks** → **Upload and Run File** / **Run File as Workflow** |
