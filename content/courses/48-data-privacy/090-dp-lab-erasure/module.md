---
title: "Lab: fulfil and verify an erasure request"
summary: A customer asks to be erased. Log the request in a register, find every table that holds them (including an export nobody mentioned), delete in the source, propagate with the change feed, rebuild the gold numbers, purge with REORG, and close the request with evidence. Predict each result before you run it.
icon: 🗂️
level: Advanced
minutes: 35
group: Manage
kind: lab
tags: [Data privacy, Lab, Right to erasure, Change Data Feed, REORG, Evidence]
---
# Lab: fulfil and verify an erasure request

> Request **DSR-2026-0731** arrived today: the customer behind the pseudonymous key **SUBJ-9F3C7A** wants all their data erased. The privacy team needs it done within a month, idempotent, and provable. You are the engineer on duty.

**The one idea to remember:** work from the **register**, never from memory. Resolve the key, find every copy, delete, propagate, purge, and write each step back to the register, so a re-run changes nothing and an auditor can follow it.

## 🗂️ The scenario

```viz flow
{"title": "The estate you work on (all prefixed dp_dsr_)",
 "nodes": [{"icon": "📋", "title": "requests · subject_lookup", "sub": "register and key lookup", "color": "gray"},
           {"icon": "🥉", "title": "customers · orders", "sub": "bronze, change feed on customers", "color": "bronze"},
           {"icon": "🥈", "title": "customer_orders", "sub": "silver, with email", "color": "silver"},
           {"icon": "📤", "title": "marketing_export", "sub": "a copy nobody told you about", "color": "red"},
           {"icon": "🏆", "title": "region_sales", "sub": "gold, no identifiers", "color": "gold"}],
 "steps": [{"label": "Register", "focus": [0], "note": "Task 1: log the request. Only the pseudonymous key goes in, never the email."},
           {"label": "Find", "focus": [0, 1, 2, 3], "note": "Task 2: resolve the key to a customer id and list every table with a `customer_id` or `email` column."},
           {"label": "Delete, propagate", "focus": [1, 2, 3, 4], "note": "Tasks 3 and 4: delete in bronze, push the delete to silver and the export, rebuild gold."},
           {"label": "Purge, close", "focus": [0, 1, 2, 3], "note": "Tasks 5 to 7: time travel, REORG, then close the request with evidence."}]}
```

## 🧪 Setup: build the estate

Run this once. It drops and creates every `dp_dsr_` table, so each history starts at **version 0**.

```sql run
-- The lab estate: bronze with deletion vectors (+ change feed on customers), silver, an export, gold, register, lookup
DROP TABLE IF EXISTS dp_dsr_customers;
CREATE TABLE dp_dsr_customers
  TBLPROPERTIES ('delta.enableDeletionVectors' = 'true', 'delta.enableChangeDataFeed' = 'true')
AS SELECT * FROM dim_customer;

DROP TABLE IF EXISTS dp_dsr_orders;
CREATE TABLE dp_dsr_orders TBLPROPERTIES ('delta.enableDeletionVectors' = 'true') AS SELECT * FROM fact_orders;

DROP TABLE IF EXISTS dp_dsr_customer_orders;
CREATE TABLE dp_dsr_customer_orders TBLPROPERTIES ('delta.enableDeletionVectors' = 'true') AS
SELECT o.order_id, o.order_date, o.status, o.quantity, o.discount, p.unit_price,
       c.customer_id, c.customer_name, c.email, c.region
FROM dp_dsr_orders o JOIN dp_dsr_customers c USING (customer_id) JOIN dim_product p USING (product_id);

DROP TABLE IF EXISTS dp_dsr_marketing_export;
CREATE TABLE dp_dsr_marketing_export TBLPROPERTIES ('delta.enableDeletionVectors' = 'true') AS
SELECT customer_id, email, segment FROM dp_dsr_customers WHERE segment IN ('SMB', 'Consumer');

CREATE OR REPLACE TABLE dp_dsr_region_sales AS
SELECT region, count(DISTINCT customer_id) AS customers, count(*) AS completed_orders
FROM dp_dsr_customer_orders WHERE status = 'COMPLETED' GROUP BY region;

CREATE OR REPLACE TABLE dp_dsr_subject_lookup AS SELECT 'SUBJ-9F3C7A' AS subject_key, CAST(137 AS BIGINT) AS customer_id;

CREATE OR REPLACE TABLE dp_dsr_requests (request_id STRING, subject_key STRING, request_type STRING, status STRING,
  received_on DATE, due_on DATE, purge_after DATE, evidence_ref STRING, updated_at TIMESTAMP);
```

In a real estate the lookup would sit in a restricted schema. The course setup tables (`dim_customer`, `fact_orders`) stay untouched on purpose: in production they would be in scope too.

## 🧩 Task 1: log the request

Insert the request with a `MERGE` keyed on `request_id`, status `received`, received today, due in one month. Run your cell **twice**: how many rows should the register have?

```viz table
{"title": "dp_dsr_requests: one row, many statuses", "columns": ["request_id", "subject_key", "status", "evidence_ref"],
 "rows": [["DSR-2026-0731", "SUBJ-9F3C7A", "received", null]],
 "steps": [
  {"label": "Task 1", "note": "Logged. No email, no name, no customer id: only the pseudonymous key."},
  {"label": "Task 4", "note": "Deleted and propagated: the current state is clean.", "upd": {"0": {"status": "deleted"}}},
  {"label": "Task 7", "note": "REORG done, VACUUM due after the retention window. Evidence points at the table histories.", "upd": {"0": {"status": "purge_scheduled", "evidence_ref": "DESCRIBE HISTORY dp_dsr_*"}}},
  {"label": "After VACUUM", "note": "Only when old versions cannot be read any more is the request complete.", "upd": {"0": {"status": "completed"}}, "hl": [0]}
 ]}
```

```sql todo
-- TODO: MERGE INTO dp_dsr_requests a row for DSR-2026-0731 / SUBJ-9F3C7A / 'erasure' / 'received',
--       received_on = current_date(), due_on = one month later, updated_at = now. Insert only when not matched.
-- Then: SELECT * FROM dp_dsr_requests;
```

```sql solution
MERGE INTO dp_dsr_requests t
USING (SELECT 'DSR-2026-0731' AS request_id, 'SUBJ-9F3C7A' AS subject_key) s
ON t.request_id = s.request_id
WHEN NOT MATCHED THEN INSERT (request_id, subject_key, request_type, status, received_on, due_on, updated_at)
  VALUES (s.request_id, s.subject_key, 'erasure', 'received', current_date(), add_months(current_date(), 1),
          current_timestamp());

SELECT * FROM dp_dsr_requests;
-- One row, however often you run it: WHEN NOT MATCHED does nothing the second time.
```

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
```

## 🧩 Task 2: find every copy

Resolve the key in the lookup. Then list every `dp_dsr_` table with a `customer_id` or `email` column from `information_schema.columns`, and count the subject's rows in each. **Predict** first: how many tables hold them?

```sql todo
-- TODO 1: the customer_id behind SUBJ-9F3C7A
-- TODO 2: dp_dsr_ tables with a customer_id or email column (information_schema.columns, current schema)
-- TODO 3: the subject's row count in customers, orders, customer_orders and marketing_export
```

```sql solution
SELECT customer_id FROM dp_dsr_subject_lookup WHERE subject_key = 'SUBJ-9F3C7A';

SELECT table_name, collect_list(column_name) AS personal_columns
FROM information_schema.columns
WHERE table_schema = current_schema() AND table_name LIKE 'dp_dsr_%'
  AND column_name IN ('customer_id', 'email', 'customer_name')
GROUP BY table_name ORDER BY table_name;

WITH s AS (SELECT customer_id FROM dp_dsr_subject_lookup WHERE subject_key = 'SUBJ-9F3C7A')
SELECT 'customers' AS t, count(*) AS n FROM dp_dsr_customers WHERE customer_id IN (SELECT customer_id FROM s)
UNION ALL SELECT 'orders', count(*) FROM dp_dsr_orders WHERE customer_id IN (SELECT customer_id FROM s)
UNION ALL SELECT 'customer_orders', count(*) FROM dp_dsr_customer_orders WHERE customer_id IN (SELECT customer_id FROM s)
UNION ALL SELECT 'marketing_export', count(*) FROM dp_dsr_marketing_export WHERE customer_id IN (SELECT customer_id FROM s);
-- customer 137; five tables have such columns (the lookup too); counts 1, 116, 116, 1.
-- region_sales has none, but its North America numbers include the customer.
```

With system table access, column lineage of `dp_dsr_customers.email` (lesson 080) finds the export without guessing column names.

```docs
information_schema.columns | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/columns
```

## 🧩 Task 3: delete in the source

Delete the subject from both bronze tables **through the lookup**, so the raw id never appears in your code. Then run the same cell again: what does the second run report?

```sql todo
-- TODO: DELETE from dp_dsr_customers and dp_dsr_orders where customer_id is the one behind SUBJ-9F3C7A
```

```sql solution
DELETE FROM dp_dsr_customers
WHERE customer_id IN (SELECT customer_id FROM dp_dsr_subject_lookup WHERE subject_key = 'SUBJ-9F3C7A');

DELETE FROM dp_dsr_orders
WHERE customer_id IN (SELECT customer_id FROM dp_dsr_subject_lookup WHERE subject_key = 'SUBJ-9F3C7A');
-- First run: 1 and 116 rows deleted. Second run: 0 and 0, a no-op, not an error.
```

```docs
DELETE FROM | https://docs.databricks.com/aws/en/sql/language-manual/delta-delete-from
```

## 🧩 Task 4: propagate and rebuild gold

Read the deleted keys from the change feed of `dp_dsr_customers` (from version 1), remove them from the silver table and the export with `MERGE`, rebuild `dp_dsr_region_sales`, and mark the request `deleted`. **Predict** North America first: it had **166** customers and **17,720** completed orders, and the subject had **104** completed orders.

```sql todo
-- TODO 1: MERGE ... WHEN MATCHED THEN DELETE into dp_dsr_customer_orders, using table_changes('dp_dsr_customers', 1)
-- TODO 2: the same for dp_dsr_marketing_export
-- TODO 3: rebuild dp_dsr_region_sales (same query as the setup) and show North America
-- TODO 4: set status = 'deleted' in the register
```

```sql solution
MERGE INTO dp_dsr_customer_orders t
USING (SELECT DISTINCT customer_id FROM table_changes('dp_dsr_customers', 1) WHERE _change_type = 'delete') d
ON t.customer_id = d.customer_id WHEN MATCHED THEN DELETE;

MERGE INTO dp_dsr_marketing_export t
USING (SELECT DISTINCT customer_id FROM table_changes('dp_dsr_customers', 1) WHERE _change_type = 'delete') d
ON t.customer_id = d.customer_id WHEN MATCHED THEN DELETE;

CREATE OR REPLACE TABLE dp_dsr_region_sales AS
SELECT region, count(DISTINCT customer_id) AS customers, count(*) AS completed_orders
FROM dp_dsr_customer_orders WHERE status = 'COMPLETED' GROUP BY region;
SELECT * FROM dp_dsr_region_sales WHERE region = 'North America';   -- 165 customers, 17,616 orders

UPDATE dp_dsr_requests SET status = 'deleted', updated_at = current_timestamp()
WHERE request_id = 'DSR-2026-0731';
```

```docs
table_changes function | https://docs.databricks.com/aws/en/sql/language-manual/functions/table_changes
Change Data Feed | https://docs.databricks.com/aws/en/delta/delta-change-data-feed
```

## 🧩 Task 5: is the customer really gone?

Every current count is 0 now. Write one query that still finds the subject in `dp_dsr_customers`, then explain in a comment why, and which two commands fix it.

```sql todo
-- TODO: find the subject in dp_dsr_customers although it was deleted
-- TODO: explain in a comment
```

```sql solution
SELECT customer_id, customer_name, email FROM dp_dsr_customers VERSION AS OF 0
WHERE customer_id IN (SELECT customer_id FROM dp_dsr_subject_lookup WHERE subject_key = 'SUBJ-9F3C7A');
-- One row. The DELETE wrote a deletion vector: the data file still holds the row, and version 0 still points
-- at it. REORG TABLE ... APPLY (PURGE) rewrites the files; VACUUM deletes the old ones after the retention window.
```

> 🎯 **Exam tip:** `DELETE` proves the **current** state. "Physically removed" needs `REORG TABLE ... APPLY (PURGE)` (for deletion vectors) **and** `VACUUM` once the old files are older than `delta.deletedFileRetentionDuration`.

```docs
Deletion vectors | https://docs.databricks.com/aws/en/delta/deletion-vectors
```

## 🧩 Task 6: purge what you can today

Run `REORG ... APPLY (PURGE)` on the four tables that held the subject, then `VACUUM ... DRY RUN` on `dp_dsr_customers`. **Predict** the dry run before you look.

```sql todo
-- TODO 1: REORG TABLE ... APPLY (PURGE) on customers, orders, customer_orders, marketing_export
-- TODO 2: VACUUM dp_dsr_customers DRY RUN
```

```sql solution
REORG TABLE dp_dsr_customers APPLY (PURGE);
REORG TABLE dp_dsr_orders APPLY (PURGE);
REORG TABLE dp_dsr_customer_orders APPLY (PURGE);
REORG TABLE dp_dsr_marketing_export APPLY (PURGE);

VACUUM dp_dsr_customers DRY RUN;
-- Empty: the old files are only minutes old, and VACUUM keeps files for 7 days by default.
-- VERSION AS OF 0 still works until a VACUUM after that window. Do not lower the retention on real tables.
```

```docs
REORG TABLE | https://docs.databricks.com/aws/en/sql/language-manual/delta-reorg-table
VACUUM | https://docs.databricks.com/aws/en/sql/language-manual/delta-vacuum
```

## 🧩 Task 7: verify and close with evidence

Check that the subject has **0** rows in every table, then set the register to `purge_scheduled` with `purge_after` in 7 days and an `evidence_ref`. Finally answer: when may the status become `completed`, and what happens to the lookup row?

```viz timeline
{"title": "DSR-2026-0731",
 "items": [{"label": "Day 0", "title": "received", "color": "navy", "note": "Logged in the register with the pseudonymous key."},
           {"label": "Day 0", "title": "deleted", "color": "red", "note": "DELETE in bronze, MERGE downstream, gold rebuilt. Current state clean."},
           {"label": "Day 0", "title": "purge_scheduled", "color": "purple", "note": "REORG done. Old files wait for the 7-day window."},
           {"label": "Day 7+", "title": "VACUUM", "color": "amber", "note": "Old files deleted. VERSION AS OF 0 fails now: check it."},
           {"label": "≤ 1 month", "title": "completed", "color": "green", "note": "Evidence filed, lookup row deleted, the customer told."}]}
```

```sql todo
-- TODO 1: one query, the subject's rows in customers, orders, customer_orders, marketing_export (expect 0, 0, 0, 0)
-- TODO 2: UPDATE dp_dsr_requests: status 'purge_scheduled', purge_after = today + 7, evidence_ref, updated_at
-- TODO 3: in a comment, when does it become 'completed'? What about dp_dsr_subject_lookup?
```

```sql solution
WITH s AS (SELECT customer_id FROM dp_dsr_subject_lookup WHERE subject_key = 'SUBJ-9F3C7A')
SELECT (SELECT count(*) FROM dp_dsr_customers WHERE customer_id IN (SELECT customer_id FROM s))
     + (SELECT count(*) FROM dp_dsr_orders WHERE customer_id IN (SELECT customer_id FROM s))
     + (SELECT count(*) FROM dp_dsr_customer_orders WHERE customer_id IN (SELECT customer_id FROM s))
     + (SELECT count(*) FROM dp_dsr_marketing_export WHERE customer_id IN (SELECT customer_id FROM s)) AS subject_rows_left;  -- 0

UPDATE dp_dsr_requests
SET status = 'purge_scheduled', purge_after = date_add(current_date(), 7),
    evidence_ref = 'DESCRIBE HISTORY of dp_dsr_customers, _orders, _customer_orders, _marketing_export: DELETE/MERGE, REORG',
    updated_at = current_timestamp()
WHERE request_id = 'DSR-2026-0731';
SELECT * FROM dp_dsr_requests;
-- 'completed' only after VACUUM has run past purge_after and VERSION AS OF 0 fails on every table.
-- The lookup row maps the key to the person: delete it when the request is completed.
-- Clean-up when you are done:
-- DROP TABLE dp_dsr_customers; DROP TABLE dp_dsr_orders; DROP TABLE dp_dsr_customer_orders;
-- DROP TABLE dp_dsr_marketing_export; DROP TABLE dp_dsr_region_sales; DROP TABLE dp_dsr_subject_lookup; DROP TABLE dp_dsr_requests;
```

## ⚠️ Common mistakes

- ❌ Typing the raw id or email into code, the register or a commit message. Go through the lookup.
- ❌ Forgetting the export: find copies by columns and lineage, not from the architecture diagram.
- ❌ Leaving the gold table as it was. It holds no identifier, but its numbers still count the person.
- ❌ Marking the request `completed` after the `DELETE`, while time travel still returns the row.
