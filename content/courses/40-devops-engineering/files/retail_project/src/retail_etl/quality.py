"""Data quality checks that run on real tables after a load (integration tests).

Each check returns a CheckResult: a name and the number of rows that break the rule.
`run_checks` prints a small report and, with fail=True, raises when any check failed,
so a job task fails and the next task does not start.
"""
from collections import namedtuple

from pyspark.sql import DataFrame
from pyspark.sql import functions as F

CheckResult = namedtuple("CheckResult", ["name", "failed_rows"])


def check_not_null(df: DataFrame, column: str) -> CheckResult:
    return CheckResult("not_null(%s)" % column, df.where(F.col(column).isNull()).count())


def check_unique(df: DataFrame, column: str) -> CheckResult:
    dups = df.groupBy(column).count().where(F.col("count") > 1)
    return CheckResult("unique(%s)" % column, dups.count())


def check_allowed_values(df: DataFrame, column: str, allowed) -> CheckResult:
    bad = df.where(~F.col(column).isin(*allowed) | F.col(column).isNull())
    return CheckResult("allowed_values(%s)" % column, bad.count())


def check_range(df: DataFrame, column: str, low, high) -> CheckResult:
    bad = df.where(~F.col(column).between(low, high) | F.col(column).isNull())
    return CheckResult("range(%s, %s..%s)" % (column, low, high), bad.count())


def check_foreign_key(df: DataFrame, column: str, ref: DataFrame, ref_column: str) -> CheckResult:
    """Rows whose key is missing from the reference table (orphans)."""
    orphans = df.join(ref.select(F.col(ref_column).alias(column)), column, "left_anti")
    return CheckResult("foreign_key(%s)" % column, orphans.count())


def check_min_rows(df: DataFrame, minimum: int) -> CheckResult:
    n = df.count()
    return CheckResult("min_rows(%d)" % minimum, 0 if n >= minimum else minimum - n)


def run_checks(results, fail=True):
    """Print one line per check. With fail=True, raise AssertionError if any check failed."""
    failed = [r for r in results if r.failed_rows]
    for r in results:
        print("%-4s %-40s failed rows: %d" % ("FAIL" if r.failed_rows else "ok", r.name, r.failed_rows))
    if failed and fail:
        raise AssertionError("%d of %d checks failed: %s" % (len(failed), len(results), ", ".join(r.name for r in failed)))
    return failed
