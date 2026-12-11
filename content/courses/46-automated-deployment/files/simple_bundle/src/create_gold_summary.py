# Databricks notebook source
# MAGIC %md
# MAGIC # Gold: cholesterol by age group
# MAGIC The third task, added in the "change and redeploy" step of the demo.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("display_target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE `{catalog}`.`{schema}`.ad_simple_health_gold AS
SELECT age_group,
       count(*)                                    AS patients,
       round(avg(bmi), 1)                          AS avg_bmi,
       round(100 * avg(CAST(high_cholest = 2 AS INT)), 1) AS pct_high_cholest
FROM `{catalog}`.`{schema}`.ad_simple_health_silver
GROUP BY age_group
""")
display(spark.table(f"`{catalog}`.`{schema}`.ad_simple_health_gold").orderBy("age_group"))
