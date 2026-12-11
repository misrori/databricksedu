# Databricks notebook source
# MAGIC %md
# MAGIC # Smoke check: did the pipeline produce a usable gold table?
# MAGIC The last task of the job. CI runs the job after every stage deploy (`bundle run -t stage`), so a
# MAGIC failure here fails the GitHub workflow too. It checks what a consumer would notice first:
# MAGIC the gold view exists, it has rows, and silver and gold agree on the number of visits.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
target = dbutils.widgets.get("target")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."
fq = f"`{catalog}`.`{schema}`"

# COMMAND ----------

silver = spark.table(f"{fq}.ad_cicd_health_silver").count()
gold = spark.sql(f"SELECT coalesce(sum(visits), 0) AS n, count(*) AS groups FROM {fq}.ad_cicd_chol_by_age").first()
print(f"target {target} | {catalog}.{schema}: silver {silver:,} rows, gold {gold.n:,} visits in {gold.groups} groups")

assert silver > 0, "silver is empty: did the pipeline read the right raw_path?"
assert gold.groups > 0, "gold is empty"
assert gold.n == silver, f"gold counts {gold.n} visits but silver has {silver} rows"
print("✅ smoke check passed")
