# Databricks notebook source
# MAGIC %md
# MAGIC # Stage-only check: is silver big enough?
# MAGIC Stage holds a larger copy of prod data, so a run there must produce at least `min_rows` rows.
# MAGIC The task fails (and with it the job run) when it does not. Only the stage target adds this task.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_stage")
dbutils.widgets.text("min_rows", "1")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
min_rows = int(dbutils.widgets.get("min_rows"))
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

n = spark.table(f"`{catalog}`.`{schema}`.ad_lab_health_silver").count()
print(f"{catalog}.{schema}.ad_lab_health_silver: {n:,} rows (need at least {min_rows:,})")
assert n >= min_rows, f"only {n} rows in {schema}: did this run read the stage files?"
