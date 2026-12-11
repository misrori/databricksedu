# Databricks notebook source
# MAGIC %md
# MAGIC # Lab task 2: cholesterol by age group
# MAGIC Counts patients per age group and cholesterol level, from `min_age` up, into `ad_lab_cholesterol_by_age`.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("min_age", "18")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
min_age = float(dbutils.widgets.get("min_age"))
assert catalog, "No catalog: did the job pass the catalog parameter?"

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE `{catalog}`.`{schema}`.ad_lab_cholesterol_by_age AS
SELECT CASE WHEN Age < 30 THEN '18-29' WHEN Age < 45 THEN '30-44'
            WHEN Age < 60 THEN '45-59' WHEN Age < 75 THEN '60-74' ELSE '75+' END AS age_group,
       CASE CAST(HighCholest AS INT) WHEN 0 THEN 'Normal' WHEN 1 THEN 'Above average'
                                     WHEN 2 THEN 'High' ELSE 'Unknown' END       AS cholest_label,
       count(*)                AS patients,
       round(avg(BMI), 1)      AS avg_bmi,
       {min_age}               AS min_age
FROM `{catalog}`.`{schema}`.ad_lab_health_bronze
WHERE CAST(Age AS DOUBLE) >= {min_age}
GROUP BY ALL
""")
display(spark.table(f"`{catalog}`.`{schema}`.ad_lab_cholesterol_by_age").orderBy("age_group", "cholest_label"))
