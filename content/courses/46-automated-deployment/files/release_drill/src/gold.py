# Databricks notebook source
# MAGIC %md
# MAGIC # Gold: visits per day and cholesterol label, plus one line in the release log
# MAGIC Gold is recomputed from silver on every run, so once silver is right, the next run makes gold right.
# MAGIC The release log `ad_drill_runs` records which release ran and which silver version it left behind:
# MAGIC that version number is what a data rollback needs.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("release", "manual")
dbutils.widgets.text("target", "manual")
dbutils.widgets.text("run_id", "")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
release = dbutils.widgets.get("release")
target = dbutils.widgets.get("target")
run_id = dbutils.widgets.get("run_id")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

fq = f"`{catalog}`.`{schema}`"

# COMMAND ----------

spark.sql(f"""
CREATE OR REPLACE TABLE {fq}.ad_drill_gold_daily AS
SELECT visit_date, cholest_label, count(*) AS visits, round(avg(bmi), 1) AS avg_bmi
FROM {fq}.ad_drill_silver
GROUP BY ALL
""")

silver_version = spark.sql(f"DESCRIBE HISTORY {fq}.ad_drill_silver LIMIT 1").first()["version"]
spark.sql(f"""
CREATE TABLE IF NOT EXISTS {fq}.ad_drill_runs
  (release STRING, target STRING, bronze_rows BIGINT, silver_rows BIGINT, gold_visits BIGINT,
   silver_version BIGINT, run_id STRING, run_ts TIMESTAMP)
""")
spark.sql(f"""
INSERT INTO {fq}.ad_drill_runs
SELECT '{release}', '{target}',
       (SELECT count(*) FROM {fq}.ad_drill_bronze),
       (SELECT count(*) FROM {fq}.ad_drill_silver),
       (SELECT sum(visits) FROM {fq}.ad_drill_gold_daily),
       {silver_version}, '{run_id}', current_timestamp()
""")
display(spark.sql(f"SELECT * FROM {fq}.ad_drill_runs ORDER BY run_ts DESC LIMIT 5"))
