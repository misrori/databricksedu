---
title: Classroom Setup
summary: "Type your catalog, run once: it creates the bronze, silver and gold schemas, a landing volume with three sources, the data generators (good rows, rows that break a quality rule, a file that stops a flow), the multi-flow pipeline, and helpers to run it and read its event log."
icon: 🏫
level: Advanced
minutes: 5
group: Multi-flow demo
kind: setup
tags: [Classroom setup, Declarative Pipelines, Flows]
---
# Classroom Setup

> Run this notebook first, once. It builds everything the demo needs in **your** catalog. The other notebooks load it with `%run`, so its settings and functions are available there too.

**The one idea to remember:** type your catalog into the first cell, then **Run all**. Running it again creates nothing twice.

## ⚙️ Your settings

Type the catalog you may create schemas in. The demo makes three schemas there, one per layer, and a volume for the raw files.

```python run
# ✏️ Type your catalog here, then Run all
CATALOG = ""               # for example "main" or your training catalog

BRONZE  = "mfd_bronze"     # raw orders + the landing volume + the event log
SILVER  = "mfd_silver"     # clean orders
GOLD    = "mfd_gold"       # aggregates
VOLUME  = "landing"        # /Volumes/<catalog>/mfd_bronze/landing/{web,app,store}
```

## 🏗️ Schemas and the landing volume

Three schemas and one volume. Each source system drops its files into its own folder.

```python run
# Create the three schemas and the landing volume (IF NOT EXISTS: safe to re-run)
import os
assert CATALOG, "Type your catalog into CATALOG in the first cell, then run this notebook again."

for s in (BRONZE, SILVER, GOLD):
    spark.sql(f"CREATE SCHEMA IF NOT EXISTS `{CATALOG}`.`{s}`")
spark.sql(f"CREATE VOLUME IF NOT EXISTS `{CATALOG}`.`{BRONZE}`.`{VOLUME}`")

LANDING = f"/Volumes/{CATALOG}/{BRONZE}/{VOLUME}"
SOURCES = {"web": "json", "app": "json", "store": "csv"}      # source -> file format
for src in SOURCES:
    os.makedirs(f"{LANDING}/{src}", exist_ok=True)
print("schemas:", ", ".join(f"{CATALOG}.{s}" for s in (BRONZE, SILVER, GOLD)))
print("landing:", LANDING, "-> web/, app/, store/")
```

## 🏭 Three data generators

Every call writes **one new file** into one source folder, with new order ids, as if the source system just delivered it.

| Function | What it writes | What the pipeline does |
|---|---|---|
| `land_good(src)` | 500 clean orders | loads them |
| `land_bad_quality(src)` | 500 orders, 24 of them break a silver rule | silver **drops** the 24, counts them |
| `land_breaking(src)` | 300 orders, 3 without an `order_id` | the bronze rule **fails** this source's flow |
| `land_resent(src)` | the 3 orders, now with ids | loads them |

```python run
# The generators: good rows, rows that break a quality rule, rows that stop a flow
import csv, io, json, random
from datetime import datetime, timedelta

COLUMNS  = ["order_id", "order_ts", "customer_id", "product", "quantity", "unit_price"]
PRODUCTS = {"Notebook": 4.5, "Pen": 1.2, "Backpack": 39.0, "Headphones": 59.0, "Water bottle": 12.0, "Desk lamp": 24.0}
ID_BASE  = {"web": 1_000_000, "app": 2_000_000, "store": 3_000_000}   # each source numbers its own orders

def _next_number(src, base):
    folder = f"{base}/{src}"
    os.makedirs(folder, exist_ok=True)
    return len([f for f in os.listdir(folder) if f.startswith("orders_")]) + 1

def _rows(src, n, rows):
    rnd, day = random.Random(f"{src}-{n}"), datetime(2026, 12, 1) + timedelta(days=n - 1)
    out = []
    for i in range(rows):
        p = rnd.choice(list(PRODUCTS))
        out.append({"order_id": ID_BASE[src] + n * 10_000 + i,
                    "order_ts": (day + timedelta(minutes=rnd.randint(0, 1439))).strftime("%Y-%m-%d %H:%M:%S"),
                    "customer_id": rnd.randint(1, 400), "product": p,
                    "quantity": rnd.randint(1, 5), "unit_price": PRODUCTS[p]})
    return out

def _write(src, n, rows, base, tag=""):
    fmt = SOURCES[src]
    path = f"{base}/{src}/orders_{src}_{n:04d}{tag}.{fmt}"
    if fmt == "json":
        text = "".join(json.dumps(r) + "\n" for r in rows)          # None -> null
    else:
        buf = io.StringIO()
        out = csv.DictWriter(buf, fieldnames=COLUMNS, lineterminator="\n")
        out.writeheader()
        out.writerows({k: "" if r[k] is None else r[k] for k in COLUMNS} for r in rows)   # None -> empty field
        text = buf.getvalue()
    with open(path, "w") as fh:
        fh.write(text)
    return path

def land_good(src, rows=500, base=None):
    """One new file of clean orders."""
    base = base or LANDING
    n = _next_number(src, base)
    path = _write(src, n, _rows(src, n, rows), base)
    print(f"✅ {src}: {rows} good rows -> {path.rsplit('/', 1)[-1]}")
    return path

def land_bad_quality(src, rows=500, bad=24, base=None):
    """One new file in which `bad` rows break a silver rule (quantity <= 0, missing price or product)."""
    base = base or LANDING
    n = _next_number(src, base)
    data = _rows(src, n, rows)
    breaks = [("quantity", 0), ("quantity", -2), ("unit_price", None), ("product", None)]
    for i in range(bad):
        col, val = breaks[i % len(breaks)]
        data[i * (rows // bad)][col] = val
    path = _write(src, n, data, base, "_quality")
    print(f"🧹 {src}: {rows} rows, {bad} break a silver rule (quantity <= 0, no price, no product) "
          f"-> {path.rsplit('/', 1)[-1]}")
    return path

def land_breaking(src="store", rows=300, broken=3, base=None):
    """One new file in which `broken` rows have no order_id: the bronze rule FAIL UPDATE stops this source's flow."""
    base = base or LANDING
    n = _next_number(src, base)
    data = _rows(src, n, rows)
    for i in range(broken):
        data[100 * i + 7]["order_id"] = None
    path = _write(src, n, data, base, "_broken")
    print(f"💥 {src}: {rows} rows, {broken} without order_id -> {path.rsplit('/', 1)[-1]}")
    return path

def land_resent(src="store", base=None):
    """The source system sends the orders that had no id again, now with their ids, in a NEW file."""
    base = base or LANDING
    n = _next_number(src, base)
    broken_n = n - 1
    while broken_n > 0 and not os.path.exists(f"{base}/{src}/orders_{src}_{broken_n:04d}_broken.{SOURCES[src]}"):
        broken_n -= 1
    data = [r for i, r in enumerate(_rows(src, broken_n, 300)) if i in (7, 107, 207)]
    path = _write(src, n, data, base, "_resent")
    print(f"📨 {src}: {len(data)} re-sent orders -> {path.rsplit('/', 1)[-1]}")
    return path

def show_landing(base=None):
    """Every file of every source, with its size."""
    base = base or LANDING
    for src in SOURCES:
        files = sorted(f for f in os.listdir(f"{base}/{src}") if f.startswith("orders_"))
        print(f"{src:6} {len(files)} file(s): " + ", ".join(files))
```

## 🔀 The pipeline: one bronze table, three flows

The pipeline code is in `pipelines/multi_flow_demo/` next to this notebook: `01_bronze.sql` (one table, three flows, one FAIL UPDATE rule), `02_silver.sql` (three DROP ROW rules), `03_gold.sql` (two materialized views). This cell creates the pipeline, or updates its settings if it exists.

```python run
# Create (or update) the pipeline mfd_<you>_multi_flow
import re, time
from databricks.sdk import WorkspaceClient

w = WorkspaceClient()                                   # in a notebook: no host or token needed
USER = re.sub(r"[^a-z0-9]+", "_", w.current_user.me().user_name.split("@")[0].lower())
PIPELINE_NAME = f"mfd_{USER}_multi_flow"
EVENT_LOG = f"`{CATALOG}`.`{BRONZE}`.mfd_event_log"

def _notebook_dir():
    try:
        nb = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
        return "/Workspace" + nb.rsplit("/", 1)[0]
    except Exception:
        return os.getcwd()

PIPELINE_DIR = f"{_notebook_dir()}/pipelines/multi_flow_demo"
BRONZE_SQL = f"{PIPELINE_DIR}/01_bronze.sql"

def find_pipeline():
    for p in w.pipelines.list_pipelines(filter=f"name LIKE '{PIPELINE_NAME}'"):
        if p.name == PIPELINE_NAME:
            return p.pipeline_id
    return None

def make_pipeline():
    if not os.path.isdir(PIPELINE_DIR):
        raise FileNotFoundError(f"{PIPELINE_DIR} not found: install the course again")
    settings = {
        "name": PIPELINE_NAME, "catalog": CATALOG, "schema": BRONZE, "root_path": PIPELINE_DIR,
        "libraries": [{"glob": {"include": f"{PIPELINE_DIR}/**"}}],
        "configuration": {"landing": LANDING, "bronze": BRONZE, "silver": SILVER, "gold": GOLD,
                          "pipelines.maxFlowRetryAttempts": "0"},   # demo: fail at once, no retries
        "serverless": True, "development": True, "continuous": False, "channel": "CURRENT",
        "event_log": {"catalog": CATALOG, "schema": BRONZE, "name": "mfd_event_log"},
    }
    pid = find_pipeline()
    if pid:
        w.api_client.do("PUT", f"/api/2.0/pipelines/{pid}", body={"id": pid, **settings})
    else:
        pid = w.api_client.do("POST", "/api/2.0/pipelines", body=settings)["pipeline_id"]
        print("created pipeline", PIPELINE_NAME)
    return pid

PIPELINE_ID = make_pipeline()
print(f"pipeline {PIPELINE_NAME}: {w.config.host.rstrip('/')}/pipelines/{PIPELINE_ID}")
```

## 🧰 Helpers to run and inspect

`run_update()` starts an update and waits. `flow_report()` reads the event log of the **last** update: every flow, its final status, rows written and rows dropped. `counts()` shows rows per channel in each layer. `set_bronze_rule()` switches the bronze rule between `FAIL UPDATE` and `DROP ROW`.

```python run
# Helpers: run an update, read the event log, count rows, change the bronze rule
def run_update(full_refresh=False, timeout_min=30):
    uid = w.pipelines.start_update(PIPELINE_ID, full_refresh=full_refresh).update_id
    print("update started", end="", flush=True)
    t0, state = time.time(), None
    while time.time() - t0 < timeout_min * 60:
        state = w.pipelines.get_update(PIPELINE_ID, uid).update.state.value
        if state in ("COMPLETED", "FAILED", "CANCELED"):
            break
        print(".", end="", flush=True)
        time.sleep(10)
    print(f" {state} after {int(time.time() - t0)} s")
    return state

def flow_report():
    return spark.sql(f"""
      WITH last AS (SELECT origin.update_id AS u FROM {EVENT_LOG}
                    WHERE event_type = 'create_update' ORDER BY timestamp DESC LIMIT 1)
      SELECT origin.flow_name AS flow,
             max_by(details:flow_progress.status::string, timestamp)                         AS final_status,
             sum(coalesce(details:flow_progress.metrics.num_output_rows::bigint, 0))         AS rows_written,
             sum(coalesce(details:flow_progress.data_quality.dropped_records::bigint, 0))    AS rows_dropped
      FROM {EVENT_LOG} JOIN last ON origin.update_id = last.u
      WHERE event_type = 'flow_progress'
      GROUP BY ALL ORDER BY flow""")

def error_report():
    return spark.sql(f"""
      WITH last AS (SELECT origin.update_id AS u FROM {EVENT_LOG}
                    WHERE event_type = 'create_update' ORDER BY timestamp DESC LIMIT 1)
      SELECT timestamp, origin.flow_name AS flow, left(message, 300) AS message
      FROM {EVENT_LOG} JOIN last ON origin.update_id = last.u
      WHERE level = 'ERROR' ORDER BY timestamp""")

def counts():
    q = lambda t: f"`{CATALOG}`.{t}"
    return spark.sql(f"""
      SELECT b.channel, b.bronze_rows, coalesce(s.silver_rows, 0) AS silver_rows, b.files
      FROM (SELECT channel, count(*) AS bronze_rows, count(DISTINCT source_file) AS files
            FROM {q(BRONZE)}.orders_bronze GROUP BY channel) b
      LEFT JOIN (SELECT channel, count(*) AS silver_rows FROM {q(SILVER)}.orders_silver GROUP BY channel) s
        USING (channel)
      ORDER BY channel""")

def set_bronze_rule(action):
    """action: 'FAIL UPDATE' or 'DROP ROW'. Rewrites the rule in 01_bronze.sql; the next update uses it."""
    assert action in ("FAIL UPDATE", "DROP ROW")
    with open(BRONZE_SQL) as fh:
        text = fh.read()
    text = re.sub(r"(order_id_present EXPECT \(order_id IS NOT NULL\) ON VIOLATION )(FAIL UPDATE|DROP ROW)",
                  r"\g<1>" + action, text)
    with open(BRONZE_SQL, "w") as fh:
        fh.write(text)
    print(f"01_bronze.sql: order_id_present ... ON VIOLATION {action}")

def reset_demo():
    """Start over: delete the landing files, restore the rule, land the first files, full refresh."""
    import shutil
    for src in SOURCES:
        shutil.rmtree(f"{LANDING}/{src}", ignore_errors=True)
        os.makedirs(f"{LANDING}/{src}", exist_ok=True)
        land_good(src)
    set_bronze_rule("FAIL UPDATE")
    return run_update(full_refresh=True)

print("helpers ready: land_good, land_bad_quality, land_breaking, land_resent, show_landing,")
print("               run_update, flow_report, error_report, counts, set_bronze_rule, reset_demo")
```

## 🔎 Helpers for the checkpoint deep-dive

A pipeline keeps its checkpoints where you cannot open them. Notebook **02** therefore runs the same three flows itself, as Structured Streaming with Auto Loader, and keeps each checkpoint in **your volume**. It reads its own copy of the sources, so it never disturbs the pipeline.

```python run
# Our own three flows: Auto Loader streams with their checkpoints in the volume
import shutil
from pyspark.sql import functions as F

CP_LANDING = f"{LANDING}/_checkpoint_demo"          # its own web/, app/, store/ folders
CP_ROOT    = f"{LANDING}/_checkpoints"              # one checkpoint folder per flow
CP_TABLE   = f"`{CATALOG}`.`{BRONZE}`.cp_orders_bronze"
CP_SCHEMA  = ", ".join(f"{c} STRING" for c in COLUMNS)

def run_stream(src, rule="FAIL"):
    """Run the <src>_flow stream once (availableNow). rule FAIL: a row without order_id stops the batch;
    rule DROP: such rows are filtered out. Returns OK or FAILED."""
    reader = spark.readStream.format("cloudFiles").option("cloudFiles.format", SOURCES[src]).schema(CP_SCHEMA)
    if SOURCES[src] == "csv":
        reader = reader.option("header", "true")
    df = reader.load(f"{CP_LANDING}/{src}")
    if rule == "FAIL":
        df = df.withColumn("order_id", F.expr(
            "CASE WHEN order_id IS NULL THEN raise_error('order_id is NULL') ELSE order_id END"))
    else:
        df = df.where("order_id IS NOT NULL")
    df = df.select(F.lit(src).alias("channel"), *COLUMNS, F.col("_metadata.file_name").alias("source_file"))
    q = (df.writeStream.option("checkpointLocation", f"{CP_ROOT}/{src}_flow")
           .trigger(availableNow=True).toTable(CP_TABLE))
    try:
        q.awaitTermination()
        print(f"✅ {src}_flow: done")
        return "OK"
    except Exception as e:
        print(f"💥 {src}_flow failed: {str(e).strip().splitlines()[0][:160]}")
        return "FAILED"

def show_checkpoint(src):
    """The folders and files of one flow's checkpoint."""
    root = f"{CP_ROOT}/{src}_flow"
    print(f"{root}/")
    for name in sorted(os.listdir(root)):
        p = f"{root}/{name}"
        if not os.path.isdir(p):
            print(f"  📄 {name}")
            continue
        items = sorted((x for x in os.listdir(p) if not x.startswith(".")), key=lambda x: (len(x), x))
        if name in ("offsets", "commits"):
            print(f"  📁 {name}/  " + ", ".join(items))
        else:
            n = sum(len(fs) for _, _, fs in os.walk(p))
            print(f"  📁 {name}/  ({n} files below: {', '.join(items[:3])})")

def cat(path):
    """Print a small text file (a checkpoint file, a landing file)."""
    print(open(path).read())

def reset_checkpoint_demo():
    """Start the deep-dive over: own sources with one good file each, no checkpoints, no table."""
    shutil.rmtree(CP_LANDING, ignore_errors=True)
    shutil.rmtree(CP_ROOT, ignore_errors=True)
    spark.sql(f"DROP TABLE IF EXISTS {CP_TABLE}")
    for src in SOURCES:
        land_good(src, base=CP_LANDING)

print("checkpoint helpers ready: run_stream, show_checkpoint, cat, reset_checkpoint_demo")
```

## 📦 The first delivery

The first time only, every source delivers one file of 500 clean orders. Later runs (and the `%run` from the other notebooks) find the files and add nothing.

```python run
# First files: one per source, only if the folders are empty
for src in SOURCES:
    if not any(f.startswith("orders_") for f in os.listdir(f"{LANDING}/{src}")):
        land_good(src)
show_landing()
```

## ✅ Ready

Open **01 - Demo - One table, three flows, and a flow that fails** next. The checkpoint deep-dive (**02**) works on its own copy of the data and can run any time after this notebook.

| Name | Value |
|---|---|
| Schemas | `<catalog>.mfd_bronze`, `mfd_silver`, `mfd_gold` |
| Landing | `/Volumes/<catalog>/mfd_bronze/landing/{web,app,store}` |
| Pipeline | `mfd_<you>_multi_flow`, development mode, serverless |
| Event log | `<catalog>.mfd_bronze.mfd_event_log` |

To remove everything: delete the pipeline (`w.pipelines.delete(PIPELINE_ID)`), then `DROP SCHEMA ... CASCADE` the three schemas.
