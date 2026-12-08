---
title: "Authentication, the CLI and the Python SDK"
summary: Choose the right credential (PAT, OAuth U2M, OAuth M2M with a service principal), set up CLI profiles in .databrickscfg, and drive the same workspace from the Databricks CLI and the Python SDK, including the token-free WorkspaceClient inside a notebook.
icon: 🔐
level: Intermediate
minutes: 25
group: Drive the workspace from outside
tags: [Authentication, OAuth, Service principal, Databricks CLI, Databricks SDK]
---
# Authentication, the CLI and the Python SDK

> Every call to a workspace answers one question first: **who is asking?** A person on a laptop, a notebook, and a nightly CI runner answer it in different ways. Pick the wrong one and your deploys break the day a colleague leaves.

**The one idea to remember:** people use **OAuth U2M** (a browser login), automation uses **OAuth M2M** with a **service principal**, and personal access tokens are the legacy fallback. The CLI, the SDK and bundles all read the same configuration.

## 🔑 Three ways to get a token

```viz compare
{"title": "Who logs in, and with what?",
 "items": [{"icon": "🔑", "title": "Personal access token (PAT)", "sub": "a long-lived secret string", "color": "amber",
            "points": ["✅ simple: one header", "❌ lives for weeks or months", "❌ tied to a person", "❌ copied into many places"], "foot": "legacy, avoid for automation"},
           {"icon": "🙋", "title": "OAuth U2M", "sub": "user-to-machine", "color": "blue",
            "points": ["✅ browser login with SSO and MFA", "✅ 1-hour tokens, refreshed for you", "❌ needs a person at a browser"], "foot": "people on a laptop"},
           {"icon": "🤖", "title": "OAuth M2M", "sub": "machine-to-machine", "color": "green",
            "points": ["✅ a service principal, not a person", "✅ client id + secret → 1-hour token", "✅ its own permissions"], "foot": "CI/CD, schedulers, scripts"}]}
```

A **service principal** is an identity for automation. An admin creates it (**Settings → Identity and access → Service principals**), grants it permissions and generates an **OAuth secret**. Its **application id** is the client id.

```docs
Personal access tokens (legacy) | https://docs.databricks.com/aws/en/dev-tools/auth/pat
OAuth U2M | https://docs.databricks.com/aws/en/dev-tools/auth/oauth-u2m
OAuth M2M with a service principal | https://docs.databricks.com/aws/en/dev-tools/auth/oauth-m2m
```

## 🎮 Play: watch the token flows

Step through each flow, then move the clock forward 90 days and call the API again. Revoke everything and see which caller needs a human to fix it.

```sim devops-storyboard#auth
title: PAT vs OAuth
height: 680
caption: Pick PAT, U2M or M2M and press next message. Then move the clock and call the API.
```

## ⏱️ What happens over time

```viz timeline
{"title": "Day 0 to day 90 of three credentials",
 "items": [{"label": "0:00", "title": "Everyone gets a token", "color": "navy", "note": "PAT: generated in User settings. U2M: `databricks auth login` opens a browser. M2M: the runner sends client id + secret to `/oidc/v1/token`."},
           {"label": "1:00", "title": "OAuth tokens expire", "color": "blue", "note": "U2M refreshes silently with its refresh token. M2M simply asks for a new token with the secret. The PAT is still valid."},
           {"label": "Day 30", "title": "The PAT leaks", "color": "red", "note": "A PAT pasted into a script is valid until it expires or is revoked. A leaked 1-hour OAuth token is worthless an hour later."},
           {"label": "Day 90", "title": "The PAT expires", "color": "amber", "note": "Every job, script and CI secret that copied it fails with 403. M2M keeps working until its secret expires or is deleted."},
           {"label": "Leaver", "title": "The engineer leaves", "color": "gray", "note": "Their user is deactivated: their PAT and U2M sessions die. The service principal is not a person, so CI keeps running."}]}
```

```docs
Authorize access to Databricks | https://docs.databricks.com/aws/en/dev-tools/auth/
Service principals | https://docs.databricks.com/aws/en/admin/users-groups/service-principals
```

## 📇 Profiles in `.databrickscfg`

The CLI and the SDKs share **unified authentication**: explicit arguments first, then environment variables, then a profile in `~/.databrickscfg`.

```viz code
title: ~/.databrickscfg
lang: text
---
[DEFAULT]
host  = https://adb-1234567890123456.7.azuredatabricks.net
token = dapi7f3c...

[dev]
host      = https://adb-1234567890123456.7.azuredatabricks.net
auth_type = databricks-cli

[cicd]
host          = https://adb-1234567890123456.7.azuredatabricks.net
client_id     = 6f1c2b0e-...
client_secret = dose...
---
1-3 | PAT profile | The oldest style: a token in clear text in a file. Fine for a quick test, not for anything that lasts.
5-7 | U2M profile | Written by `databricks auth login --profile dev`. No secret in the file: the tokens sit in a cache and are refreshed.
9-12 | M2M profile | A service principal's client id and OAuth secret. In CI you set the same values as environment variables instead.
```

```docs
Configuration profiles | https://docs.databricks.com/aws/en/dev-tools/auth/config-profiles
Unified authentication | https://docs.databricks.com/aws/en/dev-tools/auth/unified-auth
Auth environment variables | https://docs.databricks.com/aws/en/dev-tools/auth/env-vars
```

## ⌨️ The Databricks CLI

The CLI is a single binary (not the old `pip install databricks-cli`). It runs on your laptop, in CI, and in the workspace **web terminal**. It cannot run in a serverless notebook cell, so the commands below are display-only.

```bash
databricks auth login --host https://<workspace-url> --profile dev   # OAuth U2M, opens a browser
databricks auth profiles                                             # every profile and whether it is valid
databricks auth describe -p dev                                      # who am I, which auth type, from where
databricks current-user me -p dev
databricks jobs list -p dev --output json
databricks jobs run-now 815 -p dev                                   # waits for the run; --no-wait returns at once
export DATABRICKS_HOST=https://<workspace-url>                       # CI: no profile, only environment variables
export DATABRICKS_CLIENT_ID=<application id> DATABRICKS_CLIENT_SECRET=<oauth secret>
```

`-p` (or `--profile`) picks a profile; `DATABRICKS_CONFIG_PROFILE` does the same from the environment. Every REST resource has a command group: `jobs`, `pipelines`, `catalogs`, `secrets`, `fs`, and `bundle` for the next lessons.

```sim devops-storyboard#cli
title: The Databricks CLI
height: 640
caption: Log in, list jobs, start a run with and without --no-wait, then try the bundle commands.
```

```docs
Databricks CLI | https://docs.databricks.com/aws/en/dev-tools/cli/
CLI commands | https://docs.databricks.com/aws/en/dev-tools/cli/commands
Web terminal | https://docs.databricks.com/aws/en/compute/web-terminal
```

## 🐍 The SDK in a notebook needs no token

Inside a notebook, `WorkspaceClient()` finds your identity in the notebook context: **notebook-native authentication**. The same code on a laptop would use your `DEFAULT` profile or the environment variables.

```python run
# Who am I, and how did the SDK authenticate?
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
me = w.current_user.me()
print("user     :", me.user_name)
print("host     :", w.config.host)
print("auth type:", w.config.auth_type, " <- notebook-native: no token, no profile")
print("groups   :", [g.display for g in (me.groups or [])][:5])
```

```docs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
databricks-sdk-py on GitHub | https://github.com/databricks/databricks-sdk-py
```

## 🔁 One task, three tools

List the five most recent jobs you can see. The SDK pages through the API for you and returns typed objects.

```python run
# The same call: SDK, raw REST through the SDK, and the CLI equivalent
import itertools
for j in itertools.islice(w.jobs.list(), 5):
    print(f"{j.job_id:>18}  {j.settings.name}")

raw = w.api_client.do("GET", "/api/2.2/jobs/list", query={"limit": 5})   # same endpoint as requests would call
print("raw REST keys:", list(raw.keys()))
print("CLI         : databricks jobs list --limit 5 --output json")
```

`w.config.authenticate()` returns the `Authorization` header, so `requests` can reuse the notebook's identity too. Never print it.

> 🎯 **Exam tip:** "a scheduled process must call the API without depending on a person" → **service principal + OAuth M2M**. "A developer runs CLI commands on a laptop" → **`databricks auth login` (U2M)**. A PAT is never the best answer for production automation.

```docs
jobs command group | https://docs.databricks.com/aws/en/dev-tools/cli/reference/jobs-commands
Jobs API: list | https://docs.databricks.com/api/jobs/v2/list-jobs
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## Exercise 1: read your configuration

Print the non-secret parts of the SDK configuration: host, auth type, and whether a token or a client id is set. Predict first: which of the three is empty in a notebook?

```python todo
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
# TODO: print w.config.host, w.config.auth_type, and True/False for w.config.token and w.config.client_id
```

```python solution
cfg = w.config
print("host       :", cfg.host)
print("auth_type  :", cfg.auth_type)
print("token set  :", bool(cfg.token))       # False: notebook-native auth uses no PAT
print("client_id  :", bool(cfg.client_id))   # False: you are a user, not a service principal
```

## Exercise 2: pick the credential

For each caller, write the auth method and where its secret lives: (a) Anna's VS Code on her laptop, (b) a GitHub Actions deploy to prod, (c) a notebook that lists jobs, (d) a one-off curl test that an admin allows.

```python todo
# TODO: fill in the dictionary
answers = {"a": "", "b": "", "c": "", "d": ""}
```

```python solution
answers = {
    "a": "OAuth U2M: databricks auth login --profile dev; tokens in the local token cache",
    "b": "OAuth M2M: service principal; client id + secret as GitHub secrets -> DATABRICKS_CLIENT_ID/SECRET",
    "c": "notebook-native auth: WorkspaceClient() with no arguments, nothing stored",
    "d": "PAT with a short lifetime, revoked after the test",
}
for k, v in answers.items():
    print(k, "->", v)
```

## ⚠️ Common mistakes

- ❌ Storing a lead engineer's PAT as the CI secret. It breaks when they leave and gives CI all their rights.
- ❌ Running `databricks auth login` inside CI. It needs a browser; use M2M environment variables.
- ❌ Committing `.databrickscfg` or a token to Git.
- ✅ One service principal per purpose (CI deploys, prod runs), with only the permissions it needs.

## 🧭 Cheat sheet

| Need | Use |
|---|---|
| Log in from a laptop | `databricks auth login --host <url> --profile dev` |
| Check who you are | `databricks auth describe -p dev`, `w.current_user.me()` |
| CI credentials | `DATABRICKS_HOST`, `DATABRICKS_CLIENT_ID`, `DATABRICKS_CLIENT_SECRET` |
| SDK in a notebook | `WorkspaceClient()` (no arguments) |
| SDK with a profile | `WorkspaceClient(profile="dev")` |
| Raw REST via SDK | `w.api_client.do("GET", "/api/2.2/jobs/list")` |
