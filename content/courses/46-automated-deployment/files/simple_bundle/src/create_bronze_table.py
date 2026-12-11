# Databricks notebook source
# MAGIC %md
# MAGIC # Bronze: the raw health CSV as a table
# MAGIC Reads every CSV in `/Volumes/<catalog>/<schema>/health/` and adds where each row came from.
# MAGIC The job passes `catalog`, `schema` and `display_target` as job parameters; they arrive as widgets.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("display_target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
target = dbutils.widgets.get("display_target")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."
print(f"target {target}: reading /Volumes/{catalog}/{schema}/health/ into {catalog}.{schema}.ad_simple_health_bronze")

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE `{catalog}`.`{schema}`.ad_simple_health_bronze AS
SELECT *,
       _metadata.file_name              AS file_name,
       _metadata.file_modification_time AS file_modification_time,
       current_timestamp()              AS load_ts
FROM read_files('/Volumes/{catalog}/{schema}/health/', format => 'csv', header => true)
""")
print(spark.table(f"`{catalog}`.`{schema}`.ad_simple_health_bronze").count(), "rows in bronze")
