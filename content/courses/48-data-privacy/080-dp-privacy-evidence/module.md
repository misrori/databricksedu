---
title: "Demo: privacy evidence with tags, lineage and audit logs"
summary: Answer an auditor's four questions with data instead of screenshots. Read column tags from information_schema, follow the email column through table and column lineage, find who read a table in system.access.audit, and assemble an evidence record for an erasure from the table history. System table queries are guarded, so they explain what is missing when you have no access.
icon: 🧾
level: Advanced
minutes: 25
group: Verify
kind: demo
tags: [Data privacy, Audit, Lineage, System tables, information_schema, Evidence]
---
# Demo: privacy evidence with tags, lineage and audit logs

> The auditor does not want to hear "we have controls". They ask: which columns are personal data, where did they flow, who read them, and can you show that customer 42 was really erased? Databricks already recorded most of the answers. You need to know where.

**The one idea to remember:** each question has one source. **Tags** say what exists (`information_schema`), **lineage** says where it went (`system.access.table_lineage`, `column_lineage`), the **audit log** says who touched it (`system.access.audit`), and **table history** says what changed (`DESCRIBE HISTORY`).

## ❓ Five sources, five questions

```viz layers
{"layers": [
  {"icon": "🏷️", "title": "information_schema.column_tags", "sub": "What personal data exists?", "color": "purple", "items": ["per catalog", "readable for objects you can see"]},
  {"icon": "🧭", "title": "system.access.table_lineage · column_lineage", "sub": "Where did it flow?", "color": "blue", "items": ["captured for work run through Unity Catalog"]},
  {"icon": "🕵️", "title": "system.access.audit", "sub": "Who accessed it, when, allowed or denied?", "color": "red", "items": ["one row per audited action"]},
  {"icon": "🔍", "title": "system.query.history", "sub": "Which statement ran?", "color": "teal", "items": ["text redacted for most readers"]},
  {"icon": "📜", "title": "DESCRIBE HISTORY", "sub": "What changed in the table?", "color": "green", "items": ["DELETE, MERGE, REORG, VACUUM, with user and time"]}
 ]}
```

The first and last you can read as the owner of your schema. The three `system` tables need grants from an admin, so their cells below are guarded.

```docs
System tables reference | https://docs.databricks.com/aws/en/admin/system-tables/
```

## 🧪 Build something to prove

A copy of the customers with four tagged columns, a contact list that copies `email`, and a regional count that copies nothing personal.

```sql run
-- A tagged source table and two downstream tables, so there is lineage to find
CREATE OR REPLACE TABLE dp_ev_customers AS SELECT * FROM dim_customer;
ALTER TABLE dp_ev_customers ALTER COLUMN customer_name SET TAGS ('dp_ev_pii' = 'direct');
ALTER TABLE dp_ev_customers ALTER COLUMN email         SET TAGS ('dp_ev_pii' = 'direct');
ALTER TABLE dp_ev_customers ALTER COLUMN birth_year    SET TAGS ('dp_ev_pii' = 'quasi');
ALTER TABLE dp_ev_customers ALTER COLUMN postal_code   SET TAGS ('dp_ev_pii' = 'quasi');

CREATE OR REPLACE TABLE dp_ev_contacts AS
SELECT customer_id, email, region FROM dp_ev_customers WHERE segment = 'Consumer';

CREATE OR REPLACE TABLE dp_ev_region_counts AS
SELECT region, segment, count(*) AS customers FROM dp_ev_customers GROUP BY region, segment;
```

Tags are copied by nobody: `dp_ev_contacts.email` is untagged, although it holds the same values. Lineage is how you find such copies.

```docs
Apply tags to Unity Catalog securable objects | https://docs.databricks.com/aws/en/database-objects/tags
```

## 🏷️ What exists: the tags

```sql run
-- Every tagged column in this schema, from information_schema
SELECT table_name, column_name, tag_name, tag_value
FROM information_schema.column_tags
WHERE schema_name = current_schema() AND tag_name = 'dp_ev_pii'
ORDER BY tag_value, column_name;
```

Expected: **4** rows on `dp_ev_customers`: `customer_name` and `email` as `direct`, `birth_year` and `postal_code` as `quasi`. This is the current state: it proves the columns are labelled **now**. If an admin runs Data Classification, its results (`system.data_classification.results`) are evidence of what was **detected**.

```docs
information_schema.column_tags | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/column_tags
Data Classification | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-classification
```

## 🧭 Where did the email go?

Unity Catalog recorded both `CREATE TABLE ... AS SELECT` statements as lineage, down to the column. Step through what the lineage tables will say.

```viz flow
{"title": "Column lineage from dp_ev_customers",
 "nodes": [{"icon": "🥉", "title": "dp_ev_customers", "sub": "email, customer_name (tagged)", "color": "bronze"},
           {"icon": "📇", "title": "dp_ev_contacts", "sub": "customer_id, email, region", "color": "red"},
           {"icon": "📊", "title": "dp_ev_region_counts", "sub": "region, segment, customers", "color": "green"}],
 "edges": ["email → email", "region, segment → region, segment"],
 "steps": [{"label": "Table lineage", "focus": [0, 1, 2], "note": "`table_lineage` has a row for each target: both downstream tables read `dp_ev_customers`."},
           {"label": "email", "focus": [0, 1], "note": "`column_lineage` shows `email` reaching `dp_ev_contacts.email`. That table is in scope for every erasure request, and needs a tag."},
           {"label": "No identifier", "focus": [2], "note": "No personal column reaches the counts table. It is still recomputed after an erasure, because its numbers include the person."}]}
```

```docs
Data lineage in Unity Catalog | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage
```

```sim privacy-storyboard#evidence
title: Evidence from system tables
height: 700
caption: Ask the four questions and read the SQL behind each answer.
```

## 🔎 Query the lineage tables

```python run
# Downstream tables and columns of dp_ev_customers (guarded: needs SELECT on system.access)
cat, sch = spark.sql("SELECT current_catalog(), current_schema()").first()
src = f"{cat}.{sch}.dp_ev_customers"
try:
    display(spark.sql(f"""
        SELECT DISTINCT target_table_full_name, entity_type, created_by
        FROM system.access.table_lineage
        WHERE source_table_full_name = '{src}' AND target_table_full_name IS NOT NULL
          AND event_date >= date_sub(current_date(), 1)"""))
    display(spark.sql(f"""
        SELECT DISTINCT source_column_name, target_table_full_name, target_column_name
        FROM system.access.column_lineage
        WHERE source_table_full_name = '{src}' AND source_column_name IN ('email', 'customer_name')
          AND event_date >= date_sub(current_date(), 1)"""))
except Exception as e:
    print("No access to system.access lineage tables. Open dp_ev_customers in Catalog Explorer → Lineage instead.")
    print("Detail:", str(e).splitlines()[0][:200])
```

Expected (once the events arrive, which can take a few minutes): two target tables; for the columns, `email` → `dp_ev_contacts.email` only. Lineage is kept for **395 days** by default.

```docs
Lineage system tables | https://docs.databricks.com/aws/en/admin/system-tables/lineage
```

## 🕵️ Who touched the table?

Every time Unity Catalog hands out a credential to read or write a table, the audit log records `generateTemporaryTableCredential`, with the table and the operation in `request_params`.

```viz table
{"title": "system.access.audit (simplified)", "columns": ["actor", "action_name", "table / operation", "status"],
 "rows": [["you@example.com", "generateTemporaryTableCredential", "dp_ev_customers · READ", 200],
          ["you@example.com", "getTable", "dp_ev_customers", 200],
          ["etl-sp", "generateTemporaryTableCredential", "dp_ev_customers · READ_WRITE", 200],
          ["bob@example.com", "getTable", "dp_ev_customers", 403],
          ["you@example.com", "generateTemporaryTableCredential", "dim_product · READ", 200]],
 "steps": [
  {"label": "All rows", "note": "One row per action: `user_identity.email`, `action_name`, `request_params` (a map), `response.status_code`, `event_time`."},
  {"label": "This table", "note": "Filter on `request_params['table_full_name']` (credentials) or `request_params['full_name_arg']` (metadata reads like `getTable`).", "hide": [4]},
  {"label": "Reads and writes", "note": "The credential rows say who read (`READ`) or wrote (`READ_WRITE`) the data, and when.", "hl": [0, 2]},
  {"label": "Denied", "note": "A **403** means someone tried and was refused. Worth an alert on a table full of personal data.", "hl": [3]}
 ]}
```

Audit says **who asked for** a table, not which rows they saw. A row filter or mask decided that.

```docs
Audit log system table | https://docs.databricks.com/aws/en/admin/system-tables/audit-logs
Audit log events (Unity Catalog) | https://docs.databricks.com/aws/en/admin/account-settings/audit-logs
```

## 🔐 Query the audit log

```python run
# Who got a credential for dp_ev_customers in the last day? (guarded: needs SELECT on system.access.audit)
cat, sch = spark.sql("SELECT current_catalog(), current_schema()").first()
try:
    display(spark.sql(f"""
        SELECT event_time, user_identity.email AS actor, action_name,
               request_params['operation'] AS operation, response.status_code AS status
        FROM system.access.audit
        WHERE event_date >= date_sub(current_date(), 1)
          AND service_name = 'unityCatalog'
          AND action_name = 'generateTemporaryTableCredential'
          AND request_params['table_full_name'] = '{cat}.{sch}.dp_ev_customers'
        ORDER BY event_time DESC LIMIT 20"""))
except Exception as e:
    print("No access to system.access.audit. An admin must grant USE SCHEMA and SELECT on system.access.")
    print("Detail:", str(e).splitlines()[0][:200])
```

Expected with access: your user, `READ_WRITE` for the writes and `READ` for the queries. Filter on `event_date`, the partition column. The statement itself is in `system.query.history`, but its `statement_text` shows `<REDACTED>` unless you are an account admin or in the `databricks_pii_access` group.

```docs
Query history system table | https://docs.databricks.com/aws/en/admin/system-tables/query-history
```

## 🧾 Was customer 42 erased? An evidence record

Erase customer 42 from this small estate, then build one record an auditor can file: what was in scope, what remains, and which commits did it.

```python run
# Erase customer 42, then assemble the evidence from tags, current state and table history
for t in ["dp_ev_customers", "dp_ev_contacts"]:
    spark.sql(f"DELETE FROM {t} WHERE customer_id = 42")
spark.sql("CREATE OR REPLACE TABLE dp_ev_region_counts AS "
          "SELECT region, segment, count(*) AS customers FROM dp_ev_customers GROUP BY region, segment")

tagged = [r.column_name for r in spark.sql("""SELECT column_name FROM information_schema.column_tags
          WHERE schema_name = current_schema() AND table_name = 'dp_ev_customers' AND tag_name = 'dp_ev_pii'""").collect()]
remaining = {t: spark.sql(f"SELECT count(*) FROM {t} WHERE customer_id = 42").first()[0]
             for t in ["dp_ev_customers", "dp_ev_contacts"]}
deletes = spark.sql("DESCRIBE HISTORY dp_ev_customers").where("operation = 'DELETE'") \
               .selectExpr("version", "timestamp", "userName").orderBy("version").collect()
print("request: DSR-0042 | tagged columns in scope:", sorted(tagged))
print("rows remaining for the subject:", remaining)
print("delete commits on dp_ev_customers:", [(d.version, str(d.timestamp), d.userName) for d in deletes])
```

Expected: 4 tagged columns, **0** rows in both tables, and one `DELETE` commit per run with your user. Still missing for a full record: the `REORG` and `VACUUM` of lesson 070.

```docs
Work with table history | https://docs.databricks.com/aws/en/delta/history
```

## 🛡️ The evidence is personal data too

Audit rows hold emails and IP addresses; query text can hold literal names. Grant `system.access` to a small group, not to every analyst. Retention is **395 days** by default; an account admin can set 30 to 3,650 days. Keep evidence records pseudonymous: store `DSR-0042`, not the email.

```sql
-- Display-only: run by a metastore admin
GRANT USE CATALOG ON CATALOG system TO `dp_privacy_auditors`;
GRANT USE SCHEMA, SELECT ON SCHEMA system.access TO `dp_privacy_auditors`;
```

```docs
Manage access to system tables | https://docs.databricks.com/aws/en/admin/system-tables/
```

## ⚠️ Common mistakes

- ❌ Screenshots as evidence. A query anyone can re-run is evidence; a picture is a claim.
- ❌ Expecting tags to follow the data: copies like `dp_ev_contacts.email` are untagged until you tag them.
- ❌ Reading the audit log as "who saw which rows": it records table access.
- ❌ Filtering the audit log on `event_time` only: use `event_date`, the partition column.
- ❌ Writing the subject's email into the evidence table.

## 🧭 Cheat sheet

| Question | Source | Filter on |
|---|---|---|
| What personal data exists? | `information_schema.column_tags` | `tag_name`, `schema_name` |
| Where did a column go? | `system.access.column_lineage` | `source_table_full_name`, `source_column_name` |
| Who read or wrote a table? | `system.access.audit` | `action_name = 'generateTemporaryTableCredential'`, `request_params['table_full_name']` |
| Which statement ran? | `system.query.history` | `statement_id`, `executed_by` |
| Was the person deleted and purged? | `count(*)` and `DESCRIBE HISTORY` | `operation IN ('DELETE', 'MERGE', 'VACUUM END')` |

```sql
-- Clean-up (optional)
-- DROP TABLE dp_ev_customers; DROP TABLE dp_ev_contacts; DROP TABLE dp_ev_region_counts;
```
