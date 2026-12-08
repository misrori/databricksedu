---
title: "CI/CD with GitHub Actions and a service principal"
summary: Walk through the retail project's .github/workflows/deploy.yml - triggers, the unit-test job, bundle validate, deploy to staging with a smoke run, a tagged release to prod behind a required reviewer - and learn how to promote and roll back.
icon: 🚦
level: Intermediate
minutes: 26
group: Ship it
tags: [CI/CD, GitHub Actions, Service principal, Declarative Automation Bundles, Rollback]
---
# CI/CD with GitHub Actions and a service principal

> Until now, a person typed `bundle deploy`. In a team, nobody deploys staging or prod by hand: a **workflow** does it, on every merge and every release, as a **service principal**, with the same steps every time.

**The one idea to remember:** Git events drive deployments. A **pull request** is tested and validated, a **merge to main** deploys staging, a **version tag** deploys prod after an approval, and a **rollback** is the previous tag deployed again.

## 🛤️ Four Git events, four outcomes

```viz flow
{"title": ".github/workflows/deploy.yml",
 "nodes": [{"icon": "🧪", "title": "unit-tests", "sub": "pytest on the runner", "color": "teal"},
           {"icon": "✔️", "title": "validate", "sub": "bundle validate -t staging", "color": "blue"},
           {"icon": "🧪", "title": "deploy-staging", "sub": "deploy + run retail_job", "color": "amber"},
           {"icon": "🏭", "title": "deploy-prod", "sub": "deploy -t prod after approval", "color": "green"}],
 "edges": ["needs", "push to main", "tag v*"],
 "steps": [{"label": "Pull request", "focus": [0, 1], "note": "A PR to `main` runs the unit tests and validates the bundle. Nothing is deployed. Branch protection can require both checks before merge."},
           {"label": "Merge to main", "focus": [0, 1, 2], "note": "A push to `main` adds `deploy-staging`: deploy to staging, then `bundle run` as a smoke test. A failed run fails the workflow."},
           {"label": "Tag v1.4.0", "focus": [0, 1, 3], "note": "Pushing a tag `v*` runs `deploy-prod`. Its `environment: production` waits for a required reviewer in GitHub."},
           {"label": "Manual", "focus": [0, 1], "note": "`workflow_dispatch` adds a **Run workflow** button. Run it on a tag and `deploy-prod` runs for that tag: this is how you roll back."}]}
```

```docs
CI/CD on Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/
GitHub Actions with Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/github
```

## 📜 Triggers and shared settings

```viz code
title: deploy.yml (top)
lang: yaml
---
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]
    tags: ["v*"]
  workflow_dispatch:
concurrency:
  group: deploy-${{ github.ref }}
  cancel-in-progress: false
defaults:
  run:
    working-directory: retail_project
---
1-3 | pull_request | Runs for every PR that targets main.
4-6 | push | A merge to main, or a pushed tag such as v1.4.0.
7 | workflow_dispatch | A manual Run workflow button, for any branch or tag.
8-10 | concurrency | One deploy per ref at a time. A second one waits instead of cancelling a half-done deploy.
11-13 | defaults | Every `run:` step starts in the bundle folder.
```

```docs
Workflow syntax | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
Events that trigger workflows | https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
```

## 🧪 The unit-test job: no Databricks needed

```viz code
title: deploy.yml - jobs.unit-tests
lang: yaml
---
unit-tests:
  runs-on: ubuntu-latest
  steps:
    - uses: actions/checkout@v4
    - uses: actions/setup-python@v5
      with: {python-version: "3.12"}
    - uses: actions/setup-java@v4
      with: {distribution: temurin, java-version: "17"}
    - run: pip install -r requirements-dev.txt
    - run: pytest -v
---
2 | runner | A plain GitHub-hosted Linux machine.
5-8 | Python and Java | Local Spark needs a JVM. The real file writes `with:` over two lines.
9 | dependencies | `pyspark==4.0.1`, `pytest`, `pandas<3`, `pyarrow` from requirements-dev.txt.
10 | pytest | `pytest.ini` sets `pythonpath = src`; `conftest.py` starts a local Spark session. Fast, free, no credentials.
```

```docs
Building and testing Python | https://docs.github.com/en/actions/tutorials/build-and-test-code/python
pytest: how to invoke pytest | https://docs.pytest.org/en/stable/how-to/usage.html
```

## 🚀 Deploy jobs: the CLI as a service principal

```viz code
title: deploy.yml - jobs.deploy-prod
lang: yaml
---
deploy-prod:
  if: startsWith(github.ref, 'refs/tags/v')
  needs: validate
  runs-on: ubuntu-latest
  environment: production
  env:
    DATABRICKS_HOST: ${{ vars.DATABRICKS_HOST }}
    DATABRICKS_CLIENT_ID: ${{ secrets.DATABRICKS_CLIENT_ID }}
    DATABRICKS_CLIENT_SECRET: ${{ secrets.DATABRICKS_CLIENT_SECRET }}
  steps:
    - uses: actions/checkout@v4
    - uses: databricks/setup-cli@main
    - run: databricks bundle deploy -t prod --var="cicd_sp=${{ secrets.DATABRICKS_CLIENT_ID }}"
---
2 | only for tags | Branches never reach prod; only a version tag does.
3 | needs | Unit tests and validate must pass first.
5 | environment | The GitHub environment `production` has required reviewers: the job pauses until one approves.
6-9 | M2M auth | The CLI reads these variables: OAuth with the service principal, no personal token.
12 | setup-cli | Installs the Databricks CLI on the runner.
13 | deploy | The application id is passed as `cicd_sp`, so prod `run_as` and `permissions` name the same service principal.
```

`validate` and `deploy-staging` look the same, with `environment: staging`. Staging runs `databricks bundle deploy -t staging` and then `databricks bundle run -t staging retail_job`.

```docs
databricks/setup-cli action | https://github.com/databricks/setup-cli
OAuth M2M with a service principal | https://docs.databricks.com/aws/en/dev-tools/auth/oauth-m2m
Using secrets in GitHub Actions | https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets
```

## 🔧 One-time setup

These are admin tasks in Databricks and GitHub, so they stay display-only here:

1. **Databricks:** create a service principal `retail-cicd`, generate an OAuth secret, note its application id. Give it `USE CATALOG` and the schema privileges on `staging` and `prod`, and workspace access.
2. **GitHub → Settings → Environments:** `staging` and `production`. Each gets the variable `DATABRICKS_HOST` and the secrets `DATABRICKS_CLIENT_ID`, `DATABRICKS_CLIENT_SECRET`. `production` gets **required reviewers**.
3. **Branch protection on main:** require a PR, a review and the `unit-tests` and `validate` checks.

Newer workspaces can also use **workload identity federation**: GitHub's OIDC token is exchanged for a Databricks token, so no client secret is stored at all. Ask your admin whether it is enabled.

> 🎯 **Exam tip:** "manual approval before prod, everything else automatic" is **continuous delivery**. Without the gate it is **continuous deployment**. The gate here is a GitHub environment with required reviewers.

```docs
Service principals | https://docs.databricks.com/aws/en/admin/users-groups/service-principals
GitHub deployment environments | https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
Workload identity federation for GitHub | https://docs.databricks.com/aws/en/dev-tools/auth/provider-github
```

## 🎮 Play: push a change to prod

Push a good change, a bug the unit tests catch, and a bug only real data shows. Watch where each one stops. Then roll prod back.

```sim devops-storyboard#cicd
title: CI/CD from push to prod
height: 680
caption: Try all three changes, approve the gate, then press roll back prod.
```

## 🔙 Promotion and rollback

```viz timeline
{"title": "Releases of retail_project",
 "items": [{"label": "v1.3.0", "title": "In prod", "color": "green", "note": "Tagged commit, deployed by the service principal. The tag names exactly which code and YAML run in prod."},
           {"label": "main", "title": "Merge PR #43", "color": "blue", "note": "Staging gets the new code first and the smoke run passes on prod-like data."},
           {"label": "v1.4.0", "title": "Promote", "color": "teal", "note": "Promotion = tag the commit that passed staging. No rebuild: the same commit goes on."},
           {"label": "03:00", "title": "Gold looks wrong", "color": "red", "note": "The nightly run finishes, but revenue dropped. On-call decides to roll back."},
           {"label": "v1.3.0", "title": "Roll back", "color": "amber", "note": "**Run workflow** on tag v1.3.0: `deploy-prod` deploys the previous job, pipeline and code. Data already written is not undone: restore with Delta time travel or rerun."}]}
```

A roll-**forward** is the other option: `git revert` the bad commit, merge, tag `v1.4.1`.

```docs
GitHub releases and tags | https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases
bundle command group | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## Exercise 1: read the workflow from this notebook

The workflow file was installed next to the project. Print each job with its `if`, `needs`, `environment` and `run` commands.

```python todo
# TODO: find .github/workflows/deploy.yml next to retail_project, yaml.safe_load it,
#       and print each job's if / needs / environment / run steps
```

```python solution
import os, yaml
cands = [os.getcwd()]
try:
    cands.append("/Workspace" + os.path.dirname(dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()))
except Exception:
    pass
wf_path = next(os.path.join(c, ".github/workflows/deploy.yml") for c in cands
               if os.path.exists(os.path.join(c, ".github/workflows/deploy.yml")))
wf = yaml.safe_load(open(wf_path))
for name, job in wf["jobs"].items():
    runs = [s["run"] for s in job["steps"] if "run" in s]
    print(f"{name:15} if={job.get('if', '-')!s:45} needs={job.get('needs', '-')} env={job.get('environment', '-')}")
    for r in runs:
        print("    $", r)
```

Note: PyYAML reads the key `on:` as the boolean `True`. That is a YAML 1.1 quirk, not a bug in the file.

## Exercise 2: which jobs run?

For each event, predict which of the four jobs run: (a) a PR to main, (b) a push to `feature/x`, (c) a merge to main, (d) tag `v1.4.0`. Then check your answer against the `on:` block and the `if:` lines.

```python todo
# TODO: fill in the lists of job names
runs = {"a": [], "b": [], "c": [], "d": []}
```

```python solution
runs = {
    "a": ["unit-tests", "validate"],                       # pull_request to main
    "b": [],                                               # no trigger matches feature branches
    "c": ["unit-tests", "validate", "deploy-staging"],     # push to main
    "d": ["unit-tests", "validate", "deploy-prod"],        # tag v*: waits for the production reviewer
}
for k, v in runs.items():
    print(k, v)
```

## ⚠️ Common mistakes

- ❌ A personal PAT in the CI secrets. Use the service principal's client id and secret.
- ❌ Deploying prod from a branch. Only a tag (a fixed commit) should reach prod.
- ❌ Thinking rollback restores data. It restores definitions and code; data needs time travel or a rerun.
- ✅ Validate the prod target too: this workflow validates `-t staging` only, so a prod-only typo shows up at deploy time.

## 🧭 Cheat sheet

| Git event | Workflow jobs | Result |
|---|---|---|
| PR to main | unit-tests, validate | checks on the PR |
| Push to main | + deploy-staging | staging deployed and smoke-run |
| Tag `v*` | + deploy-prod | prod after approval |
| Run workflow on an old tag | + deploy-prod | rollback |
