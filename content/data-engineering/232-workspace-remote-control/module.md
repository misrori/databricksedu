---
title: "Control your workspace remotely: REST, the CLI and the SDK from VS Code"
summary: Drive a Databricks workspace from your laptop. Export a host and a token, then list jobs, start one by id and list catalogs as a table with curl, with the Databricks CLI and with the Python SDK. Create a job and run SQL on a warehouse with the SDK, and see why the CLI and the SDK are wrappers around the same REST API.
icon: 🎛️
level: Intermediate
minutes: 25
group: Orchestration and DevOps
tags: [REST API, Databricks CLI, Databricks SDK, VS Code, Authentication, Statement Execution API]
---
# Control your workspace remotely: REST, the CLI and the SDK from VS Code

> You do not need the browser to run a workspace. A terminal in Visual Studio Code, a URL and a token are enough to list jobs, start runs, read the catalog and run SQL. This module gives you three complete scripts to copy (curl, CLI, Python SDK) and explains what each tool does under the hood.

**The one idea to remember:** the UI, curl, the CLI, the SDK and bundles all send the **same REST requests**. The CLI and the SDK are wrappers: they add authentication, paging, waiting and retries, but the request on the wire is the same.

> Use it on its own: copy the scripts from this page, or install the notebooks into your workspace with `databricksedu.save("workspace-remote-control")` (they land in `/Workspace/Users/<you>/databricksedu/`). The notebook cells only read; they need no catalog or schema of their own.

## 🎛️ Everything is a REST call

When you click **Run now**, the browser sends `POST /api/2.2/jobs/run-now`. Every other tool sends that same request. The only differences are how much work the tool does for you.

```viz layers
{"layers": [
  {"icon": "🖱️", "title": "Workspace UI", "sub": "a web page that calls the API", "color": "gray"},
  {"icon": "📦", "title": "Declarative Automation Bundles", "sub": "YAML → many API calls on deploy", "color": "purple", "items": ["databricks bundle deploy"]},
  {"icon": "⌨️", "title": "Databricks CLI", "sub": "a Go program: one command = one or more calls", "color": "blue", "items": ["databricks jobs run-now 815"]},
  {"icon": "🐍", "title": "Python SDK", "sub": "typed Python objects around the calls", "color": "teal", "items": ["w.jobs.run_now(job_id=815)"]},
  {"icon": "📨", "title": "curl / requests", "sub": "you write the HTTP yourself", "color": "amber", "items": ["POST /api/2.2/jobs/run-now"]},
  {"icon": "🏢", "title": "REST API of the workspace", "sub": "https://<workspace>/api/...", "color": "navy", "items": ["Jobs 2.2", "Unity Catalog 2.1", "SQL Statements 2.0"]}
]}
```

The DevOps Engineering course sent these requests from Python inside a notebook. Here you send them from **outside**, the way a laptop, a CI runner or a scheduler does.

```sim workspace-api-storyboard#layers
title: Five tools, one API
height: 640
caption: Pick a tool and an action. Watch every tool turn into the same HTTP request.
```

```docs
Databricks REST API reference | https://docs.databricks.com/api/workspace/
Developer tools overview | https://docs.databricks.com/aws/en/dev-tools/
```

## 💻 Install the CLI in the VS Code terminal

Open VS Code, then **Terminal → New Terminal**. Install the CLI once; it is a single program, not a Python package (the old `pip install databricks-cli` is a different, retired tool).

```bash
# macOS (Homebrew)
brew tap databricks/tap
brew trust databricks/tap          # needed from Homebrew 6; or: brew install databricks/tap/databricks
brew install databricks

# Linux or macOS without Homebrew
curl -fsSL https://raw.githubusercontent.com/databricks/setup-cli/main/install.sh | sh

# Windows (PowerShell or Command Prompt), then open a new terminal
winget install Databricks.DatabricksCLI

# Check it, on every system
databricks version
```

You also need `jq` for the curl script (`brew install jq`, `sudo apt install jq`, `winget install jqlang.jq`) and Python 3.10+ with `pip install databricks-sdk pandas` for the SDK script.

```docs
Install the Databricks CLI | https://docs.databricks.com/aws/en/dev-tools/cli/install
Databricks CLI | https://docs.databricks.com/aws/en/dev-tools/cli/
```

## 🔑 A URL and a token

- **Host**: the address in your browser, up to the first `/`: `https://dbc-a1b2c3d4-e5f6.cloud.databricks.com` (AWS), `https://adb-1234567890123456.7.azuredatabricks.net` (Azure).
- **Token**: your user name → **Settings → Developer → Access tokens: Manage → Generate new token**. Give it a short lifetime, and API scopes that cover what the scripts call (jobs, Unity Catalog, SQL).

⚠️ A token is a password. Do not paste it into a file you commit, do not share a screen with it, and **revoke it** when the lab is over. For daily work prefer `databricks auth login --host <url>`: an OAuth browser login that stores no long-lived secret. The scripts below then work if you delete the two `export` lines.

```docs
Personal access tokens | https://docs.databricks.com/aws/en/dev-tools/auth/pat
OAuth user-to-machine (U2M) | https://docs.databricks.com/aws/en/dev-tools/auth/oauth-u2m
Get workspace URL and IDs | https://docs.databricks.com/aws/en/workspace/workspace-details
```

## 📋 Copy: curl script

In VS Code: **File → New File**, paste, save as `remote_control.sh`, replace the two placeholders, then run `bash remote_control.sh` (only reads) or `bash remote_control.sh <job id>` (also starts that job and waits).

```bash
#!/usr/bin/env bash
# remote_control.sh: drive a Databricks workspace with curl and jq.
# 1. Paste your workspace URL and your token into the two lines below.
# 2. Run it:  bash remote_control.sh             (who am I, jobs, catalogs)
#             bash remote_control.sh 123456789   (the same, and start job 123456789 and wait)

export DATABRICKS_HOST="https://<your-workspace-url>"
export DATABRICKS_TOKEN="<paste your token>"

HOST="${DATABRICKS_HOST%/}"                       # no trailing slash
AUTH="Authorization: Bearer ${DATABRICKS_TOKEN}"
JOB_ID="${1:-}"                                   # optional: the job to start

echo "== Who am I"
curl -sS -H "$AUTH" "$HOST/api/2.0/preview/scim/v2/Me" | jq -r '.userName // .'

echo; echo "== Jobs (first 25)"
curl -sS -H "$AUTH" "$HOST/api/2.2/jobs/list?limit=25" \
  | jq -r '["JOB_ID", "NAME", "CREATOR"],
           (.jobs[]? | [.job_id, .settings.name, (.creator_user_name // "-")]) | @tsv' \
  | column -t -s $'\t'

if [ -n "$JOB_ID" ]; then
  echo; echo "== Start job $JOB_ID"
  RESP=$(curl -sS -X POST -H "$AUTH" -H "Content-Type: application/json" \
         -d "{\"job_id\": $JOB_ID}" "$HOST/api/2.2/jobs/run-now")
  printf '%s\n' "$RESP" | jq .
  RUN_ID=$(printf '%s' "$RESP" | jq -r '.run_id // empty')

  if [ -n "$RUN_ID" ]; then
    echo; echo "== Wait for run $RUN_ID"
    while true; do
      STATE=$(curl -sS -H "$AUTH" "$HOST/api/2.2/jobs/runs/get?run_id=$RUN_ID" \
              | jq -r '"\(.state.life_cycle_state) \(.state.result_state // "")"')
      echo "$(date +%H:%M:%S)  $STATE"
      case "$STATE" in TERMINATED*|SKIPPED*|INTERNAL_ERROR*) break ;; esac
      sleep 10
    done
  fi
fi

echo; echo "== Catalogs"
{
  printf 'CATALOG\tTYPE\tOWNER\n'
  PAGE=""
  while true; do
    ARGS=(--data-urlencode "max_results=0")                   # 0 = let the server pick the page size
    [ -n "$PAGE" ] && ARGS+=(--data-urlencode "page_token=$PAGE")
    RESP=$(curl -sS -G -H "$AUTH" "${ARGS[@]}" "$HOST/api/2.1/unity-catalog/catalogs")
    printf '%s' "$RESP" | jq -r '.catalogs[]? | [.name, (.catalog_type // "-"), (.owner // "-")] | @tsv'
    PAGE=$(printf '%s' "$RESP" | jq -r '.next_page_token // empty')
    [ -z "$PAGE" ] && break
  done
} | column -t -s $'\t'
```

The run-now request is a **POST with a JSON body**; every read is a **GET**. `jq` turns the JSON into tab-separated rows and `column -t` lines them up. The catalogs loop follows `next_page_token` until the server stops sending one.

> Pasting the lines straight into a **zsh** terminal (the macOS default) instead? Run `setopt interactivecomments` first, or zsh treats the `#` comments as commands.

```sim workspace-api-storyboard#request
title: Build a request
height: 680
caption: Pick a method and a path, set the header and the body, send it to a toy workspace. Then break the token and read the 401.
```

```docs
Jobs API: list | https://docs.databricks.com/api/workspace/jobs/list
Jobs API: run now | https://docs.databricks.com/api/workspace/jobs/runnow
Unity Catalog: list catalogs | https://docs.databricks.com/api/workspace/catalogs/list
```

## 🪟 Copy: the same in Windows PowerShell

`Invoke-RestMethod` parses the JSON for you, and `Format-Table` prints the table. Save as `remote_control.ps1`, edit the placeholders, run `.\remote_control.ps1`.

```powershell
$env:DATABRICKS_HOST  = "https://<your-workspace-url>"
$env:DATABRICKS_TOKEN = "<paste your token>"
$JobId = ""                                   # optional: a job id to start, e.g. "123456789"

$base = $env:DATABRICKS_HOST.TrimEnd("/")
$h    = @{ Authorization = "Bearer $env:DATABRICKS_TOKEN" }

(Invoke-RestMethod -Uri "$base/api/2.0/preview/scim/v2/Me" -Headers $h).userName

(Invoke-RestMethod -Uri "$base/api/2.2/jobs/list?limit=25" -Headers $h).jobs |
  Select-Object job_id, @{n = "name"; e = { $_.settings.name }}, creator_user_name | Format-Table

if ($JobId) {
  $body = @{ job_id = [long]$JobId } | ConvertTo-Json
  $run  = Invoke-RestMethod -Method Post -Uri "$base/api/2.2/jobs/run-now" -Headers $h `
            -ContentType "application/json" -Body $body
  do {
    Start-Sleep -Seconds 10
    $state = (Invoke-RestMethod -Uri "$base/api/2.2/jobs/runs/get?run_id=$($run.run_id)" -Headers $h).state
    "{0}  {1} {2}" -f (Get-Date -Format HH:mm:ss), $state.life_cycle_state, $state.result_state
  } until ($state.life_cycle_state -in "TERMINATED", "SKIPPED", "INTERNAL_ERROR")
}

(Invoke-RestMethod -Uri "$base/api/2.1/unity-catalog/catalogs?max_results=0" -Headers $h).catalogs |
  Select-Object name, catalog_type, owner | Format-Table      # first page; loop on next_page_token for more
```

If PowerShell refuses to run scripts, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or paste the lines into the terminal.

```docs
Auth environment variables | https://docs.databricks.com/aws/en/dev-tools/auth/env-vars
```

## 📋 Copy: CLI script

The same tasks with the CLI. No URLs, no headers, no paging loop. Save as `remote_control_cli.sh`, edit the placeholders, run `bash remote_control_cli.sh [job id]`.

```bash
#!/usr/bin/env bash
# remote_control_cli.sh: the same tasks with the Databricks CLI.
# 1. Paste your workspace URL and your token into the two lines below.
# 2. Run it:  bash remote_control_cli.sh   or   bash remote_control_cli.sh 123456789

export DATABRICKS_HOST="https://<your-workspace-url>"
export DATABRICKS_TOKEN="<paste your token>"
JOB_ID="${1:-}"                                     # optional: the job to start

databricks version
databricks auth describe                            # who am I, and where each setting came from

echo; echo "== Who am I"
databricks current-user me -o json | jq -r '.userName'

echo; echo "== Jobs (first 25, as a table)"
databricks jobs list --limit 25                     # the CLI reads every page for you

echo; echo "== Jobs as JSON, shaped with jq"
databricks jobs list --limit 25 -o json \
  | jq -r '.[] | [.job_id, .settings.name] | @tsv' | column -t -s $'\t'

if [ -n "$JOB_ID" ]; then
  echo; echo "== Start job $JOB_ID and wait for it (default timeout 20 minutes)"
  databricks jobs run-now "$JOB_ID" -o json \
    | jq '{run_id, result: .state.result_state, url: .run_page_url}'
  # databricks jobs run-now "$JOB_ID" --no-wait     # returns the run_id at once
fi

echo; echo "== Catalogs (table, then JSON shaped with jq)"
databricks catalogs list
databricks catalogs list -o json \
  | jq -r '.[] | [.name, (.catalog_type // "-"), (.owner // "-")] | @tsv' | column -t -s $'\t'

echo; echo "== Any endpoint, raw: the api command"
databricks api get /api/2.1/unity-catalog/catalogs | jq -r '.catalogs[].name'

echo; echo "== What the CLI really sends"
databricks catalogs list --debug 2>&1 | grep -E '^[0-9:]+ Debug: (GET|POST)|^< HTTP'
```

Useful flags on every command: `-o json` (JSON instead of a table), `-p <profile>` (a profile from `~/.databrickscfg`), `--debug` (print the HTTP traffic). `jobs run-now` **waits** until the run ends; `--no-wait` returns the `run_id` at once, `--timeout 45m` waits longer.

```docs
jobs command group | https://docs.databricks.com/aws/en/dev-tools/cli/reference/jobs-commands
catalogs command group | https://docs.databricks.com/aws/en/dev-tools/cli/reference/catalogs-commands
api command group | https://docs.databricks.com/aws/en/dev-tools/cli/reference/api-commands
```

## 🔍 The CLI is a wrapper: what `--debug` prints

`databricks jobs run-now 815 --no-wait --debug` shows exactly what happens: the CLI finds your credentials, sends **one POST**, and prints the JSON answer. Lines with `>` are the request body, lines with `<` the response. The token is never printed.

```viz code
title: databricks jobs run-now 815 --no-wait --debug
lang: text
---
10:30:24 Info: start pid=29633 version=<cli version> args="databricks, jobs, run-now, 815, --no-wait, --debug"
10:30:24 Debug: POST /api/2.2/jobs/run-now
> {
>   "job_id": 815
> }
< HTTP/2.0 200 OK
< {
<   "number_in_job": 7,
<   "run_id": 5551001
< } pid=29633 sdk=true
{
  "number_in_job": 7,
  "run_id": 5551001
}
---
1 | start | The CLI version and the arguments it parsed. Auth was resolved from `DATABRICKS_HOST` / `DATABRICKS_TOKEN` (or a profile).
2 | the request | Method and path: the same `POST /api/2.2/jobs/run-now` the curl script sends.
3-5 | body | The CLI built the JSON body from the positional argument `815`.
6-10 | response | Status and JSON from the workspace. `sdk=true`: the HTTP part is the Databricks SDK for Go inside the CLI.
11-14 | output | What you normally see. Without `--no-wait` the CLI would now poll `GET /api/2.2/jobs/runs/get` until the run ends.
```

So the CLI adds three things: it **finds credentials**, it **reads every page** of a list for you (`jobs list` follows `next_page_token`), and it **waits** for long operations. When a command is missing, `databricks api get|post <path>` sends any request with the same authentication, but only one page.

```sim workspace-api-storyboard#cliwrap
title: Inside a CLI command
height: 660
caption: Run a CLI command with --debug. See the HTTP request, the JSON answer and the table the CLI prints from it.
```

```docs
Databricks CLI commands | https://docs.databricks.com/aws/en/dev-tools/cli/commands
Databricks CLI on GitHub | https://github.com/databricks/cli
```

## 📋 Copy: SDK script

The same tasks in Python, plus two the shell scripts do not do: **create a job** (find it by name, update it or create it, so the script can run again) and **run a SQL statement** on a SQL warehouse. Save as `remote_control.py`, edit the two placeholders, then `python remote_control.py`, `python remote_control.py <job id>` or `python remote_control.py --create`.

```python
"""remote_control.py: drive a Databricks workspace with the Python SDK.

pip install databricks-sdk pandas
1. Paste your workspace URL and your token below (or delete the two lines and use a profile).
2. python remote_control.py            -> who am I, jobs, catalogs, warehouses, one SQL statement
   python remote_control.py 123456789  -> the same, and start job 123456789 and wait for it
   python remote_control.py --create   -> the same, and create (or update) a small demo job, then run it
"""
import os
import sys
import time
from datetime import timedelta

import pandas as pd
from databricks.sdk import WorkspaceClient
from databricks.sdk.service import jobs, sql, workspace

os.environ["DATABRICKS_HOST"] = "https://<your-workspace-url>"
os.environ["DATABRICKS_TOKEN"] = "<paste your token>"

w = WorkspaceClient()                      # reads DATABRICKS_HOST / DATABRICKS_TOKEN (or a profile)
me = w.current_user.me()
print("I am", me.user_name, "on", w.config.host, "| auth:", w.config.auth_type)

# --- 1. List jobs: the iterator asks for the next page by itself -------------------
rows = [{"job_id": j.job_id, "name": j.settings.name, "creator": j.creator_user_name}
        for _, j in zip(range(25), w.jobs.list())]
print("\nJobs (first 25)\n", pd.DataFrame(rows).to_string(index=False) if rows else "(none)")

# --- 2. Start a job by id and wait for it ------------------------------------------
def run_and_wait(job_id: int) -> jobs.Run:
    waiter = w.jobs.run_now(job_id=job_id)             # POST /api/2.2/jobs/run-now, returns at once
    print(f"\nStarted run {waiter.run_id} of job {job_id}, waiting ...")
    run = waiter.result(timeout=timedelta(minutes=30),  # polls GET /api/2.2/jobs/runs/get
                        callback=lambda r: print("  ", r.state.life_cycle_state.value))
    print("Result:", run.state.result_state.value if run.state.result_state else run.state.life_cycle_state.value,
          "|", run.run_page_url)
    return run

if len(sys.argv) > 1 and sys.argv[1].isdigit():
    run_and_wait(int(sys.argv[1]))

# --- 3. List catalogs as a table -----------------------------------------------------
catalogs = pd.DataFrame([{"catalog": c.name,
                          "type": c.catalog_type.value if c.catalog_type else None,
                          "owner": c.owner,
                          "comment": c.comment} for c in w.catalogs.list()])
print("\nCatalogs\n", catalogs.to_string(index=False))

# --- 4. Create a job idempotently: find it by name, update it or create it ---------
if "--create" in sys.argv:
    user = me.user_name
    folder = f"/Users/{user}/dbxedu_remote_control"
    notebook = f"{folder}/hello"
    w.workspace.mkdirs(folder)
    w.workspace.upload(notebook,
                       b"# Databricks notebook source\nprint('Hello from a job created with the SDK')\n",
                       format=workspace.ImportFormat.SOURCE, language=workspace.Language.PYTHON,
                       overwrite=True)

    job_name = f"dbxedu_rc_{user.split('@')[0]}_hello"
    settings = jobs.JobSettings(
        name=job_name,
        max_concurrent_runs=1,
        tags={"created_by": "remote_control.py"},
        tasks=[jobs.Task(task_key="hello",
                         notebook_task=jobs.NotebookTask(notebook_path=notebook))],  # no cluster: serverless
    )
    existing = list(w.jobs.list(name=job_name))
    if existing:
        job_id = existing[0].job_id
        w.jobs.reset(job_id=job_id, new_settings=settings)      # replace all settings
        print(f"\nUpdated job {job_id}: {job_name}")
    else:
        job_id = w.jobs.create(**settings.as_shallow_dict()).job_id
        print(f"\nCreated job {job_id}: {job_name}")
    run_and_wait(job_id)
    # Clean up when you are done:  w.jobs.delete(job_id=job_id); w.workspace.delete(folder, recursive=True)

# --- 5. Run a SQL statement on a SQL warehouse (Statement Execution API) -----------
warehouses = list(w.warehouses.list())
print("\nSQL warehouses:", [(wh.name, wh.state.value if wh.state else None) for wh in warehouses])
if warehouses:
    wh = next((x for x in warehouses if x.state == sql.State.RUNNING), warehouses[0])   # prefer a running one
    resp = w.statement_execution.execute_statement(
        warehouse_id=wh.id,
        statement="SELECT current_user() AS who, current_catalog() AS catalog, now() AS at",
        wait_timeout="30s",                  # wait up to 30 s for the answer (0 or 5-50 s)
    )
    while resp.status.state in (sql.StatementState.PENDING, sql.StatementState.RUNNING):
        time.sleep(2)                         # a stopped warehouse needs time to start
        resp = w.statement_execution.get_statement(resp.statement_id)
    if resp.status.state != sql.StatementState.SUCCEEDED:
        sys.exit(f"Statement {resp.status.state.value}: {resp.status.error.message if resp.status.error else ''}")
    columns = [c.name for c in resp.manifest.schema.columns]
    print(f"\nSQL on '{wh.name}'\n", pd.DataFrame(resp.result.data_array or [], columns=columns).to_string(index=False))
```

The demo job has a notebook task and no cluster settings, so it runs on **serverless jobs compute** (your workspace must have it enabled). `jobs.reset` replaces all settings of an existing job; `jobs.update` would change only the fields you send. Clean up with the commented line at the end of step 4.

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
databricks-sdk-py on GitHub | https://github.com/databricks/databricks-sdk-py
Jobs API: create | https://docs.databricks.com/api/workspace/jobs/create
```

## 🐍 How the SDK works

`WorkspaceClient()` builds a **config** once (host and credentials). Each method takes typed arguments, sends one HTTP request and turns the JSON into **dataclasses** (`BaseJob`, `CatalogInfo`, `Run`), so your editor completes `j.settings.name` for you.

```viz flow
{"title": "One SDK call, from Python to HTTP and back",
 "nodes": [{"icon": "⚙️", "title": "Config", "sub": "host + credentials", "color": "navy"},
           {"icon": "🧱", "title": "Typed request", "sub": "jobs.JobSettings(...)", "color": "teal"},
           {"icon": "📨", "title": "HTTP + retries", "sub": "429 / 503 → wait, retry", "color": "blue"},
           {"icon": "📄", "title": "Typed response", "sub": "dataclasses, enums", "color": "green"},
           {"icon": "⏳", "title": "Iterator / Wait", "sub": "pages and polling", "color": "amber"}],
 "edges": ["as_dict()", "send", "from_dict()", "more?"],
 "steps": [
  {"label": "Config", "focus": [0], "note": "Arguments in code, then `DATABRICKS_*` environment variables, then a `~/.databrickscfg` profile. In a notebook: the notebook's own identity, no token."},
  {"label": "Request", "focus": [1], "note": "Keyword arguments and classes from `databricks.sdk.service.jobs`, `.sql`, `.catalog` are turned into the JSON body or the query string."},
  {"label": "Retries", "focus": [2], "note": "On `429 Too Many Requests` or `503` the SDK waits (honouring `Retry-After`) and tries again, for up to 5 minutes by default (`retry_timeout_seconds`)."},
  {"label": "Response", "focus": [3], "note": "JSON becomes objects: `run.state.life_cycle_state` is an enum, not a string. An HTTP error becomes a Python exception such as `NotFound` or `PermissionDenied`."},
  {"label": "Paging", "focus": [4], "note": "`w.jobs.list()` is a generator: it asks for the next page only when your loop needs more rows."},
  {"label": "Waiting", "focus": [4], "note": "`run_now()` returns a `Wait` at once. `.result()` polls `runs/get` until TERMINATED or SKIPPED (default 20 minutes). It does not raise when the run FAILED: check `result_state`."}
 ]}
```

The paging is plain code inside the SDK. This is `w.catalogs.list()`, slightly shortened:

```viz code
title: databricks/sdk/service/catalog.py (CatalogsAPI.list)
lang: python
---
if "max_results" not in query:
    query["max_results"] = 0
while True:
    json = self._api.do("GET", "/api/2.1/unity-catalog/catalogs", query=query, headers=headers)
    if "catalogs" in json:
        for v in json["catalogs"]:
            yield CatalogInfo.from_dict(v)
    if "next_page_token" not in json or not json["next_page_token"]:
        return
    query["page_token"] = json["next_page_token"]
---
1-2 | page size | `max_results=0` asks for the paginated API and lets the server pick the page size.
4 | one request | `_api.do` adds the auth header, retries, and raises a typed error on 4xx/5xx.
5-7 | typed rows | Each JSON object becomes a `CatalogInfo`, handed to your loop one at a time (`yield`).
8-10 | next page | The same loop as in the curl script, written once for you.
```

```sim workspace-api-storyboard#sdk
title: Inside an SDK call
height: 660
caption: Call w.jobs.list() and w.jobs.run_now().result(). Watch the pages arrive and the waiter poll until the run ends.
```

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
databricks-sdk-py on GitHub | https://github.com/databricks/databricks-sdk-py
```

## 🧾 SQL from outside: the Statement Execution API

`POST /api/2.0/sql/statements` runs one SQL statement on a **SQL warehouse** and returns the rows as JSON. It is how a script, a web app or a CI step reads a table without Spark.

```viz timeline
{"title": "One statement, start to finish",
 "items": [
  {"label": "1", "title": "Pick a warehouse", "color": "navy", "note": "`GET /api/2.0/sql/warehouses` (`w.warehouses.list()`). You need its `id`. A STOPPED serverless warehouse starts in seconds; a classic one takes minutes."},
  {"label": "2", "title": "Submit", "color": "blue", "note": "`POST /api/2.0/sql/statements` with `warehouse_id`, `statement` and `wait_timeout` (`0s`, or `5s` to `50s`; default `10s`). Optional `catalog`, `schema`, named `parameters`."},
  {"label": "3", "title": "Fast answer", "color": "green", "note": "If it finishes within `wait_timeout`, the response already holds `status.state = SUCCEEDED`, the columns in `manifest.schema.columns` and the rows in `result.data_array` (every value is a string)."},
  {"label": "4", "title": "Slow answer: poll", "color": "amber", "note": "Otherwise you get `PENDING` or `RUNNING` and a `statement_id`. Poll `GET /api/2.0/sql/statements/<id>` until the state is final. `on_wait_timeout: CANCEL` cancels instead."},
  {"label": "5", "title": "Big results: chunks", "color": "purple", "note": "INLINE results are capped at 25 MiB and come in chunks (`next_chunk_index`). Larger results use `disposition: EXTERNAL_LINKS`: presigned URLs to download."}
 ]}
```

The same request with curl, after the two `export` lines of the curl script (replace the warehouse id):

```bash
curl -sS -X POST -H "Authorization: Bearer $DATABRICKS_TOKEN" -H "Content-Type: application/json" \
  "${DATABRICKS_HOST%/}/api/2.0/sql/statements" \
  -d '{"warehouse_id": "<warehouse id>", "statement": "SELECT current_user(), now()", "wait_timeout": "30s"}' \
  | jq '{state: .status.state, columns: [.manifest.schema.columns[]?.name], rows: .result.data_array}'
```

```sim workspace-api-storyboard#statement
title: Statement Execution API
height: 660
caption: Submit a statement with a short or long wait_timeout, poll it, and page through the result chunks.
```

```docs
Statement Execution API tutorial | https://docs.databricks.com/aws/en/dev-tools/sql-execution-tutorial
Execute a SQL statement | https://docs.databricks.com/api/workspace/statementexecution/executestatement
List SQL warehouses | https://docs.databricks.com/api/workspace/warehouses/list
```

## 🧪 Try it here: the same SDK in a notebook

Inside a Databricks notebook `WorkspaceClient()` needs **no host and no token**: it uses the notebook's identity. These cells only **read**. Creating jobs and running SQL on a warehouse stay in the laptop script above: they create objects and can start compute.

```python run
# Who am I, and how did the SDK authenticate?
from databricks.sdk import WorkspaceClient
import pandas as pd

w = WorkspaceClient()
me = w.current_user.me()
print("user     :", me.user_name)
print("host     :", w.config.host)
print("auth type:", w.config.auth_type, "<- notebook identity, no token in your code")
```

```python run
# Catalogs as a table: w.catalogs.list() pages for you
catalogs = pd.DataFrame([{"catalog": c.name,
                          "type": c.catalog_type.value if c.catalog_type else None,
                          "owner": c.owner,
                          "comment": c.comment} for c in w.catalogs.list()])
display(catalogs)
```

```python run
# The first 25 jobs you can see, and the SQL warehouses (read-only)
from itertools import islice
jobs_df = pd.DataFrame([{"job_id": j.job_id, "name": j.settings.name, "creator": j.creator_user_name}
                        for j in islice(w.jobs.list(), 25)])
display(jobs_df if len(jobs_df) else pd.DataFrame({"info": ["no jobs visible to you"]}))

for wh in w.warehouses.list():
    print(f"{wh.id}  {wh.name:40} {wh.state.value if wh.state else ''}")
```

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## 🪪 Where the credentials come from

The CLI and the SDK share **unified authentication**. They look in a fixed order and stop at the first place that has what they need.

```viz flow
{"title": "The lookup order",
 "nodes": [{"icon": "🧾", "title": "Arguments", "sub": "WorkspaceClient(host=..., token=...)", "color": "navy"},
           {"icon": "🌱", "title": "Environment", "sub": "DATABRICKS_HOST, DATABRICKS_TOKEN, ...", "color": "teal"},
           {"icon": "📇", "title": "Profile", "sub": "~/.databrickscfg", "color": "blue"},
           {"icon": "📓", "title": "Notebook", "sub": "runtime identity", "color": "green"}],
 "edges": ["else", "else", "else"],
 "steps": [
  {"label": "Arguments", "focus": [0], "note": "Values passed in code win (SDK only). `WorkspaceClient(profile=\"dev\")` picks a profile explicitly; the CLI uses `-p dev`."},
  {"label": "Environment", "focus": [1], "note": "`DATABRICKS_HOST` plus `DATABRICKS_TOKEN` (PAT) or `DATABRICKS_CLIENT_ID` and `DATABRICKS_CLIENT_SECRET` (service principal, OAuth M2M). The scripts above use this."},
  {"label": "Profile", "focus": [2], "note": "The `DEFAULT` profile, or the one named by `DATABRICKS_CONFIG_PROFILE`. `databricks auth login --host <url> --profile dev` writes an OAuth U2M profile with no secret in the file."},
  {"label": "Notebook", "focus": [3], "note": "Inside Databricks the runtime provides the identity. That is why the cells above work with no arguments."},
  {"label": "Check", "focus": [0, 1, 2, 3], "note": "`databricks auth describe` prints the user, the auth type and where each value came from, for example `host: ... (from DATABRICKS_HOST environment variable)`."}
 ]}
```

People use **OAuth U2M** (a browser login), automation uses **OAuth M2M** with a **service principal**, and a PAT is the quick, legacy option. The DevOps Engineering course has the full comparison.

> 🎯 **Exam tip:** a leftover `DATABRICKS_HOST` or `DATABRICKS_TOKEN` in your shell beats the `DEFAULT` profile. When the CLI talks to the "wrong" workspace, run `databricks auth describe` and `unset` the variables.

```sim workspace-api-storyboard#auth
title: Where are my credentials?
height: 640
caption: Set arguments, environment variables and profiles on and off, and see which one the CLI and the SDK pick.
```

```docs
Unified authentication | https://docs.databricks.com/aws/en/dev-tools/auth/unified-auth
Configuration profiles | https://docs.databricks.com/aws/en/dev-tools/auth/config-profiles
OAuth M2M with a service principal | https://docs.databricks.com/aws/en/dev-tools/auth/oauth-m2m
```

## Exercise 1: one request, three ways

`w.api_client.do(...)` sends a raw request with the SDK's authentication, like `databricks api get`. Call the catalogs endpoint raw with `max_results=0`, and compare the number of catalogs with `w.catalogs.list()`. Predict first: can the raw call return fewer?

```python todo
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
# TODO 1: raw = w.api_client.do("GET", "/api/2.1/unity-catalog/catalogs", query={...})
# TODO 2: count raw["catalogs"] and the rows of w.catalogs.list(); print both and raw.get("next_page_token")
```

```python solution
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
raw = w.api_client.do("GET", "/api/2.1/unity-catalog/catalogs", query={"max_results": 0})
print("raw, first page :", len(raw.get("catalogs", [])), "| next_page_token:", bool(raw.get("next_page_token")))
print("SDK, all pages  :", sum(1 for _ in w.catalogs.list()))
# The raw call returns ONE page. If there is a next_page_token, the SDK count is larger:
# the iterator followed the token, exactly like the curl loop.
```

## Exercise 2: the schemas of a catalog as a table

Pick a catalog from the table above and list its schemas with the SDK: name, owner and comment, as a pandas DataFrame. Then write down the REST request the SDK sent, and the CLI command that does the same.

```python todo
import pandas as pd
CATALOG_TO_LIST = "main"     # TODO: a catalog you can see
# TODO 1: rows from w.schemas.list(catalog_name=CATALOG_TO_LIST)
# TODO 2: display them as a DataFrame
# TODO 3: print the REST path and the CLI command
```

```python solution
import pandas as pd
CATALOG_TO_LIST = "main"
schemas = pd.DataFrame([{"schema": s.name, "owner": s.owner, "comment": s.comment}
                        for s in w.schemas.list(catalog_name=CATALOG_TO_LIST)])
display(schemas)
print("REST: GET /api/2.1/unity-catalog/schemas?catalog_name=" + CATALOG_TO_LIST)
print("CLI : databricks schemas list " + CATALOG_TO_LIST)
# Read-only: nothing to clean up.
```

## ⚠️ Common mistakes

- ❌ Committing a script with a real token in it. Keep the placeholder in Git and set the token in your shell, or use `databricks auth login`.
- ❌ `pip install databricks-cli`: that is the old, retired Python CLI. Install the new one with brew, curl or winget.
- ❌ Expecting `run-now` over REST to wait. It returns a `run_id` at once; you poll `runs/get` (the CLI and `.result()` do it for you).
- ❌ Treating `.result()` as "it succeeded". It returns when the run **ends**; check `run.state.result_state`.
- ❌ Reading only the first page of a list. Follow `next_page_token`, or let the CLI or SDK do it.
- ✅ `--debug` when a CLI command surprises you: you see the exact request and answer.

## 🧭 Cheat sheet

| Task | curl (REST) | CLI | SDK |
|---|---|---|---|
| Who am I | `GET /api/2.0/preview/scim/v2/Me` | `databricks current-user me` | `w.current_user.me()` |
| List jobs | `GET /api/2.2/jobs/list` | `databricks jobs list` | `w.jobs.list()` |
| Start a job | `POST /api/2.2/jobs/run-now` `{"job_id": …}` | `databricks jobs run-now <id>` | `w.jobs.run_now(job_id=…).result()` |
| Run state | `GET /api/2.2/jobs/runs/get?run_id=…` | `databricks jobs get-run <run id>` | `w.jobs.get_run(run_id=…)` |
| List catalogs | `GET /api/2.1/unity-catalog/catalogs` | `databricks catalogs list` | `w.catalogs.list()` |
| Run SQL | `POST /api/2.0/sql/statements` | `databricks api post /api/2.0/sql/statements --json …` | `w.statement_execution.execute_statement(…)` |
