---
title: Modular PySpark - from one big notebook to pure functions
summary: Split a monolithic notebook into small functions that take DataFrames and return DataFrames, keep reading and writing at the edges, import them from a Python package and chain them with DataFrame.transform.
icon: 🧩
level: Intermediate
minutes: 16
group: Testable code
kind: lesson
tags: [PySpark, Refactoring, Python modules, Workspace files, DataFrame.transform]
---
# Modular PySpark: from one big notebook to pure functions

> The first version of the retail load was one notebook cell of 60 lines: read the CSV, cast, filter, join, write, all mixed together, with `prod.sales` typed in three places. It worked. Nobody could test it, and nobody dared to change it.

**The one idea to remember:** keep the **logic pure** (DataFrame in, DataFrame out, no `spark.table`, no `write`, no hard-coded names) and push **reading and writing to the edges**, in a thin notebook. Pure logic can be tested; edges only need to be wired.

## 🍝 The monolith

This is what we start from (display only). Find the parts a test cannot reach.

```python
# one cell, does everything
df = spark.read.option("header", True).csv("/Volumes/prod/sales/landing/orders_landing/fact_orders")
df = df.withColumn("quantity", df.quantity.cast("int")).withColumn("discount", df.discount.cast("double"))
df = df.filter("status != 'TEST'")                       # forgot CANCELLED
p = spark.table("prod.sales.dim_product")
df = df.join(p, "product_id")                            # inner join: unknown products vanish
df = df.withColumn("net_amount", df.quantity * df.unit_price * (1 - df.discount))
df.write.mode("overwrite").saveAsTable("prod.sales.orders_silver")
```

- ❌ Input and output are fixed paths in `prod`: running it in dev overwrites production.
- ❌ To test the filter you must read the real file and write a real table.
- ❌ Two bugs hide in the middle, and nothing would tell you.

## ✂️ Cut at the edges

Look at what each line does. Only the first and last steps touch the outside world.

```viz flow
{"title": "ingest_orders, after the refactoring",
 "nodes": [{"icon": "📥", "title": "read", "sub": "spark.read.csv(landing_path)", "color": "gray"},
           {"icon": "🔤", "title": "parse_raw_orders", "sub": "strings → types", "color": "blue"},
           {"icon": "🧹", "title": "clean_orders", "sub": "valid, one row per order", "color": "teal"},
           {"icon": "💶", "title": "add_net_amount", "sub": "join products, compute amount", "color": "purple"},
           {"icon": "💾", "title": "write", "sub": "saveAsTable(dv_orders_silver)", "color": "gray"}],
 "edges": ["raw DataFrame", "typed", "clean", "silver DataFrame"],
 "steps": [
  {"label": "Edge: read", "focus": [0], "note": "The path comes from a **parameter**. In dev it points at the dev volume, in prod at the prod volume."},
  {"label": "Pure: parse", "focus": [1], "note": "`try_cast` turns bad values into NULL instead of failing. A test gives it `'five'` and expects NULL."},
  {"label": "Pure: clean", "focus": [2], "note": "Keeps COMPLETED and OPEN, drops bad keys, bad quantities and discounts, and duplicates."},
  {"label": "Pure: enrich", "focus": [3], "note": "The product table is an **argument**, not `spark.table(...)`. A test passes in two hand-made products."},
  {"label": "Edge: write", "focus": [4], "note": "The table name is unqualified: the notebook did `USE CATALOG` / `USE SCHEMA` from parameters first."}
 ]}
```

```docs
Testing PySpark | https://spark.apache.org/docs/latest/api/python/getting_started/testing_pyspark.html
Parameterize jobs | https://docs.databricks.com/aws/en/jobs/parameters
```

## 📜 What a pure function looks like

`src/retail_etl/transforms.py`, the cleaning step:

```viz code
title: src/retail_etl/transforms.py
lang: python
---
VALID_STATUSES = ("COMPLETED", "OPEN")

def clean_orders(orders: DataFrame) -> DataFrame:
    """Keep only real, valid orders: one row per order_id."""
    return (
        orders
        .where(F.col("status").isin(*VALID_STATUSES))
        .where(F.col("order_id").isNotNull() & F.col("order_date").isNotNull()
               & F.col("customer_id").isNotNull() & F.col("product_id").isNotNull())
        .where(F.col("quantity") > 0)
        .where(F.col("discount").between(0.0, 1.0))
        .dropDuplicates(["order_id"])
    )
---
1 | a named rule | The business rule is a constant with a name, not a string buried in a filter.
3 | the signature | DataFrame in, DataFrame out. Type hints tell the reader and the IDE what flows.
5-12 | one expression | No `spark`, no table names, no side effects. Same input, same output, every time.
12 | dedupe | One row per `order_id`, so a file delivered twice does not double the revenue.
```

`order_size(amount_col)` returns a **Column**, not a DataFrame: a reusable piece of an expression you can drop into any `select` or `withColumn`.

```docs
Unit testing for notebooks | https://docs.databricks.com/aws/en/notebooks/testing
```

## 📦 Import it like any package

Code you want to import goes in **`.py` workspace files**, not in notebooks. The package folder is `src/`, so add that to `sys.path`.

```python run
# Make retail_etl importable from this notebook
import os, sys
PROJECT = os.path.join(os.getcwd(), "retail_project")
SRC = os.path.join(PROJECT, "src")
if SRC not in sys.path:
    sys.path.insert(0, SRC)

from retail_etl import transforms
print(transforms.__file__)
print("valid statuses:", transforms.VALID_STATUSES)
```

The thin notebook `src/notebooks/ingest_orders` does the same with `os.path.abspath("..")`: its working directory is its own folder.

```docs
Work with Python modules | https://docs.databricks.com/aws/en/files/workspace-modules
Share code between notebooks | https://docs.databricks.com/aws/en/notebooks/share-code
```

## 🧪 Run the pure steps on the landing file

The setup wrote 20,000 new orders as CSV, every column a string. Chain the functions with `DataFrame.transform`, which passes extra arguments on.

```python run
# read (edge) → parse → clean → add_net_amount
raw = spark.read.option("header", True).csv(DA.path("orders_landing", "fact_orders"))
products = spark.table("dim_product")

silver = (raw
          .transform(transforms.parse_raw_orders)
          .transform(transforms.clean_orders)
          .transform(transforms.add_net_amount, products))

print(f"raw {raw.count():,} rows → silver {silver.count():,} rows")
silver.printSchema()
```

Expected: **20,000 → 18,400**. The 1,600 missing rows are the CANCELLED and TEST orders of the file.

```docs
DataFrame.transform | https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrame.transform.html
```

## 🧱 Columns as building blocks

A Column function composes with anything. Use `order_size` and `revenue_by_category` on the silver DataFrame.

```python run
# A Column helper and an aggregate helper
display(silver.groupBy(transforms.order_size("net_amount").alias("size")).count().orderBy("size"))
display(transforms.revenue_by_category(silver))
```

Electronics has far fewer orders than Books but the most revenue: the expensive products are rare.

```docs
pyspark.sql.Column | https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.Column.html
```

## 💾 The other edge: write

Writing is the notebook's job. Here we write the same table the job's `ingest` task writes, so later lessons can check it.

```python run
# Edge: write the silver table into your schema
silver.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable("dv_orders_silver")
print(DA.table("dv_orders_silver"), spark.table("dv_orders_silver").count(), "rows")
```

```docs
DataFrameWriter.saveAsTable | https://spark.apache.org/docs/latest/api/python/reference/pyspark.sql/api/pyspark.sql.DataFrameWriter.saveAsTable.html
```

## 🔄 Changed the module? Reload it

Python imports a module **once** per session. If you edit `transforms.py` in the editor, this notebook keeps the old version until you reload.

```python
import importlib
importlib.reload(transforms)          # one module, now

%load_ext autoreload                  # or: reload changed modules before every cell
%autoreload 2
```

> 🎯 **Exam tip:** `%run ./other_notebook` pastes another **notebook** into this one (its variables appear here). `import` works on **`.py` files** (workspace files or a package) and is what you test. Questions about "sharing code between notebooks" and "making code testable" want modules and `import`, not `%run`.

```docs
Work with Python modules (autoreload) | https://docs.databricks.com/aws/en/files/workspace-modules
Share code between notebooks | https://docs.databricks.com/aws/en/notebooks/share-code
```

## Exercise 1: spot the impure function

Which of these two can a unit test call without any table existing? Make the other one pure by changing its signature, then run both on `fact_orders`.

```python todo
from pyspark.sql import functions as F

def completed_revenue_a(df):
    p = spark.table("dim_product")
    return df.where("status = 'COMPLETED'").join(p, "product_id").agg(F.sum(F.col("quantity") * F.col("unit_price")).alias("rev"))

def completed_revenue_b(df, products):
    # TODO: the same logic, but use the products argument
    ...

# TODO: call both with spark.table("fact_orders") and compare the results
```

```python solution
from pyspark.sql import functions as F

def completed_revenue_a(df):
    p = spark.table("dim_product")                     # hidden input: impure
    return df.where("status = 'COMPLETED'").join(p, "product_id").agg(F.sum(F.col("quantity") * F.col("unit_price")).alias("rev"))

def completed_revenue_b(df, products):                 # every input is an argument: pure
    return df.where("status = 'COMPLETED'").join(products, "product_id").agg(F.sum(F.col("quantity") * F.col("unit_price")).alias("rev"))

orders = spark.table("fact_orders")
print(completed_revenue_a(orders).first().rev, completed_revenue_b(orders, spark.table("dim_product")).first().rev)
# b can be tested with two hand-made products; a always needs the real dim_product table
```

## Exercise 2: sizes of the dirty file

Run `parse_raw_orders`, `clean_orders` and `add_net_amount` on `raw/orders_dirty.csv` (13 rows). Predict first: how many rows survive, and which one has no `net_amount`?

```python todo
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms

# TODO: read DA.path("raw", "orders_dirty.csv") with a header, chain the three functions,
#       show order_id, category, net_amount and order_size("net_amount")
```

```python solution
import os, sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms

dirty = spark.read.option("header", True).csv(DA.path("raw", "orders_dirty.csv"))
out = (dirty.transform(transforms.parse_raw_orders)
            .transform(transforms.clean_orders)
            .transform(transforms.add_net_amount, spark.table("dim_product")))
display(out.select("order_id", "category", "net_amount", transforms.order_size("net_amount").alias("size")).orderBy("order_id"))
# 5 rows: 70001, 70002, 70010 (once), 70011, 70012. 70011 has product 41, which does not exist: NULL amount, size 'unknown'
# Clean up when you are done
# spark.sql("DROP TABLE IF EXISTS dv_orders_silver")
```

## ⚠️ Common mistakes

- ❌ `spark.table(...)` or `spark.sql(...)` inside a transform: the function now needs real tables.
- ❌ `display()` or `.collect()` inside a transform: it runs a job every time it is called.
- ❌ Importable code in a notebook: `import` cannot load it; only `%run` can.
- ❌ Editing `transforms.py` and wondering why nothing changed: reload the module.
- ✅ Parameters for catalog, schema and paths; one thin notebook that wires the edges.

## 🧭 Cheat sheet

| Goal | How |
|---|---|
| Import a workspace package | `sys.path.insert(0, ".../src")`, then `from retail_etl import transforms` |
| Chain functions | `df.transform(f).transform(g, arg)` |
| Reusable expression | a function that returns a `Column` |
| Pick up an edited module | `importlib.reload(m)` or `%autoreload 2` |
| Share a notebook's variables | `%run ./notebook` (not testable) |
