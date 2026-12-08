---
title: "Demo: AUTO CDC, SCD Type 1 and Type 2"
summary: Apply a CRM change feed with AUTO CDC. Build a current customer table (SCD Type 1) and a full history (SCD Type 2) from one silver table, then deliver a late update, a lowercase delete, an event without a key and two updates in the wrong order, and check every row by hand.
icon: 🕰️
level: Intermediate
minutes: 24
group: Joins and change data
kind: demo
tags: [Declarative Pipelines, AUTO CDC, Change data capture, SCD Type 1, SCD Type 2]
---
# Demo: AUTO CDC, SCD Type 1 and Type 2

> The CRM does not send customer lists. It sends **changes**: inserts, updates and deletes, sometimes late, sometimes in the wrong order. AUTO CDC turns that feed into a customer table, with or without history.

**The one idea to remember:** `AUTO CDC INTO` applies change events **by key** in the order of `SEQUENCE BY`, not in the order they arrive. `STORED AS SCD TYPE 1` keeps the latest version; `SCD TYPE 2` keeps every version with `__START_AT` and `__END_AT`.

## 🔁 The change feed

`cdc/customers/batch_001.json` has six events for four customers. Customers 1 and 2 change after their insert.

```viz table
{"title": "cdc/customers/batch_001.json", "columns": ["customer_id", "city", "tier", "operation", "changed_at"],
 "rows": [[1, "Budapest", "Bronze", "INSERT", "11-02 09:00"], [2, "Dublin", "Silver", "INSERT", "11-02 09:05"],
          [3, "Berlin", "Bronze", "INSERT", "11-02 09:10"], [4, "Prague", "Gold", "INSERT", "11-02 09:20"],
          [1, "Budapest", "Silver", "UPDATE", "11-03 10:00"], [2, "London", "Silver", "UPDATE", "11-04 08:00"]]}
```

Doing this with `MERGE` means: deduplicate per key, keep the newest event, ignore older ones that arrive late, handle deletes, and, for history, close the old row and open a new one. AUTO CDC does all of that from six lines of SQL.

```docs
What is change data capture (CDC)? | https://docs.databricks.com/aws/en/data-engineering/what-is-cdc
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 📜 The pipeline file

```viz code
title: pipelines/customers_cdc/customers.sql (SCD Type 2)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdp_customers_history;

CREATE FLOW sdp_customers_history_flow AS AUTO CDC INTO sdp_customers_history
FROM STREAM(sdp_customer_changes)
KEYS (customer_id)
APPLY AS DELETE WHEN operation = 'DELETE'
SEQUENCE BY changed_at
COLUMNS * EXCEPT (operation, source_file)
STORED AS SCD TYPE 2;
---
1 | the target | An empty streaming table. The flow fills it; no `AS SELECT`.
3-4 | the flow | A named flow from the clean change events of silver.
5 | KEYS | Which row an event belongs to.
6 | deletes | Events that remove the key. Silver has already upper-cased `delete`.
7 | SEQUENCE BY | The true order of the events, whatever order they arrive in.
8 | COLUMNS | Which columns the target keeps.
9 | SCD TYPE | `1` (the default) keeps the latest version, `2` keeps all of them.
```

The same file defines bronze, a silver table with three `DROP ROW` rules (no key, an unknown operation, no `changed_at`), and the SCD Type 1 target `sdp_customers_current`. Bad events stop in silver, before they can touch a customer.

> 🎯 **Exam tip:** `AUTO CDC INTO` is the new name of `APPLY CHANGES INTO` (Python: `dp.create_auto_cdc_flow`, formerly `dlt.apply_changes`). Without `STORED AS`, the target is **SCD Type 1**.

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
AUTO CDC INTO (SQL) | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-apply-changes-into
CREATE FLOW | https://docs.databricks.com/aws/en/ldp/developer/ldp-sql-ref-create-flow
```

## 🎮 Try it before the real thing

Deliver the events one by one, some late. Switch between SCD 1 and SCD 2, then turn `SEQUENCE BY` or `APPLY AS DELETE WHEN` off and see what breaks.

```sim sdp-storyboard#autocdc
title: AUTO CDC lab
height: 800
caption: Arrival order is not the true order. SEQUENCE BY decides which version wins.
```

## 🧰 Create and run

<!--HELPERS-->

```python run
# The CDC pipeline from pipelines/customers_cdc, then its first update (⏳ 2 to 4 minutes)
cdc_id = make_pipeline("cdc", "customers_cdc")
run_pipeline(cdc_id)
```

```sql run
-- SCD Type 1: one row per customer, the latest values
SELECT customer_id, customer_name, city, tier, changed_at FROM sdp_customers_current ORDER BY customer_id;
```

```sql run
-- SCD Type 2: every version, with its validity interval
SELECT customer_id, city, tier, __START_AT, __END_AT FROM sdp_customers_history ORDER BY customer_id, __START_AT;
```

Expected: **4** current customers (Anna is Silver, Ben lives in London) and **6** history rows: Anna and Ben have a closed version (`__END_AT` set) and an open one (`__END_AT` is NULL).

## 📨 Batch 2: late, deleted and broken events

`staging/cdc_batch_002.json` has six events. **Predict first:** Ben's move to **Cork** has `changed_at` 11-03 15:00, older than his London row. Dora (4) gets a lowercase `delete`. One event has no `customer_id`.

```python run
# The CRM delivers batch 2, then an update (⏳ 2 to 4 minutes)
shutil.copy(f"{VOLUME_PATH}/staging/cdc_batch_002.json", f"{VOLUME_PATH}/cdc/customers/batch_002.json")
run_pipeline(cdc_id)
display(spark.sql("SELECT customer_id, city, tier, changed_at FROM sdp_customers_current ORDER BY customer_id"))
display(spark.sql("SELECT customer_id, city, tier, __START_AT, __END_AT FROM sdp_customers_history ORDER BY customer_id, __START_AT"))
```

- SCD 1: Ben **stays in London** (the Cork event is older). Dora is **gone**. Anna moved to Vienna, Chen is Silver, Eva is new: 4 rows.
- SCD 2: Cork is slotted **in between**: Dublin now ends at 11-03 15:00, Cork runs until 11-04 08:00. Dora's row is closed at 11-06 18:00. 10 rows.
- The event without a key never reached either table: `valid_key` dropped it in silver (1 failed record in the event log).

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 📨 Batch 3: wrong order, and a customer comes back

Eva's update to **Gold** (11-08) arrives **before** her update to Bronze (11-07). Dora is inserted again, now in Brno.

```python run
# Batch 3, then an update (⏳ 2 to 4 minutes)
shutil.copy(f"{VOLUME_PATH}/staging/cdc_batch_003.json", f"{VOLUME_PATH}/cdc/customers/batch_003.json")
run_pipeline(cdc_id)
display(spark.sql("SELECT customer_id, city, tier, __START_AT, __END_AT FROM sdp_customers_history WHERE customer_id IN (2, 4, 5) ORDER BY customer_id, __START_AT"))
```

```viz table
{"title": "sdp_customers_history (customers 2, 4, 5)", "columns": ["id", "city, tier", "__START_AT", "__END_AT"],
 "rows": [[2, "Dublin, Silver", "11-02 09:05", "11-04 08:00"], [2, "London, Silver", "11-04 08:00", null], [4, "Prague, Gold", "11-02 09:20", null], [5, "Milan, Bronze", "11-05 09:00", null]],
 "steps": [
  {"label": "After batch 2, without the late event", "note": "Dublin until London; Dora and Eva open."},
  {"label": "Late Cork event", "note": "SEQUENCE BY puts Cork between Dublin and London. Dublin's end moves back.", "upd": {"0": {"__END_AT": "11-03 15:00"}}, "add": [[2, "Cork, Silver", "11-03 15:00", "11-04 08:00"]]},
  {"label": "Dora deleted", "note": "A delete closes the open version. No row of Dora has __END_AT NULL any more.", "upd": {"2": {"__END_AT": "11-06 18:00"}}},
  {"label": "Batch 3: Eva out of order", "note": "Sorted by changed_at: Turin Bronze (11-07) first, then Turin Gold (11-08). Gold is current.", "upd": {"3": {"__END_AT": "11-07 09:00"}}, "add": [[5, "Turin, Bronze", "11-07 09:00", "11-08 10:00"], [5, "Turin, Gold", "11-08 10:00", null]]},
  {"label": "Dora comes back", "note": "An insert newer than the delete opens a new version. The gap 11-06 to 11-09 stays: she was not a customer then.", "add": [[4, "Brno, Bronze", "11-09 11:00", null]]}
 ]}
```

After batch 3: **6** current customers, **14** history rows.

```docs
Advanced AUTO CDC topics | https://docs.databricks.com/aws/en/ldp/cdc-advanced
```

## ⏱️ Querying a Type 2 table

```sql run
-- Current customers from the history table, and the customers as they were on 4 November at noon
SELECT 'current' AS view, customer_id, city, tier FROM sdp_customers_history WHERE __END_AT IS NULL
UNION ALL
SELECT 'as of 11-04 12:00', customer_id, city, tier FROM sdp_customers_history
WHERE __START_AT <= TIMESTAMP'2026-11-04 12:00:00'
  AND (__END_AT IS NULL OR __END_AT > TIMESTAMP'2026-11-04 12:00:00')
ORDER BY view, customer_id;
```

The current view matches `sdp_customers_current` row for row. On 4 November Dora was still a customer, in Prague, and Ben already lived in London.

> 🎯 **Exam tip:** current rows of an SCD Type 2 target are `WHERE __END_AT IS NULL`. The two columns have the type of the `SEQUENCE BY` column, here a timestamp.

```docs
The AUTO CDC APIs | https://docs.databricks.com/aws/en/ldp/cdc
```

## 🐍 The same in Python, and more options

```python
from pyspark import pipelines as dp
from pyspark.sql import functions as F

dp.create_streaming_table("sdp_py_customers_history")
dp.create_auto_cdc_flow(
    target="sdp_py_customers_history",
    source="sdp_customer_changes",
    keys=["customer_id"],
    sequence_by=F.col("changed_at"),
    apply_as_deletes=F.expr("operation = 'DELETE'"),
    except_column_list=["operation", "source_file"],
    stored_as_scd_type=2,
)
```

| Need | SQL | Python |
|---|---|---|
| Ignore NULLs in updates | `IGNORE NULL UPDATES` | `ignore_null_updates=True` |
| History only for some columns | `TRACK HISTORY ON * EXCEPT (email)` | `track_history_except_column_list=["email"]` |
| Tie-breaker in the order | `SEQUENCE BY STRUCT(changed_at, event_id)` | `sequence_by=F.struct(...)` |
| Full snapshots, not events | (Python only) | `dp.create_auto_cdc_from_snapshot_flow` |

```docs
create_auto_cdc_flow (Python) | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-apply-changes
create_streaming_table (Python) | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-streaming-table
```

## ⚠️ Common mistakes

- ❌ Leaving out `SEQUENCE BY` or sequencing by arrival time: a late event overwrites newer data.
- ❌ Comparing `operation = 'DELETE'` on raw data that sends `delete`. Normalize it in silver first.
- ❌ Reading the AUTO CDC target with `STREAM(...)` downstream: it has updates and deletes, so it is not append-only. Read it in a materialized view.
- ✅ Put the quality rules on the change events, before AUTO CDC. A bad key in the target is hard to remove.

## 🧭 Cheat sheet

| Clause | Meaning |
|---|---|
| `CREATE OR REFRESH STREAMING TABLE t;` | the empty target |
| `CREATE FLOW f AS AUTO CDC INTO t FROM STREAM(src)` | the flow that applies the changes |
| `KEYS (id)` / `SEQUENCE BY ts` | which row, in which order |
| `APPLY AS DELETE WHEN op = 'DELETE'` | which events delete |
| `COLUMNS * EXCEPT (op)` | columns to keep |
| `STORED AS SCD TYPE 1` / `2` | latest only / history with `__START_AT`, `__END_AT` |
