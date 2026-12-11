# Databricks notebook source
# MAGIC %md
# MAGIC # Silver: typed, labelled, without PII, plus one line in the run log
# MAGIC Rebuilds `ad_menv_health_silver` from bronze, then appends a row to `ad_menv_runs`:
# MAGIC which target ran, in which schema, how many rows. That row is the proof that each
# MAGIC target wrote to its own schema.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("target", "manual run")
dbutils.widgets.text("run_id", "")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
target = dbutils.widgets.get("target")
run_id = dbutils.widgets.get("run_id")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

fq = f"`{catalog}`.`{schema}`"

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE {fq}.ad_menv_health_silver AS
SELECT DISTINCT
       CAST(ID AS INT)              AS id,
       CAST(date AS DATE)           AS visit_date,
       CAST(Age AS DOUBLE)          AS age,
       CASE WHEN Age < 30 THEN '18-29' WHEN Age < 45 THEN '30-44'
            WHEN Age < 60 THEN '45-59' WHEN Age < 75 THEN '60-74' ELSE '75+' END AS age_group,
       CAST(BMI AS DOUBLE)          AS bmi,
       CAST(HighBP AS DOUBLE) = 1.0 AS high_bp,
       CASE CAST(HighCholest AS INT) WHEN 0 THEN 'Normal' WHEN 1 THEN 'Above average'
                                     WHEN 2 THEN 'High' ELSE 'Unknown' END AS cholest_label,
       file_name
FROM {fq}.ad_menv_health_bronze
WHERE ID IS NOT NULL AND date IS NOT NULL
""")

# COMMAND ----------

spark.sql(f"""
CREATE TABLE IF NOT EXISTS {fq}.ad_menv_runs
  (target STRING, schema_name STRING, bronze_rows BIGINT, silver_rows BIGINT,
   files INT, run_id STRING, run_ts TIMESTAMP)
""")
spark.sql(f"""
INSERT INTO {fq}.ad_menv_runs
SELECT '{target}', '{schema}',
       (SELECT count(*) FROM {fq}.ad_menv_health_bronze),
       (SELECT count(*) FROM {fq}.ad_menv_health_silver),
       (SELECT count(DISTINCT file_name) FROM {fq}.ad_menv_health_bronze),
       '{run_id}', current_timestamp()
""")
display(spark.sql(f"SELECT * FROM {fq}.ad_menv_runs ORDER BY run_ts DESC LIMIT 5"))
