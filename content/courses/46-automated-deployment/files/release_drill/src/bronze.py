# Databricks notebook source
# MAGIC %md
# MAGIC # Bronze: load new raw files, as they are
# MAGIC `COPY INTO` remembers which files it has loaded, so a rerun loads only new files.
# MAGIC Every column stays a STRING: bronze keeps what the source sent, so silver can always be rebuilt from it.
# MAGIC The same notebook in every release of the drill (v1, v2, v3).

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
dbutils.widgets.text("raw_path", "")
dbutils.widgets.text("release", "manual")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
raw_path = dbutils.widgets.get("raw_path") or f"/Volumes/{catalog}/{schema}/ad_drill_raw"
release = dbutils.widgets.get("release")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."

bronze = f"`{catalog}`.`{schema}`.ad_drill_bronze"
print(f"release {release}: {raw_path} -> {bronze}")

# COMMAND ----------

spark.sql(f"CREATE TABLE IF NOT EXISTS {bronze}")      # no columns yet: COPY INTO takes them from the files

r = spark.sql(f"""
COPY INTO {bronze}
FROM (SELECT *, _metadata.file_name AS file_name, current_timestamp() AS load_ts FROM '{raw_path}')
FILEFORMAT = CSV
PATTERN = '*.csv'
FORMAT_OPTIONS ('header' = 'true')
COPY_OPTIONS ('mergeSchema' = 'true')
""").first().asDict()
print("rows inserted by this run:", r.get("num_inserted_rows"), "(0 = no new files)")
