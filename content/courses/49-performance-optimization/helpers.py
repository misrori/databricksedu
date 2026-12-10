# Course helpers: the big po_ tables, an honest benchmark, file reports and query-history metrics.
# Safe to run again: it only defines functions. Call perf_tables() to build (or reuse) the data.
import statistics, time, uuid
from datetime import datetime, timezone

PO_BASE = {"po_customers": 200_000, "po_products": 2_000, "po_orders": 10_000_000,
           "po_order_items": 20_000_000, "po_events": 20_000_000}
PO_SCALED = ("po_orders", "po_order_items", "po_events")
_PO_TIMED = {}          # label -> {"start", "end", "median", "runs"}: lets query_metrics(label) find the runs

_FIRST = "'Anna','Ben','Clara','David','Eva','Felix','Greta','Hugo','Ines','Jonas','Kata','Liam','Mia','Noah','Olga','Peter'"
_LAST = "'Novak','Smith','Muller','Garcia','Rossi','Nagy','Lopez','Schmidt','Toth','Dubois','Jansen','Kowalski'"
_COUNTRIES = "'DE','FR','HU','ES','IT','NL','PL','SE','US','UK','BR','JP'"

def _po_sql(name, n, n_orders):
    """The CREATE OR REPLACE TABLE ... AS SELECT for one po_ table. Pure SQL over range(): deterministic, no UDFs."""
    if name == "po_customers":
        return f"""CREATE OR REPLACE TABLE po_customers AS
SELECT id + 1 AS customer_id,
       concat(element_at(array({_FIRST}), CAST(pmod(hash(id, 1), 16) + 1 AS INT)), ' ',
              element_at(array({_LAST}), CAST(pmod(hash(id, 2), 12) + 1 AS INT))) AS name,
       element_at(array({_COUNTRIES}), CAST(pmod(hash(id, 3), 12) + 1 AS INT)) AS country,
       CASE WHEN pmod(hash(id, 4), 100) < 55 THEN 'Consumer' WHEN pmod(hash(id, 4), 100) < 80 THEN 'Small Business'
            WHEN pmod(hash(id, 4), 100) < 95 THEN 'Corporate' ELSE 'Enterprise' END AS segment
FROM range(0, {n}, 1, 8)"""
    if name == "po_products":
        return f"""CREATE OR REPLACE TABLE po_products AS
SELECT CAST(id + 1 AS INT) AS product_id,
       element_at(array('Books','Toys','Grocery','Home','Garden','Sports','Apparel','Electronics'),
                  CAST(pmod(id, 8) + 1 AS INT)) AS category,
       CAST(round((1 + pmod(id, 8)) * (2 + pmod(hash(id, 5), 4000) / 100.0), 2) AS DECIMAL(10,2)) AS price
FROM range(0, {n}, 1, 1)"""
    if name == "po_orders":
        # SKEW: 25% of the orders belong to five hot customers (1 to 5), the rest spread over 200,000
        return f"""CREATE OR REPLACE TABLE po_orders AS
SELECT id + 1 AS order_id,
       CAST(CASE WHEN pmod(hash(id, 11), 100) < 25 THEN 1 + pmod(hash(id, 12), 5)
                 ELSE 1 + pmod(hash(id, 13), 200000) END AS BIGINT) AS customer_id,
       CAST(1 + pmod(hash(id, 14), 2000) AS INT) AS product_id,
       timestampadd(SECOND, CAST(pmod(hash(id, 15), 63072000) AS INT), TIMESTAMP'2025-01-01 00:00:00') AS order_ts,
       CAST(1 + pmod(hash(id, 16), 5) AS INT) AS quantity,
       CAST(round((1 + pmod(hash(id, 16), 5)) * (2 + pmod(hash(id, 17), 9000) / 100.0), 2) AS DECIMAL(12,2)) AS amount,
       CASE WHEN pmod(hash(id, 18), 100) < 88 THEN 'COMPLETE' WHEN pmod(hash(id, 18), 100) < 95 THEN 'SHIPPED'
            WHEN pmod(hash(id, 18), 100) < 98 THEN 'CANCELLED' ELSE 'RETURNED' END AS status
FROM range(0, {n}, 1, 32)"""
    if name == "po_order_items":
        # about two lines per order: row id -> order (id mod orders), line number (id div orders)
        return f"""CREATE OR REPLACE TABLE po_order_items AS
SELECT 1 + pmod(id, {n_orders}) AS order_id,
       CAST(1 + (id div {n_orders}) AS INT) AS line_no,
       CAST(1 + pmod(hash(id, 21), 2000) AS INT) AS product_id,
       CAST(1 + pmod(hash(id, 22), 4) AS INT) AS qty
FROM range(0, {n}, 1, 32)"""
    if name == "po_events":
        return f"""CREATE OR REPLACE TABLE po_events AS
SELECT id + 1 AS event_id,
       CAST(1 + pmod(hash(id, 31), 200000) AS BIGINT) AS customer_id,
       timestampadd(SECOND, CAST(pmod(hash(id, 32), 63072000) AS INT), TIMESTAMP'2025-01-01 00:00:00') AS event_ts,
       element_at(array('view','click','search','add_to_cart','purchase'), CAST(pmod(hash(id, 33), 5) + 1 AS INT)) AS event_type,
       concat('{{"page":"/p/', CAST(1 + pmod(hash(id, 34), 2000) AS STRING), '","device":"',
              element_at(array('web','ios','android'), CAST(pmod(hash(id, 35), 3) + 1 AS INT)),
              '","session":"', substr(sha1(CAST(id AS STRING)), 1, 12), '"}}') AS payload
FROM range(0, {n}, 1, 64)"""
    raise ValueError(name)

def _po_ready(name, n, columns):
    try:
        if not spark.catalog.tableExists(name):
            return False
        have = set(c.lower() for c in spark.table(name).columns)
        return set(columns) <= have and spark.table(name).count() >= n
    except Exception:
        return False

_PO_COLUMNS = {"po_customers": ["customer_id", "name", "country", "segment"],
               "po_products": ["product_id", "category", "price"],
               "po_orders": ["order_id", "customer_id", "product_id", "order_ts", "quantity", "amount", "status"],
               "po_order_items": ["order_id", "line_no", "product_id", "qty"],
               "po_events": ["event_id", "customer_id", "event_ts", "event_type", "payload"]}

def perf_tables(scale=1):
    """Build the po_ tables if they are missing or smaller than expected; keep them otherwise. Prints a report."""
    target = {t: int(n * scale) if t in PO_SCALED else n for t, n in PO_BASE.items()}
    report = []
    for name, n in target.items():
        if _po_ready(name, n, _PO_COLUMNS[name]):
            report.append((name, "kept", 0.0))
            continue
        print(f"building {name} ({n:,} rows) ...", flush=True)
        t0 = time.perf_counter()
        spark.sql(_po_sql(name, n, target["po_orders"]))
        report.append((name, "built", time.perf_counter() - t0))
    print(f"\n{'table':<16}{'rows':>14}{'files':>8}{'MB':>9}   status")
    for name, status, secs in report:
        d = spark.sql(f"DESCRIBE DETAIL {name}").first()
        rows = spark.table(name).count()
        took = f" in {secs:.0f}s" if status == "built" else ""
        print(f"{name:<16}{rows:>14,}{d['numFiles']:>8}{d['sizeInBytes'] / 1e6:>9.1f}   {status}{took}")
    hot = spark.sql("SELECT round(100 * avg(CASE WHEN customer_id <= 5 THEN 1 ELSE 0 END), 1) AS p FROM po_orders").first()["p"]
    print(f"\nskew check: {hot}% of po_orders belong to customers 1 to 5")
    return {name: status for name, status, _ in report}

def _utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

def timed(label, query_or_df, runs=3, warmup=1, action="count"):
    """Honest benchmark: a discarded warm-up, then `runs` timed runs; prints each run and returns the median seconds.
    SQL text gets a unique comment on every run, so the result cache can never answer (the source course's trick).
    A DataFrame runs .count() (action="count") or writes to the noop sink (action="noop"); a function is just called."""
    def once(tag):
        if isinstance(query_or_df, str):
            sql = query_or_df.strip().rstrip(";")
            return spark.sql(f"{sql}\n-- po_timed {label} {tag} {uuid.uuid4().hex[:8]}").count()
        if callable(query_or_df) and not hasattr(query_or_df, "columns"):
            return query_or_df()
        if action == "noop":
            return query_or_df.write.format("noop").mode("overwrite").save()
        return query_or_df.count()
    start = _utc_now()
    for w in range(warmup):
        once(f"warmup{w}")
    times = []
    for i in range(runs):
        t0 = time.perf_counter()
        once(f"run{i}")
        times.append(time.perf_counter() - t0)
        print(f"  {label} run {i + 1}: {times[-1]:.2f}s")
    med = statistics.median(times)
    _PO_TIMED[label] = {"start": start, "end": _utc_now(), "median": med, "runs": runs + warmup}
    print(f"{label}: median {med:.2f}s over {runs} runs (after {warmup} warm-up)")
    return med

def file_report(table):
    """numFiles, size and average file size from DESCRIBE DETAIL. Accepts a table name or a /Volumes/... Delta path."""
    target = f"'{table}'" if table.startswith("/") else table
    d = spark.sql(f"DESCRIBE DETAIL {target}").first()
    n, size = d["numFiles"] or 0, d["sizeInBytes"] or 0
    out = {"table": table, "numFiles": n, "sizeInBytes": size, "avg_file_mb": round(size / max(n, 1) / 1e6, 3),
           "partitionColumns": list(d["partitionColumns"] or []), "clusteringColumns": list(d["clusteringColumns"] or [])}
    extra = ""
    if out["partitionColumns"]:
        extra += f", partitioned by {out['partitionColumns']}"
    if out["clusteringColumns"]:
        extra += f", clustered by {out['clusteringColumns']}"
    print(f"{table}: {n:,} files, {size / 1e6:,.1f} MB, avg {out['avg_file_mb']:,.2f} MB/file{extra}")
    return out

def safe_system_sql(sql, what="this system table"):
    """Run a query on a system table; explain instead of failing when it is not enabled or not granted to you."""
    try:
        df = spark.sql(sql)
        df.limit(1).collect()
        return df
    except Exception as e:
        print(f"Could not read {what}: {type(e).__name__}: {str(e).splitlines()[0][:200]}")
        print("System tables must be enabled by an admin and granted to you (USE + SELECT on the system schema).")
        print("The same numbers are in the query profile of each run: open 'See performance' under the cell.")
        return None

def query_metrics(label=None, minutes=60, limit=20):
    """Your recent statements from system.query.history: files read and pruned, bytes, shuffle, spill, cache.
    With label=..., only the runs of that timed() call. Rows arrive with a delay: often minutes, up to about an hour."""
    if label is not None and label not in _PO_TIMED:
        print(f"No timed() run called {label!r} in this session. Known labels: {list(_PO_TIMED)}")
        return None
    if label is None:
        window = f"start_time >= current_timestamp() - INTERVAL {int(minutes)} MINUTES"
    else:
        w = _PO_TIMED[label]
        window = f"start_time BETWEEN CAST('{w['start']}' AS TIMESTAMP) AND CAST('{w['end']}' AS TIMESTAMP)"
    sql = f"""SELECT start_time, statement_id, total_duration_ms, execution_duration_ms, total_task_duration_ms,
       read_files, pruned_files, round(read_bytes / 1e6, 1) AS read_mb, round(shuffle_read_bytes / 1e6, 1) AS shuffle_mb,
       spilled_local_bytes, read_io_cache_percent, from_result_cache
FROM system.query.history
WHERE executed_by = current_user() AND {window} AND execution_status = 'FINISHED'
ORDER BY start_time DESC LIMIT {int(limit)}"""
    df = safe_system_sql(sql, "system.query.history")
    if df is not None and df.count() == 0:
        print("No rows yet: system.query.history fills in with a delay (minutes, up to about an hour). Re-run this cell later.")
        return None
    if df is not None and label is not None:
        print(f"{label}: {_PO_TIMED[label]['runs']} statements expected (warm-up + runs), median {_PO_TIMED[label]['median']:.2f}s")
    return df

print("helpers ready: perf_tables(), timed(), file_report(), query_metrics(), safe_system_sql()")
