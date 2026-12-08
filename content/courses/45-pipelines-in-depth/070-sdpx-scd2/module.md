---
title: SCD Type 2 in depth with AUTO CDC
summary: Go past the basic SCD Type 2 flow. Choose which columns open a new version with TRACK HISTORY ON, read __START_AT and __END_AT correctly, handle deletes, returning keys, ties and late events, know the options (TRUNCATE, IGNORE NULL UPDATES, COLUMNS, FROM SNAPSHOT), and write current, deleted and point-in-time queries on a small Type 2 table.
icon: 🕰️
level: Advanced
minutes: 20
group: Change data capture
kind: lesson
tags: [Declarative Pipelines, AUTO CDC, SCD Type 2, TRACK HISTORY, Point-in-time]
---
# SCD Type 2 in depth with AUTO CDC

> You know the basic flow: `AUTO CDC INTO ... KEYS ... SEQUENCE BY ... STORED AS SCD TYPE 2`. Real dimensions need more. Some columns should make history and some should not, deletes must be visible, late events must land in the right place, and analysts want the table "as it was" on any date.

**The one idea to remember:** in a Type 2 target every row is a **validity interval** `[__START_AT, __END_AT)` taken from the `SEQUENCE BY` column. `TRACK HISTORY ON` decides which changes open a new interval; every other change is written into the open one.

## 🧭 Recap: SCD 1 or SCD 2?

One line of recap: AUTO CDC applies change events by key, in `SEQUENCE BY` order. Type 1 keeps the latest values; Type 2 keeps every version. The choice comes from the questions people will ask.

| Question the business asks | Store as |
|---|---|
| "What is the customer's email now?" | SCD Type 1 |
| "Which tier was the customer in when they ordered?" | SCD Type 2 |
| "Who was deleted last month, and when?" | SCD Type 2 |
| Both kinds of question | SCD Type 2, plus a current view on top |

```sim pipelines-storyboard#cdc
title: SCD 1 vs SCD 2 on the same feed
height: 760
caption: Apply the events one by one. Watch Peter's late change: SCD 1 ignores it, SCD 2 slots it between two versions.
```

```docs
Change data capture and snapshots | https://docs.databricks.com/aws/en/data-engineering/what-is-cdc
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🎯 TRACK HISTORY ON: which changes make a version

By default (`TRACK HISTORY ON *`) **any** changed column closes the open row and opens a new one. A list, or `* EXCEPT (...)`, narrows that down. A change to an **untracked** column overwrites the open row in place: no new version, `__START_AT` stays where it was.

```viz table
{"title": "TRACK HISTORY ON * EXCEPT (email): customer 7", "columns": ["city · tier", "email", "__START_AT", "__END_AT"],
 "rows": [["Graz · Bronze", "lena@a.example", "11-01 08:00", null]],
 "steps": [
  {"label": "INSERT 11-01 08:00", "note": "The first event opens the first version."},
  {"label": "11-02: new email only", "note": "email is not tracked: the open row is **overwritten in place**. Still one row, still starting 11-01 08:00.", "upd": {"0": {"email": "lena@b.example"}}, "hl": [0]},
  {"label": "11-03: tier Silver", "note": "tier is tracked: the open row closes at 11-03 and a new one opens.", "upd": {"0": {"__END_AT": "11-03 08:00"}}, "add": [["Graz · Silver", "lena@b.example", "11-03 08:00", null]], "hl": [0, 1]},
  {"label": "11-04: city and email", "note": "One tracked column changed, so it is a new version. The new email travels with it.", "upd": {"1": {"__END_AT": "11-04 08:00"}}, "add": [["Linz · Silver", "lena@c.example", "11-04 08:00", null]], "hl": [1, 2]}
 ]}
```

Use it for columns that change often but mean nothing for analysis (contact details, a `last_login`): history stays small and every version is a real business change.

> 🎯 **Exam tip:** `TRACK HISTORY ON` only exists for **SCD Type 2** (Python: `track_history_column_list` or `track_history_except_column_list`, never both). An untracked change does not create a row; it updates the current version.

```docs
Track a column subset with SCD Type 2 | https://docs.databricks.com/aws/en/ldp/cdc
AUTO CDC INTO (SQL) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-apply-changes-into
```

## ⏱️ What __START_AT and __END_AT mean

The two columns are filled from the `SEQUENCE BY` column and have **its data type**: a timestamp here, a number if you sequence by a version number.

```viz timeline
{"title": "Versions of one key, sequenced by changed_at",
 "items": [
  {"label": "11-01 09:40", "title": "Bronze opens", "sub": "__START_AT = 11-01 09:40", "color": "bronze", "note": "The INSERT's changed_at becomes __START_AT. __END_AT is NULL: this is the open (current) version."},
  {"label": "11-04 09:00", "title": "Silver opens, Bronze closes", "sub": "Bronze __END_AT = Silver __START_AT", "color": "silver", "note": "The end of one version is exactly the start of the next. No gap, no overlap."},
  {"label": "11-04 09:00 sharp", "title": "Which version holds?", "sub": "end is exclusive", "color": "blue", "note": "At exactly 11-04 09:00 the row is Silver: a version is valid for START <= t < END. That is why point-in-time filters use `__END_AT > t`."},
  {"label": "11-05 10:00", "title": "Gold opens", "sub": "__END_AT IS NULL", "color": "gold", "note": "Only one version per key is open at a time. A delete would close it without opening another."}
 ]}
```

- They describe **business time** (when the change happened in the source), not when the pipeline wrote the row.
- An in-place update of an untracked column does not move `__START_AT`.
- In a target with an explicit schema you must declare both columns, with the type of the sequence column.

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
Change data capture and snapshots | https://docs.databricks.com/aws/en/data-engineering/what-is-cdc
```

## 🗑️ Deletes, and a key that comes back

In Type 2 `APPLY AS DELETE WHEN` does not remove anything and does not add a row. It **closes the open version**: its `__END_AT` becomes the delete's sequence value. A deleted key is a key with no open row.

```viz table
{"title": "customer 4 in a Type 2 target", "columns": ["city · tier", "__START_AT", "__END_AT", "state"],
 "rows": [["Prague · Gold", "11-01 09:30", null, "open"]],
 "steps": [
  {"label": "Active", "note": "One open version."},
  {"label": "DELETE at 11-03 12:00", "note": "The open row is closed at the delete's changed_at. No extra row appears in the table you query. The customer simply has no open version.", "upd": {"0": {"__END_AT": "11-03 12:00", "state": "deleted"}}, "hl": [0]},
  {"label": "INSERT at 11-06 09:00", "note": "A newer insert for the same key opens a **new** version. The gap 11-03 12:00 to 11-06 09:00 stays: no row covers it, so the customer did not exist then.", "add": [["Brno · Bronze", "11-06 09:00", null, "open"]], "hl": [1]}
 ]}
```

AUTO CDC also remembers deletes for a while, so that a late event **older** than the delete cannot bring the key back by mistake. The default is two days, set with the table property `pipelines.cdc.tombstoneGCThresholdInSeconds`; raise it if events can arrive later than that.

```docs
create_auto_cdc_flow: apply_as_deletes | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-apply-changes
```

## 🧹 More clauses: TRUNCATE, NULL updates, COLUMNS

```viz code
title: the full clause order (display-only)
lang: sql
---
CREATE FLOW customers_flow AS AUTO CDC INTO customers_history
FROM STREAM(customer_changes)
KEYS (customer_id)
IGNORE NULL UPDATES
APPLY AS DELETE WHEN operation = 'DELETE'
APPLY AS TRUNCATE WHEN operation = 'TRUNCATE'
SEQUENCE BY changed_at
COLUMNS * EXCEPT (operation, source_file)
STORED AS SCD TYPE 1
TRACK HISTORY ON (city, tier);
---
4 | IGNORE NULL UPDATES | A NULL in an update keeps the old value. For feeds that send only the changed columns. `ON (cols)` or `ON * EXCEPT (cols)` limits it.
6 | TRUNCATE | One event empties the whole target. **SCD Type 1 only**: Type 2 does not support it.
8 | COLUMNS | What the target keeps: a list `(a, b)` or `* EXCEPT (...)` to drop bookkeeping columns.
9-10 | one or the other | Shown together only for the clause order. TRUNCATE needs Type 1, `TRACK HISTORY ON` needs Type 2: a real flow uses one of them.
```

Without `IGNORE NULL UPDATES`, a NULL in an update **overwrites** the value. When a source can both omit a column and set it to NULL on purpose, `COLUMNS TO UPDATE <col>` names the changed columns per event instead.

```docs
AUTO CDC INTO (SQL) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-apply-changes-into
Apply partial updates | https://docs.databricks.com/aws/en/ldp/cdc-advanced
```

## 🔢 Sequencing: ties and late events

`SEQUENCE BY` must be sortable, never NULL, and give **one distinct value per key per change**. When two events of a key can share a timestamp, add a tie-breaker with a struct: it orders by the first field, then the second.

```sql
SEQUENCE BY STRUCT(changed_at, event_id)     -- Python: sequence_by=F.struct("changed_at", "event_id")
```

- `__START_AT` / `__END_AT` then take the struct type too: compare `__START_AT.changed_at` in point-in-time queries.
- **Late events** in Type 2 are slotted into the history: the version that was open at that moment is split. In Type 1 an event older than the current row is ignored.
- Order inside one batch does not matter either: AUTO CDC sorts each key's events before applying them.
- Never sequence by ingestion time (`current_timestamp()`, `_metadata.file_modification_time`): that is arrival order again.

> 🎯 **Exam tip:** a NULL in the sequence column is not allowed. Guard it with an expectation on the source (`ON VIOLATION FAIL UPDATE` or `DROP ROW`) before AUTO CDC reads it.

```docs
Use multiple columns for sequencing | https://docs.databricks.com/aws/en/ldp/cdc
```

## 📸 No change feed? AUTO CDC FROM SNAPSHOT

Some systems only export the **whole table** every night. `AUTO CDC FROM SNAPSHOT` compares each snapshot with the previous one and works out the inserts, updates and deletes itself: a key missing from the new snapshot is treated as deleted.

```python
from pyspark import pipelines as dp

dp.create_streaming_table("crm_customers_history")
dp.create_auto_cdc_from_snapshot_flow(
    target="crm_customers_history",
    source="crm_customers_export",          # a table re-read at each update, or a function
    keys=["customer_id"],                   # that returns (snapshot DataFrame, version)
    stored_as_scd_type=2,
    track_history_except_column_list=["email"],
)
```

Display-only. In SQL the same flow is `CREATE FLOW ... AS AUTO CDC INTO t FROM SNAPSHOT (query) KEYS (...)`. With the function form, the version you return becomes `__START_AT` / `__END_AT`. Snapshot flows have no `SEQUENCE BY`, no deletes clause and do not support bitemporal targets.

```docs
create_auto_cdc_from_snapshot_flow | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-apply-changes-from-snapshot
AUTO CDC FROM SNAPSHOT examples | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🏆 Gold over a Type 2 table

Three queries answer almost everything. Put them in **materialized views**: the AUTO CDC target updates and closes rows, so it is not append-only and cannot be a `STREAM` source. A materialized view simply recomputes from the whole table (incrementally when it can).

```viz compare
{"items": [
 {"icon": "🟢", "title": "Current", "sub": "one row per active key", "color": "green",
  "points": ["`WHERE __END_AT IS NULL`", "the same rows as an SCD 1 target", "deleted keys drop out"]},
 {"icon": "🪦", "title": "Deleted", "sub": "keys with no open version", "color": "red",
  "points": ["`GROUP BY key`", "`HAVING count_if(__END_AT IS NULL) = 0`", "`max(__END_AT)` = when"]},
 {"icon": "⏪", "title": "As of t", "sub": "the table on any date", "color": "blue",
  "points": ["`__START_AT <= t`", "`AND (__END_AT > t OR __END_AT IS NULL)`", "at most one row per key"]}
 ]}
```

To stream the changes onward instead, read the target's change data feed (Unity Catalog, Databricks Runtime 15.2 and above).

```docs
Materialized views | https://docs.databricks.com/aws/en/ldp/concepts/materialized-views
Read a change data feed from an AUTO CDC target | https://docs.databricks.com/aws/en/ldp/cdc-advanced
```

## 🧪 Try it: a small Type 2 table

The pipeline comes in the next demo. A Type 2 table is just rows with intervals, so plain SQL is enough to practise the queries. This table has a customer who was deleted (105) and one who left and came back (102).

```sql run
-- A hand-made SCD Type 2 table, shaped like an AUTO CDC target
CREATE OR REPLACE TABLE sdpx_try_customers_history AS
SELECT col1 AS customer_id, col2 AS name, col3 AS city, col4 AS tier,
       CAST(col5 AS TIMESTAMP) AS __START_AT, CAST(col6 AS TIMESTAMP) AS __END_AT
FROM VALUES
  (101, 'Lena',  'Vienna',  'Bronze', '2026-10-01 08:00', '2026-10-10 12:00'),
  (101, 'Lena',  'Vienna',  'Silver', '2026-10-10 12:00', NULL),
  (102, 'Marco', 'Rome',    'Gold',   '2026-10-02 09:00', '2026-10-15 18:00'),
  (102, 'Marco', 'Naples',  'Bronze', '2026-10-25 11:00', NULL),
  (103, 'Sofia', 'Madrid',  'Silver', '2026-10-03 10:00', '2026-10-08 00:00'),
  (103, 'Sofia', 'Seville', 'Silver', '2026-10-08 00:00', '2026-10-20 09:00'),
  (103, 'Sofia', 'Seville', 'Gold',   '2026-10-20 09:00', NULL),
  (104, 'Tom',   'Oslo',    'Bronze', '2026-10-12 14:00', NULL),
  (105, 'Nina',  'Prague',  'Silver', '2026-10-05 10:00', '2026-10-18 16:00');

-- Current customers
SELECT customer_id, name, city, tier, __START_AT FROM sdpx_try_customers_history
WHERE __END_AT IS NULL ORDER BY customer_id;
```

Expected: **4** current customers (101 Silver, 102 Naples, 103 Gold, 104). Nina (105) has no open row.

## 🧪 Try it: as of a moment, and the boundary

```sql run
-- The table as it was at 2026-10-12 12:00, and exactly at a version boundary
SELECT 'as of 10-12 12:00' AS moment, customer_id, city, tier
FROM sdpx_try_customers_history
WHERE __START_AT <= TIMESTAMP'2026-10-12 12:00:00'
  AND (__END_AT > TIMESTAMP'2026-10-12 12:00:00' OR __END_AT IS NULL)
UNION ALL
SELECT 'exactly 10-10 12:00', customer_id, city, tier
FROM sdpx_try_customers_history
WHERE customer_id = 101
  AND __START_AT <= TIMESTAMP'2026-10-10 12:00:00'
  AND (__END_AT > TIMESTAMP'2026-10-10 12:00:00' OR __END_AT IS NULL)
ORDER BY moment, customer_id;
```

Expected: at 10-12 12:00 **4** customers: 101 Silver, 102 Rome Gold, 103 Seville Silver, 105 Prague Silver. Tom (104) joins two hours later. At exactly 10-10 12:00 Lena is **Silver only**: the end is exclusive, so the Bronze row no longer counts. Write `__END_AT >= t` and she would appear twice.

## Exercise 1: which events open a version?

A flow uses `STORED AS SCD TYPE 2` and `TRACK HISTORY ON * EXCEPT (email)`, with `COLUMNS * EXCEPT (operation, changed_at)`. **Predict first:** how many history rows does this feed produce, and how many are open? Then let SQL check your reasoning: compare each event's tracked columns with the key's previous event.

```sql todo
-- The feed (run as is)
CREATE OR REPLACE TABLE sdpx_try_feed AS
SELECT col1 AS customer_id, col2 AS city, col3 AS tier, col4 AS email, col5 AS operation,
       CAST(col6 AS TIMESTAMP) AS changed_at
FROM VALUES
  (7, 'Graz', 'Bronze', 'lena@a.example', 'INSERT', '2026-11-01 08:00'),
  (7, 'Graz', 'Bronze', 'lena@b.example', 'UPDATE', '2026-11-02 08:00'),
  (7, 'Graz', 'Silver', 'lena@b.example', 'UPDATE', '2026-11-03 08:00'),
  (7, 'Linz', 'Silver', 'lena@c.example', 'UPDATE', '2026-11-04 08:00'),
  (8, 'Wels', 'Gold',   'max@a.example',  'INSERT', '2026-11-01 09:00'),
  (8, 'Wels', 'Gold',   'max@b.example',  'UPDATE', '2026-11-02 09:00'),
  (8, NULL,   NULL,     NULL,             'DELETE', '2026-11-05 09:00');

-- TODO: per event, say NEW VERSION, IN PLACE or CLOSES. Hint: lag(city), lag(tier) per customer_id ORDER BY changed_at
```

```sql solution
SELECT customer_id, changed_at, operation, city, tier, email,
       CASE WHEN operation = 'DELETE' THEN 'CLOSES the open version'
            WHEN prev_op IS NULL OR prev_op = 'DELETE' THEN 'NEW VERSION (first, or back after a delete)'
            WHEN NOT (city <=> prev_city AND tier <=> prev_tier) THEN 'NEW VERSION (tracked column changed)'
            ELSE 'IN PLACE (only untracked columns changed)' END AS effect
FROM (SELECT *, lag(city) OVER w AS prev_city, lag(tier) OVER w AS prev_tier, lag(operation) OVER w AS prev_op
      FROM sdpx_try_feed WINDOW w AS (PARTITION BY customer_id ORDER BY changed_at))
ORDER BY customer_id, changed_at;
-- 4 NEW VERSION events -> 4 history rows: customer 7 has 3 (Graz Bronze, Graz Silver, Linz Silver),
-- customer 8 has 1 (closed 11-05 09:00 by the delete). Only 1 row is open: 7 in Linz.
```

## Exercise 2: as of a date, and who is gone

Using `sdpx_try_customers_history` (re-created below), answer two questions. **Predict first.** (a) Which tier did each customer have on **2026-10-16 09:00**? (b) Which customers are deleted now, and since when?

```sql todo
-- Re-create the table of the Try it section (run as is)
CREATE OR REPLACE TABLE sdpx_try_customers_history AS
SELECT col1 AS customer_id, col2 AS name, col3 AS city, col4 AS tier,
       CAST(col5 AS TIMESTAMP) AS __START_AT, CAST(col6 AS TIMESTAMP) AS __END_AT
FROM VALUES
  (101, 'Lena', 'Vienna', 'Bronze', '2026-10-01 08:00', '2026-10-10 12:00'),
  (101, 'Lena', 'Vienna', 'Silver', '2026-10-10 12:00', NULL),
  (102, 'Marco', 'Rome', 'Gold', '2026-10-02 09:00', '2026-10-15 18:00'),
  (102, 'Marco', 'Naples', 'Bronze', '2026-10-25 11:00', NULL),
  (103, 'Sofia', 'Madrid', 'Silver', '2026-10-03 10:00', '2026-10-08 00:00'),
  (103, 'Sofia', 'Seville', 'Silver', '2026-10-08 00:00', '2026-10-20 09:00'),
  (103, 'Sofia', 'Seville', 'Gold', '2026-10-20 09:00', NULL),
  (104, 'Tom', 'Oslo', 'Bronze', '2026-10-12 14:00', NULL),
  (105, 'Nina', 'Prague', 'Silver', '2026-10-05 10:00', '2026-10-18 16:00');

-- TODO (a): the point-in-time query for 2026-10-16 09:00
-- TODO (b): the deleted customers with the time they were deleted
```

```sql solution
-- (a) 4 rows: 101 Silver, 103 Silver (Seville), 104 Bronze, 105 Silver. Marco (102) is in his gap.
SELECT customer_id, name, city, tier FROM sdpx_try_customers_history
WHERE __START_AT <= TIMESTAMP'2026-10-16 09:00:00'
  AND (__END_AT > TIMESTAMP'2026-10-16 09:00:00' OR __END_AT IS NULL)
ORDER BY customer_id;

-- (b) Only Nina (105), deleted at 2026-10-18 16:00. Marco was deleted too, but he came back.
SELECT customer_id, max(__END_AT) AS deleted_at, count(*) AS versions
FROM sdpx_try_customers_history
GROUP BY customer_id
HAVING count_if(__END_AT IS NULL) = 0;

-- Clean-up
-- DROP TABLE sdpx_try_customers_history; DROP TABLE sdpx_try_feed;
```

## ⚠️ Common mistakes

- ❌ Expecting an email change to add a row when the email is not tracked. It overwrites the open version; `__START_AT` does not move.
- ❌ Point-in-time filters with `__END_AT >= t` or `BETWEEN`: the end is exclusive, so a key shows up twice at a boundary.
- ❌ Looking for a "deleted" flag or a tombstone row in a Type 2 target. A deleted key is a key with **no open row**.
- ❌ `APPLY AS TRUNCATE WHEN` on a Type 2 target: only Type 1 supports it.
- ✅ Prefer an explicit `TRACK HISTORY ON (city, tier)` when the target carries bookkeeping columns: with `* EXCEPT`, every column you add later is tracked too.

## 🧭 Cheat sheet

| Need | Clause (SQL) |
|---|---|
| Only some columns make history | `TRACK HISTORY ON (a, b)` / `ON * EXCEPT (c)` |
| Keep old values on NULL | `IGNORE NULL UPDATES [ON (...)]` |
| Empty the target on an event (Type 1) | `APPLY AS TRUNCATE WHEN cond` |
| Tie-breaker | `SEQUENCE BY STRUCT(ts, id)` |
| Snapshots instead of a feed | `AUTO CDC INTO t FROM SNAPSHOT (query)` / `create_auto_cdc_from_snapshot_flow` |
| Current / as of t | `__END_AT IS NULL` / `__START_AT <= t AND (__END_AT > t OR __END_AT IS NULL)` |
