---
title: "Final exam: Declarative Pipelines in Depth"
summary: Review what the Data Engineer Professional exam asks about flows, multiplex streams, sinks, SCD Type 2 and advanced data quality, the traps it likes, and test yourself with 20 scenario questions.
icon: 🎓
level: Advanced
minutes: 25
group: Final exam
kind: exam
tags: [Declarative Pipelines, Exam, Data Engineer Professional, Flows, SCD Type 2, Data quality]
---
# Final exam: Declarative Pipelines in Depth

> At Professional level the exam rarely asks "what is a streaming table". It describes a pipeline that is already running, then changes something: a new source, a renamed flow, a full refresh, a late event, a new column. You pick what happens, or what to do.

**The one idea to remember:** for every scenario ask **what remembers the progress** (a flow's checkpoint, a sequence column, a table property) and **what happens to rows already written**. Most wrong answers forget one of the two.

## 📋 What the exam asks

| Topic | Typical question |
|---|---|
| Flows | add a source without a full refresh? what does renaming a flow do? one-time backfill? |
| Layout | liquid clustering on pipeline tables: `CLUSTER BY` or `AUTO`, and why not partitions? |
| Multiplex | one topic, many event types: where to parse, what a new fan-out table reads |
| Sinks | write outside the pipeline: which API, which flows, what a full refresh does |
| SCD Type 2 | which columns create history, deletes, late events, "as of" queries |
| Advanced quality | NULLs in rules, schema drift, quarantine that adds up |

## 🔁 Flows: the traps

```viz compare
{"title": "Three sources into one bronze table",
 "items": [
  {"icon": "🧩", "title": "One flow per source", "sub": "CREATE FLOW ... INSERT INTO ... BY NAME", "color": "green", "points": ["✅ each flow has its own checkpoint", "✅ add a source = add a flow, no full refresh", "✅ one broken source fails only its flow"]},
  {"icon": "🔗", "title": "One flow with UNION ALL", "sub": "AS SELECT ... UNION ALL ...", "color": "red", "points": ["❌ adding a source changes the query", "❌ usually needs a full refresh", "❌ one broken source fails the whole flow"]},
  {"icon": "1️⃣", "title": "INSERT ONCE INTO", "sub": "a backfill flow", "color": "blue", "points": ["runs a single time", "runs again only on a full refresh", "for history next to a live stream"]}
 ]}
```

- The **flow name is the checkpoint**. Rename a flow and it reads its source from the start again: an append target gets **duplicates**.
- Expectations go on the **target table** (or `create_streaming_table(expect_all=...)`), never on `CREATE FLOW` or `@dp.append_flow`. They check every flow that writes into it.
- Liquid clustering: `CLUSTER BY (col)` or `CLUSTER BY AUTO` (needs predictive optimization) on streaming tables and materialized views. Keys can change without a rewrite. It replaces `PARTITIONED BY` and Z-ORDER.

> 🎯 **Exam tip:** "a fourth source must be added next month, without reprocessing the other three" is **one more flow**. "Load last year's archive once next to the live stream" is `INSERT ONCE INTO` (Python: `@dp.append_flow(once=True)`).

```docs
Load and process data incrementally with flows | https://docs.databricks.com/aws/en/ldp/concepts/flows
CREATE FLOW | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
Liquid clustering | https://docs.databricks.com/aws/en/tables/clustering
```

## 🔀 Multiplex and sinks: the traps

- **Multiplex**: ingest the topic **once** into bronze; keep the payload as **VARIANT** (`parse_json(value)`) and read it with `payload:field::TYPE`. A new payload field needs no bronze change.
- A **new fan-out table** reads bronze as a stream **from the beginning**: it gets the full history of its event type. Keep a catch-all table for topics nobody routes yet.
- `'pipelines.reset.allowed' = 'false'` on bronze: a **full refresh skips** that table. Use it when the source (a message bus) cannot be read again.
- **Sinks**: Python only (`dp.create_sink`), streaming only, written by `@dp.append_flow` (or `update_flow`), **no expectations**. A full refresh does **not** clean the sink: reprocessed rows are **appended again**. Deleting the pipeline leaves the sink table.
- **Iceberg reads (UniForm)**: table properties `delta.enableIcebergCompatV2` and `delta.universalFormat.enabledFormats = 'iceberg'`. IcebergCompatV2 cannot be enabled on streaming tables or materialized views: a sink writes a plain Delta table you can configure. Iceberg clients **read only**.

> 🎯 **Exam tip:** "after a full refresh, the export table has every row twice" means the export is a **sink**. Pipeline-managed tables are truncated and rebuilt; sinks only receive appends.

```docs
Sinks | https://docs.databricks.com/aws/en/ldp/ldp-sinks
VARIANT type | https://docs.databricks.com/aws/en/sql/language-manual/data-types/variant-type
Iceberg reads (UniForm) | https://docs.databricks.com/aws/en/delta/iceberg-reads
```

## 🕰️ SCD Type 2: the traps

```viz table
{"title": "Customer 5: two tier changes, listed in the wrong order", "columns": ["tier", "__START_AT", "__END_AT"],
 "rows": [["Bronze", "11-01 09:40", null]],
 "steps": [
  {"label": "Before", "note": "One open version. `__END_AT IS NULL` means current."},
  {"label": "The batch", "note": "Gold (11-05 10:00) is listed **before** Silver (11-04 09:00). Arrival order is not the truth."},
  {"label": "SEQUENCE BY changed_at", "note": "AUTO CDC orders by the sequence column: Bronze ends at 11-04 09:00, Silver lasts one day, Gold is open. Same result whatever the arrival order.", "upd": {"0": {"__END_AT": "11-04 09:00"}}, "add": [["Silver", "11-04 09:00", "11-05 10:00"], ["Gold", "11-05 10:00", null]], "hl": [1, 2]}
 ]}
```

- `TRACK HISTORY ON * EXCEPT (email)`: an email-only change **updates the open row in place**; no new version. Change a tracked column and a new version opens.
- `APPLY AS DELETE WHEN ...` in Type 2 **closes** the open version (sets `__END_AT`); nothing is physically removed. A key that comes back opens a **new** version.
- Current rows: `WHERE __END_AT IS NULL`. Deleted keys: no open version at all. **As of** time `t`: `__START_AT <= t AND (__END_AT IS NULL OR __END_AT > t)`.
- The target is an empty streaming table filled by `CREATE FLOW ... AS AUTO CDC INTO`. Normalize the operation (`upper(operation)`) before AUTO CDC sees it.

```docs
AUTO CDC | https://docs.databricks.com/aws/en/ldp/cdc
AUTO CDC INTO (SQL) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-apply-changes-into
```

## 🧯 Advanced data quality: the traps

- A rule that returns **NULL** counts as **failed**. Optional column: `col IS NULL OR <check>`. Required column: `col IS NOT NULL AND <check>`.
- `TRY_CAST` turns garbage into NULL: a NULL-tolerant rule then passes it. Keep the raw text, or make the rule strict.
- Resilient bronze: `inferColumnTypes => false` (all STRING), `schemaHints` for announced columns, `schemaEvolutionMode => 'rescue'` for the rest (`_rescued_data`, a JSON string: `_rescued_data:field`). Default `addNewColumns` stops the stream once per new column.
- Quarantine: **WARN** rules (for metrics) plus `is_quarantined = NOT coalesce(rules, FALSE)`, then split. With `DROP ROW` on that table the bad rows vanish before they are flagged. Prove `bronze = valid + quarantine`.

> 🎯 **Exam tip:** "thousands of violations, all on rows older than the new column" is a NULL-intolerant rule, not bad data. Fix the rule; do not drop, fail or full refresh.

```docs
Expectation recommendations and advanced patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
Schema inference and evolution in Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## 🎮 Which pattern when?

```sim pipelines-storyboard#decide
title: Which pattern when?
height: 640
caption: Six situations from the course. Pick the pattern before you read the answer, then count how many you got right.
```

## 🧭 Cheat sheet

| If the scenario says... | Answer |
|---|---|
| add a source, keep the others' progress | a new flow into the same table |
| renamed a flow, now there are duplicates | the name is the checkpoint; rename back or full refresh |
| one topic, many shapes | multiplex bronze with VARIANT, one table per type |
| full refresh must not touch this table | `'pipelines.reset.allowed' = 'false'` |
| write to a table the pipeline does not own | Delta sink + `append_flow` |
| keep history, but not for email changes | `STORED AS SCD TYPE 2` + `TRACK HISTORY ON * EXCEPT (email)` |
| keep every bad row, with a reason | WARN rules + NULL-safe flag + split |
