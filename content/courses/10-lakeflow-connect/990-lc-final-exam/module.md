---
title: "Final exam: data ingestion"
summary: Prepare for the ingestion questions of the Databricks Certified Data Engineer Associate exam. A one-page recap of the decisions, options and traps from this course, then 20 exam-style scenario questions with explanations.
icon: 🎓
level: Beginner
minutes: 35
group: Exam preparation
tags: [Exam, Data Engineer Associate, Auto Loader, COPY INTO, MERGE, Lakeflow Connect]
kind: exam
---
# Final exam: data ingestion

> You have ingested CSV order files, fridge readings, nested web events, Kafka messages and a CRM change feed. This last lesson turns that work into exam answers: what the Data Engineer Associate exam asks about ingestion, and where it likes to trick people.

**The one idea to remember:** most ingestion questions are answered by three questions of your own: **Is it new data only?** (incremental), **Where is the memory?** (target table or checkpoint), **What happens to the odd value or new column?** (rescue, evolve, fail or ignore).

## 🎯 What the exam asks about ingestion

The Data Engineer Associate exam guide has a section on development and ingestion, and ingestion topics come back in the sections on pipelines and production. Expect scenario questions on:

- choosing between **managed connectors**, Auto Loader, `COPY INTO`, federation and partner tools
- **Auto Loader** syntax: `cloudFiles`, schema location, checkpoint, triggers, schema evolution, `_rescued_data`
- `read_files`, `COPY INTO` options, and **idempotent** loads
- **semi-structured data**: dot vs colon paths, `explode`, `from_json`, VARIANT
- **MERGE INTO** for upserts and change data

Check the current exam guide on the Databricks certification site: topics and weights are revised from time to time.

```docs
Data Engineer Associate certification | https://www.databricks.com/learn/certification/data-engineer-associate
```

## 🧭 The decision map

```viz flow
{"nodes": [
 {"icon": "❓", "title": "Source", "sub": "what is it?", "color": "gray"},
 {"icon": "🏭", "title": "Managed connector", "sub": "SaaS app or database with a connector", "color": "teal"},
 {"icon": "📂", "title": "Files in storage", "sub": "Auto Loader or COPY INTO", "color": "blue"},
 {"icon": "📨", "title": "Message bus", "sub": "Kafka, Kinesis, Event Hubs", "color": "purple"},
 {"icon": "🔍", "title": "No copy wanted", "sub": "Lakehouse Federation", "color": "amber"}],
 "steps": [
  {"label": "Apps and DBs", "focus": [0, 1], "note": "A connector exists? Use it. Databases add a **gateway** and CDC; SaaS apps use their API. Neither needs your MERGE code."},
  {"label": "Files", "focus": [2], "note": "Incremental: **Auto Loader** (`STREAM read_files` in a streaming table, or `cloudFiles`), or **COPY INTO** for SQL-only, thousands of files. One-off: `read_files` + CTAS."},
  {"label": "Events", "focus": [3], "note": "Structured Streaming source in a pipeline or a job. `value` is binary: `CAST(value AS STRING)`."},
  {"label": "In place", "focus": [4], "note": "\"Without moving the data\": federation (or sharing). That is not ingestion."}
 ]}
```

## 📂 The file loaders side by side

| | CTAS + `read_files` | `COPY INTO` | Auto Loader |
|---|---|---|---|
| New files only | ❌ re-reads all | ✅ | ✅ |
| Memory | none | the target table | the checkpoint |
| New columns | rebuild | `mergeSchema` | `schemaEvolutionMode` |
| Load again | always | `force = true` | new checkpoint |

`INSERT INTO ... SELECT * FROM read_files(...)` is the worst of both worlds: it is not incremental and it **duplicates** on every run.

## 🧬 Options to know by heart

| Where | Option | Remember |
|---|---|---|
| Auto Loader | `cloudFiles.format` | not `format` |
| Auto Loader | `cloudFiles.schemaLocation` | schema versions in `_schemas/` |
| writeStream | `checkpointLocation` | progress; one per stream |
| Auto Loader | `cloudFiles.schemaHints` / `inferColumnTypes` | CSV/JSON are STRING by default |
| COPY INTO | `FORMAT_OPTIONS` vs `COPY_OPTIONS` | parser vs behaviour |
| read_files | `rescuedDataColumn` | automatic only when inferring |

## 🪤 The traps

| The question says… | The trap | The answer |
|---|---|---|
| stream failed after a new column | delete the checkpoint | **restart** (addNewColumns) |
| keep bad values while enforcing types | `DROPMALFORMED` | schema + `_rescued_data` |
| page views vanished after flattening | a filter | `explode` → `explode_outer` |
| MERGE: several source rows match | retry | deduplicate the source |
| incremental feed + NOT MATCHED BY SOURCE | "cleans up" | deletes unchanged rows |
| `trigger(once=True)` | a different behaviour | the old form of `availableNow` |

## 🎮 Where does bronze end?

The exam likes "which step belongs in the bronze layer?". Sort the thirteen cards, then check.

```sim ingestion-storyboard#bronze
title: Where does bronze end?
height: 720
caption: Lineage columns, raw payloads and rescued values are bronze. Repairs, filters, deduplication and MERGE are silver.
```

## 🧩 JSON and MERGE in five lines

- `col.field` on a **STRUCT**; `col:field` on a **JSON STRING** (returns STRING) or **VARIANT** (cast with `::type`).
- `from_json(s, schema)` keeps only the schema's fields; VARIANT keeps every key.
- `explode` drops empty and NULL arrays; `explode_outer` keeps one NULL row.
- MERGE clauses run in order; one source row per target row; one Delta commit.
- `MERGE WITH SCHEMA EVOLUTION` lets `UPDATE SET *` / `INSERT *` add columns.

> 🎯 **Exam tip:** read the last line of a scenario first. "Minimal code", "fully managed" and "least operational overhead" point to managed connectors and streaming tables; "SQL only" points to streaming tables or `COPY INTO`; "millions of files" points to Auto Loader.

> 🎯 **Exam tip:** two answers often both work. Pick the one that is **incremental, idempotent and keeps the data**: Auto Loader over CTAS, rescue over drop, MERGE over delete-and-insert.

## 📝 How to use the quiz

Twenty questions in the style of the exam: a short scenario, four options, one right answer. Answer all of them before you read the explanations. Every wrong answer points to a lesson of this course: go back to it, run its cells again, then retry.
