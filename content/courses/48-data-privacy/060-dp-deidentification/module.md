---
title: "Demo: de-identify data with hashing, tokens and encryption"
summary: Change the stored value instead of hiding it at query time. Build a peppered sha2 pseudonym that still joins, break an unsalted hash in one query, keep a token vault, encrypt a national id with aes_encrypt, and generalise birth year and postal code. For each technique, decide if it can be reversed, if it joins, and if it is still personal data.
icon: 🥸
level: Advanced
minutes: 30
group: Protect
kind: demo
tags: [Data privacy, Pseudonymization, sha2, aes_encrypt, Secrets, Tokenization]
---
# Demo: de-identify data with hashing, tokens and encryption

> A column mask hides a value from some readers, but the real value is still stored. An analytics copy that leaves the protected zone needs more: a stored value that lets analysts join and count without knowing who is behind each row.

**The one idea to remember:** ask three questions of every technique: **can it be reversed**, **does it still join**, and **is it still personal data**? Hashing, tokens and encryption all answer the last one with **yes**: they are pseudonymization, not anonymization.

## 🧭 Pseudonymous is not anonymous

Every technique in this demo changes the stored value, and every one except generalisation keeps a way back to the person: a pepper, a vault or a key. That makes the result **pseudonymous**: still personal data, still under access control, still in scope for erasure and audit.

```viz compare
{"title": "Still personal data?",
 "items": [
  {"icon": "🥸", "title": "Pseudonymised", "sub": "hash, token, ciphertext", "color": "amber", "points": ["⚠️ a key, pepper or vault leads back", "⚠️ quasi-identifiers may still single out", "❌ still personal data: access control, erasure, audit"]},
  {"icon": "🌫️", "title": "Generalised", "sub": "decades, regions, rounded", "color": "teal", "points": ["✅ no single person per group", "⚠️ less detail for analysts", "⚠️ check group sizes again after each new column"]},
  {"icon": "🫥", "title": "Anonymous", "sub": "no reasonable way back", "color": "green", "points": ["✅ no key exists", "✅ identifiers removed, the rest coarse", "⚠️ an assessment for your DPO, not a function"]}
 ]}
```

## ✂️ Minimise first

The cheapest protection is a column you never copy. An analytics copy of `dim_customer` needs region, segment and an age range, not the name, email or exact postal code.

```sql run
-- What the source holds, and what the analytics copy really needs
SELECT customer_id, customer_name, email, birth_year, postal_code, region, segment
FROM dim_customer
ORDER BY customer_id
LIMIT 5;
```

Three columns are **direct identifiers** (`customer_name`, `email`, and `customer_id` as a key back to the source). Two are **quasi-identifiers** (`birth_year`, `postal_code`): harmless alone, identifying together. The rest of this demo deals with both kinds.

```docs
GDPR and CCPA compliance with Delta Lake | https://docs.databricks.com/aws/en/security/privacy/gdpr-delta
```

## #️⃣ A pseudonym that still joins

`sha2` is deterministic: the same input always gives the same 64-character hex string. Hash `customer_id` with the same secret **pepper** in both tables and the join still works.

```viz flow
{"title": "customer_id 42 becomes a join key nobody can read",
 "nodes": [{"icon": "🪪", "title": "customer_id", "sub": "42", "color": "red"},
           {"icon": "🧂", "title": "+ pepper", "sub": "secret, same for all rows", "color": "amber"},
           {"icon": "#️⃣", "title": "sha2(..., 256)", "sub": "one-way function", "color": "purple"},
           {"icon": "🔑", "title": "customer_key", "sub": "9f3c...e1 (64 hex chars)", "color": "teal"}],
 "edges": ["concat", "hash", "store"],
 "steps": [{"label": "Input", "focus": [0], "note": "The real key points straight back to the person in `dim_customer`."},
           {"label": "Pepper", "focus": [0, 1], "note": "A long random string kept in a **secret**, never in the data or the notebook."},
           {"label": "Hash", "focus": [2], "note": "SHA-256 cannot be run backwards. Same input and pepper, same output, in every table."},
           {"label": "Join", "focus": [3], "note": "Orders and customers join on `customer_key`. Nobody without the pepper can rebuild it from an id."}]}
```

```docs
sha2 function | https://docs.databricks.com/aws/en/sql/language-manual/functions/sha2
```

## 🧪 Build the pseudonymised copies

The demo uses a **literal pepper** so it runs anywhere. That is fine for a demo and wrong for production: the next sections show why and what to do instead.

```sql run
-- Pseudonymise customer_id in both tables with the same pepper, then join on it
CREATE OR REPLACE TABLE dp_customer_pseudo AS
SELECT sha2(concat(CAST(customer_id AS STRING), 'demo-pepper-not-for-production'), 256) AS customer_key,
       region, segment, birth_year
FROM dim_customer;

CREATE OR REPLACE TABLE dp_orders_pseudo AS
SELECT order_id, order_date,
       sha2(concat(CAST(customer_id AS STRING), 'demo-pepper-not-for-production'), 256) AS customer_key,
       product_id, quantity, discount, status
FROM fact_orders;

SELECT c.region, count(DISTINCT o.customer_key) AS customers, count(*) AS orders
FROM dp_orders_pseudo o JOIN dp_customer_pseudo c USING (customer_key)
GROUP BY c.region ORDER BY orders DESC;
```

Expected: 4 regions, **500** customers and **60,000** orders in total (EMEA 215 customers and 25,645 orders first). Every order found its customer: the join survived, the identity did not travel.

## 🔓 Break an unsalted hash in one query

A hash without a secret only looks safe. If the attacker can guess the input format, they hash every guess and compare.

```sql run
-- Hash the email with no pepper, then play the attacker: hash 1,000 guessed emails and match
CREATE OR REPLACE TABLE dp_customer_bad AS
SELECT sha2(email, 256) AS email_hash, region, segment FROM dim_customer;

WITH guesses AS (
  SELECT format_string('customer%04d@example.com', id) AS guess
  FROM (SELECT explode(sequence(1, 1000)) AS id)
)
SELECT count(*) AS re_identified
FROM dp_customer_bad b
JOIN guesses g ON b.email_hash = sha2(g.guess, 256);
```

Expected: **500**, every customer re-identified in a second. Real emails, phone numbers and national ids are just as guessable. The pepper is what the attacker cannot guess, so it must stay out of the data, the code and the query history.

```sim privacy-storyboard#deid
title: De-identification bench
height: 720
caption: Type an email, compare the techniques, then run the dictionary attack.
```

## 🔐 The pepper belongs in a secret

Keep the pepper (and the encryption key) in a secret scope and read it with `secret(scope, key)`; output is redacted on a best-effort basis. Only principals with **READ** on the scope can rebuild a pseudonym or decrypt. Put the decrypt in a view or mask so one group is the only caller.

```bash
databricks secrets create-scope dp_privacy
databricks secrets put-secret --json '{"scope": "dp_privacy", "key": "pepper", "string_value": "<a long random string>"}'
databricks secrets put-acl dp_privacy dp_privacy_engineers READ
```

```sql
-- Display-only: the pepper and an AES key (made with: openssl rand -base64 32) read from the scope
SELECT sha2(concat(CAST(customer_id AS STRING), secret('dp_privacy', 'pepper')), 256) AS customer_key
FROM dim_customer;

SELECT CAST(aes_decrypt(unbase64(national_id_enc),
                        unbase64(secret('dp_privacy', 'aes_key')), 'GCM') AS STRING) AS national_id
FROM dp_employee_secure;
```

> Display-only: scopes and ACLs are usually set up by an admin. `try_secret` returns NULL when a secret is missing. Rotating the pepper changes every pseudonym.

```docs
secret function | https://docs.databricks.com/aws/en/sql/language-manual/functions/secret
Workspace secret scopes | https://docs.databricks.com/aws/en/security/secrets/workspace-secret-scopes
```

## 🎟️ Tokens: reversible, but only in the vault

Sometimes the business must get back to the person, for example to email a prize winner. A **token vault** maps each value to a random token. Analytics tables hold only the token; the vault sits in a schema with its own, much smaller set of readers.

```viz table
{"title": "dp_token_vault (restricted) and dp_employee_tokens (analytics)", "columns": ["email", "email_token", "level", "country"],
 "rows": [["anna.novak1@example.com", null, "Junior", "HU"], ["anna.schmidt2@example.com", null, "Junior", "HU"], ["olga.novak3@example.com", null, "Senior", "DE"]],
 "steps": [
  {"label": "Source", "note": "The real email, next to the columns analysts need."},
  {"label": "Vault", "note": "`uuid()` gives each email a random token, stored once in the vault. No formula links the two.", "upd": {"0": {"email_token": "4be1...07"}, "1": {"email_token": "c93a...5d"}, "2": {"email_token": "0f72...b8"}}},
  {"label": "Analytics copy", "note": "The analytics table keeps only the token. Hashing every guess gets an attacker nothing.", "upd": {"0": {"email": "(not copied)"}, "1": {"email": "(not copied)"}, "2": {"email": "(not copied)"}}},
  {"label": "Reverse", "note": "Joining back to the vault on `email_token` returns the email, but only for readers of the vault.", "hl": [0]}
 ]}
```

## 🧪 Build the vault and the analytics copy

The vault would live in its own schema in production. Here both tables sit in the course schema.

```sql run
-- A vault with one random token per email, and an analytics table that holds only the token
CREATE OR REPLACE TABLE dp_token_vault AS
SELECT email, uuid() AS email_token FROM employees;

CREATE OR REPLACE TABLE dp_employee_tokens AS
SELECT v.email_token, e.department_id, e.level, e.country
FROM employees e JOIN dp_token_vault v USING (email);

-- Reversal: possible only with SELECT on the vault
SELECT t.email_token, v.email, t.level
FROM dp_employee_tokens t JOIN dp_token_vault v USING (email_token)
LIMIT 3;
```

```docs
uuid function | https://docs.databricks.com/aws/en/sql/language-manual/functions/uuid
```

## 🔒 Encryption: reversible with the key

`aes_encrypt(value, key, mode)` returns BINARY; `base64` makes it a storable string. The key must be **16, 24 or 32 bytes** (AES-128, 192, 256); the default mode is **GCM**. `aes_decrypt` needs the same key and mode; `try_aes_decrypt` returns NULL instead of failing.

```sql run
-- Encrypt national_id with a 32-byte demo key, decrypt it, try a wrong key, encrypt one value twice
CREATE OR REPLACE TABLE dp_employee_secure AS
SELECT employee_id,
       base64(aes_encrypt(national_id, 'demo-key-0123456789abcdef-32byte', 'GCM')) AS national_id_enc,
       level, country
FROM employees;

SELECT employee_id, national_id_enc,
       CAST(aes_decrypt(unbase64(national_id_enc), 'demo-key-0123456789abcdef-32byte', 'GCM') AS STRING) AS national_id,
       CAST(try_aes_decrypt(unbase64(national_id_enc), 'wrong-key-0123456789abcdef-32byt', 'GCM') AS STRING) AS wrong_key
FROM dp_employee_secure ORDER BY employee_id LIMIT 3;

SELECT base64(aes_encrypt('242-23-9935', 'demo-key-0123456789abcdef-32byte', 'GCM')) AS run_1,
       base64(aes_encrypt('242-23-9935', 'demo-key-0123456789abcdef-32byte', 'GCM')) AS run_2;
```

Expected: employee 1 decrypts to `242-23-9935`, `wrong_key` is **NULL**, and `run_1` and `run_2` **differ**: GCM uses a fresh random IV per call, so ciphertext is never a join key.

```docs
aes_encrypt function | https://docs.databricks.com/aws/en/sql/language-manual/functions/aes_encrypt
aes_decrypt function | https://docs.databricks.com/aws/en/sql/language-manual/functions/aes_decrypt
try_aes_decrypt function | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_aes_decrypt
```

## 📉 Generalise the quasi-identifiers

A pseudonym does not help if birth year, postal code and region single a person out. Count how many people share each combination: a group of **1** is a person.

```sql run
-- How many customers are unique on the raw columns, and on coarser ones?
SELECT 'raw: birth_year, postal_code, region' AS columns_kept,
       count_if(n = 1) AS unique_people, min(n) AS smallest_group
FROM (SELECT count(*) AS n FROM dim_customer GROUP BY birth_year, postal_code, region)
UNION ALL
SELECT 'generalised: birth decade, region',
       count_if(n = 1), min(n)
FROM (SELECT count(*) AS n FROM dim_customer GROUP BY floor(birth_year / 10) * 10, region);
```

Expected: raw **500** unique people (everyone), generalised **0**, with the smallest group of **3**. Coarser values (decades, the first digits of a postal code, rounded amounts) close the second route back to a person: linking to outside data.

## ⚠️ Common mistakes

- ❌ `sha2(email, 256)` with no pepper: the attacker hashes guesses, as you did above.
- ❌ A random salt per row when you need a join key: the join breaks.
- ❌ Calling a hashed table "anonymous" and leaving it out of erasure requests.
- ❌ A key or pepper as a literal in code: it lands in Git and query history.
- ✅ Minimise first, then pseudonymise, then generalise what still identifies.

## 🧭 Cheat sheet

| Need | Technique | SQL |
|---|---|---|
| Join, never reverse | peppered hash | `sha2(concat(CAST(id AS STRING), secret('scope', 'pepper')), 256)` |
| Reverse rarely, by a few people | token vault | `uuid()` in a restricted table, join on the token |
| Reverse in place, by key holders | encryption | `aes_encrypt` / `aes_decrypt(..., unbase64(secret(...)), 'GCM')` |
| Stop singling out | generalisation | `floor(birth_year / 10) * 10`, `left(postal_code, 2)` |

```sql
-- Clean-up (optional)
-- DROP TABLE dp_customer_pseudo; DROP TABLE dp_orders_pseudo; DROP TABLE dp_customer_bad;
-- DROP TABLE dp_token_vault; DROP TABLE dp_employee_tokens; DROP TABLE dp_employee_secure;
```
