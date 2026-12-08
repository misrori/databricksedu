---
title: Pipeline settings and run modes
summary: Read and change the settings that decide where a pipeline writes, which values its code gets, which compute runs it, how often it runs, and how it behaves after a failure. Learn when a refresh becomes a full refresh, and how to protect a table from it.
icon: ⚙️
level: Intermediate
minutes: 14
group: Building pipelines
kind: lesson
tags: [Declarative Pipelines, Serverless, Triggered, Continuous, Development mode, Production mode]
---
# Pipeline settings and run modes

> The SQL decides **what** the tables contain. The settings decide **where** they go, **with which values**, **on which compute**, **how often** and **how carefully** they are updated.

**The one idea to remember:** **triggered or continuous** decides how often data is processed; **development or production** decides how the pipeline behaves while you build it versus when it runs for real.

## 🧾 Settings are JSON

Every option in the settings panel is a field of one JSON document. Read ours back:

<!--HELPERS-->

```python run
# The settings of the retail pipeline, as stored
import json
retail_id = find_pipeline("retail")
spec = w.pipelines.get(retail_id).spec.as_dict()
print(json.dumps({k: spec.get(k) for k in ["name", "catalog", "schema", "configuration", "serverless",
                                            "development", "continuous", "channel", "event_log"]}, indent=2))
```

> If `find_pipeline` returns `None`, run the previous demo first: it creates the retail pipeline.

```docs
Configure pipelines | https://docs.databricks.com/aws/en/ldp/configure-pipeline
```

## 📍 Where the tables go

- **Default catalog and schema**: a dataset with a plain name (`sdp_orders_silver`) is created there.
- A **qualified name** (`other_schema.sdp_orders_silver`, `cat.sch.t`) publishes that dataset somewhere else. One pipeline can write to several schemas and catalogs, for example bronze, silver and gold schemas.
- The pipeline **owns** its datasets: other jobs cannot write to them, and deleting the pipeline drops them.

> 🎯 **Exam tip:** inside a pipeline you refer to another dataset of the same pipeline by its name. The old `LIVE.` prefix (`FROM LIVE.orders_bronze`) comes from Delta Live Tables; it still works in old code but is not needed.

```docs
Set the target catalog and schema | https://docs.databricks.com/aws/en/ldp/target-schema
The LIVE schema (legacy) | https://docs.databricks.com/aws/en/ldp/live-schema
```

## 🔤 Parameters

Put values that change between environments into **configuration** key-value pairs, not into the code.

```sql
-- SQL: ${key} is replaced before the query runs
CREATE OR REFRESH STREAMING TABLE sdp_orders_bronze
AS SELECT * FROM STREAM read_files('${source}/retail/fact_orders', format => 'json');
```

```python
# Python: read the same key from the Spark configuration
source = spark.conf.get("source")
```

Typical keys: the landing path, a start date, an environment name (`dev`, `prod`). A bundle or a job can set them per target.

```docs
Use parameters with pipelines | https://docs.databricks.com/aws/en/ldp/parameters
```

## ☁️ Compute

| Option | What you get |
|---|---|
| **Serverless** (recommended) | No clusters to size. Starts fast, scales on its own, refreshes materialized views incrementally. Standard or **performance optimized** (faster start and run, higher cost) |
| **Classic** | You choose node types and workers, with cluster policies. **Enhanced autoscaling** adds and removes workers based on the work queue |

The course pipelines are serverless. Classic compute needs permission to create clusters and is mainly for special libraries or network setups.

```docs
Configure a serverless pipeline | https://docs.databricks.com/aws/en/ldp/serverless
Configure classic compute for pipelines | https://docs.databricks.com/aws/en/ldp/configure-compute
Serverless vs. classic compute | https://docs.databricks.com/aws/en/ldp/concepts/serverless-vs-classic-compute
```

## ⏰ Triggered or continuous

- **Triggered**: an update processes everything that is available when it starts, then stops and releases compute. You start it by hand, from a **schedule**, or from a job. Cheap; data is as fresh as the schedule.
- **Continuous**: the pipeline keeps running and processes new data within seconds to minutes. Fresh; compute runs all the time.

Both use the **same code**. Switching is a setting, not a rewrite.

```docs
Triggered vs. continuous pipeline mode | https://docs.databricks.com/aws/en/ldp/concepts/pipeline-mode
```

## 🧪 Development or production mode

| | Development mode | Production mode |
|---|---|---|
| After an error | stops, no retries: you see the error at once | retries the update; restarts compute on recoverable errors |
| Classic compute | kept running between updates for fast iteration | released after the update |
| Typical use | building in the editor | scheduled and continuous runs |

The mode is a switch in the pipeline settings (`development: true/false`). The code is the same.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🎮 Compare the modes

Nine files land in three hours. Compare latency and compute time, then inject an error and switch between development and production.

```sim sdp-storyboard#modes
title: Triggered vs continuous, development vs production
height: 760
caption: Continuous is fresh and always on. Triggered is cheap and waits for the schedule. Production retries; development does not.
```

## ⟳ Refresh, full refresh, and protecting a table

| Update type | Streaming tables | Materialized views |
|---|---|---|
| Refresh (normal update) | read only new input | brought up to date (incremental when possible) |
| Full refresh | truncated, checkpoints cleared, all input re-read | fully recomputed |
| Selective refresh | only the tables you pick | only the tables you pick |

```sql
-- Never reset this table by a full refresh: its source keeps data for 7 days only
CREATE OR REFRESH STREAMING TABLE sdp_events_bronze
  TBLPROPERTIES ('pipelines.reset.allowed' = 'false')
AS SELECT * FROM STREAM read_files('${source}/events', format => 'json');
```

> 🎯 **Exam tip:** `pipelines.reset.allowed = false` blocks a full refresh **of that table** (it keeps its rows and checkpoint). Normal updates still append to it.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
Full refresh for streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
Pipeline properties reference | https://docs.databricks.com/aws/en/ldp/properties
```

## 🛰️ Other settings worth knowing

- **Channel**: `CURRENT` (the stable runtime, for production) or `PREVIEW` (the next version, to test upcoming changes).
- **Notifications**: email on update start, success, failure, or a flow failure.
- **Run as**: by default the owner. In production, run as a **service principal** so the pipeline does not depend on a person.
- **Budget policy and tags**: attribute serverless cost to a team or project.
- **Event log**: publish it as a table in Unity Catalog (our helper does).

```docs
Configure pipelines | https://docs.databricks.com/aws/en/ldp/configure-pipeline
Identities, permissions and privileges for pipelines | https://docs.databricks.com/aws/en/ldp/privileges
```

## 🔧 Change a setting from code

Add a parameter and read the settings back. `make_pipeline` sends the whole settings document again, here with one more configuration key. The code does not use `env` yet; a file could read it as `${env}`.

```python run
# Add a configuration parameter "env" to the retail pipeline, keep everything else
make_pipeline("retail", "retail", conf={"env": "dev"})
print(w.pipelines.get(retail_id).spec.configuration)
```

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## ⚠️ Common mistakes

- ❌ Leaving a scheduled pipeline in development mode: a transient error is not retried.
- ❌ Choosing continuous for a report that is read once a day: you pay for compute all day.
- ❌ Hard-coding paths and catalog names in the SQL. Use parameters and the default catalog and schema.
- ✅ Development mode while you build, production mode once it is scheduled.

## 🧭 Cheat sheet

| Setting | JSON field | Values |
|---|---|---|
| Default location | `catalog`, `schema` | where unqualified names go |
| Parameters | `configuration` | `${key}` in SQL, `spark.conf.get` in Python |
| Compute | `serverless` | `true` (recommended) or classic `clusters` |
| How often | `continuous` | `false` = triggered, `true` = continuous |
| Mode | `development` | `true` = development, `false` = production |
| Runtime | `channel` | `CURRENT`, `PREVIEW` |
