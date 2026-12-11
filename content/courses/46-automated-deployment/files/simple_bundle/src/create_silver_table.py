# Databricks notebook source
# MAGIC %md
# MAGIC # Silver: typed, labelled, without PII
# MAGIC Casts the columns, adds a cholesterol label and an age group, and leaves out `PII` and the load metadata.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("display_target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE `{catalog}`.`{schema}`.ad_simple_health_silver AS
SELECT CAST(ID AS INT)              AS id,
       CAST(date AS DATE)           AS visit_date,
       CAST(Age AS DOUBLE)          AS age,
       CASE WHEN Age < 30 THEN '18-29' WHEN Age < 45 THEN '30-44'
            WHEN Age < 60 THEN '45-59' WHEN Age < 75 THEN '60-74' ELSE '75+' END AS age_group,
       CAST(BMI AS DOUBLE)          AS bmi,
       CAST(HighBP AS DOUBLE) = 1.0 AS high_bp,
       CAST(HighCholest AS INT)     AS high_cholest,
       CASE CAST(HighCholest AS INT) WHEN 0 THEN 'Normal' WHEN 1 THEN 'Above average'
                                     WHEN 2 THEN 'High' ELSE 'Unknown' END AS cholest_label,
       CAST(Education AS DOUBLE)    AS education,
       CAST(income AS INT)          AS income
FROM `{catalog}`.`{schema}`.ad_simple_health_bronze
""")
print(spark.table(f"`{catalog}`.`{schema}`.ad_simple_health_silver").count(), "rows in silver")
