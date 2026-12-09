---
title: "Demo: see it, hide it, see it again"
summary: On your own user, switch four controls on and off over a small copy of employees and watch the result change. A dynamic view, a row filter (SET ROW FILTER, DROP ROW FILTER), a column mask (SET MASK, DROP MASK) and an ABAC policy on a governed tag (CREATE POLICY, DROP POLICY), each with the expected result before, during and after.
icon: 🎚️
level: Advanced
minutes: 35
group: Protect
kind: demo
tags: [Privacy, Dynamic views, Row filters, Column masks, ABAC, Governed tags]
---
# Demo: see it, hide it, see it again

> Reading about access controls is not the same as watching your own query change. Here you are the reader. Every control hides data from everyone outside a group you are **not** in, `dp_hr_admins`, so you see each one take the data away, and give it back when you remove it.

**The one idea to remember:** the same `SELECT` on the same table returns different rows and values depending on **which controls are attached right now** and **who runs it**. Attach, query, remove, query: the data on disk never changes.

## 🗺️ The plan

Every control in this demo goes through the same five steps. Step through one round.

```viz timeline
{"title": "One round per control",
 "items": [
  {"label": "1", "title": "Before", "sub": "8 rows, real values", "color": "green", "note": "You query `dp_ac_staff` and see everything."},
  {"label": "2", "title": "Attach", "sub": "view, filter, mask or policy", "color": "purple", "note": "One statement: `CREATE VIEW`, `SET ROW FILTER`, `SET MASK` or `CREATE POLICY`."},
  {"label": "3", "title": "After", "sub": "fewer rows or masked values", "color": "red", "note": "The same query, now filtered or masked for you. You are the owner, and it still applies."},
  {"label": "4", "title": "Remove", "sub": "the opposite statement", "color": "amber", "note": "`DROP ROW FILTER`, `DROP MASK`, `DROP POLICY`, or the plain view again."},
  {"label": "5", "title": "After remove", "sub": "8 rows, real values", "color": "green", "note": "Back to the start. Nothing was copied or rewritten."}
 ]}
```

```sql run
-- Who am I to the access rules?
SELECT current_user() AS me,
       is_account_group_member('account users') AS in_account_users,
       is_account_group_member('dp_hr_admins')  AS in_dp_hr_admins;
```

Expected: your email, **true**, **false**. If `in_dp_hr_admins` is true for you, every control below lets you through: read the expected results to see what others get.

```docs
Row filters and column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/
is_account_group_member | https://docs.databricks.com/aws/en/sql/language-manual/functions/is_account_group_member
```

```sim privacy-storyboard#controls
title: What do I see?
height: 760
caption: Try it here first: switch the reader, toggle each control, read the SQL that attaches and drops it.
```

## 🧪 Your test table

Eight employees from three countries. Small enough to read every row.

```sql run
-- dp_ac_staff: 8 employees. DROP first: CREATE OR REPLACE TABLE would keep an old row filter or mask.
DROP TABLE IF EXISTS dp_ac_staff;
CREATE TABLE dp_ac_staff AS
SELECT employee_id, full_name, email, national_id, level, salary, country
FROM employees WHERE employee_id <= 8;

SELECT employee_id, full_name, country, salary, national_id FROM dp_ac_staff ORDER BY employee_id;
```

Expected (the first rows; you see all **8**, with real values):

```viz table
{"title": "dp_ac_staff, as you see it now", "columns": ["employee_id", "full_name", "country", "salary"],
 "rows": [[1, "Anna Novak", "HU", 33600], [2, "Anna Schmidt", "HU", 40800], [3, "Olga Novak", "DE", 80800], [4, "Kata Muller", "DE", 41400],
          [5, "Samu Muller", "ES", 129900], [6, "Clara Nagy", "DE", 66700], [7, "Ines Toth", "ES", 55500], [8, "Viktor Lopez", "HU", 56000]]}
```

HU: employees 1, 2, 8. DE: 3, 4, 6. ES: 5, 7. Anna Novak's `national_id` is `242-23-9935`.

```docs
CREATE TABLE AS SELECT | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-table-using
```

## 🪞 Dynamic view: see, then not

Step 1 is a plain view. Step 2 replaces it with a dynamic one: a `WHERE` for rows and `CASE` for columns, both asking who you are.

```sql run
-- Step 1: a plain view. You see everything.
CREATE OR REPLACE VIEW dp_ac_staff_v AS SELECT * FROM dp_ac_staff;
SELECT employee_id, full_name, country, salary, national_id FROM dp_ac_staff_v ORDER BY employee_id;
```

Expected: **8** rows, real salaries and ids, exactly like the table.

```sql run
-- Step 2: the same view, now dynamic. Rows and columns depend on who runs it.
CREATE OR REPLACE VIEW dp_ac_staff_v AS
SELECT employee_id, full_name, email,
       CASE WHEN is_account_group_member('dp_hr_admins') THEN national_id
            ELSE concat('***-**-', right(national_id, 4)) END AS national_id,
       level,
       CASE WHEN is_account_group_member('dp_hr_admins') THEN salary END AS salary,
       country
FROM dp_ac_staff
WHERE is_account_group_member('dp_hr_admins') OR country = 'HU';

SELECT employee_id, full_name, country, salary, national_id FROM dp_ac_staff_v ORDER BY employee_id;
```

Expected: **3** rows (1 Anna Novak, 2 Anna Schmidt, 8 Viktor Lopez), `salary` **NULL**, `national_id` `***-**-9935`, `***-**-1434`, `***-**-8573`.

```docs
Create a dynamic view | https://docs.databricks.com/aws/en/views/dynamic
```

## 🚪 Dynamic view: the side door, then remove

The rules live in the view, not in the table. You own the table, so you can read it directly.

```sql run
-- Step 3: the base table ignores the view's rules
SELECT (SELECT count(*)      FROM dp_ac_staff_v) AS rows_via_view,
       (SELECT count(salary) FROM dp_ac_staff_v) AS salaries_via_view,
       (SELECT count(*)      FROM dp_ac_staff)   AS rows_via_table,
       (SELECT count(salary) FROM dp_ac_staff)   AS salaries_via_table;
```

Expected: **3**, **0**, **8**, **8**. Anyone with `SELECT` on `dp_ac_staff` gets the same side door. Grant readers the view only.

```sql run
-- Step 4: remove the rule by replacing the view with the plain one
CREATE OR REPLACE VIEW dp_ac_staff_v AS SELECT * FROM dp_ac_staff;
SELECT count(*) AS rows_you_see, count(salary) AS salaries_you_see FROM dp_ac_staff_v;
```

Expected: **8** and **8**. You see everything again.

```docs
CREATE VIEW | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-view
```

## 🚦 Row filter: on the table this time

The filter function returns TRUE for the rows a reader may see. Attached to the table, it also closes the side door.

```sql run
-- Attach: dp_hr_admins see every row, everyone else only HU
CREATE OR REPLACE FUNCTION dp_ac_hu_only(emp_country STRING)
RETURNS BOOLEAN
RETURN is_account_group_member('dp_hr_admins') OR emp_country = 'HU';

ALTER TABLE dp_ac_staff SET ROW FILTER dp_ac_hu_only ON (country);

SELECT employee_id, full_name, country FROM dp_ac_staff ORDER BY employee_id;
```

Expected: **3** rows: 1, 2 and 8, all `HU`. You own the table and are still filtered. The view `dp_ac_staff_v` now shows 3 rows too: it reads the filtered table.

```sql run
-- The filter is recorded in the metadata
SELECT table_name, filter_name, filter_col_usage
FROM information_schema.row_filters
WHERE schema_name = current_schema() AND table_name = 'dp_ac_staff';
```

Expected: one row: `dp_ac_staff`, `dp_ac_hu_only`, `country`.

```sql run
-- Remove the filter and query again
ALTER TABLE dp_ac_staff DROP ROW FILTER;
SELECT country, count(*) AS employees FROM dp_ac_staff GROUP BY country ORDER BY country;
```

Expected: `DE` **3**, `ES` **2**, `HU` **3**: all 8 are back.

```docs
Manually apply row filters | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/manually-apply
ROW_FILTERS | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/row_filters
```

## 🎭 Column mask: values, not rows

A mask keeps every row but replaces one column's value for readers outside the group.

```sql run
-- Attach: keep only the last four characters of national_id for everyone outside dp_hr_admins
CREATE OR REPLACE FUNCTION dp_ac_mask_nid(nid STRING)
RETURNS STRING
RETURN CASE WHEN is_account_group_member('dp_hr_admins') THEN nid
            ELSE concat('***-**-', right(nid, 4)) END;

ALTER TABLE dp_ac_staff ALTER COLUMN national_id SET MASK dp_ac_mask_nid;

SELECT employee_id, full_name, national_id FROM dp_ac_staff ORDER BY employee_id;
```

Expected: all **8** rows, `national_id` masked: `***-**-9935` for Anna Novak.

```sql run
-- The mask runs before WHERE: search for Anna's real id
SELECT count(*) AS found FROM dp_ac_staff WHERE national_id = '242-23-9935';
```

Expected: **0**. Your `WHERE` only sees the masked value.

```sql run
-- Remove the mask and search again
ALTER TABLE dp_ac_staff ALTER COLUMN national_id DROP MASK;
SELECT employee_id, full_name, national_id FROM dp_ac_staff WHERE national_id = '242-23-9935';
```

Expected: **1** row, Anna Novak, `242-23-9935`.

```docs
Column mask clause | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-column-mask
COLUMN_MASKS | https://docs.databricks.com/aws/en/sql/language-manual/information-schema/column_masks
```

## 🏷️ ABAC: what you need

An ABAC policy masks every column that carries a **governed tag**. Check each requirement against the docs:

| Step | Requirement | You, in this course |
|---|---|---|
| Governed tag with an allowed value | created by an account admin | ⚠️ ask your admin |
| Set it on `dp_ac_staff.email` | `ASSIGN` on the tag + own the table | ⚠️ only with `ASSIGN` |
| `CREATE POLICY ... ON SCHEMA` | `MANAGE` or ownership of the schema + `EXECUTE` on the function | ✅ you own both |
| Compute | serverless, or Databricks Runtime 16.4+ | ✅ serverless |

Ordinary tags do not work: ABAC policies use governed tags only.

```python run
# ABAC settings: a governed tag and an allowed value you may ASSIGN (ask your admin). None = skip the live run.
GOV_TAG, GOV_VALUE = None, None          # for example "pii", "email"

from databricks.sdk import WorkspaceClient
try:
    seen = [(tp.tag_key, [v.name for v in (tp.values or [])][:6]) for tp in WorkspaceClient().tag_policies.list_tag_policies()]
    print(f"Governed tags you can see: {len(seen)}")
    for key, values in seen[:15]:
        print(f"  {key:28} {values}")
except Exception as e:
    print("Could not list governed tags:", str(e).splitlines()[0][:120])
print("Live ABAC run:", f"tag {GOV_TAG} = {GOV_VALUE}" if GOV_TAG else "skipped (GOV_TAG is None)")
```

```docs
ABAC requirements | https://docs.databricks.com/aws/en/data-governance/unity-catalog/abac/requirements
Governed tags | https://docs.databricks.com/aws/en/admin/governed-tags/
```

## 📜 ABAC: the statements

What the next cell runs, with `pii` / `email` standing for your governed tag and value.

```viz code
title: tag, policy, drop (your catalog and schema filled in by the next cell)
lang: sql
---
CREATE OR REPLACE FUNCTION dp_ac_mask_email(val STRING) RETURNS STRING
RETURN regexp_replace(val, '^[^@]+', '***');

ALTER TABLE dp_ac_staff ALTER COLUMN email SET TAGS ('pii' = 'email');

CREATE OR REPLACE POLICY dp_ac_email_policy
ON SCHEMA my_catalog.dbxedu_privacy
COLUMN MASK my_catalog.dbxedu_privacy.dp_ac_mask_email
TO `account users`
FOR TABLES
MATCH COLUMNS has_tag_value('pii', 'email') AS e
ON COLUMN e;

DROP POLICY dp_ac_email_policy ON SCHEMA my_catalog.dbxedu_privacy;
---
1-2 | No group check | The policy's `TO` decides who is masked, so the function only transforms.
4 | The attribute | A governed tag on the column. Without it the policy matches nothing.
6-7 | Scope | Your schema: you own it, so you may attach policies to it.
9 | Who | You are in `account users`, so the mask applies to you. No `EXCEPT`: a made-up group would not resolve.
11-12 | Which columns | Every column tagged `pii = email` in the schema, in today's and future tables.
14 | Remove | The policy name is scoped to the schema. There is no `IF EXISTS`.
```

Expected: before `anna.novak1@example.com`, with the policy `***@example.com`, after `DROP POLICY` the real email again.

```docs
CREATE POLICY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-policy
DROP POLICY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-drop-policy
```

```sim privacy-storyboard#abac
title: Tags and one policy
height: 700
caption: Add tables, tag and untag columns, drop the policy: the mask follows the tag.
```

## ▶️ ABAC: run it on your own user

Tag and policy changes can take a few minutes to reach queries, so the cell polls every 15 seconds (up to 5 minutes) after each change.

```python run
# ABAC round: before -> tag + CREATE POLICY -> after -> DROP POLICY -> after drop
import time
cat, sch = spark.sql("SELECT current_catalog(), current_schema()").first()
fq = f"`{cat}`.`{sch}`"
spark.sql("CREATE OR REPLACE FUNCTION dp_ac_mask_email(val STRING) RETURNS STRING RETURN regexp_replace(val, '^[^@]+', '***')")

def emails():
    return [r.email for r in spark.sql("SELECT email FROM dp_ac_staff ORDER BY employee_id LIMIT 3").collect()]

def wait_until(masked, seconds=300):
    start = time.time()
    while True:
        got = emails()
        if all(e.startswith("***@") for e in got) == masked or time.time() - start > seconds:
            return got
        time.sleep(15)

def drop_policy():
    try:
        spark.sql(f"DROP POLICY dp_ac_email_policy ON SCHEMA {fq}")
        return True
    except Exception as e:
        if "POLICY_NOT_FOUND" not in str(e):
            print("DROP POLICY failed:", str(e).splitlines()[0][:150])
        return False

drop_policy()                                    # a leftover from an earlier run would hide step 1
print("1. Before:      ", emails())
if not GOV_TAG:
    print("No governed tag set (GOV_TAG is None), so no live policy. What the policy's function returns:")
    display(spark.sql("SELECT employee_id, email, dp_ac_mask_email(email) AS email_under_policy FROM dp_ac_staff ORDER BY employee_id"))
else:
    try:
        spark.sql(f"ALTER TABLE dp_ac_staff ALTER COLUMN email SET TAGS ('{GOV_TAG}' = '{GOV_VALUE}')")
        spark.sql(f"""CREATE OR REPLACE POLICY dp_ac_email_policy
                      ON SCHEMA {fq}
                      COMMENT 'databricksedu privacy course: mask tagged emails'
                      COLUMN MASK {fq}.dp_ac_mask_email
                      TO `account users`
                      FOR TABLES
                      MATCH COLUMNS has_tag_value('{GOV_TAG}', '{GOV_VALUE}') AS e
                      ON COLUMN e""")
        print("2. Tag set, policy created. Waiting for the mask...")
        after = wait_until(masked=True)
        print("3. With policy: ", after)
        if not all(e.startswith("***@") for e in after):
            print("   Still real values after 5 minutes: is the tag governed, and is the value allowed?")
        display(spark.sql("SHOW EFFECTIVE POLICIES ON TABLE dp_ac_staff"))
    except Exception as e:
        print("ABAC step failed:", str(e).splitlines()[0][:200])
    finally:
        if drop_policy():
            print("4. Policy dropped. Waiting for the real values...")
        print("5. After drop:  ", wait_until(masked=False))
```

Expected without a governed tag: step 1 shows real emails, then a table with `***@example.com` in `email_under_policy`. With one: real emails, then `***@example.com` (one row in `SHOW EFFECTIVE POLICIES`), then real emails again.

```docs
Create and manage policies | https://docs.databricks.com/aws/en/data-governance/unity-catalog/abac/policies
SHOW POLICIES | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-show-policies
```

## Exercise 1: make yourself the exception

Rules change more often than tables. Put the exceptions in a **mapping table** that the filter reads. **Predict** the row count after each step, then run: filter attached, you added to the mapping table, you removed again. You never run `ALTER TABLE` between the counts.

```sql todo
-- Given: a fresh copy and an empty mapping table
DROP TABLE IF EXISTS dp_ac_ex_staff;
CREATE TABLE dp_ac_ex_staff AS SELECT employee_id, full_name, country FROM employees WHERE employee_id <= 8;
CREATE OR REPLACE TABLE dp_ac_ex_viewers (user_name STRING);

-- TODO 1: a function dp_ac_ex_filter(emp_country STRING) that keeps HU rows, plus every row
--         when current_user() is listed in dp_ac_ex_viewers; attach it ON (country); count the rows
-- TODO 2: INSERT current_user() into dp_ac_ex_viewers; count again
-- TODO 3: DELETE yourself from dp_ac_ex_viewers; count again
```

```sql solution
CREATE OR REPLACE FUNCTION dp_ac_ex_filter(emp_country STRING)
RETURNS BOOLEAN
RETURN emp_country = 'HU'
    OR EXISTS (SELECT 1 FROM dp_ac_ex_viewers v WHERE v.user_name = current_user());
ALTER TABLE dp_ac_ex_staff SET ROW FILTER dp_ac_ex_filter ON (country);
SELECT count(*) AS rows_you_see FROM dp_ac_ex_staff;            -- 3

INSERT INTO dp_ac_ex_viewers VALUES (current_user());
SELECT count(*) AS rows_you_see FROM dp_ac_ex_staff;            -- 8: you are an exception now

DELETE FROM dp_ac_ex_viewers WHERE user_name = current_user();
SELECT count(*) AS rows_you_see FROM dp_ac_ex_staff;            -- 3 again

-- Clean up (tables before functions):
-- DROP TABLE dp_ac_ex_staff; DROP TABLE dp_ac_ex_viewers; DROP FUNCTION dp_ac_ex_filter;
```

## ⚠️ Common mistakes

- ❌ `CREATE OR REPLACE TABLE` to reset a table: an attached row filter or mask stays. `DROP TABLE` first.
- ❌ `DROP FUNCTION` before `DROP ROW FILTER` or `DROP MASK`: the table becomes unreadable.
- ❌ Using an ordinary tag in an ABAC policy, or a group that does not exist in `EXCEPT`.
- ❌ Judging a policy right after tagging. Tag changes can take a few minutes.
- ✅ Prove each control: query before, after, and after removal.

```sql run
-- Optional clean-up of this demo (the view first, then the table, then the functions)
-- DROP VIEW dp_ac_staff_v; DROP TABLE dp_ac_staff;
-- DROP FUNCTION dp_ac_hu_only; DROP FUNCTION dp_ac_mask_nid; DROP FUNCTION dp_ac_mask_email;
SELECT 'uncomment the lines above to clean up' AS note;
```

## 🧭 Cheat sheet

| Control | Attach | Remove |
|---|---|---|
| Dynamic view | `CREATE OR REPLACE VIEW v AS SELECT … CASE … WHERE …` | replace with a plain view, or `DROP VIEW` |
| Row filter | `ALTER TABLE t SET ROW FILTER f ON (col)` | `ALTER TABLE t DROP ROW FILTER` |
| Column mask | `ALTER TABLE t ALTER COLUMN c SET MASK f` | `ALTER TABLE t ALTER COLUMN c DROP MASK` |
| ABAC mask | governed tag on the column + `CREATE POLICY p ON SCHEMA s COLUMN MASK f TO … FOR TABLES MATCH COLUMNS has_tag_value('k','v') AS a ON COLUMN a` | `DROP POLICY p ON SCHEMA s` |
