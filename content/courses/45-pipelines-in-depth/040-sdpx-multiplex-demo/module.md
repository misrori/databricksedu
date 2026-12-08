---
title: "Demo: a multiplex pipeline with VARIANT"
summary: Walk through the multiplex pipeline (bronze, fan-out, gold), create and run it, and check every routed and unrouted event. Then deliver the next file with a new payload field, find that field in bronze without any schema change, and work out what a full refresh would do to a protected bronze table.
icon: 🔱
level: Advanced
minutes: 25
group: Multiplex and sinks
kind: demo
tags: [Declarative Pipelines, Multiplex, VARIANT, Expectations, Full refresh]
---
# Demo: a multiplex pipeline with VARIANT

> Three SQL files turn one stream of business events into a bronze table, three typed tables, a dead-letter table and a campaign summary. You run it twice and account for every event.

**The one idea to remember:** bronze stores **every** event once, payload as `VARIANT`; each fan-out table reads **bronze** with its own checkpoint. A new payload field needs no change in bronze, and a full refresh rebuilds everything downstream from it.

## 📁 The pipeline folder

Open `pipelines/multiplex` next to this notebook. Three files, six datasets: `gold.sql` holds the campaign summary, shown with its results further down. The next demo drops a fourth file in.

```viz tree
{"root": {"icon": "📁", "label": "pipelines/multiplex/", "sub": "root folder, included with a glob", "color": "navy", "children": [
  {"icon": "📄", "label": "bronze.sql", "sub": "sdpx_events_bronze (ST): every event, payload VARIANT", "color": "bronze"},
  {"icon": "📄", "label": "fan_out.sql", "sub": "sdpx_marketing_events, sdpx_logistics_events, sdpx_store_events, sdpx_unrouted_events (ST)", "color": "silver"},
  {"icon": "📄", "label": "gold.sql", "sub": "sdpx_campaign_summary (MV)", "color": "gold"},
  {"icon": "🐍", "label": "sink.py (next demo)", "sub": "copied in from _extras/: a Delta sink", "color": "gray"}
 ]}}
```

```docs
What are pipelines? | https://docs.databricks.com/aws/en/ldp/concepts/pipelines
Use parameters with pipelines | https://docs.databricks.com/aws/en/ldp/parameters
```

## 🥉 bronze.sql: read once, keep everything

```viz code
title: pipelines/multiplex/bronze.sql (comments removed)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdpx_events_bronze
  TBLPROPERTIES ('quality' = 'bronze', 'pipelines.reset.allowed' = 'false')
AS SELECT
  `key`                            AS event_id,
  topic,
  `partition`,
  `offset`,
  CAST(`timestamp` AS TIMESTAMP)   AS event_ts,
  parse_json(value)                AS payload,
  _metadata.file_name              AS source_file,
  current_timestamp()              AS ingested_at
FROM STREAM read_files('${source}/events/business_events', format => 'json');
---
2 | protection | The bus keeps messages for days only. A full refresh of the pipeline leaves this table alone.
4-7 | the envelope | Typed, shared columns. `topic` is the routing key every fan-out table filters on. Backticks because `partition`, `offset` and `timestamp` are keywords.
8 | event time | The producer's time, cast from the JSON string.
9 | the payload | `value` is a JSON **string**; `parse_json` makes it `VARIANT`. Any shape fits.
10-11 | lineage | Which file, and when it was loaded. `_metadata` must be selected by name.
12 | the only reader | One `STREAM read_files` over the folder: one checkpoint on the source.
```

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
VARIANT type | https://docs.databricks.com/aws/en/sql/language-manual/data-types/variant-type
Pipeline properties | https://docs.databricks.com/aws/en/ldp/properties
```

## 🔱 fan_out.sql: one typed table per topic

All four tables follow the same pattern. The marketing table, shortened:

```viz code
title: pipelines/multiplex/fan_out.sql (sdpx_marketing_events)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdpx_marketing_events (
  CONSTRAINT has_campaign  EXPECT (campaign_id IS NOT NULL) ON VIOLATION DROP ROW,
  CONSTRAINT clicks_le_imp EXPECT (clicks <= impressions)
)
AS SELECT
  event_id,
  event_ts,
  payload:campaign_id::STRING    AS campaign_id,
  payload:impressions::BIGINT    AS impressions,
  payload:clicks::BIGINT         AS clicks,
  payload:spend_usd::DOUBLE      AS spend_usd
FROM STREAM(sdpx_events_bronze)
WHERE topic = 'marketing';
---
2-3 | rules | Expectations see the **typed** output. A payload without `campaign_id` is dropped; clicks above impressions only warn.
8-11 | paths + casts | Each table extracts only the fields of its own topic. The real file also takes `channel` and `conversions`.
12 | bronze, not the source | A streaming read of bronze: its own checkpoint, only new bronze rows per update.
13 | the route | A plain string filter on the envelope column, cheap and clear.
```

`sdpx_logistics_events` (rule `has_warehouse ... DROP ROW`) and `sdpx_store_events` look the same. `sdpx_unrouted_events` keeps `topic` and the whole `payload` for `topic IS NULL OR topic NOT IN ('marketing', 'logistics', 'store_ops')`.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
Streaming tables | https://docs.databricks.com/aws/en/ldp/streaming-tables
```

## 🧰 Helpers, create, dry run

Run the helper cell once per notebook. It defines `make_pipeline`, `run_pipeline`, `find_pipeline`, `add_source_file` and `drop_pipeline`.

<!--HELPERS-->

`make_pipeline` creates `dbxedu_sdpx_<you>_multiplex` from `pipelines/multiplex`, with the parameters `source` (your volume path), `catalog` and `schema`, and the event log table `sdpx_multiplex_event_log`. The dry run checks every file and column and writes nothing. ⏳ About 1 to 2 minutes.

```python run
# Create (or update) the multiplex pipeline, then a dry run
multiplex_id = make_pipeline("multiplex", "multiplex")
run_pipeline(multiplex_id, validate_only=True)
```

Open the printed link: the graph shows bronze, four fan-out tables and the summary, but no row counts yet.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## ▶️ The first update

⏳ **Long-running step: about 2 to 5 minutes.** Watch the graph: bronze fills first, then the four fan-out tables in parallel, then gold.

```python run
# First real update: both event files
run_pipeline(multiplex_id)
```

```sql run
-- Every event has exactly one home
SELECT 'sdpx_events_bronze' AS dataset, count(*) AS row_count FROM sdpx_events_bronze
UNION ALL SELECT 'sdpx_marketing_events', count(*) FROM sdpx_marketing_events
UNION ALL SELECT 'sdpx_logistics_events', count(*) FROM sdpx_logistics_events
UNION ALL SELECT 'sdpx_store_events',     count(*) FROM sdpx_store_events
UNION ALL SELECT 'sdpx_unrouted_events',  count(*) FROM sdpx_unrouted_events;
```

Expected: bronze **240**, marketing **78**, logistics **76**, store **66**, unrouted **20**. 78 + 76 + 66 + 20 = 240: nothing lost, nothing counted twice.

```docs
Monitor pipelines in the UI | https://docs.databricks.com/aws/en/ldp/monitoring-ui
```

## 🔍 Check the routing and the rules

```sql run
-- What landed in the dead-letter table, and what the rules said
SELECT topic, count(*) AS events FROM sdpx_unrouted_events GROUP BY topic;
SELECT event_id, topic, payload FROM sdpx_unrouted_events ORDER BY event_id LIMIT 3;

SELECT e.dataset, e.name AS expectation, sum(e.passed_records) AS passed, sum(e.failed_records) AS failed
FROM (SELECT explode(from_json(details:flow_progress:data_quality:expectations,
        'array<struct<name: string, dataset: string, passed_records: int, failed_records: int>>')) AS e
      FROM sdpx_multiplex_event_log
      WHERE event_type = 'flow_progress')
GROUP BY ALL ORDER BY 1, 2;
```

Unrouted: only `payments`, **20** events, with `payment_id`, `method`, `amount_eur` and `currency` in the payload. Rules: `has_campaign` and `clicks_le_imp` passed **78**, `has_warehouse` passed **76**, **0** failed. The data is clean; the rules are there for the day it is not.

```docs
Monitor pipelines with the event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs
```

## 📊 The campaign summary

```sql
CREATE OR REFRESH MATERIALIZED VIEW sdpx_campaign_summary AS
SELECT campaign_id, channel, count(*) AS reports,
       sum(impressions) AS impressions, sum(clicks) AS clicks, sum(conversions) AS conversions,
       round(sum(spend_usd), 2) AS spend_usd,
       round(sum(clicks) / nullif(sum(impressions), 0), 4) AS ctr,
       round(sum(spend_usd) / nullif(sum(conversions), 0), 2) AS cost_per_conversion
FROM sdpx_marketing_events
GROUP BY ALL;
```

A materialized view, because an aggregate must reflect **all** marketing rows, not only the new ones. `nullif(..., 0)` turns a division by zero into NULL instead of an error. Gold reads typed columns only: it never touches `VARIANT`.

```sql run
-- 6 campaigns x 3 channels, cheapest conversions first
SELECT * FROM sdpx_campaign_summary ORDER BY cost_per_conversion LIMIT 10;

SELECT count(*) AS summary_rows, sum(reports) AS reports FROM sdpx_campaign_summary;
```

Expected: **18** rows (campaigns `CMP-01` to `CMP-06` on `email`, `search` and `social`) and **78** reports, one per marketing event. Your numbers in `ctr` and `cost_per_conversion` come from the data; compare channels, not single values.

```docs
Materialized views | https://docs.databricks.com/aws/en/ldp/materialized-views
```

## 📨 The next delivery

The bus delivers 60 more events: 20 marketing, 18 logistics, 16 store_ops and 6 payments. Five of the marketing payloads carry a field nobody announced: `budget_usd`. **Predict** every count before you run. ⏳ About 2 to 4 minutes.

```python run
# The next file arrives, then an ordinary update
dbutils.fs.cp(f"{VOLUME_PATH}/staging/events_part_0003.json",
              f"{VOLUME_PATH}/events/business_events/events_part_0003.json")
run_pipeline(multiplex_id)
display(spark.sql("""
  SELECT source_file, count(*) AS row_count FROM sdpx_events_bronze GROUP BY ALL ORDER BY source_file"""))
```

Run the count cell of the first update again. Expected: bronze **300**, marketing **98**, logistics **94**, store **82**, unrouted **26**; the summary still has **18** rows, now with **98** reports. Bronze read only `events_part_0003.json`; each fan-out table read only the 60 new bronze rows.

```docs
How do pipelines refresh? | https://docs.databricks.com/aws/en/ldp/concepts/refresh
```

## 🧬 The new field: already in bronze

Nobody changed `bronze.sql`, and the update did not fail. The new field sits inside the `VARIANT`:

```sql run
-- budget_usd: stored in bronze, ignored by the fan-out table
SELECT event_id, payload:campaign_id::STRING AS campaign_id,
       payload:budget_usd::DOUBLE AS budget_usd, source_file
FROM sdpx_events_bronze
WHERE topic = 'marketing' AND payload:budget_usd IS NOT NULL
ORDER BY event_id;

SELECT schema_of_variant_agg(payload) AS marketing_shape
FROM sdpx_events_bronze WHERE topic = 'marketing';
```

Expected: **5** rows, all from `events_part_0003.json`, budgets of 500 to 2,500. The merged shape now lists `budget_usd`. `sdpx_marketing_events` has no such column: the field is not lost, it is just not extracted yet.

```docs
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
schema_of_variant_agg | https://docs.databricks.com/aws/en/sql/language-manual/functions/schema_of_variant_agg
```

## ➕ Surfacing the field

To give marketing the new column you would add one line to `fan_out.sql` (display-only: leave the course file as it is):

```sql
  payload:spend_usd::DOUBLE      AS spend_usd,
  payload:budget_usd::DOUBLE     AS budget_usd       -- new column
```

```viz table
{"title": "sdpx_marketing_events after the change", "columns": ["event_id", "from", "payload has budget?", "budget_usd"],
 "rows": [["EV-00003", "part_0001.json", "no", "-"], ["EV-00242", "events_part_0003.json", "yes, 2500", "-"]],
 "steps": [
  {"label": "Before", "note": "No `budget_usd` column. EV-00242 carries a budget, but only in bronze."},
  {"label": "Normal update", "note": "The column is added. Rows already in the table are **not** read again, so both stay NULL. Only events that arrive from now on get a value.", "upd": {"0": {"budget_usd": null}, "1": {"budget_usd": null}}, "add": [["(next file)", "a future delivery", "yes, 1000", 1000]], "hl": [1, 2]},
  {"label": "Refresh this table", "note": "A full refresh of **only** `sdpx_marketing_events` re-reads all of bronze: EV-00242 gets **2500**, EV-00003 stays NULL. Bronze is untouched.", "upd": {"1": {"budget_usd": 2500}}, "hl": [1]}
 ]}
```

A selective refresh from the SDK: `w.pipelines.start_update(multiplex_id, full_refresh_selection=["sdpx_marketing_events"])`, or **Run pipeline with full table refresh** on one table in the editor. It is cheap here because bronze holds every payload.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## ⟳ Full refresh with a protected bronze

What would **Run pipeline with full table refresh** do to the whole pipeline now? Step through it.

```viz table
{"title": "Full refresh of the multiplex pipeline", "columns": ["dataset", "before", "full refresh", "after"],
 "rows": [["sdpx_events_bronze", 300, "-", "-"], ["sdpx_marketing_events", 98, "-", "-"], ["sdpx_logistics_events", 94, "-", "-"],
          ["sdpx_store_events", 82, "-", "-"], ["sdpx_unrouted_events", 26, "-", "-"], ["sdpx_campaign_summary", 18, "-", "-"]],
 "steps": [
  {"label": "Before", "note": "Two updates, 300 events."},
  {"label": "Bronze", "note": "`pipelines.reset.allowed = false`: bronze is **not** truncated and keeps its checkpoint. It only picks up new files, like a normal update.", "upd": {"0": {"full refresh": "skipped (protected)", "after": 300}}, "hl": [0]},
  {"label": "Fan-out", "note": "Truncated, checkpoints cleared, then **rebuilt from bronze**: all 300 bronze rows are read again and routed. Same counts.", "upd": {"1": {"full refresh": "truncate, re-read bronze", "after": 98}, "2": {"full refresh": "truncate, re-read bronze", "after": 94}, "3": {"full refresh": "truncate, re-read bronze", "after": 82}, "4": {"full refresh": "truncate, re-read bronze", "after": 26}}, "hl": [1, 2, 3, 4]},
  {"label": "Gold", "note": "The materialized view is recomputed from the rebuilt marketing table.", "upd": {"5": {"full refresh": "recomputed", "after": 18}}, "hl": [5]}
 ]}
```

Nothing is lost, because bronze, the only table that depends on the expiring source, was protected. ⏳ Optional, about 3 to 5 minutes. Not needed for the next demo; if you run it **after** the next demo, its sink receives every logistics event a second time.

```python run
# Optional: full refresh of the whole pipeline. Bronze is skipped; the rest is rebuilt from it
# run_pipeline(multiplex_id, full_refresh=True)
```

> 🎯 **Exam tip:** a full refresh can be scoped. `full_refresh_selection` (SDK and API) or the table picker in the editor rebuilds only the tables you name; `refresh_selection` runs a normal update on a subset. Pair that with `pipelines.reset.allowed = false` on bronze, and a fix in one fan-out table never touches the source.

```docs
Full refresh for streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
Pipeline properties | https://docs.databricks.com/aws/en/ldp/properties
```

## ⚠️ Common mistakes

- ❌ Expecting a new column in a streaming table to fill old rows. Only new rows get it; refresh that one table to backfill.
- ❌ Changing `bronze.sql` when a payload field is added. The `VARIANT` already holds it.
- ❌ Full-refreshing everything to fix one fan-out table. Select the table.
- ❌ Ignoring `sdpx_unrouted_events`. A growing count means a topic nobody handles.
- ✅ Reconcile after every change: fan-out tables plus unrouted = bronze.

## 🧭 Cheat sheet

| Task | How |
|---|---|
| Create or update the pipeline | `make_pipeline("multiplex", "multiplex")` |
| Dry run / update | `run_pipeline(id, validate_only=True)` / `run_pipeline(id)` |
| Read a new payload field | `payload:budget_usd::DOUBLE` on bronze |
| Rebuild one table | `w.pipelines.start_update(id, full_refresh_selection=[...])` |
| Rebuild all but bronze | `run_pipeline(id, full_refresh=True)` with `pipelines.reset.allowed = false` |
| Data quality counts | event log, `details:flow_progress:data_quality:expectations` |
