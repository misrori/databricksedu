# Databricks notebook source
# MAGIC %md
# MAGIC # Quality checks (integration tests on real tables)
# MAGIC Runs the checks of `retail_etl.quality` on one orders table. If any check fails, the last cell
# MAGIC raises an AssertionError: the job task fails and the tasks after it do not start.
# MAGIC
# MAGIC Parameters: `catalog`, `schema`, `table` (default `fact_orders`).

# COMMAND ----------

import os
import sys

sys.path.insert(0, os.path.abspath(".."))
from retail_etl import quality  # noqa: E402

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "")
dbutils.widgets.text("table", "fact_orders")
catalog = dbutils.widgets.get("catalog") or spark.sql("SELECT current_catalog()").first()[0]
schema = dbutils.widgets.get("schema") or spark.sql("SELECT current_schema()").first()[0]
table = dbutils.widgets.get("table") or "fact_orders"
spark.sql(f"USE CATALOG `{catalog}`")
spark.sql(f"USE SCHEMA `{schema}`")
print(f"checking {catalog}.{schema}.{table}")

# COMMAND ----------

df = spark.table(table)
results = [
    quality.check_min_rows(df, 1),
    quality.check_not_null(df, "order_id"),
    quality.check_unique(df, "order_id"),
    quality.check_allowed_values(df, "status", ["COMPLETED", "OPEN", "CANCELLED", "TEST"]),
    quality.check_range(df, "quantity", 1, 1000),
    quality.check_foreign_key(df, "product_id", spark.table("dim_product"), "product_id"),
    quality.check_foreign_key(df, "customer_id", spark.table("dim_customer"), "customer_id"),
]
quality.run_checks(results, fail=True)
print("all checks passed")
