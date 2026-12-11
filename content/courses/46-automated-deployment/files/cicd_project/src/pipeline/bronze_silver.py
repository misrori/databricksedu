# Bronze and silver of the health pipeline (Lakeflow Spark Declarative Pipelines, Python API).
#
# The pipeline configuration (resources/health_etl.pipeline.yml) passes two values per target:
#   target    dev | stage | prod
#   raw_path  /Volumes/<catalog>/ad_<env>/health   (dev: 1 file, stage: 1 bigger file, prod: daily files)
# The pipeline's root_path (src/) is on sys.path, so the tested functions import directly.
from pyspark import pipelines as dp
from pyspark.sql import functions as F

from health_etl import transforms

target = spark.conf.get("target")
raw_path = spark.conf.get("raw_path")


@dp.table(
    name="ad_cicd_health_bronze",
    comment=f"Raw health CSV rows from {raw_path} (target {target}), loaded incrementally by Auto Loader",
    table_properties={"quality": "bronze"},
)
@dp.expect_all_or_drop({"id_present": "ID IS NOT NULL", "date_present": "date IS NOT NULL"})
def ad_cicd_health_bronze():
    return (spark.readStream.format("cloudFiles")
            .option("cloudFiles.format", "csv")
            .option("header", "true")
            .option("pathGlobFilter", "*.csv")
            .schema(transforms.health_schema())
            .load(raw_path)
            .select("*",
                    F.col("_metadata.file_name").alias("file_name"),
                    F.current_timestamp().alias("load_ts")))


@dp.table(
    name="ad_cicd_health_silver",
    comment="Typed and labelled visits, without PII",
    table_properties={"quality": "silver"},
)
def ad_cicd_health_silver():
    return transforms.to_silver(spark.readStream.table("ad_cicd_health_bronze"))
