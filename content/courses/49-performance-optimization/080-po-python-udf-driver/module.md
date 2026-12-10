---
title: "Demo: Python, the driver and UDF pitfalls"
summary: Find code that never reaches the executors or never enters Photon. Time a collect-and-pandas script against the same aggregation in the engine, replace a Python loop of Spark jobs with one GROUP BY, then compute one label five ways (built-in, SQL UDF, Python UDF, pandas UDF, Unity Catalog Python UDF) and read the difference in the plan, the query profile and total_task_duration_ms.
icon: 🐍
level: Advanced
minutes: 35
group: Workload patterns
kind: demo
tags: [Python UDF, pandas UDF, Driver, collect, Photon, Spark Connect, Query profile]
---
# Demo: Python, the driver and UDF pitfalls

> Shuffle, skew, spill and explosion are loud in the profile. The fifth pattern is quiet: the cluster barely works while one driver thread or a Python worker grinds through the rows.

**The one idea to remember:** keep the work **distributed** (no big `collect()`, no loops of small jobs) and keep it **in Photon** (built-in functions and SQL first, Python UDFs only when nothing else can express the logic). Serverless can scale distributed work; it cannot parallelize a driver loop.

## 🧭 The fifth pattern: work that never got distributed

```viz compare
{"title": "Loud patterns vs the quiet one",
 "items": [
  {"icon": "🔀", "title": "Shuffle, skew, spill, explosion", "sub": "distributed work under stress", "color": "blue", "points": ["Exchange nodes, stragglers, spill bytes", "big row counts in the profile", "the engine is busy"]},
  {"icon": "🧑‍✈️", "title": "Work on the driver", "sub": "collect, toPandas, Python loops", "color": "red", "points": ["❌ one thread busy, executors idle", "the profile is nearly empty", "more compute does not help"]},
  {"icon": "🐍", "title": "Work outside Photon", "sub": "Python UDFs", "color": "amber", "points": ["⚠️ still distributed", "every row crosses into a Python worker", "`COVERAGE_PHOTON` insight"]}
 ]}
```

The **driver** plans the query and gathers small results. The **executors** do the parallel work, in Photon. Trouble starts when rows travel to the driver to be processed there, or when an operator needs Python and leaves Photon.

```sim performance-storyboard#udf
title: Python UDFs and the driver
height: 720
caption: Follow the rows: into the driver with collect(), into a Python worker with a UDF, or through Photon with a built-in.
```

```docs
User-defined functions (UDFs) | https://docs.databricks.com/aws/en/udf/
```

## 🧪 The data for this demo

`lines` joins the 20 million order items to their product: category and price. Every variant below works on all of it.

<!--HELPERS-->

```python run
# The shared po_ tables, and the 20M-row base for this demo
from pyspark.sql import functions as F
perf_tables()
lines = (spark.table("po_order_items").join(spark.table("po_products"), "product_id")
         .select("order_id", "category", "qty", F.col("price").cast("double").alias("price")))
lines.printSchema()
```

Expected: the table report with `kept` for every table, then `order_id`, `category`, `qty`, `price`.

## 🚚 Driver trap 1: collect, then pandas

`collect()` and `toPandas()` move every row into the driver's memory, and pandas then runs on one core. Fine for a few hundred summary rows, dangerous for a fact table. The cell runs the driver version on a **1% sample** only.

```python run
# Revenue per category: driver-bound on a 200,000-row sample vs the engine on all 20M rows
import time, pandas as pd
t0 = time.perf_counter()
rows = lines.limit(200_000).collect()                     # every row travels to the driver
pdf = pd.DataFrame([r.asDict() for r in rows])            # single-threaded pandas from here on
pdf["revenue"] = pdf["qty"] * pdf["price"]
by_cat_driver = pdf.groupby("category")["revenue"].sum()
print(f"driver, 1% sample: {time.perf_counter() - t0:.1f}s")

by_cat = lines.groupBy("category").agg(F.round(F.sum(F.col("qty") * F.col("price")), 2).alias("revenue"))
timed("engine, all 20M rows", by_cat, runs=2)
display(by_cat)
```

Expected: the driver needs seconds for 1% of the data; the engine aggregates all 20 million rows in about the same time or less, and only 8 rows come back. Scaling the driver version up means a 100 times bigger collect, or a driver out of memory.

> 🎯 **Exam tip:** "the job got slower and the driver ran out of memory after someone added `toPandas()`": keep the aggregation in Spark and collect only the small result. Upsizing the driver is the wrong answer. Need pandas syntax at scale? Use the pandas API on Spark or a pandas UDF.

```docs
Pandas API on Spark | https://docs.databricks.com/aws/en/pandas/pandas-on-spark
```

## 🔁 Driver trap 2: a Python loop of Spark jobs

A `for` loop that runs one query per country, per day or per customer launches many small jobs one after another. Each one scans again. One `GROUP BY` does the same work in a single pass.

```python run
# One Spark job per country vs one GROUP BY
countries = [r.country for r in spark.sql("SELECT DISTINCT country FROM po_customers").collect()]
JOIN = "FROM po_orders o JOIN po_customers c ON o.customer_id = c.customer_id"

def per_country_loop():
    return {c: spark.sql(f"SELECT count(*) {JOIN} WHERE c.country = '{c}'").first()[0] for c in countries}

timed(f"loop: {len(countries)} jobs", per_country_loop, runs=1)
timed("one GROUP BY", f"SELECT c.country, count(*) AS orders {JOIN} GROUP BY c.country", runs=1)
```

Expected: the loop takes several times longer than the single query: 12 countries, so 12 scans of `po_orders` and 12 joins. The same goes for `display()` and repeated `count()` left in a production job: each one re-runs the plan.

## 🧱 Plan bloat: build the plan once

Spark is lazy: transformations build a plan, actions run it. A careless loop makes the plan long and slow to analyse.

```viz code
title: Plan bloat, and the fix
lang: python
---
# ❌ one projection per loop step, and a schema request every time
for c in metric_cols:
    if c in df.columns:
        df = df.withColumn(c + "_x2", F.col(c) * 2)

# ✅ one projection, the schema read once
cols = set(df.columns)
df = df.withColumns({c + "_x2": F.col(c) * 2 for c in metric_cols if c in cols})

# ❌ dedupe on every column (shuffles the full row width)
df.dropDuplicates()
# ✅ dedupe on the key that defines a duplicate
df.dropDuplicates(["order_id"])
---
2-4 | Loop | Each `withColumn` adds another projection layer to the plan.
3 | Schema access | On Spark Connect (serverless) `df.columns` asks the server to analyse the plan: one round trip per new DataFrame.
7-8 | One step | `withColumns` takes a dict: one layer, one analysis.
11 | Full-width dedupe | Compares whole rows, so every column goes through the shuffle.
13 | Key dedupe | Only the key decides; say what you mean.
```

```docs
Compare Spark Connect to Spark Classic | https://docs.databricks.com/aws/en/spark/connect-vs-classic
```

## 🪜 The UDF ladder

Before writing a UDF, look for a built-in function: strings, dates, math, arrays, maps and JSON are all covered. Step down the ladder only when you must.

```viz timeline
{"title": "Fastest to slowest",
 "items": [
  {"label": "1", "title": "Built-in functions", "sub": "SQL and higher-order functions", "color": "green", "note": "Run in Photon's vectorized engine. No Python process, no serialization. Always try this first."},
  {"label": "2", "title": "SQL UDF", "sub": "CREATE FUNCTION ... RETURN expr", "color": "teal", "note": "The body is a SQL expression, so it stays in the engine, and it is governed and reusable in Unity Catalog."},
  {"label": "3", "title": "pandas UDF / Arrow Python UDF", "sub": "batches through Arrow", "color": "amber", "note": "Python runs in a separate worker on batches of rows. Serialization is cheap, but the operator leaves Photon."},
  {"label": "4", "title": "Pickled Python UDF", "sub": "row at a time", "color": "red", "note": "Each row is pickled to Python and back. Slowest, and off Photon. On serverless environment 5 and later, Arrow is the default for Python UDFs."},
  {"label": "UC", "title": "Unity Catalog Python UDF", "sub": "CREATE FUNCTION ... LANGUAGE PYTHON", "color": "purple", "note": "Governed and shareable, runs in an isolated sandbox. Still Python, so still off Photon."}
 ]}
```

> 🎯 **Exam tip:** Arrow reduces the cost of moving rows to Python. It does **not** bring the operator back into Photon. Only built-in expressions (and SQL bodies made of them) stay there.

```docs
pandas UDFs | https://docs.databricks.com/aws/en/udf/pandas
UDFs in Unity Catalog | https://docs.databricks.com/aws/en/udf/unity-catalog
Arrow Python UDFs (Apache Spark) | https://spark.apache.org/docs/latest/api/python/tutorial/sql/arrow_pandas.html
```

## 🐍 One label, four implementations

The label is the first three letters of the category plus a price band: `BOO-A`, `TOY-C`. The four versions must agree before you race them.

```python run
# The same tier label four ways: built-in, SQL UDF, Python UDF, pandas UDF
import pandas as pd
from pyspark.sql.functions import udf, pandas_udf
from pyspark.sql.types import StringType

def price_band_py(category, price):
    if category is None or price is None:
        return None
    band = "A" if price >= 50 else "B" if price >= 20 else "C"
    return category[:3].upper() + "-" + band

band_udf = udf(price_band_py, StringType())       # Arrow-batched by default on serverless environment 5+

@pandas_udf("string")
def band_pandas(category: pd.Series, price: pd.Series) -> pd.Series:
    band = pd.Series("C", index=price.index).mask(price >= 20, "B").mask(price >= 50, "A")
    return category.str[:3].str.upper() + "-" + band

spark.sql("""CREATE OR REPLACE FUNCTION po_price_band(category STRING, price DOUBLE)
RETURNS STRING
RETURN concat(upper(substr(category, 1, 3)), '-',
              CASE WHEN price >= 50 THEN 'A' WHEN price >= 20 THEN 'B' ELSE 'C' END)""")

builtin_tier = F.concat(F.upper(F.substring("category", 1, 3)), F.lit("-"),
                        F.when(F.col("price") >= 50, "A").when(F.col("price") >= 20, "B").otherwise("C"))
variants = {
    "built-in":   lines.withColumn("tier", builtin_tier),
    "SQL UDF":    lines.withColumn("tier", F.expr("po_price_band(category, price)")),
    "Python UDF": lines.withColumn("tier", band_udf("category", "price")),
    "pandas UDF": lines.withColumn("tier", band_pandas("category", "price")),
}
check = {n: sorted(df.where("pmod(order_id, 100) = 0").groupBy("tier").count().collect()) for n, df in variants.items()}
print("All four agree on a 1% sample:", all(v == check["built-in"] for v in check.values()))
print([tuple(r) for r in check["built-in"]][:6], "...")
```

Expected: `All four agree on a 1% sample: True`, then labels such as `('APP-A', ...)`, `('APP-B', ...)`.

The fifth version, a Unity Catalog Python UDF, is display-only here (it starts sandboxes and is the slowest to run):

```sql
-- Display-only: a governed Python UDF in Unity Catalog
CREATE OR REPLACE FUNCTION po_price_band_py(category STRING, price DOUBLE)
RETURNS STRING
LANGUAGE PYTHON
AS $$
if category is None or price is None:
    return None
band = "A" if price >= 50 else "B" if price >= 20 else "C"
return category[:3].upper() + "-" + band
$$;
```

```docs
CREATE FUNCTION (SQL and Python) | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-sql-function
```

## ⏱️ Race them

Each variant groups all 20 million rows by the label, so the label is computed for every row. The Python variants get a single run without warm-up: the gap is large enough.

```python run
# Same work, four engines' worth of difference
results = {}
for name, df in variants.items():
    python = "UDF" in name and name != "SQL UDF"
    results[name] = timed(name, df.groupBy("tier").count(), runs=1 if python else 2, warmup=0 if python else 1)
base = results["built-in"]
for name, secs in results.items():
    print(f"{name:11} {secs:7.2f}s   {secs / base:5.1f}x the built-in")
```

Expected: built-in and SQL UDF within a second or two of each other; the Python UDF and the pandas UDF several times slower. The exact factor depends on the run; the order does not.

```docs
Python scalar UDFs | https://docs.databricks.com/aws/en/udf/python
```

## ⚡ Verify in the plan, the profile and query history

The plan shows where Python enters. The profile and `system.query.history` show what it cost.

```python run
# Which plans contain a Python evaluation node?
for name, df in variants.items():
    df.createOrReplaceTempView("po_tier_v")
    tree = spark.sql("EXPLAIN FORMATTED SELECT tier, count(*) FROM po_tier_v GROUP BY tier").first()[0].split("\n\n")[0]
    nodes = [line.strip(" +-:*") for line in tree.splitlines() if "Python" in line]
    print(f"{name:11} {nodes or 'no Python node: stays in the engine'}")
```

Expected: no Python node for the built-in and the SQL UDF; an `ArrowEvalPython` (or `BatchEvalPython`) node for the Python and pandas UDFs.

| Where | What to read |
|---|---|
| Query profile, Execution details | percent of task time in Photon: near 100% for built-ins |
| Query profile, graph | the Python eval operator holds most of the time; non-Photon operators are drawn in a different colour |
| Performance insights | `COVERAGE_PHOTON`: part of the query used the standard engine |
| `system.query.history` | `total_task_duration_ms`: the compute you pay for, steadier than wall time |

```python run
# total_task_duration_ms of each timed variant (needs SELECT on system.query.history; lags 5 to 10 minutes)
for name in variants:
    m = query_metrics(name)
    if m is not None:
        display(m.select("start_time", "execution_duration_ms", "total_task_duration_ms", "read_mb"))
```

Expected, once the rows have landed: the Python variants use many times the task time of the built-in. On serverless, task time is what drives DBUs, so this is the cost of leaving Photon.

```docs
Photon | https://docs.databricks.com/aws/en/compute/photon
Query performance insights | https://docs.databricks.com/aws/en/sql/user/queries/performance-insights
```

## Exercise 1: retire a Python UDF

A nightly report labels orders with a Python UDF. Rewrite it with built-ins, prove the answer is identical, then compare the times. **Predict** first: by how much will the built-in win?

```python todo
import time
from pyspark.sql import functions as F
from pyspark.sql.functions import udf
from pyspark.sql.types import StringType

def order_label(status, amount):
    if status in ("CANCELLED", "RETURNED"):
        return "LOST"
    return "BIG" if amount >= 300 else "SMALL"

label_udf = udf(order_label, StringType())
orders = spark.table("po_orders").withColumn("amount", F.col("amount").cast("double"))
slow = orders.withColumn("label", label_udf("status", "amount")).groupBy("label").count()

# TODO 1: build `fast` with F.when / F.col only (no UDF), same columns as `slow`
# TODO 2: prove equality: slow.exceptAll(fast) and fast.exceptAll(slow) must both be empty
# TODO 3: time slow.collect() and fast.collect() with time.perf_counter()
```

```python solution
fast = (orders.withColumn("label", F.when(F.col("status").isin("CANCELLED", "RETURNED"), "LOST")
                                     .when(F.col("amount") >= 300, "BIG")
                                     .otherwise("SMALL"))
              .groupBy("label").count())

print("identical:", slow.exceptAll(fast).count() == 0 and fast.exceptAll(slow).count() == 0)

for name, df in [("Python UDF", slow), ("built-in", fast)]:
    t0 = time.perf_counter()
    df.collect()
    print(f"{name:10} {time.perf_counter() - t0:.2f}s")
# The built-in stays in Photon: no Python worker, no serialization of 10M rows.

# Clean up the function of this demo:
# spark.sql("DROP FUNCTION IF EXISTS po_price_band")
```

## ⚠️ Common mistakes

- ❌ `collect()` or `toPandas()` on a fact table, then pandas on the driver. Aggregate in Spark, collect the summary.
- ❌ A Python loop that runs one query per key. Use one `GROUP BY` or a join to a key table.
- ❌ Writing a Python UDF for logic that `when`, `concat`, `regexp_extract` or a higher-order function already covers.
- ❌ Believing Arrow (or a pandas UDF) keeps the query in Photon. It only makes the trip to Python cheaper.
- ❌ `display()` and `count()` left in a scheduled job: each one runs the plan again.
- ✅ Prove a rewrite with `exceptAll` both ways, then compare `total_task_duration_ms`.

## 🧭 Cheat sheet

| Need | Use |
|---|---|
| Label, parse, compute per row | built-in functions, `CASE WHEN`, higher-order functions |
| The same logic in many queries, governed | SQL UDF in Unity Catalog |
| A Python library on batches | pandas UDF (Arrow), off Photon |
| Pandas syntax on big data | pandas API on Spark, not `toPandas()` |
| Check where Python enters | `EXPLAIN`: `ArrowEvalPython` / `BatchEvalPython` |
| Check what it cost | profile: % task time in Photon, `COVERAGE_PHOTON`; `total_task_duration_ms` |
