# Databricks notebook source
# MAGIC %md
# MAGIC # Silver, release v2: adds an education label for the new report
# MAGIC Release notes: "silver gets `education_label`; the date check moves to gold."
# MAGIC
# MAGIC This is the **bad release** of the drill. Read it like a reviewer: two changes write wrong rows,
# MAGIC and the job is still green. Lesson 078 finds them with the data checks, then rolls back code and data.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("release", "v2")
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
if "education_label" not in spark.table(silver).columns:              # v2: a schema change in silver
    spark.sql(f"ALTER TABLE {silver} ADD COLUMNS (education_label STRING)")

# v2: the education codes of the source, as a small lookup
spark.sql("""
CREATE OR REPLACE TEMP VIEW drill_education AS
SELECT * FROM VALUES
  (1, 'Never attended'), (2, 'Elementary'), (3, 'Some high school'), (4, 'High school graduate'),
  (5, 'Some college'), (6, 'College graduate'),
  (6, 'Graduate degree')                                 -- added for the new report... same code as above
AS education(code, label)
""")

spark.sql(f"""
CREATE OR REPLACE TEMP VIEW drill_new AS
SELECT n.*, e.label AS education_label
FROM (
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
         CAST(CAST(b.Education AS DOUBLE) AS INT) AS education_code,
         b.file_name,
         '{release}'                         AS release,
         current_timestamp()                 AS processed_ts,
         row_number() OVER (PARTITION BY b.ID ORDER BY b.load_ts DESC) AS rn
  FROM {bronze} b
  LEFT ANTI JOIN (SELECT DISTINCT file_name FROM {silver}) s ON b.file_name = s.file_name
  WHERE b.ID IS NOT NULL                                   -- v2: "the date check moves to gold"
) n
LEFT JOIN drill_education e ON n.education_code = e.code   -- one id, two labels for code 6
WHERE n.rn = 1
""")
n_new = spark.table("drill_new").count()
print(f"release {release}: {n_new:,} new rows for silver")

# COMMAND ----------

if n_new:
    spark.sql(f"""
    MERGE INTO {silver} t
    USING (SELECT * EXCEPT (rn, education_code) FROM drill_new) s
    ON t.id = s.id
    WHEN MATCHED THEN UPDATE SET *
    WHEN NOT MATCHED THEN INSERT *
    """)
display(spark.sql(f"SELECT release, file_name, count(*) AS rows FROM {silver} GROUP BY ALL ORDER BY file_name"))
