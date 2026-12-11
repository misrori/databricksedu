---
title: "Final exam: Automated Deployment with Declarative Automation Bundles"
summary: Review what Professional-level questions ask about the REST API, the CLI and the SDK, databricks.yml, variables and their precedence, targets and deployment modes, templates, CI/CD with service principals and local development, the traps they like, and test yourself with 20 scenario questions across the whole course.
icon: 🎓
level: Advanced
minutes: 30
group: Final exam
kind: exam
tags: [Exam, Data Engineer Professional, Declarative Automation Bundles, CI/CD, Databricks CLI, Databricks SDK]
---
# Final exam: Automated Deployment with Declarative Automation Bundles

> Deployment questions at Professional level describe a team, a repository and a failure, then ask which setting, command or identity fixes it. The wrong answers are usually real features used in the wrong place.

**The one idea to remember:** for every scenario ask **which target** (and so which variables and mode), **who deploys and who runs** (a person or a service principal) and **what is resolved when** (`{{ }}` at init, `${ }` at deploy, `{{job.…}}` at run time).

## 📋 What the exam asks

| Topic | Typical question |
|---|---|
| Remote control | REST, CLI or SDK? which endpoint? how does the CLI authenticate? |
| databricks.yml | which mapping? `include`, `resources`, `targets`, `run_as`, `permissions` |
| Variables | where does the value come from? what wins? lookups, complex variables |
| Targets and modes | development vs production vs presets; what is merged, what is added |
| Commands | validate, deploy, run (by key), summary, destroy, generate, bind |
| CI/CD | which event deploys where, as which identity; tests; rollback |

## 🔄 The course in one picture

```viz flow
{"nodes": [{"icon": "📡", "title": "REST · CLI · SDK", "sub": "remote control", "color": "navy"},
           {"icon": "📄", "title": "databricks.yml", "sub": "resources as code", "color": "purple"},
           {"icon": "🔤", "title": "Variables + targets", "sub": "one bundle, many places", "color": "amber"},
           {"icon": "🚦", "title": "CI/CD", "sub": "PR, main, tag", "color": "green"},
           {"icon": "🧑‍💻", "title": "Local dev", "sub": "VS Code, Databricks Connect", "color": "teal"}],
 "steps": [{"label": "Remote", "focus": [0], "note": "Everything the UI does is a REST call. The CLI and the SDK wrap the same API, with auth, paging and waiting built in."},
           {"label": "Declare", "focus": [1], "note": "A bundle declares jobs and pipelines; deploy makes the workspace match, and the state remembers the ids."},
           {"label": "Vary", "focus": [2], "note": "Targets set variables, a mode or presets, and merged overrides. The job file is written once."},
           {"label": "Ship", "focus": [3], "note": "Tests and validate on a PR, stage on merge, prod on a tag, all as a service principal."},
           {"label": "Develop", "focus": [4], "note": "The IDE for writing and debugging, the bundle for deploying, CI for everything shared."}]}
```

## 📡 Remote control: the traps

- `Authorization: Bearer <token>` on every REST call. `GET /api/2.2/jobs/list`, `POST /api/2.2/jobs/run-now {"job_id": …}`, `GET /api/2.1/unity-catalog/catalogs`, `POST /api/2.0/sql/statements` with a `warehouse_id`.
- The CLI and the SDK read the **same** credentials: `DATABRICKS_HOST` + `DATABRICKS_TOKEN`, OAuth (`DATABRICKS_CLIENT_ID` / secret, or federation), or a profile in `~/.databrickscfg`.
- `databricks … --debug` prints the HTTP requests; `databricks api get /api/…` calls any endpoint.
- SDK list methods are **iterators that page for you**; `run_now(...).result()` **waits** for the run.

> 🎯 **Exam tip:** "a pipeline in CI must not use a person's token" → a **service principal** with OAuth M2M or workload identity federation. A PAT is a password of one person.

```docs
Databricks unified authentication | https://docs.databricks.com/aws/en/dev-tools/auth/unified-auth
```

## 📄 databricks.yml and variables: the traps

```viz table
{"title": "Where does ${var.schema} get its value? (first match wins)", "columns": ["source", "example"],
 "rows": [["command line", "--var=\"schema=ad_test\""],
          ["environment", "BUNDLE_VAR_schema=ad_test"],
          ["overrides file", ".databricks/bundle/<target>/variable-overrides.json"],
          ["the target", "targets.stage.variables.schema: ad_stage"],
          ["the default", "variables.schema.default: ad_dev"]],
 "steps": [{"label": "CLI", "note": "One-off overrides beat everything.", "hl": [0]},
           {"label": "CI", "note": "GitHub Actions sets `BUNDLE_VAR_catalog` from an environment variable.", "hl": [1]},
           {"label": "Target", "note": "The normal way an environment differs.", "hl": [3]},
           {"label": "Default", "note": "Used only when nothing else sets the variable. No default and no value: validate fails.", "hl": [4]}]}
```

- `lookup:` turns a **name** into an id at deploy time (cluster, warehouse, service principal, …); `type: complex` holds a mapping or list (a whole cluster spec).
- `${resources.pipelines.<key>.id}` connects a job task to a pipeline of the same bundle: the id exists only after deploy.
- Paths are relative to the **file** they are written in.

```docs
Substitutions and variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
```

## 🎯 Targets and modes: the traps

| | `mode: development` | no mode + `presets` | `mode: production` |
|---|---|---|---|
| Names | `[dev <short name>] …` | `name_prefix` | as written |
| Schedules, triggers | paused | `trigger_pause_status` | as written |
| Pipelines | `development: true` | `pipelines_development` | must be `false` |
| Checks | lock off, concurrent runs | as set | `run_as`/`permissions` or a principal, no `--cluster-id` |

- Overrides in `targets.<t>.resources` are **merged** by resource key and by `task_key`; an unknown `task_key` **adds** a task.
- Settings on a resource beat presets, presets beat the mode's defaults.

> 🎯 **Exam tip:** `mode: production` checks, it does not change who the job runs as. That is `run_as`.

```docs
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## ⌨️ Commands and templates: the traps

- `bundle run -t dev <resource key>`: the **key**, not the display name.
- `bundle validate -t prod -o json`: the merged, resolved configuration. Run it for **every** target in a PR.
- `bundle generate job --existing-job-id 123` writes YAML for a job made in the UI; `bundle deployment bind <key> 123` makes the bundle manage that existing job instead of creating a copy.
- `bundle destroy` deletes what the bundle deployed; tables a pipeline manages go with the pipeline.
- `bundle init <template> --config-file answers.json`: `{{ }}` is filled **once**, at init.

```docs
bundle commands | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
Migrate existing resources to a bundle | https://docs.databricks.com/aws/en/dev-tools/bundles/migrate-resources
```

## 🚦 CI/CD and local development: the traps

- PR: unit tests + validate (no deploy). Merge: deploy stage + run. Tag: deploy prod after a reviewer. Rollback: the old tag again; data is **not** rolled back.
- Workload identity federation: `id-token: write`, `DATABRICKS_AUTH_TYPE: github-oidc`, a federation policy matching the repository and environment. No stored secret.
- Unit tests check functions; pipeline expectations are integration tests; a job run in stage is the system test.
- Databricks Connect: local Python, remote Spark. The extension: targets, deploy, run in the IDE.

```docs
CI/CD with GitHub Actions | https://docs.databricks.com/aws/en/dev-tools/ci-cd/github
```

## 🧭 Cheat sheet

| If the scenario says... | Answer |
|---|---|
| same job, different schema per environment | a variable, set per target |
| each developer an isolated copy, nothing scheduled | `mode: development` |
| stage gets an extra task | `targets.stage.resources.jobs.<key>.tasks` with a new `task_key` |
| prod runs as a robot, people only view | `run_as` service principal + `permissions` CAN_VIEW, deployed by CI |
| a job built in the UI must come under the bundle | `bundle generate job` + `bundle deployment bind` |
| no secrets in GitHub | workload identity federation (`github-oidc`) |
