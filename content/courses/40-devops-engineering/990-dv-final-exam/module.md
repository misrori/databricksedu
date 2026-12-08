---
title: "Final exam: DevOps Engineering for Data Engineers"
summary: Review what certification exams ask about testing, environments, the REST API, authentication, Declarative Automation Bundles and CI/CD, the traps they set, then take a 20-question exam that covers the whole course.
icon: 🎓
level: Intermediate
minutes: 30
group: Final exam
kind: exam
tags: [Exam, DevOps, Testing, Declarative Automation Bundles, CI/CD]
---
# Final exam: DevOps Engineering for Data Engineers

> One retail project carried you from a monolithic notebook to a tested package deployed by CI to three environments. This last lesson collects what exams ask about each step, and the answers that look right but are not.

**The one idea to remember:** every exam question in this area has the same shape: **pick the option that is automated, repeatable and does not depend on one person**. Tests in code, environments as targets, credentials of a service principal, deployments from Git.

## 🗺️ The course in one picture

```viz flow
{"title": "From notebook to production",
 "nodes": [{"icon": "🧩", "title": "Modular code", "sub": "pure functions in src/", "color": "silver"},
           {"icon": "🧪", "title": "Tests", "sub": "pytest, data quality checks", "color": "teal"},
           {"icon": "🌿", "title": "Git + environments", "sub": "branches, PRs, dev/staging/prod", "color": "blue"},
           {"icon": "📦", "title": "Bundle", "sub": "databricks.yml, targets", "color": "purple"},
           {"icon": "🚦", "title": "CI/CD", "sub": "service principal, approvals", "color": "green"}],
 "edges": ["test it", "share it", "declare it", "ship it"],
 "steps": [{"label": "Code", "focus": [0], "note": "Functions take DataFrames and return DataFrames. No table reads, no global `spark`: that is what makes them testable."},
           {"label": "Test", "focus": [1], "note": "Unit tests on hand-made rows with `assertDataFrameEqual`; integration checks on real tables that fail the job task."},
           {"label": "Isolate", "focus": [2], "note": "Work on a branch in a Git folder; review in a pull request; one catalog (or workspace) per environment."},
           {"label": "Declare", "focus": [3], "note": "A Declarative Automation Bundle holds code and YAML. A target picks catalog, names, schedules and identity."},
           {"label": "Ship", "focus": [4], "note": "GitHub Actions with a service principal (OAuth M2M): PR → validate, main → staging, tag → prod after approval."}]}
```

## 🧪 Testing: what exams ask

- **Unit vs integration:** a test on a few hand-made rows of one function is a unit test. A check on the real `orders_silver` table after a run is an integration (data quality) test.
- **`pyspark.testing`:** `assertDataFrameEqual(actual, expected)` ignores row order by default (`checkRowOrder=True` to enforce it) and compares schema and values; `assertSchemaEqual` compares only schemas.
- **Fail the task:** a notebook task fails only when the notebook raises. `pytest.main()` returns an exit code: `assert retcode == 0` turns a failed test into a failed task.
- **Fixtures:** `conftest.py` shares a `spark` fixture with every test file.

> 🎯 **Exam tip:** "the job reported success although a test failed" means the notebook printed the result but never raised. Look for the missing `assert` or `raise`.

## 🌿 Environments, Git and the API

- **Isolation:** separate catalogs (`dev`, `staging`, `prod`) in one workspace, or separate workspaces, with code that takes the catalog as a parameter.
- **Git folders** (formerly Repos) let you branch, commit, push and pull inside the workspace. The **pull request** and its review happen in the Git provider.
- **REST:** `GET` reads, `POST` creates or acts. `401` = not authenticated, `403` = not allowed, `429` = slow down and retry. Lists are paged with `page_token`.
- **Auth:** PAT (legacy), OAuth U2M for people, OAuth M2M with a service principal for automation. The CLI, SDK and bundles share one configuration.

## 📦 Bundles and CI/CD: what exams ask

| Scenario | Answer |
|---|---|
| Each developer needs a copy that cannot fire | target with `mode: development` |
| Prod must run as a non-human identity | `mode: production` + `run_as` service principal |
| Catch a typo before deploying | `databricks bundle validate -t <target>` |
| Approval before prod | continuous delivery: a protected environment |
| Prod is broken after a release | deploy the previous tag again (rollback) |
| Who did what, and what did it cost | system tables: `system.lakeflow.*`, `system.billing.usage` |

```docs
Declarative Automation Bundles | https://docs.databricks.com/aws/en/dev-tools/bundles/
CI/CD on Databricks | https://docs.databricks.com/aws/en/dev-tools/ci-cd/
```

## ⚠️ Traps

- ❌ "Store the lead's PAT as a CI secret": works today, breaks when they leave. Prefer a service principal.
- ❌ "`bundle run` with the job's display name": it takes the resource **key**.
- ❌ "Rollback restores the data": it restores definitions and code only.
- ❌ "Fix prod in the UI": the next deploy overwrites it. Change Git, let CI deploy.
- ❌ "Call `jobs.create` in every deploy": job names are not unique, so you get duplicates.

> 🎯 **Exam tip:** when two answers both work, choose the one that is **declared in code and reviewed in a pull request** over the one that is clicked in a UI.

## 🏁 Ready?

The quiz below has 20 scenario questions across the whole course. Aim for 16 or more. Read every explanation, also for the questions you got right.
