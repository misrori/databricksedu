---
title: "Nested JSON: STRING, STRUCT or VARIANT"
summary: Web events arrive as nested JSON with objects, arrays and keys that come and go. Read them as STRUCT with read_files, as a STRING with colon paths and from_json, or as VARIANT with parse_json, and explode arrays without losing events.
icon: 🧩
level: Beginner
minutes: 22
group: Semi-structured data
tags: [JSON, VARIANT, STRUCT, explode, from_json]
kind: demo
---
# Nested JSON: STRING, STRUCT or VARIANT

> The shop app sends one JSON event per click: a device object, a geo object, a list of cart items, and sometimes an `experiment` or a `coupon` that the marketing team added last week. The structure is nested and it keeps changing.

**The one idea to remember:** you can hold JSON as a **STRING** (flexible, slow), a **STRUCT** (fast, fixed schema) or a **VARIANT** (fast **and** flexible). Arrays become rows with `explode`, and `explode_outer` keeps the events whose array is empty or missing.

## 🧩 Three ways to hold the same event

```viz compare
{"items": [
 {"icon": "🧵", "title": "STRING", "sub": "the raw text", "color": "gray", "points": ["`raw:device.os`  colon path", "✅ never loses a key", "❌ parsed again on every query", "result is always STRING"]},
 {"icon": "🧱", "title": "STRUCT / ARRAY", "sub": "a fixed schema", "color": "blue", "points": ["`device.os`  dot path", "✅ typed, columnar, fast", "❌ keys outside the schema are dropped", "from `read_files` or `from_json`"]},
 {"icon": "🌈", "title": "VARIANT", "sub": "binary, self-describing", "color": "purple", "points": ["`v:device.os::string`", "✅ fast and keeps every key", "✅ schema can change per row", "from `parse_json`"]}
]}
```

For a bronze table that must keep everything, **VARIANT** is the recommended default on current runtimes. STRUCT is the right shape for silver, once you know the fields.

```docs
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
Complex data types | https://docs.databricks.com/aws/en/semi-structured/complex-types
Query JSON strings | https://docs.databricks.com/aws/en/semi-structured/json
```

## 👀 Meet the events

```python run
# The SQL cells get the volume path; print the eight raw events
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
print(open(DA.path("raw", "web_events", "events_2026-11-03.json")).read())
```

Look closely: `e-1001` has an **empty** `items` array, `e-1004` has **no** `items` key, `e-1007` has `"items": null`. Only some events have `coupon` or `experiment`.

```docs
JSON files | https://docs.databricks.com/aws/en/query/formats/json
```

## 🧱 read_files gives you STRUCT and ARRAY

```sql run
-- JSON lines: one object per line; nested objects become STRUCT, lists become ARRAY
SELECT event_id, event_type, device, geo, items, coupon, experiment
FROM read_files(vol || '/raw/web_events', format => 'json');
```

Run `DESCRIBE QUERY` on it: `device` is `STRUCT<app_version, os>`, `items` is `ARRAY<STRUCT<price, product_id, qty>>`. The schema is the union of all keys seen, so `coupon` and `experiment` exist and are NULL where missing.

> A file with **one JSON document spread over many lines** (a pretty-printed array) needs `multiLine => true`. JSON lines, one event per line, do not.

```docs
JSON files | https://docs.databricks.com/aws/en/query/formats/json
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🔎 Dot paths and array indexes

```sql run
-- Reach into structs with a dot, into arrays by position
SELECT event_id,
       device.os, geo.city,
       try_element_at(items, 1).product_id AS first_product,
       transform(items, i -> i.product_id) AS product_ids
FROM read_files(vol || '/raw/web_events', format => 'json')
ORDER BY event_id;
```

`items[0]` also works (it counts from 0), but with ANSI mode on, which is the default on serverless, an index past the end is an **error**, and `e-1001` has an empty array. `try_element_at` counts from 1 and returns NULL instead. `transform` maps a lambda over every element.

```docs
Complex data types | https://docs.databricks.com/aws/en/semi-structured/complex-types
try_element_at | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_element_at
transform | https://docs.databricks.com/aws/en/sql/language-manual/functions/transform
```

## 💥 explode vs explode_outer

```viz table
{"title": "items → one row per item", "columns": ["event_id", "items", "explode", "explode_outer"],
 "rows": [["e-1001", "[]", "0 rows", "1 row (NULL)"], ["e-1002", "[3]", "1 row", "1 row"], ["e-1003", "[3, 17]", "2 rows", "2 rows"], ["e-1004", "missing", "0 rows", "1 row (NULL)"], ["e-1007", "null", "0 rows", "1 row (NULL)"], ["e-1008", "[1, 22, 5]", "3 rows", "3 rows"]],
 "steps": [
  {"label": "Arrays", "note": "Six of the eight events. Two have items, three have **no** items in three different ways."},
  {"label": "explode", "note": "`explode` makes one row per element. An empty or NULL array makes **zero** rows: the event disappears.", "hl": [0, 3, 4]},
  {"label": "explode_outer", "note": "`explode_outer` makes one row with a NULL item instead. Every event survives: 8 rows become 11, not 8.", "hl": [0, 3, 4]}
 ]}
```

```sql run
-- Count the rows each function produces
SELECT 'explode' AS fn, count(*) AS row_count, count(DISTINCT event_id) AS events
FROM (SELECT event_id, explode(items) AS item FROM read_files(vol || '/raw/web_events', format => 'json'))
UNION ALL
SELECT 'explode_outer', count(*), count(DISTINCT event_id)
FROM (SELECT event_id, explode_outer(items) AS item FROM read_files(vol || '/raw/web_events', format => 'json'));
```

`explode`: 8 rows from 5 events. `explode_outer`: 11 rows from all 8.

> 🎯 **Exam tip:** "count page views per customer after flattening the items" with `explode` gives the wrong answer: page views have no items, so they vanish. Use `explode_outer`, or count before you explode.

```docs
explode | https://docs.databricks.com/aws/en/sql/language-manual/functions/explode
explode_outer | https://docs.databricks.com/aws/en/sql/language-manual/functions/explode_outer
```

## 🧵 JSON as a STRING

Read the file as text: one column `value`, one line per row. The **colon** syntax queries a JSON string; `from_json` turns it into a STRUCT.

```sql run
-- Colon paths on a STRING, and from_json with a schema from one sample
SELECT value:event_id, value:device.os, value:items[0].price, value:experiment.variant,
       from_json(value, schema_of_json('{"event_id":"e","device":{"os":"iOS"},"items":[{"product_id":1,"qty":1,"price":1.0}]}')) AS s
FROM read_files(vol || '/raw/web_events', format => 'text');
```

The colon always returns a STRING (or NULL when the key is missing). The struct `s` has **only** the fields of the sample: `experiment` and `coupon` were dropped while parsing.

```docs
Query JSON strings | https://docs.databricks.com/aws/en/semi-structured/json
from_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/from_json
schema_of_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/schema_of_json
```

## 🌈 JSON as VARIANT

```sql run
-- parse_json stores each event as VARIANT, once
CREATE OR REPLACE TABLE lc_web_events_v AS
SELECT parse_json(value) AS v, _metadata.file_name AS source_file, current_timestamp() AS ingested_at
FROM read_files(vol || '/raw/web_events', format => 'text');

SELECT v:event_id::string        AS event_id,
       to_timestamp(v:ts::string)  AS ts,
       v:device.os::string       AS os,
       v:experiment.variant::string AS variant,
       v:items[0].price::double  AS first_price
FROM lc_web_events_v ORDER BY event_id;
```

The colon on VARIANT returns VARIANT; `::type` casts it. Missing keys give NULL. Ask the data what it holds with `schema_of_variant(v)`.

```docs
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
parse_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/parse_json
schema_of_variant | https://docs.databricks.com/aws/en/sql/language-manual/functions/schema_of_variant
```

## 🎮 Play with the shapes

Decode a Kafka-style payload, then switch the same events between STRING, STRUCT and VARIANT and try a path that only some events have.

```sim ingestion-storyboard#json
title: JSON shape lab
height: 760
caption: Try experiment.variant in all three shapes. Then compare explode with explode_outer.
```

```docs
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
```

## Exercise 1: revenue per purchase

From `lc_web_events_v`, explode the items of the `purchase` events with `LATERAL variant_explode(v:items)` and compute `qty * price` per event. Predict the number of rows before you run it.

```sql todo
-- TODO: SELECT event_id, sum(qty * price) ... FROM lc_web_events_v, LATERAL variant_explode(v:items) AS i
--       WHERE v:event_type::string = 'purchase' GROUP BY ...
```

```sql solution
SELECT e.v:event_id::string AS event_id,
       count(*) AS items,
       round(sum(i.value:qty::int * i.value:price::double), 2) AS revenue
FROM lc_web_events_v AS e, LATERAL variant_explode(e.v:items) AS i
WHERE e.v:event_type::string = 'purchase'
GROUP BY ALL ORDER BY event_id;
-- 3 purchases: e-1003 20.9, e-1006 59.7, e-1008 144.65
```

```docs
variant_explode | https://docs.databricks.com/aws/en/sql/language-manual/functions/variant_explode
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
```

## Exercise 2: the key nobody announced

Count the events per `experiment.variant` in all three shapes: the STRING (colon), a STRUCT from `from_json` with the sample schema above, and the VARIANT table. Which one cannot see the experiment, and why?

```sql solution
SELECT v:experiment.variant::string AS variant, count(*) FROM lc_web_events_v GROUP BY ALL;
-- VARIANT and the STRING colon path both find variant B twice (e-1005, e-1006).
-- The STRUCT built from the sample has no experiment field: referencing s.experiment is an error,
-- because from_json dropped the key while parsing.
-- Clean up when you are done
-- DROP TABLE lc_web_events_v;
```

```docs
Query JSON strings | https://docs.databricks.com/aws/en/semi-structured/json
from_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/from_json
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
```

## ⚠️ Common mistakes

- ❌ `explode` on an array that can be empty or NULL, then counting events.
- ❌ A `from_json` schema from one sample event: every key it lacks is silently dropped.
- ❌ Comparing `v:status = 'OK'` without a cast: cast VARIANT with `::string` first.
- ✅ Keep the raw event (VARIANT or STRING) in bronze; extract typed columns in silver.

## 🧭 Cheat sheet

| I want to… | Write |
|---|---|
| Read JSON lines as STRUCT | `read_files(path, format => 'json')` |
| One document over many lines | `multiLine => true` |
| Path into a STRUCT | `device.os`, `try_element_at(items, 1).price` |
| Path into a JSON STRING | `value:device.os` (STRING) |
| STRING → STRUCT | `from_json(value, '<ddl>')`, `schema_of_json('<sample>')` |
| STRING → VARIANT | `parse_json(value)`, then `v:device.os::string` |
| Array → rows, keep empties | `explode_outer(items)`, `variant_explode_outer(v:items)` |
