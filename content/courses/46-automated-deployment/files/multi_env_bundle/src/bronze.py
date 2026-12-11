# Databricks notebook source
# MAGIC %md
# MAGIC # Bronze: load new health CSV files, incrementally
# MAGIC `COPY INTO` remembers which files it has loaded, so a second run loads only new files.
# MAGIC dev and stage have one file each; prod gets a new daily file (`land_prod_day` in the Classroom Setup).
# MAGIC
# MAGIC Job parameters (they arrive as widgets): `catalog`, `schema`, `raw_path`, `target`.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("raw_path", "")
dbutils.widgets.text("target", "manual run")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
raw_path = dbutils.widgets.get("raw_path") or f"/Volumes/{catalog}/{schema}/health"
target = dbutils.widgets.get("target")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

bronze = f"`{catalog}`.`{schema}`.ad_menv_health_bronze"
print(f"target {target}: {raw_path} -> {bronze}")

# COMMAND ----------

# An empty table without columns: COPY INTO takes the schema from the files (mergeSchema).
spark.sql(f"CREATE TABLE IF NOT EXISTS {bronze}")

result = spark.sql(f"""
COPY INTO {bronze}
FROM (SELECT *,
             _metadata.file_name AS file_name,
             current_timestamp() AS load_ts,
             '{target}'          AS loaded_by_target
      FROM '{raw_path}')
FILEFORMAT = CSV
PATTERN = '*.csv'
FORMAT_OPTIONS ('header' = 'true', 'inferSchema' = 'true')
COPY_OPTIONS ('mergeSchema' = 'true')
""").first()
print("rows inserted by this run:", result.asDict().get("num_inserted_rows"), "(0 = no new files)")

# COMMAND ----------

display(spark.sql(f"SELECT file_name, count(*) AS rows FROM {bronze} GROUP BY file_name ORDER BY file_name"))
