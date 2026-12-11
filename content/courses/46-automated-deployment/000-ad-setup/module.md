---
title: Classroom Setup
summary: "Type your catalog, run once: it creates one schema per environment (ad_dev, ad_stage, ad_prod), a health volume in each with a synthetic clinic dataset (small in dev, bigger in stage, daily files in prod), writes your catalog into every bundle of the course, and defines the helpers the demos use to check what a deploy created."
icon: 🏫
level: Advanced
minutes: 5
group: Automated deployment
kind: setup
tags: [Classroom setup, Declarative Automation Bundles, Databricks SDK]
---
# Classroom Setup

> Run this notebook first, once. It builds the three environments the course deploys to, in **your** catalog. The other notebooks load it with `%run`, so its settings and helper functions are available there too.

**The one idea to remember:** type your catalog into the first cell, then **Run all**. Running it again creates nothing twice and changes no data.

## ⚙️ Your settings

Type the catalog you may create schemas in. The course plays the role of three environments with three **schemas** in that one catalog: `ad_dev`, `ad_stage` and `ad_prod`. In a real company they are often three catalogs, or three workspaces; the bundles only see a variable, so the idea is the same.

```python run
# ✏️ Type your catalog here, then Run all
CATALOG = ""                     # for example "main" or your training catalog

SCHEMAS = {"dev": "ad_dev", "stage": "ad_stage", "prod": "ad_prod"}   # one schema per environment
VOLUME  = "health"               # /Volumes/<catalog>/<schema>/health/ in each schema
```

## 🏗️ Three schemas, three volumes

`IF NOT EXISTS` everywhere: safe to re-run. Each environment gets its own `health` volume, the landing place of its raw CSV files.

```python run
# Create ad_dev, ad_stage, ad_prod and a health volume in each
import os
assert CATALOG, "Type your catalog into CATALOG in the first cell, then run this notebook again."

for env, schema in SCHEMAS.items():
    spark.sql(f"CREATE SCHEMA IF NOT EXISTS `{CATALOG}`.`{schema}` COMMENT 'Automated Deployment course: {env}'")
    spark.sql(f"CREATE VOLUME IF NOT EXISTS `{CATALOG}`.`{schema}`.`{VOLUME}`")

HEALTH = {env: f"/Volumes/{CATALOG}/{schema}/{VOLUME}" for env, schema in SCHEMAS.items()}
for env, path in HEALTH.items():
    print(f"{env:6} {CATALOG}.{SCHEMAS[env]:9} -> {path}")
```

## 🩺 The health dataset

A synthetic clinic dataset, one row per patient visit. The columns are the same in every environment, so the same code runs everywhere; only the size and the privacy level differ.

| Environment | Files in `health/` | Rows | `PII` column |
|---|---|---|---|
| dev | `dev_health.csv` | 7,500 | anonymised (`anon_…`) |
| stage | `stage_health.csv` | 35,000 | synthetic names and emails |
| prod | `2026-12-01_health.csv`, `…-02`, `…-03` | 3 × 10,000 | synthetic names and emails |

Columns: `ID` (int), `PII` (string), `date` (yyyy-MM-dd), `HighCholest` (0 normal, 1 above average, 2 high), `HighBP` (0.0 / 1.0), `BMI` (double), `Age` (double, 18 to 90), `Education` (1.0 to 6.0), `income` (1 to 8). Older patients with a higher BMI have high cholesterol more often, so the reports show a real pattern.

```python run
# The generator: deterministic rows per environment, written only if the file is missing
import csv, hashlib, io, random
from datetime import date, timedelta

HEALTH_COLUMNS = ["ID", "PII", "date", "HighCholest", "HighBP", "BMI", "Age", "Education", "income"]
_FIRST = ["Anna", "Bence", "Clara", "David", "Eva", "Ferenc", "Greta", "Hugo", "Ines", "Jonas", "Kata", "Luca"]
_LAST  = ["Novak", "Kovacs", "Schmidt", "Rossi", "Garcia", "Nagy", "Muller", "Toth", "Lopez", "Weber"]

def health_rows(n, seed, first_id, days, anonymise):
    """n synthetic visits. days: list of dates to spread the visits over."""
    rnd, rows = random.Random(seed), []
    for i in range(n):
        pid = first_id + i
        age = rnd.randint(18, 90)
        bmi = round(min(48.0, max(16.0, rnd.gauss(27 + (age - 50) * 0.04, 5))), 1)
        risk = 0.08 + (age - 18) / 72 * 0.45 + max(0.0, bmi - 25) * 0.015
        r = rnd.random()
        cholest = 2 if r < risk * 0.45 else (1 if r < risk else 0)
        if anonymise:
            pii = "anon_" + hashlib.sha256(f"{seed}-{pid}".encode()).hexdigest()[:12]
        else:
            f, l = rnd.choice(_FIRST), rnd.choice(_LAST)
            pii = f"{f} {l} <{f.lower()}.{l.lower()}{pid % 997}@example.org>"
        rows.append({"ID": pid, "PII": pii, "date": rnd.choice(days).isoformat(),
                     "HighCholest": cholest, "HighBP": float(rnd.random() < 0.15 + age / 200),
                     "BMI": bmi, "Age": float(age), "Education": float(rnd.randint(1, 6)),
                     "income": rnd.randint(1, 8)})
    return rows

def write_health_csv(path, rows, overwrite=False):
    if os.path.exists(path) and not overwrite:
        return False
    buf = io.StringIO()
    out = csv.DictWriter(buf, fieldnames=HEALTH_COLUMNS, lineterminator="\n")
    out.writeheader()
    out.writerows(rows)
    with open(path, "w") as fh:
        fh.write(buf.getvalue())
    return True

def land_prod_day(day, rows=10_000, bad_rows=0):
    """Drop one more daily file into prod, as the source system would: <day>_health.csv.
    bad_rows > 0 blanks the PII and the date of that many rows (for data-quality demos)."""
    d = date.fromisoformat(day)
    first_id = 500_001 + (d - date(2026, 12, 1)).days * 10_000       # 12-01 -> 500001, 12-02 -> 510001, ...
    data = health_rows(rows, seed=f"prod-{day}", first_id=first_id, days=[d], anonymise=False)
    for k in range(bad_rows):
        data[k * (rows // max(bad_rows, 1))].update({"PII": "", "date": ""})
    path = f"{HEALTH['prod']}/{day}_health.csv"
    write_health_csv(path, data, overwrite=True)
    print(f"prod: {rows} rows ({bad_rows} bad) -> {path.rsplit('/', 1)[-1]}")
    return path

november = [date(2026, 11, 1) + timedelta(days=k) for k in range(30)]
made = []
if write_health_csv(f"{HEALTH['dev']}/dev_health.csv", health_rows(7_500, "dev", 1, november, anonymise=True)):
    made.append("dev_health.csv")
if write_health_csv(f"{HEALTH['stage']}/stage_health.csv", health_rows(35_000, "stage", 100_001, november, anonymise=False)):
    made.append("stage_health.csv")
for k, day in enumerate(["2026-12-01", "2026-12-02", "2026-12-03"]):
    path = f"{HEALTH['prod']}/{day}_health.csv"
    if write_health_csv(path, health_rows(10_000, f"prod-{day}", 500_001 + k * 10_000,
                                          [date.fromisoformat(day)], anonymise=False)):
        made.append(path.rsplit("/", 1)[-1])

print("written now:", ", ".join(made) or "nothing, the files were already there")
for env, path in HEALTH.items():
    print(f"{env:6}", sorted(f for f in os.listdir(path) if f.endswith(".csv")))
```

## 👤 You, your workspace, the SDK

The laptop lessons need the **workspace URL** and your **user name**. In a notebook the Databricks SDK needs no token: it uses the notebook's own credentials.

```python run
# Who am I, which workspace is this?
import re, json, time
from databricks.sdk import WorkspaceClient

w = WorkspaceClient()
ME = w.current_user.me().user_name
SHORT_NAME = re.sub(r"[^a-z0-9]+", "_", ME.split("@")[0].lower())   # what development mode puts in "[dev ...]"
try:
    HOST = "https://" + spark.conf.get("spark.databricks.workspaceUrl")
except Exception:
    HOST = w.config.host.rstrip("/")

print("workspace URL :", HOST, "   <- DATABRICKS_HOST on your laptop")
print("you           :", ME)
print("dev prefix    :", f"[dev {SHORT_NAME}]  (approximately: the bundle computes it from your user name)")
```

## 📦 Your catalog in every bundle

The course folder holds bundle projects (`simple_bundle/`, `simple_bundle_lab/`, and more in later lessons). Each one declares a variable `catalog` and leaves its value open, so the same files work for every learner. This cell writes your catalog into the **variable-overrides file** of each bundle, `.databricks/bundle/<target>/variable-overrides.json`, for every target the bundle has. The CLI and the workspace deploy read it; on a laptop you pass `--var="catalog=..."` instead. Lesson **040** explains where this file sits in the order of precedence.

```python run
# Write {"catalog": CATALOG} into .databricks/bundle/<target>/variable-overrides.json of every bundle here
import yaml

def _notebook_dir():
    try:
        nb = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
        return "/Workspace" + nb.rsplit("/", 1)[0]
    except Exception:
        return os.getcwd()

COURSE_DIR = _notebook_dir()

def bundle_dir(name):
    """The workspace folder of a bundle of this course, for example bundle_dir('simple_bundle')."""
    return f"{COURSE_DIR}/{name}"

def write_bundle_overrides(name, target, **values):
    """Write values into <bundle>/.databricks/bundle/<target>/variable-overrides.json (merged with what is there)."""
    folder = f"{bundle_dir(name)}/.databricks/bundle/{target}"
    os.makedirs(folder, exist_ok=True)
    path = f"{folder}/variable-overrides.json"
    current = json.load(open(path)) if os.path.exists(path) else {}
    current.update(values)
    with open(path, "w") as fh:
        json.dump(current, fh, indent=2)
    return path

BUNDLES = {}
for name in sorted(os.listdir(COURSE_DIR)):
    yml = f"{COURSE_DIR}/{name}/databricks.yml"
    if not os.path.isfile(yml):
        continue
    try:
        cfg = yaml.safe_load(open(yml)) or {}
    except Exception as e:                                   # a lab file half edited: skip it, say so
        print(f"⚠️ {name}/databricks.yml does not parse yet ({type(e).__name__}); skipped")
        continue
    targets = list((cfg.get("targets") or {}).keys()) or ["dev"]
    if "catalog" in (cfg.get("variables") or {}):
        for t in targets:
            write_bundle_overrides(name, t, catalog=CATALOG)
    BUNDLES[name] = targets
    print(f"📦 {name:22} bundle '{(cfg.get('bundle') or {}).get('name', '?')}', targets {targets} -> catalog = {CATALOG}")
if not BUNDLES:
    print("No bundle folders found next to this notebook. Install the course again.")
```

## 🔎 Helpers: what did the deploy create?

The demos deploy with the bundle, then check the result with the SDK. These helpers do the checking; `cat(path)` prints a small file.

| Function | What it shows |
|---|---|
| `show_bundle_jobs("ad_simple")` | your jobs whose name contains the text: name, id, tags, deployed by a bundle or not |
| `find_job("ad_simple")` | the id of the newest such job (or `None`) |
| `run_job(job_id, schema="ad_stage")` | runs it (optionally with job parameters), waits, prints each task |
| `show_tables("dev")` | the `ad_…` tables of one environment with their row counts |
| `show_deploy_folder("ad_simple_bundle")` | what a deploy wrote under `~/.bundle/<bundle>/<target>/` |
| `resolve_vars("simple_bundle")` | which value each variable gets, and from where (lesson 040) |

```python run
# Helpers to inspect jobs, runs, tables and the deploy folder
def _my_jobs(contains):
    out = []
    for j in w.jobs.list():
        s = j.settings
        if s and s.name and contains.lower() in s.name.lower():
            out.append(j)
    return sorted(out, key=lambda j: j.created_time or 0, reverse=True)

def show_bundle_jobs(contains):
    jobs = _my_jobs(contains)
    if not jobs:
        print(f"no job whose name contains '{contains}'")
    for j in jobs:
        s = j.settings
        dep = getattr(s, "deployment", None)
        kind = dep.kind.value if dep and dep.kind else "not a bundle"
        print(f"{s.name}\n   id {j.job_id} | created by {j.creator_user_name} | deployment: {kind} | tags {s.tags or {}}")
        print(f"   {HOST}/jobs/{j.job_id}")
    return [j.job_id for j in jobs]

def find_job(contains):
    jobs = _my_jobs(contains)
    return jobs[0].job_id if jobs else None

def run_job(job_id, **params):
    """Run a job and wait. Keyword arguments become job parameters for this run only."""
    if job_id is None:
        print("no job: deploy the bundle first")
        return None
    print(f"running job {job_id} {params or ''} ...", flush=True)
    run = w.jobs.run_now(job_id=job_id, job_parameters=params or None).result()
    print(f"{run.state.result_state.value if run.state.result_state else run.state.life_cycle_state} "
          f"| {run.run_page_url}")
    for t in sorted(run.tasks or [], key=lambda t: t.start_time or 0):
        st = t.state.result_state.value if t.state and t.state.result_state else "-"
        print(f"   {t.task_key:24} {st}")
    return run

def show_tables(env="dev", like="ad_"):
    schema = SCHEMAS[env]
    rows = spark.sql(f"SHOW TABLES IN `{CATALOG}`.`{schema}`").collect()
    names = sorted(r.tableName for r in rows if r.tableName.startswith(like))
    if not names:
        print(f"{CATALOG}.{schema}: no {like}* tables yet")
    for t in names:
        n = spark.table(f"`{CATALOG}`.`{schema}`.`{t}`").count()
        print(f"{CATALOG}.{schema}.{t:34} {n:>8,} rows")

def show_deploy_folder(bundle_name, target="dev", depth=2):
    root = f"/Workspace/Users/{ME}/.bundle/{bundle_name}/{target}"
    if not os.path.exists(root):
        print(f"{root} does not exist (not deployed, or destroyed)")
        return
    print(root + "/")
    for base, dirs, files in os.walk(root):
        level = base[len(root):].count("/")
        if level >= depth:
            dirs[:] = []
            continue
        pad = "   " * (level + 1)
        for d in sorted(dirs):
            print(f"{pad}📁 {d}/")
        for f in sorted(files):
            print(f"{pad}📄 {f}")

def cat(path):
    print(open(path).read())

def resolve_vars(bundle="simple_bundle", target="dev", env=None, cli=None):
    """A model of the CLI's variable lookup: --var, BUNDLE_VAR_, overrides file, target, default (lesson 040)."""
    cfg = yaml.safe_load(open(f"{bundle_dir(bundle)}/databricks.yml"))
    tgt = (cfg.get("targets") or {}).get(target) or {}
    ovr_path = f"{bundle_dir(bundle)}/.databricks/bundle/{target}/variable-overrides.json"
    overrides = json.load(open(ovr_path)) if os.path.exists(ovr_path) else {}
    env, cli = env or {}, cli or {}
    out = {}
    for name, decl in (cfg.get("variables") or {}).items():
        sources = [("--var", cli.get(name)), ("BUNDLE_VAR_" + name, env.get("BUNDLE_VAR_" + name)),
                   ("overrides file", overrides.get(name)),
                   (f"target {target}", (tgt.get("variables") or {}).get(name)),
                   ("default", (decl or {}).get("default"))]
        out[name] = next(((src, val) for src, val in sources if val is not None), ("❌ no value", None))
    return out

print("helpers ready: show_bundle_jobs, find_job, run_job, show_tables, show_deploy_folder, cat,")
print("               bundle_dir, write_bundle_overrides, land_prod_day, resolve_vars")
```

## ✅ Ready

Open **01 - Lesson - Ways to deploy a Databricks project** next.

| Name | Value |
|---|---|
| Schemas | `<catalog>.ad_dev`, `ad_stage`, `ad_prod` |
| Raw files | `/Volumes/<catalog>/ad_<env>/health/*.csv` |
| Settings | `CATALOG`, `SCHEMAS`, `HEALTH`, `ME`, `HOST`, `COURSE_DIR` |
| Bundles | your catalog in `.databricks/bundle/<target>/variable-overrides.json` |

To remove everything at the end: destroy every bundle you deployed (each lesson shows how), then `DROP SCHEMA <catalog>.ad_dev CASCADE` and the same for `ad_stage` and `ad_prod`.
