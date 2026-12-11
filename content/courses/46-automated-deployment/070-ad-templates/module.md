---
title: Start from a template
summary: Scaffold a project with databricks bundle init, read what the default-python template generates and why (variables without defaults, a personal schema per developer, a pinned host, prod permissions), then write a small custom template of your own with a schema file and Go template files, and generate a bundle from it with a config file.
icon: 🧱
level: Advanced
minutes: 30
group: Shipping it
tags: [Declarative Automation Bundles, bundle init, Templates, Go templates]
---
# Start from a template

> Every bundle so far was written by hand. In a team, nobody should start from an empty `databricks.yml`: `databricks bundle init` copies a **template** that already has the folders, the targets and the naming rules, and asks a few questions to fill in the gaps.

**The one idea to remember:** a template is a folder of files with `{{ }}` placeholders plus a JSON schema of questions. `bundle init` asks the questions, fills the placeholders and writes a **normal bundle**; after that, the template is out of the picture.

## 🧱 Three ways to start a project

```viz compare
{"title": "Where does databricks.yml come from?",
 "items": [{"icon": "✍️", "title": "By hand", "sub": "copy an old project", "color": "gray",
            "points": ["✅ full control", "❌ every team invents its own layout", "❌ old mistakes are copied too"]},
           {"icon": "📦", "title": "Built-in template", "sub": "bundle init default-python", "color": "blue",
            "points": ["✅ dev and prod targets, tests, README", "✅ follows the current CLI's best practice", "⚠️ generic: your naming rules are not in it"]},
           {"icon": "🏷️", "title": "Custom template", "sub": "bundle init <path or Git URL>", "color": "green",
            "points": ["✅ your schemas, tags, notifications, CI files", "✅ one place to change the standard", "⚠️ someone has to maintain it"]}]}
```

A template only helps at the **start**. Projects created from it do not change when the template changes later.

```docs
Bundle project templates | https://docs.databricks.com/aws/en/dev-tools/bundles/templates
```

## 📋 The built-in templates

| Template | What you get |
|---|---|
| `default-python` | a job with a notebook, a Lakeflow pipeline, a Python package (wheel), tests |
| `default-sql` | a job of SQL files that run on a SQL warehouse |
| `default-minimal` | only the required files and catalog/schema variables |
| `dbt-sql` | a dbt-core project with a job that runs the dbt task |
| `pydabs` | like default-python, but resources are written in **Python**, not YAML |
| `mlops-stacks` | a full MLOps project: training, deployment, monitoring, CI |

`databricks bundle init --help` lists the templates of **your** CLI version (there is also `default-scala`). Without a name, `init` asks you to pick one. In the workspace, **Create → Bundle** in a Git folder starts a bundle without a terminal.

```docs
bundle init | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
Create a bundle in the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-tutorial
```

## 🪄 bundle init default-python: the questions

```viz timeline
{"title": "databricks bundle init default-python",
 "items": [{"label": "1", "title": "Unique name for this project", "sub": "my_project", "color": "navy", "note": "Letters, digits, underscores. It becomes the folder, `bundle.name` and part of resource names."},
           {"label": "2", "title": "Include a job that runs a notebook", "sub": "yes / no", "color": "blue", "note": "Adds `resources/sample_job.job.yml` and `src/sample_notebook.ipynb`."},
           {"label": "3", "title": "Include an ETL pipeline", "sub": "yes / no", "color": "teal", "note": "Adds `resources/my_project_etl.pipeline.yml` and a transformations folder."},
           {"label": "4", "title": "Include a sample Python package", "sub": "yes / no", "color": "purple", "note": "Adds `src/my_project/` and an `artifacts:` block that builds a wheel with `uv build`."},
           {"label": "5", "title": "Use serverless compute", "sub": "yes / no", "color": "amber", "note": "yes: serverless `environments`; no: a `job_clusters` block with the smallest node type."},
           {"label": "6", "title": "Default catalog", "sub": "your workspace default", "color": "green", "note": "Written into the dev and prod targets as the `catalog` variable."},
           {"label": "7", "title": "Use a personal schema for each user", "sub": "yes", "color": "red", "note": "dev's schema becomes `${workspace.current_user.short_name}`: every developer writes to their own schema."}]}
```

The questions come from the template's schema file, so they can change between CLI versions. The answers can also come from a file: `--config-file answers.json` asks nothing, which is what CI and scripts use.

```bash
databricks bundle init default-python                       # asks the questions
databricks bundle init default-python --output-dir ~/work   # writes my_project/ there
echo '{"project_name": "clinic", "include_python": "no"}' > answers.json
databricks bundle init default-python --config-file answers.json   # no questions: defaults for the rest
```

```docs
Develop a job with a bundle (tutorial) | https://docs.databricks.com/aws/en/dev-tools/bundles/jobs-tutorial
```

## 🌳 What it generates

```viz tree
{"root": {"icon": "📦", "label": "my_project/", "color": "navy",
  "children": [{"icon": "📄", "label": "databricks.yml", "sub": "variables catalog + schema, targets dev + prod", "color": "purple"},
               {"icon": "📁", "label": "resources/", "color": "blue", "children": [
                 {"icon": "🗓️", "label": "sample_job.job.yml", "sub": "notebook task, wheel task, pipeline task", "color": "blue"},
                 {"icon": "🔀", "label": "my_project_etl.pipeline.yml", "sub": "serverless pipeline, glob of transformations/", "color": "blue"}]},
               {"icon": "📁", "label": "src/", "color": "green", "children": [
                 {"icon": "📓", "label": "sample_notebook.ipynb", "color": "green"},
                 {"icon": "🐍", "label": "my_project/", "sub": "the Python package (main.py)", "color": "green"},
                 {"icon": "🔀", "label": "my_project_etl/transformations/", "sub": "pipeline source files", "color": "green"}]},
               {"icon": "🧪", "label": "tests/", "sub": "conftest.py (Databricks Connect) + a sample test", "color": "teal"},
               {"icon": "⚙️", "label": "pyproject.toml · .vscode/ · README.md · .gitignore", "sub": "uv, the IDE settings", "color": "gray"}]}}
```

The project is already a VS Code project (lesson 090) and a `uv` Python project: `uv run pytest` runs the tests through Databricks Connect.

```sim bundles-storyboard#templates
title: From bundle init to a project tree
height: 640
caption: Answer the questions differently and watch which files the template writes or skips.
```

```docs
Bundle templates (default and custom) | https://docs.databricks.com/aws/en/dev-tools/bundles/templates
```

## 📄 The generated databricks.yml

```viz code
title: my_project/databricks.yml (default-python, serverless, personal schemas)
lang: yaml
---
bundle:
  name: my_project
  uuid: 6c1f…
include: [resources/*.yml]
variables:
  catalog: {description: The catalog to use}
  schema: {description: The schema to use}
targets:
  dev:
    mode: development
    default: true
    workspace: {host: https://<your-workspace>}
    variables: {catalog: main, schema: "${workspace.current_user.short_name}"}
  prod:
    mode: production
    workspace: {host: https://<your-workspace>, root_path: "/Workspace/Users/anna@example.com/.bundle/${bundle.name}/${bundle.target}"}
    variables: {catalog: main, schema: prod}
    permissions: [{user_name: anna@example.com, level: CAN_MANAGE}]
---
1-3 | bundle | A generated `uuid` identifies the project, whatever its name becomes.
5-7 | variables | No defaults: every target **must** set them, so nothing deploys to an unknown place.
9-13 | dev | Development mode, the host **pinned**, each developer in their own schema.
14-18 | prod | One fixed `root_path` and explicit `permissions`: what production mode checks for when no service principal deploys.
```

The template writes **your** user name into prod (`{{user_name}}` at init time). Replace it with a service principal before CI deploys prod.

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🧩 Anatomy of a custom template

```viz code
title: ad_template/databricks_template_schema.json
lang: json
---
{
  "welcome_message": "Health team bundle template",
  "properties": {
    "project_name": {"type": "string", "default": "health_project", "order": 1,
                     "description": "Project name", "pattern": "^[a-z0-9_]+$",
                     "pattern_match_failure_message": "Use a-z, 0-9 and _."},
    "include_stage": {"type": "string", "enum": ["yes", "no"], "default": "yes",
                      "description": "Add a stage target", "order": 2}
  },
  "success_message": "Created {{.project_name}}/"
}
---
3-6 | a question | `description` is the prompt, `pattern` checks the answer (RE2), `order` sets the sequence.
7-8 | a choice | `enum` makes a pick list. The answer is a string: compare with `eq .include_stage "yes"`.
10 | messages | Shown before and after; they may use placeholders too.
```

Next to it, a `template/` folder. Its tree is copied as it is; file and folder names may contain placeholders, and files ending in `.tmpl` are rendered with Go's `text/template`:

```text
ad_template/
├── databricks_template_schema.json
└── template/{{.project_name}}/
    ├── databricks.yml.tmpl                       {{.project_name}}, {{if eq .include_stage "yes"}} … {{end}}
    ├── resources/{{.project_name}}.job.yml.tmpl
    └── src/ingest.py.tmpl
```

Helpers such as `{{user_name}}`, `{{short_name}}`, `{{workspace_host}}`, `{{default_catalog}}` ask the workspace at init time; `{{skip "pattern"}}` leaves files out. `${var.x}` is **not** a template placeholder: it passes through untouched and is resolved later by the bundle.

```docs
Custom bundle templates | https://docs.databricks.com/aws/en/dev-tools/bundles/templates
Custom template tutorial | https://docs.databricks.com/aws/en/dev-tools/bundles/template-tutorial
```

## 🛠️ Try it: write the template, then init

The cell writes the template above into your course folder, plus an answers file.

```python run
# Write ad_template/ (schema + 3 template files) and ad_template_answers.json next to this notebook
import os, json
TPL = f"{COURSE_DIR}/ad_template"
files = {
 "databricks_template_schema.json": json.dumps({
   "welcome_message": "Health team bundle template: one job, dev (+stage) + prod, our naming rules.",
   "properties": {
     "project_name": {"type": "string", "default": "health_project", "order": 1, "description": "Project name",
                      "pattern": "^[a-z0-9_]+$", "pattern_match_failure_message": "Use a-z, 0-9 and _."},
     "include_stage": {"type": "string", "enum": ["yes", "no"], "default": "yes",
                       "description": "Add a stage target", "order": 2}},
   "success_message": "Created {{.project_name}}/. Next: cd {{.project_name}} && databricks bundle validate"}, indent=2),
 "template/{{.project_name}}/databricks.yml.tmpl": """# Generated from the health team template. Project: {{.project_name}}
bundle:
  name: {{.project_name}}

include:
  - resources/*.yml

variables:
  catalog:
    description: The catalog to deploy to
  schema:
    default: ad_dev

targets:
  dev:
    mode: development
    default: true
{{- if eq .include_stage "yes"}}
  stage:
    presets:
      name_prefix: "[stage] "
      trigger_pause_status: PAUSED
    variables:
      schema: ad_stage
{{- end}}
  prod:
    mode: production
    workspace:
      root_path: /Workspace/Users/${workspace.current_user.userName}/.bundle/${bundle.name}/${bundle.target}
    permissions:
      - user_name: ${workspace.current_user.userName}
        level: CAN_MANAGE
    variables:
      schema: ad_prod
""",
 "template/{{.project_name}}/resources/{{.project_name}}.job.yml.tmpl": """resources:
  jobs:
    {{.project_name}}_job:
      name: ad_tpl_{{.project_name}}
      tags:
        team: health
      parameters:
        - name: catalog
          default: ${var.catalog}
        - name: schema
          default: ${var.schema}
      tasks:
        - task_key: ingest
          notebook_task:
            notebook_path: ../src/ingest.py
""",
 "template/{{.project_name}}/src/ingest.py.tmpl": """# Databricks notebook source
# {{.project_name}}: the health CSV files of this environment as a table
dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
catalog, schema = dbutils.widgets.get("catalog"), dbutils.widgets.get("schema")
df = spark.read.csv(f"/Volumes/{catalog}/{schema}/health/", header=True, inferSchema=True)
df.write.mode("overwrite").saveAsTable(f"`{catalog}`.`{schema}`.ad_tpl_{{.project_name}}_bronze")
print(df.count(), "rows")
"""}
for rel, text in files.items():
    path = f"{TPL}/{rel}"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        fh.write(text)
with open(f"{COURSE_DIR}/ad_template_answers.json", "w") as fh:
    json.dump({"project_name": "clinic_visits", "include_stage": "yes"}, fh)
for base, _, names in os.walk(TPL):
    for n in names:
        print(os.path.join(base, n)[len(COURSE_DIR) + 1:])
```

Then, in a terminal in the course folder (your laptop with a copy of the folder, or the workspace web terminal where available):

```bash
databricks bundle init ./ad_template --config-file ad_template_answers.json
cd clinic_visits && databricks bundle validate --var="catalog=<your catalog>"
```

Expected: `Created clinic_visits/...`, then a folder `clinic_visits/` with `databricks.yml` (dev, stage, prod), `resources/clinic_visits.job.yml`, and `src/ingest.py`. The `.tmpl` endings are gone and every `{{.project_name}}` is `clinic_visits`.

```python run
# If you ran init: what did the template generate?
gen = f"{COURSE_DIR}/clinic_visits"
if os.path.exists(f"{gen}/databricks.yml"):
    print(open(f"{gen}/databricks.yml").read())
    print("overrides:", write_bundle_overrides("clinic_visits", "dev", catalog=CATALOG))
else:
    print("clinic_visits/ is not there yet: run the init command in a terminal first")
```

## Exercise 1: add a question

The health team wants every job to email someone on failure. Add a question `notify_email` (a string, default `data-oncall@example.org`) to the schema, and use it in the job template as `email_notifications.on_failure`. **Predict:** after init with the old answers file, which address does the job get?

```python todo
# TODO 1: load TPL/databricks_template_schema.json, add the property notify_email (order 3), write it back
# TODO 2: in the job .tmpl, under the job key, add:
#           email_notifications:
#             on_failure:
#               - {{.notify_email}}
```

```python solution
path = f"{TPL}/databricks_template_schema.json"
schema = json.load(open(path))
schema["properties"]["notify_email"] = {"type": "string", "default": "data-oncall@example.org",
                                        "description": "Who gets an email when a job fails", "order": 3}
json.dump(schema, open(path, "w"), indent=2)

job_tpl = f"{TPL}/template/{{{{.project_name}}}}/resources/{{{{.project_name}}}}.job.yml.tmpl"
text = open(job_tpl).read()
if "notify_email" not in text:
    text = text.replace("      tags:\n", "      email_notifications:\n        on_failure:\n          - {{.notify_email}}\n      tags:\n")
    open(job_tpl, "w").write(text)
print(open(job_tpl).read())
# The answers file has no notify_email, so init uses the default: data-oncall@example.org
```

## Exercise 2: which template?

Pick the starting point for each request: `default-python`, `default-sql`, `dbt-sql`, `pydabs`, `mlops-stacks` or `custom`.

```python todo
# TODO: fill in one template per request
pick = {
    "a": None,  # analysts with SQL files that refresh reporting tables on a SQL warehouse
    "b": None,  # 40 teams must start with the same tags, schemas, CI workflow and owner email
    "c": None,  # a Python ETL job and a pipeline, generated with loops over a config in Python code
    "d": None,  # a data science team needs training, model deployment and monitoring with CI from day one
}
```

```python solution
pick = {"a": "default-sql",    # SQL files + a SQL warehouse task
        "b": "custom",         # the organisation's rules live in one template, shared by Git URL
        "c": "pydabs",         # resources defined in Python instead of YAML
        "d": "mlops-stacks"}   # the full MLOps project template
print(pick)
```

## ⚠️ Common mistakes

- ❌ Running `bundle validate` in the folder where you ran `init`: the bundle is in the **new subfolder**. `cd my_project` first.
- ❌ Expecting old projects to follow a template change. `init` copies once; update existing projects by hand or by a pull request.
- ❌ Writing `{{.catalog}}` where the bundle should decide at deploy time. Use `${var.catalog}`; `{{ }}` is fixed at init.
- ❌ Keeping the generated prod `permissions` with your own user name when CI takes over.
- ✅ A `--config-file` for scripted, repeatable project creation.

```python run
# Clean-up of this lesson (the template, the answers file and a generated project)
# import shutil
# for p in ("ad_template", "clinic_visits"): shutil.rmtree(f"{COURSE_DIR}/{p}", ignore_errors=True)
# os.remove(f"{COURSE_DIR}/ad_template_answers.json")
print("uncomment the lines above to clean up")
```

## 🧭 Cheat sheet

| Goal | Command or file |
|---|---|
| List the templates | `databricks bundle init --help` |
| Scaffold a project | `databricks bundle init default-python` |
| No questions | `--config-file answers.json` |
| From your own template | `databricks bundle init ./path` or `init https://github.com/org/repo --template-dir t` |
| Questions | `databricks_template_schema.json` → `properties` |
| Files | `template/` tree, `*.tmpl` rendered with `{{.name}}`, `{{if}}`, `{{skip}}` |
