---
title: "Advanced data quality: NULLs, drift and inverse-logic quarantine"
summary: Learn why a rule that returns NULL lies in the metrics, write NULL-tolerant and NULL-strict rules, catch the garbage TRY_CAST hides, build a bronze layer that survives new columns (schemaHints, rescue mode, _rescued_data), and design a quarantine that keeps every row. You test it all on the two sales files of the next demo.
icon: 🕳️
level: Advanced
minutes: 20
group: Advanced data quality
kind: lesson
tags: [Declarative Pipelines, Expectations, Data quality, Schema evolution, Auto Loader, Quarantine]
---
# Advanced data quality: NULLs, drift and inverse-logic quarantine

> The sales team sends a second file. It has three new columns, a discount of 120%, a quantity written as `two`, and eight orders without a shipping cost that are perfectly fine. Warn, drop and fail are only the actions. This lesson is about the rules behind them, and about a bronze layer that does not break when the file changes.

**The one idea to remember:** every rule must say **what NULL means**. Write it into the rule (`IS NULL OR ...` or `IS NOT NULL AND ...`), keep bronze as text so nothing is lost, and route rows with a flag that can never be NULL: then **bronze = valid + quarantine**, row for row.

## 🔍 What the basic rules miss

Recap: `EXPECT (cond)` warns, `DROP ROW` drops, `FAIL UPDATE` stops the flow. `IS NOT NULL` only proves that a value is there. The second sales file breaks the rules in ways it cannot see.

| Value in `sales_part_0002.csv` | Problem | `IS NOT NULL` catches it? |
|---|---|---|
| `discount_pct = 120`, `-5` | range | ❌ |
| `order_date = 2031-01-15` | impossible date | ❌ |
| `shipping_cost = 0`, `250` | range, cross-field sense | ❌ |
| `qty = 'two'` | format: not a number | ❌ (it is not NULL) |
| `shipping_cost` empty | optional: allowed | ❌ (a naive range rule flags it) |

Write **one rule per `CONSTRAINT`**: the event log reports per rule, so you see which problem grew.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 🕳️ The NULL trap

The docs say a constraint "must evaluate to true or false for each record". In SQL, `NULL BETWEEN 0 AND 100` is **NULL**. A NULL result is not TRUE, so the row counts as **failed**: it inflates the metric, and `DROP ROW` drops it.

```viz table
{"title": "valid_shipping on four orders", "columns": ["order_id", "shipping_cost", "naive: BETWEEN 0.01 AND 99.99", "tolerant: IS NULL OR ..."],
 "rows": [["SO-10042", 4.9, "", ""], ["SO-10041", null, "", ""], ["SO-10001", null, "", ""], ["SO-10070", 250, "", ""]],
 "steps": [
  {"label": "Input", "note": "SO-10041 simply has no shipping cost. SO-10001 is from file 1, which had **no shipping_cost column at all**."},
  {"label": "Naive rule", "note": "Two NULL results count as failures: **3 violations, 2 of them false alarms**. With DROP ROW you would lose two good orders.", "upd": {"0": {"naive: BETWEEN 0.01 AND 99.99": "TRUE"}, "1": {"naive: BETWEEN 0.01 AND 99.99": "NULL → fail"}, "2": {"naive: BETWEEN 0.01 AND 99.99": "NULL → fail"}, "3": {"naive: BETWEEN 0.01 AND 99.99": "FALSE → fail"}}, "hl": [1, 2, 3]},
  {"label": "Tolerant rule", "note": "`shipping_cost IS NULL OR (shipping_cost > 0 AND shipping_cost < 100)` is TRUE or FALSE, never NULL. **1 violation**: the real one.", "upd": {"0": {"tolerant: IS NULL OR ...": "TRUE"}, "1": {"tolerant: IS NULL OR ...": "TRUE"}, "2": {"tolerant: IS NULL OR ...": "TRUE"}, "3": {"tolerant: IS NULL OR ...": "FALSE → fail"}}, "hl": [3]}
 ]}
```

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
NULL semantics | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-null-semantics
```

## 🎮 NULLs and a column that arrives late

A column appears in file 3. Read the files, switch on the schema hint, then switch the rule to the NULL-tolerant one and watch the violation count.

```sim pipelines-storyboard#nulls
title: NULL-tolerant rules and schema drift
height: 720
caption: Read all three files, turn on schemaHints, then compare the naive and the NULL-tolerant rule. Only o5 (120) is really wrong.
```

## 🧷 NULL-tolerant or NULL-strict: decide per column

The rules of `pipelines/quality/silver.sql`. Each one states its NULL policy.

```viz code
title: pipelines/quality/silver.sql (the rules)
lang: sql
---
CONSTRAINT has_customer     EXPECT (customer_id IS NOT NULL),
CONSTRAINT has_sku          EXPECT (sku IS NOT NULL),
CONSTRAINT valid_qty        EXPECT (qty IS NOT NULL AND qty > 0),
CONSTRAINT valid_discount   EXPECT (discount_pct IS NULL OR discount_pct BETWEEN 0 AND 100),
CONSTRAINT valid_order_date EXPECT (order_date IS NULL OR order_date BETWEEN DATE'2024-01-01' AND DATE'2026-12-31'),
CONSTRAINT valid_shipping   EXPECT (shipping_cost IS NULL OR (shipping_cost > 0 AND shipping_cost < 100))
---
1-2 | required | A missing key is the problem itself. The rule is only about presence.
3 | NULL-strict | `IS NOT NULL AND ...`: a missing (or unparsable) quantity is FALSE, not NULL.
4 | NULL-tolerant | No discount is fine. If there is one, it must be 0 to 100.
5 | tolerant range | Catches 2031. Debatable: is a missing order date fine? Here a timestamp exists too.
6 | tolerant, two bounds | 0 and 250 fail; 8 empty shipping costs in file 2 and all 40 rows of file 1 pass.
```

> 🎯 **Exam tip:** "a new optional column produces thousands of violations on old rows" means the rule is not NULL-tolerant. The fix is `col IS NULL OR <check>` (or `CASE WHEN col IS NOT NULL THEN <check> ELSE TRUE END`), not a different `ON VIOLATION` action and not a full refresh.

```docs
Expectation recommendations and advanced patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## 🎭 TRY_CAST hides garbage as NULL

Silver converts text with `TRY_CAST`: `'two'` becomes NULL instead of failing the update. But a NULL-tolerant rule then **passes** it, because it cannot tell "empty in the file" from "garbage in the file".

| `qty` in the file | `TRY_CAST(qty AS INT)` | `qty IS NULL OR qty > 0` | `qty IS NOT NULL AND qty > 0` |
|---|---|---|---|
| `3` | 3 | ✅ pass | ✅ pass |
| *(empty)* | NULL | ✅ pass | ❌ fail |
| `two` | NULL | ⚠️ **pass: garbage slips through** | ❌ fail |

Two ways out: make the rule strict when the column is required (`valid_qty` above), or keep the raw text and check it too. For an optional column: `discount_raw IS NULL OR TRY_CAST(discount_raw AS DOUBLE) IS NOT NULL` means "empty, or a real number". The pipeline keeps `qty_raw` so the quarantine can say `Invalid qty: two`.

```docs
try_cast function | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_cast
```

## 🧱 A bronze layer that never rejects

Bronze must accept every file, whatever is in it. `pipelines/quality/bronze.sql` uses three options:

```sql
FROM STREAM read_files('${source}/sales/orders', format => 'csv', header => true,
  inferColumnTypes    => false,                                    -- every column is a STRING
  schemaHints         => 'order_status STRING, shipping_cost STRING', -- announced columns exist from day one
  schemaEvolutionMode => 'rescue')                                 -- unknown columns go to _rescued_data
```

- **All STRING**: `'two'` or `'12,5'` cannot cause a type mismatch. Types are silver's job (`TRY_CAST`).
- **schemaHints** can add a column that is not in the files yet: rows of file 1 get NULL, and silver's code works before the source team ships.
- **`_rescued_data`**: a JSON string with the columns that did not fit, plus the source file path. Nothing is lost; you read it later with `_rescued_data:gift_wrap`.

```docs
Schema inference and evolution in Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🔀 schemaEvolutionMode: four answers to a new column

```viz compare
{"title": "File 2 arrives with gift_wrap, a column nobody announced",
 "items": [
  {"icon": "🔄", "title": "addNewColumns", "sub": "the default", "color": "blue", "points": ["schema gets the new column", "the stream **fails**, then restarts with it", "a pipeline retries the flow for you", "⚠️ silver's fixed column list may break"]},
  {"icon": "🛟", "title": "rescue", "sub": "our bronze", "color": "green", "points": ["schema never changes", "never fails", "new columns land in `_rescued_data`", "✅ promote a column later, on purpose"]},
  {"icon": "🛑", "title": "failOnNewColumns", "sub": "strict contract", "color": "red", "points": ["the stream fails and stays failed", "until you change the schema or remove the file", "for sources with a signed contract"]},
  {"icon": "🙈", "title": "none", "sub": "ignore", "color": "gray", "points": ["never fails", "new columns are **dropped silently**", "unless a rescued data column is set", "❌ rarely what you want"]}
 ]}
```

> 🎯 **Exam tip:** "the stream must never stop on a new column, and no data may be lost" is `rescue` (or a schema hint, if the column is known in advance). `addNewColumns` evolves the schema but stops the stream once per change.

```docs
Schema inference and evolution in Auto Loader | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/auto-loader/schema
```

## 🧪 Try it: two deliveries, two headers

The demo pipeline reads `sales/orders/`. Its second file still waits in `staging/`. Compare the two before any pipeline sees them.

```python run
# Compare the columns and the inferred types of the two sales files
f1 = spark.sql(f"SELECT * FROM read_files('{VOLUME_PATH}/sales/orders/part_0001.csv', format => 'csv', header => true)")
f2 = spark.sql(f"SELECT * FROM read_files('{VOLUME_PATH}/staging/sales_part_0002.csv', format => 'csv', header => true)")
t1, t2 = dict(f1.dtypes), dict(f2.dtypes)
print("file 1:", len(f1.columns), "columns   file 2:", len(f2.columns), "columns")
print("only in file 2:", [c for c in f2.columns if c not in t1])
print("same column, other type:", {c: (t1[c], t2[c]) for c in t2 if c in t1 and t1[c] != t2[c]})
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")   # for the SQL cells below
```

Expected: file 2 adds `order_status`, `shipping_cost` and `gift_wrap`, and `qty` changes from `int` to `string` (because of `two`). With inferred types, that one value would turn into a type mismatch. Bronze reads everything as text to avoid that.

```sql run
-- File 2 as bronze sees it (all STRING), and what TRY_CAST makes of it
SELECT order_id, qty AS qty_raw, TRY_CAST(qty AS INT) AS qty, discount_pct, shipping_cost, gift_wrap
FROM read_files(vol || '/staging/sales_part_0002.csv', format => 'csv', header => true, inferColumnTypes => false)
WHERE TRY_CAST(qty AS INT) IS NULL OR discount_pct IS NULL OR shipping_cost IS NULL
ORDER BY order_id;
```

Expected: **13 rows**. SO-10074 has `qty_raw = two` and `qty` NULL. The other 12 just have an empty discount (5) or shipping cost (8; SO-10053 has both): a NULL-tolerant rule must let them pass.

```docs
read_files | https://docs.databricks.com/aws/en/sql/language-manual/functions/read_files
```

## 🗃️ Quarantine with inverse logic, in one table

A second table with `WHERE NOT (rules)` works, but the rules then live in two places. The course pipeline keeps **one** table with every row, a flag and the reasons, and splits it.

```viz flow
{"title": "pipelines/quality: the inverse-logic flow",
 "nodes": [
  {"icon": "🥉", "title": "sdpx_sales_bronze", "sub": "all STRING + _rescued_data", "color": "bronze"},
  {"icon": "🔤", "title": "sdpx_sales_typed", "sub": "TRY_CAST, keeps qty_raw", "color": "silver"},
  {"icon": "⚖️", "title": "sdpx_sales_checked", "sub": "WARN rules + is_quarantined + quarantine_reason", "color": "amber"},
  {"icon": "✅", "title": "sdpx_sales_valid", "sub": "WHERE NOT is_quarantined", "color": "green"},
  {"icon": "🧯", "title": "sdpx_sales_quarantine", "sub": "WHERE is_quarantined", "color": "red"}
 ],
 "edges": ["types", "judge", "split", "split"],
 "steps": [
  {"label": "Keep", "focus": [0, 1], "note": "Nothing is rejected yet. Unparsable values become NULL, the raw text stays next to them."},
  {"label": "Judge", "focus": [2], "note": "The rules are **WARN only**: they count, they never remove. The flow computes the flag from the **same** conditions, so metrics and routing agree."},
  {"label": "Explain", "focus": [2], "note": "`quarantine_reason` lists every broken rule (`Missing customer_id; Invalid discount_pct`), so the source team knows what to fix."},
  {"label": "Split", "focus": [3, 4], "note": "Two streaming tables filter on the flag. The promise you can test: **checked = valid + quarantine**."}
 ]}
```

Why WARN on `sdpx_sales_checked`? With `DROP ROW` the bad rows would be gone **before** they get a flag, and the quarantine would stay empty.

```docs
Expectation recommendations and advanced patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## 🕳️ The NOT(NULL) hole and coalesce

If one rule is NULL and the others TRUE, the AND is NULL, and `NOT NULL` is NULL. `WHERE flag` and `WHERE NOT flag` both skip the row.

```sql run
-- Four rows, a naive flag and a NULL-safe flag
WITH t AS (
  SELECT * FROM VALUES ('A', 2, 10.0), ('B', -1, 5.0), ('C', NULL, 10.0), ('D', NULL, 150.0)
               AS t(order_id, qty, discount_pct)),
f AS (
  SELECT *,
         NOT (qty > 0 AND (discount_pct IS NULL OR discount_pct BETWEEN 0 AND 100))              AS flag_naive,
         NOT coalesce(qty > 0 AND (discount_pct IS NULL OR discount_pct BETWEEN 0 AND 100), FALSE) AS flag_safe
  FROM t)
SELECT *, CASE WHEN flag_naive THEN 'quarantine' WHEN NOT flag_naive THEN 'valid' ELSE 'NOWHERE' END AS naive_route
FROM f ORDER BY order_id;
```

Expected: C has `flag_naive` NULL and goes **nowhere**. D is caught anyway, because `NULL AND FALSE` is FALSE. `flag_safe` sends C to quarantine. In `silver.sql` every rule is already NULL-safe, so the `coalesce` never fires today: it is a seatbelt for the next rule somebody adds.

```docs
coalesce function | https://docs.databricks.com/aws/en/sql/language-manual/functions/coalesce
```

## 🧭 DROP ROW, quarantine or FAIL UPDATE?

| Situation | Choose | Why |
|---|---|---|
| Bad rows are useless and nobody will fix them | `DROP ROW` | one table, counts in the event log |
| Someone must fix and resend, or audit asks "which rows?" | quarantine (WARN + flag) | every row kept, with a reason |
| "This can never happen": the source is broken | `FAIL UPDATE` | the flow stops and commits nothing; a person looks |
| You are still learning the data | WARN only | measure first, decide later |

A good layout combines them: `FAIL UPDATE` on the few impossible things (no sequence column, a corrupt key), quarantine for business rules, WARN for "suspicious".

```sim pipelines-storyboard#quarantine
title: Quarantine with inverse logic
height: 680
caption: Route all eight trips and find t5, which lands nowhere. Turn on NOT COALESCE(rules, FALSE), then read the DROP ROW vs quarantine page.
```

## 🐍 Reusable rule sets in Python

In Python the rules are a dictionary, so the flag and the reasons are **generated** from the rules: one source of truth. Display-only:

```python
from pyspark import pipelines as dp
from pyspark.sql import functions as F

RULES = {"has_customer":   "customer_id IS NOT NULL",
         "valid_qty":      "qty IS NOT NULL AND qty > 0",
         "valid_discount": "discount_pct IS NULL OR discount_pct BETWEEN 0 AND 100"}
ALL_OK = " AND ".join(f"({c})" for c in RULES.values())

@dp.table(name="sales_checked")
@dp.expect_all(RULES)                                  # WARN: metrics per rule, every row kept
def sales_checked():
    return (spark.readStream.table("sales_typed")
            .withColumn("is_quarantined", F.expr(f"NOT coalesce({ALL_OK}, FALSE)"))
            .withColumn("quarantine_reason", F.concat_ws("; ",
                *[F.when(~F.expr(f"coalesce({c}, FALSE)"), F.lit(n)) for n, c in RULES.items()])))

@dp.table(name="sales_clean_simple")
@dp.expect_all_or_drop(RULES)                          # the same rules, as a plain drop filter elsewhere
def sales_clean_simple():
    return spark.readStream.table("sales_typed")
```

The dictionary can also come from a Delta table of rules, so data owners maintain them without touching code.

```docs
Python expectations | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-expectations
Expectation recommendations and advanced patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## Exercise 1: predict the event log

Before the demo runs the pipeline, predict what each WARN rule will count on file 2. Compute it with `count_if` over the staged file. The exercises notebook needs its own `vol` variable:

```python run
# Give the SQL cells the path of your volume
spark.sql(f"DECLARE OR REPLACE VARIABLE vol STRING DEFAULT '{VOLUME_PATH}'")
```

```sql todo
-- TODO: read staging/sales_part_0002.csv as STRING (inferColumnTypes => false), TRY_CAST qty, discount_pct,
--       order_date and shipping_cost, then count the rows that fail each of the six rules of silver.sql
--       and the rows that fail at least one.
```

```sql solution
WITH typed AS (
  SELECT customer_id, sku, TRY_CAST(qty AS INT) AS qty, TRY_CAST(discount_pct AS DOUBLE) AS discount_pct,
         TRY_CAST(order_date AS DATE) AS order_date, TRY_CAST(shipping_cost AS DOUBLE) AS shipping_cost
  FROM read_files(vol || '/staging/sales_part_0002.csv', format => 'csv', header => true, inferColumnTypes => false)),
r AS (
  SELECT customer_id IS NOT NULL AS has_customer,
         sku IS NOT NULL AS has_sku,
         qty IS NOT NULL AND qty > 0 AS valid_qty,
         discount_pct IS NULL OR discount_pct BETWEEN 0 AND 100 AS valid_discount,
         order_date IS NULL OR order_date BETWEEN DATE'2024-01-01' AND DATE'2026-12-31' AS valid_order_date,
         shipping_cost IS NULL OR (shipping_cost > 0 AND shipping_cost < 100) AS valid_shipping
  FROM typed)
SELECT count_if(NOT has_customer) AS has_customer, count_if(NOT has_sku) AS has_sku,
       count_if(NOT valid_qty) AS valid_qty, count_if(NOT valid_discount) AS valid_discount,
       count_if(NOT valid_order_date) AS valid_order_date, count_if(NOT valid_shipping) AS valid_shipping,
       count_if(NOT (has_customer AND has_sku AND valid_qty AND valid_discount AND valid_order_date AND valid_shipping)) AS bad_rows
FROM r;
-- 3, 1, 1, 3, 1, 2 = 11 violations, but only 10 bad rows: SO-10078 breaks two rules.
-- Every rule is NULL-safe, so NOT (...) is never NULL and count_if counts exactly.
```

## ⚠️ Common mistakes

- ❌ A range rule without a NULL policy (`x BETWEEN 0 AND 100`): false alarms, and `DROP ROW` silently drops good rows.
- ❌ A NULL-tolerant rule on a `TRY_CAST` column that is required: `'two'` passes as "missing".
- ❌ `DROP ROW` on the table that computes the quarantine flag: the bad rows vanish before they are flagged.
- ❌ `schemaEvolutionMode => 'none'` "so it never fails": unknown columns disappear without a trace.
- ✅ Bronze all STRING with hints and rescue; types and rules in silver; prove `checked = valid + quarantine` after every run.

## 🧭 Cheat sheet

| Goal | Write |
|---|---|
| Required value | `col IS NOT NULL AND <check>` |
| Optional value | `col IS NULL OR <check>` |
| Garbage vs empty | keep `col_raw`; `col_raw IS NULL OR TRY_CAST(col_raw AS T) IS NOT NULL` |
| Column known in advance | `schemaHints => 'col STRING'` |
| Never fail, never lose | `inferColumnTypes => false`, `schemaEvolutionMode => 'rescue'`, read `_rescued_data:field` |
| Flag that cannot be NULL | `NOT coalesce(rule1 AND rule2 ..., FALSE)` with WARN rules, then split |
