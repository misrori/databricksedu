---
title: "Lab: protect the customer table"
summary: Do the whole protect cycle yourself on a copy of dim_customer. Find the direct and quasi-identifiers, tag them, mask emails and names, generalize birth year and postal code until nobody is unique, limit the rows to one region, and prove the result with a check cell, including one surprise about uniqueness after filtering.
icon: 🛡️
level: Advanced
minutes: 35
group: Protect
kind: lab
tags: [Privacy, Lab, Column masks, Row filters, Tags, Quasi-identifiers]
---
# Lab: protect the customer table

> Marketing wants customer data for an EMEA campaign analysis: segments, regions, age bands, rough location. They must not see who the customers are, and nobody should be able to single a customer out. The CRM admins (`dp_crm_admins`) still need the full table.

**The one idea to remember:** masking names and emails is half the job. Until the **quasi-identifiers** are generalized, every customer is still unique, and uniqueness must be checked again after **every** change, filters included.

## 🗂️ The scenario

You work on `dp_lab_customers`, a copy of `dim_customer` (500 customers). You are not in `dp_crm_admins`, so you see what marketing will see.

```viz flow
{"title": "What you build on dp_lab_customers",
 "nodes": [{"icon": "🔍", "title": "Discover", "sub": "Task 1", "color": "blue"},
           {"icon": "🏷️", "title": "Tag", "sub": "Task 2", "color": "teal"},
           {"icon": "🎭", "title": "Mask + generalize", "sub": "Tasks 3 and 4", "color": "purple"},
           {"icon": "🚦", "title": "Filter rows", "sub": "Task 5", "color": "amber"},
           {"icon": "🧾", "title": "Prove it", "sub": "Task 6", "color": "green"}],
 "edges": ["findings", "tags guide the masks", "same reader, fewer rows", "check cell"],
 "steps": [
  {"label": "Find", "focus": [0], "note": "Which columns name a person, which ones single a person out in combination?"},
  {"label": "Record", "focus": [1], "note": "Tag each finding, so the decision is visible in the catalog."},
  {"label": "Protect", "focus": [2, 3], "note": "Masks for direct identifiers, generalizing masks for quasi-identifiers, a row filter for the region."},
  {"label": "Verify", "focus": [4], "note": "A check cell reads the metadata and the data as you see it."}
 ]}
```

```sql run
-- Your copy. DROP first: CREATE OR REPLACE TABLE would keep masks from an earlier attempt.
DROP TABLE IF EXISTS dp_lab_customers;
CREATE TABLE dp_lab_customers AS SELECT * FROM dim_customer;
SELECT * FROM dp_lab_customers ORDER BY customer_id LIMIT 5;
```

Expected: 5 rows such as `1, Customer 0001, North America, Enterprise, customer0001@example.com, 1967, 5012`.

```docs
Row filters and column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/
```

## 🔍 Task 1: discover

List the columns, then measure how many customers are **unique** on `birth_year` and `postal_code` together. Decide which columns are direct identifiers and which are quasi-identifiers.

```sql todo
-- TODO 1: list column_name and data_type of dp_lab_customers from information_schema.columns
-- TODO 2: count groups, the smallest group and the unique customers on (birth_year, postal_code)
```

```sql solution
SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = current_schema() AND table_name = 'dp_lab_customers' ORDER BY ordinal_position;

WITH g AS (SELECT birth_year, postal_code, count(*) AS n FROM dp_lab_customers GROUP BY ALL)
SELECT count(*) AS groups, min(n) AS smallest_group, count_if(n = 1) AS unique_customers FROM g;
-- 500 groups, smallest 1, 500 unique: every customer is alone.
-- Direct: customer_name, email. Quasi: birth_year, postal_code. Analytical: region, segment.
```

```docs
COLUMNS (information schema) | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/columns
```

## 🏷️ Task 2: tag the findings

Tag the four personal columns with the key `dp_lab_pii`: value `direct` for the direct identifiers, `quasi` for the quasi-identifiers. Then run the check cell.

```sql todo
-- TODO: four ALTER TABLE dp_lab_customers ALTER COLUMN ... SET TAGS ('dp_lab_pii' = '...') statements
```

```sql solution
ALTER TABLE dp_lab_customers ALTER COLUMN customer_name SET TAGS ('dp_lab_pii' = 'direct');
ALTER TABLE dp_lab_customers ALTER COLUMN email         SET TAGS ('dp_lab_pii' = 'direct');
ALTER TABLE dp_lab_customers ALTER COLUMN birth_year    SET TAGS ('dp_lab_pii' = 'quasi');
ALTER TABLE dp_lab_customers ALTER COLUMN postal_code   SET TAGS ('dp_lab_pii' = 'quasi');
```

```python run
# Check Task 2: the four expected column tags
expected = {("customer_name", "direct"), ("email", "direct"), ("birth_year", "quasi"), ("postal_code", "quasi")}
got = {(r.column_name, r.tag_value) for r in spark.sql("""
    SELECT column_name, tag_value FROM information_schema.column_tags
    WHERE schema_name = current_schema() AND table_name = 'dp_lab_customers' AND tag_name = 'dp_lab_pii'""").collect()}
print("✅ all four columns tagged" if got == expected else f"❌ missing {sorted(expected - got)}, unexpected {sorted(got - expected)}")
```

```docs
Apply tags to Unity Catalog objects | https://docs.databricks.com/aws/en/database-objects/tags
COLUMN_TAGS | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/column_tags
```

## 🎭 Task 3: mask the direct identifiers

Members of `dp_crm_admins` see real values. Everyone else: the email keeps only its domain (`***@example.com`), the name becomes `REDACTED`.

```sql todo
-- TODO 1: function dp_lab_mask_email(email STRING) RETURNS STRING  (hint: regexp_replace(email, '^[^@]+', '***'))
-- TODO 2: function dp_lab_mask_name(name STRING) RETURNS STRING
-- TODO 3: attach both with ALTER TABLE ... ALTER COLUMN ... SET MASK, then look at 3 rows
```

```sql solution
CREATE OR REPLACE FUNCTION dp_lab_mask_email(email STRING) RETURNS STRING
RETURN CASE WHEN is_account_group_member('dp_crm_admins') THEN email
            ELSE regexp_replace(email, '^[^@]+', '***') END;

CREATE OR REPLACE FUNCTION dp_lab_mask_name(name STRING) RETURNS STRING
RETURN CASE WHEN is_account_group_member('dp_crm_admins') THEN name ELSE 'REDACTED' END;

ALTER TABLE dp_lab_customers ALTER COLUMN email SET MASK dp_lab_mask_email;
ALTER TABLE dp_lab_customers ALTER COLUMN customer_name SET MASK dp_lab_mask_name;

SELECT customer_id, customer_name, email, birth_year, postal_code FROM dp_lab_customers ORDER BY customer_id LIMIT 3;
-- 1, REDACTED, ***@example.com, 1967, 5012 ... Birth year and postal code are still exact.
```

Run the Task 1 uniqueness query again. **Predict** first: did masking two columns change it?

```docs
Column mask clause | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-column-mask
regexp_replace | https://docs.databricks.com/aws/en/sql/language-manual/functions/regexp_replace
```

## 🧩 Task 4: generalize the quasi-identifiers

Masks may also **coarsen** a value instead of hiding it. Show marketing the birth **decade** (1967 → 1960) and only the first digit of the postal code (`5012` → `5***`). Keep the return types: `INT` and `STRING`.

```sql todo
-- TODO 1: dp_lab_decade(birth_year INT) RETURNS INT, dp_crm_admins see the real year
-- TODO 2: dp_lab_postal_area(postal_code STRING) RETURNS STRING
-- TODO 3: attach both, then run the uniqueness query of Task 1 again
```

```sql solution
CREATE OR REPLACE FUNCTION dp_lab_decade(birth_year INT) RETURNS INT
RETURN CASE WHEN is_account_group_member('dp_crm_admins') THEN birth_year
            ELSE CAST(floor(birth_year / 10) * 10 AS INT) END;

CREATE OR REPLACE FUNCTION dp_lab_postal_area(postal_code STRING) RETURNS STRING
RETURN CASE WHEN is_account_group_member('dp_crm_admins') THEN postal_code
            ELSE concat(left(postal_code, 1), '***') END;

ALTER TABLE dp_lab_customers ALTER COLUMN birth_year SET MASK dp_lab_decade;
ALTER TABLE dp_lab_customers ALTER COLUMN postal_code SET MASK dp_lab_postal_area;

WITH g AS (SELECT birth_year, postal_code, count(*) AS n FROM dp_lab_customers GROUP BY ALL)
SELECT count(*) AS groups, min(n) AS smallest_group, count_if(n = 1) AS unique_customers FROM g;
-- 54 groups, smallest group 3, 0 unique: every visible combination hides at least 3 customers.
```

```viz table
{"title": "Customer 1 as marketing sees it", "columns": ["customer_name", "email", "birth_year", "postal_code"],
 "rows": [["Customer 0001", "customer0001@example.com", 1967, "5012"]],
 "steps": [
  {"label": "Raw", "note": "What `dp_crm_admins` see. Unique among 500 on birth year and postal code alone."},
  {"label": "Task 3", "note": "Direct identifiers masked. Still unique: anyone who knows a birth year and a postal code finds the row.", "upd": {"0": {"customer_name": "REDACTED", "email": "***@example.com"}}},
  {"label": "Task 4", "note": "Quasi-identifiers generalized. Now at least 3 customers share every visible combination.", "upd": {"0": {"birth_year": 1960, "postal_code": "5***"}}}
 ]}
```

The smallest group size is called **k** (k-anonymity). Here k = 3 over all 500 customers.

```docs
Column masks: examples | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/manually-apply
```

## 🚦 Task 5: only EMEA rows

Marketing analyses EMEA only. Add a row filter: `dp_crm_admins` see every row, everyone else only `region = 'EMEA'`.

```sql todo
-- TODO 1: dp_lab_emea_only(cust_region STRING) RETURNS BOOLEAN
-- TODO 2: attach it ON (region) and count the rows you see per region
```

```sql solution
CREATE OR REPLACE FUNCTION dp_lab_emea_only(cust_region STRING) RETURNS BOOLEAN
RETURN is_account_group_member('dp_crm_admins') OR cust_region = 'EMEA';

ALTER TABLE dp_lab_customers SET ROW FILTER dp_lab_emea_only ON (region);

SELECT region, count(*) AS customers FROM dp_lab_customers GROUP BY region;
-- One row: EMEA, 215.
```

Now **predict**: what does the uniqueness query return for the 215 EMEA rows? Run it before you read on.

```docs
ROW FILTER clause | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-row-filter
```

## 🧾 Task 6: prove it

The check cell reads the metadata and the data **as you see it**. Every line should be ✅ except the last one.

```python run
# Check the protection of dp_lab_customers as a reader outside dp_crm_admins
def q(sql):
    return spark.sql(sql).first()[0]

masks = q("""SELECT count(*) FROM information_schema.column_masks
             WHERE schema_name = current_schema() AND table_name = 'dp_lab_customers'""")
filters = q("""SELECT count(*) FROM information_schema.row_filters
               WHERE schema_name = current_schema() AND table_name = 'dp_lab_customers'""")
rows = q("SELECT count(*) FROM dp_lab_customers")
raw_emails = q("SELECT count_if(email NOT LIKE '***@%') FROM dp_lab_customers")
k = q("SELECT min(n) FROM (SELECT count(*) AS n FROM dp_lab_customers GROUP BY birth_year, postal_code)")

print("✅" if masks == 4 else "❌", f"column masks: {masks} (expected 4)")
print("✅" if filters == 1 else "❌", f"row filters: {filters} (expected 1)")
print("✅" if rows == 215 else "❌", f"rows you see: {rows} (expected 215)")
print("✅" if raw_emails == 0 else "❌", f"readable emails: {raw_emails} (expected 0)")
print("✅" if k >= 3 else "⚠️", f"smallest group (k) in the rows you see: {k} (target 3)")
```

```viz table
{"title": "Uniqueness on (birth_year, postal_code), as you see the table", "columns": ["after", "groups", "smallest group (k)", "unique customers"],
 "rows": [["Task 1: raw", 500, 1, 500], ["Task 4: generalized", 54, 3, 0], ["Task 5: EMEA only", 52, 1, 4]],
 "steps": [
  {"label": "Raw", "note": "Every customer is alone.", "hl": [0]},
  {"label": "Generalized", "note": "Decade and postal area: k = 3 over 500 customers.", "hl": [1]},
  {"label": "Filtered", "note": "Only 215 rows are released, so some groups shrink to one person.", "hl": [2]}
 ]}
```

Expected: four ✅ and **⚠️ k = 1**. Inside EMEA, **4** customers are alone in their (decade, postal area) group. The filter made the released set smaller, so groups shrank. Generalize further, for example drop `postal_code` from marketing's view: the birth decade alone gives k = 22 inside EMEA.

```docs
COLUMN_MASKS | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/column_masks
ROW_FILTERS | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/row_filters
```

## 🏷️ The same protection as one policy

You attached five functions by hand. With governed tags, an admin would write **one policy per rule** on the schema, and every new table tagged the same way would be covered. Display-only: it needs a governed tag `pii` with the values `direct` and `quasi`.

```sql
-- Display-only: one ABAC mask for every column tagged pii = direct, in every table of the schema
CREATE OR REPLACE POLICY dp_lab_mask_direct
ON SCHEMA my_catalog.dbxedu_privacy
COLUMN MASK my_catalog.dbxedu_privacy.dp_lab_redact
TO `account users` EXCEPT `dp_crm_admins`
FOR TABLES
MATCH COLUMNS has_tag_value('pii', 'direct') AS c
ON COLUMN c;
```

`dp_lab_redact` would be unconditional (`RETURN 'REDACTED'`): the policy's `EXCEPT` decides who sees the original. Drop the table-level masks first, or queries fail on two masks.

```docs
Create and manage policies | https://docs.databricks.com/aws/en/data-governance/unity-catalog/abac/policies
CREATE POLICY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-policy
```

## ⚠️ Common mistakes

- ❌ Stopping after the direct identifiers. Birth year and postal code still single out all 500 customers.
- ❌ A mask that changes the type (`'1960s'` for an `INT` column). Return the column's type.
- ❌ Checking k once. Every filter, join or new column changes the released set.
- ❌ `CREATE OR REPLACE TABLE` to start over: the masks stay. `DROP TABLE` first.
- ✅ Tag, protect, then prove it with a query that runs as the reader.

```sql run
-- Optional clean-up (the table first, then the functions)
-- DROP TABLE dp_lab_customers;
-- DROP FUNCTION dp_lab_mask_email; DROP FUNCTION dp_lab_mask_name; DROP FUNCTION dp_lab_decade;
-- DROP FUNCTION dp_lab_postal_area; DROP FUNCTION dp_lab_emea_only;
SELECT 'uncomment the lines above to clean up' AS note;
```

## 🧭 Cheat sheet

| Goal | Technique |
|---|---|
| Hide a direct identifier | mask to `NULL`, a constant, or a partial value |
| Keep a quasi-identifier useful | generalizing mask: decade, area, range |
| Limit the released rows | row filter |
| Measure re-identification risk | smallest group size (k) on the quasi-identifiers, as the reader |
| Prove it | `information_schema.column_masks`, `row_filters`, a check query |
