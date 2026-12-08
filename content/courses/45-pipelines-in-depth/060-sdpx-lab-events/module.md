---
title: "Lab: a pipeline for the payments team"
summary: Write a multiplex pipeline yourself. Ingest the business events once into a protected VARIANT bronze, fan out the payments topic with a drop rule and a warn rule, build a daily report, export the payments to a Delta table through a sink, then deliver the next file and work out what a full refresh would do to the export.
icon: 💳
level: Advanced
minutes: 25
group: Multiplex and sinks
kind: lab
tags: [Declarative Pipelines, Lab, Multiplex, VARIANT, Sinks, Expectations]
---
# Lab: a pipeline for the payments team

> The payments team has noticed that its events are on the message bus, but no table of the multiplex pipeline handles them: they land in `sdpx_unrouted_events`. They want their own table, a daily report per payment method, and a copy in a Delta table that finance owns.

**The one idea to remember:** a fan-out table is one streaming table with one `WHERE topic = ...`, and a sink is two Python definitions. The hard part is not the code: it is knowing which tables a full refresh rebuilds and which ones it only **appends to again**.

## 🗂️ The scenario and the starter files

You build your own pipeline, `lab_events`, next to the multiplex demo pipeline. It reads the same event folder, so nothing you break here touches the demo.

```viz flow
{"title": "pipelines/lab_events/: what you build",
 "nodes": [
  {"icon": "📨", "title": "business_events/", "sub": "JSON lines, 4 topics", "color": "gray"},
  {"icon": "🥉", "title": "sdpx_lab_events_bronze", "sub": "Task 1: VARIANT, protected", "color": "bronze"},
  {"icon": "💳", "title": "sdpx_lab_payments", "sub": "Task 2: 2 rules", "color": "silver"},
  {"icon": "📊", "title": "sdpx_lab_payments_daily", "sub": "Task 3: report", "color": "gold"},
  {"icon": "🚪", "title": "sdpx_lab_payments_export", "sub": "Task 4: Delta sink", "color": "teal"}
 ],
 "steps": [
  {"label": "Task 1", "focus": [0, 1], "note": "Every event once, whatever its topic. The payload stays a VARIANT."},
  {"label": "Task 2", "focus": [1, 2], "note": "Fan out one topic: `WHERE topic = 'payments'`, then type the payload fields."},
  {"label": "Task 3", "focus": [2, 3], "note": "The report must always cover every payment: pick the dataset type for that."},
  {"label": "Task 4", "focus": [2, 4], "note": "`export.py`: a table outside the pipeline, filled by an append flow."}
 ]}
```

Open `pipelines/lab_events/events.sql` and `export.py` next to this notebook in new browser tabs. The solution is in `pipelines/lab_events_solution/`: look only when stuck.

```python run
# The raw events per topic, and three payment payloads
display(spark.sql(f"""
  SELECT topic, count(*) AS events, min(`timestamp`) AS first_event, max(`timestamp`) AS last_event
  FROM read_files('{VOLUME_PATH}/events/business_events', format => 'json')
  GROUP BY topic ORDER BY events DESC"""))
display(spark.sql(f"""
  SELECT `key`, value FROM read_files('{VOLUME_PATH}/events/business_events', format => 'json')
  WHERE topic = 'payments' LIMIT 3"""))
```

Expected: marketing **78**, logistics **76**, store_ops **66**, payments **20**. If you already ran the multiplex demo with the third delivery, the folder holds 300 events: 98, 94, 82 and **26**. Note the payload fields: `payment_id`, `method`, `amount_eur`, `currency`.

```docs
Read files with read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🧩 Task 1: the multiplex bronze

Two `<FILL_IN>`s. The payload is a JSON **string**: one function turns it into a `VARIANT`. And a message bus forgets old messages after a few days, so a full refresh could never read them again: protect the table.

```sql
CREATE OR REFRESH STREAMING TABLE sdpx_lab_events_bronze
  TBLPROPERTIES (<FILL_IN>)
AS SELECT
  `key`                          AS event_id,
  topic,
  CAST(`timestamp` AS TIMESTAMP) AS event_ts,
  <FILL_IN>(value)               AS payload,
  _metadata.file_name            AS source_file
FROM STREAM read_files('${source}/events/business_events', format => 'json');
```

```sql solution
CREATE OR REFRESH STREAMING TABLE sdpx_lab_events_bronze
  TBLPROPERTIES ('pipelines.reset.allowed' = 'false')
AS SELECT
  `key`                          AS event_id,
  topic,
  CAST(`timestamp` AS TIMESTAMP) AS event_ts,
  parse_json(value)              AS payload,
  _metadata.file_name            AS source_file
FROM STREAM read_files('${source}/events/business_events', format => 'json');
```

> 🎯 **Exam tip:** `pipelines.reset.allowed = false` blocks only the **full refresh** of that table. Incremental updates keep appending new data, and the downstream tables can still be fully refreshed.

```docs
VARIANT type | https://docs.databricks.com/aws/en/sql/language-manual/data-types/variant-type
parse_json function | https://docs.databricks.com/aws/en/sql/language-manual/functions/parse_json
Pipeline table properties | https://docs.databricks.com/aws/en/ldp/properties
```

## 🧩 Task 2: fan out the payments topic

Read the bronze **as a stream**, keep only the payments topic, extract and type the four payload fields with `payload:field::TYPE`. Two rules:

- `positive_amount`: `amount_eur > 0` → **drop** the row
- `known_method`: `method` is `card`, `transfer` or `wallet` → **warn** only

```sql
CREATE OR REFRESH STREAMING TABLE sdpx_lab_payments (
  CONSTRAINT positive_amount EXPECT (<FILL_IN>) ON VIOLATION <FILL_IN>,
  CONSTRAINT known_method    EXPECT (<FILL_IN>)
)
AS SELECT event_id, event_ts,
  <FILL_IN> AS payment_id, <FILL_IN> AS method, <FILL_IN> AS amount_eur, <FILL_IN> AS currency
FROM STREAM(sdpx_lab_events_bronze)
WHERE <FILL_IN>;
```

```sql solution
CREATE OR REFRESH STREAMING TABLE sdpx_lab_payments (
  CONSTRAINT positive_amount EXPECT (amount_eur > 0)                            ON VIOLATION DROP ROW,
  CONSTRAINT known_method    EXPECT (method IN ('card', 'transfer', 'wallet'))
)
AS SELECT
  event_id,
  event_ts,
  payload:payment_id::STRING  AS payment_id,
  payload:method::STRING      AS method,
  payload:amount_eur::DOUBLE  AS amount_eur,
  payload:currency::STRING    AS currency
FROM STREAM(sdpx_lab_events_bronze)
WHERE topic = 'payments';
```

The rules reference the **output** column names (`amount_eur`, `method`): expectations are checked on the rows the query produces. A payload without `amount_eur` gives NULL, and `NULL > 0` is neither TRUE nor FALSE. Here every payment has an amount; in production write the rule so it can never be NULL: `amount_eur IS NOT NULL AND amount_eur > 0`.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
Query VARIANT data | https://docs.databricks.com/aws/en/semi-structured/variant
```

## 🧩 Task 3: the daily report

One row per day and payment method: `day`, `method`, `payments` (count) and `amount_eur` (sum, 2 decimals). The report must **always** show the totals over all payments, also when an older payment is corrected. Which dataset type guarantees that?

```sql
CREATE OR REFRESH <FILL_IN> sdpx_lab_payments_daily
AS SELECT
  <FILL_IN>
FROM sdpx_lab_payments
GROUP BY ALL;
```

```sql solution
CREATE OR REFRESH MATERIALIZED VIEW sdpx_lab_payments_daily
AS SELECT
  CAST(event_ts AS DATE)    AS day,
  method,
  count(*)                  AS payments,
  round(sum(amount_eur), 2) AS amount_eur
FROM sdpx_lab_payments
GROUP BY ALL;
```

A materialized view always equals its query over all of its input. A streaming table would aggregate each micro-batch on its own and append partial rows.

```docs
CREATE MATERIALIZED VIEW (pipelines) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-materialized-view
```

## 🧩 Task 4: the export through a Delta sink

Finance wants the payments in `sdpx_lab_payments_export`, a table **they** own and may configure. That is a sink: Python only, two definitions. Fill in the four `<FILL_IN>`s of `export.py`.

```viz code
title: pipelines/lab_events_solution/export.py
lang: python
---
from pyspark import pipelines as dp

catalog = spark.conf.get("catalog")
schema = spark.conf.get("schema")

dp.create_sink(
    name="sdpx_lab_payments_sink",
    format="delta",
    options={"tableName": f"{catalog}.{schema}.sdpx_lab_payments_export"},
)

@dp.append_flow(name="sdpx_lab_payments_sink_flow", target="sdpx_lab_payments_sink")
def sdpx_lab_payments_sink_flow():
    return spark.readStream.table("sdpx_lab_payments")
---
1 | Import | The pipelines module (`import dlt` in old code).
3-4 | Parameters | `make_pipeline` sets `catalog` and `schema` in the pipeline configuration: the sink needs a full table name.
6-10 | Register | `create_sink` only names the destination: a Delta table by name. Nothing is written yet.
12 | Append flow | The only kind of flow a sink accepts. `target` is the **sink** name, not the table name.
13-14 | Streaming source | `readStream`: each update appends only the payments that are new since the last one.
```

```python solution
dp.create_sink(
    name="sdpx_lab_payments_sink",
    format="delta",
    options={"tableName": f"{catalog}.{schema}.sdpx_lab_payments_export"},
)

@dp.append_flow(name="sdpx_lab_payments_sink_flow", target="sdpx_lab_payments_sink")
def sdpx_lab_payments_sink_flow():
    return spark.readStream.table("sdpx_lab_payments")
```

A Python file with `<FILL_IN>` does not even parse, so the dry run fails until this file is done. SQL and Python files live happily in the same pipeline folder.

```docs
Sinks in pipelines | https://docs.databricks.com/aws/en/ldp/ldp-sinks
create_sink (Python) | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-sink
append_flow (Python) | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-append-flow
```

## 🧰 Helpers

The helper cell defines `make_pipeline`, `run_pipeline`, `find_pipeline` and `drop_pipeline`. The pipeline writes into your course schema, and its event log goes to `sdpx_lab_events_event_log`.

<!--HELPERS-->

## 🧩 Task 5: create, dry run, run

Create the pipeline from your folder, dry run it, fix what the dry run reports, dry run again. When it passes, run a real update. Out of time? Use `"lab_events_solution"` as the folder.

```python todo
# TODO: create the pipeline "lab_events" from pipelines/lab_events, dry run it, then run it
#       (⏳ 2 to 5 minutes each, the first update starts the serverless compute)
lab_events_id = make_pipeline("lab_events", ...)
```

```python solution
lab_events_id = make_pipeline("lab_events", "lab_events")          # or "lab_events_solution"
if run_pipeline(lab_events_id, validate_only=True) == "COMPLETED":
    run_pipeline(lab_events_id)
```

Then check the counts:

```sql run
-- Rows in each dataset of the lab pipeline, and in the export table
SELECT (SELECT count(*) FROM sdpx_lab_events_bronze)   AS bronze,
       (SELECT count(*) FROM sdpx_lab_payments)        AS payments,
       (SELECT count(*) FROM sdpx_lab_payments_export) AS export,
       (SELECT count(*) FROM sdpx_lab_payments_daily)  AS report_rows;
```

Expected: bronze **240**, payments **20**, export **20**, report **6** rows (2 days × 3 methods). If the third delivery was already in the folder: 300, **26**, **26** and 9. No payment breaks a rule: `positive_amount` dropped 0 rows, `known_method` warned about 0 (see the pipeline page, *Data quality* tab).

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🧩 Task 6: the next delivery

The bus delivers `staging/events_part_0003.json`: 60 events, 6 of them payments. The multiplex demo may have copied it already, so the cell copies it **only if it is missing**. Predict before you run: how many rows will the payments flow read, and how many will the sink flow append?

```python run
# Copy the third delivery into the events folder, only if no part_0003 file is there yet
events_dir = f"{VOLUME_PATH}/events/business_events"
present = [f.name for f in dbutils.fs.ls(events_dir) if f.name.endswith("part_0003.json")]
if present:
    print("already there:", present, "- nothing copied")
else:
    dbutils.fs.cp(f"{VOLUME_PATH}/staging/events_part_0003.json", f"{events_dir}/events_part_0003.json")
    print("copied events_part_0003.json")
run_pipeline(lab_events_id)
display(spark.sql("""
  SELECT (SELECT count(*) FROM sdpx_lab_payments)        AS payments,
         (SELECT count(*) FROM sdpx_lab_payments_export) AS export"""))
display(spark.sql("SELECT * FROM sdpx_lab_payments_daily ORDER BY day, method"))
```

Expected: payments **26**, export **26**, 9 report rows; 11-04 adds card 1, transfer 3, wallet 2. If the file was copied in the first run already, this update read nothing new and the numbers stay the same. Either way the sink appended each payment exactly once: its flow has a checkpoint like any other streaming flow.

```docs
How do pipelines refresh? | https://docs.databricks.com/aws/en/ldp/concepts/refresh
```

## 🧩 Task 7: think, what would a full refresh do?

Someone clicks **Full refresh all** on this pipeline. Predict the row count of each table afterwards, then read the solution. Do not run it.

```viz timeline
{"title": "A full refresh of lab_events, table by table",
 "items": [
  {"label": "bronze", "title": "Left alone", "sub": "26 payments stay", "color": "bronze", "note": "`pipelines.reset.allowed = false`: no truncate, the checkpoint stays, so it reads nothing new."},
  {"label": "payments", "title": "Rebuilt", "sub": "26 → 0 → 26", "color": "silver", "note": "Truncated, checkpoint cleared, re-read from the bronze. That is why the bronze must survive."},
  {"label": "daily", "title": "Recomputed", "sub": "9 rows", "color": "gold", "note": "A materialized view is recomputed from its input anyway."},
  {"label": "export", "title": "Appended again", "sub": "26 → 52", "color": "red", "note": "The pipeline never clears a sink. The sink flow's checkpoint is reset, so it re-reads all 26 payments and appends them again: every payment twice."}
 ]}
```

```sql solution
-- bronze 300 events (26 payments), payments 26, daily 9 rows, export 52: each event_id twice.
-- A full refresh does not clean up a sink: reprocessed data is appended to it.
-- How to avoid it:
--   1. Do not full refresh a pipeline that writes to a sink; refresh the tables you need instead.
--   2. If you must rebuild: TRUNCATE TABLE sdpx_lab_payments_export first (you own it), then full refresh.
--   3. Make readers safe: deduplicate on event_id. This query finds the duplicates:
SELECT event_id, count(*) AS copies
FROM sdpx_lab_payments_export
GROUP BY event_id HAVING count(*) > 1;
```

> 🎯 **Exam tip:** a sink is outside the pipeline's managed scope: no expectations on it, it is not dropped with the pipeline, and a full refresh **does not clean it up**. Reprocessed rows are appended.

```docs
Sinks in pipelines | https://docs.databricks.com/aws/en/ldp/ldp-sinks
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🎮 Replay the sink in the storyboard

Click the managed targets and the sinks, then open the second step: the two definitions you just wrote, and what a sink cannot do.

```sim pipelines-storyboard#sinks
title: Sinks: writing outside the pipeline
height: 680
caption: Compare a streaming table with a Delta sink, then answer the question at the end.
```

## ⚠️ Common mistakes

- ❌ `target="sdpx_lab_payments_export"` in the append flow: the target is the **sink name**, not the table.
- ❌ `spark.read.table(...)` as the sink source: a sink takes a streaming source, use `readStream`.
- ❌ A streaming table for the daily report: it aggregates each batch on its own and never corrects older days.
- ❌ Forgetting `pipelines.reset.allowed = false` on a bronze fed by a message bus: one full refresh and the history is gone.

## 🧭 Cheat sheet

| Need | Code |
|---|---|
| JSON string → VARIANT | `parse_json(value) AS payload` |
| Typed field from a VARIANT | `payload:amount_eur::DOUBLE` |
| Fan out one topic | `FROM STREAM(bronze) WHERE topic = 'payments'` |
| Protect a table from full refresh | `TBLPROPERTIES ('pipelines.reset.allowed' = 'false')` |
| Delta sink | `dp.create_sink(name, format="delta", options={"tableName": ...})` |
| Fill the sink | `@dp.append_flow(target=<sink name>)` + `spark.readStream.table(...)` |

## 🧹 Clean-up

Keep the pipeline until the end of the course. Deleting the pipeline drops its streaming tables and materialized view, but **not** the export table: a sink table is yours to drop.

```python
# Optional clean-up, when you are done with the course
# drop_pipeline("lab_events")
# spark.sql("DROP TABLE IF EXISTS sdpx_lab_payments_export")
```
