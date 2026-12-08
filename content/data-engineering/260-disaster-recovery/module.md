---
title: High availability and disaster recovery on Databricks
summary: Tell high availability from disaster recovery, set RPO and RTO, pick a recovery strategy, and know what to replicate and what to do when a whole cloud region goes down. Practise the replication mechanism with an incremental DEEP CLONE and a lag check.
icon: 🌍
level: Advanced
minutes: 15
group: Reliability and recovery
tags: [Disaster recovery, High availability, RPO and RTO, Deep clone, Managed disaster recovery, Bundles]
---
# High availability and disaster recovery on Databricks

> A failed node or even a failed availability zone is handled for you inside the region. A lost **region** is not: the workspace and the Unity Catalog metastore live in one region, so surviving its loss is a plan you build, test and run.

**The one idea to remember:** **HA** keeps you running through a zone failure, automatically. **DR** gets you running again in **another region**, and your RPO and RTO decide how much of a second region you pay for in advance.

## 🧱 HA and DR are different problems

Failures come in sizes. The small ones are absorbed inside the region. The big one, a whole region, needs a second region that is already prepared.

```viz layers
{"title": "Who handles which failure",
 "layers": [
  {"icon": "🌍", "title": "Region lost", "sub": "disaster recovery: your plan", "color": "red",
   "items": ["The workspace and its metastore are regional", "Fail over to a prepared secondary region", "Some data loss is possible"]},
  {"icon": "🏢", "title": "Zone lost", "sub": "high availability: built in", "color": "amber",
   "items": ["Control plane runs across zones, recovers in about 15 minutes", "Cloud storage is redundant across zones", "Clusters restart in another zone"]},
  {"icon": "🖥️", "title": "Node or task lost", "sub": "high availability: built in", "color": "green",
   "items": ["The cluster manager replaces lost workers", "Job retries and repair runs", "Serverless compute is operated by Databricks"]}
 ]}
```

- ⚠️ DR does **not** fix corrupted data: a bad write is replicated too. Use time travel and `RESTORE` for that.

```docs
Disaster recovery | https://docs.databricks.com/aws/en/admin/disaster-recovery
Reliability best practices | https://docs.databricks.com/aws/en/lakehouse-architecture/reliability/best-practices
```

## 🎯 RPO and RTO

Two numbers per business process drive every DR decision. Agree on them with the data owners before you design anything.

| Term | Question it answers | Example target |
|---|---|---|
| **RPO**, recovery point objective | How much recent data may we lose? | "At most 15 minutes of orders" |
| **RTO**, recovery time objective | How long may the service be down? | "Dashboards back within 2 hours" |
| Replication lag | How far behind is the secondary right now? | Must stay below the RPO |
| Failover time | How long the runbook really takes | Must stay below the RTO |

Databricks stores only control-plane objects such as notebooks and jobs. Your table data sits in your cloud storage, so its RPO is yours to define and to meet.

```docs
DR terminology: RPO and RTO | https://docs.databricks.com/aws/en/admin/disaster-recovery
```

## ⚖️ Four strategies

The Databricks docs describe **active-passive** and **active-active**. Pilot light and warm standby are the common industry names for a cold and a warm passive side.

```viz compare
{"title": "Lower RPO and RTO cost more",
 "items": [
  {"icon": "💾", "title": "Backup and restore", "sub": "cold, cheapest", "color": "gray",
   "points": ["Deep clones to storage in another region, code in Git", "Rebuild the workspace with Terraform or bundles after the disaster", "❌ RTO: hours to days"]},
  {"icon": "🕯️", "title": "Pilot light", "sub": "active-passive, cold", "color": "blue",
   "points": ["Secondary workspace and metastore exist", "Data synced on a schedule, jobs deployed but paused", "Compute is off until failover"]},
  {"icon": "🔥", "title": "Warm standby", "sub": "active-passive, warm", "color": "amber",
   "points": ["Frequent sync, tested often", "Can serve read-only queries", "✅ RTO: minutes to an hour"]},
  {"icon": "⚡", "title": "Active-active", "sub": "most complex, most expensive", "color": "red",
   "points": ["Every job runs in both regions", "A run counts only when both succeed", "✅ lowest RPO and RTO, ❌ double compute"]}
 ]}
```

```docs
Active-passive and active-active | https://docs.databricks.com/aws/en/admin/disaster-recovery
```

## 🛟 Managed disaster recovery (Public Preview)

Databricks recommends **managed DR** on AWS and Azure. Public Preview since June 2026, gated, needs the Mission Critical add-on and serverless.

- A **failover group** pairs two workspaces and two metastores. Managed tables, grants, notebooks and jobs replicate continuously. The secondary is read-only.
- An account admin fails over in the account console, in minutes. A **stable URL** follows the primary.
- ❌ Not replicated: secrets, managed volumes, models. Pipelines and streaming tables: Private Preview.

```docs
Managed disaster recovery | https://docs.databricks.com/aws/en/admin/managed-disaster-recovery
Set up managed DR | https://docs.databricks.com/aws/en/admin/managed-disaster-recovery/set-up-managed-dr
Fail over and fail back | https://docs.databricks.com/aws/en/admin/managed-disaster-recovery/manage-failover
```

## 📦 What a do-it-yourself plan must replicate

Without managed DR, or for what it does not cover, two tools keep the regions in step: **CI/CD** deploys code to both, a **sync job** copies data and settings.

| Item | How it reaches the secondary | Watch out |
|---|---|---|
| Table data | Scheduled `DEEP CLONE` job | Not raw file copies, see next slide |
| Unity Catalog objects and grants | Terraform or bundles; or read `information_schema` and replay with the SDK | Storage paths differ per region |
| Code, jobs, pipelines | Bundle with a `prod` and a `dr` target | Schedules paused in the secondary |
| Secrets | Created in both workspaces by script | Some values differ per region |
| Users and groups | Account-level SCIM from the same identity provider | Never by hand |
| Network | Same Terraform templates in both regions | Private Link, firewall rules, DNS |

```docs
Tooling per object type | https://docs.databricks.com/aws/en/admin/disaster-recovery
SCIM provisioning | https://docs.databricks.com/aws/en/admin/users-groups/scim/
```

## 🗄️ Data: deep clone, not raw file copies

Bucket replication copies files one by one, in no particular order, so the copy may hold a commit whose Parquet files have not arrived yet. The docs say not to rely on geo-redundant storage for this, and to use **deep clone**: each run commits only the changes since the last sync.

```viz code
title: dr_sync.sql (display-only: a scheduled job, two regions)
lang: sql
---
-- In the primary workspace, every 15 minutes
CREATE OR REPLACE TABLE dr_sync.retail.fact_orders
  DEEP CLONE prod.retail.fact_orders
  LOCATION 's3://acme-dr-eu-central/retail/fact_orders';

-- Once, in the secondary metastore (pilot light)
CREATE TABLE IF NOT EXISTS prod.retail.fact_orders
  LOCATION 's3://acme-dr-eu-central/retail/fact_orders';
---
1-4 | Sync | The clone target lives in a bucket in the secondary region. The first run copies everything; later runs copy only new files.
2 | Schedule | The job interval is your best-case RPO. A 15-minute schedule cannot give a 5-minute RPO.
6-8 | Register | The secondary metastore points an external table at the replica, so it can be read after failover.
1-8 | Not copied | Clone does not copy history, comments or tags. Re-apply grants. Streaming tables and materialized views cannot be cloned: rebuild them in the secondary.
```

```docs
Clone a table, incremental sync for DR | https://docs.databricks.com/aws/en/tables/operations/clone
CREATE TABLE CLONE | https://docs.databricks.com/aws/en/sql/language-manual/delta-clone
```

## 🚀 Code and jobs: one bundle, two regions

The same Declarative Automation Bundle deploys to a `dr` target in the secondary workspace. Only a variable differs: the schedule stays paused until failover. The docs also suggest a max concurrency of zero for the same effect.

```yaml
# databricks.yml (display-only)
variables:
  schedule_state: {default: UNPAUSED}
targets:
  prod:
    mode: production
    workspace: {host: https://acme-eu-west.cloud.databricks.com}
  dr:
    mode: production
    workspace: {host: https://acme-eu-central.cloud.databricks.com}
    variables: {schedule_state: PAUSED}
resources:
  jobs:
    orders_daily:
      schedule: {quartz_cron_expression: "0 0 2 * * ?", timezone_id: UTC, pause_status: "${var.schedule_state}"}
```

Failover is then `databricks bundle deploy -t dr --var="schedule_state=UNPAUSED"`.

```docs
Declarative Automation Bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/
```

## 🚨 A region goes down: failover and failback

Step through the runbook. Write it down, give each step an owner, and rehearse it, for example every quarter.

```viz timeline
{"title": "The outage runbook",
 "items": [
  {"label": "T+0", "title": "Detect and decide", "color": "red", "note": "Check the cloud provider status. If the expected outage is longer than your RTO allows, **declare a disaster**. Confirm the secondary region is healthy."},
  {"label": "T+10m", "title": "Freeze the primary", "color": "amber", "note": "Stop jobs and disable primary compute where you still can, so the primary cannot write new data when it comes back: two writers means two diverging truths."},
  {"label": "T+15m", "title": "Check the replica", "color": "blue", "note": "Find the last synced point. Everything after it is lost or must be re-ingested from the source. Compare the loss with your RPO."},
  {"label": "T+20m", "title": "Activate the secondary", "color": "teal", "note": "Start compute and unpause jobs. **Streaming checkpoints** name primary-region paths, so restart streams from a chosen point and deduplicate, for example with `MERGE` on a key."},
  {"label": "T+30m", "title": "Switch clients", "color": "purple", "note": "The workspace URL changes, unless managed DR's stable URL is used. Repoint JDBC/ODBC, BI tools, schedulers and the upstream ingestion."},
  {"label": "Later", "title": "Fail back", "color": "navy", "note": "In a maintenance window: freeze the secondary, sync the new data back, switch clients back, restart the primary, and rebuild DR."}
 ]}
```

```docs
Failover and failback steps | https://docs.databricks.com/aws/en/admin/disaster-recovery
Managed DR failover | https://docs.databricks.com/aws/en/admin/managed-disaster-recovery/manage-failover
```

## 🧪 Try it: incremental deep clone and replication lag

```dataset retail
```

Cross-region parts are display-only, so here both tables live in your schema. The mechanism is the same: clone, change the source, sync again, measure the lag.

```sql run
-- The "primary" table: orders before July 2026
CREATE OR REPLACE TABLE dr_orders AS
SELECT * FROM fact_orders WHERE order_date < '2026-07-01';
```

```sql run
-- First sync: a full copy (look at num_copied_files)
CREATE OR REPLACE TABLE dr_orders_replica DEEP CLONE dr_orders;
```

```sql run
-- New business in the primary: insert, update, delete
INSERT INTO dr_orders SELECT * FROM fact_orders WHERE order_date >= '2026-07-01';
UPDATE dr_orders SET status = 'CANCELLED' WHERE order_id % 97 = 0;
DELETE FROM dr_orders WHERE status = 'TEST';

SELECT (SELECT count(*) FROM dr_orders) AS primary_rows,
       (SELECT count(*) FROM dr_orders_replica) AS replica_rows;
```

```python run
# Replication lag: commits and seconds the replica is behind the primary
from pyspark.sql import functions as F

def last_commit(table):
    return spark.sql(f"DESCRIBE HISTORY {table}").agg(F.max("version").alias("version"), F.max("timestamp").alias("ts")).first()

def replication_lag(source, replica):
    synced_at = last_commit(replica).ts                       # the replica shows the source as of this time
    behind = spark.sql(f"DESCRIBE HISTORY {source}").where(F.col("timestamp") > synced_at).count()
    lag_s = (last_commit(source).ts - synced_at).total_seconds() if behind else 0
    return {"commits_behind": behind, "lag_seconds": round(lag_s)}

print(replication_lag("dr_orders", "dr_orders_replica"))
```

```sql run
-- Second sync: incremental. Compare num_copied_files with source_num_of_files
CREATE OR REPLACE TABLE dr_orders_replica DEEP CLONE dr_orders;
```

```sql run
-- The replica's own history: one commit per sync, not the primary's history
DESCRIBE HISTORY dr_orders_replica;
```

> Run the lag cell again after the second sync: `commits_behind` is now 0. In production, a job runs this check and alerts when the lag nears the RPO.

## Exercise 1: pick a strategy

For each process, choose `backup_restore`, `pilot_light`, `warm_standby` or `active_active`. One case is not a DR problem at all: mark it `not_dr`.

```python todo
scenarios = {
    "finance_archive":   "Monthly reports. RPO 24 hours, RTO 3 days. Lowest possible cost.",
    "sales_dashboards":  "Nightly batch. RPO 4 hours, RTO 8 hours. Small budget for the secondary.",
    "partner_reports":   "Hourly loads, read by customers. RPO 15 minutes, RTO 1 hour.",
    "fraud_scoring":     "Scores every payment. Near-zero RPO, RTO of minutes. Cost matters little.",
    "bad_release":       "A buggy job overwrote fact_orders in the primary region an hour ago.",
}

choice = {
    # TODO: one entry per scenario key
}

for key in scenarios:
    print(f"{key:<18} -> {choice.get(key, 'MISSING')}")
```

```python solution
choice = {
    "finance_archive":  "backup_restore",  # days of RTO allowed: rebuild from backups and code
    "sales_dashboards": "pilot_light",     # workspace ready, compute off, data synced every few hours
    "partner_reports":  "warm_standby",    # frequent sync and a tested, quick failover
    "fraud_scoring":    "active_active",   # only parallel runs give near-zero RPO and RTO
    "bad_release":      "not_dr",          # the bad write is replicated too: use time travel or RESTORE
}

expected = {"finance_archive": "backup_restore", "sales_dashboards": "pilot_light",
            "partner_reports": "warm_standby", "fraud_scoring": "active_active", "bad_release": "not_dr"}
assert choice == expected, {k: v for k, v in choice.items() if expected.get(k) != v}
print("All five match")
```

## Exercise 2: a replica health check

Write `check_replica(source, replica)` that returns the row counts, the rows that differ in either direction (`EXCEPT ALL`), and `ok`. Predict the result before and after the re-sync.

```python todo
spark.sql("CREATE OR REPLACE TABLE dr_ex_orders AS SELECT * FROM fact_orders WHERE order_id <= 30000")
spark.sql("CREATE OR REPLACE TABLE dr_ex_replica DEEP CLONE dr_ex_orders")
spark.sql("UPDATE dr_ex_orders SET quantity = quantity + 1 WHERE order_id <= 10")

def check_replica(source, replica):
    # TODO: count rows in both, count source EXCEPT ALL replica and replica EXCEPT ALL source
    # TODO: return a dict with the four numbers and ok = (both differences are 0)
    pass

print(check_replica("dr_ex_orders", "dr_ex_replica"))   # prediction?
# TODO: re-sync the replica with DEEP CLONE, then check again
```

```python solution
spark.sql("CREATE OR REPLACE TABLE dr_ex_orders AS SELECT * FROM fact_orders WHERE order_id <= 30000")
spark.sql("CREATE OR REPLACE TABLE dr_ex_replica DEEP CLONE dr_ex_orders")
spark.sql("UPDATE dr_ex_orders SET quantity = quantity + 1 WHERE order_id <= 10")

def check_replica(source, replica):
    src, rep = spark.table(source), spark.table(replica)
    result = {"source_rows": src.count(), "replica_rows": rep.count(),
              "missing_in_replica": src.exceptAll(rep).count(),
              "extra_in_replica": rep.exceptAll(src).count()}
    result["ok"] = result["missing_in_replica"] == 0 and result["extra_in_replica"] == 0
    return result

print(check_replica("dr_ex_orders", "dr_ex_replica"))
# Same row counts, but 10 rows differ each way: counts alone would call this replica healthy.

spark.sql("CREATE OR REPLACE TABLE dr_ex_replica DEEP CLONE dr_ex_orders")
print(check_replica("dr_ex_orders", "dr_ex_replica"))   # ok: True

# Clean up when you are done
# spark.sql("DROP TABLE IF EXISTS dr_ex_replica")
# spark.sql("DROP TABLE IF EXISTS dr_ex_orders")
# spark.sql("DROP TABLE IF EXISTS dr_orders_replica")
# spark.sql("DROP TABLE IF EXISTS dr_orders")
```

## ⚠️ Common mistakes

- ❌ "We run in several zones, so we have DR." Zones do not survive a region failure.
- ❌ Copying Delta folders with bucket replication. Use deep clone or managed DR.
- ❌ DR as protection against bad writes. Corruption replicates; use time travel.
- ❌ Expecting streaming checkpoints to just work in the secondary. Plan a restart point.
- ✅ Agree on RPO and RTO first, pick the cheapest strategy that meets them, and rehearse failover.
