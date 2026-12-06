# ============================================================================
# The retail pipeline in Python: the same tables as pipelines/retail/*.sql,
# with the prefix sdp_py_ so both versions can live in one schema.
# Older code uses `import dlt` and @dlt.table: it still runs, but new code uses
# `from pyspark import pipelines as dp`.
# ============================================================================
from pyspark import pipelines as dp
from pyspark.sql import functions as F

SOURCE = spark.conf.get("source")          # the pipeline configuration parameter "source"

# The silver rules in one place: silver keeps the rows that pass all of them,
# quarantine keeps the rows that break at least one.
DROP_RULES = {
    "valid_customer": "customer_id IS NOT NULL",
    "valid_quantity": "quantity IS NOT NULL AND quantity BETWEEN 1 AND 20",
    "known_product": "unit_price IS NOT NULL",
}
ALL_DROP_RULES = " AND ".join("(%s)" % r for r in DROP_RULES.values())


# ---------------------------------------------------------------- bronze
@dp.table(name="sdp_py_orders_bronze", comment="Raw order events (Python version)")
def orders_bronze():
    return (spark.readStream.format("cloudFiles")            # Auto Loader
            .option("cloudFiles.format", "json")
            .option("cloudFiles.inferColumnTypes", "true")
            .load(f"{SOURCE}/retail/fact_orders")
            .select("*",
                    F.col("_metadata.file_name").alias("source_file"),
                    F.current_timestamp().alias("ingested_at")))


@dp.materialized_view(name="sdp_py_products", comment="Product list")
def products():
    return (spark.read.format("json").load(f"{SOURCE}/retail/dim_product")
            .select("product_id", "product_name", "category", "unit_price"))


@dp.materialized_view(name="sdp_py_customers", comment="Customer list")
def customers():
    return (spark.read.format("json").load(f"{SOURCE}/retail/dim_customer")
            .select("customer_id", "customer_name", "region", "segment"))


# ---------------------------------------------------------------- silver + quarantine
def enriched_orders():
    """A plain Python helper (not a dataset): new bronze orders joined to the whole product list."""
    orders = spark.readStream.table("sdp_py_orders_bronze").where("status <> 'TEST'")
    products = spark.read.table("sdp_py_products")              # static side of the join
    return (orders.join(products.select("product_id", "category", "unit_price"), "product_id", "left")
            .withColumn("order_date", F.col("order_date").cast("date"))
            .withColumn("amount", F.round(F.col("quantity") * F.col("unit_price") * (1 - F.col("discount")), 2)))


@dp.table(name="sdp_py_orders_silver", comment="Clean orders (Python version)")
@dp.expect_or_fail("valid_order_id", "order_id IS NOT NULL")
@dp.expect_all_or_drop(DROP_RULES)
@dp.expect("valid_discount", "discount IS NOT NULL AND discount BETWEEN 0 AND 0.5")
def orders_silver():
    return enriched_orders().select(
        "order_id", "order_date", "customer_id", "product_id", "category", "quantity",
        "discount", "unit_price", "amount", "status", "source_file")


@dp.table(name="sdp_py_orders_quarantine", comment="Orders that broke a DROP rule")
def orders_quarantine():
    return enriched_orders().where(F.expr("NOT (%s)" % ALL_DROP_RULES))


# ---------------------------------------------------------------- gold
@dp.materialized_view(name="sdp_py_daily_revenue", comment="Revenue per day and category")
def daily_revenue():
    return (spark.read.table("sdp_py_orders_silver")
            .where("status = 'COMPLETED'")
            .groupBy("order_date", "category")
            .agg(F.count("*").alias("orders"), F.round(F.sum("amount"), 2).alias("revenue")))
