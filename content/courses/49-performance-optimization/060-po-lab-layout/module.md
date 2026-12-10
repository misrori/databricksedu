---
title: "Lab: fix the slow usage report"
summary: Fix an inherited morning report yourself. Measure an honest baseline, read the layout evidence (730 daily partitions, tiny files, a filter on a different column), name the root cause, rebuild the table with liquid clustering on the column the report filters on, re-benchmark, and prove the win with files pruned and task time. A last task asks you to predict what happens to a date filter.
icon: 🛠️
level: Advanced
minutes: 30
group: Layout
kind: lab
tags: [Lab, Liquid clustering, Partitioning, Query profile, Benchmarking]
---
# Lab: fix the slow usage report

> A colleague wrote a usage report for a SaaS platform two years ago. It still returns the right answer, but it has become slow, and the account team waits for it every morning. The report is fine. The table under it is not.

**The one idea to remember:** a layout that does not match the query's filter forces a full scan, however many files and partitions the table has. Measure, find the mismatch, re-lay out on the filter column, and prove fewer bytes were read.

## 🗂️ The scenario

The report rolls up one enterprise account's full usage history by feature and event type. You work on `po_lab_usage`: 5 million usage events, two years, set up "the way tables used to be set up".

```viz flow
{"title": "What you do in this lab",
 "nodes": [{"icon": "📏", "title": "Measure", "sub": "Task 1", "color": "blue"},
           {"icon": "🔍", "title": "Diagnose", "sub": "Task 2", "color": "purple"},
           {"icon": "💧", "title": "Re-lay out", "sub": "Task 3", "color": "teal"},
           {"icon": "⏱️", "title": "Re-benchmark", "sub": "Task 4", "color": "amber"},
           {"icon": "🧾", "title": "Prove it", "sub": "Tasks 5 and 6", "color": "green"}],
 "edges": ["baseline", "root cause", "same answer", "numbers"],
 "steps": [
  {"label": "Measure", "focus": [0], "note": "Run the report, open the profile, record the median and files read and pruned."},
  {"label": "Diagnose", "focus": [1], "note": "How is the table laid out, and does that match the filter?"},
  {"label": "Fix", "focus": [2], "note": "A clustered copy on the column the report filters on."},
  {"label": "Benchmark", "focus": [3], "note": "Same method, same answer, new median."},
  {"label": "Prove", "focus": [4], "note": "Files pruned above zero, fewer bytes, less task time."}]}
```

The report you inherited:

```sql
SELECT feature, event_type, COUNT(*) AS events,
       ROUND(SUM(usage_units), 2) AS total_units, COUNT(DISTINCT event_date) AS active_days
FROM po_lab_usage
WHERE account_key = 7
GROUP BY feature, event_type
ORDER BY total_units DESC
```

## 🧰 Set up the lab

Run the helper cell, then build the inherited table. It takes about a minute.

<!--HELPERS-->

```python run
# Build the inherited table: 5M events, partitioned by day (730 partitions). Re-runnable.
spark.sql("""
CREATE OR REPLACE TABLE po_lab_usage
PARTITIONED BY (event_date)
AS SELECT event_id, account_key, plan_tier, feature, event_type, event_ts, usage_units,
          to_date(event_ts) AS event_date
FROM (
  SELECT id + 1 AS event_id,
         CASE WHEN pmod(hash(id, 41), 100) < 50 THEN pmod(hash(id, 42), 400)
              ELSE pmod(hash(id, 43), 40000) END AS account_key,
         element_at(array('Free','Pro','Team','Enterprise'), CAST(pmod(hash(id, 44), 4) + 1 AS INT)) AS plan_tier,
         element_at(array('dashboard','api','export','alerts','integrations','search','reports','admin','billing','collaboration'),
                    CAST(pmod(hash(id, 45), 10) + 1 AS INT)) AS feature,
         element_at(array('login','api_call','report_run','export','config_change'), CAST(pmod(hash(id, 46), 5) + 1 AS INT)) AS event_type,
         timestampadd(SECOND, CAST(pmod(hash(id, 47), 63072000) AS INT), TIMESTAMP'2025-01-01 00:00:00') AS event_ts,
         round(exp(pmod(hash(id, 48), 1000) / 1000.0 * 1.6 + 1), 2) AS usage_units
  FROM range(0, 5000000, 1, 32))""")

REPORT = """SELECT feature, event_type, COUNT(*) AS events,
       ROUND(SUM(usage_units), 2) AS total_units, COUNT(DISTINCT event_date) AS active_days
FROM {t} WHERE account_key = 7
GROUP BY feature, event_type ORDER BY total_units DESC"""
print("po_lab_usage ready:", spark.table("po_lab_usage").count(), "rows")
```

Expect **5,000,000** rows. Half of all events belong to 400 large accounts; account 7 is one of them, with about 6,300 events.

## 📏 Task 1: measure first

Run the report once so a profile exists, then record an honest baseline. Open the profile (**See performance**) and note files read, files pruned and bytes read from the Scan.

```python todo
# TODO 1: display the report on po_lab_usage (use REPORT.format(t=...))
# TODO 2: benchmark it with timed() under the label "lab before"; keep the median in median_before
```

```python solution
display(spark.sql(REPORT.format(t="po_lab_usage")))
median_before = timed("lab before", REPORT.format(t="po_lab_usage"))
```

Expect **50 rows** (10 features × 5 event types). In the profile: about **730 files read, 0% pruned**, the whole table scanned to find 0.1% of its rows.

## 🔍 Task 2: diagnose the root cause

Collect the layout evidence, then answer three questions: How is the table laid out? Does the layout match the filter? Why is nothing pruned?

```python todo
# TODO 1: print the file count, size and average file size of po_lab_usage (file_report)
# TODO 2: count the partitions (SHOW PARTITIONS)
# TODO 3: write your three answers as comments
```

```python solution
file_report("po_lab_usage")
print(spark.sql("SHOW PARTITIONS po_lab_usage").count(), "partitions")
# 1. Partitioned by event_date: ~730 partitions of well under 1 MB each, far below 1 GB per partition. Over-partitioned.
# 2. No. The report filters on account_key; partition pruning only works on event_date.
# 3. Account 7 is active almost every day, so its rows sit in every daily file, and every file's
#    min/max for account_key spans 7. Data skipping cannot drop a single file.
```

```viz compare
{"title": "The diagnosis",
 "items": [
  {"icon": "📁", "title": "Layout", "sub": "PARTITIONED BY (event_date)", "color": "amber",
   "points": ["❌ 730 tiny partitions", "❌ about 0.1 MB per file", "❌ the partition-by-date reflex"]},
  {"icon": "🎯", "title": "Filter", "sub": "WHERE account_key = 7", "color": "red",
   "points": ["❌ not the partition column", "❌ rows of account 7 in every file", "❌ 0 files pruned"]},
  {"icon": "💧", "title": "Fix", "sub": "CLUSTER BY (account_key)", "color": "green",
   "points": ["✅ one account's rows together", "✅ other files skipped by min/max", "✅ same report, same answer"]}
 ]}
```

## 💧 Task 3: re-lay out the table

Build `po_lab_usage_clustered` as a copy (so both layouts exist for the benchmark), clustered by the column the report filters on. Give it a small target file size so this table of about 100 MB gets several files, then cluster every row and check the result.

```sql todo
-- TODO 1: CREATE OR REPLACE TABLE po_lab_usage_clustered ... CLUSTER BY (?) ... AS SELECT * FROM po_lab_usage
--         with TBLPROPERTIES ('delta.targetFileSize' = '8mb')
-- TODO 2: cluster all existing rows (which OPTIMIZE variant?)
-- TODO 3: DESCRIBE DETAIL the new table
```

```sql solution
CREATE OR REPLACE TABLE po_lab_usage_clustered
CLUSTER BY (account_key)
TBLPROPERTIES ('delta.targetFileSize' = '8mb')
AS SELECT * FROM po_lab_usage;

OPTIMIZE po_lab_usage_clustered FULL;

DESCRIBE DETAIL po_lab_usage_clustered;
```

Success looks like: `clusteringColumns` = `["account_key"]`, `partitionColumns` empty, and `numFiles` in the single digits or low tens. One key is right: the report filters on one column.

```docs
Liquid clustering | https://docs.databricks.com/aws/en/delta/clustering
OPTIMIZE | https://docs.databricks.com/aws/en/sql/language-manual/delta-optimize
```

## ⏱️ Task 4: re-benchmark honestly

Run the same report on the clustered copy with the same method. Then check that the answer did not change.

```python todo
# TODO 1: timed() the report on po_lab_usage_clustered, label "lab after", keep median_after
# TODO 2: prove both tables give the same 50 rows (hint: EXCEPT in both directions should be empty)
```

```python solution
median_after = timed("lab after", REPORT.format(t="po_lab_usage_clustered"))
a, b = spark.sql(REPORT.format(t="po_lab_usage")), spark.sql(REPORT.format(t="po_lab_usage_clustered"))
print("rows only in before:", a.exceptAll(b).count(), "| rows only in after:", b.exceptAll(a).count())
print(f"before {median_before:.2f}s -> after {median_after:.2f}s")
```

Expect `0 | 0`: the same answer. The median should drop, though at this size fixed overhead keeps the wall-clock gain modest. Do not trust the clock alone.

## 🧾 Task 5: prove the win

Show the physical layouts side by side and pull files read, files pruned, bytes and task time for both benchmarks from `system.query.history` (rows can take minutes, up to about an hour, to arrive). No system-table access? Read the same numbers in the two profiles.

```python todo
# TODO 1: file_report() both tables
# TODO 2: display query_metrics() for the labels "lab before" and "lab after"
```

```python solution
file_report("po_lab_usage")
file_report("po_lab_usage_clustered")
for label in ["lab before", "lab after"]:
    df = query_metrics(label)
    if df is not None:
        display(df)
```

What the proof should show:

```viz table
{"title": "Before and after, from query history", "columns": ["metric", "before (partitioned)", "after (clustered)"],
 "rows": [["read_files", "about 730", "1 or 2"], ["pruned_files", "0", "most of the files"],
          ["read_mb", "the whole table", "a few MB"], ["total_task_duration_ms", "high", "much lower"]],
 "steps": [
  {"label": "Read less", "note": "The headline: files are now **pruned**, so far fewer bytes are read.", "hl": [0, 1, 2]},
  {"label": "Cost less", "note": "Less task time means fewer DBUs per run. Multiply by a daily report.", "hl": [3]}]}
```

`shuffle_mb` stays small and similar: you changed the scan, not the aggregation.

## 🔮 Task 6: predict, then check

Some users also run a one-day report: `WHERE event_date = '2026-03-01'`. **Predict first**: which table prunes better for that filter, and why? Then run it on both.

```python todo
# TODO: write your prediction as a comment, then display the day query on both tables
#       SELECT feature, COUNT(*) AS n FROM <table> WHERE event_date = '2026-03-01' GROUP BY feature
#       and compare files read and pruned in the two profiles
```

```python solution
# Prediction: the partitioned table wins this one: the filter is on its partition column, so 729 of
# 730 partitions are skipped. The clustered table has no date key, so most of its files span every date.
DAY = "SELECT feature, COUNT(*) AS n FROM {t} WHERE event_date = '2026-03-01' GROUP BY feature"
display(spark.sql(DAY.format(t="po_lab_usage")))
display(spark.sql(DAY.format(t="po_lab_usage_clustered")))
# If both filters matter, cluster on both: ALTER TABLE po_lab_usage_clustered CLUSTER BY (account_key, event_date);
# then OPTIMIZE po_lab_usage_clustered FULL. Or let CLUSTER BY AUTO learn from the workload.
# Clean-up when you are done:
# DROP TABLE IF EXISTS po_lab_usage; DROP TABLE IF EXISTS po_lab_usage_clustered;
```

Both return the same 10 rows. A layout serves the filters it was built for: the fix is not "clustering always wins", it is "lay out by what the expensive queries filter on".

## 🧭 Cheat sheet

| Step | What you used |
|---|---|
| Baseline | profile Scan (files read, pruned), `timed()` median |
| Evidence | `DESCRIBE DETAIL` (`numFiles`, `sizeInBytes`, `partitionColumns`), `SHOW PARTITIONS` |
| Root cause | layout key (`event_date`) ≠ filter key (`account_key`) |
| Fix | `CREATE TABLE ... CLUSTER BY (account_key) AS SELECT`, `OPTIMIZE ... FULL` |
| Same answer | `exceptAll` both ways = 0 rows |
| Proof | `pruned_files` > 0, lower `read_bytes` and `total_task_duration_ms` |
