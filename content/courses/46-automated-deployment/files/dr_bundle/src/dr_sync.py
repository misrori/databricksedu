# Databricks notebook source
# MAGIC %md
# MAGIC # DR sync: deep clone every listed table into the replica schema
# MAGIC The replication job of the `ad_dr` bundle. Each run commits only what changed since the last
# MAGIC sync (look at `num_copied_files`), then prints how far each replica is behind its source.
# MAGIC In a real setup the replica schema sits in a bucket in the DR region; in this course `ad_stage`
# MAGIC stands in for it.
# MAGIC
# MAGIC Job parameters (they arrive as widgets): `catalog`, `source_schema`, `replica_schema`, `tables`.

# COMMAND ----------

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("source_schema", "ad_prod")
dbutils.widgets.text("replica_schema", "ad_stage")
dbutils.widgets.text("tables", "ad_dr_visits")
catalog = dbutils.widgets.get("catalog")
source_schema = dbutils.widgets.get("source_schema")
replica_schema = dbutils.widgets.get("replica_schema")
tables = [t.strip() for t in dbutils.widgets.get("tables").split(",") if t.strip()]
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."
assert source_schema != replica_schema, "The replica must not overwrite its own source."

# COMMAND ----------

from pyspark.sql import functions as F

def latest(table):
    return spark.sql(f"DESCRIBE HISTORY {table}").orderBy(F.desc("version")).first()

results = []
for t in tables:
    src, rep = f"`{catalog}`.`{source_schema}`.`{t}`", f"`{catalog}`.`{replica_schema}`.`{t}`"
    m = spark.sql(f"CREATE OR REPLACE TABLE {rep} DEEP CLONE {src}").first().asDict()
    synced = (latest(rep).operationParameters or {}).get("sourceVersion")
    results.append((t, int(latest(src).version), int(synced) if synced is not None else None,
                    int(m.get("num_copied_files") or 0), int(m.get("source_num_of_files") or 0)))

display(spark.createDataFrame(results, "table string, source_version long, replica_has_version long, "
                                       "copied_files long, source_files long"))
