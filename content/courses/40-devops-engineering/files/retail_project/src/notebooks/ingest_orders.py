# Databricks notebook source
# MAGIC %md
# MAGIC # Ingest orders: landing CSV -> dv_orders_silver
# MAGIC A thin notebook: it reads parameters, calls the tested functions of `retail_etl.transforms`
# MAGIC and writes one table. All the logic lives in `src/retail_etl`, where the unit tests can reach it.
# MAGIC
# MAGIC Parameters (job parameters or widgets): `catalog`, `schema`, `landing_path`.

# COMMAND ----------

import os
import sys

# this notebook lives in src/notebooks; the package is in src/
sys.path.insert(0, os.path.abspath(".."))
from retail_etl import transforms  # noqa: E402

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "")
dbutils.widgets.text("landing_path", "")
catalog = dbutils.widgets.get("catalog") or spark.sql("SELECT current_catalog()").first()[0]
schema = dbutils.widgets.get("schema") or spark.sql("SELECT current_schema()").first()[0]
landing_path = dbutils.widgets.get("landing_path") or f"/Volumes/{catalog}/{schema}/landing/orders_landing/fact_orders"
spark.sql(f"USE CATALOG `{catalog}`")
spark.sql(f"USE SCHEMA `{schema}`")
print(f"catalog={catalog} schema={schema} landing_path={landing_path}")

# COMMAND ----------

raw = spark.read.option("header", True).csv(landing_path)          # every column is a string
orders = transforms.clean_orders(transforms.parse_raw_orders(raw))
silver = transforms.add_net_amount(orders, spark.table("dim_product"))
silver.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable("dv_orders_silver")
print(f"dv_orders_silver: {spark.table('dv_orders_silver').count():,} rows from {raw.count():,} raw rows")
