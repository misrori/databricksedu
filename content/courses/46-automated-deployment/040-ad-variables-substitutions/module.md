---
title: Variables and substitutions in depth
summary: "Declare simple, complex and lookup variables, use the built-in substitutions (bundle, workspace, resources), and work out where every value comes from: --var, BUNDLE_VAR_, the overrides file, the target, the default. Resolve the simple bundle by hand in Python, read the resolved configuration with bundle validate -o json, and tell deploy-time variables from run-time job parameters."
icon: 🔤
level: Advanced
minutes: 25
group: Bundle basics
kind: lesson
tags: [Declarative Automation Bundles, Variables, Substitutions, Lookups, bundle validate]
---
# Variables and substitutions in depth

> In the demo, one variable without a default made the same bundle work for every learner. This lesson takes variables apart: the three kinds, the substitutions you get for free, and the exact order in which the CLI looks for a value.

**The one idea to remember:** `${…}` is filled in by the CLI **when you deploy**. For each variable the CLI takes the first value it finds: `--var`, then `BUNDLE_VAR_<name>`, then `variable-overrides.json`, then the target, then the `default`.

## 🧩 One file, many values

Without variables, a bundle hard-codes one catalog, one warehouse, one email list. With them, the resources are written once and only the **values** move between environments and people.

```viz compare
{"title": "The same job, two ways",
 "items": [{"icon": "🪨", "title": "Hard-coded", "color": "red",
            "points": ["`default: main` in every parameter", "❌ a copy of the YAML per environment", "❌ a learner with another catalog edits the file", "❌ copies drift apart"]},
           {"icon": "🔤", "title": "With variables", "color": "teal",
            "points": ["`default: ${var.catalog}`", "✅ one resource definition", "✅ the value per target, per person, per CI run", "✅ `validate` fails if a value is missing"]}]}
```

```docs
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🔤 Declare, then reference

```viz code
title: databricks.yml
lang: yaml
---
variables:
  catalog:
    description: Your catalog
  schema:
    description: Schema to read and write
    default: ad_dev
resources:
  jobs:
    health_etl:
      name: ad_simple_health_etl
      parameters:
        - name: schema
          default: ${var.schema}
---
1 | variables | Top level. Every variable you use must be declared here, or in an included file.
2-3 | no default | **Required**: validate fails until a value comes from somewhere else.
4-6 | default | The value of last resort. Variables are strings unless declared complex.
12-13 | reference | `${var.<name>}` anywhere in the configuration. It may sit inside a longer string: `/Volumes/${var.catalog}/${var.schema}/health`.
```

A `description` is not decoration: `bundle validate` and the IDE show it, and it is the only documentation a teammate sees.

```docs
Custom variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🧱 Complex variables

When the value is a list or a map, declare `type: complex`. Then the whole structure goes in one place.

```viz code
title: complex variables
lang: yaml
---
variables:
  notify:
    type: complex
    default: [data-team@example.org]
  small_cluster:
    type: complex
    default:
      spark_version: 16.4.x-scala2.12
      node_type_id: i3.xlarge
      num_workers: 1
# used as:
#   email_notifications: {on_failure: ${var.notify}}
#   job_clusters: [{job_cluster_key: main, new_cluster: ${var.small_cluster}}]
---
2-4 | a list | One email list for every job. The prod target swaps in the on-call list.
5-10 | a map | A whole cluster definition. Validation fails if a complex variable gets a single value as its default.
11-13 | use | Reference the whole value. A target can override it with another list or map.
```

This course runs on serverless, so it needs no cluster variable. The cluster example is the classic case you will meet in older projects.

```docs
Complex variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🔎 Lookup variables

Jobs want **ids**, people know **names**. A lookup turns a name into an id at deploy time, in the workspace you deploy to.

```yaml
variables:
  warehouse_id:
    description: The SQL warehouse of the report task
    lookup:
      warehouse: "Serverless Starter Warehouse"     # name -> id, per workspace
resources:
  jobs:
    report:
      tasks:
        - task_key: refresh
          sql_task:
            warehouse_id: ${var.warehouse_id}
            file: {path: ./src/refresh.sql}
```

Lookups exist for `alert`, `cluster`, `cluster_policy`, `dashboard`, `instance_pool`, `job`, `metastore`, `notification_destination`, `pipeline`, `query`, `service_principal` and `warehouse`. If no object or more than one has that name, the deploy stops. That is the point: dev and prod warehouses have different ids but can share a name.

```docs
Retrieve an object's ID (lookup) | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🔁 Substitutions you get for free

| Substitution | Example value | Typical use |
|---|---|---|
| `${bundle.name}`, `${bundle.target}` | `ad_simple_bundle`, `dev` | paths, a `display_target` parameter, tags |
| `${workspace.current_user.userName}` | `anna.kovacs@example.com` | notifications, a `root_path` |
| `${workspace.current_user.short_name}` | `anna_kovacs` | a per-user schema or prefix |
| `${workspace.root_path}`, `${workspace.file_path}` | `/Workspace/Users/…/.bundle/…/dev`, `…/files` | pointing at deployed files |
| `${resources.jobs.<key>.id}` | the id of a job in this bundle | a job that runs another job |
| `${resources.pipelines.<key>.id}` | the id of a pipeline | a `pipeline_task` |

Resource references are filled in **after** the resource exists, so the CLI creates resources in dependency order. Any field of a resource can be referenced the same way, for example `${resources.pipelines.etl.schema}`.

```docs
Substitutions | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🥇 Where a value comes from

The CLI checks five places, in this order, and the first one wins. Step through `schema` as more sources are added.

```viz table
{"title": "Who sets schema?", "columns": ["source", "how", "value", "wins?"],
 "rows": [["default", "variables.schema.default", "ad_dev", "✅"],
          ["target", "targets.dev.variables.schema", "—", ""],
          ["overrides file", ".databricks/bundle/dev/variable-overrides.json", "—", ""],
          ["environment", "BUNDLE_VAR_schema", "—", ""],
          ["command line", "--var=\"schema=…\"", "—", ""]],
 "steps": [
  {"label": "Only a default", "note": "Nothing else is set: `ad_dev`.", "hl": [0]},
  {"label": "Target", "note": "The dev target sets `ad_dev_anna`. The target beats the default.", "upd": {"0": {"wins?": ""}, "1": {"value": "ad_dev_anna", "wins?": "✅"}}, "hl": [1]},
  {"label": "Overrides file", "note": "A local, per-person file, usually not in Git. It beats the target. The Classroom Setup writes `catalog` there for you.", "upd": {"1": {"wins?": ""}, "2": {"value": "ad_dev_local", "wins?": "✅"}}, "hl": [2]},
  {"label": "Environment", "note": "CI sets `BUNDLE_VAR_schema=ad_stage`. It beats every file.", "upd": {"2": {"wins?": ""}, "3": {"value": "ad_stage", "wins?": "✅"}}, "hl": [3]},
  {"label": "--var", "note": "`--var=\"schema=ad_prod\"` on the command line beats everything.", "upd": {"3": {"wins?": ""}, "4": {"value": "ad_prod", "wins?": "✅"}}, "hl": [4]}
 ]}
```

```sim bundles-storyboard#variables
title: Resolve the variables
height: 660
caption: Set a default, a target value, an environment variable and a --var, and watch which one wins.
```

> 🎯 **Exam tip:** `--var` > `BUNDLE_VAR_<name>` > `variable-overrides.json` > target `variables:` > `default`. A CI pipeline typically sets `BUNDLE_VAR_…` once for the whole job; `--var` is for one command.

```docs
Set a variable's value | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🧪 Try it: resolve the simple bundle by hand

This cell does what the CLI does for variables, for the `simple_bundle` of the demo: it reads the defaults, the dev target and the overrides file, and lets you add an environment variable and a `--var`. Change `ENV` and `CLI` and run it again.

```python run
# A small variable resolver for simple_bundle, in the CLI's order
import yaml

def resolve_vars(bundle="simple_bundle", target="dev", env=None, cli=None):
    cfg = yaml.safe_load(open(f"{bundle_dir(bundle)}/databricks.yml"))
    tgt = (cfg.get("targets") or {}).get(target) or {}
    ovr_path = f"{bundle_dir(bundle)}/.databricks/bundle/{target}/variable-overrides.json"
    overrides = json.load(open(ovr_path)) if os.path.exists(ovr_path) else {}
    env, cli = env or {}, cli or {}
    out = {}
    for name, decl in (cfg.get("variables") or {}).items():
        sources = [("--var", cli.get(name)),
                   ("BUNDLE_VAR_" + name, env.get("BUNDLE_VAR_" + name)),
                   ("overrides file", overrides.get(name)),
                   (f"target {target}", (tgt.get("variables") or {}).get(name)),
                   ("default", (decl or {}).get("default"))]
        out[name] = next(((src, val) for src, val in sources if val is not None), ("❌ no value", None))
    return out

ENV = {}                                   # try {"BUNDLE_VAR_schema": "ad_stage"}
CLI = {}                                   # try {"schema": "ad_prod", "catalog": "other"}
for name, (src, val) in resolve_vars(env=ENV, cli=CLI).items():
    print(f"{name:8} = {str(val):14} from {src}")
```

Expected with empty `ENV` and `CLI`: `catalog` = your catalog from the overrides file, `schema` = `ad_dev` from the default. The Classroom Setup defines the same `resolve_vars`, so the exercises notebook has it too.

```docs
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🧾 See the resolved configuration

The resolver above is a model. The real answer comes from the CLI: `validate -o json` prints the configuration **after** every variable, substitution, target override and mode has been applied.

```bash
cd simple_bundle
export BUNDLE_VAR_schema=ad_stage
databricks bundle validate -o json --var="catalog=<your catalog>" \
  | jq '{vars: .variables | map_values(.value), job: .resources.jobs.health_etl | {name, parameters}}'
# {
#   "vars": { "catalog": "<your catalog>", "schema": "ad_stage" },
#   "job": {
#     "name": "[dev anna_kovacs] ad_simple_health_etl",
#     "parameters": [ {"name": "catalog", "default": "<your catalog>"},
#                     {"name": "schema",  "default": "ad_stage"},
#                     {"name": "display_target", "default": "dev"} ]
#   }
# }
unset BUNDLE_VAR_schema
```

Use it whenever a value surprises you, and in CI to fail on a wrong value before deploy: `jq -e '.variables.catalog.value == "prod"'`.

```docs
bundle validate | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## ⏱️ Deploy time or run time?

Two kinds of placeholders look alike and are not.

```viz compare
{"items": [{"icon": "🔤", "title": "${var.schema}", "sub": "bundle variable · CLI", "color": "purple",
            "points": ["filled in at **deploy**", "becomes part of the job definition", "change it: deploy again", "same value for every run"]},
           {"icon": "🎛️", "title": "job parameter schema", "sub": "Lakeflow Jobs", "color": "teal",
            "points": ["its default comes from the bundle", "can be overridden for **one run**", "`run_job(id, schema=\"ad_stage\")`", "read with `dbutils.widgets.get`"]},
           {"icon": "⏱️", "title": "{{job.run_id}}", "sub": "dynamic value reference", "color": "amber",
            "points": ["filled in by Jobs at **run** time", "`{{job.parameters.schema}}`, `{{job.start_time.iso_date}}`", "the CLI leaves it untouched", "for per-run values"]}]}
```

The usual pattern: bundle variables set the **defaults** of job parameters per target, and the notebooks read job parameters. A run can still be pointed elsewhere without a deploy, as the lab did with `min_age`.

```docs
Job parameters | https://docs.databricks.com/aws/en/jobs/parameters
Dynamic value references | https://docs.databricks.com/aws/en/jobs/dynamic-value-references
```

## Exercise 1: who wins?

Predict each line, then check it with `resolve_vars`. (1) `BUNDLE_VAR_schema=ad_stage` and `--var="schema=ad_prod"`. (2) Only `BUNDLE_VAR_catalog=shared`. (3) An empty overrides file and nothing else: what does `catalog` get?

```python todo
# TODO: call resolve_vars(env=..., cli=...) for cases (1) and (2); for (3) think, then explain
```

```python solution
print(resolve_vars(env={"BUNDLE_VAR_schema": "ad_stage"}, cli={"schema": "ad_prod"})["schema"])
# ('--var', 'ad_prod')             --var beats the environment
print(resolve_vars(env={"BUNDLE_VAR_catalog": "shared"})["catalog"])
# ('BUNDLE_VAR_catalog', 'shared') the environment beats the overrides file
# (3) catalog has no default and the dev target sets none: no value at all,
#     so `bundle validate` fails. That is what keeps a learner from deploying into someone else's catalog.
```

## Exercise 2: lint the references

Write `lint(text, declared)` that finds every `${…}` in a YAML text and flags three mistakes: a `var.` name that is not declared, a missing `var.` prefix (`${schema}`), and an unknown namespace. Run it on the broken snippet.

```python todo
BROKEN = """
parameters:
  - name: catalog
    default: ${var.catalgo}
  - name: schema
    default: ${schema}
  - name: owner
    default: ${workspace.current_user.userName}
  - name: target
    default: ${bundle.target}
"""
# TODO: re.findall(r"\$\{([^}]+)\}", BROKEN); known namespaces: var, bundle, workspace, resources
```

```python solution
import re
BROKEN = """
parameters:
  - name: catalog
    default: ${var.catalgo}
  - name: schema
    default: ${schema}
  - name: owner
    default: ${workspace.current_user.userName}
  - name: target
    default: ${bundle.target}
"""
def lint(text, declared):
    for ref in re.findall(r"\$\{([^}]+)\}", text):
        ns, _, rest = ref.partition(".")
        if ns == "var":
            print(("✅ " if rest in declared else "❌ undeclared variable: ") + ref)
        elif ns in ("bundle", "workspace", "resources"):
            print("✅ " + ref)
        elif ns in declared:
            print(f"❌ missing var. prefix: ${{{ref}}} -> ${{var.{ref}}}")
        else:
            print("❌ unknown namespace: " + ref)
lint(BROKEN, declared={"catalog", "schema"})
```

## ⚠️ Common mistakes

- ❌ `${catalog}` instead of `${var.catalog}`: not a variable reference, and validate complains.
- ❌ Setting a value in `targets.dev.variables` for a name that is not declared at the top level.
- ❌ Expecting `--var` at deploy to change a run later: deploy-time values are baked in. Use the **same** way of passing values for `deploy` and `run`.
- ❌ A complex variable with a plain string as its default: validation fails.
- ⚠️ Committing `variable-overrides.json` with personal values: it is a local file; keep `.databricks/` in `.gitignore`.
- ✅ When in doubt, `bundle validate -o json` and read the resolved value.

## 🧭 Cheat sheet

| Goal | Write |
|---|---|
| Declare, optional / required | `variables: {x: {default: …}}` / no `default` |
| List or map | `type: complex` |
| Name → id | `lookup: {warehouse: "<name>"}` |
| Per environment | `targets.<t>.variables.x: …` |
| Per person / per CI run | `variable-overrides.json` / `BUNDLE_VAR_x` / `--var="x=…"` |
| See the result | `databricks bundle validate -o json` |
