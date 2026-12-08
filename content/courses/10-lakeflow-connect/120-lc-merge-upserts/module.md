---
title: "MERGE INTO: upsert a change feed"
summary: The CRM sends customer inserts, updates and deletes, some of them out of order. Deduplicate the feed to the latest change per key, apply it with one atomic MERGE, guard against stale changes, and let a new column in with WITH SCHEMA EVOLUTION.
icon: 🔀
level: Beginner
minutes: 22
group: Changes and connectors
tags: [MERGE INTO, CDC, Upsert, Schema evolution]
kind: demo
---
# MERGE INTO: upsert a change feed

> Files and events only ever add rows. Customers are different: they move to another city, climb a loyalty tier, or ask to be deleted. The CRM sends you a **change feed**: 600 INSERT, UPDATE and DELETE events since 30 September. Appending them would give you a history, not the customer table.

**The one idea to remember:** `MERGE INTO` matches each source row to the target by a key, then **updates, inserts or deletes** in one atomic commit. It needs **at most one source row per target row**, so keep only the latest change per key first.

## 🔀 Anatomy of a MERGE

```viz code
title: apply the change feed
lang: sql
---
MERGE INTO lc_customers AS t
USING lc_changes_latest AS s
ON t.customer_id = s.customer_id
WHEN MATCHED AND s.operation = 'DELETE' THEN DELETE
WHEN MATCHED THEN UPDATE SET
  city = s.city, tier = s.tier, updated_at = s.changed_at
WHEN NOT MATCHED AND s.operation <> 'DELETE' THEN
  INSERT (customer_id, customer_name, email, city, tier, updated_at)
  VALUES (s.customer_id, s.customer_name, s.email, s.city, s.tier, s.changed_at)
---
1-2 | Target and source | The target is a Delta table. The source can be a table, a view or a subquery.
3 | The key | Decides which rows match. Usually the primary key.
4 | Delete | Clauses are checked **in order**; the first one whose condition holds wins.
5-6 | Update | Any other match is an update.
7-9 | Insert | New keys are inserted, unless the change is a delete of a customer we never had.
```

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
Upsert into a Delta table using merge | https://docs.databricks.com/aws/en/delta/merge
```

## 🎮 Run a MERGE yourself

Switch clauses on and off, swap the order of UPDATE and DELETE, add a duplicate row for one key. Watch what the target does.

```sim ingestion-storyboard#merge
title: MERGE INTO upsert simulator
height: 760
caption: Try "two rows for id 2" without deduplication. Then turn deduplication on.
```

```docs
Upsert into a Delta table using merge | https://docs.databricks.com/aws/en/delta/merge
```

## 🧪 Try it: the snapshot and the feed

```sql run
-- The target: a copy of the 30 September snapshot
CREATE OR REPLACE TABLE lc_customers AS SELECT * FROM customers_snapshot;

SELECT operation, count(*) AS events, count(DISTINCT customer_id) AS customers
FROM customers_changes GROUP BY operation;
```

200 customers in the target. 600 events: 111 INSERT, 429 UPDATE, 60 DELETE, for 286 different customers. Many customers changed more than once.

```docs
Upsert into a Delta table using merge | https://docs.databricks.com/aws/en/delta/merge
```

## 💥 The naive MERGE fails

```python run
# Apply the raw feed: several source rows match one target row
try:
    spark.sql("""
      MERGE INTO lc_customers AS t USING customers_changes AS s
      ON t.customer_id = s.customer_id
      WHEN MATCHED THEN UPDATE SET city = s.city, tier = s.tier, updated_at = s.changed_at""")
except Exception as e:
    print(str(e).splitlines()[0][:300])
```

Delta refuses to guess which of the changes for one customer should win: the MERGE fails and **nothing** is written.

> 🎯 **Exam tip:** "multiple source rows matched and attempted to modify the same target row" means the source has duplicate keys. The fix is to deduplicate the source (latest per key), not to add `DISTINCT` to the target or retry.

```docs
Upsert into a Delta table using merge | https://docs.databricks.com/aws/en/delta/merge
```

## 🧹 Keep the latest change per key

```sql run
-- One row per customer: the change with the highest sequence number
CREATE OR REPLACE TEMPORARY VIEW lc_changes_latest AS
SELECT * FROM customers_changes
QUALIFY row_number() OVER (PARTITION BY customer_id ORDER BY sequence_num DESC) = 1;

SELECT operation, count(*) FROM lc_changes_latest GROUP BY operation;
```

286 rows. Order by `sequence_num`, the true order in the CRM, never by `arrival_order`: about 8% of the events arrived late. In this feed both orders happen to pick the same last change per customer, but you cannot count on that.

```docs
QUALIFY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-qry-select-qualify
row_number | https://docs.databricks.com/aws/en/sql/language-manual/functions/row_number
```

## ✅ The real MERGE

```sql run
-- Delete, update or insert, in one commit
MERGE INTO lc_customers AS t
USING lc_changes_latest AS s
ON t.customer_id = s.customer_id
WHEN MATCHED AND s.operation = 'DELETE' THEN DELETE
WHEN MATCHED THEN UPDATE SET
  customer_name = s.customer_name, email = s.email, city = s.city, tier = s.tier, updated_at = s.changed_at
WHEN NOT MATCHED AND s.operation <> 'DELETE' THEN
  INSERT (customer_id, customer_name, email, city, tier, updated_at)
  VALUES (s.customer_id, s.customer_name, s.email, s.city, s.tier, s.changed_at);
```

The result row says it all: 133 updated, 42 deleted, 93 inserted. 18 changes did nothing: customers created **and** deleted during October. `SELECT count(*) FROM lc_customers` gives 251.

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
Upsert into a Delta table using merge | https://docs.databricks.com/aws/en/delta/merge
```

## 🧠 What happened, row by row

```viz table
{"title": "lc_customers (four of the customers)", "columns": ["customer_id", "city", "tier", "latest change"],
 "rows": [[17, "Vienna", "Silver", "UPDATE tier Gold"], [42, "Paris", "Bronze", "DELETE"], [120, "Milan", "Gold", "none"]],
 "steps": [
  {"label": "Before", "note": "The snapshot has 17, 42 and 120. Customer 205 was created in October, so it is only in the feed. (Illustrative ids.)"},
  {"label": "Update", "note": "17 matches and its latest change is an UPDATE: the second clause sets the new values.", "upd": {"0": {"tier": "Gold"}}, "hl": [0]},
  {"label": "Delete", "note": "42 matches and its latest change is a DELETE: the first clause wins.", "del": [1]},
  {"label": "Untouched", "note": "120 has no change in the feed, so it is not in the source at all. Without `WHEN NOT MATCHED BY SOURCE` it stays as it is.", "hl": [2]},
  {"label": "Insert", "note": "205 is not in the target. Its latest change is an UPDATE of a row the feed inserted earlier: NOT MATCHED inserts it with the latest values.", "add": [[205, "Lyon", "Silver", "INSERT, then UPDATE"]]}
 ]}
```

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
```

## 🗑️ WHEN NOT MATCHED BY SOURCE

```sql
-- Display-only: when the source is a FULL snapshot, remove what disappeared from it
MERGE INTO crm_customers AS t
USING crm_full_export AS s
ON t.customer_id = s.customer_id
WHEN MATCHED THEN UPDATE SET *
WHEN NOT MATCHED THEN INSERT *
WHEN NOT MATCHED BY SOURCE THEN DELETE;
```

`NOT MATCHED BY SOURCE` acts on **target** rows that have no source row. Use it only when the source holds every row. With a change feed it would delete every customer that simply did not change.

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
Upsert into a Delta table using merge | https://docs.databricks.com/aws/en/delta/merge
```

## 🌱 A new column: WITH SCHEMA EVOLUTION

Marketing wants `loyalty_points` on Gold customers. The source has the column, the target does not.

```sql run
-- Without schema evolution the extra column is ignored; with it, the column is added
MERGE WITH SCHEMA EVOLUTION INTO lc_customers AS t
USING (SELECT *, 100 AS loyalty_points FROM lc_customers WHERE tier = 'Gold') AS s
ON t.customer_id = s.customer_id
WHEN MATCHED THEN UPDATE SET *;

SELECT tier, count(*) AS customers, count(loyalty_points) AS with_points FROM lc_customers GROUP BY tier;
```

`UPDATE SET *` and `INSERT *` map columns **by name**. Gold customers get 100 points; everyone else has NULL.

> 🎯 **Exam tip:** `MERGE WITH SCHEMA EVOLUTION` (or the older session setting for automatic schema merge) is what lets `UPDATE SET *` / `INSERT *` add source columns to the target. In a pipeline, `AUTO CDC ... SEQUENCE BY` (formerly `APPLY CHANGES INTO`) does all of this lesson declaratively, including out-of-order events.

```docs
Upsert into a Delta table using merge | https://docs.databricks.com/aws/en/delta/merge
Update Delta table schema | https://docs.databricks.com/aws/en/tables/update-schema
```

## Exercise 1: run it twice

Create `lc_customers_ex` from the snapshot and apply `lc_changes_latest` with a **guarded** MERGE: update only `WHEN MATCHED AND s.changed_at > t.updated_at`. Run it twice. Predict the counts of the second run before you look.

```sql todo
-- TODO 1: CREATE OR REPLACE TABLE lc_customers_ex AS SELECT * FROM customers_snapshot
-- TODO 2: the latest-change view (QUALIFY row_number() ... = 1)
-- TODO 3: the MERGE with the guard on the update clause; run it, then run it again
```

```sql solution
CREATE OR REPLACE TABLE lc_customers_ex AS SELECT * FROM customers_snapshot;

CREATE OR REPLACE TEMPORARY VIEW lc_changes_latest AS
SELECT * FROM customers_changes
QUALIFY row_number() OVER (PARTITION BY customer_id ORDER BY sequence_num DESC) = 1;

MERGE INTO lc_customers_ex AS t
USING lc_changes_latest AS s
ON t.customer_id = s.customer_id
WHEN MATCHED AND s.operation = 'DELETE' THEN DELETE
WHEN MATCHED AND s.changed_at > t.updated_at THEN UPDATE SET
  customer_name = s.customer_name, email = s.email, city = s.city, tier = s.tier, updated_at = s.changed_at
WHEN NOT MATCHED AND s.operation <> 'DELETE' THEN
  INSERT (customer_id, customer_name, email, city, tier, updated_at)
  VALUES (s.customer_id, s.customer_name, s.email, s.city, s.tier, s.changed_at);
-- First run: 133 updated, 42 deleted, 93 inserted.
-- Second run (same statement): 0 rows affected. Inserted and updated rows now carry
-- updated_at = changed_at, and deleted customers are no longer there. The guard also stops
-- an old change that arrives late from overwriting a newer one.
```

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
```

## Exercise 2: sync with a full export

Copy the snapshot into `lc_customers_sync`. The CRM's full export today is "the snapshot without the customers whose id ends in 0". Write a MERGE that makes the target equal to the export. How many rows are deleted?

```sql todo
-- TODO: MERGE INTO lc_customers_sync USING (SELECT * FROM customers_snapshot WHERE customer_id % 10 <> 0) ...
--       WHEN MATCHED ... WHEN NOT MATCHED ... WHEN NOT MATCHED BY SOURCE THEN DELETE
```

```sql solution
CREATE OR REPLACE TABLE lc_customers_sync AS SELECT * FROM customers_snapshot;

MERGE INTO lc_customers_sync AS t
USING (SELECT * FROM customers_snapshot WHERE customer_id % 10 <> 0) AS s
ON t.customer_id = s.customer_id
WHEN MATCHED THEN UPDATE SET *
WHEN NOT MATCHED THEN INSERT *
WHEN NOT MATCHED BY SOURCE THEN DELETE;
-- 180 updated, 20 deleted, 0 inserted: 180 rows remain.
-- Clean up when you are done
-- DROP TABLE lc_customers_sync; DROP TABLE lc_customers_ex; DROP TABLE lc_customers;
```

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
```

## ⚠️ Common mistakes

- ❌ A source with several rows per key: the MERGE fails.
- ❌ Picking the latest change by arrival time instead of the sequence number.
- ❌ `WHEN NOT MATCHED BY SOURCE THEN DELETE` with an incremental feed: it deletes everyone who did not change.
- ✅ One MERGE is one Delta commit: `DESCRIBE HISTORY` shows its metrics, and time travel can undo it.

## 🧭 Cheat sheet

| I want to… | Write |
|---|---|
| Latest change per key | `QUALIFY row_number() OVER (PARTITION BY k ORDER BY seq DESC) = 1` |
| Upsert | `WHEN MATCHED THEN UPDATE SET … WHEN NOT MATCHED THEN INSERT …` |
| Apply deletes | `WHEN MATCHED AND s.op = 'DELETE' THEN DELETE` (before UPDATE) |
| Remove rows gone from a full export | `WHEN NOT MATCHED BY SOURCE THEN DELETE` |
| Let new columns in | `MERGE WITH SCHEMA EVOLUTION INTO …` |
| Ignore stale changes | `WHEN MATCHED AND s.changed_at > t.updated_at` |
