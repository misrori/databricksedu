# Databricks notebook source
# MAGIC %md
# MAGIC # Lab silver: typed rows, and one line in ad_lab_runs
# MAGIC The run log says which target wrote, into which schema, and which raw folder it read.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("raw_path", "")
dbutils.widgets.text("target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
raw_path = dbutils.widgets.get("raw_path")
target = dbutils.widgets.get("target")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."
fq = f"`{catalog}`.`{schema}`"

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE {fq}.ad_lab_health_silver AS
SELECT CAST(ID AS INT) AS id, CAST(date AS DATE) AS visit_date, CAST(Age AS DOUBLE) AS age,
       CAST(BMI AS DOUBLE) AS bmi, CAST(HighCholest AS INT) AS high_cholest
FROM {fq}.ad_lab_health_bronze
WHERE ID IS NOT NULL
""")
spark.sql(f"""CREATE TABLE IF NOT EXISTS {fq}.ad_lab_runs
              (target STRING, schema_name STRING, raw_path STRING, silver_rows BIGINT, run_ts TIMESTAMP)""")
spark.sql(f"""INSERT INTO {fq}.ad_lab_runs
              SELECT '{target}', '{schema}', '{raw_path}',
                     (SELECT count(*) FROM {fq}.ad_lab_health_silver), current_timestamp()""")
display(spark.sql(f"SELECT * FROM {fq}.ad_lab_runs ORDER BY run_ts DESC LIMIT 3"))
