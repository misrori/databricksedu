---
title: "Demo: the event log"
summary: Every pipeline writes an event log. Learn its columns, read it as a published table or with the event_log() function, and write the queries you need in practice - update history, rows per flow, expectation metrics, lineage and errors.
icon: 📜
level: Intermediate
minutes: 16
group: Data quality and monitoring
kind: demo
tags: [Declarative Pipelines, Event log, Monitoring, Lineage, Expectations]
---
# Demo: the event log

> The pipeline UI shows the latest update. The **event log** keeps every update: who started it, what each flow wrote, which rules failed, what broke. It is a Delta table, so you query it with SQL.

**The one idea to remember:** the event log has **one row per event**. `event_type` tells you what kind of event it is, and the details are a **JSON string** in the `details` column that you open with the `:` path syntax.

## 📜 What is in it

| Column | Content |
|---|---|
| `timestamp`, `id`, `sequence` | when, and a unique id and order |
| `origin` | struct: `pipeline_id`, `pipeline_name`, `update_id`, `flow_name`, ... |
| `event_type`, `level`, `message` | what happened (`INFO`, `WARN`, `ERROR`, `METRICS`) |
| `details` | JSON string with the event's data |
| `error` | the exception, when something failed |

Event types you will use most: `create_update`, `update_progress` (state of an update), `flow_definition` (inputs and output of each flow: lineage), `flow_progress` (state, rows written and **data quality** of each flow), `user_action` (who started or changed what).

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
Event log schema | https://docs.databricks.com/aws/en/ldp/monitor-event-log-schema
```

## 🗄️ Two ways to reach it

- **Publish it as a table**: in the pipeline settings, *Advanced → Event logs*, choose a catalog, schema and table name. Our helper did this: `sdp_retail_event_log` is in your schema. Grant `SELECT` on it like on any table.
- **The `event_log()` table-valued function**: `SELECT * FROM event_log('<pipeline id>')` or `event_log(TABLE(<a dataset of the pipeline>))`. By default only the pipeline owner may call it.

> 🎯 **Exam tip:** expectation results are not in a separate table. They are in the event log, in `flow_progress` events, under `details:flow_progress.data_quality.expectations`.

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
event_log table-valued function | https://docs.databricks.com/aws/en/sql/language-manual/functions/event_log
```

## 🎮 Query a sample event log

Before the real one: a small event log of three updates (a first load, the bad batch, the failed batch). Try the ready-made questions, then build your own.

```sim sdp-storyboard#eventlog
title: Event log playground
height: 780
caption: Filter on event_type and update_id, open the details JSON, explode the expectations array.
```

## 🧪 Your event log

Run the previous demos first: they created the retail pipeline and its updates.

```sql run
-- What kinds of events are there?
SELECT event_type, level, count(*) AS events
FROM sdp_retail_event_log
GROUP BY ALL
ORDER BY events DESC;
```

## 🕒 Update history

```sql run
-- One row per update: when it started, how it ended
SELECT origin.update_id,
       min(timestamp) AS started,
       max(timestamp) AS ended,
       max_by(details:update_progress.state, timestamp) AS final_state
FROM sdp_retail_event_log
WHERE event_type = 'update_progress'
GROUP BY origin.update_id
ORDER BY started DESC;
```

You should see your updates from the earlier demos, including one `FAILED` (the broken batch) followed by a `COMPLETED` one (after the fix). Dry runs appear too.

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
```

## 📦 Rows written per flow

`details` is a string holding JSON. `details:flow_progress.metrics.num_output_rows` extracts a value; `::bigint` casts it.

```sql run
-- Rows written by each flow in each update
SELECT origin.update_id,
       origin.flow_name,
       max(details:flow_progress.metrics.num_output_rows::bigint) AS rows_written
FROM sdp_retail_event_log
WHERE event_type = 'flow_progress'
  AND details:flow_progress.metrics.num_output_rows IS NOT NULL
GROUP BY ALL
ORDER BY min(timestamp) DESC, origin.flow_name;
```

```docs
Event log schema | https://docs.databricks.com/aws/en/ldp/monitor-event-log-schema
JSON path expression | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-json-path-expression
```

## 🚦 Expectation metrics

The expectations are a JSON **array**. `from_json` turns it into an array of structs, `explode` gives one row per expectation.

```sql run
-- Passed and failed records per expectation, summed over all updates
SELECT e.dataset,
       e.name                 AS expectation,
       sum(e.passed_records)  AS passed,
       sum(e.failed_records)  AS failed
FROM (
  SELECT explode(from_json(details:flow_progress.data_quality.expectations,
           'array<struct<name: string, dataset: string, passed_records: bigint, failed_records: bigint>>')) AS e
  FROM sdp_retail_event_log
  WHERE event_type = 'flow_progress'
)
GROUP BY ALL
ORDER BY failed DESC;
```

Expected after the expectations demo: `valid_quantity` 2 failed, `valid_customer`, `known_product` and `valid_discount` 1 each, `valid_order_id` 2 (counted in the update after the fix). Every other row passed.

> Metrics are per update. After a full refresh the old updates are still in the log: filter on `origin.update_id` when you need one update only.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
```

## 🕸️ Lineage

```sql run
-- Which datasets each flow reads and writes
SELECT details:flow_definition.output_dataset AS output_dataset,
       details:flow_definition.input_datasets AS input_datasets
FROM sdp_retail_event_log
WHERE event_type = 'flow_definition'
  AND origin.update_id = (SELECT max_by(origin.update_id, timestamp)
                          FROM sdp_retail_event_log WHERE event_type = 'create_update');
```

Unity Catalog also records table lineage: open `sdp_daily_revenue` in Catalog Explorer and look at the **Lineage** tab.

```docs
Event log schema | https://docs.databricks.com/aws/en/ldp/monitor-event-log-schema
Lineage in Unity Catalog | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage
```

## 💥 Errors

```sql run
-- Everything that went wrong, newest first
SELECT timestamp, origin.update_id, origin.flow_name, message
FROM sdp_retail_event_log
WHERE level = 'ERROR'
ORDER BY timestamp DESC;
```

```docs
Pipeline event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
```

## 🔧 The event_log() function

The same data through the table-valued function. It needs the pipeline id; as the owner you may call it.

```python run
# event_log() with the pipeline id (owner only)
import re
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
name = "dbxedu_sdp_%s_retail" % re.sub(r"[^a-z0-9]+", "_", w.current_user.me().user_name.split("@")[0].lower())
retail_id = next((p.pipeline_id for p in w.pipelines.list_pipelines(filter=f"name LIKE '{name}'") if p.name == name), None)
try:
    display(spark.sql(f"""
      SELECT event_type, count(*) AS events FROM event_log('{retail_id}')
      GROUP BY ALL ORDER BY events DESC"""))
except Exception as e:
    print("event_log() is not available here:", str(e).splitlines()[0])
    print("Use the published table sdp_retail_event_log instead.")
```

```docs
event_log table-valued function | https://docs.databricks.com/aws/en/sql/language-manual/functions/event_log
```

## 🔔 From queries to monitoring

- Save the update-history and expectation queries, and put them on a **dashboard**.
- Create a **SQL alert** on "failed records in the last day > 0" or "last update FAILED".
- Pipeline **notifications** send an email when an update fails, without any query.

```docs
Monitor pipelines | https://docs.databricks.com/aws/en/ldp/observability
Databricks SQL alerts | https://docs.databricks.com/aws/en/sql/user/alerts/
```

## ⚠️ Common mistakes

- ❌ Looking for a `data_quality` table. The numbers are in `flow_progress` events.
- ❌ Treating `details` as a struct (`details.flow_progress`). It is a string: use `details:flow_progress`.
- ❌ Summing metrics over all updates when you wanted the last one: filter on `origin.update_id`.
- ✅ Publish the event log to Unity Catalog and give your team `SELECT` on it.

## 🧭 Cheat sheet

| Question | Filter | Value |
|---|---|---|
| Did the update succeed? | `event_type = 'update_progress'` | `details:update_progress.state` |
| Rows written | `event_type = 'flow_progress'` | `details:flow_progress.metrics.num_output_rows` |
| Rule results | `event_type = 'flow_progress'` | `details:flow_progress.data_quality.expectations` |
| Lineage | `event_type = 'flow_definition'` | `output_dataset`, `input_datasets` |
| Who did it | `event_type = 'user_action'` | `details:user_action` |
| What broke | `level = 'ERROR'` | `message`, `error` |
