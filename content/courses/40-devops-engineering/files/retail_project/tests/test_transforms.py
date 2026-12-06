"""Unit tests for retail_etl.transforms.

Each test builds a few rows by hand (with an explicit schema), calls ONE function and compares
the result with the rows we expect. No real tables are read.
"""
import datetime as dt

from pyspark.testing.utils import assertDataFrameEqual, assertSchemaEqual

from retail_etl import transforms

RAW_SCHEMA = "order_id STRING, order_date STRING, customer_id STRING, product_id STRING, quantity STRING, discount STRING, status STRING"
ORDER_SCHEMA = "order_id BIGINT, order_date DATE, customer_id BIGINT, product_id BIGINT, quantity INT, discount DOUBLE, status STRING"
D = dt.date(2026, 11, 3)


def test_parse_raw_orders_schema(spark):
    raw = spark.createDataFrame([("1", "2026-11-03", "12", "3", "2", "0.0", "COMPLETED")], RAW_SCHEMA)
    actual = transforms.parse_raw_orders(raw)
    expected = spark.createDataFrame([], ORDER_SCHEMA)
    assertSchemaEqual(actual.schema, expected.schema)


def test_parse_raw_orders_turns_bad_values_into_null(spark):
    raw = spark.createDataFrame([
        ("1", "2026-11-03", "12", "3", "five", "0.0", " completed"),
        ("2", "04/11/2026", "44", "7", " 2 ", "0.1", "Open"),
    ], RAW_SCHEMA)
    actual = transforms.parse_raw_orders(raw)
    expected = spark.createDataFrame([
        (1, D, 12, 3, None, 0.0, "COMPLETED"),
        (2, None, 44, 7, 2, 0.1, "OPEN"),
    ], ORDER_SCHEMA)
    assertDataFrameEqual(actual, expected)


def test_clean_orders_drops_bad_rows(spark):
    orders = spark.createDataFrame([
        (1, D, 12, 3, 2, 0.0, "COMPLETED"),     # keep
        (2, D, 44, 7, 1, 0.1, "OPEN"),          # keep
        (3, D, 51, 2, 1, 0.0, "TEST"),          # internal test order
        (4, D, 77, 9, 3, 0.0, "CANCELLED"),     # cancelled
        (5, D, 23, 5, -2, 0.0, "COMPLETED"),    # negative quantity
        (6, D, 61, 30, 1, 1.5, "COMPLETED"),    # discount above 100 %
        (7, None, 19, 8, 1, 0.0, "OPEN"),       # no date
        (1, D, 12, 3, 2, 0.0, "COMPLETED"),     # exact duplicate of order 1
    ], ORDER_SCHEMA)
    actual = transforms.clean_orders(orders).select("order_id")
    expected = spark.createDataFrame([(1,), (2,)], "order_id BIGINT")
    assertDataFrameEqual(actual, expected)


def test_add_net_amount_applies_discount(spark):
    orders = spark.createDataFrame([
        (1, D, 12, 3, 2, 0.1, "COMPLETED"),
        (2, D, 44, 40, 1, 0.0, "OPEN"),
        (3, D, 51, 99, 1, 0.0, "OPEN"),         # unknown product
    ], ORDER_SCHEMA)
    products = spark.createDataFrame([(3, "Books item 03", "Books", 15.0), (40, "Electronics item 40", "Electronics", 650.0)],
                                     "product_id BIGINT, product_name STRING, category STRING, unit_price DOUBLE")
    actual = transforms.add_net_amount(orders, products).select("order_id", "category", "net_amount")
    expected = spark.createDataFrame([(1, "Books", 27.0), (2, "Electronics", 650.0), (3, None, None)],
                                     "order_id BIGINT, category STRING, net_amount DOUBLE")
    assertDataFrameEqual(actual, expected)


def test_add_net_amount_keeps_the_order_columns_first(spark):
    orders = spark.createDataFrame([(1, D, 12, 3, 2, 0.1, "COMPLETED")], ORDER_SCHEMA)
    products = spark.createDataFrame([(3, "Books item 03", "Books", 15.0)],
                                     "product_id BIGINT, product_name STRING, category STRING, unit_price DOUBLE")
    actual = transforms.add_net_amount(orders, products).columns
    assert actual == transforms.ORDER_COLUMNS + ["category", "unit_price", "net_amount"]


def test_order_size_boundaries(spark):
    df = spark.createDataFrame([(99.99,), (100.0,), (499.99,), (500.0,), (None,)], "net_amount DOUBLE")
    actual = df.select("net_amount", transforms.order_size("net_amount").alias("size"))
    expected = spark.createDataFrame(
        [(99.99, "small"), (100.0, "medium"), (499.99, "medium"), (500.0, "large"), (None, "unknown")],
        "net_amount DOUBLE, size STRING")
    assertDataFrameEqual(actual, expected)


def test_revenue_by_category_sums_per_category(spark):
    df = spark.createDataFrame([("Books", 10.0), ("Books", 5.5), ("Home", 80.0)], "category STRING, net_amount DOUBLE")
    actual = transforms.revenue_by_category(df)
    expected = spark.createDataFrame([("Home", 1, 80.0), ("Books", 2, 15.5)], "category STRING, orders BIGINT, revenue DOUBLE")
    assertDataFrameEqual(actual, expected, checkRowOrder=True)
