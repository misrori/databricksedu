---
title: "Demo: the Databricks REST API from Python"
summary: Learn what an HTTP request is made of, then drive your workspace with requests and a bearer token. Read your user and tables, create a quality-check job with the Jobs API 2.2, run it idempotently, poll it, read a failure and page through results.
icon: 📡
level: Intermediate
minutes: 22
group: Automate the workspace
kind: demo
tags: [REST API, HTTP, requests, Jobs API, Bearer token, Idempotency]
---
# Demo: the Databricks REST API from Python

> Every button in the workspace, every CLI command and every SDK call ends up as an **HTTP request** to the REST API. Once you can send one yourself, automation stops being magic: a deploy script, a CI step or a nightly report is just a few requests.

**The one idea to remember:** a REST call is **method + URL + headers + JSON body**, answered by a **status code + JSON body**. The `Authorization: Bearer <token>` header says who you are; the status code says whether it worked.

## 📨 Anatomy of a request

```viz code
title: one request, one response
lang: text
---
POST /api/2.2/jobs/run-now HTTP/1.1
Host: adb-1234567890123456.7.azuredatabricks.net
Authorization: Bearer dapi7f3c...
Content-Type: application/json

{"job_id": 815, "job_parameters": {"table": "fact_orders"}}

HTTP/1.1 200 OK
{"run_id": 5551001, "number_in_job": 7}
---
1 | method and path | POST changes something, GET only reads. The path is `/api/<version>/<service>/<operation>`.
2 | host | Your workspace URL. Every workspace has its own.
3 | token | Who is calling: a personal access token (`dapi…`) or an OAuth access token.
6 | body | JSON with the arguments. GET requests put arguments in the URL instead (`?run_id=…`).
8-9 | response | A status code and a JSON body. Here: the id of the run that just started.
```

```docs
Databricks REST API reference | https://docs.databricks.com/api/workspace/
```

## 🚦 Status codes you will meet

| Code | Meaning | Typical `error_code` |
|---|---|---|
| 200 | it worked | (none) |
| 400 | your request is wrong | `INVALID_PARAMETER_VALUE`, `MALFORMED_REQUEST` |
| 401 / 403 | no valid token / not allowed | `UNAUTHENTICATED`, `PERMISSION_DENIED` |
| 404 | no such object or endpoint | `RESOURCE_DOES_NOT_EXIST`, `ENDPOINT_NOT_FOUND` |
| 429 | too many requests: wait and retry | `REQUEST_LIMIT_EXCEEDED` |
| 5xx | server problem: retry later | `TEMPORARILY_UNAVAILABLE` |

```docs
Error handling in Databricks | https://docs.databricks.com/aws/en/error-messages/
Resource and rate limits | https://docs.databricks.com/aws/en/resources/limits
```

## 🎮 Send requests to a toy workspace

Try it without risk first: a fake workspace answers. Send without a token, with an expired one, with a broken body. Start a run and poll it until it is TERMINATED.

```sim devops-storyboard#http
title: Send a REST request
height: 700
caption: Pick an endpoint, change the token, edit the body, send. Watch the status code and the run state.
```

## 🔑 Host and token in a notebook

Inside a notebook you are already signed in. The SDK's config gives the workspace URL and a short-lived token as a ready-made header. Never print a token, and never put one in code or Git.

```python run
# Host, Authorization header, and a tiny helper around requests
import os, json, time, requests
from databricks.sdk import WorkspaceClient

w = WorkspaceClient()
HOST = w.config.host.rstrip("/")
HEADERS = w.config.authenticate()          # {"Authorization": "Bearer ..."}

def api(method, path, **kwargs):
    """Send one request, print the error body if it failed, return the JSON."""
    r = requests.request(method, HOST + path, headers=HEADERS, timeout=60, **kwargs)
    if not r.ok:
        print(r.status_code, r.text[:300])
    r.raise_for_status()
    return r.json()

print(HOST, "| headers:", list(HEADERS))
```

Outside a notebook (a laptop, a CI runner) the token comes from somewhere else: a PAT or an OAuth flow. That is the next lesson.

```docs
Authorize access to Databricks | https://docs.databricks.com/aws/en/dev-tools/auth/
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## 👤 First GETs: who am I, what is in my schema?

```python run
# GET with no body; arguments go in the URL (params=...)
me = api("GET", "/api/2.0/preview/scim/v2/Me")
print("I am", me["userName"])

tables = api("GET", "/api/2.1/unity-catalog/tables",
             params={"catalog_name": CATALOG, "schema_name": SCHEMA, "max_results": 50})
for t in tables.get("tables", []):
    print(f"  {t['full_name']:55} {t['table_type']}")
```

`requests` builds `?catalog_name=…&schema_name=…` for you and URL-encodes the values.

```docs
Get current user (SCIM Me) | https://docs.databricks.com/api/scim/v1/me
List tables | https://docs.databricks.com/api/uc-tables/v1/list-tables
```

## ❌ Errors are answers too

A wrong id and a missing token, on purpose. Read the status code and the `error_code`, not only the message.

```python run
# A run that does not exist, and a request without Authorization
r = requests.get(HOST + "/api/2.2/jobs/runs/get", headers=HEADERS, params={"run_id": 1}, timeout=60)
print(r.status_code, r.json().get("error_code"), "-", r.json().get("message"))

r = requests.get(HOST + "/api/2.0/preview/scim/v2/Me", timeout=60)
print(r.status_code, r.text[:150])
```

Expected: a 400 or 404 for the run, and a 401 (or 403) without a token.

```docs
Error handling in Databricks | https://docs.databricks.com/aws/en/error-messages/
```

## 🛠️ Create a job with the Jobs API 2.2

One notebook task: the project's `run_quality_checks`, with three job parameters. No compute block, so it runs on serverless. We delete jobs with the same name first, so the cell can be re-run.

```python run
# POST /api/2.2/jobs/create
user = me["userName"].split("@")[0].replace(".", "_").replace("-", "_")
JOB_NAME = f"dbxedu_dv_{user}_quality_checks"
NOTEBOOK = os.path.join(os.getcwd(), "retail_project", "src", "notebooks", "run_quality_checks").removeprefix("/Workspace")

for old in api("GET", "/api/2.2/jobs/list", params={"name": JOB_NAME}).get("jobs", []):
    api("POST", "/api/2.2/jobs/delete", json={"job_id": old["job_id"]})

job = {
    "name": JOB_NAME,
    "max_concurrent_runs": 1,
    "performance_target": "PERFORMANCE_OPTIMIZED",
    "parameters": [{"name": "catalog", "default": CATALOG},
                   {"name": "schema", "default": SCHEMA},
                   {"name": "table", "default": "fact_orders"}],
    "tasks": [{"task_key": "quality_checks", "notebook_task": {"notebook_path": NOTEBOOK}}],
}
job_id = api("POST", "/api/2.2/jobs/create", json=job)["job_id"]
print("job_id", job_id, "→", f"{HOST}/jobs/{job_id}")
```

```docs
Jobs API: create | https://docs.databricks.com/api/jobs/v2/create-job
```

## ▶️ Run it, idempotently

A script that retries after a network error could start the job twice. An **`idempotency_token`** prevents that: the same token returns the **same run** instead of a new one.

```python run
# POST /api/2.2/jobs/run-now, sent twice with the same token
token = f"dv-{job_id}-{int(time.time()) // 600}"        # one token per job per 10 minutes
body = {"job_id": job_id, "job_parameters": {"table": "fact_orders"}, "idempotency_token": token}
first = api("POST", "/api/2.2/jobs/run-now", json=body)
again = api("POST", "/api/2.2/jobs/run-now", json=body)
run_id = first["run_id"]
print(first["run_id"], again["run_id"], "→ same run" if first["run_id"] == again["run_id"] else "→ two runs!")
```

```docs
Jobs API: run-now | https://docs.databricks.com/api/jobs/v2/run-now
```

## ⏳ Poll until it ends

`run-now` returns at once. To know the result, ask `runs/get` until the life cycle state is final. One to three minutes.

```python run
# GET /api/2.2/jobs/runs/get every 10 seconds
def wait(run_id, every=10, max_minutes=20):
    for _ in range(max_minutes * 60 // every):
        run = api("GET", "/api/2.2/jobs/runs/get", params={"run_id": run_id})
        s = run["state"]
        print(time.strftime("%H:%M:%S"), s["life_cycle_state"], s.get("result_state", ""))
        if s["life_cycle_state"] in ("TERMINATED", "SKIPPED", "INTERNAL_ERROR"):
            return run
        time.sleep(every)
    raise TimeoutError(f"run {run_id} still running")

run = wait(run_id)
print(run["run_page_url"])
```

`PENDING` → `RUNNING` → `TERMINATED` with `result_state` `SUCCESS`: all seven checks passed on `fact_orders`.

```docs
Jobs API: runs/get | https://docs.databricks.com/api/jobs/v2/get-run
```

## 💥 A run that fails, and why

Write the uncleaned dirty rows to `dv_orders_dirty`, run the job on that table with a different parameter, and read the error of the **task** run with `runs/get-output`.

```python run
# Fail the checks on purpose, then read the task's error
import sys
sys.path.insert(0, os.path.join(os.getcwd(), "retail_project", "src"))
from retail_etl import transforms
(spark.read.option("header", True).csv(DA.path("raw", "orders_dirty.csv"))
      .transform(transforms.parse_raw_orders).write.mode("overwrite").saveAsTable("dv_orders_dirty"))

bad = wait(api("POST", "/api/2.2/jobs/run-now",
               json={"job_id": job_id, "job_parameters": {"table": "dv_orders_dirty"}})["run_id"])
task_run_id = bad["tasks"][0]["run_id"]
out = api("GET", "/api/2.2/jobs/runs/get-output", params={"run_id": task_run_id})
print(bad["state"].get("result_state"), "|", (out.get("error") or "")[:300])
```

Expected: `FAILED` and `AssertionError: 4 of 7 checks failed: unique(order_id), …`. The same message you saw in the integration test lesson, now from a job run.

```docs
Jobs API: runs/get-output | https://docs.databricks.com/api/jobs/v2/get-run-output
```

## 📚 Lists come in pages

List endpoints return one page and a `next_page_token` while there is more. Loop until it is gone.

```python run
# Page through the runs of our job, 1 per page to see the paging
def paged(path, key, params):
    params = dict(params)
    while True:
        page = api("GET", path, params=params)
        yield from page.get(key, [])
        if not page.get("next_page_token"):
            return
        params["page_token"] = page["next_page_token"]

for r in paged("/api/2.2/jobs/runs/list", "runs", {"job_id": job_id, "limit": 1}):
    print(r["run_id"], r["state"].get("result_state"), r.get("job_parameters"))
```

> 🎯 **Exam tip:** `run-now` returns a `run_id` **immediately**; it does not wait. A script that needs the result polls `runs/get` (or uses the CLI or SDK, which poll for you). And `runs/get-output` takes the run id of a **task**, not of the whole multi-task job run.

```docs
Jobs API: runs/list | https://docs.databricks.com/api/jobs/v2/list-runs
```

## 🔁 Be polite: retries

Under load the API answers `429` (and sometimes `503`). Wait and retry; honour the `Retry-After` header. Display only:

```python
def call_with_retry(method, url, tries=5, **kw):
    for attempt in range(tries):
        r = requests.request(method, url, **kw)
        if r.status_code not in (429, 503):
            return r
        time.sleep(float(r.headers.get("Retry-After", 2 ** attempt)))
    return r
```

Retrying a POST is only safe if it is idempotent. That is what the token above is for.

```docs
Resource and rate limits | https://docs.databricks.com/aws/en/resources/limits
```

## ➡️ The same calls, three ways

You wrote every request by hand. The next lesson does the same work with less code, and from outside the workspace:

| Task | requests | SDK / CLI (next lesson) |
|---|---|---|
| Start a run | `POST /api/2.2/jobs/run-now` | `w.jobs.run_now(job_id=…)` / `databricks jobs run-now` |
| Wait for it | a polling loop | `.result()` / the CLI waits by default |
| Who am I | `GET …/scim/v2/Me` | `w.current_user.me()` / `databricks current-user me` |
| Token | `w.config.authenticate()` here | PAT, OAuth U2M, OAuth M2M |

```docs
Databricks CLI | https://docs.databricks.com/aws/en/dev-tools/cli/
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
Databricks REST API reference | https://docs.databricks.com/api/workspace/
```


## 🧹 Clean up

The job has no schedule, so it costs nothing while it waits, but the next lessons build their own. Delete it with one more request.

```python run
# POST /api/2.2/jobs/delete for every job with our name
for old in api("GET", "/api/2.2/jobs/list", params={"name": JOB_NAME}).get("jobs", []):
    api("POST", "/api/2.2/jobs/delete", json={"job_id": old["job_id"]})
    print("deleted job", old["job_id"])
# spark.sql("DROP TABLE IF EXISTS dv_orders_dirty")
```

```docs
Jobs API: delete | https://docs.databricks.com/api/jobs/v2/delete-job
```

## 🧭 Cheat sheet

| Goal | Request |
|---|---|
| Who am I | `GET /api/2.0/preview/scim/v2/Me` |
| Tables of a schema | `GET /api/2.1/unity-catalog/tables?catalog_name=…&schema_name=…` |
| Create / delete a job | `POST /api/2.2/jobs/create`, `POST /api/2.2/jobs/delete` |
| Find a job by name | `GET /api/2.2/jobs/list?name=…` |
| Start a run (safely) | `POST /api/2.2/jobs/run-now` with `idempotency_token` |
| State of a run | `GET /api/2.2/jobs/runs/get?run_id=…` |
| Error of a task | `GET /api/2.2/jobs/runs/get-output?run_id=<task run id>` |
