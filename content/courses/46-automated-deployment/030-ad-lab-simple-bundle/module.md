---
title: "Lab: deploy your first bundle"
summary: "Complete the TODOs of simple_bundle_lab/databricks.yml yourself: the bundle name, a job resource with three job parameters, two serverless notebook tasks with a dependency, and a development target. Check the file with a checker cell, deploy it, prove with the SDK that the job is what the YAML says, run it with different parameters, and destroy it."
icon: 🧪
level: Advanced
minutes: 35
group: Bundle basics
kind: lab
tags: [Lab, Declarative Automation Bundles, databricks.yml, Job parameters, Databricks SDK]
---
# Lab: deploy your first bundle

> In the demo the YAML was written for you. Now you write it. `simple_bundle_lab/` has the two task notebooks and a `databricks.yml` with four TODOs. When the checker is happy, you deploy, verify, run and destroy.

**The one idea to remember:** a job in a bundle is the Jobs API's job settings, written as YAML under a **key** you choose. Get the keys and the indentation right, and the CLI does the rest.

## 🗺️ What you build

```viz flow
{"title": "ad_lab_bundle → [dev you] ad_lab_cholesterol_report",
 "nodes": [{"icon": "📄", "title": "health/*.csv", "sub": "ad_dev by default", "color": "gray"},
           {"icon": "📥", "title": "load_visits", "sub": "task 1", "color": "bronze", "items": ["ad_lab_health_bronze"]},
           {"icon": "📊", "title": "cholesterol_report", "sub": "task 2 · after task 1", "color": "gold", "items": ["ad_lab_cholesterol_by_age"]}],
 "edges": ["read_files", "depends_on"],
 "steps": [{"label": "Write", "focus": [1, 2], "note": "Tasks 1 to 4: you complete the YAML. Nothing exists in the workspace yet."},
           {"label": "Deploy", "focus": [1, 2], "note": "Tasks 6 and 7: one deploy creates one job with two tasks and three parameters."},
           {"label": "Run", "focus": [0, 1, 2], "note": "Tasks 8 and 9: the job reads the volume of the schema it is given, and reports from `min_age` up."}]}
```

```docs
Develop a job with a bundle | https://docs.databricks.com/aws/en/dev-tools/bundles/jobs-tutorial
```

## 🧰 Before you start

Run this cell. It shows the starter file and the catalog the Classroom Setup wrote for the `dev` target.

```python run
# The lab bundle: files, the starter databricks.yml, the overrides
import yaml
LAB = bundle_dir("simple_bundle_lab")
LAB_YML = f"{LAB}/databricks.yml"
print(sorted(os.listdir(LAB)), sorted(os.listdir(f"{LAB}/src")))
cat(LAB_YML)
cat(f"{LAB}/.databricks/bundle/dev/variable-overrides.json")
```

Open `simple_bundle_lab/databricks.yml` in a new tab and keep it open. The `variables` block is already there: `catalog` (no default), `schema` (default `ad_dev`) and `min_age` (default `"18"`). The two notebooks read the job parameters `catalog`, `schema` and `min_age` as widgets.

```sim bundles-storyboard#resources
title: From YAML to a job
height: 640
caption: The YAML of a job resource becomes the Jobs API payload, and then the job you see in the UI.
```

## Task 1: name the bundle

Replace `TODO_bundle_name` with `ad_lab_bundle`. The name decides the deploy folder: where will the state of the dev target live?

```python solution
# databricks.yml, top:
"""
bundle:
  name: ad_lab_bundle
"""
# The deploy folder: /Workspace/Users/<you>/.bundle/ad_lab_bundle/dev
```

```docs
Bundle configuration (bundle) | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
```

## Task 2: the job resource and its parameters

Under `resources:` → `jobs:` add a job with the **key** `cholesterol_report` and the **name** `ad_lab_cholesterol_report`. Give it three job parameters, `catalog`, `schema` and `min_age`, each with the matching variable as its default (`${var.…}`).

```python solution
# databricks.yml, under resources: (2 spaces per level)
"""
resources:
  jobs:
    cholesterol_report:
      name: ad_lab_cholesterol_report
      parameters:
        - name: catalog
          default: ${var.catalog}
        - name: schema
          default: ${var.schema}
        - name: min_age
          default: ${var.min_age}
"""
```

```docs
Job resource in a bundle | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
Job parameters | https://docs.databricks.com/aws/en/jobs/parameters
```

## Task 3: two notebook tasks

Inside the job, add `tasks:`: `load_visits` runs `./src/load_visits.py`, and `cholesterol_report` runs `./src/cholesterol_report.py` **after** `load_visits`. Give no cluster: the tasks then run on serverless compute.

```python solution
# databricks.yml, inside the job, at the same level as parameters:
"""
      tasks:
        - task_key: load_visits
          notebook_task:
            notebook_path: ./src/load_visits.py

        - task_key: cholesterol_report
          depends_on:
            - task_key: load_visits
          notebook_task:
            notebook_path: ./src/cholesterol_report.py
"""
# Job parameters reach every notebook task as widgets, so the tasks need no base_parameters.
```

```docs
Task types in bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/job-task-types
```

## Task 4: the dev target

Under `targets:` add `dev` in **development mode**, used when no `-t` is given. Keep the name `dev`: the overrides file with your catalog is for that target.

```python solution
# databricks.yml, at the end:
"""
targets:
  dev:
    mode: development
    default: true
"""
```

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## Task 5: check your file

Save the file, then run the checker. It parses your YAML and tests each TODO, a small part of what `bundle validate` does. Fix and re-run until every line is ✅.

```python run
# The lab checker: parse databricks.yml and test every TODO
def check_lab(path=None):
    path = path or LAB_YML
    results = []
    def chk(ok, msg):
        results.append(ok)
        print(("✅ " if ok else "❌ ") + msg)
    try:
        cfg = yaml.safe_load(open(path)) or {}
    except yaml.YAMLError as e:
        print("❌ the YAML does not parse. Look for tabs or a wrong indent near:", str(e).splitlines()[-1])
        return False
    chk((cfg.get("bundle") or {}).get("name") == "ad_lab_bundle", "TODO 1  bundle.name is ad_lab_bundle")
    job = ((cfg.get("resources") or {}).get("jobs") or {}).get("cholesterol_report")
    chk(job is not None, "TODO 2  a job with the key cholesterol_report")
    job = job or {}
    chk(job.get("name") == "ad_lab_cholesterol_report", "TODO 2  its name is ad_lab_cholesterol_report")
    params = {p.get("name"): p.get("default") for p in job.get("parameters") or []}
    for n in ("catalog", "schema", "min_age"):
        chk(params.get(n) == "${var.%s}" % n, "TODO 2  job parameter %s defaults to ${var.%s}" % (n, n))
    tasks = {t.get("task_key"): t for t in job.get("tasks") or []}
    for key, nb in (("load_visits", "load_visits.py"), ("cholesterol_report", "cholesterol_report.py")):
        p = ((tasks.get(key) or {}).get("notebook_task") or {}).get("notebook_path", "")
        chk(p.lstrip("./") == f"src/{nb}" and os.path.exists(f"{LAB}/src/{nb}"), f"TODO 3  task {key} runs ./src/{nb}")
    deps = [d.get("task_key") for d in (tasks.get("cholesterol_report") or {}).get("depends_on") or []]
    chk(deps == ["load_visits"], "TODO 3  cholesterol_report depends on load_visits")
    compute = {"existing_cluster_id", "new_cluster", "job_cluster_key"} & {k for t in tasks.values() for k in t}
    chk(not compute, "TODO 3  no cluster settings: the tasks run on serverless")
    dev = (cfg.get("targets") or {}).get("dev") or {}
    chk(dev.get("mode") == "development" and dev.get("default") is True, "TODO 4  target dev: mode development, default true")
    print("\nall done: deploy it (Task 6)" if all(results) else f"\n{results.count(False)} to fix")
    return all(results)

check_lab()
```

Stuck, or out of time? Compare with `simple_bundle_lab/solution/solution_databricks.yml`, or copy it over your file:

```python solution
# Replace your databricks.yml with the solution, then check it
import shutil
shutil.copy(f"{LAB}/solution/solution_databricks.yml", LAB_YML)
check_lab()
```

```docs
Bundle configuration reference | https://docs.databricks.com/aws/en/dev-tools/bundles/reference
```

## Task 6: validate and deploy

This step happens in the UI or in a terminal, not in a cell.

1. In the workspace, open `simple_bundle_lab`, click `databricks.yml`, then the deployments icon (🚀). Target **dev**, **Deploy**, confirm.
2. Or, in a terminal in the `simple_bundle_lab` folder:

```bash
databricks bundle validate --var="catalog=<your catalog>"
databricks bundle deploy   --var="catalog=<your catalog>"
databricks bundle summary  --var="catalog=<your catalog>"
```

Predict before you look: the job's full name, the value of its `catalog` parameter, and its tags.

```docs
Deploy bundles from the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-deploy
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## Task 7: prove the job is what the YAML says

Find the job with the SDK and check, in code: the name starts with `[dev `, the tags have a `dev` key, the three parameters have the values you expect, and `cholesterol_report` depends on `load_visits`.

**Expected:** `[dev <you>] ad_lab_cholesterol_report`; parameters `{'catalog': '<your catalog>', 'schema': 'ad_dev', 'min_age': '18'}`.

```python todo
# TODO 1: LAB_JOB = find_job("ad_lab_cholesterol_report"); s = w.jobs.get(LAB_JOB).settings
# TODO 2: assert the name prefix, the dev tag, the parameters (s.parameters: .name, .default)
# TODO 3: print each task with its depends_on
```

```python solution
LAB_JOB = find_job("ad_lab_cholesterol_report")
assert LAB_JOB, "no job yet: deploy first (Task 6)"
s = w.jobs.get(LAB_JOB).settings
params = {p.name: p.default for p in s.parameters or []}
assert s.name.startswith("[dev ") and s.name.endswith("ad_lab_cholesterol_report"), s.name
assert "dev" in (s.tags or {}), s.tags
assert params == {"catalog": CATALOG, "schema": "ad_dev", "min_age": "18"}, params
for t in s.tasks:
    print(f"{t.task_key:20} after {[d.task_key for d in t.depends_on or []]}  {t.notebook_task.notebook_path}")
print("✅", s.name, params)
```

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## Task 8: run it, twice

Run the job as deployed, then once more with `min_age` = `60` for **that run only** (a job parameter, not a redeploy). Compare the two reports. Which numbers change, and does the job's definition change?

```python todo
# TODO 1: run_job(LAB_JOB); show the report table ad_lab_cholesterol_by_age in ad_dev
# TODO 2: run_job(LAB_JOB, min_age="60"); show it again; check the job's min_age default afterwards
```

```python solution
REPORT = f"`{CATALOG}`.ad_dev.ad_lab_cholesterol_by_age"
run_job(LAB_JOB)
print(spark.sql(f"SELECT sum(patients) FROM {REPORT}").first()[0], "patients from 18 up")   # 7,500
run_job(LAB_JOB, min_age="60")
display(spark.table(REPORT).orderBy("age_group", "cholest_label"))                          # only 60-74 and 75+
print(spark.sql(f"SELECT sum(patients) FROM {REPORT}").first()[0], "patients from 60 up")
print("default still:", {p.name: p.default for p in w.jobs.get(LAB_JOB).settings.parameters}["min_age"])  # 18
```

```docs
Job parameters | https://docs.databricks.com/aws/en/jobs/parameters
```

## Task 9 (challenge): another environment, no new file

The same job can read stage. Predict: if you run it with `schema="ad_stage"`, how many visits does `load_visits` load, and **where** do the tables land? Then compare with deploying `--var="schema=ad_stage"`: what is different?

```python solution
run_job(LAB_JOB, schema="ad_stage")
show_tables("stage", like="ad_lab")      # ad_lab_health_bronze: 35,000 rows, in ad_stage
# A run-time job parameter changes ONE run; the job's default stays ad_dev.
# --var="schema=ad_stage" at deploy time changes the job's DEFAULT, so every later run reads stage
# (until the next deploy without it). Lesson 040 goes into this difference.
```

```docs
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## Task 10: destroy and clean up

Destroy the deployment (`databricks bundle destroy --var="catalog=<your catalog>" --auto-approve`, or the Deployments pane), then prove that the job is gone and the tables are still there.

```python todo
# TODO: show_bundle_jobs("ad_lab_cholesterol_report"); show_deploy_folder("ad_lab_bundle"); show_tables for dev and stage
```

```python solution
show_bundle_jobs("ad_lab_cholesterol_report")     # no job ...
show_deploy_folder("ad_lab_bundle")               # ... and no deploy folder
show_tables("dev", like="ad_lab")                 # the tables are data: they stay
show_tables("stage", like="ad_lab")
# Clean-up of the data:
# for env in ("ad_dev", "ad_stage"):
#     for t in ("ad_lab_health_bronze", "ad_lab_cholesterol_by_age"):
#         spark.sql(f"DROP TABLE IF EXISTS `{CATALOG}`.{env}.{t}")
```

## 🏁 What you practised

- ✅ A job resource: a key you choose, a display name, job parameters from variables.
- ✅ Notebook tasks with relative paths and `depends_on`, on serverless because no cluster is named.
- ✅ A development target: `[dev <you>]` prefix, `dev` tag, your own deploy folder.
- ✅ Verify with code, not by eye; run with parameters without redeploying; destroy, and keep the data.

> 🎯 **Exam tip:** a job parameter given at **run** time changes one run. A bundle variable is resolved at **deploy** time and becomes the job's definition. To change what every run does, change the bundle and deploy.
