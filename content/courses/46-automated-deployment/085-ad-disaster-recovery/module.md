---
title: "Demo: disaster recovery for data and workloads"
summary: "Plan and rehearse recovery for both kinds of failure. Fix a dropped table with UNDROP and a bad write with RESTORE, keep a replica of a prod table in sync with incremental DEEP CLONE and measure its lag, run a failover checklist on it, and read the dr target of a bundle that redeploys the same jobs to a second workspace with their schedules paused."
icon: 🛟
level: Advanced
minutes: 40
group: Reliability and recovery
kind: demo
tags: [Disaster recovery, RPO and RTO, Deep clone, UNDROP, RESTORE, Time travel, Declarative Automation Bundles]
---
# Demo: disaster recovery for data and workloads

> A failure has a size. Someone drops a table or a release writes bad rows: the workspace is fine, and you repair the table in place. A workspace or a whole region is lost: you need a copy of the data **and** of the workloads somewhere else, and a rehearsed plan to switch to it.

**The one idea to remember:** data comes back from **Delta history** (in place) or from a **replica** (elsewhere). Workloads come back from the **bundle**: one more target, same resources, schedules paused until failover.

## 💥 Two kinds of failure

```viz compare
{"title": "What broke decides the tool",
 "items": [
  {"icon": "🧑‍💻", "title": "Logical failure", "sub": "a bad write, a dropped table", "color": "amber",
   "points": ["The workspace and the region are fine", "✅ Repair in place: time travel, `RESTORE`, `UNDROP`", "Minutes, and usually no data lost", "❌ A replica does not help: the bad write is copied too"]},
  {"icon": "🌋", "title": "Physical failure", "sub": "a lost workspace or region", "color": "red",
   "points": ["Delta history is gone with the storage, or out of reach", "✅ Fail over to a replica and redeploy the jobs", "You lose what was written after the last sync", "Needs a second workspace, prepared before the disaster"]}
 ]}
```

**High availability** (HA) keeps you running through a lost node or zone, inside the region, without you doing anything. **Disaster recovery** (DR) is the plan for the region itself. The library module *High availability and disaster recovery on Databricks* covers the theory in more depth; this demo is the hands-on, bundle-centred version.

```docs
Disaster recovery | https://docs.databricks.com/aws/en/admin/disaster-recovery
Reliability best practices | https://docs.databricks.com/aws/en/lakehouse-architecture/reliability/best-practices
```

## 🎯 RPO, RTO and what they cost

**RPO** (recovery point objective): how much recent data you may lose. **RTO** (recovery time objective): how long you may be down. Agree on both with the data owners per process, then pick the cheapest strategy that meets them.

| Strategy | The secondary region holds | RPO / RTO | Cost |
|---|---|---|---|
| Backup and restore | deep clones in storage, code in Git | hours / hours to days | lowest |
| Pilot light | a workspace, synced data, jobs deployed and **paused** | sync interval / about an hour | low |
| Warm standby | the same, synced often, rehearsed, can serve reads | minutes / minutes | medium |
| Active-active | every job running in both regions | near zero / near zero | double compute |

> The Databricks docs say **active-passive** and **active-active**. Pilot light and warm standby are the industry names for a cold and a warm passive side.

```docs
Active-passive and active-active | https://docs.databricks.com/aws/en/admin/disaster-recovery
```

## 🧰 What a recovery must bring back

```viz layers
{"title": "Three layers, three tools",
 "layers": [
  {"icon": "🗄️", "title": "Data", "sub": "tables and files", "color": "blue",
   "items": ["In place: time travel, `RESTORE`, `UNDROP`", "Elsewhere: an incremental `DEEP CLONE` replica", "Streaming tables and materialized views: rebuild them"]},
  {"icon": "📦", "title": "Workloads", "sub": "jobs, pipelines, their permissions", "color": "purple",
   "items": ["The bundle: a `dr` target with another `workspace.host`", "Same resources, schedules paused until failover", "Code in Git, deployed by CI"]},
  {"icon": "🏛️", "title": "Platform", "sub": "what the code assumes exists", "color": "gray",
   "items": ["Users, groups, service principals", "Grants, external locations, storage credentials", "Secrets, compute policies, network"]}
 ]}
```

Forget one layer and the failover stalls: the job is deployed, but its secret, its service principal or its external location is missing in the secondary.

## ⏳ Data in place: history, RESTORE, UNDROP

Every Delta commit keeps the files of the previous version until **VACUUM** deletes them. That retention is your window for a logical repair. Step through it:

```viz files
{"title": "ad_prod.ad_dr_visits/",
 "steps": [
  {"label": "CREATE", "note": "Version 0: two days of visits.", "add": [{"path": "_delta_log/00000000000000000000.json", "tag": "v0 · CREATE"}, {"path": "part-a.parquet", "tag": "12-01, 12-02"}]},
  {"label": "INSERT", "note": "Version 1: day three arrives.", "add": [{"path": "_delta_log/00000000000000000001.json", "tag": "v1 · WRITE"}, {"path": "part-b.parquet", "tag": "12-03"}]},
  {"label": "Bad UPDATE", "note": "Version 2: a buggy release nulls the BMI of day three. The old `part-b` leaves the table but **stays on disk**, so `RESTORE TABLE … TO VERSION AS OF 1` still works.", "remove": ["part-b.parquet"], "add": [{"path": "_delta_log/00000000000000000002.json", "tag": "v2 · UPDATE"}, {"path": "part-c.parquet", "tag": "12-03, bmi NULL"}]},
  {"label": "VACUUM, 8 days later", "note": "`part-b` was removed more than 7 days ago (`delta.deletedFileRetentionDuration`), so VACUUM deletes it. Version 1 can no longer be read or restored. The log entries stay for 30 days (`delta.logRetentionDuration`), the data does not.", "delete": ["part-b.parquet"]}
 ]}
```

- `RESTORE` is a new commit that points the table back at old files: the bad version stays in the history.
- `UNDROP TABLE` brings back a dropped Unity Catalog table (managed or external) with its history and grants. The default recovery period is **7 days**, configurable per catalog or schema. Key constraints do not come back.
- ⚠️ With predictive optimization, Databricks runs VACUUM for you: you do not decide when the window closes.

```sim delta-storyboard#sim
title: Delta table simulator
height: 680
caption: Run CREATE, INSERT and UPDATE, open DESCRIBE HISTORY, read an old version, then VACUUM and try again.
```

```docs
Table history and retention | https://docs.databricks.com/aws/en/tables/history
RESTORE | https://docs.databricks.com/aws/en/sql/language-manual/delta-restore
UNDROP TABLE | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-undrop-table
```

## 🧪 Try it: a prod table and a stand-in DR region

There is one workspace in this course, so **`ad_prod` plays the primary region and `ad_stage` plays the DR region**. In a real setup the replica lives in a bucket in another region and is registered in a second metastore; the commands are the same.

```python run
# ad_prod = primary region, ad_stage = DR region (a stand-in). Load two prod days into ad_prod.ad_dr_visits
spark.sql(f"USE CATALOG `{CATALOG}`")
SRC, REP = "ad_prod.ad_dr_visits", "ad_stage.ad_dr_visits"

def prod_day(day):
    """One daily prod file from the Classroom Setup, typed."""
    return (spark.read.option("header", True).csv(f"{HEALTH['prod']}/{day}_health.csv")
            .selectExpr("CAST(ID AS INT) AS id", "PII AS pii", "CAST(date AS DATE) AS visit_date",
                        "CAST(HighCholest AS INT) AS high_cholest", "CAST(HighBP AS DOUBLE) AS high_bp",
                        "CAST(BMI AS DOUBLE) AS bmi", "CAST(Age AS DOUBLE) AS age",
                        "CAST(Education AS DOUBLE) AS education", "CAST(income AS INT) AS income"))

for t in (REP, SRC):                                   # start clean: both histories begin at version 0
    spark.sql(f"DROP TABLE IF EXISTS {t}")
prod_day("2026-12-01").union(prod_day("2026-12-02")).createOrReplaceTempView("ad_dr_load")
spark.sql(f"CREATE TABLE {SRC} AS SELECT * FROM ad_dr_load")
display(spark.sql(f"SELECT visit_date, count(*) AS visits FROM {SRC} GROUP BY visit_date ORDER BY visit_date"))
```

Expected: `2026-12-01 10000` and `2026-12-02 10000`.

```sql run
-- First sync into the DR region: a full copy. Look at num_copied_files and source_num_of_files
CREATE OR REPLACE TABLE ad_stage.ad_dr_visits DEEP CLONE ad_prod.ad_dr_visits;
```

## 🔁 Prod moves on, the replica follows

A replica is only as fresh as its last sync. Write more to prod, then sync again.

```python run
# New business in the primary: day three arrives, and a correction to day one
prod_day("2026-12-03").createOrReplaceTempView("ad_dr_day3")
spark.sql(f"INSERT INTO {SRC} SELECT * FROM ad_dr_day3")
spark.sql(f"UPDATE {SRC} SET income = income + 1 WHERE visit_date = '2026-12-01' AND id % 50 = 0 AND income < 8")
for t in (SRC, REP):
    print(f"{t:22} {spark.table(t).count():>7,} rows")
```

The replica still has 20,000 rows: everything written since the first sync would be lost if the primary region failed **now**. That gap is your exposure, and it must stay below the RPO.

```sql run
-- Second sync: incremental. Compare num_copied_files with source_num_of_files
CREATE OR REPLACE TABLE ad_stage.ad_dr_visits DEEP CLONE ad_prod.ad_dr_visits;
```

The docs describe deep clones as syncable **incrementally** for DR: the second run should copy only the new and rewritten files, not the whole table. Why not copy the folder with bucket replication? Files arrive in no order, so the copy can hold a commit whose data files have not arrived yet. A clone commits a consistent version.

```docs
Clone a table: incremental sync for DR | https://docs.databricks.com/aws/en/tables/operations/clone
CREATE TABLE CLONE | https://docs.databricks.com/aws/en/sql/language-manual/delta-clone
```

## 📏 Measure the replication lag

Each sync commit in the replica's history records which **source version** it copied (`operationParameters.sourceVersion`). Compare it with the source's latest version, and time how long the oldest unsynced commit has been waiting.

```python run
# Replication lag: which source version does the replica hold, and since when is newer data unprotected?
from pyspark.sql import functions as F

def replication_lag(source, replica):
    src_hist = spark.sql(f"DESCRIBE HISTORY {source}")
    last_sync = (spark.sql(f"DESCRIBE HISTORY {replica}").where("operation LIKE '%CLONE%'")
                 .orderBy(F.desc("version")).first())
    if last_sync is None:
        return {"error": f"{replica} was never synced with DEEP CLONE"}
    synced = (last_sync.operationParameters or {}).get("sourceVersion")
    if synced is None:                                 # fallback: the newest source commit before the sync
        synced = src_hist.where(F.col("timestamp") <= F.lit(last_sync.timestamp)).agg(F.max("version")).first()[0]
    behind = src_hist.where(F.col("version") > int(synced))
    r = behind.agg(F.count("*").alias("n"),
                   (F.unix_timestamp(F.current_timestamp()) - F.unix_timestamp(F.min("timestamp"))).alias("s")).first()
    return {"source_version": src_hist.agg(F.max("version")).first()[0], "replica_holds": int(synced),
            "commits_behind": r.n, "unprotected_seconds": r.s or 0}

print(replication_lag(SRC, REP))
```

Expected after the second sync: `commits_behind: 0`. Run the update cell again and this cell once more: one or two commits behind, and the seconds keep growing until the next sync. A scheduled sync job (the `dr_sync` job of the bundle below) runs the clone, and an alert fires when the lag nears the RPO.

```sql run
-- The replica's own history: one commit per sync, not the primary's history
DESCRIBE HISTORY ad_stage.ad_dr_visits;
```

## 🗑️ Oops 1: a dropped table

A clean-up script runs against the wrong schema. The workspace is fine, so this is a logical failure: repair it in place.

```sql run
-- 😱 Drop the prod table, then list what can still be brought back
DROP TABLE ad_prod.ad_dr_visits;
SHOW TABLES DROPPED IN ad_prod;
```

```sql run
-- UNDROP: the same table returns, with its data, history and grants
UNDROP TABLE ad_prod.ad_dr_visits;
SELECT count(*) AS visits, max(visit_date) AS last_day FROM ad_prod.ad_dr_visits;
```

Expected: `30000` and `2026-12-03`, and `DESCRIBE HISTORY` shows the same versions as before. If several dropped tables share the name, `UNDROP TABLE` takes the most recent; `UNDROP TABLE WITH ID '<tableId>'` picks another. You could also clone the replica back, but it is up to one sync behind; `UNDROP` loses nothing.

> 🎯 **Exam tip:** `UNDROP` works for Unity Catalog tables within the recovery period (7 days by default). After that, or for a table that was never in Unity Catalog, only a backup or a replica helps.

```docs
UNDROP TABLE | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-undrop-table
SHOW TABLES DROPPED | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-show-tables-dropped
```

## ↩️ Oops 2: a bad write, replicated

A buggy release nulls the BMI of day three. The next scheduled sync runs before anyone notices, so the damage is now in **both** regions.

```python run
# The bad write, then the scheduled sync that copies it to the DR region
good_version = spark.sql(f"DESCRIBE HISTORY {SRC}").agg(F.max("version")).first()[0]
spark.sql(f"UPDATE {SRC} SET bmi = NULL WHERE visit_date = '2026-12-03'")
spark.sql(f"CREATE OR REPLACE TABLE {REP} DEEP CLONE {SRC}")
for t in (SRC, REP):
    print(f"{t:22} {spark.table(t).where('bmi IS NULL').count():>6,} rows without BMI")
print("last good version of the source:", good_version)
```

```python run
# Repair in place with RESTORE, then sync again so the replica gets the fix
display(spark.sql(f"RESTORE TABLE {SRC} TO VERSION AS OF {good_version}"))
spark.sql(f"CREATE OR REPLACE TABLE {REP} DEEP CLONE {SRC}")
for t in (SRC, REP):
    print(f"{t:22} {spark.table(t).where('bmi IS NULL').count():>6,} rows without BMI")
display(spark.sql(f"DESCRIBE HISTORY {SRC}").select("version", "operation", "operationParameters").limit(4))
```

Expected: 10,000 rows without BMI in both, then 0 in both. The history shows `RESTORE` as a new version on top of the `UPDATE`. The replica has its own history, so `RESTORE` on the replica would have worked too.

```docs
RESTORE | https://docs.databricks.com/aws/en/sql/language-manual/delta-restore
VACUUM | https://docs.databricks.com/aws/en/sql/language-manual/delta-vacuum
```

## 📦 Workloads: the bundle is the recovery plan

Tables without the jobs that feed them are only half a recovery. The `dr_bundle` folder next to this notebook describes two jobs once (`dr_report`, the workload, and `dr_sync`, the replication) and deploys them to a **`dr` target in a second workspace**.

```viz code
title: dr_bundle/databricks.yml (targets, shortened)
lang: yaml
---
variables:
  workload_schedule: {default: PAUSED}
  sync_schedule: {default: PAUSED}
targets:
  prod:
    mode: production
    variables: {workload_schedule: UNPAUSED, sync_schedule: UNPAUSED}
  dr:
    mode: production
    workspace:
      host: https://dbc-dr-example.cloud.databricks.com
    variables: {data_schema: ad_stage, workload_schedule: PAUSED, sync_schedule: PAUSED}
---
1-3 | Safe defaults | The job files say `pause_status: ${var.workload_schedule}`. A value written on the job beats the mode, so the default is PAUSED and only prod unpauses.
5-7 | prod | The primary workspace: the report and the 15-minute sync both run.
8-11 | Another host | Same resources, same code, a different workspace URL. The CLI finds the matching profile in `.databrickscfg`.
12 | Paused until failover | The jobs exist in the DR workspace but do not run. The replication stays paused there for good: it runs from the primary.
```

Failover for the code is then one command: `databricks bundle deploy -t dr --var="workload_schedule=UNPAUSED"`. The DR docs also suggest staging jobs with a concurrency of zero; a paused schedule is the same idea.

```python run
# What each target of dr_bundle sets (the setup's resolve_vars models the CLI lookup)
import yaml
DRB = bundle_dir("dr_bundle")
cfg = yaml.safe_load(open(f"{DRB}/databricks.yml"))
for t, tc in cfg["targets"].items():
    tc = tc or {}
    v = {k: val for k, (src, val) in resolve_vars("dr_bundle", t).items()
         if k in ("data_schema", "workload_schedule", "sync_schedule")}
    print(f"{t:5} {tc.get('mode', '-'):12} host={(tc.get('workspace') or {}).get('host', '(this workspace)'):45} {v}")
```

```sim bundles-storyboard#targets
title: Merge a target into the resources
height: 680
caption: The dr target is one more target: pick one and watch its variables merge into the jobs.
```

```docs
Bundle targets and workspace.host | https://docs.databricks.com/aws/en/dev-tools/bundles/settings
Deployment modes | https://docs.databricks.com/aws/en/dev-tools/bundles/deployment-modes
```

## 🔍 Validate the dr target (display-only)

There is no second workspace here, so this is display-only. In a terminal next to `dr_bundle/`:

```bash
databricks bundle validate -t prod                         # works: this workspace
databricks bundle validate -t dr                           # fails: no login for the dr host yet
databricks auth login --host https://<your-dr-workspace> --profile dr
databricks bundle validate -t dr -o json | jq '.resources.jobs[] | {name, schedule}'
```

Without a profile for that host, the second command stops before it reads anything:

```bash
Error: failed during request visitor: default auth: cannot configure default credentials, ...
Config: host=https://dbc-dr-example.cloud.databricks.com
```

That error is useful in a rehearsal: CI must hold a credential for **both** workspaces, ideally a service principal in each, before the disaster. Deploy `dr` on every release, not on the day you need it, so the secondary never drifts behind prod.

```docs
bundle validate and deploy | https://docs.databricks.com/aws/en/dev-tools/cli/bundle-commands
Bundle permissions | https://docs.databricks.com/aws/en/dev-tools/bundles/permissions
```

## 🧩 What the bundle does not carry

| Item | Why it matters at failover | How it reaches the secondary |
|---|---|---|
| Users, groups, service principals | jobs `run_as` them, grants name them | account-level SCIM from one identity provider |
| Grants, external locations, storage credentials | replicas need storage and access in the DR region | Terraform, or replay from `information_schema` with the SDK |
| Secrets | jobs read them at run time | created by script in both workspaces; some values differ per region |
| Compute policies, network | jobs reference policies; Private Link, firewalls | the same Terraform templates in both regions |
| Pipelines' tables | streaming tables and materialized views cannot be cloned | the pipeline is in the bundle; rebuild with a full refresh |

**Managed disaster recovery** replicates much of this for you: managed tables, grants, notebooks, jobs (schedules paused), warehouses and compute policies, with failover from the account console and an optional stable URL. It is **gated** (apply through your account team), and the docs list an Enterprise plan, the Mission Critical add-on and serverless in both workspaces. Secrets, managed volumes, models, pipelines and streaming tables are **not** replicated. Check the docs for its current release status before you plan on it.

```docs
Managed disaster recovery | https://docs.databricks.com/aws/en/admin/managed-disaster-recovery
Set up managed DR | https://docs.databricks.com/aws/en/admin/managed-disaster-recovery/set-up-managed-dr
SCIM provisioning | https://docs.databricks.com/aws/en/admin/users-groups/scim/
```

## ✅ The failover checklist

Before the replica becomes prod, prove it is fit. In a real outage the primary may be unreachable; then compare with the counts your sync job logged instead.

```python run
# Failover checklist: is ad_stage.ad_dr_visits fit to become prod?
def failover_checklist(source, replica, rpo_minutes=15):
    rep, checks = spark.table(replica), []
    def check(name, ok, detail):
        checks.append(("✅" if ok else "❌", name, str(detail)))
    check("replica readable and not empty", rep.count() > 0, f"{rep.count():,} rows")
    if spark.catalog.tableExists(source):
        src = spark.table(source)
        check("same row count", src.count() == rep.count(), f"{src.count():,} vs {rep.count():,}")
        s_max, r_max = (d.agg(F.max("visit_date")).first()[0] for d in (src, rep))
        check("same last visit_date", s_max == r_max, f"{s_max} vs {r_max}")
        cols = lambda d: [(f.name, f.dataType.simpleString()) for f in d.schema.fields]
        check("same schema", cols(src) == cols(rep), f"{len(cols(rep))} columns")
        diff = src.exceptAll(rep).count() + rep.exceptAll(src).count()
        check("same rows (EXCEPT ALL both ways)", diff == 0, f"{diff} rows differ")
        lag = replication_lag(source, replica)
        check(f"lag within the RPO ({rpo_minutes} min)", lag.get("unprotected_seconds", 0) <= rpo_minutes * 60, lag)
    else:
        check("primary reachable", False, "unreachable: compare with the last sync log instead")
    nulls = rep.where("id IS NULL OR visit_date IS NULL").count()
    check("no rows without id or visit_date", nulls == 0, f"{nulls} rows")
    display(spark.createDataFrame(checks, "ok string, check string, detail string"))
    return all(c[0] == "✅" for c in checks)

print("ready to fail over:", failover_checklist(SRC, REP))
```

Expected: every line ✅ and `ready to fail over: True`. Run the update cell from **Prod moves on** and this cell again: the row-level check fails until the next sync.

## 🚨 The runbook

Write it down, give every step an owner, and rehearse it, for example every quarter: a plan that was never run is a guess.

```viz timeline
{"title": "Failover, step by step",
 "items": [
  {"label": "T+0", "title": "Detect and declare", "color": "red", "note": "Check the cloud provider's status page. If the outage will last longer than the RTO allows, **declare a disaster**. A bad write or a dropped table is not one: repair in place."},
  {"label": "T+10m", "title": "Freeze the primary", "color": "amber", "note": "Stop jobs and compute where you still can, so the primary cannot write when it comes back. Two writers mean two diverging truths."},
  {"label": "T+15m", "title": "Check the replicas", "color": "blue", "note": "Run the **failover checklist**. Note the last synced source version per table: everything after it must be re-ingested from the source systems."},
  {"label": "T+20m", "title": "Deploy and unpause", "color": "purple", "note": "`databricks bundle deploy -t dr --var=\"workload_schedule=UNPAUSED\"`. Check secrets and service principals, full-refresh the pipelines, restart streams from a chosen point (checkpoints name primary paths)."},
  {"label": "T+30m", "title": "Switch clients", "color": "teal", "note": "The workspace URL changes unless managed DR's stable URL is used: repoint BI tools, JDBC/ODBC clients, upstream ingestion and the CI secrets."},
  {"label": "Later", "title": "Fail back", "color": "navy", "note": "In a maintenance window: freeze the secondary, deep clone the new data back, switch clients back, unpause prod, pause dr, and rebuild the replication."}
 ]}
```

```docs
Failover and failback steps | https://docs.databricks.com/aws/en/admin/disaster-recovery
Managed DR failover | https://docs.databricks.com/aws/en/admin/managed-disaster-recovery/manage-failover
```

## Exercise 1: undrop the right table

Two tables with the same name were dropped, one after the other. **Predict** which one a plain `UNDROP TABLE` brings back. Then get the **first** edition (100 rows) back as `ad_dr_ex_notes`, and keep the second as `ad_dr_ex_notes_v2`. Hint: `UNDROP` fails while a table with that name exists.

```python todo
# Two editions of ad_prod.ad_dr_ex_notes, both dropped
spark.sql(f"USE CATALOG `{CATALOG}`")
for t in ("ad_prod.ad_dr_ex_notes", "ad_prod.ad_dr_ex_notes_v2"):
    spark.sql(f"DROP TABLE IF EXISTS {t}")
spark.sql("CREATE TABLE ad_prod.ad_dr_ex_notes AS SELECT 'first' AS edition, id FROM range(100)")
spark.sql("DROP TABLE ad_prod.ad_dr_ex_notes")
spark.sql("CREATE TABLE ad_prod.ad_dr_ex_notes AS SELECT 'second' AS edition, id FROM range(5)")
spark.sql("DROP TABLE ad_prod.ad_dr_ex_notes")

# TODO 1: list the dropped tables named ad_dr_ex_notes (tableId, deletedAt)
# TODO 2: UNDROP by name and check which edition came back. Was your prediction right?
# TODO 3: make room (rename it to ad_dr_ex_notes_v2), then bring the first edition back
```

```python solution
display(spark.sql("SHOW TABLES DROPPED IN ad_prod").where("tableName = 'ad_dr_ex_notes'")
        .select("tableName", "tableId", "deletedAt", "createdAt"))

spark.sql("UNDROP TABLE ad_prod.ad_dr_ex_notes")                 # the most recent drop: the second edition
display(spark.sql("SELECT edition, count(*) AS n FROM ad_prod.ad_dr_ex_notes GROUP BY edition"))   # second, 5

spark.sql("ALTER TABLE ad_prod.ad_dr_ex_notes RENAME TO ad_prod.ad_dr_ex_notes_v2")
spark.sql("UNDROP TABLE ad_prod.ad_dr_ex_notes")                 # now the most recent drop left: the first edition
display(spark.sql("SELECT edition, count(*) AS n FROM ad_prod.ad_dr_ex_notes GROUP BY edition"))   # first, 100
# Alternative for TODO 3: UNDROP TABLE WITH ID '<tableId of the first edition>' (read it from TODO 1)
```

## Exercise 2: fail back

The primary region failed after the last sync. `ad_stage` became prod and took two more days of visits. Now the primary is back with **old** data. **Predict** the primary's row count after the fail back, then do it, and write `same_table(a, b)` to prove both regions agree.

```python todo
# The outage: a replica, then two days of new writes that land only in the DR region
spark.sql(f"USE CATALOG `{CATALOG}`")
(spark.read.option("header", True).csv(f"{HEALTH['prod']}/2026-12-01_health.csv")
      .selectExpr("CAST(ID AS INT) AS id", "CAST(date AS DATE) AS visit_date", "CAST(BMI AS DOUBLE) AS bmi")
      .createOrReplaceTempView("ad_dr_ex_src"))
spark.sql("CREATE OR REPLACE TABLE ad_prod.ad_dr_ex_visits AS SELECT * FROM ad_dr_ex_src")
spark.sql("CREATE OR REPLACE TABLE ad_stage.ad_dr_ex_visits DEEP CLONE ad_prod.ad_dr_ex_visits")
spark.sql("INSERT INTO ad_stage.ad_dr_ex_visits SELECT id + 10000, date_add(visit_date, 1), bmi FROM ad_dr_ex_src")
spark.sql("INSERT INTO ad_stage.ad_dr_ex_visits SELECT id + 20000, date_add(visit_date, 2), bmi FROM ad_dr_ex_src")

# TODO 1: fail back: copy the DR table over the primary with DEEP CLONE (mind the direction)
# TODO 2: same_table(a, b) -> dict with both row counts, both max(visit_date), schema equal,
#         rows that differ (EXCEPT ALL both ways) and ok; print it for the two tables
```

```python solution
from pyspark.sql import functions as F

spark.sql("CREATE OR REPLACE TABLE ad_prod.ad_dr_ex_visits DEEP CLONE ad_stage.ad_dr_ex_visits")   # DR -> primary

def same_table(a, b):
    x, y = spark.table(a), spark.table(b)
    out = {"rows": (x.count(), y.count()),
           "last_day": tuple(str(d.agg(F.max("visit_date")).first()[0]) for d in (x, y)),
           "same_schema": [(f.name, f.dataType) for f in x.schema] == [(f.name, f.dataType) for f in y.schema],
           "rows_differ": x.exceptAll(y).count() + y.exceptAll(x).count()}
    out["ok"] = out["rows"][0] == out["rows"][1] and out["same_schema"] and out["rows_differ"] == 0
    return out

print(same_table("ad_prod.ad_dr_ex_visits", "ad_stage.ad_dr_ex_visits"))   # 30,000 rows each, last day 2026-12-03, ok
display(spark.sql("DESCRIBE HISTORY ad_prod.ad_dr_ex_visits").select("version", "operation"))
# The primary keeps its own history: the fail back is one more version on top of the old ones.

# Clean up when you are done
# for t in ("ad_prod.ad_dr_ex_visits", "ad_stage.ad_dr_ex_visits", "ad_prod.ad_dr_ex_notes", "ad_prod.ad_dr_ex_notes_v2"):
#     spark.sql(f"DROP TABLE IF EXISTS {t}")
```

## ⚠️ Common mistakes

- ❌ Treating a bad write as a disaster: the replica has the bad rows too. `RESTORE` or `UNDROP` in place.
- ❌ Copying Delta folders with bucket replication. Use deep clone (or managed DR).
- ❌ A `dr` target deployed for the first time on the day of the outage, with no credential for that workspace.
- ❌ Unpausing **every** schedule at failover, including the sync job that reads from the dead primary.
- ❌ A sync every hour and an RPO of 15 minutes: the job interval is your best-case RPO.
- ✅ RPO and RTO first, the cheapest strategy that meets them, and a rehearsed runbook with a checklist.

```python run
# Clean-up of this demo (uncomment). The setup's schemas and files stay.
# for t in ("ad_stage.ad_dr_visits", "ad_prod.ad_dr_visits", "ad_prod.ad_dr_daily", "ad_stage.ad_dr_daily"):
#     spark.sql(f"DROP TABLE IF EXISTS `{CATALOG}`.{t}")
print("uncomment the lines above to clean up")
```

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| Undo a bad write | `RESTORE TABLE t TO VERSION AS OF n` (within the VACUUM retention) |
| Bring back a dropped table | `SHOW TABLES DROPPED`, then `UNDROP TABLE t` or `UNDROP TABLE WITH ID '…'` |
| Keep a replica in sync | `CREATE OR REPLACE TABLE replica DEEP CLONE source`, on a schedule |
| Measure the lag | `sourceVersion` of the replica's last `CLONE` commit vs the source's latest version |
| Redeploy the workloads | a `dr` target with another `workspace.host`, schedules paused; `bundle deploy -t dr` |
| Fail over the code | `databricks bundle deploy -t dr --var="workload_schedule=UNPAUSED"` |
