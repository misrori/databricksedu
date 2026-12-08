# ============================================================================
# LAB SOLUTION, Task 4: export the payments to a Delta table the finance team owns.
# ============================================================================
from pyspark import pipelines as dp

catalog = spark.conf.get("catalog")
schema = spark.conf.get("schema")

dp.create_sink(
    name="sdpx_lab_payments_sink",
    format="delta",
    options={"tableName": f"{catalog}.{schema}.sdpx_lab_payments_export"},
)

@dp.append_flow(name="sdpx_lab_payments_sink_flow", target="sdpx_lab_payments_sink")
def sdpx_lab_payments_sink_flow():
    return spark.readStream.table("sdpx_lab_payments")
