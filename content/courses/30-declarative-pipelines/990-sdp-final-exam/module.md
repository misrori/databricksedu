---
title: "Final exam: Declarative Pipelines"
summary: Review what the Data Engineer Associate exam asks about Lakeflow Spark Declarative Pipelines, the traps it likes, and test yourself with 20 exam-style scenario questions.
icon: 🎓
level: Intermediate
minutes: 30
group: Final exam
kind: exam
tags: [Declarative Pipelines, Exam, Data Engineer Associate]
---
# Final exam: Declarative Pipelines

> The exam does not ask you to write a pipeline. It describes a situation and asks which dataset type, which expectation action, which setting or which clause fits. This page lists what it asks and where people slip.

**The one idea to remember:** read every scenario for **three words**: is the input **append-only or changing**, must bad rows be **kept, dropped or stop everything**, and does it run **while building or in production**?

## 📋 What the exam asks

| Topic | Typical question |
|---|---|
| Datasets | streaming table, materialized view, view or temporary view for this step? |
| Expectations | which `ON VIOLATION` clause gives this behavior? |
| Event log | where are the quality metrics, how do I read `details`? |
| Joins | what happens to old rows when the static side changes? |
| AUTO CDC | which clause handles late events, deletes, history? |
| Production | triggered or continuous, development or production, how to schedule |

## 🧱 Datasets: the traps

```viz compare
{"items": [
 {"icon": "⚡", "title": "Streaming table", "color": "blue", "points": ["append-only input, each row once", "`FROM STREAM(...)` / `STREAM read_files`", "does not see updates of old input", "full refresh re-reads what still exists"]},
 {"icon": "🧮", "title": "Materialized view", "color": "purple", "points": ["always the query over all input", "no `STREAM`", "incremental refresh on serverless when possible", "gold, joins, aggregates"]},
 {"icon": "👻", "title": "Views", "color": "gray", "points": ["store nothing", "`CREATE VIEW`: in Unity Catalog", "`CREATE TEMPORARY VIEW`: pipeline only", "not a streaming source if published"]}
]}
```

- ❌ "A streaming table picks up a corrected order." It does not: the source must be append-only.
- ❌ "A full refresh is safe." Not when the source has expired data; protect with `pipelines.reset.allowed = false`.
- ✅ `LIVE.` is the old prefix; plain names work in the same pipeline.

## 🚦 Expectations and the event log: the traps

- No `ON VIOLATION` = **warn**: the row is **kept** and counted. `DROP ROW` = left out and counted. `FAIL UPDATE` = the flow fails and commits nothing.
- A rule that can return **NULL** makes the outcome unclear: write `x IS NOT NULL AND ...`.
- There is **no** automatic quarantine: you build a second table with `NOT (rules)`.
- Metrics live in the **event log**, `flow_progress` events, `details:flow_progress.data_quality.expectations`. `details` is a JSON **string**: use `:`.

> 🎯 **Exam tip:** "the pipeline must keep running, but the bad rows must not reach silver, and we need to know how many there were" is `ON VIOLATION DROP ROW`. "Stop if this ever happens" is `FAIL UPDATE`.

## 🔗 Joins and AUTO CDC: the traps

```viz table
{"title": "AUTO CDC clause by clause", "columns": ["Clause", "Answers the question"],
 "rows": [["KEYS (id)", "which row does an event belong to?"], ["SEQUENCE BY ts", "what is the true order, whatever the arrival order?"],
          ["APPLY AS DELETE WHEN op = 'DELETE'", "which events delete?"], ["COLUMNS * EXCEPT (op)", "which columns land in the target?"],
          ["STORED AS SCD TYPE 2", "keep history? (default: TYPE 1)"]]}
```

- Stream-static join: the static side is read at its **latest** version; old rows are **not** re-joined.
- Stream-stream outer join: watermarks on both sides plus a time bound.
- SCD Type 2 current rows: `WHERE __END_AT IS NULL`. `AUTO CDC` was `APPLY CHANGES`; Python is `dp.create_auto_cdc_flow`.

## 🏭 Production: the traps

- **Triggered** = process what is there, then stop (cheap). **Continuous** = always on (fresh, costly). Same code.
- **Development** mode does not retry; **production** mode retries. Schedules come from a **job with a pipeline task**.
- Run as a **service principal**; give readers `SELECT`; pipeline permissions are `CAN_VIEW`, `CAN_RUN`, `CAN_MANAGE`, `IS_OWNER`.

> 🎯 **Exam tip:** when two answers both "work", the exam wants the one with the least custom code: AUTO CDC over a hand-written `MERGE`, an expectation over a `WHERE`, a setting over a code change.

## 🧭 Cheat sheet

| If the scenario says... | Answer |
|---|---|
| new files keep arriving | streaming table with `STREAM read_files` |
| totals must always match the source | materialized view |
| keep bad rows out but count them | `ON VIOLATION DROP ROW` |
| events arrive out of order | `SEQUENCE BY` |
| keep every version | `STORED AS SCD TYPE 2` |
| run every morning, retry on failure | job + pipeline task, production mode |
