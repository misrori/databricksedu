# Integration tests inside the pipeline: small check tables whose expectations FAIL the update.
#
# dev and stage hold fixed data, so the exact row count is known in advance.
# prod grows every day, so there only the gold check runs (valid labels, no empty groups).
from pyspark import pipelines as dp
from pyspark.sql import functions as F

from health_etl import transforms

target = spark.conf.get("target")
EXPECTED_ROWS = {"dev": 7_500, "stage": 35_000}       # what the Classroom Setup wrote to each health volume

if target in EXPECTED_ROWS:
    expected = EXPECTED_ROWS[target]

    @dp.materialized_view(name="ad_cicd_test_silver_rows",
                          comment=f"Integration test: silver holds exactly {expected} rows in {target}")
    @dp.expect_or_fail("all_rows_arrived", f"total_rows = {expected}")
    def ad_cicd_test_silver_rows():
        return spark.read.table("ad_cicd_health_silver").agg(F.count("*").alias("total_rows"))


age_groups = ", ".join(f"'{g}'" for g in transforms.AGE_GROUPS)
labels = ", ".join(f"'{c}'" for c in transforms.CHOLEST_LABELS)


@dp.materialized_view(name="ad_cicd_test_gold_values",
                      comment="Integration test: gold has only known groups and labels, and no empty group")
@dp.expect_all_or_fail({
    "known_age_group": f"age_group IN ({age_groups})",
    "known_cholest_label": f"cholest_label IN ({labels})",
    "no_empty_group": "visits > 0",
})
def ad_cicd_test_gold_values():
    return spark.read.table("ad_cicd_chol_by_age")
