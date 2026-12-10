---
title: "Serverless first, and Photon"
summary: Learn the compute layer of the course. The four serverless surfaces, the three hard prerequisites (standard access mode, Unity Catalog only, Spark Connect compatible code), the short list of cases that stay on classic, base environments instead of init scripts, how serverless is billed and when standard performance mode saves money, and how to confirm in the query profile that Photon really ran.
icon: ⚡
level: Advanced
minutes: 20
group: Compute and cost
kind: lesson
tags: [Serverless, Photon, Spark Connect, Performance mode, Base environments, Query profile]
---
# Serverless first, and Photon

> The earlier lessons fixed layout, workload patterns and code. This one is about the compute underneath. The default is serverless, and the engine underneath it is Photon.

**The one idea to remember:** serverless is the default unless a workload hits one of a **short, documented list** of exceptions, and Photon is on by default, but only a query profile tells you whether **your** query stayed in it.

## ☁️ Four serverless surfaces

One serverless platform backs four kinds of work. On all four you do not choose node types, size workers, set auto-termination or pay for idle clusters: you pay for the compute your work uses.

```viz layers
{"layers": [
  {"icon": "🗓️", "title": "Lakeflow Jobs", "sub": "scheduled and triggered", "color": "blue", "items": ["starts on demand, stops at the end", "performance mode: optimized or standard"]},
  {"icon": "📓", "title": "Notebooks", "sub": "interactive", "color": "teal", "items": ["attaches in seconds", "this course runs here"]},
  {"icon": "🏬", "title": "SQL warehouses", "sub": "SQL editor, dashboards, BI", "color": "purple", "items": ["fast start, elastic scale"]},
  {"icon": "🔁", "title": "Lakeflow Spark Declarative Pipelines", "sub": "formerly Delta Live Tables", "color": "green", "items": ["enhanced autoscaling built in"]}
 ]}
```

```docs
Serverless compute | https://docs.databricks.com/aws/en/compute/serverless/
Best practices for serverless compute | https://docs.databricks.com/aws/en/compute/serverless/best-practices
```

## 🚧 Three hard prerequisites

A workload runs on serverless only if it passes all three gates. They are enforced by the platform, not by convention.

```viz flow
{"title": "Three gates before serverless",
 "nodes": [{"icon": "👥", "title": "Standard access mode", "sub": "formerly shared", "color": "blue", "items": ["Lakeguard isolates user code"]},
           {"icon": "🛡️", "title": "Unity Catalog only", "sub": "no mounts, no hive_metastore", "color": "purple", "items": ["catalog.schema.table, volumes"]},
           {"icon": "🔌", "title": "Spark Connect code", "sub": "DataFrame and SQL APIs", "color": "teal", "items": ["no RDDs, no sparkContext"]},
           {"icon": "☁️", "title": "Serverless", "sub": "runs", "color": "green"}],
 "edges": ["pass", "pass", "pass"],
 "steps": [
  {"label": "Access mode", "focus": [0], "note": "Serverless uses **standard** access mode (formerly *shared*; *single user* is now *dedicated*). Lakeguard isolates each user's code, which is why row filters and column masks are safe there."},
  {"label": "Data", "focus": [1], "note": "Reads and writes go through Unity Catalog. DBFS mounts and the legacy Hive metastore are out: migrate the data and use three-part names."},
  {"label": "Code", "focus": [2], "note": "The client talks to the engine over Spark Connect. Only Spark Connect APIs work: no RDD API, no `sparkContext`, no calls into the JVM."},
  {"label": "Result", "focus": [3], "note": "Most modern DataFrame and SQL code already passes. The rewrite work is in old RDD code and JVM tricks."}
 ]}
```

```docs
Serverless compute limitations | https://docs.databricks.com/aws/en/compute/serverless/limitations
Standard access mode limitations | https://docs.databricks.com/aws/en/compute/access-mode-limitations
```

## 🔌 Spark Connect: what to rewrite

| Classic habit | On serverless |
|---|---|
| `sc.parallelize`, `rdd.map`, `mapPartitions` on RDDs | ❌ not supported: use DataFrames, `mapInPandas` |
| `sc.broadcast(lookup)` | ❌ use a broadcast join or a small table |
| `spark._jvm...` calls | ❌ not available |
| `df.columns` inside a long loop | ⚠️ each call is a round trip to the server |
| errors from a typo in a column name | ⚠️ reported at the action, not at the transformation |

Spark Connect defers analysis to execution time. Your code still runs lazily as before, but schema questions (`df.columns`, `df.schema`) now cost a request each.

> 🎯 **Exam tip:** "the job uses the RDD API and `sc.broadcast`; can it move to serverless?" No, not without a rewrite. RDD-level tuning is legacy: the DataFrame API with AQE and Photon replaces it.

```docs
Compare Spark Connect to Spark Classic | https://docs.databricks.com/aws/en/spark/connect-vs-classic
```

## 🏛️ When classic still wins

Read this as a finite list of exceptions, not a general argument for classic.

```viz compare
{"title": "The documented exceptions",
 "items": [
  {"icon": "🗣️", "title": "Language and API", "sub": "the hard no", "color": "red", "points": ["R workloads", "Scala and R notebooks", "RDD code you cannot rewrite yet"]},
  {"icon": "🖧", "title": "Nodes and network", "sub": "infrastructure serverless hides", "color": "amber", "points": ["specific GPU or instance types", "network setups serverless does not support", "a Spark setting you can **prove** you need"]},
  {"icon": "🧰", "title": "Environment setup", "sub": "below Python", "color": "blue", "points": ["compute-scoped init scripts", "OS-level packages (apt)", "compute-scoped JARs and Spark extensions"]}
 ]}
```

Most tuning people think they need is automatic now: AQE, Photon and predictive optimization. Serverless accepts only a handful of Spark properties, such as `spark.sql.shuffle.partitions` (default `auto`) and `spark.sql.session.timeZone`.

```docs
Spark properties on serverless | https://docs.databricks.com/aws/en/spark/conf
```

## 📦 Dependencies: environments, not init scripts

On serverless there are no compute-scoped init scripts. Python dependencies belong in an **environment**: the notebook's Environment panel, a job task environment, or a **workspace base environment**, a YAML file that an admin publishes and caches for everyone.

```yaml
# A base environment specification (display-only)
environment_version: '5'
dependencies:
  - --index-url https://pypi.org/simple
  - my-library==6.1
  - /Workspace/Shared/wheels/simplejson-3.19.3-py3-none-any.whl
```

Users pick it from the notebook's environment settings and start with the packages already present. OS-level changes (apt packages, kernel settings) are not covered: needing them is itself a reason to stay on classic.

```docs
Workspace base environments | https://docs.databricks.com/aws/en/admin/workspace-settings/base-environment
Serverless environment versions | https://docs.databricks.com/aws/en/compute/serverless/dependencies
```

## 💸 How serverless is billed, and the two performance modes

Serverless bills DBUs for the compute your work uses, with no separate VM bill and no idle cluster. Classic bills the VMs plus DBUs for as long as the cluster is up. Serverless jobs and pipelines add one cost lever.

```viz compare
{"title": "Performance mode of a serverless job or pipeline",
 "items": [
  {"icon": "🏎️", "title": "Performance optimized", "sub": "the default", "color": "blue", "points": ["✅ starts fast from warm capacity", "for interactive and time-sensitive work", "notebooks always run like this"]},
  {"icon": "🚌", "title": "Standard", "sub": "for batch", "color": "green", "points": ["✅ consumes fewer DBUs, costs less", "⚠️ typical start-up of 4 to 6 minutes", "set it in the job or pipeline settings"]}
 ]}
```

`system.billing.usage` records which mode ran in `product_features.performance_target` (`PERFORMANCE_OPTIMIZED` or `STANDARD`), so you can compare DBUs per run by mode.

> 🎯 **Exam tip:** a nightly batch job that nobody waits for is the textbook case for **standard** mode. A notebook cannot use it: the mode applies to serverless jobs and pipelines.

```docs
Run jobs on serverless compute | https://docs.databricks.com/aws/en/jobs/run-serverless-jobs
Billable usage system table | https://docs.databricks.com/aws/en/admin/system-tables/billing
```

## ⚡ Photon: the vectorized engine

Photon is a C++ engine that processes columns in batches instead of rows one at a time. Your APIs and the optimizer do not change; only the execution layer does. It is on for serverless, SQL warehouses and serverless pipelines, and on by default for classic compute (a checkbox can turn it off).

```viz compare
{"title": "What runs in Photon, and what falls back",
 "items": [
  {"icon": "✅", "title": "Accelerated", "sub": "built-in operators", "color": "green", "points": ["scans and writes, Delta DML", "joins and aggregations", "shuffle, sorts, window functions", "built-in expressions"]},
  {"icon": "↩️", "title": "Falls back", "sub": "to the standard engine", "color": "red", "points": ["❌ UDFs (Python, Scala, Java)", "❌ RDD and Dataset APIs", "❌ stateful streaming"]},
  {"icon": "⏱️", "title": "No gain", "sub": "too short to matter", "color": "gray", "points": ["queries that normally finish in under about two seconds"]}
 ]}
```

When an operator is not supported, the query switches to the standard engine for that operator and still returns the right result. Correct, just slower.

```sim performance-storyboard#photon
title: Photon and serverless
height: 720
caption: Send a query through the engine and watch which operators stay in Photon and which fall back.
```

```docs
Photon | https://docs.databricks.com/aws/en/compute/photon
```

## 🔍 Confirm Photon ran

"Photon is on" is a property of the compute. "My query ran in Photon" is a property of the query. Check it in the query profile, available for serverless compute and SQL warehouses.

```viz timeline
{"title": "Four checks in the query profile",
 "items": [
  {"label": "1", "title": "Open the profile", "sub": "See performance under the cell", "color": "navy", "note": "Or Query history, then the query, then **See query profile**."},
  {"label": "2", "title": "Execution details", "sub": "% task time in Photon", "color": "green", "note": "Near 100% means the work stayed in the C++ engine. A low number means part of it fell back."},
  {"label": "3", "title": "The graph", "sub": "operator colours", "color": "purple", "note": "Photon operators and standard operators are drawn in different colours. Find the first non-Photon operator: often a Python eval node."},
  {"label": "4", "title": "Performance insights", "sub": "COVERAGE_PHOTON", "color": "amber", "note": "Photon can't accelerate an operation, so the query used the standard engine. Fix the cause (usually a UDF) and run again."}
 ]}
```

On classic all-purpose compute there is no query profile for notebook code: read Photon engagement in the Spark UI instead.

```docs
Query profile | https://docs.databricks.com/aws/en/sql/user/queries/query-profile
Query performance insights | https://docs.databricks.com/aws/en/sql/user/queries/performance-insights
```

## 🗑️ What serverless retires

| Old habit | Now |
|---|---|
| `spark.dynamicAllocation.*`, executor and GC sizing | serverless sizes and scales the compute |
| instance pools to hide VM start-up | serverless starts in seconds |
| init scripts that `pip install` | environments and base environments |
| hand-set shuffle partitions and broadcast thresholds | AQE (`auto`), broadcast hints only when stats are wrong |
| hand-tuned JVM internals | Photon for SQL and DataFrames, Arrow for Python data transfer |

ANSI SQL mode is on by default on serverless. A permissive classic job can surface new errors on overflow or bad casts when it moves.

## ⚠️ Common mistakes

- ❌ Keeping a workload on classic "for performance" without a setting you can prove matters.
- ❌ Assuming a query used Photon because the compute has Photon. Check the profile.
- ❌ Moving RDD or `sparkContext` code to serverless without rewriting it to DataFrames.
- ❌ Using an init script to install Python packages on serverless. Use an environment.
- ❌ Running a nightly batch job in performance optimized mode when nobody waits for it.
- ✅ Serverless first, standard mode for batch, profile to confirm Photon.

## 🧭 Cheat sheet

| Question | Answer |
|---|---|
| Can it run serverless? | standard access mode, Unity Catalog only, Spark Connect code |
| Must it stay classic? | R, Scala or R notebooks, RDDs, init scripts, OS packages, special hardware or network |
| Python packages? | notebook or job environment, workspace base environment |
| Cheaper batch job? | serverless job in **standard** performance mode |
| Did Photon run? | profile: % task time in Photon, operator colours, `COVERAGE_PHOTON` |
| What leaves Photon? | UDFs, RDD and Dataset APIs, stateful streaming |
