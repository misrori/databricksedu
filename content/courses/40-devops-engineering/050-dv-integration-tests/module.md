---
title: Integration tests and data quality checks
summary: Check real tables after a load (keys, ranges, allowed values, orphans) with small reusable checks, make a failed check fail the job task, and choose between Python checks, pipeline expectations and Delta CHECK constraints.
icon: 🔎
level: Intermediate
minutes: 18
group: Testable code
kind: lesson
tags: [Integration tests, Data quality, Testing pyramid, Expectations, CHECK constraints]
---
# Integration tests and data quality checks

> All unit tests are green. Then the partner sends a file where product 41 appears, a product that does not exist. No function is wrong, and still the revenue per category is short. Unit tests check the **code**; this lesson checks the **data** that the code produced.

**The one idea to remember:** an integration check runs on the **real table after the load** and counts the rows that break a rule. If any count is above zero, it **raises**, so the job task fails and nothing downstream publishes bad numbers.

## 🔺 The testing pyramid

Many fast tests at the bottom, few slow ones at the top.

```viz layers
{"layers": [
 {"icon": "🌐", "title": "System / end-to-end", "sub": "the whole nightly job in staging", "color": "red", "items": ["minutes to hours", "a few per release"]},
 {"icon": "🔗", "title": "Integration and data quality", "sub": "real tables, real compute", "color": "amber", "items": ["unique keys, ranges, orphans", "every job run"]},
 {"icon": "🧩", "title": "Unit", "sub": "one function, hand-made rows", "color": "green", "items": ["seconds", "every push, dozens of them"]}
]}
```

Sort a few tests yourself, then build a suite and watch its run time grow as you add the expensive kinds.

```sim devops-storyboard#pyramid
title: The testing pyramid
height: 620
caption: Sort each test into unit, integration or system, then balance a suite.
```

```docs
Unit testing for notebooks | https://docs.databricks.com/aws/en/notebooks/testing
Testing PySpark | https://spark.apache.org/docs/latest/api/python/getting_started/testing_pyspark.html
```

## 📜 The checks

`src/retail_etl/quality.py`: each check returns a name and the number of rows that break the rule.

```viz code
title: src/retail_etl/quality.py
lang: python
---
CheckResult = namedtuple("CheckResult", ["name", "failed_rows"])

def check_unique(df, column):
    dups = df.groupBy(column).count().where(F.col("count") > 1)
    return CheckResult("unique(%s)" % column, dups.count())

def check_foreign_key(df, column, ref, ref_column):
    orphans = df.join(ref.select(F.col(ref_column).alias(column)), column, "left_anti")
    return CheckResult("foreign_key(%s)" % column, orphans.count())

def run_checks(results, fail=True):
    failed = [r for r in results if r.failed_rows]
    if failed and fail:
        raise AssertionError("%d of %d checks failed: ..." % (len(failed), len(results)))
---
1 | the result | A tiny record. Counting rows, not returning True/False, tells you how bad it is.
3-5 | unique | Keys that appear more than once. 0 means the key is really a key.
7-9 | orphans | A left anti join keeps rows with no match in the reference table, NULL keys included.
11-14 | the gate | Print a report; with `fail=True`, raise. An exception is what fails a job task.
```

The quality checks have unit tests of their own (`tests/test_quality.py`): a check that can never fail is worse than none.

## 🧪 Load the silver table

Same edges as the job's `ingest` task: landing CSV in, `dv_orders_silver` out.

```python run
# Build dv_orders_silver from the landing file with the tested transforms
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms, quality

raw = spark.read.option("header", True).csv(DA.path("orders_landing", "fact_orders"))
silver = (raw.transform(transforms.parse_raw_orders).transform(transforms.clean_orders)
             .transform(transforms.add_net_amount, spark.table("dim_product")))
silver.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable("dv_orders_silver")
print("dv_orders_silver:", spark.table("dv_orders_silver").count(), "rows")
```

## ✅ Run the checks on it

The list is the one in `src/notebooks/run_quality_checks`, the job's `quality_checks` task.

```python run
# The seven checks of the quality_checks task
def retail_checks(df):
    return [
        quality.check_min_rows(df, 1),
        quality.check_not_null(df, "order_id"),
        quality.check_unique(df, "order_id"),
        quality.check_allowed_values(df, "status", ["COMPLETED", "OPEN", "CANCELLED", "TEST"]),
        quality.check_range(df, "quantity", 1, 1000),
        quality.check_foreign_key(df, "product_id", spark.table("dim_product"), "product_id"),
        quality.check_foreign_key(df, "customer_id", spark.table("dim_customer"), "customer_id"),
    ]

quality.run_checks(retail_checks(spark.table("dv_orders_silver")), fail=True)
print("all checks passed")
```

Seven `ok` lines. The allowed statuses include CANCELLED and TEST because the same checks also guard `fact_orders`.

## 💥 Now the dirty file

Parse `raw/orders_dirty.csv` but skip the cleaning, as if someone forgot it. First report only, then fail.

```python run
# 13 dirty rows, parsed but not cleaned
dirty = spark.read.option("header", True).csv(DA.path("raw", "orders_dirty.csv")).transform(transforms.parse_raw_orders)
quality.run_checks(retail_checks(dirty), fail=False)
try:
    quality.run_checks(retail_checks(dirty), fail=True)
except AssertionError as e:
    print("\nAssertionError:", e)
```

Expected: **4 of 7 checks failed**: `unique(order_id)` 1 (70010 twice), `range(quantity, 1..1000)` 2 (`five` → NULL, and -2), `foreign_key(product_id)` 1 (product 41), `foreign_key(customer_id)` 1 (the missing customer).

## 🧹 Cleaning is not enough

Now clean it properly and check again.

```python run
# The same file, cleaned and enriched
dirty_clean = dirty.transform(transforms.clean_orders).transform(transforms.add_net_amount, spark.table("dim_product"))
quality.run_checks(retail_checks(dirty_clean), fail=False)
display(dirty_clean.where("category IS NULL"))
```

Only `foreign_key(product_id)` fails: order 70011 is valid in every column, but its product does not exist. `add_net_amount` keeps it on purpose (a left join), so the check can report it instead of losing revenue silently.

## 🚦 How a check stops the job

```viz flow
{"title": "retail_job (resources/retail_job.yml)",
 "nodes": [{"icon": "🧪", "title": "unit_tests", "sub": "pytest, assert retcode == 0", "color": "green"},
           {"icon": "📥", "title": "ingest", "sub": "writes dv_orders_silver", "color": "blue"},
           {"icon": "🔎", "title": "quality_checks", "sub": "run_checks(fail=True)", "color": "amber"},
           {"icon": "🏆", "title": "gold_pipeline", "sub": "revenue_by_category", "color": "gold"}],
 "edges": ["depends_on", "depends_on", "depends_on"],
 "steps": [
  {"label": "Code check", "focus": [0], "note": "A red unit test fails the first task. Nothing is ingested."},
  {"label": "Load", "focus": [1], "note": "The thin notebook reads the landing file and writes silver."},
  {"label": "Data check", "focus": [2], "note": "A failed check raises `AssertionError`: the task is **Failed** and the run sends the failure email."},
  {"label": "Protected", "focus": [3], "note": "The gold pipeline depends on `quality_checks`, so it is **Upstream failed** and does not run. Dashboards keep yesterday's correct numbers."}
 ]}
```

```docs
Configure task dependencies | https://docs.databricks.com/aws/en/jobs/run-if
Configure tasks | https://docs.databricks.com/aws/en/jobs/configure-task
```

## 🛡️ Three places to guard data

```viz compare
{"items": [
 {"icon": "🐍", "title": "Python checks", "sub": "a job task after the load", "color": "amber",
  "points": ["any rule, across tables", "fails the task, stops downstream", "bad rows already written"]},
 {"icon": "🌊", "title": "Pipeline expectations", "sub": "CONSTRAINT … EXPECT", "color": "teal",
  "points": ["inside Lakeflow SDP", "warn, DROP ROW or FAIL UPDATE", "metrics in the event log"]},
 {"icon": "🔒", "title": "Delta constraints", "sub": "CHECK, NOT NULL", "color": "purple",
  "points": ["checked on every write", "the whole write is rejected", "one table, row-level rules"]}
]}
```

`retail_gold.sql` uses the middle one: `CONSTRAINT has_category EXPECT (category IS NOT NULL) ON VIOLATION DROP ROW`.

```docs
Pipeline expectations | https://docs.databricks.com/aws/en/ldp/expectations
Constraints on Databricks | https://docs.databricks.com/aws/en/tables/constraints
```

## 🔒 A CHECK constraint, live

A constraint is checked by Delta on every write. One bad row rejects the **whole** transaction.

```python run
# CHECK constraint on a small copy of silver, then a bad insert
spark.sql("CREATE OR REPLACE TABLE dv_constraint_demo AS SELECT * FROM dv_orders_silver LIMIT 100")
spark.sql("ALTER TABLE dv_constraint_demo ADD CONSTRAINT dv_qty_positive CHECK (quantity > 0)")
try:
    spark.sql("""INSERT INTO dv_constraint_demo (order_id, order_date, customer_id, product_id, quantity, discount, status)
                 VALUES (99001, DATE'2026-11-04', 23, 5, -2, 0.0, 'COMPLETED')""")
except Exception as e:
    print(type(e).__name__, str(e).splitlines()[0][:300])
print("rows:", spark.table("dv_constraint_demo").count())
```

Still 100 rows: the insert was rejected as a whole.

> 🎯 **Exam tip:** know who drops what. An SDP expectation with `ON VIOLATION DROP ROW` drops **only the bad rows** and records them in the event log; `FAIL UPDATE` stops the update. A Delta `CHECK` constraint rejects the **entire write** (no rows are added). A Python check after the load fails the **task**, but the rows are already in the table.

```docs
Constraints on Databricks | https://docs.databricks.com/aws/en/tables/constraints
```

## Exercise 1: one more rule

Add `check_not_null(df, "net_amount")` to the list. Predict the failed rows on the silver orders of the landing file and on the cleaned dirty file, then run.

```python todo
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms, quality

def silver_of(path):
    return (spark.read.option("header", True).csv(path).transform(transforms.parse_raw_orders)
            .transform(transforms.clean_orders).transform(transforms.add_net_amount, spark.table("dim_product")))
# TODO: run [quality.check_not_null(..., "net_amount")] with fail=False on
#       silver_of(DA.path("orders_landing", "fact_orders")) and silver_of(DA.path("raw", "orders_dirty.csv"))
```

```python solution
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms, quality

def silver_of(path):
    return (spark.read.option("header", True).csv(path).transform(transforms.parse_raw_orders)
            .transform(transforms.clean_orders).transform(transforms.add_net_amount, spark.table("dim_product")))
for label, path in [("landing", DA.path("orders_landing", "fact_orders")), ("dirty", DA.path("raw", "orders_dirty.csv"))]:
    print(label); quality.run_checks([quality.check_not_null(silver_of(path), "net_amount")], fail=False)
# landing: 0 (every product exists). dirty: 1 (order 70011, unknown product 41)
```

## Exercise 2: run the task notebook

Run the real task notebook with `dbutils.notebook.run`, once on `fact_orders` and once on a table of the uncleaned dirty rows. Which one raises?

```python todo
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms
# TODO 1: write the parsed (not cleaned) dirty rows to dv_orders_dirty
# TODO 2: dbutils.notebook.run("./retail_project/src/notebooks/run_quality_checks", 600,
#                              {"catalog": CATALOG, "schema": SCHEMA, "table": ...}) for both tables
```

```python solution
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms
(spark.read.option("header", True).csv(DA.path("raw", "orders_dirty.csv"))
      .transform(transforms.parse_raw_orders).write.mode("overwrite").saveAsTable("dv_orders_dirty"))
for table in ["fact_orders", "dv_orders_dirty"]:
    try:
        dbutils.notebook.run("./retail_project/src/notebooks/run_quality_checks", 600,
                             {"catalog": CATALOG, "schema": SCHEMA, "table": table})
        print(table, "→ passed")
    except Exception as e:
        print(table, "→ FAILED:", str(e).splitlines()[0][:200])
# fact_orders passes all seven checks; dv_orders_dirty fails 4 of 7, exactly like a failed job task
# Clean up when you are done
# spark.sql("DROP TABLE IF EXISTS dv_orders_dirty"); spark.sql("DROP TABLE IF EXISTS dv_constraint_demo")
```

```docs
Run a notebook from another (dbutils.notebook.run) | https://docs.databricks.com/aws/en/notebooks/notebook-workflows
```

## ⚠️ Common mistakes

- ❌ A check that only `print`s: the job stays green and the dashboard is wrong.
- ❌ An inner join in the transform: orphans disappear and no check can see them.
- ❌ Quality checks in the unit-test suite: they need real tables, so CI cannot run them.
- ❌ Running checks after the gold layer: the bad numbers are already published.
- ✅ Load → check → publish, with `depends_on` in that order.

## 🧭 Cheat sheet

| Rule | Check |
|---|---|
| Key present / unique | `check_not_null`, `check_unique` |
| Value in a list / range | `check_allowed_values`, `check_range` |
| No orphans | `check_foreign_key(df, col, ref_df, ref_col)` |
| Fail the task | `quality.run_checks(results, fail=True)` |
| Reject bad writes | `ALTER TABLE t ADD CONSTRAINT c CHECK (...)` |
| Inside a pipeline | `CONSTRAINT c EXPECT (...) ON VIOLATION DROP ROW` |
