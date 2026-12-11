# Databricks notebook source
# MAGIC %md
# MAGIC # Report: a daily summary of the health visits
# MAGIC The workload of the `ad_dr` bundle. It reads `ad_dr_visits` in the schema the target gives
# MAGIC (`ad_prod` in prod, the replica in dr) and rebuilds `ad_dr_daily` next to it.
# MAGIC
# MAGIC Job parameters (they arrive as widgets): `catalog`, `schema`, `target`.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_prod")
dbutils.widgets.text("target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
target = dbutils.widgets.get("target")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

fq = f"`{catalog}`.`{schema}`"
print(f"target {target}: {fq}.ad_dr_visits -> {fq}.ad_dr_daily")

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE {fq}.ad_dr_daily AS
SELECT visit_date,
       count(*)                                         AS visits,
       round(avg(bmi), 1)                               AS avg_bmi,
       round(avg(CASE WHEN high_cholest = 2 THEN 1.0 ELSE 0.0 END), 3) AS share_high_cholest
FROM {fq}.ad_dr_visits
GROUP BY visit_date
""")
display(spark.sql(f"SELECT * FROM {fq}.ad_dr_daily ORDER BY visit_date"))
