---
title: "Multiplex: one event stream, many schemas"
summary: Learn why a mixed event stream is read once into a VARIANT bronze table and fanned out by topic, how VARIANT paths, casts and missing fields behave, why that bronze table is protected from a full refresh, and where unknown event types go. Then query the course's raw business events with read_files and parse_json yourself.
icon: 🔀
level: Advanced
minutes: 20
group: Multiplex and sinks
kind: lesson
tags: [Declarative Pipelines, Multiplex, VARIANT, Kafka, Full refresh, Dead letter]
---
# Multiplex: one event stream, many schemas

> Marketing statistics, shipments, store openings and payments all travel on one message bus. Every message has the same envelope and a different payload. How many readers should that stream have?

**The one idea to remember:** read the shared stream **once** into a bronze table that keeps the payload as `VARIANT`, protect that table from full refreshes, then **fan out** one streaming table per topic, plus one table for everything no topic claims.

## 📨 The problem: one stream, many shapes

The course data imitates a Kafka topic saved as JSON lines. The **envelope** (`key`, `topic`, `partition`, `offset`, `timestamp`) is the same for every message. The **payload** in `value` is a JSON string whose fields depend on the topic.

```viz table
{"title": "events/business_events/part_0001.json (4 of 120 lines)", "columns": ["key", "topic", "value (JSON string, shortened)"],
 "rows": [["EV-00001", "logistics", "{warehouse_id: WH-VIE, carrier: GLS, num_packages: 32, ...}"],
          ["EV-00002", "payments", "{payment_id: PAY-37675, method: card, amount_eur: 665.84, ...}"],
          ["EV-00003", "marketing", "{campaign_id: CMP-04, channel: email, impressions: 13610, ...}"],
          ["EV-00004", "store_ops", "{event_type: store_closed, store_id: ST-003, city: Berlin, ...}"]]}
```

A typed schema for "all events" does not exist: it would be the union of every topic's fields, mostly NULL, and it would break the day a producer adds a field.

## 🚫 Two designs that do not scale

```viz compare
{"title": "Four topics on one stream",
 "items": [
  {"icon": "🔁", "title": "One pipeline per topic", "sub": "4 pipelines, same source", "color": "red",
   "points": ["❌ the source is read 4 times, by 4 computes", "❌ 4 sets of source credentials and options", "❌ a new topic is read by nobody"]},
  {"icon": "🪞", "title": "One reader per topic, one pipeline", "sub": "4 streaming tables on the source", "color": "amber",
   "points": ["⚠️ one pipeline, but still 4 scans of every message", "❌ each reader has its own checkpoint on the source", "❌ a reader added later finds the old messages expired"]},
  {"icon": "🔀", "title": "Multiplex", "sub": "ingest once, fan out", "color": "green",
   "points": ["✅ one scan, one checkpoint on the source", "✅ every message lands in bronze, known or not", "✅ a new topic = one new table that backfills from bronze"]}
 ]}
```

Every reader on the source pays for **every** message and throws most of them away. With Kafka you also pay in broker load and in retention: a reader you add next month cannot see last month's messages, but bronze can.

## 🔀 Ingest once, fan out

The course pipeline `pipelines/multiplex`, with the real numbers of the first two files. Step through it.

```viz flow
{"title": "The multiplex pipeline of the course",
 "nodes": [{"icon": "📨", "title": "business_events/", "sub": "JSON lines, 2 files", "color": "gray", "items": ["240 messages"]},
           {"icon": "🥉", "title": "sdpx_events_bronze", "sub": "payload VARIANT, reset not allowed", "color": "bronze", "items": ["240 rows"]},
           {"icon": "🔱", "title": "Fan-out tables", "sub": "WHERE topic = ...", "color": "silver", "items": ["marketing 78", "logistics 76", "store_ops 66"]},
           {"icon": "🪣", "title": "sdpx_unrouted_events", "sub": "no table claims them", "color": "red", "items": ["payments 20"]}],
 "edges": ["read once", "STREAM(bronze)", "everything else"],
 "steps": [
  {"label": "Ingest", "focus": [0, 1], "note": "One flow reads the files and appends all **240** messages. `parse_json(value)` turns every payload into `VARIANT`, whatever its shape."},
  {"label": "Fan out", "focus": [1, 2], "note": "Three streaming tables read **bronze** as a stream, each with its own checkpoint, and cast their fields to typed columns: 78 + 76 + 66 = 220."},
  {"label": "The rest", "focus": [1, 3], "note": "Nobody built a payments table yet. The 20 payment events go to the **unrouted** table instead of vanishing: 220 + 20 = 240."},
  {"label": "Next delivery", "focus": [0, 1, 2, 3], "note": "A new file arrives. Bronze reads only that file; each fan-out table reads only the new bronze rows."}
 ]}
```

Now play it yourself. The simulator uses its own small event set: ingest the events one by one, then add a table for the type nobody planned for.

```sim pipelines-storyboard#multiplex
title: Multiplex: ingest once, fan out
height: 720
caption: Ingest all events, count the scans of the topic, then press "add refunds_silver" and see the new table backfill from bronze.
```

```docs
Flows | https://docs.databricks.com/aws/en/ldp/flows
Streaming tables | https://docs.databricks.com/aws/en/ldp/streaming-tables
```

## 🧬 VARIANT in six expressions

`VARIANT` stores any JSON value in an efficient binary form, with no schema up front. Field access is cheap because the binary keeps an index of its fields.

| Expression | Returns | Watch out |
|---|---|---|
| `parse_json(value)` | `VARIANT` | Fails on invalid JSON; `try_parse_json` gives NULL |
| `payload:campaign_id` | `VARIANT` | Path names are **case-sensitive** |
| `payload:clicks::BIGINT` | `BIGINT` | A value that cannot be cast fails the query |
| `try_variant_get(payload, '$.clicks', 'bigint')` | `BIGINT` | NULL instead of an error |
| `schema_of_variant(payload)` | `STRING` | Shape of one value |
| `schema_of_variant_agg(payload)` | `STRING` | Merged shape of many rows (aggregate) |

A `VARIANT` column cannot be used in `GROUP BY`, `ORDER BY`, comparisons or as a clustering key: route and group on extracted, typed columns such as `topic`.

```docs
VARIANT type | https://docs.databricks.com/aws/en/sql/language-manual/data-types/variant-type
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
try_variant_get | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_variant_get
```

## 🔎 Paths, missing fields, new fields

The course payloads are flat. Real ones nest, and producers change them. One query shows every rule.

```viz code
title: VARIANT paths, step by step
lang: sql
---
SELECT
  payload:campaign_id::STRING                      AS campaign_id,
  payload:channel                                  AS channel_raw,
  payload:geo.country::STRING                      AS country,
  payload:items[0].sku::STRING                     AS first_sku,
  payload:warehouse_id::STRING                     AS warehouse_id,
  payload:budget_usd::DOUBLE                       AS budget_usd,
  try_variant_get(payload, '$.clicks', 'bigint')   AS clicks
FROM sdpx_events_bronze
WHERE topic = 'marketing';
---
2 | path + cast | `:` walks into the value, `::` casts it. Without the cast the result is still `VARIANT`.
3 | no cast | `channel_raw` is a `VARIANT`: it prints as `"email"`, with quotes. Cast before you join or group.
4-5 | nesting | `.` goes into an object, `[n]` into an array. A missing level anywhere gives NULL.
6 | missing field | Marketing payloads have no `warehouse_id`: the result is **NULL**, not an error.
7 | new field | `budget_usd` appears in a later delivery. Bronze stored it without any schema change; old rows return NULL.
8 | tolerant cast | If one producer sends `"clicks": "n/a"`, `::BIGINT` fails the update. `try_variant_get` returns NULL, which an expectation can count.
```

That is why bronze survives schema changes: a new payload field is just more bytes in the same `VARIANT` column. Only the fan-out table that wants the field needs a new column.

```docs
How is variant different from JSON strings? | https://docs.databricks.com/aws/en/semi-structured/variant-json-diff
Colon sign operator | https://docs.databricks.com/aws/en/sql/language-manual/functions/colonsign
```

## 🛡️ Protect bronze: `pipelines.reset.allowed = false`

A full refresh truncates a streaming table and re-reads its source from the beginning. A message bus keeps messages for days, not forever.

```viz timeline
{"title": "A bronze table fed by a topic with 7 days of retention",
 "items": [
  {"label": "day 1", "title": "Pipeline starts", "color": "green", "note": "Bronze ingests every message. Bronze is now the only copy that lasts."},
  {"label": "day 30", "title": "Topic has 7 days", "color": "amber", "note": "Messages from days 1 to 23 are gone from the topic. They exist **only** in bronze."},
  {"label": "day 30", "title": "Full refresh, unprotected", "color": "red", "note": "Bronze is truncated and re-reads the topic: 23 days of events are **lost for good**."},
  {"label": "day 30", "title": "Full refresh, protected", "color": "green", "note": "With `'pipelines.reset.allowed' = 'false'` bronze is skipped and keeps all 30 days. The fan-out tables are truncated and **rebuilt from bronze**: nothing lost."}
 ]}
```

```sql
CREATE OR REFRESH STREAMING TABLE sdpx_events_bronze
  TBLPROPERTIES ('quality' = 'bronze', 'pipelines.reset.allowed' = 'false')
AS SELECT ... FROM STREAM read_files('${source}/events/business_events', format => 'json');
```

> 🎯 **Exam tip:** `pipelines.reset.allowed = false` is a **table** property. It does not stop the update: a full refresh still rebuilds every other dataset. And a `VARIANT` (or string) payload is what makes this safe in practice: bronze never needs a schema change, so it never needs a full refresh.

```docs
Pipeline properties | https://docs.databricks.com/aws/en/ldp/properties
Full refresh for streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
```

## 🪣 Unknown types: the unrouted table

A fan-out that only lists known topics silently ignores the rest. The course pipeline gives them a home, a **dead-letter** table to watch:

```sql
CREATE OR REFRESH STREAMING TABLE sdpx_unrouted_events
COMMENT 'Events of topics no fan-out table handles yet: watch this table'
AS SELECT event_id, topic, event_ts, payload
FROM STREAM(sdpx_events_bronze)
WHERE topic IS NULL OR topic NOT IN ('marketing', 'logistics', 'store_ops');
```

- `topic IS NULL OR` is needed: `NULL NOT IN (...)` is NULL, not TRUE, so a message without a topic would fall through **both** filters.
- The list must match the fan-out tables exactly. When you add `sdpx_payment_events`, add `'payments'` here too, or payments land twice.
- The table keeps the whole `VARIANT`, so the team can study the payload before they build its table.

> 🎯 **Exam tip:** a new fan-out table starts with an empty checkpoint on **bronze**, so its first update reads every matching row bronze has ever stored, even if the topic expired long ago.

```docs
Streaming tables | https://docs.databricks.com/aws/en/ldp/streaming-tables
```

## 🧪 Try it: what is on the stream?

The pipeline itself comes in the next demo. `read_files` is plain SQL, so you can look at the raw messages now. First give the SQL cells the volume path.

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
```

```sql run
-- How many messages per topic? read_files reads the JSON lines as a batch
SELECT topic, count(*) AS messages
FROM read_files(vol || '/events/business_events', format => 'json')
GROUP BY topic
ORDER BY messages DESC;
```

Expected: marketing **78**, logistics **76**, store_ops **66**, payments **20** (240 in all). If you already ran the second delivery of the next demo, the folder holds a third file: 98, 94, 82 and 26.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🧪 Try it: parse once, extract per topic

```sql run
-- parse_json once, then paths and casts. Fields of another topic come back NULL
SELECT `key` AS event_id, topic,
       parse_json(value):campaign_id::STRING   AS campaign_id,
       parse_json(value):clicks::BIGINT        AS clicks,
       parse_json(value):warehouse_id::STRING  AS warehouse_id,
       parse_json(value):num_packages::INT     AS num_packages
FROM read_files(vol || '/events/business_events', format => 'json')
WHERE topic IN ('marketing', 'logistics')
ORDER BY `key`
LIMIT 10;
```

Marketing rows have a campaign and NULL warehouse; logistics rows the other way round. No error for the missing fields.

```sql run
-- The merged shape of each topic, and one payments payload up close
SELECT topic, schema_of_variant_agg(parse_json(value)) AS merged_shape
FROM read_files(vol || '/events/business_events', format => 'json')
GROUP BY topic;

SELECT `key` AS event_id, parse_json(value) AS payload, schema_of_variant(parse_json(value)) AS shape
FROM read_files(vol || '/events/business_events', format => 'json')
WHERE topic = 'payments'
LIMIT 1;
```

Four different shapes in one column. The payments payload (`payment_id`, `method`, `amount_eur`, `currency`) is what the unrouted table will hold.

```docs
schema_of_variant_agg | https://docs.databricks.com/aws/en/sql/language-manual/functions/schema_of_variant_agg
parse_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/parse_json
```

## Exercise 1: route like the pipeline

Write one query over the raw files that labels each message with the table the pipeline will put it in (`sdpx_marketing_events`, `sdpx_logistics_events`, `sdpx_store_events` or `sdpx_unrouted_events`) and counts per table. **Predict** the unrouted count first, and check that the counts add up to the total.

```python run
# Setup: the volume path for the SQL cells
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
```

```sql todo
-- TODO 1: read vol || '/events/business_events' with read_files (JSON)
-- TODO 2: CASE on topic -> target table name, everything else (and NULL) -> 'sdpx_unrouted_events'
-- TODO 3: count per target table, with a grand total
```

```sql solution
SELECT coalesce(target, 'TOTAL') AS target, count(*) AS messages
FROM (
  SELECT CASE topic WHEN 'marketing' THEN 'sdpx_marketing_events'
                    WHEN 'logistics' THEN 'sdpx_logistics_events'
                    WHEN 'store_ops' THEN 'sdpx_store_events'
                    ELSE 'sdpx_unrouted_events' END AS target   -- ELSE also catches a NULL topic
  FROM read_files(vol || '/events/business_events', format => 'json'))
GROUP BY ROLLUP (target)
ORDER BY target;
-- 78 + 76 + 66 + 20 = 240: every message has exactly one home
```

## Exercise 2: spot a new field before it arrives

The next delivery waits in `staging/events_part_0003.json`. Without moving it, find the marketing payloads that carry a field the fan-out table does not extract. **Predict:** what does `payload:budget_usd` return for the other marketing payloads?

```sql todo
-- TODO 1: read vol || '/staging/events_part_0003.json' (JSON), keep topic = 'marketing'
-- TODO 2: compare schema_of_variant_agg of these payloads with the shape you saw in the lesson
-- TODO 3: list the events where payload:budget_usd IS NOT NULL, with budget_usd as DOUBLE
```

```sql solution
SELECT schema_of_variant_agg(parse_json(value)) AS merged_shape   -- now includes budget_usd
FROM read_files(vol || '/staging/events_part_0003.json', format => 'json')
WHERE topic = 'marketing';

SELECT `key` AS event_id,
       parse_json(value):campaign_id::STRING AS campaign_id,
       parse_json(value):budget_usd::DOUBLE  AS budget_usd
FROM read_files(vol || '/staging/events_part_0003.json', format => 'json')
WHERE topic = 'marketing' AND parse_json(value):budget_usd IS NOT NULL
ORDER BY event_id;
-- 5 events. The other 15 marketing payloads return NULL: a missing field is not an error.
-- Nothing to clean up: read_files created no table.
```

## ⚠️ Common mistakes

- ❌ One streaming table per topic reading the **source**. Every reader scans every message; read once into bronze.
- ❌ Filtering unknown topics out at ingestion. Keep everything in bronze and route the rest to an unrouted table.
- ❌ `topic NOT IN (...)` without `topic IS NULL OR`: messages without a topic disappear.
- ❌ `payload:qty::INT` on data from many producers. One bad value fails the update; use `try_variant_get`.
- ❌ Grouping or ordering by a `VARIANT`. Extract and cast first.
- ✅ `pipelines.reset.allowed = false` on a bronze fed by a source with retention.

## 🧭 Cheat sheet

| I want to… | Use |
|---|---|
| Keep any payload shape | `parse_json(value) AS payload` (VARIANT) |
| One field, typed | `payload:field::TYPE`, nested `payload:a.b[0]` |
| A cast that never fails | `try_variant_get(payload, '$.field', 'type')` |
| See the shape | `schema_of_variant(v)`, `schema_of_variant_agg(v)` |
| Survive a full refresh | `TBLPROPERTIES ('pipelines.reset.allowed' = 'false')` |
| Catch unknown topics | `WHERE topic IS NULL OR topic NOT IN (...)` |
