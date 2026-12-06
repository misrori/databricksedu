# Databricks notebook source
# MAGIC %md
# MAGIC # Run the unit tests
# MAGIC The first task of the job. pytest finds `tests/test_*.py`; `pytest.ini` puts `src/` on the path.
# MAGIC If a test fails, the assert at the end fails this task, so nothing is ingested or deployed.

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

sys.dont_write_bytecode = True                       # no __pycache__ folders in the workspace
project_root = os.path.abspath("..")                 # this notebook lives in tests/
retcode = pytest.main([os.path.join(project_root, "tests"), "-v"])
assert retcode == 0, f"pytest exit code {retcode}: unit tests failed, see the output above"
