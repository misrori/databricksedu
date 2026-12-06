"""Pure transformation functions for the retail orders pipeline.

Every function takes DataFrames (or a column name) and returns a DataFrame or a Column.
None of them reads a table, writes a table or uses a global `spark`: that is what makes
them easy to unit test with a few hand-made rows.
"""
from pyspark.sql import Column, DataFrame
from pyspark.sql import functions as F

VALID_STATUSES = ("COMPLETED", "OPEN")
ORDER_COLUMNS = ["order_id", "order_date", "customer_id", "product_id", "quantity", "discount", "status"]


def parse_raw_orders(raw: DataFrame) -> DataFrame:
    """Raw CSV rows (every column a string) -> typed order columns.

    Values that cannot be converted become NULL instead of failing the whole job
    (try_cast). Status is trimmed and upper-cased, so " completed" becomes "COMPLETED".
    """
    return raw.select(
        F.expr("try_cast(trim(order_id) AS BIGINT)").alias("order_id"),
        F.expr("try_cast(trim(order_date) AS DATE)").alias("order_date"),
        F.expr("try_cast(trim(customer_id) AS BIGINT)").alias("customer_id"),
        F.expr("try_cast(trim(product_id) AS BIGINT)").alias("product_id"),
        F.expr("try_cast(trim(quantity) AS INT)").alias("quantity"),
        F.expr("try_cast(trim(discount) AS DOUBLE)").alias("discount"),
        F.upper(F.trim(F.col("status"))).alias("status"),
    )


def clean_orders(orders: DataFrame) -> DataFrame:
    """Keep only real, valid orders: one row per order_id.

    Drops CANCELLED and TEST orders, rows with a missing key or date,
    quantity <= 0, and a discount outside 0..1.
    """
    return (
        orders
        .where(F.col("status").isin(*VALID_STATUSES))
        .where(F.col("order_id").isNotNull() & F.col("order_date").isNotNull()
               & F.col("customer_id").isNotNull() & F.col("product_id").isNotNull())
        .where(F.col("quantity") > 0)
        .where(F.col("discount").between(0.0, 1.0))
        .dropDuplicates(["order_id"])
    )


def add_net_amount(orders: DataFrame, products: DataFrame) -> DataFrame:
    """Add category, unit_price and net_amount = quantity * unit_price * (1 - discount), rounded to cents.

    A left join: an order whose product is unknown keeps its row, with NULL category and amount
    (an integration check reports those orphans).
    """
    return (
        orders
        .join(products.select("product_id", "category", "unit_price"), "product_id", "left")
        .withColumn("net_amount", F.round(F.col("quantity") * F.col("unit_price") * (1 - F.col("discount")), 2))
        .select(*orders.columns, "category", "unit_price", "net_amount")
    )


def order_size(amount_col: str) -> Column:
    """A Column: 'large' from 500, 'medium' from 100, else 'small'; NULL -> 'unknown'."""
    a = F.col(amount_col)
    return (
        F.when(a.isNull(), "unknown")
        .when(a >= 500, "large")
        .when(a >= 100, "medium")
        .otherwise("small")
    )


def revenue_by_category(orders_with_amount: DataFrame) -> DataFrame:
    """Orders and revenue per category, biggest revenue first."""
    return (
        orders_with_amount
        .groupBy("category")
        .agg(F.count("*").alias("orders"), F.round(F.sum("net_amount"), 2).alias("revenue"))
        .orderBy(F.desc("revenue"))
    )
