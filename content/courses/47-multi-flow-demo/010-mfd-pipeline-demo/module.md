---
title: "Demo: One table, three flows, and a flow that fails"
summary: "Run the multi-flow pipeline from the Classroom Setup: load three sources through three flows, add new files and see that only their flows read, drop rows that break a quality rule, then let one source deliver a file that stops its flow. See exactly what happens to the other flows, why a new good file does not help, and fix it the way the docs prescribe."
icon: 🔀
level: Advanced
minutes: 10
group: Multi-flow demo
kind: demo
tags: [Declarative Pipelines, Flows, Multi-flow, Expectations, Checkpoints, Event log]
---
# Demo: One table, three flows, and a flow that fails

> Three systems send orders: the web shop, the mobile app and the store tills. One bronze table collects them, one **flow** per source. Then one source sends a file that breaks a rule. What stops, what keeps going, and how do you get unstuck?

**The one idea to remember:** each flow has its **own checkpoint**. A failing flow rolls back only its own batch and stays pinned to the same files until the **code** handles them; the other flows keep loading.

## 🗺️ What the Classroom Setup built

```viz flow
{"title": "pipelines/multi_flow_demo",
 "nodes": [{"icon": "📂", "title": "landing volume", "sub": "web/ app/ store/", "color": "gray", "items": ["JSON, JSON, CSV"]},
           {"icon": "🔀", "title": "3 flows", "sub": "one checkpoint each", "color": "blue", "items": ["web_flow", "app_flow", "store_flow"]},
           {"icon": "🥉", "title": "mfd_bronze.orders_bronze", "sub": "all STRING · rule: FAIL UPDATE", "color": "bronze"},
           {"icon": "🥈", "title": "mfd_silver.orders_silver", "sub": "typed · 3 rules: DROP ROW", "color": "silver"},
           {"icon": "🥇", "title": "mfd_gold", "sub": "revenue_by_channel, top_products", "color": "gold"}],
 "edges": ["new files only", "append BY NAME", "STREAM", "aggregate"],
 "steps": [
  {"label": "Sources", "focus": [0, 1], "note": "Each source system writes into its own folder. Each flow reads one folder and remembers, in its checkpoint, which files it has read."},
  {"label": "Bronze", "focus": [1, 2], "note": "Three flows append into **one** streaming table. One rule guards it: an order without an `order_id` stops the flow that brought it."},
  {"label": "Silver", "focus": [2, 3], "note": "Silver reads bronze as a stream, casts the types and drops rows that break a rule. Dropped rows stay in bronze."},
  {"label": "Gold", "focus": [3, 4], "note": "Two materialized views: revenue per day and channel, and per product. Three schemas, one pipeline."}
 ]}
```

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
Flow examples | https://docs.databricks.com/aws/en/ldp/flow-examples
```

## 🥉 01_bronze.sql: one table, three flows

```viz code
title: pipelines/multi_flow_demo/01_bronze.sql (shortened)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE ${bronze}.orders_bronze (
  channel STRING, order_id STRING, ... , source_file STRING, ingested_at TIMESTAMP,
  CONSTRAINT order_id_present EXPECT (order_id IS NOT NULL) ON VIOLATION FAIL UPDATE
);

CREATE FLOW web_flow
AS INSERT INTO ${bronze}.orders_bronze BY NAME
SELECT 'web' AS channel, order_id, ... , _metadata.file_name AS source_file, ...
FROM STREAM read_files('${landing}/web', format => 'json', schema => '...');

CREATE FLOW app_flow   AS INSERT INTO ... FROM STREAM read_files('${landing}/app', ...);
CREATE FLOW store_flow AS INSERT INTO ... FROM STREAM read_files('${landing}/store', format => 'csv', ...);
---
1-4 | target | The table declares columns and a rule, but no query. Flows fill it.
3 | the rule | Declared on the target, checked for the rows of **every** flow. You cannot put an expectation on a flow.
6-9 | a flow | A name, a target, a query. `STREAM read_files` is Auto Loader: each update reads only new files.
11-12 | two more | Same shape, other folder. Three names, three checkpoints.
```

`${bronze}`, `${landing}` come from the pipeline configuration the Setup wrote.

```docs
CREATE FLOW | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
CREATE STREAMING TABLE | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-streaming-table
```

## ✅ Expectations in three lines

An **expectation** is a named rule, a boolean expression, checked for every row. Its action decides what a failing row does:

```viz compare
{"items": [
  {"icon": "⚠️", "title": "(no action)", "sub": "warn", "color": "amber", "points": ["row is kept", "counted in the event log"]},
  {"icon": "🧹", "title": "DROP ROW", "sub": "silver: 3 rules", "color": "blue", "points": ["row is left out", "counted in the event log", "still in bronze"]},
  {"icon": "🛑", "title": "FAIL UPDATE", "sub": "bronze: 1 rule", "color": "red", "points": ["this flow's batch is rolled back", "the flow fails", "**the code** must change before it can pass"]}
 ]}
```

```docs
Expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## ▶️ Update 1: the first files

The Setup landed one file of 500 orders per source. Run the first update, then read the event log: one line per flow.

```python run
# Update 1: three flows read their first file
run_update()
display(flow_report())
display(counts())
```

> **Expected:** the update is `COMPLETED`. `web_flow`, `app_flow`, `store_flow` each wrote 500 rows; the silver flow wrote 1,500. `counts()`: 500 bronze and 500 silver rows per channel. Open the pipeline page (link printed by the Setup) to see the graph.

## 📥 New files for two of three sources

The web shop and the stores send a new file. The app sends nothing.

```python run
# Update 2: only the flows with new files read anything
land_good("web")
land_good("store")
run_update()
display(flow_report())
display(counts())
```

> **Expected:** `web_flow` and `store_flow` wrote 500 rows each, `app_flow` **0**: its checkpoint says it has already read every app file. Bronze: web 1,000, app 500, store 1,000. No file was read twice.

## 🧹 Bad rows: dropped, counted, not lost

The app sends 500 orders, and 24 of them break a silver rule: quantity 0 or negative, no price, no product.

```python run
# Update 3: silver drops the 24 bad rows; bronze keeps all 500
land_bad_quality("app")
run_update()
display(flow_report())
display(counts())
```

> **Expected:** `app_flow` wrote 500 rows into bronze. The silver row shows `rows_dropped = 24`. `counts()`: app has 1,000 bronze rows but 976 silver rows. The update is `COMPLETED`: DROP ROW never stops anything.

## 💥 A file that stops one flow

The web shop sends a normal file. The store tills send 300 orders, and **3 have no `order_id`**: the bronze rule says FAIL UPDATE.

```python run
# Update 4: web is fine, store breaks the bronze rule
land_good("web")
land_breaking("store")
state = run_update()
display(flow_report())
display(error_report())
display(counts())
```

> **Expected:** the update is `FAILED`. `store_flow`: `FAILED`, 0 rows. `web_flow`: `COMPLETED`, 500 rows. `counts()`: web is now 1,500 in bronze, store is still 1,000. The error names the rule `order_id_present` and the flow. The Setup turned retries off (`pipelines.maxFlowRetryAttempts = 0`), so it fails at once.

```docs
Expectation recommendations and patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## 🔍 What exactly happened

```viz table
{"title": "Update 4, flow by flow", "columns": ["flow", "status", "rows", "checkpoint"],
 "rows": [["web_flow", "running", "-", "offsets/n written"],
          ["app_flow", "running", "-", "no new file"],
          ["store_flow", "running", "-", "offsets/n written"],
          ["orders_silver", "waiting", "-", "-"]],
 "steps": [
  {"label": "Plan", "note": "Every flow with new files first writes **offsets/n** into its own checkpoint: the files this batch will read. Then it reads them."},
  {"label": "web", "note": "500 rows pass the rule. The rows and the checkpoint commit **together**: web's batch is done for good.", "upd": {"0": {"status": "COMPLETED", "rows": 500, "checkpoint": "commits/n written"}}},
  {"label": "app", "note": "Nothing new to read.", "upd": {"1": {"status": "COMPLETED", "rows": 0}}},
  {"label": "store", "note": "Row 8 has no `order_id`. FAIL UPDATE: the whole batch is **rolled back**, not one of its 300 rows lands. offsets/n stays, commits/n is never written.", "upd": {"2": {"status": "FAILED", "rows": 0, "checkpoint": "commits/n missing"}}, "hl": [2]},
  {"label": "Others", "note": "The docs: in a triggered pipeline the failure of one flow does **not** fail the other parallel flows. web's 500 rows stay in bronze.", "hl": [0]},
  {"label": "Silver", "note": "What silver does in a failed update is not documented. Check its status in `flow_report()`. Either way nothing is lost: silver reads bronze incrementally and picks up the web rows at its next run.", "upd": {"3": {"status": "see the report"}}, "hl": [3]}
 ]}
```

The update as a whole is `FAILED`, because one flow failed.

## ➕ A good file does not get you past a bad one

The stores send a correct file. Will the next update succeed?

```python run
# Update 5: a good store file next to the bad one
land_good("store")
run_update()
display(flow_report())
display(counts())
```

> **Expected:** `FAILED` again, store still 1,000 rows. A failed batch must complete before the next one: `store_flow` replays the **same** batch, with the same files from offsets/n, the bad file included. The good file waits for batch n+1.

```sim pipelines-storyboard#checkpoint
title: Inside a checkpoint
height: 760
caption: Add files, run updates, drop a bad store file, then a good one. Watch offsets/ and commits/ of each flow.
```

```docs
Structured Streaming triggers (failed batches) | https://docs.databricks.com/aws/en/structured-streaming/triggers
```

## 🛠️ Getting unstuck

| Option | What happens |
|---|---|
| ❌ Add a corrected file | Batch n is pinned to the bad file: fails again |
| ⚠️ Overwrite the bad file | Auto Loader does not guarantee which version it reads |
| ⚠️ Delete the bad file | The replayed batch still looks for it |
| ✅ Change the code, rerun | The documented way: batch n passes |
| ⚠️ Full refresh of bronze | Re-reads every file of every flow; costly |

```python run
# The fix: the rule drops (and counts) rows without an id, instead of failing
set_bronze_rule("DROP ROW")
run_update()
display(flow_report())
display(counts())
```

> **Expected:** `COMPLETED`. `store_flow` wrote 797 rows (297 + 500) and dropped 3. Store: 1,797 bronze rows.

```docs
Recover a pipeline from streaming checkpoint failure | https://docs.databricks.com/aws/en/ldp/recover-streaming
Full refresh of a streaming table | https://docs.databricks.com/aws/en/ldp/full-refresh-st
```

## 📨 The re-sent orders, and the rule back on

The store system sends the 3 orders again, now with their ids. Then put the strict rule back.

```python run
# Update 7: the 3 orders arrive in a new file; the strict rule returns for the future
land_resent("store")
set_bronze_rule("FAIL UPDATE")
run_update()
display(flow_report())
display(counts())
display(spark.sql(f"SELECT * FROM `{CATALOG}`.{GOLD}.revenue_by_channel ORDER BY order_date, channel"))
```

> **Expected:** `store_flow` wrote 3 rows. Final bronze: web 1,500, app 1,000, store 1,800. Silver: 1,500, 976, 1,800. Every order is in silver except the 24 bad app rows, which stay in bronze. Start over with `reset_demo()`.

## ⚠️ Common mistakes

- ❌ Waiting for a new, correct file to "push" a failed batch through. The failed batch replays first, with the same files.
- ❌ Deleting or overwriting a file a failed batch already planned to read.
- ❌ FAIL UPDATE on a rule that real data breaks every week. Use it for "this must never happen"; DROP ROW or a quarantine for "this happens".
- ✅ One flow per source: a broken source stops only its flow; the others keep loading.
- ✅ After a failure: read the event log, fix the **code**, rerun. Then ask the source for the missing rows.
