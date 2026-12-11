# Databricks notebook source
# MAGIC %md
# MAGIC # Lab task 1: load the health visits
# MAGIC Reads the CSV files of the environment's `health` volume into `ad_lab_health_bronze`.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
assert catalog, "No catalog: did the job pass the catalog parameter?"

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE `{catalog}`.`{schema}`.ad_lab_health_bronze AS
SELECT *, _metadata.file_name AS file_name, current_timestamp() AS load_ts
FROM read_files('/Volumes/{catalog}/{schema}/health/', format => 'csv', header => true)
""")
print(spark.table(f"`{catalog}`.`{schema}`.ad_lab_health_bronze").count(), "visits loaded into", f"{catalog}.{schema}")
