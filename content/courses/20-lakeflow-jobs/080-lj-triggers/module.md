---
title: "Demo: schedules, file arrival and table update triggers"
summary: Start the nightly retail job on a Quartz cron schedule, when a new file lands in a volume, or when a table changes. Create each trigger with the SDK, fire the event, watch the run start, and know when a continuous job is the better choice.
icon: ⏰
level: Beginner
minutes: 24
group: Triggers and schedules
tags: [Lakeflow Jobs, Quartz cron, File arrival trigger, Table update trigger, Continuous]
kind: demo
---
# Demo: schedules, file arrival and table update triggers

> Until now you pressed **Run now**. A production job starts on its own: at 02:00 every night, when the shop system drops a new orders file, or as soon as an upstream table has new rows. In this demo you attach each kind of trigger to one small job and watch it fire.

**The one idea to remember:** a job has **one** way to start on its own: a **schedule** (time), a **trigger** (file arrival, table update or periodic) or **continuous** (always one run). **Run now** works with all of them.

## 🧰 Before you start: the SDK client and the course helpers

The same client and notebook writer as in the first demo, plus a few short helpers that every lesson of this course uses.

```python run
# The SDK client and the course helpers (the same in every lesson that creates jobs)
import base64, json, time
from databricks.sdk import WorkspaceClient
from databricks.sdk.service import jobs, workspace

w = WorkspaceClient()
me = w.current_user.me().user_name
user = me.split("@")[0].replace(".", "_").replace("-", "_")
TASK_DIR = f"/Users/{me}/databricksedu/lj_tasks"
w.workspace.mkdirs(TASK_DIR)
PERF = {"performance_target": jobs.PerformanceTarget.PERFORMANCE_OPTIMIZED} if hasattr(jobs, "PerformanceTarget") else {}
HEADER = '''# Databricks notebook source
catalog = dbutils.widgets.get("catalog")
schema = dbutils.widgets.get("schema")
spark.sql(f"USE CATALOG `{catalog}`")
spark.sql(f"USE SCHEMA `{schema}`")

# COMMAND ----------
'''

def put_notebook(name, source):
    """Save Python source as a notebook in TASK_DIR and return its path."""
    path = f"{TASK_DIR}/{name}"
    w.workspace.import_(path=path, format=workspace.ImportFormat.SOURCE, language=workspace.Language.PYTHON,
                        content=base64.b64encode(source.encode()).decode(), overwrite=True)
    return path

def job_name(short):
    return f"dbxedu_lj_{user}_{short}"

def recreate_job(short, **settings):
    """Delete jobs with this name, create it again (with catalog/schema job parameters), return the job id."""
    for old in w.jobs.list(name=job_name(short)):
        w.jobs.delete(old.job_id)
    settings.setdefault("parameters", [])
    settings["parameters"] = [jobs.JobParameterDefinition(name="catalog", default=CATALOG),
                              jobs.JobParameterDefinition(name="schema", default=SCHEMA)] + settings["parameters"]
    job_id = w.jobs.create(name=job_name(short), **{**PERF, **settings}).job_id
    print("job", job_id, "→", f"{w.config.host}/jobs/{job_id}")
    return job_id

def show_run(run):
    """One line per task run: key, state, attempt, task run id."""
    print("run", run.run_id, "→", run.state.result_state, "|", run.run_page_url)
    for t in sorted(run.tasks or [], key=lambda t: (t.start_time or 0, t.task_key)):
        s = t.state.result_state or t.state.life_cycle_state if t.state else None
        print(f"  {t.task_key:26} {s.value if s else '-':18} attempt {t.attempt_number or 0}  task run {t.run_id}")

def outputs(run):
    """The dbutils.notebook.exit value of every notebook task that ran."""
    for t in run.tasks or []:
        if t.notebook_task:
            try:
                out = w.jobs.get_run_output(t.run_id)
                print(f"{t.task_key:26} → {out.notebook_output.result if out.notebook_output else out.error}")
            except Exception as e:
                print(f"{t.task_key:26} → (no output: {str(e)[:60]})")

def delete_jobs(*shorts):
    for s in shorts:
        for old in w.jobs.list(name=job_name(s)):
            w.jobs.delete(old.job_id)
            print("deleted", job_name(s), old.job_id)

print("user:", me, "| schema:", f"{CATALOG}.{SCHEMA}", "| notebooks in:", TASK_DIR)
```

## 🚦 Four ways a job starts by itself

```viz compare
{"title": "Pick the trigger from the question: when is the data ready?",
 "items": [
  {"icon": "⏰", "title": "Scheduled", "sub": "schedule: quartz_cron_expression", "color": "blue", "points": ["at fixed times, in a time zone", "✅ simple, predictable", "❌ runs even when nothing new arrived"]},
  {"icon": "📄", "title": "File arrival", "sub": "trigger.file_arrival.url", "color": "teal", "points": ["new files in a volume or external location", "✅ runs only when there is work", "checked about once a minute"]},
  {"icon": "🔺", "title": "Table update", "sub": "trigger.table_update.table_names", "color": "purple", "points": ["a commit to one or more Unity Catalog tables", "✅ chains teams without fixed times", "any or all of the tables"]},
  {"icon": "♾️", "title": "Continuous", "sub": "continuous.pause_status", "color": "amber", "points": ["a new run starts when the last one ends", "✅ near real time", "❌ compute runs all the time"]}
 ]}
```

A **periodic** trigger (every N hours, days or weeks, `trigger.periodic`) is a fourth trigger flavour for "every 4 hours, whenever the job was created". All of them can be **paused**; a paused job still runs with **Run now**.

```docs
Automate jobs with schedules and triggers | https://docs.databricks.com/aws/en/jobs/triggers
```

## ⏰ Quartz cron: seconds come first

Databricks schedules use **Quartz** cron syntax, not Unix cron. It has 6 or 7 fields, and one of the two day fields must be `?` ("no specific value").

```viz code
title: schedule of the nightly retail job
lang: json
---
{"schedule": {
   "quartz_cron_expression": "0 0 2 * * ?",
   "timezone_id": "Europe/Budapest",
   "pause_status": "UNPAUSED"}}
  0      0      2      *          *      ?          (year)
 sec    min   hour   day-of-   month  day-of-
                      month           week
---
2 | expression | Every day at 02:00:00. Unix cron would be `0 2 * * *`: five fields, no seconds.
3 | time zone | Times are read in this zone, so 02:00 stays 02:00 local time across daylight saving changes.
4 | pause | PAUSED keeps the schedule but stops it. Run now still works.
5-7 | the fields | Seconds, minutes, hours, day of month, month, day of week, optional year. `?` in day-of-week because day-of-month is `*`.
```

More expressions you will meet: `0 30 6 ? * MON-FRI` (06:30 on weekdays), `0 0/15 * * * ?` (every 15 minutes), `0 0 3 1 * ?` (03:00 on the 1st of each month), `0 0 22 ? * SUN` (Sunday 22:00).

> 🎯 **Exam tip:** a Quartz expression starts with **seconds**. `0 0 2 * * ?` is "every day at 2 AM". If an answer shows five fields (`0 2 * * *`), it is Unix cron and not what the Jobs UI expects. The UI also offers a simple mode ("Every day at 02:00") that writes the cron for you.

```docs
Run jobs on a schedule | https://docs.databricks.com/aws/en/jobs/scheduled
```

## 🎮 Build a schedule

Type an expression, change the time zone, and read the next six runs in local time and in UTC. Try a weekday-only schedule and a schedule without `?` (it is refused).

```sim jobs-storyboard#cron
title: Quartz cron builder
height: 640
caption: Seconds first, one of the day fields is ?, and the time zone decides what "02:00" means.
```

```docs
Run jobs on a schedule | https://docs.databricks.com/aws/en/jobs/scheduled
```

## 🧪 Step 1: a task that logs why it ran

One notebook task, `log_trigger`. It receives `{{job.trigger.type}}` as a task parameter, counts the files in the drop folder and the rows of `lj_trig_orders`, and appends one row to `lj_trig_log`. The log tells us later which trigger started which run.

```python run
# The watched table, and the task notebook that logs every run
DROP_DIR = DA.path("orders_drop")
spark.sql("CREATE OR REPLACE TABLE lj_trig_orders AS SELECT * FROM fact_orders WHERE order_date >= '2026-10-01'")
spark.sql("DROP TABLE IF EXISTS lj_trig_log")

nb_log = put_notebook("lj_trig_log_run", HEADER + '''
trigger_type = dbutils.widgets.get("trigger_type")
drop_dir = dbutils.widgets.get("drop_dir")
n_files = len([f for f in dbutils.fs.ls(drop_dir + "/fact_orders") if f.name.endswith(".csv")])
n_rows = spark.table("lj_trig_orders").count()
spark.sql("CREATE TABLE IF NOT EXISTS lj_trig_log (logged_at TIMESTAMP, trigger_type STRING, drop_files INT, watched_rows BIGINT)")
spark.sql(f"INSERT INTO lj_trig_log VALUES (current_timestamp(), '{trigger_type}', {n_files}, {n_rows})")
dbutils.notebook.exit(f"trigger={trigger_type} files={n_files} rows={n_rows}")
''')
TASKS = [jobs.Task(task_key="log_trigger",
                   notebook_task=jobs.NotebookTask(notebook_path=nb_log,
                                                   base_parameters={"trigger_type": "{{job.trigger.type}}"}))]
print(nb_log, "| drop folder:", DROP_DIR, "| watched rows:", spark.table("lj_trig_orders").count())
```

The job does not write to `lj_trig_orders`, only to `lj_trig_log`. A job that updates the table it is triggered by would start itself again and again.

```docs
Dynamic value references | https://docs.databricks.com/aws/en/jobs/dynamic-value-references
```

## ⏰ Step 2: create the job with a paused schedule

We give the job the nightly schedule, but **paused**: a demo job should not wake up at 02:00 every night. `drop_dir` is an extra job parameter.

```python run
# Create the job with a PAUSED Quartz schedule
job_id = recreate_job("triggers", tasks=TASKS, max_concurrent_runs=1,
    parameters=[jobs.JobParameterDefinition(name="drop_dir", default=DROP_DIR)],
    schedule=jobs.CronSchedule(quartz_cron_expression="0 0 2 * * ?", timezone_id="UTC",
                               pause_status=jobs.PauseStatus.PAUSED))
print(json.dumps(w.jobs.get(job_id).settings.as_dict()["schedule"], indent=2))

def wait_for_new_run(job_id, seen, timeout_s=420):
    """Poll the job's runs until one that is not in `seen` appears, then wait for it to finish."""
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        new = [r for r in w.jobs.list_runs(job_id=job_id, limit=5) if r.run_id not in seen]
        if new:
            print(f"run {new[0].run_id} started after {time.time() - t0:.0f}s, trigger: {new[0].trigger}")
            return w.jobs.wait_get_run_job_terminated_or_skipped(new[0].run_id)
        print(f"  {time.time() - t0:4.0f}s  no new run yet")
        time.sleep(20)
    print("No run within the timeout. Open the job page: the trigger state shows when it last checked.")

seen = set()
```

Open the job page: under **Schedules & Triggers** it shows the schedule as *Paused*. A manual run still works, and logs `one_time`:

```python run
# Run now works whatever the trigger is
run = w.jobs.run_now(job_id=job_id).result()
seen.add(run.run_id); show_run(run); outputs(run)
```

```docs
Run jobs on a schedule | https://docs.databricks.com/aws/en/jobs/scheduled
```

## 📄 Step 3: file arrival trigger on the drop folder

A job has only one of schedule, trigger or continuous, so we **remove the schedule** and add a file arrival trigger on the volume folder. `min_time_between_triggers_seconds` and `wait_after_last_change_seconds` keep a burst of files from starting many runs.

```python run
# Swap the schedule for a file arrival trigger on the orders_drop folder
w.jobs.update(job_id, fields_to_remove=["schedule"], new_settings=jobs.JobSettings(
    trigger=jobs.TriggerSettings(
        pause_status=jobs.PauseStatus.UNPAUSED,
        file_arrival=jobs.FileArrivalTriggerConfiguration(url=DROP_DIR + "/",
                                                          min_time_between_triggers_seconds=60,
                                                          wait_after_last_change_seconds=60))))
print(json.dumps(w.jobs.get(job_id).settings.as_dict()["trigger"], indent=2))
```

Now play the shop system: drop a new orders file, then wait. The trigger checks the location about once a minute and then waits 60 seconds for more files, so expect a run within two to four minutes.

```python run
# Land a new file and wait for the trigger to start a run
DA.land("orders_drop")
run = wait_for_new_run(job_id, seen)
if run:
    seen.add(run.run_id); show_run(run); outputs(run)
```

The output says `trigger=file_arrival` and one file more than before.

```viz timeline
{"title": "What the file arrival trigger did",
 "items": [
  {"label": "t+0s", "title": "DA.land", "sub": "part_0002.csv", "color": "teal", "note": "A new file appears under `orders_drop/fact_orders/`."},
  {"label": "~1 min", "title": "check", "sub": "new file seen", "color": "blue", "note": "The trigger lists the location about once a minute and compares with what it saw last time."},
  {"label": "+60s", "title": "quiet period", "sub": "wait_after_last_change", "color": "amber", "note": "No more files for 60 seconds, so the batch is complete."},
  {"label": "run", "title": "log_trigger", "sub": "file_arrival", "color": "green", "note": "One run for the whole batch. The next run cannot start before `min_time_between_triggers_seconds`."}
 ]}
```

```docs
Trigger jobs when new files arrive | https://docs.databricks.com/aws/en/jobs/file-arrival-triggers
```

## 🎮 Events on a clock

Before the table trigger, play with all three event types: drop one file, then three at once, turn on the waiting settings, commit to two tables with **any** or **all**, and break a continuous job.

```sim jobs-storyboard#events
title: File arrival, table update, continuous
height: 680
caption: Watch when runs start. Then turn on "wait after last change" and drop three files in a row.
```

```docs
Trigger jobs when new files arrive | https://docs.databricks.com/aws/en/jobs/file-arrival-triggers
Trigger jobs when source tables are updated | https://docs.databricks.com/aws/en/jobs/trigger-table-update
```

## 🔺 Step 4: table update trigger

The same job, now started when `lj_trig_orders` gets a commit. Table names are fully qualified. With several tables, `condition` decides between **ANY_UPDATED** and **ALL_UPDATED**.

```python run
# Replace the file trigger with a table update trigger on lj_trig_orders
watched = f"{CATALOG}.{SCHEMA}.lj_trig_orders"
w.jobs.update(job_id, new_settings=jobs.JobSettings(
    trigger=jobs.TriggerSettings(
        pause_status=jobs.PauseStatus.UNPAUSED,
        table_update=jobs.TableUpdateTriggerConfiguration(table_names=[watched],
                                                          condition=jobs.Condition.ANY_UPDATED,
                                                          wait_after_last_change_seconds=60))))
print(json.dumps(w.jobs.get(job_id).settings.as_dict()["trigger"], indent=2))
```

`update` replaces whole top-level fields, so the new `trigger` object replaces the file arrival trigger. Now commit to the table:

```python run
# A commit to the watched table: 100 late orders arrive
spark.sql("""INSERT INTO lj_trig_orders
SELECT * FROM fact_orders WHERE order_date < '2026-10-01' ORDER BY order_id LIMIT 100""")
run = wait_for_new_run(job_id, seen)
if run:
    seen.add(run.run_id); show_run(run); outputs(run)
```

```sql run
-- Which trigger started which run?
SELECT * FROM lj_trig_log ORDER BY logged_at;
```

Expect three rows: `one_time`, `file_arrival` and `table`, with growing file and row counts.

> 🎯 **Exam tip:** "Run the job as soon as the upstream team's table has new data" is a **table update trigger**, not a schedule that "usually" comes after them. "Process files as they land in cloud storage" is a **file arrival trigger**; inside the job, Auto Loader or `read_files` decides which files are new.

```docs
Trigger jobs when source tables are updated | https://docs.databricks.com/aws/en/jobs/trigger-table-update
```

## ♾️ Continuous jobs

A continuous job always has exactly one active run: when a run ends, the next starts. Failed runs restart with an exponential back-off. It suits streaming tasks that should never stop. It is display-only here, because it would run until you pause it.

```json
{"name": "dbxedu_lj_you_stream",
 "continuous": {"pause_status": "UNPAUSED"},
 "max_concurrent_runs": 1,
 "tasks": [{"task_key": "stream_orders",
            "notebook_task": {"notebook_path": "/Users/you/databricksedu/lj_tasks/lj_stream_orders"}}]}
```

Instead of a schedule you **pause** and **resume** it. For most batch work, a file arrival or table update trigger gives the same freshness without compute that runs all day.

```docs
Run jobs continuously | https://docs.databricks.com/aws/en/jobs/continuous
```

## ⚠️ Common mistakes

- ❌ Unix cron (`0 2 * * *`) in a Quartz field, or a Quartz expression without `?`.
- ❌ Forgetting the time zone: `UTC` 02:00 is 03:00 or 04:00 in Budapest.
- ❌ A table update trigger on a table the job itself writes: it triggers itself.
- ❌ A file arrival trigger on a huge folder that also holds old files: point it at the landing sub-folder only.
- ✅ Pause triggers of demo and dev jobs; resume them only in production.

## 🧹 Clean up

Deleting the job removes its trigger too. The volume files and the small `lj_trig_*` tables stay.

```python run
# Pause the trigger, then delete the job
for j in w.jobs.list(name=job_name("triggers")):
    w.jobs.update(j.job_id, fields_to_remove=["trigger"])
delete_jobs("triggers")
# spark.sql("DROP TABLE IF EXISTS lj_trig_orders"); spark.sql("DROP TABLE IF EXISTS lj_trig_log")
```

## 🧭 Cheat sheet

| Start when | JSON | SDK |
|---|---|---|
| a fixed time | `schedule.quartz_cron_expression`, `timezone_id` | `jobs.CronSchedule(...)` |
| new files | `trigger.file_arrival.url` | `jobs.FileArrivalTriggerConfiguration(url=...)` |
| a table changed | `trigger.table_update.table_names`, `condition` | `jobs.TableUpdateTriggerConfiguration(...)` |
| every N hours/days | `trigger.periodic.interval`, `unit` | `jobs.PeriodicTriggerConfiguration(...)` |
| always | `continuous.pause_status` | `jobs.Continuous(...)` |
| pause | `pause_status: PAUSED` | `jobs.PauseStatus.PAUSED` |
