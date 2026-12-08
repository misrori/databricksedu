# Course helpers: create, run and find the pipelines of this course with the Databricks SDK
import os, re, shutil, time
from databricks.sdk import WorkspaceClient

w = WorkspaceClient()                      # in a notebook: no host or token needed
USER = re.sub(r"[^a-z0-9]+", "_", w.current_user.me().user_name.split("@")[0].lower())

def _course_dir():
    # the workspace folder of this notebook: pipelines/ was installed next to it
    try:
        nb = dbutils.notebook.entry_point.getDbutils().notebook().getContext().notebookPath().get()
        return "/Workspace" + nb.rsplit("/", 1)[0]
    except Exception:
        return os.getcwd()

COURSE_DIR = _course_dir()

def _name(key):
    return f"dbxedu_sdpx_{USER}_{key}"

def find_pipeline(key):
    """The id of the course pipeline <key>, or None."""
    name = _name(key)
    for p in w.pipelines.list_pipelines(filter=f"name LIKE '{name}'"):
        if p.name == name:
            return p.pipeline_id
    return None

def make_pipeline(key, folder, conf=None):
    """Create or update the pipeline dbxedu_sdpx_<you>_<key> from pipelines/<folder>. Returns its id."""
    root = f"{COURSE_DIR}/pipelines/{folder}"
    if not os.path.isdir(root):
        raise FileNotFoundError(f"{root} not found: install the course again or check the folder name")
    settings = {
        "name": _name(key), "catalog": CATALOG, "schema": SCHEMA, "root_path": root,
        "libraries": [{"glob": {"include": f"{root}/**"}}],
        "configuration": {"source": VOLUME_PATH, "catalog": CATALOG, "schema": SCHEMA, **(conf or {})},
        "serverless": True, "development": True, "continuous": False, "channel": "CURRENT",
        "event_log": {"catalog": CATALOG, "schema": SCHEMA, "name": f"sdpx_{key}_event_log"},
    }
    pid = find_pipeline(key)
    if pid:
        w.api_client.do("PUT", f"/api/2.0/pipelines/{pid}", body={"id": pid, **settings})
        print("updated pipeline", settings["name"])
    else:
        pid = w.api_client.do("POST", "/api/2.0/pipelines", body=settings)["pipeline_id"]
        print("created pipeline", settings["name"])
    print(f"   {w.config.host.rstrip('/')}/pipelines/{pid}")
    return pid

def run_pipeline(pipeline_id, validate_only=False, full_refresh=False, timeout_min=30):
    """Start an update (or a dry run), wait for it, return the final state: COMPLETED, FAILED or CANCELED."""
    uid = w.pipelines.start_update(pipeline_id, validate_only=validate_only, full_refresh=full_refresh).update_id
    what = "dry run" if validate_only else ("full refresh" if full_refresh else "update")
    print(f"{what} started", uid, end="", flush=True)
    t0, state = time.time(), None
    while time.time() - t0 < timeout_min * 60:
        state = w.pipelines.get_update(pipeline_id, uid).update.state.value
        if state in ("COMPLETED", "FAILED", "CANCELED"):
            break
        print(".", end="", flush=True)
        time.sleep(10)
    print(f" {state} after {int(time.time() - t0)} s")
    if state == "FAILED":
        print("   open the pipeline page for the error:", f"{w.config.host.rstrip('/')}/pipelines/{pipeline_id}")
    return state

def add_source_file(name, folder):
    """Copy pipelines/_extras/<name> into pipelines/<folder>/: the pipeline picks it up at its next update."""
    src, dst = f"{COURSE_DIR}/pipelines/_extras/{name}", f"{COURSE_DIR}/pipelines/{folder}/{name}"
    shutil.copyfile(src, dst)
    print(f"copied {name} into pipelines/{folder}/")

def drop_pipeline(key):
    """Delete the course pipeline <key> (its streaming tables and materialized views go with it). Sink tables stay."""
    pid = find_pipeline(key)
    if pid:
        w.pipelines.delete(pid)
        print("deleted pipeline", _name(key))
    else:
        print("no pipeline", _name(key))

print("helpers ready: make_pipeline, run_pipeline, find_pipeline, add_source_file, drop_pipeline | COURSE_DIR =", COURSE_DIR)
