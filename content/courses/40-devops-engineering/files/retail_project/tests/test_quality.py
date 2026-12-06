"""Unit tests for the quality checks themselves: a check that never fails is worse than no check."""
import pytest

from retail_etl import quality


def test_not_null_counts_nulls(spark):
    df = spark.createDataFrame([(1,), (None,), (None,)], "order_id BIGINT")
    assert quality.check_not_null(df, "order_id").failed_rows == 2


def test_unique_counts_duplicated_keys(spark):
    df = spark.createDataFrame([(1,), (1,), (2,), (3,), (3,)], "order_id BIGINT")
    assert quality.check_unique(df, "order_id").failed_rows == 2


def test_foreign_key_finds_orphans(spark):
    orders = spark.createDataFrame([(1, 3), (2, 41), (3, 41)], "order_id BIGINT, product_id BIGINT")
    products = spark.createDataFrame([(3,), (4,)], "product_id BIGINT")
    assert quality.check_foreign_key(orders, "product_id", products, "product_id").failed_rows == 2


def test_run_checks_raises_when_a_check_failed():
    results = [quality.CheckResult("a", 0), quality.CheckResult("b", 3)]
    with pytest.raises(AssertionError, match="1 of 2 checks failed"):
        quality.run_checks(results)
