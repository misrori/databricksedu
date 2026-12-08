---
title: "Lab: test the retail transforms"
summary: Run the project's test suite, write new tests from the rows of a dirty CSV, prove a whole file's outcome with assertDataFrameEqual, then add a new function test-first, red before green.
icon: 🧫
level: Intermediate
minutes: 28
group: Testable code
kind: lab
tags: [Lab, pytest, pyspark.testing, Test-driven development, Unit tests]
---
# Lab: test the retail transforms

> The shop's partner sent `raw/orders_dirty.csv`: 13 orders with every kind of trouble. Finance also wants daily revenue from Python, not only from the pipeline. Your job: turn the dirty rows into tests, then add `daily_revenue` **test first**.

**The one idea to remember:** write the test **before** you trust the code, and see it **fail** once. A test that has never been red has never proved anything.

## 🧰 Before you start

Run this cell. It makes `retail_etl` importable, installs pytest if needed and defines `run_pytest(*args)`, which runs `retail_project/tests` and returns the exit code. The lab writes two files, both starting with `dv_lab` / `test_dv_lab`, and removes them at the end.

```python run
# Paths, pytest and the run_pytest helper
import os, sys, subprocess, textwrap
try:
    import pytest
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "pytest==8.3.4"])
    import pytest

PROJECT = os.path.join(os.getcwd(), "retail_project")
SRC, TESTS = os.path.join(PROJECT, "src"), os.path.join(PROJECT, "tests")
if SRC not in sys.path:
    sys.path.insert(0, SRC)
sys.dont_write_bytecode = True

def run_pytest(*args):
    """Run pytest on retail_project/tests; forget cached project modules first so edited files are reloaded."""
    for name, mod in list(sys.modules.items()):
        if (getattr(mod, "__file__", None) or "").startswith(PROJECT):
            del sys.modules[name]
    return int(pytest.main([TESTS, *args]))

def write(path, code):
    with open(path, "w") as f:
        f.write(textwrap.dedent(code).lstrip())
    print("wrote", path[len(PROJECT) + 1:])

LAB_TEST, LAB_MODULE = os.path.join(TESTS, "test_dv_lab.py"), os.path.join(SRC, "retail_etl", "dv_lab.py")
print(PROJECT)
```

```docs
pytest: calling pytest from Python | https://docs.pytest.org/en/stable/how-to/usage.html
```

## Task 1: run the suite

Run all tests verbosely. Then run only the tests whose name contains `clean`, and stop at the first failure.

**Expected:** `11 passed`, exit code 0. With `-k clean`: 1 test selected, 10 deselected.

```python todo
# TODO 1: run_pytest("-v")
# TODO 2: run_pytest with -k clean and -x
```

```python solution
print("exit code:", run_pytest("-v"))
print("exit code:", run_pytest("-q", "-x", "-k", "clean"))
```

```docs
pytest: selecting tests | https://docs.pytest.org/en/stable/how-to/usage.html#specifying-which-tests-to-run
```

## Task 2: read the dirty file, predict its fate

Print the raw text of `raw/orders_dirty.csv` (path: `DA.path("raw", "orders_dirty.csv")`). For each of the 13 rows, write down whether `clean_orders` keeps it.

**Expected:** 5 orders survive: 70001, 70002, 70010 (it appears twice), 70011 and 70012.

```python todo
# TODO: print the file, then write your prediction as a Python list
my_prediction = []
```

```python solution
print(open(DA.path("raw", "orders_dirty.csv")).read())
my_prediction = [70001, 70002, 70010, 70011, 70012]
# 70003 quantity 'five' -> NULL, 70004 date 04/11/2026 -> NULL, 70005 no customer, 70006 quantity -2,
# 70007 discount 1.5, 70008 TEST, 70009 CANCELLED, 70010 is a duplicate. ' completed' and 'Open' are normalised.
```

```docs
Work with files on Databricks | https://docs.databricks.com/aws/en/files/
```

## Task 3: prove it on the whole file

Read the file with a header (every column a string), run `parse_raw_orders` then `clean_orders`, keep `order_id`, and compare it with your prediction using `assertDataFrameEqual`. It is a plain function, so it works outside pytest.

**Expected:** no error. Change one id in the prediction and run again: the error lists the row that differs.

```python todo
from pyspark.testing.utils import assertDataFrameEqual
from retail_etl import transforms
# TODO: dirty = spark.read...; actual = ...; expected = spark.createDataFrame(..., "order_id BIGINT")
```

```python solution
from pyspark.testing.utils import assertDataFrameEqual
from retail_etl import transforms

dirty = spark.read.option("header", True).csv(DA.path("raw", "orders_dirty.csv"))
actual = dirty.transform(transforms.parse_raw_orders).transform(transforms.clean_orders).select("order_id")
expected = spark.createDataFrame([(i,) for i in my_prediction], "order_id BIGINT")
assertDataFrameEqual(actual, expected)
print("prediction confirmed:", sorted(r.order_id for r in actual.collect()))
```

This check reads a file in a volume, so it is not a unit test you would put in CI. Next, turn the interesting rows into one.

```docs
assertDataFrameEqual | https://spark.apache.org/docs/latest/api/python/reference/api/pyspark.testing.assertDataFrameEqual.html
```

## Task 4: dirty rows as unit tests

Write `tests/test_dv_lab.py` with **two** tests that use the `spark` fixture and hand-made rows copied from the dirty file:

1. `test_parse_normalises_status_and_bad_values`: rows 70002 (` completed`), 70003 (`five`) and 70004 (`04/11/2026`) through `parse_raw_orders`. Compare `order_id, order_date, quantity, status`.
2. `test_clean_keeps_one_of_two_duplicates`: two identical OPEN rows of order 70010 through `clean_orders`: one row left.

**Expected:** `13 passed`.

```python todo
write(LAB_TEST, '''
    import datetime as dt
    from pyspark.testing.utils import assertDataFrameEqual
    from retail_etl import transforms

    RAW = "order_id STRING, order_date STRING, customer_id STRING, product_id STRING, quantity STRING, discount STRING, status STRING"

    def test_parse_normalises_status_and_bad_values(spark):
        # TODO
        ...

    def test_clean_keeps_one_of_two_duplicates(spark):
        # TODO
        ...
''')
print("exit code:", run_pytest("-q"))
```

```python solution
write(LAB_TEST, '''
    import datetime as dt
    from pyspark.testing.utils import assertDataFrameEqual
    from retail_etl import transforms

    RAW = "order_id STRING, order_date STRING, customer_id STRING, product_id STRING, quantity STRING, discount STRING, status STRING"
    ORDERS = "order_id BIGINT, order_date DATE, customer_id BIGINT, product_id BIGINT, quantity INT, discount DOUBLE, status STRING"

    def test_parse_normalises_status_and_bad_values(spark):
        raw = spark.createDataFrame([
            ("70002", "2026-11-03", "44", "7", "1", "0.1", " completed"),   # spaces, lower case
            ("70003", "2026-11-03", "51", "2", "five", "0.0", "COMPLETED"), # a word in a number column
            ("70004", "04/11/2026", "77", "9", "3", "0.0", "COMPLETED"),    # European date
        ], RAW)
        actual = transforms.parse_raw_orders(raw).select("order_id", "order_date", "quantity", "status")
        expected = spark.createDataFrame([
            (70002, dt.date(2026, 11, 3), 1, "COMPLETED"),
            (70003, dt.date(2026, 11, 3), None, "COMPLETED"),
            (70004, None, 3, "COMPLETED"),
        ], "order_id BIGINT, order_date DATE, quantity INT, status STRING")
        assertDataFrameEqual(actual, expected)

    def test_clean_keeps_one_of_two_duplicates(spark):
        row = (70010, dt.date(2026, 11, 6), 35, 1, 2, 0.1, "OPEN")
        orders = spark.createDataFrame([row, row], ORDERS)
        assert transforms.clean_orders(orders).count() == 1
''')
print("exit code:", run_pytest("-q"))
```

```docs
pytest fixtures | https://docs.pytest.org/en/stable/how-to/fixtures.html
Testing PySpark | https://spark.apache.org/docs/latest/api/python/getting_started/testing_pyspark.html
```

## Task 5: red first, a new function

Finance wants `daily_revenue(orders_with_amount)`: one row per `order_date` with `orders` (count) and `revenue` (sum of `net_amount`, rounded to 2 decimals), **sorted by date**. It does not exist yet. Add a test to `test_dv_lab.py` that imports it from `retail_etl.dv_lab`, then run pytest.

**Expected:** red. The new test fails with `ModuleNotFoundError` (or an import error) and the exit code is 1. That is the point.

```python todo
with open(LAB_TEST, "a") as f:
    f.write(textwrap.dedent('''

    def test_daily_revenue_per_day_sorted(spark):
        from retail_etl.dv_lab import daily_revenue
        # TODO: three rows on two days, expected rows, assertDataFrameEqual(..., checkRowOrder=True)
        ...
    '''))
print("exit code:", run_pytest("-q"))
```

```python solution
with open(LAB_TEST, "a") as f:
    f.write(textwrap.dedent('''

    def test_daily_revenue_per_day_sorted(spark):
        from retail_etl.dv_lab import daily_revenue
        d1, d2 = dt.date(2026, 11, 3), dt.date(2026, 11, 4)
        df = spark.createDataFrame([(d2, 10.0), (d1, 5.25), (d1, 4.006)], "order_date DATE, net_amount DOUBLE")
        expected = spark.createDataFrame([(d1, 2, 9.26), (d2, 1, 10.0)], "order_date DATE, orders BIGINT, revenue DOUBLE")
        assertDataFrameEqual(daily_revenue(df), expected, checkRowOrder=True)
    '''))
print("exit code:", run_pytest("-q"))   # 1 failed, 13 passed: the module does not exist yet
```

```docs
pytest: Get started | https://docs.pytest.org/en/stable/getting-started.html
pytest: test layout and imports | https://docs.pytest.org/en/stable/explanation/goodpractices.html
```

## Task 6: make it green

Write `src/retail_etl/dv_lab.py` with `daily_revenue`. Pure: DataFrame in, DataFrame out. Run the suite again.

**Expected:** `14 passed`, exit code 0. Then break it on purpose (remove the `orderBy`, or the `round`) and run once more: which assertion message do you get?

```python todo
write(LAB_MODULE, '''
    from pyspark.sql import DataFrame
    from pyspark.sql import functions as F

    def daily_revenue(orders_with_amount: DataFrame) -> DataFrame:
        # TODO
        ...
''')
print("exit code:", run_pytest("-q"))
```

```python solution
write(LAB_MODULE, '''
    from pyspark.sql import DataFrame
    from pyspark.sql import functions as F

    def daily_revenue(orders_with_amount: DataFrame) -> DataFrame:
        """Orders and revenue per day, oldest day first."""
        return (
            orders_with_amount
            .groupBy("order_date")
            .agg(F.count("*").alias("orders"), F.round(F.sum("net_amount"), 2).alias("revenue"))
            .orderBy("order_date")
        )
''')
print("exit code:", run_pytest("-q"))
# without round: 9.256 vs 9.26 -> rows differ. Without orderBy: the test may pass or fail by luck - a flaky test.
```

```docs
Work with Python modules | https://docs.databricks.com/aws/en/files/workspace-modules
pytest: assertions | https://docs.pytest.org/en/stable/how-to/assert.html
```

## Task 7 (challenge): the function on real data

Use your new function on the silver orders of the landing file: `parse_raw_orders` → `clean_orders` → `add_net_amount(…, dim_product)` → `daily_revenue`. Compare the total with `revenue_by_category` on the same data.

**Expected:** the two totals are equal (up to rounding): every euro is counted once per day and once per category.

```python todo
# TODO: silver = ...; compare sum(revenue) of both aggregates
```

```python solution
import importlib
from pyspark.sql import functions as F
from retail_etl import transforms, dv_lab
importlib.reload(dv_lab)

raw = spark.read.option("header", True).csv(DA.path("orders_landing", "fact_orders"))
silver = (raw.transform(transforms.parse_raw_orders).transform(transforms.clean_orders)
             .transform(transforms.add_net_amount, spark.table("dim_product")))
by_day = dv_lab.daily_revenue(silver)
by_cat = transforms.revenue_by_category(silver)
display(by_day.limit(10))
print(by_day.agg(F.sum("revenue")).first()[0], by_cat.agg(F.sum("revenue")).first()[0])

# Clean up when you are done: remove the lab files so the job's unit_tests task runs only the project tests
# os.remove(LAB_TEST); os.remove(LAB_MODULE)
```

```docs
DataFrame.transform | https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.transform.html
```

## 🏁 What you practised

- ✅ Ran pytest from a notebook and read `-v`, `-q`, `-k` and `-x` output.
- ✅ Turned real bad rows into small, explicit unit tests.
- ✅ Used `assertDataFrameEqual` outside pytest to prove a whole file's outcome.
- ✅ Wrote a test first, saw it red, made it green, and broke it on purpose.

> 🎯 **Exam tip:** a test that depends on row order without `checkRowOrder=True` and an `orderBy` in the code is **flaky**: it passes or fails by luck. Exam answers about reliable tests want deterministic inputs (hand-made rows, explicit schema) and order-insensitive comparisons unless order is the feature.
