# Databricks notebook source
# MAGIC %md
# MAGIC # Validate silver before gold is published (release v3: the gate)
# MAGIC The data checks of lessons 075 and 078 as a job task. It sits between `silver` and `gold`:
# MAGIC when a check fails, the task fails, `gold` does not run, and consumers keep yesterday's numbers.
# MAGIC Silver may hold the bad rows, but nothing downstream has read them: the repair is one table, not three.

# COMMAND ----------

import os, sys

dbutils.widgets.text("catalog", "")
dbutils.widgets.text("schema", "ad_dev")
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
assert catalog, "No catalog: run this notebook from the job, or type your catalog into the widget."
fq = f"`{catalog}`.`{schema}`"

try:                                                   # data_checks.py sits next to this notebook
    nb = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
    sys.path.insert(0, "/Workspace" + nb.rsplit("/", 1)[0])
except Exception:
    sys.path.insert(0, os.getcwd())
import data_checks as dc

# COMMAND ----------

expected = spark.sql(f"""
    SELECT count(DISTINCT ID) FROM {fq}.ad_drill_bronze WHERE ID IS NOT NULL AND date IS NOT NULL""").first()[0]
dc.gate(dc.check_table(spark, f"{fq}.ad_drill_silver", key="id",
                       required=["visit_date", "age", "bmi", "high_bp"], expected_rows=expected),
        title=f"silver in {schema}")
