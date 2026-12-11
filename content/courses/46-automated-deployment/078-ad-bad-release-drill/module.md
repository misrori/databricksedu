---
title: "Lab: a bad release drill, roll back code and data"
summary: "Promote one bundle from dev to prod, watch a release candidate fail to deploy and prove that prod did not change, then ship a release that deploys fine and writes wrong rows. Detect it with the data checks of lesson 075, roll back the code by redeploying the last good tag, roll back the data with RESTORE (or a targeted fix when good writes came after), rebuild gold, validate, and write the runbook."
icon: ⏪
level: Advanced
minutes: 55
group: Reliability and recovery
kind: lab
tags: [Declarative Automation Bundles, Rollback, RESTORE, Time travel, Clone, Incident response, Data quality]
---
# Lab: a bad release drill, roll back code and data

> Release v2 of the health job adds an education label. Its first candidate does not even deploy to prod. The fixed candidate deploys, runs green, and writes duplicate visits and visits without a date into prod. Your job: find it, undo it, prove it, and make the next one cheaper.

**The one idea to remember:** a failed **deploy** changes nothing, a bad **release** changes data. Redeploying the last good tag fixes the code; the rows the bad release wrote stay until you **restore or repair** them, and only the data checks can say you are done.

## 🗺️ The drill

```viz flow
{"title": "release_drill: one bundle, dev and prod, four tags",
 "nodes": [{"icon": "🧪", "title": "v1 in dev", "sub": "deploy, run, check", "color": "teal"},
           {"icon": "🏭", "title": "v1 in prod", "sub": "same files, good data", "color": "green"},
           {"icon": "🧱", "title": "v2-rc1", "sub": "prod deploy fails", "color": "amber"},
           {"icon": "🔥", "title": "v2", "sub": "deploys, writes wrong rows", "color": "red"},
           {"icon": "⏪", "title": "Recover", "sub": "code, data, checks", "color": "navy"}],
 "edges": ["promote", "next release", "fixed config", "rollback"],
 "steps": [{"label": "Promote", "focus": [0, 1], "note": "The **same** bundle goes to dev, then to prod. Only the target changes: schema, mode, permissions."},
           {"label": "Failed deploy", "focus": [2], "note": "A new variable without a value in prod. Validation stops the deploy. You prove that the job and every table in prod are unchanged."},
           {"label": "Bad release", "focus": [3], "note": "Config fixed, the deploy succeeds, the run is green. A lookup with a duplicate code and a dropped filter write wrong rows to silver and gold."},
           {"label": "Recover", "focus": [4], "note": "Detect with the checks, redeploy v1, RESTORE silver to the pre-release version, rerun, validate. Then the runbook and a gate for v3."}]}
```

You deploy from the workspace (the **Deployments** pane) or a terminal, like lesson 050. Every run takes one to three minutes on serverless. Nothing in this bundle has a schedule: you start every run yourself.

```docs
Deploy bundles from the workspace | https://docs.databricks.com/aws/en/dev-tools/bundles/workspace-deploy
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 📁 The bundle and its tags

```viz tree
{"root": {"icon": "📦", "label": "release_drill/", "sub": "bundle ad_release_drill", "color": "navy",
  "children": [{"icon": "📄", "label": "databricks.yml", "sub": "the checked-out tag", "color": "purple"},
               {"icon": "🏷️", "label": "tags/", "sub": "v1.yml, v2-rc1.yml, v2.yml, v3.yml", "color": "amber"},
               {"icon": "📁", "label": "src/", "color": "green", "children": [
                 {"icon": "🐍", "label": "bronze.py", "sub": "COPY INTO, strings", "color": "bronze"},
                 {"icon": "🐍", "label": "silver_v1.py / silver_v2.py", "sub": "MERGE new files by id", "color": "silver"},
                 {"icon": "🐍", "label": "gold.py", "sub": "recomputed + release log", "color": "gold"},
                 {"icon": "✅", "label": "data_checks.py + validate.py", "sub": "lesson 075's checks, a job task in v3", "color": "teal"}]}]}}
```

In Git a release is a **tag**, and a rollback is `git checkout v1 && databricks bundle deploy -t prod` (or the release workflow of lesson 080 run on the old tag). A notebook cannot run Git, so `checkout("v1")` below copies `tags/v1.yml` over `databricks.yml`. Each tag points at its own silver file, which is what a different commit of `src/silver.py` would be.

```python run
# The drill bench: your catalog for both targets, landing volumes, checkout(), drill_land(), the checks
import importlib, os, shutil, sys, yaml
from datetime import date

DRILL = bundle_dir("release_drill")
for t in ("dev", "prod"):
    write_bundle_overrides("release_drill", t, catalog=CATALOG)
sys.path.insert(0, f"{DRILL}/src")
import data_checks as dc
importlib.reload(dc)

FQ  = {env: f"`{CATALOG}`.`{SCHEMAS[env]}`" for env in ("dev", "prod")}
RAW = {env: f"/Volumes/{CATALOG}/{SCHEMAS[env]}/ad_drill_raw" for env in ("dev", "prod")}

def checkout(tag):
    """'git checkout <tag>', the course way: tags/<tag>.yml becomes databricks.yml."""
    shutil.copy(f"{DRILL}/tags/{tag}.yml", f"{DRILL}/databricks.yml")
    cfg = yaml.safe_load(open(f"{DRILL}/databricks.yml"))
    tasks = cfg["resources"]["jobs"]["drill_job"]["tasks"]
    print(f"checked out {tag}: release = {cfg['variables']['release']['default']}, tasks",
          [f"{t['task_key']}:{t['notebook_task']['notebook_path'].rsplit('/', 1)[-1]}" for t in tasks])

def drill_land(env, day, rows, bad_rows=0):
    """One daily file in ad_drill_raw, as the source system sends it. bad_rows blank the date of a few rows."""
    d = date.fromisoformat(day)
    first = (1 if env == "dev" else 900_001) + (d - date(2026, 12, 1)).days * rows
    data = health_rows(rows, f"drill-{env}-{day}", first, [d], anonymise=(env == "dev"))
    for k in range(bad_rows):
        data[k * (rows // bad_rows)].update({"PII": "", "date": ""})
    write_health_csv(f"{RAW[env]}/{day}_health.csv", data, overwrite=True)
    print(f"{env}: {day}_health.csv, {rows:,} rows ({bad_rows} without a date)")

def drill_jobs():
    out = {}
    for j in w.jobs.list():
        n = (j.settings.name if j.settings else "") or ""
        if "ad_drill_health_" in n and j.creator_user_name == ME:
            out["dev" if n.startswith("[dev ") else "prod"] = j.job_id
    return out

def drill_checks(env, version=None):
    """Lesson 075's checks for the drill tables of one environment (silver at a given version if asked)."""
    fq = FQ[env]
    expected = spark.sql(f"SELECT count(DISTINCT ID) FROM {fq}.ad_drill_bronze "
                         f"WHERE ID IS NOT NULL AND date IS NOT NULL").first()[0]
    newest = max(f[:10] for f in os.listdir(RAW[env]) if f.endswith("_health.csv"))
    res = (dc.check_load(spark, f"{fq}.ad_drill_bronze", RAW[env])
           + dc.check_table(spark, f"{fq}.ad_drill_silver", key="id", required=["visit_date", "age", "bmi", "high_bp"],
                            expected_rows=expected, fresh_col="visit_date", fresh_min=newest, version=version))
    if version is None:
        res += dc.check_sum(spark, "gold visits = silver rows", f"SELECT sum(visits) FROM {fq}.ad_drill_gold_daily",
                            spark.table(f"{fq}.ad_drill_silver").count())
    return dc.report(res, f"{env} data checks" + (f" (silver version {version})" if version is not None else ""))

checkout("v1")
```

Expected: `checked out v1: release = v1, tasks ['bronze:bronze.py', 'silver:silver_v1.py', 'gold:gold.py']`.

```docs
Bundle configuration | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
```

## 🧪 Task 1: land the data, start clean

Dev gets two small days, prod three days of 5,000 visits. The cell drops the drill tables first, so you can run the whole drill again.

```python run
# Start clean: drop the ad_drill_* tables, empty the landing folders, land the files
for env in ("dev", "prod"):
    spark.sql(f"CREATE VOLUME IF NOT EXISTS {FQ[env]}.ad_drill_raw")
    for f in os.listdir(RAW[env]):
        os.remove(f"{RAW[env]}/{f}")
    for t in ("ad_drill_bronze", "ad_drill_silver", "ad_drill_gold_daily", "ad_drill_runs", "ad_drill_silver_pre_v2"):
        spark.sql(f"DROP TABLE IF EXISTS {FQ[env]}.{t}")
for day in ("2026-12-01", "2026-12-02"):
    drill_land("dev", day, 1_000)
for day in ("2026-12-01", "2026-12-02", "2026-12-03"):
    drill_land("prod", day, 5_000)
```

## 🚀 Task 2: release v1 to dev, run, check

1. Open the `release_drill` folder next to this notebook, open `databricks.yml`, click the **deployments** icon (🚀).
2. Target **dev** → **Deploy**. Terminal: `databricks bundle deploy -t dev`.
3. Run the cell: it runs the dev job and the checks.

```python run
# Run v1 in dev, then the data checks
JOBS = drill_jobs()
if "dev" not in JOBS:
    print("No dev job yet: deploy the dev target of release_drill first.")
else:
    run_job(JOBS["dev"])
    drill_checks("dev")
```

Expected: `SUCCESS` for `bronze`, `silver`, `gold`, then every check ✅: 2 files, 2,000 rows, 0 duplicates, 0 NULLs, newest `2026-12-02`, gold 2,000.

```docs
bundle deploy and run | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
```

## 🏭 Task 3: promote v1 to prod

Promotion means **the same files** with another target. Do not edit anything: in the Deployments pane pick **prod** → **Deploy** (terminal: `databricks bundle deploy -t prod`). Production mode checks the config first: no `[dev]` prefix, fixed `root_path`, `permissions` set.

```python run
# Run v1 in prod, check it, and read the release log
JOBS = drill_jobs()
if "prod" not in JOBS:
    print("No prod job yet: deploy the prod target of release_drill first.")
else:
    run_job(JOBS["prod"])
    drill_checks("prod")
    display(spark.sql(f"SELECT release, target, silver_rows, gold_visits, silver_version, run_ts "
                      f"FROM {FQ['prod']}.ad_drill_runs ORDER BY run_ts"))
```

Expected: every check ✅ with 15,000 rows and newest `2026-12-03`; the release log has one line `v1, prod, 15000, 15000, 1`. That `silver_version` is the version a rollback of the **next** release goes back to.

```sim bundles-storyboard#deploy
title: Validate, deploy, run
height: 680
caption: Deploy, change, redeploy: watch what the state records and what a redeploy of older files changes.
```

## 🧱 Task 4: a deploy that fails

Release candidate `v2-rc1` adds a failure email to `${var.on_call}`. The variable has no default; dev sets it, **prod forgot**. Take a fingerprint of prod, check out the candidate, and try to deploy prod.

```python run
# Fingerprint prod (job + table versions), then check out v2-rc1
def prod_fingerprint():
    s = w.jobs.get(drill_jobs()["prod"]).settings
    fp = {"release": {p.name: p.default for p in s.parameters}["release"],
          "tasks": {t.task_key: t.notebook_task.notebook_path.rsplit("/", 1)[-1] for t in s.tasks},
          "email": bool(s.email_notifications and s.email_notifications.on_failure)}
    for t in ("ad_drill_bronze", "ad_drill_silver", "ad_drill_gold_daily"):
        fp[t] = spark.sql(f"DESCRIBE HISTORY {FQ['prod']}.{t} LIMIT 1").first()["version"]
    return fp

BEFORE = prod_fingerprint()
print("prod before:", BEFORE)
checkout("v2-rc1")
```

Now **Deploy** target **prod** (terminal: `databricks bundle validate -t prod`, then `deploy`). The validation fails: `on_call` has no value in prod. Read the message, close the dialog without deploying, then prove nothing moved:

```python run
# Same fingerprint after the failed deploy?
AFTER = prod_fingerprint()
for k in BEFORE:
    print(f"{'✅' if BEFORE[k] == AFTER[k] else '❌'} {k:22} {AFTER[k]}")
print("prod unchanged" if BEFORE == AFTER else "prod CHANGED: did the deploy succeed?")
```

Expected: every line ✅, `release v1`, `silver: silver_v1`, `email False`. Deploying `v2-rc1` to **dev** would succeed, which is why the pull request workflow of lesson 080 validates **every** target, prod included.

```viz compare
{"title": "Failed deploy or bad release?",
 "items": [{"icon": "🧱", "title": "The deploy fails", "sub": "validate or deploy returns an error", "color": "amber",
            "points": ["missing variable, bad `${...}` reference, a production-mode check, a permission", "✅ validation errors: nothing uploaded, nothing changed", "⚠️ an error half way through the deploy can leave some resources updated: redeploy the last good tag", "fix, redeploy; `--force-lock` only for a stale lock"]},
           {"icon": "🔥", "title": "The release is bad", "sub": "deploy and run succeed", "color": "red",
            "points": ["wrong filter, join, type or mapping", "❌ wrong rows in prod tables", "❌ downstream tables and dashboards read them", "needs a code rollback **and** a data rollback"]}]}
```

```docs
Bundle variables | https://docs.databricks.com/aws/en/dev-tools/bundles/variables
Bundle deployment history | https://docs.databricks.com/aws/en/dev-tools/bundles/deployments
```

## 🔥 Task 5: release v2, the bad one

`v2` sets `on_call` in prod. Before you deploy, take the two things a rollback will need: the **pre-release version** of silver and a **snapshot**. Then check out v2.

```python run
# Before the release: note the silver version, snapshot silver, check out v2
PRE = spark.sql(f"DESCRIBE HISTORY {FQ['prod']}.ad_drill_silver LIMIT 1").first()["version"]
spark.sql(f"CREATE OR REPLACE TABLE {FQ['prod']}.ad_drill_silver_pre_v2 DEEP CLONE {FQ['prod']}.ad_drill_silver")
print(f"pre-release silver version: {PRE}   snapshot: ad_drill_silver_pre_v2")
checkout("v2")
```

**Deploy** target **prod**: it succeeds this time. Overnight a new daily file arrives, with five broken rows, and the job runs:

```python run
# The night: a new file lands in prod, the v2 job runs
drill_land("prod", "2026-12-04", 5_000, bad_rows=5)
JOBS = drill_jobs()
run_job(JOBS["prod"])
print(prod_fingerprint())
```

Expected: `SUCCESS` for all three tasks, and the fingerprint now says `release v2`, `silver: silver_v2`, `email True`. Green. Open `src/silver_v2.py` and look for the two bugs before you go on.

## 🔎 Task 6: detect and assess

The same checks as every day. Then the assessment: **which** versions the release wrote, **how many** rows are wrong, and **who** read them.

```python run
# Detect: lesson 075's checks against prod
drill_checks("prod")
```

Expected: ❌ `row count` about 20,830 instead of 19,995, ❌ `duplicate id` about 830, ❌ `NULL visit_date` 5 or a few more. ✅ files, freshness, and ✅ `gold visits = silver rows`: gold is consistent with silver, and therefore just as wrong.

```python run
# Assess: what v2 wrote, in which silver versions, and what read it
display(spark.sql(f"DESCRIBE HISTORY {FQ['prod']}.ad_drill_silver")
        .where(f"version > {PRE}").selectExpr("version", "timestamp", "operation",
               "operationMetrics['numTargetRowsInserted'] AS inserted"))
display(spark.sql(f"""
    SELECT release, count(*) AS n_rows, count(*) - count(DISTINCT id) AS extra_copies,
           count_if(visit_date IS NULL) AS no_date, count(DISTINCT education_label) AS labels
    FROM {FQ['prod']}.ad_drill_silver GROUP BY release"""))
display(spark.sql(f"SELECT * FROM {FQ['prod']}.ad_drill_gold_daily WHERE visit_date IS NULL OR visit_date = '2026-12-04'"))
```

Expected: after `PRE` the history holds only v2's commits (`ADD COLUMNS`, `MERGE`): **no good write came after the release**. The `v2` rows have the extra copies and the missing dates (code 6 is in the lookup twice). Gold has a `NULL` date and inflated `2026-12-04` counts. In a real incident, **stop** first: pause the trigger and cancel active runs, so the bad release writes no more.

> 🎯 **Exam tip:** "redeployed the previous version, but the report is still wrong" → the code rollback restored **definitions**, not **data**. Restore or repair the tables, then rerun downstream.

```docs
Work with table history | https://docs.databricks.com/aws/en/delta/history
```

## ⏪ Task 7: roll back the code

Check out the last good tag and deploy prod. In CI: run the release workflow on tag `v1` (lesson 080), or `git revert` the bad commit and tag `v2.0.1`: rolling **forward** keeps the history honest.

```python run
# git checkout v1, the course way. Then Deploy target prod.
checkout("v1")
```

**Deploy** target **prod**, then check that the job is v1 again:

```python run
# The prod job after the code rollback
print(prod_fingerprint())
```

Expected: `release v1`, `silver: silver_v1`, `email False`. The deploy is declarative: what is not in tag v1 (the email) is removed. The **tables** still hold v2's rows: the silver version is still the bad one.

## 🩹 Task 8: choose the data rollback

```viz table
{"title": "Data rollback options for a plain Delta table", "columns": ["option", "use it when", "watch out"],
 "rows": [["`RESTORE ... VERSION AS OF <pre>`", "nothing good was written after the release", "❌ also removes good later writes"],
          ["targeted `DELETE` / `MERGE`", "good writes came after; bad rows can be named (`release = 'v2'`)", "⚠️ needs a marker or a diff"],
          ["copy back the snapshot", "history is vacuumed, or the table was rewritten", "⚠️ only if taken before the release"],
          ["rebuild from bronze", "bad rows cannot be named", "⚠️ bronze must hold every file"],
          ["rebuild downstream", "always, after silver changed", "✅ here: gold is recomputed on every run"]],
 "steps": [{"label": "RESTORE", "note": "This drill: after `PRE` only v2 wrote to silver. RESTORE removes exactly those commits, the added column too.", "hl": [0]},
           {"label": "Targeted", "note": "If a v1 run or a data steward wrote after v2, RESTORE would lose that. Delete what v2 wrote and let v1 reprocess it: Exercise 1.", "hl": [1]},
           {"label": "Snapshot", "note": "The deep clone does not depend on the table's history or files. Copy it back with `INSERT OVERWRITE`.", "hl": [2]},
           {"label": "Downstream", "note": "Gold is rebuilt from silver on every run, so the rerun fixes it. An incremental gold would need its own RESTORE.", "hl": [4]}]}
```

Silver records its progress **in its own rows** (`file_name`). After a RESTORE, the next run sees that `2026-12-04_health.csv` is not in silver and processes it again, with v1. A streaming checkpoint would not move back with RESTORE: that is the gap Rewind closes for pipelines.

```docs
RESTORE | https://docs.databricks.com/aws/en/sql/language-manual/delta-restore
Clone a table | https://docs.databricks.com/aws/en/tables/operations/clone
```

## ▶️ Task 9: restore, replay, validate

```python run
# Data rollback: RESTORE silver to the pre-release version, then rerun the (v1) job
spark.sql(f"RESTORE TABLE {FQ['prod']}.ad_drill_silver TO VERSION AS OF {PRE}")
print("silver columns now:", spark.table(f"{FQ['prod']}.ad_drill_silver").columns)
run_job(drill_jobs()["prod"])
```

Expected: no `education_label` column any more (RESTORE brings back the schema too), then `SUCCESS`.

```python run
# Validate: the checks, the snapshot diff, the release log
ok = drill_checks("prod")
display(spark.sql(f"""
    SELECT 'in silver, not in snapshot' AS side, file_name, count(*) AS n_rows FROM
      (SELECT * FROM {FQ['prod']}.ad_drill_silver EXCEPT ALL SELECT * FROM {FQ['prod']}.ad_drill_silver_pre_v2)
    GROUP BY file_name
    UNION ALL
    SELECT 'in snapshot, not in silver', file_name, count(*) FROM
      (SELECT * FROM {FQ['prod']}.ad_drill_silver_pre_v2 EXCEPT ALL SELECT * FROM {FQ['prod']}.ad_drill_silver)
    GROUP BY file_name"""))
display(spark.sql(f"SELECT release, silver_rows, gold_visits, silver_version, run_ts FROM {FQ['prod']}.ad_drill_runs ORDER BY run_ts"))
print("✅ recovered: resume the schedule, tell the report owners about 2026-12-04" if ok else "❌ not yet")
```

Expected: every check ✅ with **19,995** rows; the diff shows only `2026-12-04_health.csv` with 4,995 rows on the first side and nothing on the second; the release log ends `v1, 19995, 19995`. The bad version is still in the history, so you can still show consumers what they saw.

## 📋 Task 10: the runbook

```viz flow
{"title": "After a bad release",
 "nodes": [{"icon": "⏸️", "title": "Stop", "sub": "pause, cancel runs", "color": "gray"},
           {"icon": "🔎", "title": "Assess", "sub": "checks, history, lineage", "color": "amber"},
           {"icon": "⏪", "title": "Code", "sub": "redeploy last good tag", "color": "blue"},
           {"icon": "🩹", "title": "Data", "sub": "restore or repair, rebuild downstream", "color": "purple"},
           {"icon": "✅", "title": "Validate", "sub": "then resume, tell consumers", "color": "green"}],
 "steps": [{"label": "Stop", "focus": [0], "note": "Every run of a bad release writes more. Pause first, investigate second."},
           {"label": "Assess", "focus": [1], "note": "Which tag, which tables, which versions since the pre-release version, how many rows, who reads them."},
           {"label": "Code", "focus": [2], "note": "Release workflow on the old tag, or a revert and a new tag. Never hand-edit the prod job."},
           {"label": "Data", "focus": [3], "note": "RESTORE if nothing good came after; else a targeted fix by release marker; snapshot or rebuild as fallbacks. Then downstream."},
           {"label": "Validate", "focus": [4], "note": "The same checks as every day, a diff against the snapshot. Only then resume the schedule."}]}
```

Write it down where the on-call engineer will find it. A runbook for this job fits in a table:

| Step | For `ad_drill_health` |
|---|---|
| Before each release | note silver's version, `DEEP CLONE` silver, validate **every** target in the PR |
| Detect | `drill_checks` (or the v3 gate task) after every run |
| Code rollback | release workflow on the last good tag; `prod_fingerprint` shows the old release |
| Data rollback | `RESTORE` to the noted version if only the release wrote since; else `DELETE ... WHERE release = '<bad>'` |
| Replay | rerun the job: silver reprocesses the files it no longer holds, gold is recomputed |
| Done when | all checks ✅, diff vs snapshot = only new files, consumers told which dates changed |

## 🛡️ Make the next one cheaper

The cheapest bad release is one whose wrong rows never reach gold. Tag `v3` puts the checks **into the job**: a `validate` task between silver and gold. When it fails, gold does not run (its dependency failed), and the dashboards keep yesterday's numbers.

```viz code
title: tags/v3.yml (the tasks)
lang: yaml
---
tasks:
  - task_key: bronze
    notebook_task: {notebook_path: ./src/bronze.py}
  - task_key: silver
    depends_on: [{task_key: bronze}]
    notebook_task: {notebook_path: ./src/silver_v1.py}
  - task_key: validate
    depends_on: [{task_key: silver}]
    notebook_task: {notebook_path: ./src/validate.py}
  - task_key: gold
    depends_on: [{task_key: validate}]
    notebook_task: {notebook_path: ./src/gold.py}
---
4-6 | the code | v3 goes back to silver_v1: the label waits for a lookup without duplicates.
7-9 | the gate | `validate.py` imports `data_checks` and calls `gate()`, which raises when a check fails.
10-12 | publish | gold depends on validate: no green checks, no new gold.
```

- **Write-audit-publish** goes one step further: write into a staging table or schema, audit it, then publish with a swap or a MERGE. It is a team pattern, not a Databricks feature: the same bundle with a staging target or a staging table is enough.
- **Retention**: RESTORE and time travel need the history: `delta.logRetentionDuration` (30 days by default) and `delta.deletedFileRetentionDuration` (7 days by default) must outlast the time it takes to notice a bug.
- **Promote, do not rebuild**: the tag that passed dev and stage is the one that goes to prod.

```sim bundles-storyboard#cicd
title: From pull request to prod, and back
height: 680
caption: Open a PR, merge, tag, approve, then roll back to the previous tag. Watch which workflow and identity act.
```

```docs
Conditional tasks and run if | https://docs.databricks.com/aws/en/jobs/conditional-tasks
GitHub Actions for bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/ci-cd
VACUUM and retention | https://docs.databricks.com/aws/en/sql/language-manual/delta-vacuum
```

## 🔀 Declarative Pipelines tables are different

This drill used plain Delta tables, written by notebooks. When the bad release is a **pipeline**, the tables are streaming tables and materialized views, and the pipeline owns their state.

```viz compare
{"title": "The same incident in a Lakeflow Spark Declarative Pipeline",
 "items": [{"icon": "🏗️", "title": "Full refresh selection", "sub": "rebuild chosen tables", "color": "red",
            "points": ["✅ rebuilds from the current (rolled back) code", "⚠️ downstream tables refresh too", "❌ loses what the source no longer keeps"]},
           {"icon": "⏮️", "title": "Rewind (Beta)", "sub": "the pipeline's undo", "color": "purple",
            "points": ["✅ tables, offsets and state go back together", "⚠️ Beta: Preview channel, rewind points kept 7 days", "❌ restores no code or config: redeploy the tag too"]},
           {"icon": "🚫", "title": "Not the Delta tools", "sub": "RESTORE, targeted DML", "color": "gray",
            "points": ["❌ materialized views have no time travel", "❌ RESTORE on streaming tables is reported not to work: test first", "⚠️ the next refresh overwrites manual DML on an MV"]}]}
```

The **Failed releases** module in the library has the full table per table type and the Rewind request; the **Pipeline recovery** module covers full refresh and backfill flows.

```docs
Rewind and replay a pipeline (Beta) | https://docs.databricks.com/aws/en/ldp/rewind
Full refresh of streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
Pipeline updates and refresh selection | https://docs.databricks.com/aws/en/ldp/updates
```

## Exercise 1: good writes after the bad release

Suppose a data steward corrected patient `900001`'s BMI **after** v2 ran. That write is good, and bronze does not have it. On a copy of silver at the **bad** version, compare what RESTORE would keep with what a targeted fix keeps. **Predict** first: after each option, what is patient 900001's BMI?

```python todo
# Uses the prod drill tables of the lab notebook (run it first)
import importlib, sys
sys.path.insert(0, f"{bundle_dir('release_drill')}/src")
import data_checks as dc
importlib.reload(dc)
P = f"`{CATALOG}`.`{SCHEMAS['prod']}`"
runs = spark.sql(f"SELECT release, silver_version FROM {P}.ad_drill_runs ORDER BY run_ts").collect()
BAD = next(r.silver_version for r in runs if r.release == "v2")
PRE = [r.silver_version for r in runs if r.release == "v1" and r.silver_version < BAD][-1]

spark.sql(f"DROP TABLE IF EXISTS {P}.ad_drill_ex_fix")            # a clone cannot be CREATE OR REPLACEd
spark.sql(f"CREATE TABLE {P}.ad_drill_ex_fix SHALLOW CLONE {P}.ad_drill_silver VERSION AS OF {BAD}")
spark.sql(f"UPDATE {P}.ad_drill_ex_fix SET bmi = 31.4 WHERE id = 900001")    # the steward's correction

# TODO 1: your prediction for both options, as a comment
# TODO 2: option A, what RESTORE to PRE gives: read bmi of id 900001 from ad_drill_silver VERSION AS OF PRE
# TODO 3: option B on ad_drill_ex_fix: DELETE the rows v2 wrote, then insert the correct rows of
#         2026-12-04_health.csv from the repaired ad_drill_silver (name the columns: the clone has education_label)
# TODO 4: dc.check_table on ad_drill_ex_fix (key id, required visit_date, expected_rows 19995) and bmi of 900001
```

```python solution
# Prediction: RESTORE gives the old BMI (the correction is lost); the targeted fix keeps 31.4
print("A, RESTORE:", spark.sql(f"SELECT bmi FROM {P}.ad_drill_silver VERSION AS OF {PRE} WHERE id = 900001").first()[0])

spark.sql(f"DELETE FROM {P}.ad_drill_ex_fix WHERE release = 'v2'")
cols = "id, visit_date, age, age_group, bmi, high_bp, cholest_label, income, file_name, release, processed_ts"
spark.sql(f"""INSERT INTO {P}.ad_drill_ex_fix ({cols})
              SELECT {cols} FROM {P}.ad_drill_silver WHERE file_name = '2026-12-04_health.csv'""")
dc.report(dc.check_table(spark, f"{P}.ad_drill_ex_fix", key="id", required=["visit_date"], expected_rows=19_995),
          title="targeted fix")
print("B, targeted:", spark.sql(f"SELECT bmi FROM {P}.ad_drill_ex_fix WHERE id = 900001").first()[0])   # 31.4
# The release column made the bad rows nameable. Without it, the diff against the snapshot names them.
# If your workspace does not allow SHALLOW CLONE, use DEEP CLONE: same result, a full copy.
```

## Exercise 2: would a gate have stopped v2?

Run the checks against silver **at the bad version**, the state v2 left behind. Then read `tags/v3.yml`. **Predict** which tasks of a v3-style job would have run that night, and which tables would hold wrong rows.

```python todo
# Uses the prod drill tables of the lab notebook
import importlib, sys, yaml
sys.path.insert(0, f"{bundle_dir('release_drill')}/src")
import data_checks as dc
importlib.reload(dc)
P = f"`{CATALOG}`.`{SCHEMAS['prod']}`"
BAD = spark.sql(f"SELECT max(silver_version) FROM {P}.ad_drill_runs WHERE release = 'v2'").first()[0]

# TODO 1: dc.check_table on ad_drill_silver with version=BAD (key id, required visit_date,
#         expected_rows: count(DISTINCT ID) of valid rows in ad_drill_bronze)
# TODO 2: print the task keys and depends_on of tags/v3.yml, then write your prediction as a comment
```

```python solution
expected = spark.sql(f"SELECT count(DISTINCT ID) FROM {P}.ad_drill_bronze "
                     f"WHERE ID IS NOT NULL AND date IS NOT NULL").first()[0]
dc.report(dc.check_table(spark, f"{P}.ad_drill_silver", key="id", required=["visit_date"],
                         expected_rows=expected, version=BAD), title=f"silver at version {BAD}")
cfg = yaml.safe_load(open(f"{bundle_dir('release_drill')}/tags/v3.yml"))
for t in cfg["resources"]["jobs"]["drill_job"]["tasks"]:
    print(t["task_key"], "after", [d["task_key"] for d in t.get("depends_on", [])])
# bronze ✅, silver ✅ (it writes the bad rows), validate ❌ (gate() raises), gold: Upstream failed, not run.
# Only silver holds wrong rows; gold and the dashboards keep the last good numbers. One table to restore.

# Clean up the drill when you are done: databricks bundle destroy -t dev / -t prod, or uncomment:
# for j in w.jobs.list():
#     if j.settings and "ad_drill_health_" in (j.settings.name or "") and j.creator_user_name == ME:
#         w.jobs.delete(j.job_id)
# for s in (SCHEMAS["dev"], SCHEMAS["prod"]):
#     for t in ("ad_drill_bronze", "ad_drill_silver", "ad_drill_gold_daily", "ad_drill_runs",
#               "ad_drill_silver_pre_v2", "ad_drill_ex_fix"):
#         spark.sql(f"DROP TABLE IF EXISTS `{CATALOG}`.`{s}`.{t}")
#     spark.sql(f"DROP VOLUME IF EXISTS `{CATALOG}`.`{s}`.ad_drill_raw")
```

## ⚠️ Common mistakes

- ❌ "We redeployed v1, so the data is fine." The rows v2 wrote stay until you restore or repair them.
- ❌ RESTORE past a good write that came after the release. Check the history after the pre-release version first.
- ❌ Validating only dev in the pull request: `v2-rc1` passes dev and breaks prod.
- ❌ Hand-editing the prod job during the incident. The next deploy overwrites it, and nobody knows what ran.
- ❌ Resuming the schedule before the checks pass.
- ✅ Note the version and snapshot before every release; stop, assess, roll back code, roll back data, validate.

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| Promote | the same bundle files, `bundle deploy -t prod` (CI: tag → release workflow) |
| Failed deploy | fix the config, redeploy; validation errors change nothing |
| Code rollback | redeploy the last good tag, or revert and tag forward |
| Data rollback | `RESTORE TABLE t TO VERSION AS OF <pre>`, or `DELETE ... WHERE release = '<bad>'` + rerun |
| Before a release | note the version, `DEEP CLONE` a snapshot, check retention |
| Next time | a `validate` task between silver and gold; pipelines: full refresh selection or Rewind (Beta) |
