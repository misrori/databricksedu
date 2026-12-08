---
title: "Demo: data quality with expectations"
summary: Put quality rules on a dataset with expectations that warn, drop rows or fail the update. Feed the pipeline a bad batch and a broken batch, read the metrics, keep the dropped rows in a quarantine table, and fix a failed update.
icon: 🚦
level: Intermediate
minutes: 20
group: Data quality and monitoring
kind: demo
tags: [Declarative Pipelines, Expectations, Data quality, Quarantine]
---
# Demo: data quality with expectations

> The shop's order system has a bad day: a batch arrives with missing customers, zero quantities, an unknown product and a 150% discount. Then a batch without order ids. The rules on silver decide what happens to each row.

**The one idea to remember:** an expectation is a **rule plus an action**. Every rule is checked on every row; the action says whether a failing row is **kept** (warn), **dropped**, or **stops the update** (fail). The counts go to the event log either way.

## 🚦 The syntax

A constraint goes into the parentheses after the dataset name, before `COMMENT`, `TBLPROPERTIES` and `AS`.

```viz code
title: pipelines/retail/silver.sql (the rules)
lang: sql
---
CREATE OR REFRESH STREAMING TABLE sdp_orders_silver (
  CONSTRAINT valid_order_id EXPECT (order_id IS NOT NULL)    ON VIOLATION FAIL UPDATE,
  CONSTRAINT valid_customer EXPECT (customer_id IS NOT NULL) ON VIOLATION DROP ROW,
  CONSTRAINT valid_quantity EXPECT (quantity IS NOT NULL AND quantity BETWEEN 1 AND 20) ON VIOLATION DROP ROW,
  CONSTRAINT known_product  EXPECT (unit_price IS NOT NULL)  ON VIOLATION DROP ROW,
  CONSTRAINT valid_discount EXPECT (discount IS NOT NULL AND discount BETWEEN 0 AND 0.5)
)
COMMENT 'Clean orders with product data and the order amount'
AS SELECT ...
---
2 | FAIL UPDATE | A missing order id means the source is broken. Stop, let a person look.
3-5 | DROP ROW | Leave the row out of silver, count it. The quarantine table keeps a copy.
6 | warn | No `ON VIOLATION`: keep the row, count it. Good for "suspicious but usable".
4 | NULL-safe | `IS NOT NULL AND ...` makes the condition TRUE or FALSE, never NULL.
5 | output columns | Rules see the **output** of the query: `unit_price` comes from the join with products.
```

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## ⚖️ Three actions

```viz compare
{"items": [
 {"icon": "⚠️", "title": "Warn (default)", "sub": "EXPECT (...)", "color": "amber", "points": ["row is written", "failed count in the event log", "for soft rules and monitoring"]},
 {"icon": "🗑️", "title": "Drop", "sub": "ON VIOLATION DROP ROW", "color": "red", "points": ["row is not written", "dropped count in the event log", "for rows you cannot use"]},
 {"icon": "💥", "title": "Fail", "sub": "ON VIOLATION FAIL UPDATE", "color": "navy", "points": ["the flow fails, nothing is committed", "other flows are not affected", "for 'this must never happen'"]}
]}
```

> 🎯 **Exam tip:** know the three clauses by heart. No clause = **warn** (keep and record). `ON VIOLATION DROP ROW` = drop. `ON VIOLATION FAIL UPDATE` = fail. In Python: `@dp.expect`, `@dp.expect_or_drop`, `@dp.expect_or_fail`.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
```

## 🎮 Expectations lab

Choose an action per rule, run the dirty batch, then the batch without an order id. Watch the target, the dropped rows and the metrics.

```sim sdp-storyboard#expect
title: Warn, drop or fail
height: 800
caption: Each expectation counts its own failures; dropped_records counts each dropped row once.
```

## 🐍 Expectations in Python

```python
RULES = {"valid_customer": "customer_id IS NOT NULL",
         "valid_quantity": "quantity IS NOT NULL AND quantity BETWEEN 1 AND 20"}

@dp.table
@dp.expect_or_fail("valid_order_id", "order_id IS NOT NULL")
@dp.expect_all_or_drop(RULES)                      # several rules, one action
@dp.expect("valid_discount", "discount BETWEEN 0 AND 0.5")
def sdp_py_orders_silver():
    return spark.readStream.table("sdp_py_orders_bronze")
```

`expect_all`, `expect_all_or_drop` and `expect_all_or_fail` take a dictionary of rules. Keeping rules in a dictionary lets you reuse them, for example to build the quarantine condition.

```docs
Python expectations | https://docs.databricks.com/aws/en/ldp/developer/ldp-python-ref-expectations
```

## 🧰 Helpers

<!--HELPERS-->

```python run
# The retail pipeline from the first demo (created again if it is missing)
retail_id = make_pipeline("retail", "retail")
```

## 🧪 Land the bad batch

`staging/orders_bad_batch.json` holds 8 orders. Look at it first: which rule does each row break?

```python run
# The bad batch, before it reaches the pipeline
display(spark.sql(f"SELECT * FROM read_files('{VOLUME_PATH}/staging/orders_bad_batch.json', format => 'json') ORDER BY order_id"))
```

Copy it into the orders folder and run an update. ⏳ About 2 to 4 minutes.

```python run
# The source system delivers the bad batch
shutil.copy(f"{VOLUME_PATH}/staging/orders_bad_batch.json", f"{VOLUME_PATH}/retail/fact_orders/orders_bad_batch.json")
run_pipeline(retail_id)
```

## 🔎 Where did each row go?

```sql run
-- Follow the 8 bad-batch orders through the pipeline
SELECT b.order_id, b.customer_id, b.product_id, b.quantity, b.discount, b.status,
       s.amount                     AS in_silver_with_amount,
       q.broken_rule                AS in_quarantine_because
FROM sdp_orders_bronze b
LEFT JOIN sdp_orders_silver s     ON s.order_id = b.order_id
LEFT JOIN sdp_orders_quarantine q ON q.order_id = b.order_id
WHERE b.source_file = 'orders_bad_batch.json'
ORDER BY b.order_id;
```

Expected: bronze +8. Silver +3: orders 900001 and 900008, and **900006** with its 1.5 discount (warn only, so it is kept, and its amount is **negative**). Quarantine +4: 900002 (`valid_customer`), 900003 and 900004 (`valid_quantity`), 900005 (`known_product`). Order 900007 is a TEST order: the `WHERE` filter removes it before any rule sees it, so it is in neither table and in no metric.

> A warning keeps a bad row in silver. Here it produced a negative amount in gold. Decide per rule whether "keep and count" is really acceptable.

## 🗃️ The quarantine pattern

Dropped rows are gone from silver; the event log only has their count. To keep them, add a second streaming table with the **inverse** condition. `pipelines/retail/quarantine.sql` does this, with a `broken_rule` column.

```sim pipelines-storyboard#quarantine
title: Quarantine with inverse logic
height: 640
caption: Every row lands in exactly one place, as long as the conditions never evaluate to NULL.
```

> 🎯 **Exam tip:** there is no automatic quarantine. You build it: either a second table with `NOT (rules)`, or one table with a flag column (`is_quarantined`) and two views on top of it.

```docs
Expectation recommendations and advanced patterns | https://docs.databricks.com/aws/en/ldp/expectation-patterns
```

## 💥 A failed update

`staging/orders_broken_batch.json` has two orders **without** `order_id`. `valid_order_id` is a FAIL rule. ⏳ About 2 to 4 minutes; the expected result is `FAILED`.

```python run
# The broken batch arrives: the silver flow fails
shutil.copy(f"{VOLUME_PATH}/staging/orders_broken_batch.json", f"{VOLUME_PATH}/retail/fact_orders/orders_broken_batch.json")
state = run_pipeline(retail_id)
print("Expected FAILED, got", state)
```

Open the pipeline page: `sdp_orders_silver` is red, with the message that `valid_order_id` was violated. Bronze **did** ingest the two rows (it has no rules). Silver committed **nothing** from this batch and its checkpoint did not move; the gold views were not refreshed.

```docs
Manage data quality with expectations | https://docs.databricks.com/aws/en/ldp/expectations
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## 🔧 Fix it and run again

Decide what the rule should do. Here we downgrade it to `DROP ROW`: rows without an order id are useless, but they should not stop the shop's reporting. Edit `pipelines/retail/silver.sql` in the editor, or let this cell do the same edit.

```python run
# Change valid_order_id from FAIL UPDATE to DROP ROW, then run again (⏳ 2 to 4 minutes)
path = f"{COURSE_DIR}/pipelines/retail/silver.sql"
code = open(path).read()
with open(path, "w") as f:
    f.write(code.replace("ON VIOLATION FAIL UPDATE", "ON VIOLATION DROP ROW"))
run_pipeline(retail_id)
```

The update completes. Silver re-reads the bronze rows it had not committed, drops the two orders and records them in the metrics. Nothing was lost and nothing was loaded twice.

## ⚠️ Common mistakes

- ❌ Rules that can return NULL (`quantity BETWEEN 1 AND 20` alone). Add `IS NOT NULL` so the outcome is clear.
- ❌ Using `WHERE` to remove bad rows. It works, but nobody ever sees how many were removed.
- ❌ FAIL on rules that real data breaks every day: the pipeline stops every day.
- ✅ Warn while you learn the data, drop or quarantine once you know the rule, fail only for "impossible" rows.

## 🧭 Cheat sheet

| Goal | SQL | Python |
|---|---|---|
| Keep and count | `CONSTRAINT c EXPECT (cond)` | `@dp.expect("c", "cond")` |
| Drop and count | `... ON VIOLATION DROP ROW` | `@dp.expect_or_drop(...)` |
| Stop the flow | `... ON VIOLATION FAIL UPDATE` | `@dp.expect_or_fail(...)` |
| Many rules, one action | several `CONSTRAINT`s | `@dp.expect_all_or_drop({...})` |
| Keep the bad rows | second table `WHERE NOT (rules)` | same, rules in a dict |
