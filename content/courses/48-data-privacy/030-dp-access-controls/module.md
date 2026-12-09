---
title: "Four ways to hide data per reader"
summary: Compare dynamic views, row filters, column masks and ABAC policies side by side. Learn where each rule lives, who may change it, how it is evaluated for the person running the query, what happens when rules stack, and which tool to pick for which rule.
icon: 🧰
level: Advanced
minutes: 20
group: Protect
kind: lesson
tags: [Privacy, Dynamic views, Row filters, Column masks, ABAC]
---
# Four ways to hide data per reader

> Unity Catalog gives you four tools that show different people different rows and values from the same data. They look alike in a demo, but they differ in **where the rule lives** and **who can get around it**.

**The one idea to remember:** every tool asks the same question at query time, "**who is running this?**", but only row filters, column masks and ABAC policies sit on the **table**. A dynamic view protects only the people who read through the view.

## 🧰 Four tools, one goal

```viz compare
{"title": "Fine-grained access in Unity Catalog",
 "items": [
  {"icon": "🪞", "title": "Dynamic view", "sub": "CREATE VIEW … CASE / WHERE", "color": "teal",
   "points": ["Rows and columns in one SELECT", "✅ can join, reshape, share", "❌ base table readers bypass it"]},
  {"icon": "🚦", "title": "Row filter", "sub": "ALTER TABLE … SET ROW FILTER", "color": "blue",
   "points": ["A BOOLEAN function per row", "✅ on the table: nobody skips it", "❌ one table at a time"]},
  {"icon": "🎭", "title": "Column mask", "sub": "ALTER COLUMN … SET MASK", "color": "purple",
   "points": ["A function replaces the value", "✅ on the table: nobody skips it", "❌ one column at a time"]},
  {"icon": "🏷️", "title": "ABAC policy", "sub": "CREATE POLICY … ON SCHEMA", "color": "navy",
   "points": ["Filter or mask by governed tag", "✅ covers new tables on arrival", "⚠️ needs governed tags and MANAGE"]}
 ]}
```

```docs
Row filters and column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/
Create a dynamic view | https://docs.databricks.com/aws/en/views/dynamic
Attribute-based access control | https://docs.databricks.com/aws/en/data-governance/unity-catalog/abac/
```

## 📍 Where the rule lives

| Tool | The rule lives in | Who may change it | Who gets around it |
|---|---|---|---|
| Dynamic view | the view's SQL | the view owner | anyone with `SELECT` on the base table |
| Row filter | a function on the table | table owner, or `MANAGE` + `SELECT` | nobody, the owner included |
| Column mask | a function on a column | table owner, or `MANAGE` + `SELECT` | nobody, the owner included |
| ABAC policy | a policy on a catalog, schema or table | `MANAGE` or owner of that object | principals in `EXCEPT` only |

The last column is the one auditors ask about.

```docs
Manually apply row filters and column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/manually-apply
```

## 👤 Evaluated for the reader

All four tools decide with identity functions. They answer for the **person running the query**, even inside a function that runs with its owner's rights.

| Function | Returns |
|---|---|
| `current_user()` / `session_user()` | the reader's user name (email) |
| `is_account_group_member('g')` | TRUE if the reader is in account group `g` |
| `is_member('g')` | workspace-local groups only: avoid with Unity Catalog |

```sql run
-- Who am I, as far as the access rules are concerned?
SELECT current_user()                             AS me,
       is_account_group_member('account users')   AS in_account_users,
       is_account_group_member('dp_hr_admins')    AS in_dp_hr_admins;
```

Expected: your email, **true**, **false**. You are not in the made-up `dp_hr_admins` group, so every rule in this course that "hides data from everyone outside `dp_hr_admins`" hides it from **you**.

```docs
is_account_group_member | https://docs.databricks.com/aws/en/sql/language-manual/functions/is_account_group_member
current_user | https://docs.databricks.com/aws/en/sql/language-manual/functions/current_user
```

## 🎬 One query, three readers

`employees` has a row filter (HR admins see all, others only HU) and a mask on `national_id`. Three people run `SELECT *`.

```viz table
{"title": "SELECT full_name, country, national_id FROM employees", "columns": ["full_name", "country", "national_id"],
 "rows": [["Anna Novak", "HU", "242-23-9935"], ["Olga Novak", "DE", "106-30-7924"], ["Samu Muller", "ES", "487-20-5803"], ["Viktor Lopez", "HU", "350-30-8573"]],
 "steps": [
  {"label": "HR admin", "note": "`is_account_group_member('dp_hr_admins')` is TRUE: the filter keeps every row and the mask returns the real value."},
  {"label": "Analyst: filter", "note": "Not in the group: the row filter keeps only `country = 'HU'`.", "hide": [1, 2]},
  {"label": "Analyst: mask", "note": "The mask keeps only the last four characters.", "upd": {"0": {"national_id": "***-**-9935"}, "3": {"national_id": "***-**-8573"}}},
  {"label": "The owner", "note": "The table owner is **not** exempt. Unless the function lets them through, the owner sees exactly what the analyst sees."}
 ]}
```

```docs
ROW FILTER clause | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-row-filter
Column mask clause | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-column-mask
```

```sim privacy-storyboard#controls
title: What do I see?
height: 760
caption: Switch the reader and turn the four controls on and off.
```

## 🪞 Dynamic views and the side door

A dynamic view checks the reader in its `WHERE` and `CASE`. It reads the base table with the **view owner's** rights, so readers need `SELECT` on the view only.

```viz flow
{"title": "Two readers, one dynamic view",
 "nodes": [{"icon": "🧑‍💼", "title": "Sam", "sub": "SELECT on the view", "color": "blue"},
           {"icon": "🪞", "title": "employees_v", "sub": "WHERE + CASE", "color": "teal"},
           {"icon": "📋", "title": "employees", "sub": "base table", "color": "gray"},
           {"icon": "🧑‍🔧", "title": "Ria", "sub": "SELECT on the table", "color": "red"}],
 "edges": ["reads", "owner's rights", "direct read"],
 "steps": [
  {"label": "Through the view", "focus": [0, 1, 2], "note": "Sam sees 3 HU rows and NULL salaries. He has no grant on `employees`."},
  {"label": "The side door", "focus": [2, 3], "note": "Ria was granted `SELECT` on the table for a pipeline. She reads every row and salary: the view's rules do not exist for her."},
  {"label": "The fix", "focus": [1, 2], "note": "Grant only the view, or move the rule onto the table with a filter, mask or policy."}
 ]}
```

Dynamic views are still the right tool to **share** filtered data with Delta Sharing, or to join and reshape while you protect.

```docs
Create a dynamic view | https://docs.databricks.com/aws/en/views/dynamic
CREATE VIEW | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-view
```

## 🚦 Row filters and column masks

Both are SQL functions attached to the table. The function itself checks the reader.

```viz code
title: a filter and a mask on employees
lang: sql
---
CREATE OR REPLACE FUNCTION hu_only(emp_country STRING) RETURNS BOOLEAN
RETURN is_account_group_member('dp_hr_admins') OR emp_country = 'HU';
ALTER TABLE employees SET ROW FILTER hu_only ON (country);

CREATE OR REPLACE FUNCTION mask_nid(nid STRING) RETURNS STRING
RETURN CASE WHEN is_account_group_member('dp_hr_admins') THEN nid
            ELSE concat('***-**-', right(nid, 4)) END;
ALTER TABLE employees ALTER COLUMN national_id SET MASK mask_nid;

ALTER TABLE employees DROP ROW FILTER;
ALTER TABLE employees ALTER COLUMN national_id DROP MASK;
---
1-2 | Filter function | Returns BOOLEAN. Only TRUE keeps a row; FALSE and NULL drop it.
3 | Attach | `ON (country)` passes the column to the function. One filter per table.
5-7 | Mask function | First parameter = the column's value; return the same type.
8 | Attach | One mask per column. The table keeps pointing to the function.
10-11 | Remove | Detach before you `DROP FUNCTION`, or the table becomes unreadable.
```

```docs
Manually apply row filters and column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/manually-apply
```

## ⏱️ Applied at the scan

Filters and masks run as each row is read, **before** your `WHERE`, `JOIN` and `GROUP BY`. That is why nobody can probe the real values.

```viz flow
{"title": "SELECT count(*) FROM employees WHERE national_id = '242-23-9935'",
 "nodes": [{"icon": "📦", "title": "Scan", "sub": "real values on disk", "color": "teal"},
           {"icon": "🎭", "title": "Filter + mask", "sub": "per row, for this reader", "color": "purple"},
           {"icon": "🔍", "title": "Your WHERE", "sub": "sees masked values", "color": "amber"},
           {"icon": "📋", "title": "Result", "sub": "0", "color": "red"}],
 "edges": ["each row", "masked rows", "no match"],
 "steps": [
  {"label": "Scan", "focus": [0], "note": "The file holds Anna's real id."},
  {"label": "Mask", "focus": [1], "note": "For an analyst the value becomes `***-**-9935` before anything else happens."},
  {"label": "WHERE", "focus": [2, 3], "note": "`'***-**-9935' = '242-23-9935'` is false. The count is 0, not an error."}
 ]}
```

```docs
Row filters and column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/
```

## 🏷️ ABAC policies

A policy moves the "who" out of the function into `TO` and `EXCEPT`, and finds columns by **governed tag** instead of by name.

```viz code
title: a column mask policy on a schema (display-only)
lang: sql
---
CREATE OR REPLACE FUNCTION mask_email(val STRING) RETURNS STRING
RETURN regexp_replace(val, '^[^@]+', '***');

CREATE OR REPLACE POLICY mask_pii_email
ON SCHEMA prod.hr
COLUMN MASK prod.hr.mask_email
TO `account users` EXCEPT `hr_admins`
FOR TABLES
MATCH COLUMNS has_tag_value('pii', 'email') AS e
ON COLUMN e;
---
1-2 | Unconditional | The function only transforms. The policy decides who is masked.
4-5 | Scope | Every table in `prod.hr`, today's and tomorrow's.
7 | Principals | Users, groups or service principals; up to 20 each.
9-10 | Match by tag | Any column tagged `pii = email` (a governed tag) becomes the argument.
```

To create one you need `MANAGE` on (or ownership of) the schema and `EXECUTE` on the function. Governed tags are defined by an account admin.

```docs
Create and manage policies | https://docs.databricks.com/aws/en/data-governance/unity-catalog/abac/policies
CREATE POLICY | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-policy
```

## ⚔️ When rules stack

| Combination | What happens |
|---|---|
| Dynamic view over a filtered or masked table | both apply: the table's filter or mask first, then the view's own rules |
| Second `SET ROW FILTER` on a table | not possible: one filter per table, combine the rules in one function |
| ABAC mask and table-level mask on one column | the query **fails**: only one distinct mask may resolve |
| Two policies with the same function and arguments | fine |
| Filtered or masked table in Delta Sharing | not shareable directly: share a dynamic view |

ABAC **fails closed**: a deleted tag or function, or a runtime below 16.4, makes queries fail instead of returning raw data.

```docs
ABAC requirements and limitations | https://docs.databricks.com/aws/en/data-governance/unity-catalog/abac/requirements
```

## 🧭 Which tool when

| The rule | Pick |
|---|---|
| Same rule on many tables, new tables covered at once | ABAC policy |
| One table, the owner manages it, no governed tags available | row filter or column mask |
| Join, rename, reshape, or share with Delta Sharing | dynamic view |
| Rule depends on a mapping table (user → departments) | filter or view with `EXISTS` on the mapping table |
| Keep the column joinable but unreadable | mask with a keyed hash (de-identification lesson) |

> 🎯 **Exam tip:** "the owner can still see everything" is false for row filters and masks. They apply to every reader, the owner included, unless the function or the policy's `EXCEPT` lets them through.

```docs
Best practices for Unity Catalog | https://docs.databricks.com/aws/en/data-governance/unity-catalog/best-practices
```

```sim privacy-storyboard#which
title: Which technique when?
height: 680
caption: Match each scenario to one tool.
```

## ⚠️ Common mistakes

- ❌ Granting `SELECT` on the base table and protecting only the view.
- ❌ Expecting to filter on the real value of a masked column. The mask runs first.
- ❌ `DROP FUNCTION` while a filter or mask still points to it.
- ❌ Adding a table-level mask on a column an ABAC policy already masks.
- ❌ Using `is_member()` for account groups. Use `is_account_group_member()`.
- ✅ Put the cheap group check first, keep functions simple SQL.

## 🧭 Cheat sheet

| Task | Statement |
|---|---|
| Attach a row filter | `ALTER TABLE t SET ROW FILTER f ON (col)` |
| Remove it | `ALTER TABLE t DROP ROW FILTER` |
| Attach a mask | `ALTER TABLE t ALTER COLUMN c SET MASK f` |
| Remove it | `ALTER TABLE t ALTER COLUMN c DROP MASK` |
| ABAC mask | `CREATE POLICY p ON SCHEMA s COLUMN MASK f TO … FOR TABLES MATCH COLUMNS … AS a ON COLUMN a` |
| See what applies | `SHOW EFFECTIVE POLICIES ON TABLE t`, `information_schema.row_filters`, `column_masks` |
