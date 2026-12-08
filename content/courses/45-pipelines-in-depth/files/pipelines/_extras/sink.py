# ============================================================================
# A Delta SINK: the pipeline appends to a table it does not manage.
# Copy this file into pipelines/multiplex/ and run an ordinary update.
#
# Why a sink and not one more streaming table? The logistics partner reads our shipments with an Iceberg
# client. Iceberg reads (UniForm) are switched on with table properties, and the tables a pipeline manages
# (streaming tables, materialized views) are not the place for that. A sink writes a plain Delta table
# that we own and may configure as we like.
# ============================================================================
from pyspark import pipelines as dp

catalog = spark.conf.get("catalog")      # pipeline configuration parameters (set by make_pipeline)
schema = spark.conf.get("schema")

# 1. Register the destination: format and options. Nothing is written yet.
dp.create_sink(
    name="sdpx_logistics_sink",
    format="delta",
    options={"tableName": f"{catalog}.{schema}.sdpx_logistics_export"},
)

# 2. An append flow fills the sink. A sink accepts only append flows, from a streaming source.
@dp.append_flow(name="sdpx_logistics_sink_flow", target="sdpx_logistics_sink")
def sdpx_logistics_sink_flow():
    return (
        spark.readStream.table("sdpx_logistics_events")
        .select("event_id", "event_ts", "warehouse_id", "carrier", "batch_id", "num_packages", "destination_region")
    )
