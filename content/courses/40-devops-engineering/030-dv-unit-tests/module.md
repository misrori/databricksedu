---
title: Unit tests with pytest and pyspark.testing
summary: Write unit tests for PySpark functions with a few hand-made rows, share a SparkSession through a pytest fixture, compare DataFrames with assertDataFrameEqual and assertSchemaEqual, and run the suite from a notebook, a job, a laptop or CI.
icon: 🧪
level: Intermediate
minutes: 18
group: Testable code
kind: lesson
tags: [pytest, Unit tests, pyspark.testing, assertDataFrameEqual, Fixtures, Databricks Connect]
---
# Unit tests with pytest and pyspark.testing

> `clean_orders` now lives in a module. Before anyone changes it again, we want a safety net: a few tests that run in seconds and say exactly which rule broke.

**The one idea to remember:** a unit test builds **a few rows by hand** (with an explicit schema), calls **one** function and compares the result with the rows you **expect**. pytest finds and runs the tests; `pyspark.testing` does the DataFrame comparison.

## 🧱 Anatomy of a test

From `tests/test_transforms.py`. Arrange, act, assert.

```viz code
title: tests/test_transforms.py
lang: python
---
def test_clean_orders_drops_bad_rows(spark):
    orders = spark.createDataFrame([
        (1, D, 12, 3, 2, 0.0, "COMPLETED"),     # keep
        (2, D, 44, 7, 1, 0.1, "OPEN"),          # keep
        (3, D, 51, 2, 1, 0.0, "TEST"),          # internal test order
        (5, D, 23, 5, -2, 0.0, "COMPLETED"),    # negative quantity
        (1, D, 12, 3, 2, 0.0, "COMPLETED"),     # exact duplicate of order 1
    ], ORDER_SCHEMA)
    actual = transforms.clean_orders(orders).select("order_id")
    expected = spark.createDataFrame([(1,), (2,)], "order_id BIGINT")
    assertDataFrameEqual(actual, expected)
---
1 | name and fixture | pytest runs every `test_*` function. The argument `spark` is a **fixture**: pytest passes it in.
2-8 | arrange | One row per rule, each with a comment. The schema string makes the types explicit.
9 | act | Call exactly one function. Select only the column the test is about.
10-11 | assert | Two orders survive. A failure prints which rows differ.
```

(The real test has three more bad rows: CANCELLED, a 150 % discount and a missing date.)

```docs
pytest: Get started | https://docs.pytest.org/en/stable/getting-started.html
Unit testing for notebooks | https://docs.databricks.com/aws/en/notebooks/testing
```

## 🔍 How pytest finds tests

pytest looks in `testpaths` for files named `test_*.py`, and in them for functions named `test_*`. A plain `assert` is enough; pytest shows the values when it fails.

```viz code
title: retail_project/pytest.ini
lang: text
---
[pytest]
pythonpath = src
testpaths = tests
addopts = --import-mode=importlib -p no:cacheprovider
filterwarnings =
    ignore::DeprecationWarning
---
2 | pythonpath | Adds `src/` to the import path, so tests can `from retail_etl import transforms`.
3 | testpaths | Where to look when you run pytest without arguments.
4 | addopts | Options added to every run: predictable imports, no `.pytest_cache` folder in the workspace.
5-6 | warnings | Keep the output readable.
```

```docs
pytest: test discovery | https://docs.pytest.org/en/stable/explanation/goodpractices.html
pytest: assertions | https://docs.pytest.org/en/stable/how-to/assert.html
```

## 🔌 One SparkSession, shared: the fixture

`tests/conftest.py` is loaded by pytest before the tests. Its fixture runs once per session (`scope="session"`) and works in three places.

```viz code
title: tests/conftest.py
lang: python
---
@pytest.fixture(scope="session")
def spark():
    from pyspark.sql import SparkSession
    if os.environ.get("DATABRICKS_RUNTIME_VERSION"):
        return SparkSession.builder.getOrCreate()
    try:
        from databricks.connect import DatabricksSession
        return DatabricksSession.builder.serverless().getOrCreate()
    except ImportError:
        return (SparkSession.builder.master("local[2]")
                .config("spark.sql.shuffle.partitions", "2").getOrCreate())
---
1 | scope | Created once for all tests. A new session per test would be slow.
4-5 | in Databricks | A notebook or a job task already has a session: reuse it.
6-8 | on a laptop | Databricks Connect sends the DataFrame work to serverless compute in your workspace.
9-11 | in CI | No Databricks at all: a small local Spark (needs Java). Two shuffle partitions keep tiny tests fast.
```

```docs
pytest fixtures | https://docs.pytest.org/en/stable/how-to/fixtures.html
Testing PySpark | https://spark.apache.org/docs/latest/api/python/getting_started/testing_pyspark.html
```

## ⚖️ Comparing DataFrames

`pyspark.testing` (Spark 3.5 and later) has two helpers. Both raise an `AssertionError` with a readable diff.

| Helper | Compares | Useful options |
|---|---|---|
| `assertDataFrameEqual(actual, expected)` | rows and schema | `checkRowOrder=False` (default), `rtol`, `atol` |
| `assertSchemaEqual(actual.schema, expected.schema)` | column names and types | ignores nullability by default |

Row order is **ignored** by default, because Spark does not promise an order. Turn it on only for functions that sort, like `revenue_by_category`.

```docs
assertDataFrameEqual | https://spark.apache.org/docs/latest/api/python/reference/api/pyspark.testing.assertDataFrameEqual.html
assertSchemaEqual | https://spark.apache.org/docs/latest/api/python/reference/api/pyspark.testing.assertSchemaEqual.html
```

## 🧪 Try the helpers in the notebook

They are plain functions: you can call them outside pytest too. The second comparison fails on purpose.

```python run
# assertDataFrameEqual: row order ignored, a real difference reported
from pyspark.testing.utils import assertDataFrameEqual, assertSchemaEqual

a = spark.createDataFrame([("Books", 15.5), ("Home", 80.0)], "category STRING, revenue DOUBLE")
b = spark.createDataFrame([("Home", 80.0), ("Books", 15.5)], "category STRING, revenue DOUBLE")
assertDataFrameEqual(a, b)
print("same rows, other order: equal")

c = spark.createDataFrame([("Home", 80.0), ("Books", 15.49)], "category STRING, revenue DOUBLE")
try:
    assertDataFrameEqual(a, c)
except AssertionError as e:
    print("different:", str(e)[:600])
```

```python run
# assertSchemaEqual: a STRING where we expected an INT
expected = spark.createDataFrame([], "order_id BIGINT, quantity INT")
actual = spark.createDataFrame([(1, "2")], "order_id BIGINT, quantity STRING")
try:
    assertSchemaEqual(actual.schema, expected.schema)
except AssertionError as e:
    print(str(e)[:600])
```

```docs
pyspark.testing reference | https://spark.apache.org/docs/latest/api/python/reference/pyspark.testing.html
```

## ▶️ Run the whole suite from this notebook

`pytest.main([...])` runs pytest inside this Python process and **returns** an exit code (0 = all passed). It does not raise. The helper below also forgets project modules imported earlier, so edited files are read again.

```python run
# A helper that runs pytest on retail_project/tests
import os, sys, subprocess
try:
    import pytest
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "pytest==8.3.4"])
    import pytest

PROJECT = os.path.join(os.getcwd(), "retail_project")
sys.dont_write_bytecode = True                      # no __pycache__ folders in the workspace

def run_pytest(*args):
    for name, mod in list(sys.modules.items()):     # forget cached project modules and tests
        if (getattr(mod, "__file__", None) or "").startswith(PROJECT):
            del sys.modules[name]
    return int(pytest.main([os.path.join(PROJECT, "tests"), *args]))

print("exit code:", run_pytest("-v"))
```

Expected: **11 passed** (7 in `test_transforms.py`, 4 in `test_quality.py`), exit code 0.

```docs
pytest: calling pytest from Python | https://docs.pytest.org/en/stable/how-to/usage.html
Unit testing for notebooks | https://docs.databricks.com/aws/en/notebooks/testing
```

## 🎯 Select and stop

Two options you will use daily: `-k` runs tests whose name matches an expression, `-x` stops at the first failure. `-q` prints less.

```python run
# Only the order_size and revenue tests, quietly
print("exit code:", run_pytest("-q", "-k", "order_size or revenue"))
```

```docs
pytest: selecting tests | https://docs.pytest.org/en/stable/how-to/usage.html#specifying-which-tests-to-run
```

## 🎮 Break it, catch it, fix it

The simulator holds the same transforms and tests. Switch on a bug (no `trim()`, no dedupe, `>` instead of `>=`), run pytest, read which test fails and why.

```sim devops-storyboard#pytest
title: Run pytest
height: 660
caption: Put one bug in a function, run pytest with -v, read the failure, fix it, run again.
```

## 🌍 The same tests, three places

```viz compare
{"items": [
 {"icon": "📓", "title": "In a job task", "sub": "tests/run_unit_tests", "color": "blue",
  "points": ["first task of retail_job", "`assert retcode == 0`", "a red test stops ingest"], "foot": "fixture: existing session"},
 {"icon": "💻", "title": "On your laptop", "sub": "pytest in the IDE", "color": "purple",
  "points": ["Databricks Connect", "DataFrames run on serverless", "fast edit-test loop"], "foot": "fixture: DatabricksSession"},
 {"icon": "🤖", "title": "In CI", "sub": "GitHub Actions runner", "color": "teal",
  "points": ["`pip install -r requirements-dev.txt`", "pyspark 4.0 + Java 17", "no workspace, no cost"], "foot": "fixture: local Spark"}
]}
```

> 🎯 **Exam tip:** a notebook task fails only when the notebook **raises**. `pytest.main()` returns a non-zero code but raises nothing, so the job would stay green. That is why `run_unit_tests` ends with `assert retcode == 0`.

```docs
Testing with Databricks Connect | https://docs.databricks.com/aws/en/dev-tools/databricks-connect/python/testing
Run tests with the IDE extension | https://docs.databricks.com/aws/en/dev-tools/vscode-ext/pytest
GitHub Actions with Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/github
```

## Exercise 1: does row order matter?

Predict each result before you run: equal, or an AssertionError?

```python todo
from pyspark.testing.utils import assertDataFrameEqual
x = spark.createDataFrame([(1, "a"), (2, "b")], "id INT, v STRING")
y = spark.createDataFrame([(2, "b"), (1, "a")], "id INT, v STRING")
z = spark.createDataFrame([(1, "a"), (2, "b")], "id BIGINT, v STRING")
# TODO 1: assertDataFrameEqual(x, y)
# TODO 2: assertDataFrameEqual(x, y, checkRowOrder=True)
# TODO 3: assertDataFrameEqual(x, z)
```

```python solution
from pyspark.testing.utils import assertDataFrameEqual
x = spark.createDataFrame([(1, "a"), (2, "b")], "id INT, v STRING")
y = spark.createDataFrame([(2, "b"), (1, "a")], "id INT, v STRING")
z = spark.createDataFrame([(1, "a"), (2, "b")], "id BIGINT, v STRING")
for label, call in [("1 default", lambda: assertDataFrameEqual(x, y)),
                    ("2 checkRowOrder", lambda: assertDataFrameEqual(x, y, checkRowOrder=True)),
                    ("3 INT vs BIGINT", lambda: assertDataFrameEqual(x, z))]:
    try:
        call(); print(label, "→ equal")
    except AssertionError as e:
        print(label, "→ AssertionError:", str(e).splitlines()[0])
# 1 equal (order ignored), 2 fails (rows in another order), 3 fails (the schemas differ: INT is not BIGINT)
```

## Exercise 2: a test for the boundaries

`order_size` says "large from 500". Write the assertion for 0.0, 100.0 and 500.0 and one NULL. What should 0.0 give?

```python todo
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms
from pyspark.testing.utils import assertDataFrameEqual
# TODO: build df with net_amount 0.0, 100.0, 500.0, None; select net_amount and order_size; compare with expected rows
```

```python solution
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms
from pyspark.testing.utils import assertDataFrameEqual
df = spark.createDataFrame([(0.0,), (100.0,), (500.0,), (None,)], "net_amount DOUBLE")
actual = df.select("net_amount", transforms.order_size("net_amount").alias("size"))
expected = spark.createDataFrame([(0.0, "small"), (100.0, "medium"), (500.0, "large"), (None, "unknown")],
                                 "net_amount DOUBLE, size STRING")
assertDataFrameEqual(actual, expected)
print("order_size boundaries OK")
```

## ⚠️ Common mistakes

- ❌ Tests that read `fact_orders`: slow, and they break when the data changes. That is an integration test.
- ❌ No schema in `createDataFrame`: types are guessed (`1` becomes BIGINT, `None` needs a type).
- ❌ Comparing with `actual.collect() == expected.collect()`: order-sensitive and no useful diff.
- ❌ A new SparkSession per test, or `spark.stop()` in a test inside Databricks.
- ✅ One rule per row, a comment per row, one function per test.

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| Name a test | file `test_*.py`, function `test_*` |
| Share a SparkSession | `@pytest.fixture(scope="session")` in `conftest.py` |
| Compare DataFrames | `assertDataFrameEqual(actual, expected)` |
| Compare schemas | `assertSchemaEqual(actual.schema, expected.schema)` |
| Run from a notebook | `retcode = pytest.main([tests_dir, "-v"])`, then `assert retcode == 0` |
| Pick tests / stop early | `-k "order_size"`, `-x` |
