# Databricks notebook source
# MAGIC %md
# MAGIC # Run the unit tests in the workspace
# MAGIC The first task of the job: the same pytest tests that CI runs on a GitHub runner, now on the
# MAGIC Databricks runtime. If a test fails, the assert fails this task and the pipeline does not start.
# MAGIC `pytest.ini` (one folder up) puts `src/` on the path, so `from health_etl import transforms` works.

# COMMAND ----------

import os
import subprocess
import sys

try:
    import pytest
except ImportError:
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "pytest==8.3.4"])
    import pytest

# COMMAND ----------

sys.dont_write_bytecode = True                      # no __pycache__ folders in the workspace
project_root = os.path.abspath("..")                # this notebook lives in tests/
os.chdir(project_root)                              # so pytest finds pytest.ini
retcode = pytest.main(["tests", "-v"])
assert retcode == 0, f"pytest exit code {retcode}: unit tests failed, see the output above"
