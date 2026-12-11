# Databricks notebook source
# MAGIC %md
# MAGIC # Lab bronze: every health CSV of this environment as a table
# MAGIC Job parameters (widgets): `catalog`, `schema`, `raw_path`, `target`.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("raw_path", "")
dbutils.widgets.text("target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
raw_path = dbutils.widgets.get("raw_path") or f"/Volumes/{catalog}/{schema}/health"
target = dbutils.widgets.get("target")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."
print(f"target {target}: reading {raw_path} into {catalog}.{schema}.ad_lab_health_bronze")

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE `{catalog}`.`{schema}`.ad_lab_health_bronze AS
SELECT *, _metadata.file_name AS file_name, current_timestamp() AS load_ts
FROM read_files('{raw_path}', format => 'csv', header => true)
""")
print(spark.table(f"`{catalog}`.`{schema}`.ad_lab_health_bronze").count(), "rows in bronze")
