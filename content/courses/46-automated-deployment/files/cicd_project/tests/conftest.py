"""Shared pytest fixtures. pytest loads this file before the tests in this folder."""
import os

import pytest


@pytest.fixture(scope="session")
def spark():
    """One SparkSession for the whole test session.

    - inside Databricks (a notebook or a job task): the session that is already there
    - on a laptop or a CI runner: Databricks Connect if it is installed and configured,
      otherwise a small local Spark (needs Java 17)
    """
    from pyspark.sql import SparkSession
    active = SparkSession.getActiveSession()           # a notebook or job task already has one
    if active is not None:
        return active
    if os.environ.get("DATABRICKS_RUNTIME_VERSION"):
        return SparkSession.builder.getOrCreate()
    try:
        from databricks.connect import DatabricksSession
        return DatabricksSession.builder.serverless().getOrCreate()
    except Exception:                      # not installed, or no credentials: test locally
        return (SparkSession.builder.master("local[2]")
                .config("spark.sql.shuffle.partitions", "2")
                .config("spark.ui.enabled", "false")
                .getOrCreate())
