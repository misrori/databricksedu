"""Data checks you run before you call a table "recovered" (or "released").

A plain Python module, not a notebook, so the same code runs in three places:
  - in a notebook:   sys.path.insert(0, "<course folder>/release_drill/src"); import data_checks
  - as a job task:   src/validate.py imports it (tags/v3.yml puts that task between silver and gold)
  - in a unit test:  every function only needs a SparkSession and table names

Each check returns a dict {check, value, expected, ok}. report() prints them, gate() raises if one failed.
Lessons 075 (schema change and late data) and 078 (bad release drill) use it.
"""
from datetime import date


def _src(table, version=None):
    """The table, or one version of it (time travel)."""
    return f"{table} VERSION AS OF {int(version)}" if version is not None else table


def result(check, value, expected, ok):
    return {"check": check, "value": value, "expected": expected, "ok": bool(ok)}


def source_rows(spark, path, pattern="*.csv"):
    """{file name: data rows} for the raw CSV files in a folder (header lines not counted)."""
    df = spark.read.option("header", "true").csv(f"{path.rstrip('/')}/{pattern}")
    rows = df.select("_metadata.file_name").groupBy("file_name").count().collect()
    return {r["file_name"]: r["count"] for r in rows}


def check_load(spark, table, path, file_col="file_name", pattern="*.csv"):
    """Reconcile a raw (bronze) table with the files: every file loaded, exactly once, every row of it."""
    src = source_rows(spark, path, pattern)
    got = {r[0]: r[1] for r in spark.sql(
        f"SELECT {file_col}, count(*) FROM {table} GROUP BY {file_col}").collect()}
    out = [result("files loaded", len(got), len(src), set(src) <= set(got))]
    bad = {f: (got.get(f, 0), n) for f, n in src.items() if got.get(f, 0) != n}
    out.append(result("rows per file = source", f"{len(bad)} file(s) differ" if bad else "all equal",
                      "0 differ", not bad))
    for f, (g, n) in sorted(bad.items()):
        out.append(result(f"  {f}", g, n, False))
    return out


def check_table(spark, table, key, required=(), expected_rows=None, fresh_col=None, fresh_min=None,
                version=None):
    """Keys, required columns, row count and freshness of one table (or one version of it).

    key            the column that must be unique and never NULL
    required       columns that must never be NULL
    expected_rows  the row count it must have (for example: distinct valid keys in bronze), or None
    fresh_col      a date column whose newest value must be at least fresh_min (a date or 'yyyy-MM-dd')
    version        check an older version instead of the current one (time travel)
    """
    cols = [key] + [c for c in required if c != key]
    nulls = ", ".join(f"count_if({c} IS NULL) AS null_{c}" for c in cols)
    fresh = f", max({fresh_col}) AS newest" if fresh_col else ""
    r = spark.sql(f"""
        SELECT count(*) AS n_rows,
               count({key}) - count(DISTINCT {key}) AS duplicate_keys,
               {nulls}{fresh}
        FROM {_src(table, version)}""").first().asDict()
    out = []
    if expected_rows is not None:
        out.append(result("row count", r["n_rows"], expected_rows, r["n_rows"] == expected_rows))
    else:
        out.append(result("row count", r["n_rows"], "> 0", r["n_rows"] > 0))
    out.append(result(f"duplicate {key}", r["duplicate_keys"], 0, r["duplicate_keys"] == 0))
    for c in cols:
        out.append(result(f"NULL {c}", r[f"null_{c}"], 0, r[f"null_{c}"] == 0))
    if fresh_col:
        want = date.fromisoformat(fresh_min) if isinstance(fresh_min, str) else fresh_min
        newest = r["newest"]
        out.append(result(f"newest {fresh_col}", str(newest), f">= {want}", newest is not None and newest >= want))
    return out


def check_sum(spark, name, query, expected):
    """One number from a query must equal an expected number (for example gold totals = silver rows)."""
    value = spark.sql(query).first()[0]
    return [result(name, value, expected, value == expected)]


def report(results, title=""):
    """Print every check with ✅ / ❌ and return True when all passed."""
    if title:
        print(title)
    for x in results:
        print(f"  {'✅' if x['ok'] else '❌'} {x['check']:28} {str(x['value']):>16}   expected {x['expected']}")
    ok = all(x["ok"] for x in results)
    print("  ->", "ALL CHECKS PASSED" if ok else f"{sum(not x['ok'] for x in results)} CHECK(S) FAILED")
    return ok


def gate(results, title="data checks"):
    """report(), then raise when a check failed: use it as the last line of a job task to stop the job."""
    if not report(results, title):
        failed = [x["check"].strip() for x in results if not x["ok"]]
        raise AssertionError(f"{title}: failed checks {failed}")
