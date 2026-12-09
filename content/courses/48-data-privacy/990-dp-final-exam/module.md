---
title: "Final exam: Data Privacy on Databricks"
summary: Review what Professional-level questions ask about classifying, protecting, de-identifying and erasing personal data and proving it, the traps they like, and test yourself with 20 scenario questions across the whole course.
icon: 🎓
level: Advanced
minutes: 25
group: Final exam
kind: exam
tags: [Data privacy, Exam, Data Engineer Professional, Unity Catalog, Right to erasure, Audit]
---
# Final exam: Data Privacy on Databricks

> Privacy questions at Professional level rarely ask for a definition. They describe a table, a reader and a request, then ask what that reader sees, whether the data is really gone, or which system table proves it.

**The one idea to remember:** for every scenario ask **who is reading** (the rule runs for the current user), **where else the data lives** (copies, old versions, the change feed) and **what proves it** (tags, lineage, audit, history). Most wrong answers forget one of the three.

## 📋 What the exam asks

| Topic | Typical question |
|---|---|
| Foundations | personal, pseudonymous or anonymous? which principle is this requirement? |
| Identify | how to record a finding, ordinary vs governed tags, where to read tags back |
| Protect: access | dynamic view, row filter, column mask or ABAC policy? what does this user see? |
| Protect: values | hash, token or encryption? reversible? joinable? |
| Erase | DELETE, deletion vectors, time travel, REORG, VACUUM, Change Data Feed, streams |
| Prove | audit log, lineage, query history, table history |

## 🔄 The course in one picture

```viz flow
{"nodes": [{"icon": "🔍", "title": "Identify", "sub": "classify, tag", "color": "blue"},
           {"icon": "🚦", "title": "Protect access", "sub": "views, filters, masks, ABAC", "color": "purple"},
           {"icon": "🥸", "title": "Protect values", "sub": "hash, token, encrypt, generalise", "color": "amber"},
           {"icon": "🧽", "title": "Erase", "sub": "delete, propagate, purge", "color": "red"},
           {"icon": "🧾", "title": "Prove", "sub": "tags, lineage, audit, history", "color": "green"}],
 "steps": [{"label": "Identify", "focus": [0], "note": "Lessons 010 and 020: what is personal data, and a tag on every column that holds it."},
           {"label": "Access", "focus": [1], "note": "Lessons 030 to 050: rules that run for the current user, on the table or in a view."},
           {"label": "Values", "focus": [2], "note": "Lesson 060: change the stored value. Still personal data unless nothing leads back."},
           {"label": "Erase", "focus": [3], "note": "Lessons 070 and 090: every copy, every old version, idempotent steps."},
           {"label": "Prove", "focus": [4], "note": "Lesson 080: each question has one source, and evidence holds no erased data."}]}
```

## 🏷️ Foundations and identify: the traps

```viz compare
{"title": "After the change, is it still personal data?",
 "items": [
  {"icon": "🪪", "title": "Personal", "sub": "name, email, national id", "color": "red", "points": ["❌ identifies directly", "all controls apply"]},
  {"icon": "🥸", "title": "Pseudonymous", "sub": "hash, token, ciphertext", "color": "amber", "points": ["⚠️ a key, pepper or vault leads back", "⚠️ still personal data: grants, masks, erasure"]},
  {"icon": "🫥", "title": "Anonymous", "sub": "coarse aggregates, no key", "color": "green", "points": ["✅ nobody can be singled out", "⚠️ hard to reach; check group sizes"]}
 ]}
```

- **Quasi-identifiers** (birth year, postal code, region) single people out together. Generalise them.
- Record findings as **column tags**: `ALTER TABLE t ALTER COLUMN c SET TAGS ('k' = 'v')`; read them from `information_schema.column_tags`.
- **Governed tags** (allowed values, `ASSIGN`) drive ABAC policies. Copies of a column do **not** inherit tags.

> 🎯 **Exam tip:** "the emails are hashed, so the table is anonymous and out of scope" is always wrong. Hashing is pseudonymization.

```docs
Apply tags to Unity Catalog securable objects | https://docs.databricks.com/aws/en/database-objects/tags
```

## 🚦 Protect access: the traps

| Tool | Lives on | Protects |
|---|---|---|
| Dynamic view | a view | only readers who go through the view |
| Row filter | the table (`SET ROW FILTER`) | every reader, owner included |
| Column mask | a column (`SET MASK`) | every reader, owner included |
| ABAC policy | catalog or schema, matches governed tags | every matching table, now and later |

- One row filter per table; an ABAC mask and a table mask on one column make the query **fail**.
- `DROP ROW FILTER`, `DROP MASK`, `DROP POLICY ... ON SCHEMA ...` remove a rule; the stored data never changed.

> 🎯 **Exam tip:** a user with `SELECT` on the base table bypasses a dynamic view. Put the rule on the table (filter, mask, policy) or revoke the base table.

```docs
Row filters and column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/
```

## 🥸 Protect values: the traps

- Peppered `sha2`: deterministic, so it **joins**; one-way, but guessable inputs need the secret pepper.
- **Token vault**: random tokens (`uuid()`), reversal only by joining to the restricted vault.
- `aes_encrypt(value, key, 'GCM')`: key of **16, 24 or 32 bytes**, BINARY out. GCM gives a **new** ciphertext each time: not a join key. `CAST(aes_decrypt(...) AS STRING)`; `try_aes_decrypt` gives NULL on a wrong key.
- `secret(scope, key)`: READ on the scope decides who can hash or decrypt.

```docs
aes_encrypt function | https://docs.databricks.com/aws/en/sql/language-manual/functions/aes_encrypt
secret function | https://docs.databricks.com/aws/en/sql/language-manual/functions/secret
```

## 🧽 Erasure: the traps

```viz timeline
{"title": "Customer 42: when are they really gone?",
 "items": [{"label": "v0", "title": "table created", "color": "navy", "note": "The data file holds customer 42."},
           {"label": "v1", "title": "DELETE", "color": "red", "note": "With deletion vectors: a marker, no rewrite. Queries return 0 rows, `VERSION AS OF 0` returns 1."},
           {"label": "copies", "title": "MERGE downstream", "color": "amber", "note": "`table_changes(t, 1)` lists the `delete` rows; `MERGE ... WHEN MATCHED THEN DELETE` in every copy. Rebuild aggregates."},
           {"label": "v2", "title": "REORG ... APPLY (PURGE)", "color": "purple", "note": "Current files rewritten without the row. The old file is still on disk: time travel still works."},
           {"label": "+7 days", "title": "VACUUM", "color": "green", "note": "Files older than `delta.deletedFileRetentionDuration` are deleted. Now old versions fail: gone."}]}
```

- A stream from a Delta table fails on a source `DELETE`: read with **`skipChangeCommits`** and delete from the streaming table yourself. A materialized view picks up deletes at its **next refresh**.

> 🎯 **Exam tip:** "deleted, but still found" means time travel or a copy. The answer is propagation plus `REORG ... APPLY (PURGE)` and `VACUUM`, never "run DELETE again".

```docs
GDPR and CCPA compliance with Delta Lake | https://docs.databricks.com/aws/en/security/privacy/gdpr-delta
Delta table streaming reads | https://docs.databricks.com/aws/en/structured-streaming/delta-lake
```

## 🧾 Evidence: the traps

```viz table
{"title": "Which source answers it?", "columns": ["question", "source"],
 "rows": [["Which columns are personal data?", "information_schema.column_tags"],
          ["Where did the email column go?", "system.access.column_lineage"],
          ["Who read the table yesterday?", "system.access.audit"],
          ["Which statement deleted the rows?", "DESCRIBE HISTORY · system.query.history"]],
 "steps": [
  {"label": "Tags", "note": "Current labels. Copies are not tagged automatically.", "hl": [0]},
  {"label": "Lineage", "note": "Captured for work run through Unity Catalog, kept 395 days by default.", "hl": [1]},
  {"label": "Audit", "note": "`generateTemporaryTableCredential` with `request_params['table_full_name']`; filter on `event_date`. Access to the table, not the rows seen.", "hl": [2]},
  {"label": "History", "note": "Table history lists DELETE, MERGE, REORG, VACUUM with user and time. Query text is redacted unless admin or `databricks_pii_access`.", "hl": [3]}
 ]}
```

```docs
Audit log system table | https://docs.databricks.com/aws/en/admin/system-tables/audit-logs
Lineage system tables | https://docs.databricks.com/aws/en/admin/system-tables/lineage
```

## 🧭 Cheat sheet

| If the scenario says... | Answer |
|---|---|
| hide salary from everyone outside a group, on every query | column mask (or ABAC policy on a governed tag) |
| the same rule on all current and future tables with a tag | ABAC policy on the catalog or schema |
| join analytics tables without the real id | peppered `sha2` with the pepper in a secret |
| business must contact the person later | token vault in a restricted schema |
| deleted, but still in time travel | `REORG TABLE ... APPLY (PURGE)`, then `VACUUM` after the window |
| stream fails after a GDPR delete | `skipChangeCommits`, then delete downstream too |
