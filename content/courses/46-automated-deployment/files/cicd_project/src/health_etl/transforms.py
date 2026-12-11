"""The logic of the health pipeline, as plain functions.

Nothing here reads a table or knows an environment: every function takes columns or a DataFrame
and returns columns or a DataFrame. That is what makes them easy to unit-test on a laptop or a
CI runner with a local Spark session (tests/test_transforms.py), and to reuse in the pipeline
(src/pipeline/bronze_silver.py).
"""
from pyspark.sql import Column, DataFrame
from pyspark.sql import functions as F
from pyspark.sql.types import DateType, DoubleType, IntegerType, StringType, StructField, StructType

AGE_GROUPS = ["18-29", "30-44", "45-59", "60-74", "75+", "Unknown"]
CHOLEST_LABELS = ["Normal", "Above average", "High", "Unknown"]


def health_schema() -> StructType:
    """The columns of the raw health CSV files, in every environment."""
    return StructType([
        StructField("ID", IntegerType(), True),
        StructField("PII", StringType(), True),
        StructField("date", DateType(), True),
        StructField("HighCholest", IntegerType(), True),
        StructField("HighBP", DoubleType(), True),
        StructField("BMI", DoubleType(), True),
        StructField("Age", DoubleType(), True),
        StructField("Education", DoubleType(), True),
        StructField("income", IntegerType(), True),
    ])


def cholest_label(c: Column) -> Column:
    """0 -> Normal, 1 -> Above average, 2 -> High, anything else (NULL too) -> Unknown."""
    return (F.when(c == 0, "Normal")
             .when(c == 1, "Above average")
             .when(c == 2, "High")
             .otherwise("Unknown"))


def age_group(c: Column) -> Column:
    """18-29, 30-44, 45-59, 60-74, 75+. Under 18, negative or NULL -> Unknown."""
    return (F.when((c >= 18) & (c < 30), "18-29")
             .when((c >= 30) & (c < 45), "30-44")
             .when((c >= 45) & (c < 60), "45-59")
             .when((c >= 60) & (c < 75), "60-74")
             .when(c >= 75, "75+")
             .otherwise("Unknown"))


def to_silver(bronze: DataFrame) -> DataFrame:
    """Bronze rows -> silver rows: snake_case names, labels, no PII, no load metadata."""
    return bronze.select(
        F.col("ID").alias("id"),
        F.col("date").alias("visit_date"),
        F.col("Age").alias("age"),
        age_group(F.col("Age")).alias("age_group"),
        F.col("BMI").alias("bmi"),
        (F.col("HighBP") == 1.0).alias("high_bp"),
        cholest_label(F.col("HighCholest")).alias("cholest_label"),
    )
