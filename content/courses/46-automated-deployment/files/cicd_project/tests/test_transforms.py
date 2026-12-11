"""Unit tests of src/health_etl/transforms.py. Fast, no tables, no workspace needed."""
import datetime as dt

from pyspark.sql import functions as F
from pyspark.testing.utils import assertDataFrameEqual

from health_etl import transforms


def test_schema_has_the_nine_raw_columns():
    names = [f.name for f in transforms.health_schema().fields]
    assert names == ["ID", "PII", "date", "HighCholest", "HighBP", "BMI", "Age", "Education", "income"]


def test_cholest_label(spark):
    df = spark.createDataFrame([(0,), (1,), (2,), (3,), (None,)], "v int")
    got = df.select("v", transforms.cholest_label(F.col("v")).alias("label"))
    expected = spark.createDataFrame(
        [(0, "Normal"), (1, "Above average"), (2, "High"), (3, "Unknown"), (None, "Unknown")],
        "v int, label string")
    assertDataFrameEqual(got, expected)


def test_age_group_edges(spark):
    # the edges are where off-by-one bugs live: 29.9 vs 30, 74 vs 75
    ages = [(17.0, "Unknown"), (18.0, "18-29"), (29.9, "18-29"), (30.0, "30-44"), (44.0, "30-44"),
            (45.0, "45-59"), (60.0, "60-74"), (74.0, "60-74"), (75.0, "75+"), (90.0, "75+"), (None, "Unknown")]
    df = spark.createDataFrame([(a,) for a, _ in ages], "age double")
    got = df.select("age", transforms.age_group(F.col("age")).alias("age_group"))
    assertDataFrameEqual(got, spark.createDataFrame(ages, "age double, age_group string"))


def test_age_groups_list_matches_the_function(spark):
    # the gold integration check uses AGE_GROUPS: it must contain every value the function returns
    df = spark.createDataFrame([(a,) for a in [None, 10.0, 20.0, 35.0, 50.0, 65.0, 80.0]], "age double")
    produced = {r.g for r in df.select(transforms.age_group(F.col("age")).alias("g")).collect()}
    assert produced <= set(transforms.AGE_GROUPS)


def test_to_silver_drops_pii_and_renames(spark):
    bronze = spark.createDataFrame(
        [(1, "Anna Novak <anna@example.org>", dt.date(2026, 12, 1), 2, 1.0, 31.5, 67.0, 4.0, 5, "f.csv")],
        transforms.health_schema().add("file_name", "string"))
    silver = transforms.to_silver(bronze)
    assert "PII" not in silver.columns and "file_name" not in silver.columns
    row = silver.first()
    assert (row.id, row.age_group, row.cholest_label, row.high_bp) == (1, "60-74", "High", True)
