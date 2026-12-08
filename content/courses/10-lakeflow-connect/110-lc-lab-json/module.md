---
title: "Lab: web events from Kafka messages"
summary: The same web events, this time as Kafka messages exported to JSON with base64 keys and payloads, plus one broken message. Land them in bronze, decode, parse safely into VARIANT, quarantine the bad one, and flatten the rest.
icon: 📨
level: Beginner
minutes: 25
group: Semi-structured data
tags: [Lab, Kafka, base64, VARIANT, try_parse_json, explode_outer]
kind: lab
---
# Lab: web events from Kafka messages

> The platform team now publishes web events to the Kafka topic `shop.web.events`. For this lab they exported a slice of the topic to `raw/kafka/web_events_kafka.json`: one JSON object per message, with the Kafka metadata and the payload **base64 encoded**. One message was cut off by a producer bug.

**The one idea to remember:** a message has two layers. Bronze keeps the **envelope** (key, topic, partition, offset, timestamp, value) exactly as received. Decoding and parsing come next, with functions that **do not fail** on one bad message: `try_parse_json`, `try_cast`.

## 🧰 Before you start

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
print(DA.path("raw", "kafka", "web_events_kafka.json"))
```

```viz flow
{"nodes": [
 {"icon": "📨", "title": "Envelope", "sub": "key, topic, partition, offset, value", "color": "gray"},
 {"icon": "🔓", "title": "Decode", "sub": "unbase64 → STRING", "color": "blue"},
 {"icon": "🌈", "title": "Parse", "sub": "try_parse_json → VARIANT", "color": "purple"},
 {"icon": "🚧", "title": "Quarantine", "sub": "payloads that did not parse", "color": "red"},
 {"icon": "🥈", "title": "Flatten", "sub": "typed columns, one row per item", "color": "silver"}],
 "steps": [
  {"label": "Land", "focus": [0], "note": "Task 1 and 2: keep every message as it arrived, with lineage."},
  {"label": "Decode", "focus": [1], "note": "Task 3: the bytes of key and value were base64 encoded for the export. `unbase64` gives BINARY, a CAST gives text."},
  {"label": "Parse", "focus": [2, 3], "note": "Task 4 and 5: parse each payload once into VARIANT. The cut-off message becomes NULL instead of failing the whole query."},
  {"label": "Flatten", "focus": [4], "note": "Task 6: typed columns and items, ready for silver."}
 ]}
```

## Task 1: look at the envelope

Print the file. Then read it with `read_files` and run `DESCRIBE QUERY` on the same SELECT.

**Expected:** 9 messages. `key` and `value` are STRING (base64 text). `timestamp` is STRING too, not BIGINT: the last message says `"ERROR"`, and inference picks a type every value fits.

```sql todo
-- TODO: SELECT * FROM read_files(vol || '/raw/kafka', format => 'json')
-- TODO: DESCRIBE QUERY <the same SELECT>
```

```sql solution
SELECT * FROM read_files(vol || '/raw/kafka', format => 'json');

DESCRIBE QUERY SELECT * FROM read_files(vol || '/raw/kafka', format => 'json');
```

```docs
JSON files | https://docs.databricks.com/aws/en/query/formats/json
DESCRIBE QUERY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-describe-query
```

## Task 2: the bronze table

Create `lc_kafka_bronze`: all envelope columns, `timestamp` hinted as BIGINT, plus `source_file` and `ingested_at`. Show the rows where `_rescued_data` is not NULL.

**Expected:** 9 rows in the table. One rescued row, offset 5008, with `{"timestamp":"ERROR", ...}` in `_rescued_data`.

```sql todo
-- TODO: CREATE OR REPLACE TABLE lc_kafka_bronze AS SELECT *, ... FROM read_files(..., schemaHints => '`timestamp` BIGINT')
```

```sql solution
CREATE OR REPLACE TABLE lc_kafka_bronze AS
SELECT *,
       _metadata.file_name AS source_file,
       current_timestamp() AS ingested_at
FROM read_files(vol || '/raw/kafka', format => 'json', schemaHints => '`timestamp` BIGINT');

SELECT `offset`, `timestamp`, _rescued_data FROM lc_kafka_bronze WHERE _rescued_data IS NOT NULL;
```

> Column names like `offset`, `partition` and `timestamp` are SQL keywords. Quote them with backticks so every statement parses.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
Rescued data column | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## Task 3: decode key, value and time

Select `topic`, `` `partition` ``, `` `offset` ``, the key and the payload as readable text (`customer_key`, `payload`), and the Kafka time as a TIMESTAMP (`kafka_ts`, from epoch milliseconds).

**Expected:** `customer_key` is `cust-12`, `cust-44`, `cust-anon`, `cust-77`, `cust-91`. `payload` starts with `{"event_id": ...`. `kafka_ts` of offset 5000 is `2025-11-03 09:14:02` (UTC), a year **before** the event's own `ts`: the broker time is when the message was written, the event time is what the app claims. Keep both. Offset 5008 has a NULL `kafka_ts`.

```sql todo
-- TODO: CAST(unbase64(key) AS STRING), CAST(unbase64(value) AS STRING), timestamp_millis(`timestamp`)
```

```sql solution
SELECT topic, `partition`, `offset`,
       CAST(unbase64(key)   AS STRING) AS customer_key,
       CAST(unbase64(value) AS STRING) AS payload,
       timestamp_millis(`timestamp`)   AS kafka_ts
FROM lc_kafka_bronze
ORDER BY `offset`;
```

```docs
unbase64 | https://docs.databricks.com/aws/en/sql/language-manual/functions/unbase64
timestamp_millis | https://docs.databricks.com/aws/en/sql/language-manual/functions/timestamp_millis
```

## Task 4: parse without failing

First try `parse_json(payload)` over all rows and read the error. Then create `lc_kafka_events` with `try_parse_json`: the envelope columns you need, `kafka_ts`, and `v` (VARIANT).

**Expected:** `parse_json` fails the whole query because of one message. With `try_parse_json`: 9 rows, one of them (offset 5008) with `v` NULL.

```python todo
# TODO 1: try spark.sql("SELECT parse_json(CAST(unbase64(value) AS STRING)) FROM lc_kafka_bronze").collect()
#         inside try/except and print the first line of the error
# TODO 2: CREATE OR REPLACE TABLE lc_kafka_events AS SELECT ..., try_parse_json(...) AS v FROM lc_kafka_bronze
```

```python solution
try:
    spark.sql("SELECT parse_json(CAST(unbase64(value) AS STRING)) FROM lc_kafka_bronze").collect()
except Exception as e:
    print("parse_json failed:", str(e).splitlines()[0][:200])

spark.sql("""
  CREATE OR REPLACE TABLE lc_kafka_events AS
  SELECT topic, `partition`, `offset`,
         CAST(unbase64(key) AS STRING)                  AS customer_key,
         timestamp_millis(`timestamp`)                  AS kafka_ts,
         CAST(unbase64(value) AS STRING)                AS payload,
         try_parse_json(CAST(unbase64(value) AS STRING)) AS v,
         source_file
  FROM lc_kafka_bronze""")
display(spark.sql("SELECT count(*) AS messages, count_if(v IS NULL) AS unparsed FROM lc_kafka_events"))
```

```docs
try_parse_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_parse_json
parse_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/parse_json
```

## Task 5: quarantine the broken message

Write the query a data quality alert would run: messages whose payload did not parse, with everything needed to find them again in Kafka.

**Expected:** 1 row: topic `shop.web.events`, partition 1, offset 5008, key `cust-91`, payload `{"event_id":"e-1009","event_type":"purch`.

```sql todo
-- TODO: SELECT topic, `partition`, `offset`, customer_key, payload FROM lc_kafka_events WHERE ...
```

```sql solution
SELECT topic, `partition`, `offset`, customer_key, payload
FROM lc_kafka_events
WHERE v IS NULL;
```

```docs
try_parse_json | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_parse_json
```

## Task 6: flatten the good events

From the parsed events, one row per item with typed columns: `event_id`, `event_type`, `ts` (TIMESTAMP), `customer_id` (BIGINT), `os`, `city`, `product_id`, `qty`, `price`. Keep events without items. Then total `qty * price` per `event_type`.

**Expected:** all 8 good events are present; 8 rows carry an item. Revenue: `purchase` 225.25 and `add_to_cart` 72.2; `page_view` has none.

```sql todo
-- TODO: FROM lc_kafka_events AS e, LATERAL variant_explode_outer(e.v:items) AS i WHERE e.v IS NOT NULL
```

```sql solution
CREATE OR REPLACE TEMPORARY VIEW lc_kafka_items AS
SELECT e.v:event_id::string          AS event_id,
       e.v:event_type::string        AS event_type,
       to_timestamp(e.v:ts::string)  AS ts,
       e.v:customer_id::bigint       AS customer_id,
       e.v:device.os::string         AS os,
       e.v:geo.city::string          AS city,
       i.value:product_id::bigint    AS product_id,
       i.value:qty::int              AS qty,
       i.value:price::double         AS price
FROM lc_kafka_events AS e, LATERAL variant_explode_outer(e.v:items) AS i
WHERE e.v IS NOT NULL;

SELECT count(DISTINCT event_id) AS events, count(product_id) AS item_rows FROM lc_kafka_items;

SELECT event_type, round(sum(qty * price), 2) AS revenue
FROM lc_kafka_items GROUP BY event_type ORDER BY event_type;
```

```docs
Query variant data | https://docs.databricks.com/aws/en/semi-structured/variant
variant_explode_outer | https://docs.databricks.com/aws/en/sql/language-manual/functions/variant_explode_outer
```

## Task 7 (challenge): did Kafka lose anything?

The same day was also exported as plain JSON lines (`raw/web_events/`). Prove that every event of that file arrived through Kafka, and that no event arrived twice.

**Expected:** the first query returns no rows; the second returns no rows either.

```sql todo
-- TODO 1: event ids in raw/web_events EXCEPT event ids in lc_kafka_events
-- TODO 2: event ids that appear more than once in lc_kafka_events
```

```sql solution
SELECT event_id FROM read_files(vol || '/raw/web_events', format => 'json')
EXCEPT
SELECT v:event_id::string FROM lc_kafka_events WHERE v IS NOT NULL;

SELECT v:event_id::string AS event_id, count(*) FROM lc_kafka_events
WHERE v IS NOT NULL GROUP BY ALL HAVING count(*) > 1;

-- Clean up when you are done
-- DROP TABLE lc_kafka_events; DROP TABLE lc_kafka_bronze;
```

## 📡 The real thing: a Kafka stream

The export had base64 text because JSON cannot hold bytes. A real Kafka source gives `key` and `value` as **BINARY**, so a plain `CAST(value AS STRING)` is enough. Display-only: it needs a reachable broker.

```python
# Display-only: Structured Streaming from Kafka into a bronze table
(spark.readStream.format("kafka")
    .option("kafka.bootstrap.servers", "<broker:9092>")
    .option("subscribe", "shop.web.events")
    .option("startingOffsets", "earliest")
    .load()                                     # key, value (BINARY), topic, partition, offset, timestamp
    .selectExpr("*", "CAST(value AS STRING) AS payload")
 .writeStream
    .option("checkpointLocation", "<checkpoint>")
    .trigger(availableNow=True)
    .toTable("web_events_bronze"))
```

```docs
Kafka | https://docs.databricks.com/aws/en/connect/streaming/kafka
```

## 🏁 What you practised

- ✅ Keep the envelope in bronze: topic, partition and offset find any message again.
- ✅ Decode in two steps: `unbase64` (bytes), then `CAST ... AS STRING` (text).
- ✅ `try_parse_json` and `try_cast` turn one bad message into a NULL you can alert on.
- ✅ `variant_explode_outer` flattens arrays without losing events.

> 🎯 **Exam tip:** the Kafka source returns `key` and `value` as **binary**. "Read the JSON payload of a Kafka topic" means `CAST(value AS STRING)` first, then `from_json` or `parse_json`.
