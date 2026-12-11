---
title: "A CI/CD project: tests, a pipeline and three workflows"
summary: Walk through cicd_project, a complete bundle with a tested Python package, a Lakeflow pipeline with integration checks, a job and three GitHub Actions workflows (pull request, main, release). Run its unit tests in this notebook, deploy it to dev, and learn how CI deploys stage and prod as a service principal without a stored secret.
icon: 🚦
level: Advanced
minutes: 45
group: Shipping it
kind: demo
tags: [CI/CD, GitHub Actions, Declarative Automation Bundles, pytest, Workload identity federation, Expectations]
---
# A CI/CD project: tests, a pipeline and three workflows

> The DevOps Engineering course put everything in one workflow file with a client secret. This project goes further: **three** levels of tests, **three** workflows with one job each, the prod target validated on every pull request, and **no secret at all** in GitHub: the service principal signs in with GitHub's own identity token.

**The one idea to remember:** each Git event has **one** job to do. A pull request proves the change (tests + validate every target), a merge to main deploys **stage** and runs it, a version tag deploys **that exact commit** to prod after a review. Rollback is the previous tag, deployed again.

## 🧭 Three levels of tests

```viz layers
{"layers": [{"icon": "🌐", "title": "System test", "sub": "the whole job runs in stage after each merge", "color": "green",
             "items": ["main.yml: bundle run -t stage health_cicd_job", "smoke_check.py: gold exists, matches silver"]},
            {"icon": "🔬", "title": "Integration tests", "sub": "inside the pipeline, on real data", "color": "amber",
             "items": ["integration_checks.py: expect_or_fail", "dev 7,500 rows, stage 35,000 rows, labels valid"]},
            {"icon": "🐍", "title": "Unit tests", "sub": "functions, no tables, seconds", "color": "blue",
             "items": ["tests/test_transforms.py with pytest", "on the GitHub runner AND as the job's first task"]}]}
```

From bottom to top: more realistic, slower, fewer. A bug in `age_group` should fail in seconds at the bottom, not after a pipeline run at the top.

```docs
CI/CD on Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/
Pipeline expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 📁 What is in the project

```viz tree
{"root": {"icon": "📦", "label": "cicd_project/", "sub": "bundle health_cicd = the root of a Git repository", "color": "navy",
  "children": [{"icon": "📄", "label": "databricks.yml", "sub": "variables, dev / stage / prod", "color": "purple"},
               {"icon": "📁", "label": "resources/", "color": "blue", "children": [
                 {"icon": "🔀", "label": "health_etl.pipeline.yml", "sub": "serverless, root_path ../src", "color": "blue"},
                 {"icon": "🗓️", "label": "health_etl.job.yml", "sub": "unit_tests → etl → smoke_check", "color": "blue"}]},
               {"icon": "📁", "label": "src/", "color": "green", "children": [
                 {"icon": "🐍", "label": "health_etl/transforms.py", "sub": "the logic", "color": "green"},
                 {"icon": "🔀", "label": "pipeline/", "sub": "bronze_silver.py, gold.sql, integration_checks.py", "color": "green"},
                 {"icon": "📓", "label": "notebooks/smoke_check.py", "color": "green"}]},
               {"icon": "🧪", "label": "tests/", "sub": "conftest.py, test_transforms.py, run_unit_tests.py", "color": "teal"},
               {"icon": "⚙️", "label": ".github/workflows/", "sub": "pr.yml, main.yml, release.yml", "color": "red"}]}}
```

The pipeline's `root_path: ../src` is added to `sys.path`, so `bronze_silver.py` simply does `from health_etl import transforms`: the pipeline runs the **same** functions the unit tests check.

```docs
Pipeline configuration in bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
```

## 🐍 Unit tests: here, on the runner, in the job

```viz code
title: tests/test_transforms.py (one test)
lang: python
---
def test_age_group_edges(spark):
    ages = [(17.0, "Unknown"), (18.0, "18-29"), (29.9, "18-29"),
            (30.0, "30-44"), (74.0, "60-74"), (75.0, "75+"), (None, "Unknown")]
    df = spark.createDataFrame([(a,) for a, _ in ages], "age double")
    got = df.select("age", transforms.age_group(F.col("age")).alias("age_group"))
    assertDataFrameEqual(got, spark.createDataFrame(ages, "age double, age_group string"))
---
1 | fixture | `spark` comes from `conftest.py`: the notebook's session in Databricks, local Spark on a runner.
2-3 | the edges | Off-by-one bugs live at 29.9 / 30 and 74 / 75. Test exactly there.
5 | the function | Only a column expression: no table, no path, no environment.
6 | compare | `assertDataFrameEqual` ignores row order and shows a diff when it fails.
```

The same tests run in three places: `pytest` on your laptop or a GitHub runner, the `unit_tests` task of the job, and right here:

```python run
# Run the project's unit tests in this notebook (serverless: the notebook's Spark session)
import os, subprocess, sys
try:
    import pytest
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "pytest==8.3.4"])
    import pytest
CICD = bundle_dir("cicd_project")
here = os.getcwd()
sys.dont_write_bytecode = True
os.chdir(CICD)                                  # pytest.ini: pythonpath = src, testpaths = tests
try:
    code = pytest.main(["-v", "-p", "no:cacheprovider"])
finally:
    os.chdir(here)
print("✅ all unit tests passed" if code == 0 else f"❌ pytest exit code {code}")
```

Expected: `5 passed`, then `✅ all unit tests passed`.

```docs
Testing with pytest and Databricks Connect | https://docs.databricks.com/aws/en/dev-tools/databricks-connect/python/testing
pytest usage | https://docs.pytest.org/en/stable/how-to/usage.html
```

## 🔬 Integration checks inside the pipeline

```viz code
title: src/pipeline/integration_checks.py
lang: python
---
target = spark.conf.get("target")
EXPECTED_ROWS = {"dev": 7_500, "stage": 35_000}

if target in EXPECTED_ROWS:
    @dp.materialized_view(name="ad_cicd_test_silver_rows")
    @dp.expect_or_fail("all_rows_arrived", f"total_rows = {EXPECTED_ROWS[target]}")
    def ad_cicd_test_silver_rows():
        return spark.read.table("ad_cicd_health_silver").agg(F.count("*").alias("total_rows"))

@dp.materialized_view(name="ad_cicd_test_gold_values")
@dp.expect_all_or_fail({"known_age_group": "age_group IN (...)", "no_empty_group": "visits > 0"})
def ad_cicd_test_gold_values(): ...
---
1 | per target | `configuration: {target: ${bundle.target}}` in the pipeline YAML puts the target here.
2-4 | known data | dev and stage hold fixed files, so the exact count is a test. Prod grows daily: no count check there.
6 | fail the update | `expect_or_fail` stops the pipeline update, the job's `etl` task fails, and so does the CI run.
10-12 | always | Valid labels and no empty group, in every environment, prod included.
```

Bronze uses `expect_all_or_drop` instead: a prod file with a few broken rows (`land_prod_day("2026-12-04", bad_rows=5)`) loses those rows, counted in the event log, and the pipeline keeps going.

```docs
Expectation recommendations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 🎯 Targets: who deploys where

| Target | Deployed by | Mode / presets | Runs as |
|---|---|---|---|
| dev | you (workspace or laptop) | `mode: development`, `ad_dev` | you |
| stage | `main.yml` on every merge | presets `[stage] `, paused, `ad_stage` | the CI service principal (it deployed) |
| prod | `release.yml` on a tag `v*` | `mode: production`, `ad_prod`, schedule 06:30 | `run_as: ${var.cicd_sp}` |

Stage and prod use `root_path: /Workspace/Users/${workspace.current_user.userName}/.bundle/...`. When CI deploys, the current user **is** the service principal, so that is its home folder: one copy, owned by CI. Prod `permissions` give the principal `CAN_MANAGE` and the group `users` `CAN_VIEW`: people look, CI changes.

> 🎯 **Exam tip:** "the prod job must keep running when the engineer who set it up leaves" → deployed by CI and `run_as` a **service principal**, never a personal identity.

```docs
Bundle run identity | https://docs.databricks.com/aws/en/dev-tools/bundles/run-as
Service principals for CI/CD | https://docs.databricks.com/aws/en/dev-tools/ci-cd/github
```

## 🔀 Three workflows, one job each

```viz flow
{"title": ".github/workflows/",
 "nodes": [{"icon": "🧪", "title": "pr.yml", "sub": "pytest + validate stage, prod", "color": "blue"},
           {"icon": "🎭", "title": "main.yml", "sub": "deploy + run stage", "color": "amber"},
           {"icon": "🏷️", "title": "release.yml", "sub": "deploy prod after review", "color": "green"},
           {"icon": "↩️", "title": "Rollback", "sub": "release.yml on an old tag", "color": "red"}],
 "edges": ["merge", "tag v1.4.0", "Run workflow"],
 "steps": [{"label": "Pull request", "focus": [0], "note": "Unit tests on the runner, then `bundle validate` for **both** stage and prod (a matrix). The resolved JSON is uploaded for the reviewer. Nothing is deployed."},
           {"label": "Merge to main", "focus": [1], "note": "Tests again, then `bundle deploy -t stage` and `bundle run -t stage health_cicd_job`: unit tests, pipeline with integration checks, smoke check. A failure fails the workflow."},
           {"label": "Tag", "focus": [2], "note": "A tag `v1.4.0` on the commit that passed stage. The job waits for a reviewer of the GitHub environment `production`, then validates and deploys prod."},
           {"label": "Rollback", "focus": [3], "note": "**Run workflow** on tag `v1.3.0`: the old definitions and code go back to prod. Data already written stays: restore with time travel or rerun."}]}
```

Trunk-based (this project: short branches, PRs into main, tags for releases) suits most data teams. GitFlow adds `dev` and `release` branches, each mapped to an environment; the bundle commands are the same, only the triggers differ.

```sim bundles-storyboard#cicd
title: From pull request to prod
height: 680
caption: Open a PR, merge it, tag a release, approve it, then roll back. Watch which workflow and which identity act.
```

```docs
Events that trigger workflows | https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax
Deployment environments | https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
```

## 🔐 No secrets: workload identity federation

```viz code
title: .github/workflows/release.yml (the parts that sign in)
lang: yaml
---
permissions:
  id-token: write
  contents: read
jobs:
  deploy-prod:
    if: startsWith(github.ref, 'refs/tags/v')
    environment: production
    env:
      DATABRICKS_AUTH_TYPE: github-oidc
      DATABRICKS_HOST: ${{ vars.DATABRICKS_HOST }}
      DATABRICKS_CLIENT_ID: ${{ vars.DATABRICKS_CLIENT_ID }}
      BUNDLE_VAR_catalog: ${{ vars.DATABRICKS_CATALOG }}
      BUNDLE_VAR_cicd_sp: ${{ vars.DATABRICKS_CLIENT_ID }}
    steps:
      - uses: databricks/setup-cli@v1.31.0
      - run: databricks bundle deploy -t prod
---
1-3 | id-token | The job may ask GitHub for a short-lived OIDC token about itself: repo, branch, environment.
6-7 | gate | Only tags; the `production` environment adds required reviewers.
9 | github-oidc | The CLI swaps GitHub's token for a Databricks token. A **federation policy** on the service principal decides which tokens it accepts (subject `repo:<org>/<repo>:environment:production`).
10-11 | no secret | Host and client id are plain variables. There is no `CLIENT_SECRET` to leak or rotate.
12-13 | BUNDLE_VAR_ | Environment variables set bundle variables: the catalog and the principal for `run_as`.
15 | pinned CLI | The same CLI version on every run; upgrade it in a pull request.
```

The older way, an OAuth secret of the principal in GitHub secrets (`DATABRICKS_CLIENT_SECRET`), still works and is what the DevOps course used. Both setups are admin tasks, so this lesson keeps them display-only.

```docs
Workload identity federation for GitHub Actions | https://docs.databricks.com/aws/en/dev-tools/auth/provider-github
OAuth token federation | https://docs.databricks.com/aws/en/dev-tools/auth/oauth-federation
OpenID Connect in GitHub Actions | https://docs.github.com/en/actions/concepts/security/openid-connect
```

## 🚀 Try it: deploy dev, run the whole job

What CI does to stage, you do to dev: open `cicd_project/databricks.yml`, **deployments** icon (🚀), target **dev**, **Deploy**. Or in a terminal: `databricks bundle deploy` then `databricks bundle run health_cicd_job`. The run takes a few minutes: pytest, then the pipeline, then the smoke check.

```python run
# Run the deployed dev job and look at the pipeline's tables
jid = None
for j in w.jobs.list():
    n = (j.settings.name if j.settings else "") or ""
    if n.startswith("[dev ") and "ad_cicd_health_" in n and j.creator_user_name == ME:
        jid = j.job_id
if jid is None:
    print("No dev job yet: deploy the dev target of cicd_project first.")
else:
    run_job(jid)
    show_tables("dev", like="ad_cicd_")
```

Expected: `SUCCESS` with `unit_tests`, `etl`, `smoke_check`; then `ad_cicd_health_bronze` and `ad_cicd_health_silver` with **7,500** rows, `ad_cicd_chol_by_age` with about 15 groups, and the two `ad_cicd_test_…` check tables.

```docs
bundle deploy and run | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## ✅ Practices that keep CI/CD healthy

- ✅ **Test at the lowest level that can catch the bug**: logic in functions, unit-tested in seconds.
- ✅ **Validate every target in each PR**, prod included: a prod-only typo should not wait for release day.
- ✅ **Promote commits, not rebuilds**: the tag names exactly the code and YAML that passed stage.
- ✅ **One identity for automation**: a service principal, federated, `run_as` in prod; people get `CAN_VIEW`.
- ✅ **Pin the tools** (CLI version, Python packages) and review upgrades like code.
- ❌ Deploying stage or prod from a laptop "just once": the next CI run silently overwrites it, and nobody knows what ran.
- ❌ Thinking a rollback restores **data**: it restores definitions and code only.

```docs
GitHub Actions for bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/ci-cd
```

## Exercise 1: which workflow runs?

For each event, predict the workflows (and jobs) that run: (a) push to `feature/x` with no PR, (b) PR from `feature/x` to main, (c) the PR is merged, (d) tag `v1.4.0` is pushed, (e) a PR that only breaks the prod target's YAML.

```python todo
# TODO: fill in, then compare with the "on:" and "if:" lines of the three files
runs = {"a": [], "b": [], "c": [], "d": [], "e": []}
```

```python solution
import yaml
for f in ("pr.yml", "main.yml", "release.yml"):
    wf = yaml.safe_load(open(f"{CICD}/.github/workflows/{f}"))
    print(f"{f:12} on={wf[True]}  jobs={list(wf['jobs'])}")      # PyYAML reads the key "on" as True
runs = {"a": [],                                                  # no trigger matches a feature branch push
        "b": ["pr.yml: unit-tests, validate (stage, prod)"],
        "c": ["main.yml: unit-tests, deploy-stage"],
        "d": ["release.yml: deploy-prod, after the production reviewer approves"],
        "e": ["pr.yml: validate (prod) fails, so the PR cannot merge if the check is required"]}
print(runs)
```

## Exercise 2: catch the bug before CI does

A colleague "simplified" `age_group`. Write one assertion with Spark that fails for this version and passes for the real one. **Predict** which ages it breaks first.

```python todo
from pyspark.sql import functions as F
def age_group_v2(c):                     # the colleague's version
    return (F.when(c < 30, "18-29").when(c < 45, "30-44").when(c < 60, "45-59")
             .when(c < 75, "60-74").otherwise("75+"))

# TODO: build a small DataFrame of ages and assert what age_group_v2 should return
```

```python solution
df = spark.createDataFrame([(17.0,), (None,), (30.0,)], "age double")
got = {r.age: r.g for r in df.select("age", age_group_v2(F.col("age")).alias("g")).collect()}
print(got)                               # {17.0: '18-29', None: '75+', 30.0: '30-44'}
assert got[30.0] == "30-44"
assert got[17.0] == "Unknown", "under 18 must be Unknown"   # fails: 17 becomes 18-29
# NULL also breaks: NULL < 30 is NULL, so every when() is skipped and NULL lands in "75+".
```

## 🧭 Cheat sheet

| Event | Workflow | Commands |
|---|---|---|
| PR to main | `pr.yml` | `pytest`, `bundle validate -t stage`, `-t prod`, `-o json` artifact |
| Merge to main | `main.yml` | `bundle deploy -t stage`, `bundle run -t stage health_cicd_job` |
| Tag `v*` | `release.yml` | reviewer, `bundle validate -t prod`, `bundle deploy -t prod` |
| Rollback | `release.yml` on an old tag | the same deploy, older commit |
| Sign-in | all | `DATABRICKS_AUTH_TYPE: github-oidc` + `id-token: write` + a federation policy |
| Clean up dev | terminal | `databricks bundle destroy --auto-approve` |
