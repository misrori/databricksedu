---
title: "Demo: find and tag personal data"
summary: Find the personal data in the HR and customer tables three ways (column comments, a small pattern scanner, and Data Classification), record what you found as column tags, read the tags back from information_schema, and see how governed tags and class.* tags turn a finding into something a policy can act on.
icon: 🔍
level: Advanced
minutes: 30
group: Identify
kind: demo
tags: [Privacy, Data Classification, Tags, Governed tags, information_schema]
---
# Demo: find and tag personal data

> You inherited two tables. Grants are in place, but nobody wrote down which columns hold personal data. Before you can mask, filter or erase anything, you have to find it and record it where tools can read it.

**The one idea to remember:** a finding that lives in a spreadsheet protects nothing. Record it as a **tag on the column**, so queries, audits and ABAC policies can use it.

## 🔍 Who versus what

```viz compare
{"title": "Two different questions",
 "items": [
  {"icon": "🚪", "title": "Access control", "sub": "who may open the table", "color": "blue",
   "points": ["`GRANT SELECT ON TABLE employees`", "Works without knowing what is inside", "❌ a reader sees every column, personal or not"]},
  {"icon": "🔬", "title": "Classification", "sub": "what is inside", "color": "purple",
   "points": ["Finds emails, ids, names per column", "✅ tells you what to mask, filter, erase", "✅ must repeat as tables change"]}
 ]}
```

You need both. This demo supplies the second half on copies of two setup tables: `dp_cls_employees` and `dp_cls_customers`.

```sql run
-- Two copies to tag (the setup tables stay untouched)
CREATE OR REPLACE TABLE dp_cls_employees AS SELECT * FROM employees;
CREATE OR REPLACE TABLE dp_cls_customers AS SELECT * FROM dim_customer;
SELECT (SELECT count(*) FROM dp_cls_employees) AS employees, (SELECT count(*) FROM dp_cls_customers) AS customers;
```

Expected: **300** employees and **500** customers.

```docs
Data Classification | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-classification
```

## 📝 Clue 1: column comments

Someone documented the setup tables. Search the comments for words that hint at personal data.

```sql run
-- Columns whose comment mentions PII, confidential or quasi-identifier
SELECT table_name, column_name, data_type, comment
FROM information_schema.columns
WHERE table_schema = current_schema()
  AND table_name IN ('employees', 'dim_customer')
  AND comment RLIKE '(?i)pii|confidential|quasi'
ORDER BY table_name, ordinal_position;
```

Expected: **7** rows. `dim_customer`: `email`, `birth_year`, `postal_code`. `employees`: `full_name`, `email`, `national_id`, `salary`.

Look at what is missing: `dim_customer.customer_name` is personal data too, but its comment says only "Customer display name". Documentation helps, but it is never complete.

```docs
COLUMNS (information schema) | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/columns
```

## 🔬 Clue 2: look at the values

A tiny scanner: test every STRING column against two patterns and report the share of rows that match, like a classifier's **frequency**.

```python run
# A do-it-yourself scanner: the share of rows per column that look like an email or an SSN-style id
from pyspark.sql import functions as F

patterns = {"email": r"^[^@ ]+@[^@ ]+[.][a-z]+$", "ssn_like_id": r"^[0-9]{3}-[0-9]{2}-[0-9]{4}$"}
found = []
for t in ["dp_cls_employees", "dp_cls_customers"]:
    df = spark.table(t)
    cols = [f.name for f in df.schema if f.dataType.simpleString() == "string"]
    aggs = [F.avg(F.col(c).rlike(rx).cast("double")).alias(f"{c}|{cls}") for c in cols for cls, rx in patterns.items()]
    for key, freq in df.agg(*aggs).first().asDict().items():
        if freq:
            col, cls = key.split("|")
            found.append((t, col, cls, round(freq, 2)))
display(spark.createDataFrame(found, "table_name string, column_name string, detected string, frequency double"))
```

Expected: **3** rows, all with frequency **1.0**: `email` in both tables, and `national_id` as `ssn_like_id`. Names were not found: a regex cannot tell "Anna Novak" from "Senior". Detecting names needs a smarter classifier.

```docs
rlike operator | https://docs.databricks.com/aws/en/sql/language-manual/functions/rlike
```

## 🤖 Clue 3: Data Classification

Data Classification is the managed version of your scanner. It uses AI and patterns, runs on serverless, and keeps scanning as tables change.

```viz flow
{"title": "Data Classification on a catalog",
 "nodes": [{"icon": "⚙️", "title": "Enable", "sub": "catalog owner or MANAGE", "color": "gray"},
           {"icon": "🔄", "title": "Scan", "sub": "background, incremental", "color": "blue"},
           {"icon": "🏷️", "title": "Detect", "sub": "class.* per column", "color": "purple"},
           {"icon": "📊", "title": "Results", "sub": "system table + UI", "color": "teal"}],
 "edges": ["starts a job", "one result per column and class", "review, exclude, auto-tag"],
 "steps": [
  {"label": "Enable", "focus": [0], "note": "Catalog **Details** tab → Data Classification → **Enable**. You may limit it to some schemas. An admin step in most workspaces."},
  {"label": "Scan", "focus": [1], "note": "A background job scans the tables. New tables and columns are usually picked up within 24 hours."},
  {"label": "Detect", "focus": [2], "note": "Each finding has a class such as `class.email_address`, `class.us_ssn` or `class.name`, a confidence (`HIGH` or `LOW`) and a frequency."},
  {"label": "Review", "focus": [3], "note": "Exclude wrong detections, then turn on **automatic tagging** so the `class.*` governed tag is set on the column."}
 ]}
```

> Enabling classification and auto-tagging needs catalog privileges and `ASSIGN` on the `class.*` tags (by default only account admins have it). In this course it is display-only.

```docs
Data Classification | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-classification
Supported classification tags | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-classification-tags
```

## 📊 Reading the results

Every detection is a row in `system.data_classification.results`: catalog, schema, table, column, `class_tag`, `confidence`, `frequency` and up to five `samples`.

```sql
-- Display-only: needs SELECT on the system table (granted by an admin)
SELECT table_name, column_name, class_tag, confidence, frequency
FROM system.data_classification.results
WHERE catalog_name = current_catalog() AND schema_name = current_schema()
ORDER BY confidence, table_name, column_name;
```

How to triage:

- ✅ `HIGH`, frequency near 1: confirm it.
- ⚠️ `LOW`: read the samples first. A date such as `hired_on` can trip the birth-date class.
- ❌ Wrong? **Exclude** it in the review panel, so later scans do not tag it again.

`samples` holds real values: keep the table restricted, and never put a table-level mask on it.

```docs
Data classification system table | https://docs.databricks.com/aws/en/admin/system-tables/data-classification
```

## 🏷️ Record the findings as tags

Tags are key-value pairs on a catalog, schema, table or column. You own the copies, so you may tag them. Use two keys: what the column **is** (`dp_class`) and how to **treat** it (`dp_sensitivity`).

```sql run
-- Column tags: what it is and how sensitive it is. A table tag for the whole table.
ALTER TABLE dp_cls_employees ALTER COLUMN email       SET TAGS ('dp_class' = 'email',       'dp_sensitivity' = 'restricted');
ALTER TABLE dp_cls_employees ALTER COLUMN national_id SET TAGS ('dp_class' = 'national_id', 'dp_sensitivity' = 'restricted');
ALTER TABLE dp_cls_employees ALTER COLUMN full_name   SET TAGS ('dp_class' = 'name',        'dp_sensitivity' = 'confidential');
ALTER TABLE dp_cls_employees ALTER COLUMN salary      SET TAGS ('dp_class' = 'compensation', 'dp_sensitivity' = 'confidential');
ALTER TABLE dp_cls_employees SET TAGS ('dp_contains_pii' = 'yes');
```

`ALTER ... SET TAGS` overwrites a key, so the cell can run again. `SET TAG ON COLUMN dp_cls_employees.email dp_class = email` is the newer form; it fails if the key is already set.

```docs
Apply tags to Unity Catalog objects | https://docs.databricks.com/aws/en/database-objects/tags
SET TAG | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-set-tag
```

```sim privacy-storyboard#classify
title: Discover and classify
height: 700
caption: Scan the table, exclude a false hit, add your own tag, and watch the SET TAG log.
```

## 📋 Read the tags back

Tags are metadata, so they are queryable. This is your first piece of evidence: what is tagged, and what is not yet.

```sql run
-- Column tags and table tags of this lesson, side by side
SELECT 'column' AS level, table_name, column_name, tag_name, tag_value
FROM information_schema.column_tags
WHERE schema_name = current_schema() AND table_name LIKE 'dp_cls_%'
UNION ALL
SELECT 'table', table_name, NULL, tag_name, tag_value
FROM information_schema.table_tags
WHERE schema_name = current_schema() AND table_name LIKE 'dp_cls_%'
ORDER BY level, table_name, column_name, tag_name;
```

Expected: **8** column rows (four columns, two keys each) and **1** table row. `dp_cls_customers` has no tags yet: that is the exercise.

> Tag changes can take a moment to appear in `information_schema`. If a row is missing, run the cell again.

```docs
COLUMN_TAGS | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/column_tags
TABLE_TAGS | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/table_tags
```

## 🔒 Ordinary tags and governed tags

Your `dp_` tags are **ordinary**: anyone with `APPLY TAG` can set any value. That is fine for search, but not for security.

| | Ordinary tag | Governed tag |
|---|---|---|
| Defined by | nobody: any key works | an account admin, with a tag policy |
| Values | any string | only the allowed list |
| To assign | `APPLY TAG` on the object | also `ASSIGN` on the tag |
| ABAC policies | ❌ cannot use it | ✅ match on it |

`class.*` tags from Data Classification are **system governed tags**. Whoever may remove a governed tag can unmask a column, so `ASSIGN` is a security privilege.

```python run
# Which governed tags can you see in this account? (read-only; may need extra permissions)
from databricks.sdk import WorkspaceClient
try:
    policies = list(WorkspaceClient().tag_policies.list_tag_policies())
    print(f"{len(policies)} governed tag(s):")
    for tp in policies[:20]:
        print(f"  {tp.tag_key:30} values: {[v.name for v in (tp.values or [])][:8]}")
except Exception as e:
    print("Could not list governed tags here:", str(e).splitlines()[0][:120])
```

Any list (even empty) is fine. The access-control demo uses a governed tag if your admin made one for you.

```docs
Governed tags | https://docs.databricks.com/aws/en/admin/governed-tags/
Create and manage governed tags | https://docs.databricks.com/aws/en/admin/governed-tags/manage-governed-tags
```

## 🪜 From detection to control

A `class.*` tag says what a column **is**. A sensitivity tag says how to **treat** it. A policy acts on the second.

```viz table
{"title": "Detection → decision → control", "columns": ["column", "class tag", "sensitivity", "control"],
 "rows": [["email", "class.email_address", "?", "?"],
          ["national_id", "class.us_ssn", "?", "?"],
          ["salary", "class.compensation", "?", "?"],
          ["hired_on", "class.date_of_birth (LOW)", "?", "?"]],
 "steps": [
  {"label": "Detections", "note": "What a scan might report for `employees`. Facts, not decisions."},
  {"label": "Review", "note": "`hired_on` is a hire date, not a birth date: a false positive. Exclude it, or it would drive a mask on a harmless column.", "del": [3]},
  {"label": "Decide", "note": "Map each class to a small vocabulary: public, internal, confidential, restricted.", "upd": {"0": {"sensitivity": "restricted"}, "1": {"sensitivity": "restricted"}, "2": {"sensitivity": "confidential"}}},
  {"label": "Control", "note": "Each level implies a control. The next lessons build them.", "upd": {"0": {"control": "mask, HR sees it"}, "1": {"control": "mask; keyed hash to join"}, "2": {"control": "NULL outside HR"}}}
 ]}
```

Keep personal values out of tag keys and values: tags are widely visible metadata.

```docs
Supported classification tags | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-classification-tags
```

## Exercise 1: tag the customers from a plan

Tagging by hand does not scale. Write the plan as a table, then let a loop apply it. **Before you run it**, predict how many column rows `information_schema.column_tags` will show for `dp_cls_customers`.

```python todo
# Given: a fresh copy and a tag plan (table, column, class, sensitivity)
spark.sql("CREATE OR REPLACE TABLE dp_cls_customers AS SELECT * FROM dim_customer")
spark.sql("""CREATE OR REPLACE TABLE dp_cls_tag_plan AS SELECT * FROM VALUES
  ('dp_cls_customers', 'customer_name', 'name',        'confidential'),
  ('dp_cls_customers', 'email',         'email',       'restricted'),
  ('dp_cls_customers', 'birth_year',    'birth_year',  'quasi'),
  ('dp_cls_customers', 'postal_code',   'postal_code', 'quasi')
  AS plan(table_name, column_name, class, sensitivity)""")

# TODO 1: loop over dp_cls_tag_plan and run ALTER TABLE ... ALTER COLUMN ... SET TAGS for each row
# TODO 2: query information_schema.column_tags for dp_cls_customers
```

```python solution
for r in spark.table("dp_cls_tag_plan").collect():
    spark.sql(f"""ALTER TABLE `{r.table_name}` ALTER COLUMN `{r.column_name}`
                  SET TAGS ('dp_class' = '{r['class']}', 'dp_sensitivity' = '{r.sensitivity}')""")

display(spark.sql("""
  SELECT column_name, tag_name, tag_value FROM information_schema.column_tags
  WHERE schema_name = current_schema() AND table_name = 'dp_cls_customers'
  ORDER BY column_name, tag_name"""))
# 8 rows: 4 columns x 2 keys. region and segment stay untagged: analytical columns.
# Clean up when you are done:
# spark.sql("DROP TABLE dp_cls_tag_plan"); spark.sql("DROP TABLE dp_cls_customers"); spark.sql("DROP TABLE dp_cls_employees")
```

## ⚠️ Common mistakes

- ❌ Trusting column comments or names alone. `customer_name` had no PII comment.
- ❌ Acting on a `LOW` detection without reading the samples. Exclude false positives so they do not drive controls.
- ❌ Expecting an ordinary tag to protect anything. Only governed tags can drive ABAC policies.
- ❌ Writing the sensitive value into a tag (`'owner' = 'anna.novak1@example.com'`). Tags are broadly visible.
- ✅ Tag what a column is and how to treat it, then read the tags back as evidence.

## 🧭 Cheat sheet

| Task | How |
|---|---|
| Tag a column (re-runnable) | `ALTER TABLE t ALTER COLUMN c SET TAGS ('k' = 'v')` |
| Tag a table | `ALTER TABLE t SET TAGS ('k' = 'v')` |
| Remove a tag | `ALTER TABLE t ALTER COLUMN c UNSET TAGS ('k')` |
| Read tags | `information_schema.column_tags`, `table_tags` |
| Managed discovery | Data Classification → `class.*` tags, `system.data_classification.results` |
| Tags a policy can use | governed tags only (`ASSIGN` to set them) |
