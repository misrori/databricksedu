---
title: "Demo: your first pipeline"
summary: Open the course pipeline folder in the Lakeflow Pipelines Editor, create the pipeline with its catalog, schema and source parameter, dry run it, run it, land a new file and see that only the new file is processed. Then compare with a full refresh.
icon: 🚀
level: Intermediate
minutes: 22
group: Building pipelines
kind: demo
tags: [Declarative Pipelines, Pipelines Editor, Dry run, Incremental refresh, Full refresh]
---
# Demo: your first pipeline

> Four SQL files in a folder become a running pipeline: bronze, silver, quarantine and gold for the shop's orders. You create it, run it twice, and read the numbers.

**The one idea to remember:** a pipeline is **a folder of source files plus settings** (catalog, schema, parameters, compute). An update reads the files, builds the graph, and refreshes every dataset in the right order.

## 🛠️ The Lakeflow Pipelines Editor

In the workspace you build pipelines in the **Lakeflow Pipelines Editor**, a multi-file editor made for pipelines.

- **Create one:** in the workspace browser, **Create → ETL pipeline**, or in **Jobs & Pipelines → Create → ETL pipeline**. You pick a name, a default catalog and schema, and SQL or Python. The editor creates a root folder with a `transformations/` folder and a sample file.
- **Asset browser** on the left: the pipeline's files. Every `.sql` and `.py` file under the source folders belongs to the pipeline. A folder such as `explorations/` holds notebooks for ad hoc queries that are **not** part of the pipeline.
- **Pipeline graph**: the datasets and their dependencies, drawn from your code. Click a node to preview its data.
- **Dry run**: checks the code and builds the graph **without** writing any table. **Run pipeline** does a real update. **Run pipeline with full table refresh** rebuilds everything.
- **Settings** (gear icon): name, catalog, schema, parameters, compute, mode.

```sim lakeflow-storyboard#folder
title: A folder becomes a graph
height: 640
caption: Press Dry run and Start. Then add a file with a typo and see the pipeline stop before any data moves.
```

```docs
Lakeflow Pipelines Editor | https://docs.databricks.com/aws/en/ldp/multi-file-editor
tour: Introducing Lakeflow Spark Declarative Pipelines | https://www.databricks.com/resources/demos/tours/data-engineering/lakeflow-declarative-pipelines
```

## 📁 The course pipeline folder

The course copied a `pipelines/` folder next to this notebook. Open `pipelines/retail` in the workspace browser: these four files are the pipeline.

```viz tree
{"root": {"icon": "📁", "label": "pipelines/retail/", "sub": "the root folder of the pipeline", "color": "navy", "children": [
  {"icon": "📄", "label": "bronze.sql", "sub": "sdp_orders_bronze (ST), sdp_products, sdp_customers (MV)", "color": "bronze"},
  {"icon": "📄", "label": "silver.sql", "sub": "sdp_orders_silver (ST): rules, join to products", "color": "silver"},
  {"icon": "📄", "label": "quarantine.sql", "sub": "sdp_orders_quarantine (ST): rows silver drops", "color": "red"},
  {"icon": "📄", "label": "gold.sql", "sub": "completed_orders (temp view), sdp_daily_revenue, sdp_revenue_by_region (MV)", "color": "gold"}
 ]}}
```

Every file reads the raw data through `${source}`, for example `read_files('${source}/retail/fact_orders', ...)`. `source` is a **configuration parameter** of the pipeline: we set it to the course volume path, so the same code works for every learner.

```docs
What are pipelines? | https://docs.databricks.com/aws/en/ldp/concepts/pipelines
Use parameters with pipelines | https://docs.databricks.com/aws/en/ldp/parameters
```

## ⚙️ The settings we will use

In the UI you fill these in the settings panel. In this course a notebook cell sends them through the Databricks SDK, so everybody gets the same pipeline. Either way the pipeline is stored as JSON like this:

```json
{
  "name": "dbxedu_sdp_<you>_retail",
  "catalog": "<your catalog>",             "schema": "dbxedu_sdp",
  "root_path": ".../pipelines/retail",
  "libraries": [{"glob": {"include": ".../pipelines/retail/**"}}],
  "configuration": {"source": "/Volumes/<catalog>/dbxedu_sdp/landing"},
  "serverless": true,   "development": true,   "continuous": false,   "channel": "CURRENT",
  "event_log": {"catalog": "<your catalog>", "schema": "dbxedu_sdp", "name": "sdp_retail_event_log"}
}
```

- **catalog / schema**: where datasets with unqualified names are created.
- **libraries**: the source files. A `glob` includes the whole folder, so a new file is picked up automatically.
- **serverless**, triggered (**continuous: false**), **development** mode. The next lesson explains each switch.
- **event_log**: publish the event log as a table we can query later.

```docs
Configure pipelines | https://docs.databricks.com/aws/en/ldp/configure-pipeline
Configure a serverless pipeline | https://docs.databricks.com/aws/en/ldp/serverless
```

## 🧰 Helpers for this course

Run the next cell once per notebook. It defines three small functions: `make_pipeline` creates or updates a pipeline from a folder of `pipelines/`, `run_pipeline` starts an update and waits for it, `find_pipeline` finds one by its key.

<!--HELPERS-->

## 🏗️ Create the pipeline

```python run
# Create (or update) the retail pipeline from pipelines/retail
retail_id = make_pipeline("retail", "retail")
```

Open the printed link. You see the pipeline page with its settings; **Open in editor** shows the four files and an empty graph. Nothing has run yet, so no table exists.

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## 🧪 Dry run: check the code, write nothing

A dry run resolves every table reference and column, builds the graph, and stops. Use it after every edit. ⏳ About 1 to 2 minutes, most of it starting serverless compute.

```python run
# Dry run (validate only): no table is created or changed
run_pipeline(retail_id, validate_only=True)
```

> If it fails, the pipeline page shows the error with the file and line. Typical causes: a typo in a table name, a column that does not exist, or a missing `${source}` parameter.

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
```

## ▶️ The first update

⏳ **Long-running step: about 2 to 5 minutes.** While it runs, open the pipeline page and watch the graph: each node turns green and shows its row count.

```python run
# First real update: reads both order files
run_pipeline(retail_id)
```

```sql run
-- What the first update wrote
SELECT 'sdp_orders_bronze' AS dataset, count(*) AS row_count FROM sdp_orders_bronze
UNION ALL SELECT 'sdp_orders_silver', count(*) FROM sdp_orders_silver
UNION ALL SELECT 'sdp_orders_quarantine', count(*) FROM sdp_orders_quarantine
UNION ALL SELECT 'sdp_daily_revenue', count(*) FROM sdp_daily_revenue
UNION ALL SELECT 'sdp_revenue_by_region', count(*) FROM sdp_revenue_by_region;
```

Expected: bronze **10,000**, silver **9,785** (the 215 TEST orders are filtered), quarantine **0**, daily revenue **2,730** rows, revenue by region **12** rows (4 regions × 3 segments).

```docs
Run a pipeline update | https://docs.databricks.com/aws/en/ldp/updates
Monitor pipelines in the UI | https://docs.databricks.com/aws/en/ldp/monitoring-ui
```

## 🔎 Proof of incremental processing

A streaming table's history shows one `STREAMING UPDATE` per update with the number of rows written.

```python run
# The bronze table history: one STREAMING UPDATE per update that wrote rows
display(spark.sql("DESCRIBE HISTORY sdp_orders_bronze")
        .selectExpr("version", "timestamp", "operation", "operationMetrics['numOutputRows'] AS rows_written"))
```

Now the shop sends the next batch. `DA.land("retail")` drops one new file with 5,000 new orders into the folder.

```python run
# A new file lands, then the second update. ⏳ about 2 to 4 minutes
DA.land("retail")
run_pipeline(retail_id)
display(spark.sql("""
  SELECT source_file, count(*) AS row_count FROM sdp_orders_bronze GROUP BY ALL ORDER BY source_file"""))
```

Bronze now has **15,000** rows: the two old files were **not** read again, only `part_0003.json`. Run the history cell again: the new version wrote 5,000 rows.

```docs
How do pipelines refresh? | https://docs.databricks.com/aws/en/ldp/concepts/refresh
Work with table history | https://docs.databricks.com/aws/en/tables/history
```

## 🎮 Play with updates and full refresh

Before you try a full refresh for real, try it here. Delete an old file, then full-refresh, and see what happens to bronze.

```sim sdp-storyboard#run
title: Pipeline run simulator
height: 760
caption: Incremental updates read only new files. A full refresh empties streaming tables and re-reads whatever the source still has.
```

## ⟳ Full refresh

A **full refresh** truncates every streaming table, clears its checkpoints, and recomputes all materialized views. You need it after a logic change that must apply to old rows too, for example a new column in silver. Our files are all still there, so nothing is lost.

⏳ Optional, about 3 to 5 minutes:

```python run
# Optional: full refresh. Every dataset is rebuilt from the files that exist now
# run_pipeline(retail_id, full_refresh=True)
```

> 🎯 **Exam tip:** a full refresh of a streaming table whose source has **expired** data (Kafka retention, deleted files) loses that data. Protect such tables with the table property `'pipelines.reset.allowed' = 'false'`: a full refresh then skips them. You can also refresh only selected tables from the editor's run menu.

```docs
Full refresh for streaming tables | https://docs.databricks.com/aws/en/ldp/full-refresh-st
Pipeline properties reference | https://docs.databricks.com/aws/en/ldp/properties
```

## ⚠️ Common mistakes

- ❌ Running the pipeline before setting `source`: `read_files('${source}/...')` fails to resolve.
- ❌ Expecting `DESCRIBE HISTORY` to show `WRITE` or `MERGE` on a streaming table. Pipeline updates show `STREAMING UPDATE` (and materialized views their own refresh operations).
- ❌ Using full refresh to "make it run faster". It does the most work possible.
- ✅ Dry run after every edit, real run when it passes.

## 🧭 Cheat sheet

| Task | In the UI | In the SDK (`w.pipelines`) |
|---|---|---|
| Create | Create → ETL pipeline | `create(name=, catalog=, schema=, libraries=, configuration=, serverless=True)` |
| Check code only | Dry run | `start_update(id, validate_only=True)` |
| Update | Run pipeline | `start_update(id)` |
| Rebuild all | Run pipeline with full table refresh | `start_update(id, full_refresh=True)` |
| See progress | the pipeline graph | `get_update(id, update_id).update.state` |
