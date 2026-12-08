---
title: "Final exam: Lakeflow Jobs"
summary: What the Databricks Certified Data Engineer Associate exam asks about orchestration with Lakeflow Jobs, the traps it sets, a one-page cheat sheet and 20 exam-style questions.
icon: 🎓
level: Intermediate
minutes: 30
group: Final exam
tags: [Exam, Lakeflow Jobs, Data Engineer Associate]
kind: exam
---
# Final exam: Lakeflow Jobs

> You built, parameterized, branched, looped, scheduled, broke, repaired and monitored a real nightly job. This lesson turns that into exam answers: what is asked, where the traps are, and 20 questions in the style of the Data Engineer Associate exam.

**The one idea to remember:** most job questions are scenarios. Find the **one setting** the scenario is really about (dependency, Run if, trigger, retry, repair, compute, identity) and ignore the noise around it.

## 📋 What the exam asks about Lakeflow Jobs

```viz layers
{"layers": [
  {"icon": "🕸️", "title": "Build", "sub": "multi-task jobs and the DAG", "color": "amber", "items": ["Task types", "depends_on", "Compute per task"]},
  {"icon": "🎛️", "title": "Pass values", "sub": "parameters and task values", "color": "blue", "items": ["Job vs task parameters", "{{dynamic references}}", "taskValues"]},
  {"icon": "🔀", "title": "Control the flow", "sub": "Run if, If/else, For each", "color": "purple", "items": ["NONE_FAILED joins", "ALL_DONE clean-up", "concurrency"]},
  {"icon": "⏰", "title": "Start", "sub": "schedules and triggers", "color": "teal", "items": ["Quartz cron", "File arrival", "Table update", "Continuous"]},
  {"icon": "🛟", "title": "Operate", "sub": "reliability, repair, monitoring, production", "color": "green", "items": ["Retries, timeouts", "Repair run", "system.lakeflow", "Run as a service principal"]}
]}
```

```docs
Lakeflow Jobs | https://docs.databricks.com/aws/en/jobs/
```

## 🪤 Traps the exam likes

- ❌ "Schedule job B 30 minutes after job A" when B needs A's output: use a **dependency** or a **Run Job** task.
- ❌ An **all-purpose cluster** for a scheduled production job: use **serverless** or **job compute**.
- ❌ Re-running the **whole** job after a late failure: a **repair run** re-runs only the failed tasks and what depends on them.
- ❌ Expecting a task parameter to beat a job parameter with the same key: the **job parameter wins**.
- ❌ ALL_SUCCESS after an If/else join: one branch is always skipped. **NONE_FAILED** is the join rule.
- ❌ Unix cron with five fields: Databricks uses **Quartz** cron, seconds first (`0 0 2 * * ?`).

> 🎯 **Exam tip:** "Which Run if runs a clean-up task after the loads, even if one failed?" is **All done** (ALL_DONE). "Which one sends an alert only when something failed?" is **At least one failed** (AT_LEAST_ONE_FAILED).

## 🔁 Retry, timeout or repair?

```viz compare
{"title": "Three tools, three problems",
 "items": [
  {"icon": "🔁", "title": "Retries", "sub": "max_retries, min_retry_interval_millis", "color": "blue", "points": ["for transient errors (a flaky source)", "automatic, per task", "retry_on_timeout is off by default"]},
  {"icon": "⏱️", "title": "Timeout", "sub": "timeout_seconds", "color": "amber", "points": ["for runs that hang", "stops the task or the job: TIMEDOUT", "a health rule only warns"]},
  {"icon": "🩹", "title": "Repair run", "sub": "after you fixed the cause", "color": "green", "points": ["re-runs failed tasks + dependents", "same run id, new repair attempt", "can override parameters"]}
 ]}
```

> 🎯 **Exam tip:** a job that should start when files land in a volume or external location is a **file arrival trigger**, not a schedule that polls every 5 minutes. When an upstream **table** changes, it is a **table update trigger**.

## 🧭 Cheat sheet

| Scenario | Answer | Where |
|---|---|---|
| Steps must run in order | `depends_on` | task settings |
| Value from task A to task B | `dbutils.jobs.taskValues.set`, `{{tasks.A.values.k}}` | notebook / parameters |
| Branch on a value | If/else condition task, outcome true / false | control flow |
| Same task per item of a list | For each task, `concurrency` | control flow |
| Runs pile up | `max_concurrent_runs`, queue | job settings |
| Who ran it, how long | `system.lakeflow.job_run_timeline`, Runs tab | monitoring |

## 📝 The exam

Twenty questions follow. Answer each before you look at the explanation; mark the ones you guessed and re-read the lesson behind them.
