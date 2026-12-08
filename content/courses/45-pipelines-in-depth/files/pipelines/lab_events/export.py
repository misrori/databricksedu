# ============================================================================
# LAB, Task 4: export the payments to a Delta table the finance team owns: sdpx_lab_payments_export.
# Two steps: register the sink, then fill it with an append flow. Fill in every <FILL_IN>.
# (A Python file with <FILL_IN> does not parse: the dry run fails until you fill it in.)
# ============================================================================
from pyspark import pipelines as dp

catalog = spark.conf.get("catalog")
schema = spark.conf.get("schema")

dp.<FILL_IN>(
    name="sdpx_lab_payments_sink",
    format=<FILL_IN>,
    options={"tableName": f"{catalog}.{schema}.sdpx_lab_payments_export"},
)

@dp.<FILL_IN>(name="sdpx_lab_payments_sink_flow", target=<FILL_IN>)
def sdpx_lab_payments_sink_flow():
    return spark.<FILL_IN>.table("sdpx_lab_payments")
