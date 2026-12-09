---
title: "Privacy is engineering work"
summary: Separate privacy from security, governance and compliance, turn GDPR and CCPA principles into requirements you can build and test, and learn the identify, protect, manage, verify lifecycle the whole course follows. Measure how two harmless-looking columns single out every customer.
icon: 🔏
level: Advanced
minutes: 20
group: Foundations
kind: lesson
tags: [Privacy, GDPR, CCPA, Personal data, Quasi-identifiers]
---
# Privacy is engineering work

> A table can be perfectly secured and still break privacy rules: the wrong colleagues read it, it keeps data nobody needs, and nobody can delete one person from it. This lesson turns privacy from a legal word into a list of things you build and test.

**The one idea to remember:** privacy is not a certificate. It is a set of controls on **your** tables that **find**, **limit**, **delete** and **prove**, and each of them can be checked with a query.

## 🧭 Four words, four questions

People use these words as if they meant the same thing. Each one answers a different question.

```viz compare
{"title": "Who asks what",
 "items": [
  {"icon": "🛡️", "title": "Security", "sub": "keep data safe", "color": "blue",
   "points": ["Is the data protected from people who should not reach it?", "Grants, encryption, network rules"]},
  {"icon": "🗂️", "title": "Governance", "sub": "know your data", "color": "teal",
   "points": ["What do we hold, where, and who is accountable?", "Catalog, owners, tags, lineage"]},
  {"icon": "⚖️", "title": "Compliance", "sub": "meet obligations", "color": "amber",
   "points": ["Which laws apply, and can we show we follow them?", "Audits, reports, contracts"]},
  {"icon": "🔏", "title": "Privacy", "sub": "this course", "color": "purple",
   "points": ["Do we handle **personal data** fairly, and respect each person's rights?", "Uses the other three, adds purpose and lifecycle"]}
 ]}
```

Security is necessary but not enough. A secured table can still show salaries to every analyst, or keep a customer who asked to be deleted.

```docs
Compliance on Databricks | https://docs.databricks.com/aws/en/security/privacy/
Security and compliance | https://docs.databricks.com/aws/en/security/
```

```sim privacy-storyboard#pillars
title: Privacy, security, governance, compliance
height: 640
caption: Sort each statement into the right bucket, then check.
```

## 🔄 Identify, protect, manage, verify

The course is one lifecycle that you apply to personal data. Each lesson sits in one phase.

```viz flow
{"title": "The privacy lifecycle",
 "nodes": [{"icon": "🔍", "title": "Identify", "sub": "find personal data", "color": "blue", "items": ["profiling", "Data Classification", "tags"]},
           {"icon": "🛡️", "title": "Protect", "sub": "limit who sees what", "color": "purple", "items": ["views, filters, masks", "ABAC policies", "hash, token, encrypt"]},
           {"icon": "🗑️", "title": "Manage", "sub": "correct and delete", "color": "amber", "items": ["DELETE + purge", "propagate downstream"]},
           {"icon": "🧾", "title": "Verify", "sub": "prove it worked", "color": "green", "items": ["audit log", "lineage", "tags, history"]}],
 "edges": ["tags drive controls", "controls need a lifecycle", "every step leaves evidence"],
 "steps": [
  {"label": "Identify", "focus": [0], "note": "You cannot mask, filter or erase a column nobody has found. Discovery comes first and must be repeatable."},
  {"label": "Protect", "focus": [1], "note": "Hide or transform personal data **by purpose**: an analyst gets trends, HR gets names."},
  {"label": "Manage", "focus": [2], "note": "People change, leave, and ask to be forgotten. Deleting from Delta needs more than one `DELETE`."},
  {"label": "Verify", "focus": [3], "note": "An auditor asks: show me. Every demo of this course ends with a query that proves the control."}
 ]}
```

```docs
Data governance with Unity Catalog | https://docs.databricks.com/aws/en/data-governance/unity-catalog/
```

## 📜 GDPR principles as requirements

GDPR (EU) lists principles for personal data. Read each one as a requirement for your pipeline.

| Principle | In plain words | What you build |
|---|---|---|
| Data minimisation | keep only what the purpose needs | drop or generalize columns early |
| Purpose limitation | use data only for the stated reason | per-purpose views, masks, filters |
| Storage limitation | do not keep it forever | retention, erasure, `VACUUM` |
| Integrity and confidentiality | protect it | grants, masks, encryption |
| Accountability | be able to show compliance | tags, audit log, lineage |

The others (lawfulness, fairness, transparency, accuracy) are mostly decided outside the data platform.

```docs
GDPR and CCPA compliance with Delta Lake | https://docs.databricks.com/aws/en/security/privacy/gdpr-delta
```

## 🙋 Rights become queries

GDPR and CCPA (California) give people rights over their data. Each right becomes a technical question.

| Right | Law | Technical question |
|---|---|---|
| Access, portability | both | Can we export everything about person X? |
| Rectification, correction | both | Can we fix X's record everywhere it was copied? |
| Erasure, deletion | both | Can we delete X from every layer, including old file versions? |
| Object, opt out of sale or sharing | both | Can we exclude X from one purpose and keep the rest? |

All four start with the same need: knowing **where** X's data lives. That is why identify comes first.

```docs
Delete records from Delta Lake tables | https://docs.databricks.com/aws/en/security/privacy/gdpr-delta
Data lineage | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage
```

## 🎭 Personal, pseudonymous, anonymous

Watch one employee row lose its identity step by step. Only the last step leaves personal data behind.

```viz table
{"title": "One employee, three levels of identity", "columns": ["level", "who", "email", "salary"],
 "rows": [["raw", "Anna Novak", "anna.novak1@example.com", 33600]],
 "steps": [
  {"label": "Personal", "note": "Direct identifiers: anyone who reads the row knows who it is."},
  {"label": "Pseudonymous", "note": "Name and email replaced by a hash or a token. Whoever holds the key or the token table can link it back. Under GDPR this is **still personal data**.", "upd": {"0": {"level": "pseudonymous", "who": "id 7f3a…", "email": "5d41e2…9c0a"}}},
  {"label": "Anonymous", "note": "Only an aggregate is left, for example the average Junior salary in HU. Nobody can single out Anna. GDPR no longer applies, but this is hard to achieve.", "upd": {"0": {"level": "anonymous", "who": "HU · Junior (n=22)", "email": null, "salary": 37800}}}
 ]}
```

> 🎯 **Exam tip:** hashing or tokenizing an email is **pseudonymization**, not anonymization. The data is still personal data, so masks, grants and erasure still apply.

```docs
Column masks | https://docs.databricks.com/aws/en/data-governance/unity-catalog/filters-and-masks/
```

## 🧩 Direct and quasi-identifiers

A **direct identifier** names a person by itself: name, email, national id. A **quasi-identifier** is harmless alone but identifying in combination: birth year, postal code, job level, hire date.

```viz tree
{"title": "dim_customer, by identifying power",
 "root": {"icon": "🛒", "label": "dim_customer", "sub": "500 customers", "color": "navy", "children": [
   {"icon": "🪪", "label": "direct identifiers", "sub": "mask or drop", "color": "red", "children": [
     {"icon": "🔤", "label": "customer_name", "color": "red"}, {"icon": "📧", "label": "email", "color": "red"}]},
   {"icon": "🧩", "label": "quasi-identifiers", "sub": "generalize", "color": "amber", "children": [
     {"icon": "🎂", "label": "birth_year", "color": "amber"}, {"icon": "📮", "label": "postal_code", "color": "amber"}]},
   {"icon": "📊", "label": "analytical", "sub": "usually fine", "color": "green", "children": [
     {"icon": "🌍", "label": "region", "color": "green"}, {"icon": "🏷️", "label": "segment", "color": "green"}]}]}}
```

Masking only the direct identifiers is a common mistake. The next cell shows why.

```docs
Supported classification tags | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-classification-tags
```

## 🧪 Try it: two harmless columns

For each column set, count the customers who are **alone** in their group. A group of one is a person you can single out.

```sql run
-- How many customers are unique on each combination of columns?
WITH g AS (
  SELECT 'birth_year' AS columns_used, count(*) OVER (PARTITION BY birth_year) AS group_size FROM dim_customer
  UNION ALL
  SELECT 'postal_code', count(*) OVER (PARTITION BY postal_code) FROM dim_customer
  UNION ALL
  SELECT 'birth_year + postal_code', count(*) OVER (PARTITION BY birth_year, postal_code) FROM dim_customer)
SELECT columns_used, count(*) AS customers, count_if(group_size = 1) AS unique_customers
FROM g GROUP BY columns_used ORDER BY unique_customers;
```

Expected: `birth_year` **0** unique of 500, `postal_code` **470**, `birth_year + postal_code` **500**. Every customer is unique on the pair: with a postal code and a birth year from another source, a "nameless" table names everyone. The lab generalizes both columns until no group has fewer than 3 people.

```docs
Window functions | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-window-functions
```

## ❓ Six questions for every column

The course runs the same short decision model on every technique. Step through it.

```viz timeline
{"title": "The privacy decision model",
 "items": [
  {"label": "1", "title": "What is sensitive here?", "sub": "identify", "color": "blue", "note": "Profiling, Data Classification, tags. Lessons 2 and the first lab."},
  {"label": "2", "title": "Why is it needed?", "sub": "protect", "color": "purple", "note": "The purpose decides the control. No purpose, no column: drop it."},
  {"label": "3", "title": "Who may see the original?", "sub": "protect", "color": "purple", "note": "A group of exceptions. Everyone else gets a mask, a filter or nothing."},
  {"label": "4", "title": "Must it still join?", "sub": "protect", "color": "purple", "note": "If yes: keyed hash or token. If no: NULL, constant or generalize."},
  {"label": "5", "title": "Where did it spread?", "sub": "manage", "color": "amber", "note": "Lineage shows every downstream table a deletion must reach."},
  {"label": "6", "title": "How do we delete and prove it?", "sub": "verify", "color": "green", "note": "An empty query for the person, a purge in the history, an audit event."}
 ]}
```

```docs
Data lineage | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage
Audit log system table | https://docs.databricks.com/aws/en/admin/system-tables/audit-logs
```

## 🏛️ Certified platform, your responsibility

Databricks holds certifications such as ISO 27001 and SOC 2 Type II for **its platform**. It helps you meet GDPR, CCPA or HIPAA, but cannot certify **your tables**.

- ✅ Databricks: a secure platform and the controls in this course.
- ✅ You: finding personal data, choosing controls, deleting, keeping evidence.
- ❌ A certificate does not prove that an email is masked in your gold table.

The current list is in the Trust Center. Legal questions go to your data protection officer.

```docs
Databricks Trust Center | https://www.databricks.com/trust
Compliance on Databricks | https://docs.databricks.com/aws/en/security/privacy/
```

## ⚠️ Common mistakes

- ❌ "The table is secured, so we are compliant." Access control decides who opens the table, not which columns are personal or how long they stay.
- ❌ Calling a hashed email anonymous. It is pseudonymous: still personal data.
- ❌ Masking names and emails but leaving birth date and postal code. Quasi-identifiers re-identify people in combination.
- ❌ Deleting from bronze only. Copies in silver, gold, old file versions and exports also count.
- ✅ Every control ends with a query that proves it.

## 🧭 Cheat sheet

| Term | Meaning |
|---|---|
| Direct identifier | identifies alone: name, email, national id |
| Quasi-identifier | identifies in combination: birth year + postal code |
| Pseudonymization | replaced, but linkable with a key or table: still personal data |
| Anonymization | nobody can be singled out: no longer personal data |
| Lifecycle | identify → protect → manage → verify |
