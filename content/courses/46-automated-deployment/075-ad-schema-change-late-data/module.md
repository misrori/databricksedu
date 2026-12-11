---
title: "Demo: schema changes and late data, assess and recover"
summary: "Run the course's bronze, silver and gold steps on a small landing folder, then let the source rename a column, retype another and add a third, and send a late file and corrections. Assess the impact with the table history and counts per file and date, choose retry, backfill or rebuild, repair with a targeted backfill and MERGE, and prove the recovery with reusable data checks that lesson 078 uses again."
icon: 🚑
level: Advanced
minutes: 40
group: Reliability and recovery
kind: demo
tags: [Recovery, Backfill, Schema evolution, Late data, MERGE, COPY INTO, Data quality, Time travel]
---
# Demo: schema changes and late data, assess and recover

> The health source system is upgraded on a Monday. Its new file has a column renamed, one retyped and one added. On Tuesday a site that was offline sends last week's file, and the clinic sends corrections for visits you already loaded. The job is red once and then green, and the data is still wrong.

**The one idea to remember:** a green run is not a recovered table. **Assess** what changed and which rows it touched, choose the **smallest repair** (retry, backfill, rebuild), and declare recovery only when the **same data checks** pass every time.

## 🗺️ The incident week

```viz timeline
{"title": "ad_rec_*: one source, five files, three incidents",
 "items": [{"label": "Thu-Sat", "title": "3 good days", "sub": "6,000 visits", "color": "green", "note": "`2026-12-01` to `-03`, 2,000 visits each. Bronze, silver and gold agree, and every check passes."},
           {"label": "Mon", "title": "Schema change", "sub": "renamed, retyped, added", "color": "red", "note": "`income` becomes `income_band`, `HighBP` changes from `0.0/1.0` to `no/yes`, and a new column `Smoker` appears. Silver stops: **red**."},
           {"label": "Mon 10:00", "title": "Fix, retry", "sub": "green, but wrong", "color": "amber", "note": "The `HighBP` fix makes the run green. The checks then find 2,000 NULL incomes, because nobody noticed the rename."},
           {"label": "Mon 11:00", "title": "Targeted backfill", "sub": "one file again", "color": "teal", "note": "Fix the income mapping, reprocess **only** the Monday file. Nothing else is touched."},
           {"label": "Tue", "title": "Late data", "sub": "a late file + 300 corrections", "color": "purple", "note": "A file for `2026-11-30` arrives five days late, and corrections for 300 visits of `12-02`. MERGE updates instead of duplicating."},
           {"label": "Tue 12:00", "title": "Validate", "sub": "then declare recovery", "color": "navy", "note": "Files reconcile with bronze, no duplicate ids, no NULLs in required columns, the newest date is there, gold adds up."}]}
```

Everything runs in this notebook, in `ad_dev`, with plain Delta tables. The three steps are the same as the bronze and silver tasks of the course's bundle jobs, written as functions so that each step runs in seconds.

```docs
COPY INTO | https://docs.databricks.com/aws/en/ingestion/cloud-object-storage/copy-into/
Work with table history | https://docs.databricks.com/aws/en/delta/history
```

## 🧰 The bench: a landing folder and the data checks

A volume `ad_rec_raw` in `ad_dev` plays the source system's drop folder. The data checks come from `release_drill/src/data_checks.py`, a plain Python module in the bundle of lesson 078. The same file runs here, in the drill, and as a job task.

```python run
# Start clean: the landing folder, the ad_rec_* tables, the data checks module
import csv, importlib, io, os, sys
from datetime import date

REC = f"`{CATALOG}`.`{SCHEMAS['dev']}`"
spark.sql(f"CREATE VOLUME IF NOT EXISTS {REC}.ad_rec_raw")
REC_RAW = f"/Volumes/{CATALOG}/{SCHEMAS['dev']}/ad_rec_raw"
for f in os.listdir(REC_RAW):
    os.remove(f"{REC_RAW}/{f}")
for t in ("ad_rec_bronze", "ad_rec_silver", "ad_rec_processed", "ad_rec_gold_daily", "ad_rec_silver_rebuild",
          "ad_rec_processed_rebuild"):
    spark.sql(f"DROP TABLE IF EXISTS {REC}.{t}")

sys.path.insert(0, f"{bundle_dir('release_drill')}/src")
import data_checks as dc
importlib.reload(dc)

NEW_COLUMNS = ["ID", "PII", "date", "HighCholest", "HighBP", "BMI", "Age", "Education", "income_band", "Smoker"]

def rec_day(day, k, n=2_000):
    """The visits of one day, as the setup's generator makes them (ids 1-2000 on day 0, 2001-4000 on day 1...)."""
    return health_rows(n, f"rec-{day}", 1 + k * n, [date.fromisoformat(day)], anonymise=True)

def new_schema(row):
    """The upgraded source: income -> income_band, HighBP 1.0/0.0 -> yes/no, a new Smoker column."""
    r = dict(row)
    r["income_band"] = r.pop("income")
    r["HighBP"] = "yes" if r["HighBP"] == 1.0 else "no"
    r["Smoker"] = int(r["ID"] % 3 == 0)
    return r

def rec_land(name, rows, columns=HEALTH_COLUMNS):
    buf = io.StringIO()
    out = csv.DictWriter(buf, fieldnames=columns, lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    with open(f"{REC_RAW}/{name}", "w") as fh:
        fh.write(buf.getvalue())
    print(f"landed {name}: {len(rows):,} rows, columns {columns}")

for k, day in enumerate(["2026-12-01", "2026-12-02", "2026-12-03"]):
    rec_land(f"{day}_health.csv", rec_day(day, k))
print("checks:", [f for f in dir(dc) if not f.startswith("_") and f not in ("date",)])
```

Expected: three files of 2,000 rows, then `checks: ['check_load', 'check_sum', 'check_table', 'gate', 'report', 'result', 'source_rows']`.

## 🏗️ Bronze, silver, gold as three functions

Bronze keeps **strings**, exactly as sent. Silver turns them into types with the expressions in `SILVER_CODE`, and a **guard** stops the step when a value that is present does not parse: a loud failure beats a silent NULL. A small log table records which files silver has processed.

```python run
# The job: bronze (COPY INTO), silver (guard + MERGE by id), gold (recomputed)
SILVER_CODE = {                       # silver column: (bronze value, SQL expression). The "code" you fix below.
    "id":         ("ID",          "try_cast(ID AS INT)"),
    "visit_date": ("date",        "try_cast(date AS DATE)"),
    "age":        ("Age",         "try_cast(Age AS DOUBLE)"),
    "bmi":        ("BMI",         "try_cast(BMI AS DOUBLE)"),
    "high_bp":    ("HighBP",      "try_cast(HighBP AS DOUBLE) = 1.0"),
    "cholest":    ("HighCholest", "try_cast(HighCholest AS INT)"),
    "income":     ("income",      "try_cast(income AS INT)"),
}

def rec_bronze():
    spark.sql(f"CREATE TABLE IF NOT EXISTS {REC}.ad_rec_bronze")
    r = spark.sql(f"""COPY INTO {REC}.ad_rec_bronze
        FROM (SELECT *, _metadata.file_name AS file_name, current_timestamp() AS load_ts FROM '{REC_RAW}')
        FILEFORMAT = CSV PATTERN = '*.csv'
        FORMAT_OPTIONS ('header' = 'true') COPY_OPTIONS ('mergeSchema' = 'true')""").first().asDict()
    print(f"bronze: +{r.get('num_inserted_rows')} rows")

def rec_silver(files=None, rebuild=False, target="ad_rec_silver", log="ad_rec_processed"):
    """Default: the files silver has not processed. files=[...]: those again (backfill). rebuild: all, from scratch."""
    if rebuild:
        spark.sql(f"DROP TABLE IF EXISTS {REC}.{target}")
        spark.sql(f"DROP TABLE IF EXISTS {REC}.{log}")
    spark.sql(f"CREATE TABLE IF NOT EXISTS {REC}.{log} (file_name STRING, n_rows BIGINT, processed_ts TIMESTAMP)")
    todo = files or [r[0] for r in spark.sql(f"""SELECT DISTINCT file_name FROM {REC}.ad_rec_bronze
                     WHERE file_name NOT IN (SELECT file_name FROM {REC}.{log})""").collect()]
    if not todo:
        return print("silver: nothing new")
    where = "file_name IN (" + ", ".join(f"'{f}'" for f in todo) + ")"
    guard = spark.sql("SELECT " + ", ".join(f"count_if(({raw}) IS NOT NULL AND ({expr}) IS NULL) AS {col}"
                                            for col, (raw, expr) in SILVER_CODE.items())
                      + f" FROM {REC}.ad_rec_bronze WHERE {where}").first().asDict()
    if any(guard.values()):
        raise ValueError(f"silver stopped, nothing written. Values that do not parse: "
                         f"{ {c: n for c, n in guard.items() if n} } in {todo}")
    cols = ", ".join(f"{expr} AS {col}" for col, (raw, expr) in SILVER_CODE.items())
    spark.sql(f"""CREATE OR REPLACE TEMP VIEW rec_batch AS
        SELECT * EXCEPT (rn) FROM (
          SELECT *, row_number() OVER (PARTITION BY id ORDER BY load_ts DESC) AS rn FROM (
            SELECT {cols}, file_name, load_ts FROM {REC}.ad_rec_bronze WHERE {where})
          WHERE id IS NOT NULL AND visit_date IS NOT NULL)
        WHERE rn = 1""")
    spark.sql(f"CREATE TABLE IF NOT EXISTS {REC}.{target} AS SELECT * FROM rec_batch LIMIT 0")
    m = spark.sql(f"""MERGE INTO {REC}.{target} t USING rec_batch s ON t.id = s.id
        WHEN MATCHED AND s.load_ts >= t.load_ts THEN UPDATE SET *
        WHEN NOT MATCHED THEN INSERT *""").first().asDict()
    spark.sql(f"DELETE FROM {REC}.{log} WHERE {where}")
    spark.sql(f"""INSERT INTO {REC}.{log} SELECT file_name, count(*), current_timestamp()
                  FROM {REC}.ad_rec_bronze WHERE {where} GROUP BY file_name""")
    print(f"silver: {todo} -> inserted {m.get('num_inserted_rows')}, updated {m.get('num_updated_rows')}")

def rec_gold():
    spark.sql(f"""CREATE OR REPLACE TABLE {REC}.ad_rec_gold_daily AS
        SELECT visit_date, count(*) AS visits, round(avg(CAST(cholest = 2 AS INT)), 3) AS high_chol_share,
               round(avg(income), 2) AS avg_income
        FROM {REC}.ad_rec_silver GROUP BY visit_date""")

def rec_checks(fresh_min):
    """The recovery checks of this lesson: bronze vs files, silver keys/NULLs/count/freshness, gold vs silver."""
    expected = spark.sql(f"""SELECT count(DISTINCT try_cast(ID AS INT)) FROM {REC}.ad_rec_bronze
                             WHERE try_cast(ID AS INT) IS NOT NULL AND try_cast(date AS DATE) IS NOT NULL""").first()[0]
    silver_rows = spark.table(f"{REC}.ad_rec_silver").count()
    return dc.report(
        dc.check_load(spark, f"{REC}.ad_rec_bronze", REC_RAW)
        + dc.check_table(spark, f"{REC}.ad_rec_silver", key="id",
                         required=["visit_date", "age", "bmi", "high_bp", "income"],
                         expected_rows=expected, fresh_col="visit_date", fresh_min=fresh_min)
        + dc.check_sum(spark, "gold visits = silver rows",
                       f"SELECT sum(visits) FROM {REC}.ad_rec_gold_daily", silver_rows),
        title="recovery checks")

rec_bronze(); rec_silver(); rec_gold()
rec_checks(fresh_min="2026-12-03")
```

Expected: `bronze: +6000 rows`, silver inserted 6,000, then every check ✅: 3 files, rows per file equal, row count 6,000, 0 duplicates, 0 NULLs, newest `2026-12-03`, gold visits 6,000.

```docs
MERGE INTO | https://docs.databricks.com/aws/en/sql/language-manual/delta-merge-into
try_cast | https://docs.databricks.com/aws/en/sql/language-manual/functions/try_cast
```

## 🧬 Monday: the source changes its schema

The upgraded source sends `2026-12-04_health.csv` with ten columns. Bronze takes it: `mergeSchema` adds the new columns and the old rows get NULL there. Silver's guard stops before it writes anything.

```python run
# Land the new-format file, load bronze, run silver (it fails on purpose)
rec_land("2026-12-04_health.csv", [new_schema(r) for r in rec_day("2026-12-04", 3)], NEW_COLUMNS)
rec_bronze()
try:
    rec_silver()
except ValueError as e:
    print("❌", e)
```

Expected: `bronze: +2000 rows`, then `❌ silver stopped, nothing written. Values that do not parse: {'high_bp': 2000} ...`. Only `high_bp` is reported. The renamed `income` is **not**: its bronze value is NULL for the whole file, and a NULL that is missing looks exactly like a NULL that is allowed.

> Schema evolution in bronze is a feature: the raw layer should accept what arrives, so nothing is lost. The decision about what a column **means** belongs to silver, and silver should fail loudly when it cannot decide.

```docs
COPY INTO options (mergeSchema) | https://docs.databricks.com/aws/en/sql/language-manual/delta-copy-into
Update a Delta table schema | https://docs.databricks.com/aws/en/delta/update-schema
```

## 🔎 Assess the impact

Before you fix anything, answer four questions: **what** changed, **which** files and rows, **when** it started, and **who** reads the table.

```python run
# 1 what changed: the bronze schema now  2 which rows: counts per file, bronze vs silver  3 when: history
print("bronze columns:", spark.table(f"{REC}.ad_rec_bronze").columns)
display(spark.sql(f"""
    SELECT b.file_name, count(*) AS bronze_rows, count(b.income) AS has_income, count(b.income_band) AS has_income_band,
           array_sort(collect_set(b.HighBP)) AS highbp_values, coalesce(max(p.n_rows), 0) AS in_silver
    FROM {REC}.ad_rec_bronze b LEFT JOIN {REC}.ad_rec_processed p USING (file_name)
    GROUP BY b.file_name ORDER BY b.file_name"""))
display(spark.sql(f"DESCRIBE HISTORY {REC}.ad_rec_silver")
        .selectExpr("version", "timestamp", "operation",
                    "operationMetrics['numTargetRowsInserted'] AS inserted",
                    "operationMetrics['numTargetRowsUpdated'] AS updated").orderBy("version"))
```

Expected: bronze gained `income_band` and `Smoker`. The Monday file has `has_income = 0`, `has_income_band = 2000`, `highbp_values = [no, yes]` (the others `[0.0, 1.0]`) and `in_silver = 0`. The silver history shows the create and one MERGE: Monday wrote nothing, so gold is stale but **not wrong**.

**Who reads it:** here `ad_rec_gold_daily`. In your workspace, the **Lineage** tab of the table in Catalog Explorer, or `system.access.table_lineage`, lists the downstream tables, jobs and dashboards. For Declarative Pipelines tables, the **event log** gives the same answers per flow: `SELECT ... FROM event_log(TABLE(<table>)) WHERE event_type = 'flow_progress'` for rows and status, and `flow_definition` events for the lineage. The **Pipeline recovery** module in the library walks through those queries.

```docs
Data lineage in Unity Catalog | https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage
Work with table history | https://docs.databricks.com/aws/en/delta/history
Monitor pipelines with the event log | https://docs.databricks.com/aws/en/ldp/monitor-event-logs/
```

## 🧭 Retry, backfill or rebuild

One question decides: **are the rows already in the table right?**

```viz table
{"title": "This week's incidents, and the smallest repair for each", "columns": ["incident", "rows already in silver", "repair", "scope"],
 "rows": [["HighBP is yes/no", "fine (Monday wrote nothing)", "fix code, **retry**", "the unprocessed file"],
          ["income renamed", "Monday rows have NULL income", "fix code, **targeted backfill**", "one file"],
          ["new column Smoker", "fine (silver ignores it)", "nothing now; to use it, code + backfill", "from 12-04 on"],
          ["late file for 11-30", "fine, a date is missing", "**retry** (the next load picks it up)", "one file"],
          ["300 corrections", "300 rows outdated", "**MERGE** by key", "300 rows"],
          ["new logic for all history", "all rows wrong", "**rebuild** from bronze", "the whole table + gold"]],
 "steps": [{"label": "Retry", "note": "Nothing in the table is wrong: fix the cause, run again. An incremental step picks up exactly what it skipped.", "hl": [0, 3]},
           {"label": "Backfill", "note": "Some rows are wrong or missing, and you can name them: reprocess **only those** files, dates or keys.", "hl": [1, 4]},
           {"label": "Not an incident", "note": "An added column is harmless when silver selects its columns explicitly. It becomes work when you decide to use it.", "hl": [2]},
           {"label": "Rebuild", "note": "Only when you cannot name the wrong rows, or the logic changes for every row. It needs bronze to hold the full history.", "hl": [5]}]}
```

> 🎯 **Exam tip:** "a job failed on a transient error, the data written so far is correct" → **retry** (repair run), not a full refresh. A full refresh is the most expensive answer and loses whatever the source no longer keeps.

```docs
Backfill historical data with flows | https://docs.databricks.com/aws/en/ldp/flows-backfill/
When to run a full refresh | https://docs.databricks.com/aws/en/ldp/full-refresh-st
```

## 🔁 Fix the parse, retry, and look again

Fix the expression that failed, run silver again: it picks up the Monday file because the log does not list it yet. The run is green. Then the checks.

```python run
# Fix 1: accept both encodings of HighBP, then retry and check
SILVER_CODE["high_bp"] = ("HighBP", """CASE lower(HighBP) WHEN 'yes' THEN true WHEN 'no' THEN false
                                       ELSE try_cast(HighBP AS DOUBLE) = 1.0 END""")
rec_silver(); rec_gold()
rec_checks(fresh_min="2026-12-04")
```

Expected: silver inserted 2,000, and the checks report **one failure**: `NULL income 2000`. Everything else passes, including the row count of 8,000 and the freshness. A green job, and gold's `avg_income` for `2026-12-04` is NULL on the dashboard.

> This is why the checks list required columns explicitly. A row count would have passed. Only a NULL check on a column the business needs finds a renamed source column.

## ➕ Targeted backfill: one file again

Now you can **name** the wrong rows: the 2,000 rows of the Monday file. Fix the income mapping and reprocess exactly that file. The MERGE updates those 2,000 rows and touches nothing else.

```python run
# Fix 2: income from either column, then reprocess only the Monday file
SILVER_CODE["income"] = ("coalesce(income, income_band)", "try_cast(coalesce(income, income_band) AS INT)")
rec_silver(files=["2026-12-04_health.csv"]); rec_gold()
rec_checks(fresh_min="2026-12-04")
display(spark.sql(f"DESCRIBE HISTORY {REC}.ad_rec_silver LIMIT 1")
        .selectExpr("version", "operation", "operationMetrics['numTargetRowsUpdated'] AS updated",
                    "operationMetrics['numTargetRowsInserted'] AS inserted"))
```

Expected: `inserted 0, updated 2000`, then every check ✅, and the history's newest version is a MERGE with 2,000 updated rows and 0 inserted.

```sim delta-storyboard#sim
title: Delta table simulator
height: 680
caption: Insert, update, then open DESCRIBE HISTORY and VERSION AS OF. Every repair is a new version you can read and compare.
```

```docs
Upsert into a Delta table with MERGE | https://docs.databricks.com/aws/en/delta/merge
```

## 🕰️ Tuesday: a late file and 300 corrections

Two kinds of late data. A **late file** is new rows for an old date: the incremental load simply picks it up. **Late updates** are new versions of rows you already have: appended, they would make 300 duplicate ids; merged by key, they replace the old values.

```python run
# Land the late file (old format) and the corrections (new format), one load each
rec_land("2026-11-30_health.csv", health_rows(2_000, "rec-late", 8_001, [date(2026, 11, 30)], anonymise=True))
rec_bronze()
fixed = [dict(r, BMI=round(r["BMI"] + 2.0, 1)) for r in rec_day("2026-12-02", 1)[:300]]
rec_land("2026-12-02_corrections.csv", [new_schema(r) for r in fixed], NEW_COLUMNS)
rec_bronze()

# Assess before you merge: how many incoming ids does silver already have?
display(spark.sql(f"""
    SELECT b.file_name, count(*) AS rows, count(s.id) AS ids_already_in_silver
    FROM {REC}.ad_rec_bronze b LEFT JOIN {REC}.ad_rec_silver s ON try_cast(b.ID AS INT) = s.id
    WHERE b.file_name IN ('2026-11-30_health.csv', '2026-12-02_corrections.csv') GROUP BY b.file_name"""))
```

Expected: the late file has 2,000 rows and **0** ids in silver, the corrections 300 rows and **300**. Each file is loaded on its own: a CSV batch takes its column names from the header of one file, so files with different layouts should not share a load.

```python run
# Retry: silver processes both new files. MERGE inserts the late rows and updates the corrected ones
rec_silver(); rec_gold()
display(spark.sql(f"SELECT visit_date, visits FROM {REC}.ad_rec_gold_daily ORDER BY visit_date"))
```

Expected: `inserted 2000, updated 300`, and gold now has five dates, `2026-11-30` included. The `s.load_ts >= t.load_ts` condition makes the newest load win. When the source can send updates **out of order**, use a sequence column from the source instead (`AUTO CDC ... SEQUENCE BY` in a pipeline does this for you).

```docs
AUTO CDC in pipelines | https://docs.databricks.com/aws/en/ldp/cdc
Deduplication with MERGE | https://docs.databricks.com/aws/en/delta/merge#data-deduplication-when-writing-into-delta-tables
```

## 🏗️ When a rebuild is the answer, and how to do it safely

Rebuild when you **cannot name** the wrong rows (a bug that ran for weeks), when the logic changes for **every** row (new age bands, new dedup keys), or when a column's type changes incompatibly. It needs bronze to still hold every file. Build it **beside** the live table, compare, then swap.

```python run
# A shadow rebuild from bronze with today's code, compared with the incrementally repaired table
rec_silver(rebuild=True, target="ad_rec_silver_rebuild", log="ad_rec_processed_rebuild")
display(spark.sql(f"""
    SELECT 'only in live' AS side, count(*) AS n_rows FROM
      (SELECT * FROM {REC}.ad_rec_silver EXCEPT ALL SELECT * FROM {REC}.ad_rec_silver_rebuild)
    UNION ALL
    SELECT 'only in rebuild', count(*) FROM
      (SELECT * FROM {REC}.ad_rec_silver_rebuild EXCEPT ALL SELECT * FROM {REC}.ad_rec_silver)"""))
```

Expected: one MERGE of all six files (10,000 inserted), then **0** and **0**: the retry, the backfill and the MERGE gave exactly what a rebuild gives. If they differ, the diff tells you which rows the incremental repairs missed. To swap, `INSERT OVERWRITE ad_rec_silver SELECT * FROM ad_rec_silver_rebuild` keeps the table and its history, and gold is rebuilt after it.

> Pipelines: the rebuild is a **full refresh** of the selected tables, and everything downstream refreshes too. Protect bronze with `pipelines.reset.allowed = false` when its source cannot be read again.

```docs
Run a pipeline update (refresh selection) | https://docs.databricks.com/aws/en/ldp/updates
Pipeline table properties | https://docs.databricks.com/aws/en/ldp/properties
```

## ✅ Declare recovery: the same checks, every time

Recovery is declared by the checks, not by a green run. These are the five that caught something this week, and each one answers a different failure.

```viz compare
{"title": "What each check catches",
 "items": [{"icon": "📂", "title": "Files reconcile", "sub": "check_load", "color": "bronze", "points": ["every file loaded once", "rows per file = source", "catches a skipped or doubled file"]},
           {"icon": "🔑", "title": "Keys", "sub": "check_table: duplicate id, NULL id", "color": "blue", "points": ["catches an append of late updates", "catches a join that multiplies rows"]},
           {"icon": "🕳️", "title": "Required columns", "sub": "check_table: NULL columns", "color": "red", "points": ["catches a renamed source column", "catches a dropped filter"]},
           {"icon": "⏱️", "title": "Count and freshness", "sub": "expected_rows, fresh_min", "color": "green", "points": ["silver = valid distinct ids in bronze", "the newest day is there", "gold adds up to silver"]}]}
```

```python run
# The final word: all checks, then the counts per date
ok = rec_checks(fresh_min="2026-12-04")
display(spark.sql(f"""
    SELECT s.visit_date, count(*) AS silver_rows, g.visits AS gold_visits
    FROM {REC}.ad_rec_silver s JOIN {REC}.ad_rec_gold_daily g USING (visit_date)
    GROUP BY s.visit_date, g.visits ORDER BY s.visit_date"""))
print("✅ recovered: resume the schedule, tell consumers which dates changed" if ok else "❌ not yet")
```

Expected: 6 files, row count 10,000, 0 duplicates, 0 NULLs, newest `2026-12-04`, gold 10,000; five dates of 2,000 each. Lesson 078 runs the same `data_checks` against prod after a bad release.

```docs
Data quality with expectations (pipelines) | https://docs.databricks.com/aws/en/ldp/expectations
```

## Exercise 1: what would an append have done?

A teammate's version of silver **appends** each batch instead of merging it. Build its result: a copy of silver plus the 300 correction rows a second time. **Before** you run the checks, predict the row count, the duplicate ids and the NULL check results.

```python todo
# Uses the ad_rec_* tables of the lesson notebook (run it first)
import importlib, sys
sys.path.insert(0, f"{bundle_dir('release_drill')}/src")
import data_checks as dc
importlib.reload(dc)
REC = f"`{CATALOG}`.`{SCHEMAS['dev']}`"

spark.sql(f"CREATE OR REPLACE TABLE {REC}.ad_rec_ex_append AS SELECT * FROM {REC}.ad_rec_silver")
spark.sql(f"""INSERT INTO {REC}.ad_rec_ex_append
              SELECT * FROM {REC}.ad_rec_silver WHERE file_name = '2026-12-02_corrections.csv'""")

# TODO 1: your prediction, as a comment: row count, duplicate ids, NULL checks
# TODO 2: run dc.check_table on ad_rec_ex_append (key "id", required visit_date and income,
#         expected_rows 10000) and print it with dc.report
```

```python solution
# Prediction: 10,300 rows, 300 duplicate ids, no NULLs: an append keeps both versions of each corrected visit
dc.report(dc.check_table(spark, f"{REC}.ad_rec_ex_append", key="id",
                         required=["visit_date", "income"], expected_rows=10_000),
          title="silver built by appending")
# ❌ row count 10300 (expected 10000), ❌ duplicate id 300, ✅ NULL id, ✅ NULL visit_date, ✅ NULL income
# Repair: keep the newest row per id (or MERGE from the start). Gold would count 300 visits twice.
```

## Exercise 2: find the missing day

A total count tells you **that** rows are missing, not **which**. The cell copies silver without one date. Write one query that compares, **per date**, the valid distinct ids in bronze with the rows in the copy, and returns only the dates that differ. **Predict** first: which date, how many rows?

```python todo
# A silver copy that lost one day (uses the lesson's ad_rec_* tables)
REC = f"`{CATALOG}`.`{SCHEMAS['dev']}`"
spark.sql(f"""CREATE OR REPLACE TABLE {REC}.ad_rec_ex_silver AS
              SELECT * FROM {REC}.ad_rec_silver WHERE visit_date <> DATE'2026-12-03'""")

# TODO 1: your prediction, as a comment: which date, how many rows missing?
# TODO 2: per visit_date: valid distinct ids in ad_rec_bronze vs rows in ad_rec_ex_silver, only the dates
#         that differ (bronze values are strings: try_cast(ID AS INT), try_cast(date AS DATE))
```

```python solution
# Prediction: 2026-12-03, all 2,000 rows
display(spark.sql(f"""
    WITH b AS (SELECT try_cast(date AS DATE) AS visit_date, count(DISTINCT try_cast(ID AS INT)) AS bronze_ids
               FROM {REC}.ad_rec_bronze
               WHERE try_cast(ID AS INT) IS NOT NULL AND try_cast(date AS DATE) IS NOT NULL
               GROUP BY ALL),
         s AS (SELECT visit_date, count(*) AS silver_rows FROM {REC}.ad_rec_ex_silver GROUP BY ALL)
    SELECT visit_date, bronze_ids, coalesce(silver_rows, 0) AS silver_rows
    FROM b FULL OUTER JOIN s USING (visit_date)
    WHERE bronze_ids IS DISTINCT FROM silver_rows"""))
# 2026-12-03 | 2000 | 0  -> backfill exactly that day's file, not the table

# Clean up the tables of this lesson when you are done
# for t in ("ad_rec_ex_silver", "ad_rec_ex_append", "ad_rec_silver_rebuild", "ad_rec_processed_rebuild",
#           "ad_rec_gold_daily", "ad_rec_silver", "ad_rec_processed", "ad_rec_bronze"):
#     spark.sql(f"DROP TABLE IF EXISTS {REC}.{t}")
# spark.sql(f"DROP VOLUME IF EXISTS {REC}.ad_rec_raw")
```

## ⚠️ Common mistakes

- ❌ Declaring recovery because the job is green. The rename above was green.
- ❌ A silver that casts silently (`try_cast` without a guard, or `inferSchema` in silver): bad values become NULLs nobody sees.
- ❌ Appending late updates. Merge by key, newest version wins.
- ❌ A full rebuild as the first answer. It costs the most, and bronze must still hold everything.
- ❌ Loading files with different layouts in one CSV batch.
- ✅ Assess, smallest repair, the same checks every time, then resume and tell consumers.

## 🧭 Cheat sheet

| Step | Tool |
|---|---|
| Assess | bronze columns, `DESCRIBE HISTORY`, counts per file and date, **Lineage**, pipeline event log |
| Retry or backfill | run the incremental step again after the fix; reprocess named files or dates |
| Late updates | `MERGE ... WHEN MATCHED AND newer`, or `AUTO CDC ... SEQUENCE BY` |
| Rebuild | shadow table from bronze, `EXCEPT ALL` both ways, then swap |
| Declare recovery | `data_checks`: `check_load`, `check_table`, `check_sum` |
