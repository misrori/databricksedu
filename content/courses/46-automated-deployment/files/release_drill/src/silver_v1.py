# Databricks notebook source
# MAGIC %md
# MAGIC # Silver, release v1: typed, validated, one row per patient visit id
# MAGIC Incremental: it processes only the bronze files that silver does not hold yet, and MERGEs them by `id`.
# MAGIC Silver records its own progress in its rows (`file_name`), so if you RESTORE silver to an older version,
# MAGIC the next run processes the files of the removed versions again. No checkpoint to reset.
# MAGIC Rows without an `ID` or a `date` are rejected (they stay in bronze).

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("release", "v1")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
release = dbutils.widgets.get("release")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

fq = f"`{catalog}`.`{schema}`"
bronze, silver = f"{fq}.ad_drill_bronze", f"{fq}.ad_drill_silver"

# COMMAND ----------

spark.sql(f"""
CREATE TABLE IF NOT EXISTS {silver}
  (id INT, visit_date DATE, age DOUBLE, age_group STRING, bmi DOUBLE, high_bp BOOLEAN,
   cholest_label STRING, income INT, file_name STRING, release STRING, processed_ts TIMESTAMP)
""")

# The new rows: bronze files silver has not seen, valid rows only, newest load per id
spark.sql(f"""
CREATE OR REPLACE TEMP VIEW drill_new AS
SELECT * FROM (
  SELECT CAST(b.ID AS INT)                   AS id,
         CAST(b.date AS DATE)                AS visit_date,
         CAST(b.Age AS DOUBLE)               AS age,
         CASE WHEN CAST(b.Age AS DOUBLE) < 30 THEN '18-29' WHEN CAST(b.Age AS DOUBLE) < 45 THEN '30-44'
              WHEN CAST(b.Age AS DOUBLE) < 60 THEN '45-59' WHEN CAST(b.Age AS DOUBLE) < 75 THEN '60-74'
              ELSE '75+' END                 AS age_group,
         CAST(b.BMI AS DOUBLE)               AS bmi,
         CAST(b.HighBP AS DOUBLE) = 1.0      AS high_bp,
         CASE CAST(b.HighCholest AS INT) WHEN 0 THEN 'Normal' WHEN 1 THEN 'Above average'
                                         WHEN 2 THEN 'High' ELSE 'Unknown' END AS cholest_label,
         CAST(b.income AS INT)               AS income,
         b.file_name,
         '{release}'                         AS release,
         current_timestamp()                 AS processed_ts,
         row_number() OVER (PARTITION BY b.ID ORDER BY b.load_ts DESC) AS rn
  FROM {bronze} b
  LEFT ANTI JOIN (SELECT DISTINCT file_name FROM {silver}) s ON b.file_name = s.file_name
  WHERE b.ID IS NOT NULL AND b.date IS NOT NULL            -- v1: reject rows without a key or a date
) WHERE rn = 1
""")
n_new = spark.table("drill_new").count()
print(f"release {release}: {n_new:,} new valid rows for silver")

# COMMAND ----------

if n_new:
    spark.sql(f"""
    MERGE INTO {silver} t
    USING (SELECT * EXCEPT (rn) FROM drill_new) s
    ON t.id = s.id
    WHEN MATCHED THEN UPDATE SET
      visit_date = s.visit_date, age = s.age, age_group = s.age_group, bmi = s.bmi, high_bp = s.high_bp,
      cholest_label = s.cholest_label, income = s.income, file_name = s.file_name, release = s.release,
      processed_ts = s.processed_ts
    WHEN NOT MATCHED THEN INSERT
      (id, visit_date, age, age_group, bmi, high_bp, cholest_label, income, file_name, release, processed_ts)
      VALUES (s.id, s.visit_date, s.age, s.age_group, s.bmi, s.high_bp, s.cholest_label, s.income,
              s.file_name, s.release, s.processed_ts)
    """)
display(spark.sql(f"SELECT release, file_name, count(*) AS rows FROM {silver} GROUP BY ALL ORDER BY file_name"))
