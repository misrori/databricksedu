"""Shared pytest fixtures. pytest loads this file before the tests in this folder."""
import os

import pytest


@pytest.fixture(scope="session")
def spark():
    """One SparkSession for the whole test session.

    - inside Databricks (a notebook or a job task): reuse the session that is already there
    - on a laptop or a CI runner: Databricks Connect if it is installed, else a small local Spark
    """
    from pyspark.sql import SparkSession
    if os.environ.get("DATABRICKS_RUNTIME_VERSION"):
        return SparkSession.builder.getOrCreate()
    try:
        from databricks.connect import DatabricksSession
        return DatabricksSession.builder.serverless().getOrCreate()
    except ImportError:
        return (SparkSession.builder.master("local[2]")
                .config("spark.sql.shuffle.partitions", "2")
                .config("spark.ui.enabled", "false")
                .getOrCreate())
