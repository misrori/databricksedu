---
title: "Managed connectors: SaaS apps and databases"
summary: Look inside a Lakeflow Connect managed connector. Learn the connection, the ingestion gateway and staging volume that database connectors need, the serverless ingestion pipeline and the streaming tables it fills, and how to define one as code.
icon: 🏭
level: Beginner
minutes: 18
group: Changes and connectors
tags: [Lakeflow Connect, Managed connectors, Ingestion gateway, CDC, Salesforce, SQL Server]
kind: lesson
---
# Managed connectors: SaaS apps and databases

> In the last lesson you wrote a MERGE for one table of the CRM. The CRM database has 40 tables, the sales team lives in Salesforce, and HR in Workday. Writing and running a MERGE pipeline per table is a job nobody wants. A managed connector does it for you.

**The one idea to remember:** a managed connector is an **ingestion pipeline that Databricks builds and runs**. You give it a **connection** and a list of objects; it loads a full snapshot once, then only the **changes** (inserts, updates and deletes) into **streaming tables**. Database sources add an **ingestion gateway** that reads the change log inside your network.

## 🧩 The parts

```viz flow
{"nodes": [
 {"icon": "🗄️", "title": "Source", "sub": "SQL Server, Salesforce…", "color": "gray"},
 {"icon": "🔑", "title": "Connection", "sub": "credentials, a UC object", "color": "purple"},
 {"icon": "🚪", "title": "Ingestion gateway", "sub": "databases only, classic compute", "color": "amber"},
 {"icon": "⚙️", "title": "Ingestion pipeline", "sub": "serverless, scheduled", "color": "blue"},
 {"icon": "🌊", "title": "Streaming tables", "sub": "catalog.schema", "color": "bronze"}],
 "steps": [
  {"label": "Connection", "focus": [0, 1], "note": "A **Unity Catalog connection** stores the host and credentials. Creating one needs `CREATE CONNECTION`; using it needs `USE CONNECTION`. Nobody pastes passwords into notebooks."},
  {"label": "Gateway", "focus": [2], "note": "For databases only: the gateway runs on classic compute that can reach the database, reads its **change log** (CDC or change tracking) continuously and stages snapshots and changes in a Unity Catalog volume."},
  {"label": "Pipeline", "focus": [3], "note": "A serverless pipeline applies the staged changes (databases) or calls the app's API for records changed since its cursor (SaaS). It runs on a schedule or as a job task."},
  {"label": "Tables", "focus": [4], "note": "Each source object becomes a **streaming table**: SCD type 1 by default (the current state), or SCD type 2 to keep history."}
 ]}
```

```docs
Lakeflow Connect | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/
CREATE CONNECTION | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-ddl-create-connection
```

## 🆚 SaaS connectors vs database connectors

```viz compare
{"items": [
 {"icon": "🏢", "title": "SaaS connector", "sub": "Salesforce, Workday, ServiceNow, Google Analytics, SharePoint…", "color": "teal", "points": ["reads the app's **API**", "no gateway: the API is reachable", "only a serverless pipeline", "API limits protect the source"]},
 {"icon": "🗄️", "title": "Database connector", "sub": "SQL Server, and other databases as they become available", "color": "amber", "points": ["reads the database **change log**", "an ingestion **gateway** in your network", "a staging volume + a serverless pipeline", "the gateway runs all the time"]}
]}
```

The list of connectors, and whether each is Generally Available or in Preview, changes often. Check the Lakeflow Connect documentation for your cloud before you plan a project.

```docs
Managed SaaS connectors | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/saas-overview
Managed database connectors | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/cdc-overview
tour: ServiceNow ingestion with Lakeflow Connect | https://www.databricks.com/resources/demos/tours/platform/servicenow-lakeflow-connect
```

## 🎮 Follow one change end to end

Insert, update and delete rows in SQL Server, run the pipeline, and watch the change travel. Then switch to Salesforce: the gateway and the volume disappear.

```sim ingestion-storyboard#connectors
title: Managed connectors: SaaS vs database
height: 760
caption: Run the pipeline once for the snapshot, then make three changes and run it again. Only the changes travel.
```

```docs
Managed database connectors | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/cdc-overview
tour: Lakeflow SQL Server connector | https://www.databricks.com/resources/demos/tours/platform/sql-server-lakeflow-connect
```

## 🗄️ What the database must allow

The gateway can only read changes the database records. Typical prerequisites, set up by the database administrator:

| Source | Prerequisite (typical) |
|---|---|
| SQL Server | **change tracking** or **CDC** enabled on the tables |
| MySQL | binary log in row format |
| PostgreSQL | logical replication |
| All | a user for the connector, and network access from the gateway |

> 🎯 **Exam tip:** "why does the database connector need a gateway, but Salesforce does not?" The gateway reaches databases in **private networks** and reads their **change log** once, so the database is not queried by every pipeline run. SaaS APIs are public.

```docs
SQL Server source setup | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/sql-server-source-setup
SQL Server privileges | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/sql-server-privileges
```

## 🧭 Creating a connector in the UI

1. **Data ingestion** (or **+ New → Add data**) → pick the connector.
2. Choose or create the **connection**.
3. Databases: name the **gateway** and its staging catalog and schema.
4. Pick the **objects**: tables, or Salesforce objects such as `Account`.
5. Pick the destination **catalog and schema**, and optionally SCD type 2.
6. Set a **schedule**; the wizard creates the pipeline and a job.

Creating connections usually needs a metastore admin, and the gateway needs compute permissions. In a training workspace this is display-only.

```docs
Salesforce ingestion pipeline | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/salesforce-pipeline
tour: Lakeflow Connect for Salesforce | https://www.databricks.com/resources/demos/tours/platform/discover-databricks-lakeflow-connect-demo
tour: Lakeflow SQL Server connector | https://www.databricks.com/resources/demos/tours/platform/sql-server-lakeflow-connect
```

## 📜 The same thing as code

The wizard writes pipeline definitions you can keep in a **Declarative Automation Bundle**. Display-only:

```yaml
# databricks.yml (resources part): a SQL Server gateway and its ingestion pipeline
resources:
  pipelines:
    crm_gateway:
      name: crm_gateway
      gateway_definition:
        connection_name: shop_crm_sqlserver
        gateway_storage_catalog: main
        gateway_storage_schema: crm_staging
        gateway_storage_name: crm_gateway
    crm_ingest:
      name: crm_ingest
      ingestion_definition:
        ingestion_gateway_id: ${resources.pipelines.crm_gateway.id}
        objects:
          - table:
              source_catalog: crm
              source_schema: dbo
              source_table: customers
              destination_catalog: main
              destination_schema: crm_bronze
```

A SaaS pipeline has no `gateway_definition`; its `ingestion_definition` names the `connection_name` directly. Field names follow the Pipelines API; check the current reference before you copy them.

```docs
SQL Server ingestion pipeline | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/sql-server-pipeline
Bundle resources | https://docs.databricks.com/aws/en/dev-tools/bundles/resources
```

## 🔎 Try it: which connections can you see?

Connections are Unity Catalog objects. This cell lists the ones you have access to. In a training workspace the list is often empty, and that is fine.

```python run
# List the Unity Catalog connections visible to you (read-only)
from databricks.sdk import WorkspaceClient
w = WorkspaceClient()
try:
    conns = list(w.connections.list())
    for c in conns:
        print(f"{c.name:30s} {c.connection_type}")
    print(f"{len(conns)} connection(s) visible")
except Exception as e:
    print("Cannot list connections here:", str(e).splitlines()[0][:200])
```

```docs
SHOW CONNECTIONS | https://docs.databricks.com/aws/en/sql/language-manual/sql-ref-syntax-aux-show-connections
Databricks SDK for Python | https://docs.databricks.com/aws/en/dev-tools/sdk-python
```

## 🔁 What you get, and what you still own

| The connector does | You still decide |
|---|---|
| snapshot, then incremental changes | which objects, which schedule |
| inserts, updates **and deletes** | SCD type 1 or type 2 |
| new columns (schema evolution) | who may read the tables |
| retries and state | silver and gold on top |

A **full refresh** of a table reloads it from a new snapshot: use it after a problem at the source, not on a schedule.

```docs
History tracking (SCD type 2) | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/scd
Full refresh | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/full-refresh
```

## Exercise 1: pick the option

For each source, name the ingestion option and say why: (a) 30 tables in an on-premises SQL Server with updates and deletes, (b) Salesforce opportunities, (c) a partner system with no Databricks connector, (d) a PostgreSQL table analysts want to query once, without copying it.

```python solution
# (a) a managed database connector: gateway + CDC/change tracking + ingestion pipeline, because
#     the database is private and rows are updated and deleted
# (b) the managed Salesforce connector: a serverless pipeline over the API, no gateway
# (c) Partner Connect (Fivetran and others) first; custom code in a job only if nothing fits
# (d) Lakehouse Federation: query in place through a connection, nothing is ingested
```

```docs
Managed SaaS connectors | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/saas-overview
Managed database connectors | https://docs.databricks.com/aws/en/ingestion/lakeflow-connect/cdc-overview
Lakehouse Federation | https://docs.databricks.com/aws/en/query-federation/
```

## ⚠️ Common mistakes

- ❌ A JDBC notebook with a nightly full copy of a database that has a managed connector.
- ❌ Stopping the gateway to save money: changes in the log can expire before it reads them.
- ❌ Editing the connector's streaming tables by hand: the next run owns them.
- ✅ Build silver tables on top of the connector's tables, not inside them.

## 🧭 Cheat sheet

| Term | Meaning |
|---|---|
| Connection | UC object with host and credentials (`CREATE CONNECTION`, `USE CONNECTION`) |
| Ingestion gateway | databases only; classic compute that reads the change log |
| Staging volume | where the gateway stages snapshots and changes |
| Ingestion pipeline | serverless; applies changes into streaming tables |
| SCD type 1 / 2 | keep the current row / keep every version |
| Full refresh | reload a table from a new snapshot |
