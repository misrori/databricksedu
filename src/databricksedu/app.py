"""The in-notebook app: start(), present(), read()."""
import base64
import gzip
import html as _html
import json

from . import catalog
from ._version import __version__

DEFAULT_HEIGHT = 820
SITE_URL = "https://misrori.github.io/databricksedu/"

# Hand-made extras that live on the website (site/extras/); the app links to them.
EXTRAS = [
    {"id": "delta-storyboard", "icon": "🗺️", "title": "Delta Lake storyboard",
     "desc": "An interactive board: beach vs pool, buckets, Unity Catalog, ACID letter by letter, data layout (partitioning, Z-ORDER, liquid clustering), Iceberg compatibility, open data sharing, a storage path decoder and a Delta table simulator with file statistics and data skipping.", "module": "delta-table-anatomy"},
    {"id": "optimization-storyboard", "icon": "⚡", "title": "Spark optimization storyboard",
     "desc": "Query plans, AQE, statistics, OPTIMIZE and VACUUM, broadcast and sort-merge joins, query profile, Photon.", "module": "optimizing-spark-code"},
    {"id": "governance-storyboard", "icon": "🛡️", "title": "Governance storyboard",
     "desc": "Account, workspaces, groups and service principals, the namespace, grants, dynamic views, row filters, masks and ABAC, with six small SQL labs.", "module": "row-filters-column-masks"},
    {"id": "dataprep-storyboard", "icon": "🧪", "title": "Data preparation storyboard",
     "desc": "The ML data prep workflow: cleaning, outliers, splits and sampling, imputation, encoding, scaling and Spark ML pipelines, with a lab that runs them on one table.", "module": "preprocessing-pipelines"},
    {"id": "lakeflow-storyboard", "icon": "🌀", "title": "Lakeflow storyboard",
     "desc": "The Lakeflow family side by side: Connect gets data in, Spark Declarative Pipelines build the graph from a folder of transformations, Jobs orchestrate everything (DAGs, triggers, parameters, repair runs).", "module": "lakeflow-jobs-recap"},
    {"id": "streaming-storyboard", "icon": "🌊", "title": "Streaming storyboard",
     "desc": "Structured Streaming one simulator at a time: triggers on a time axis, checkpoints, event time, tumbling, sliding and session windows, the watermark, append / update / complete batch by batch, joins and monitoring, with a stream lab.", "module": "streaming-output-modes"},
    {"id": "pipelines-storyboard", "icon": "🔀", "title": "Pipelines storyboard",
     "desc": "Lakeflow Spark Declarative Pipelines: flows and checkpoints, multi-flow vs UNION, streaming tables vs materialized views, multiplex, sinks and Iceberg, expectations, quarantine and AUTO CDC.", "module": "sdp-flows"},
    {"id": "ingestion-storyboard", "icon": "🔌", "title": "Ingestion storyboard",
     "desc": "Lakeflow Connect: pick an ingestion option, re-run four file loaders, read_files options and rescued data, Auto Loader schema evolution modes, JSON as STRING, STRUCT or VARIANT, MERGE INTO upserts and managed connectors.", "module": "lc-ingestion-menu"},
    {"id": "jobs-storyboard", "icon": "🕸️", "title": "Lakeflow Jobs storyboard",
     "desc": "Build a DAG and repair a failed run, Run if conditions, If/else and For each, parameters and dynamic value references, Quartz cron, file arrival and table update triggers, retries, timeouts and queueing.", "module": "lj-jobs-and-dags"},
    {"id": "sdp-storyboard", "icon": "🧪", "title": "Declarative Pipelines lab bench",
     "desc": "Incremental runs and full refresh, expectations that warn, drop or fail, the event log, AUTO CDC as SCD Type 1 and 2, triggered vs continuous and development vs production.", "module": "sdp-why-declarative"},
    {"id": "devops-storyboard", "icon": "🚢", "title": "DevOps storyboard",
     "desc": "The testing pyramid, pytest on PySpark transforms, branches and pull requests, REST requests to a simulated workspace, PAT vs OAuth, the Databricks CLI, bundles per target and CI/CD to production.", "module": "dv-devops-for-data"},
    {"id": "privacy-storyboard", "icon": "🔏", "title": "Data privacy storyboard",
     "desc": "Privacy on Databricks one simulator at a time: classify personal data, see one table as three people under row filters, masks, ABAC policies and views, compare masking, hashing, tokenization and encryption, erase a person with REORG PURGE and VACUUM, and answer the auditor from system tables.", "module": "dp-access-controls-demo"},
    {"id": "performance-storyboard", "icon": "🏎️", "title": "Performance storyboard",
     "desc": "Animated simulators for Databricks performance: the Spark engine, how a table's Parquet files arrive, get compacted and carry statistics, liquid clustering, shuffles, broadcast hash join and sort-merge join step by step, join types and strategies, skew, spill and row explosion, Python UDFs and the driver, Photon, serverless, caching, the query profile and cost.", "module": "po-performance-landscape"},
    {"id": "workspace-api-storyboard", "icon": "🛰️", "title": "Workspace API storyboard",
     "desc": "Control a workspace from your laptop: one REST request taken apart, PAT vs OAuth, the CLI as a wrapper over the REST API, the Python SDK creating a job and running SQL, and VS Code with the Databricks extension.", "module": "workspace-remote-control"},
    {"id": "bundles-storyboard", "icon": "📦", "title": "Bundles storyboard",
     "desc": "Declarative Automation Bundles step by step: a clickable databricks.yml, resources turned into API calls, variable precedence, target merging, development and production mode, deploy state, templates and CI/CD with GitHub Actions.", "module": "bundle-yaml-anatomy"},
    {"id": "databricks-story", "icon": "🎨", "title": "The Databricks story",
     "desc": "An animated sketch story: from one machine to a data + AI platform.", "module": "databricks-story"},
    {"id": "broadcast-hash-join", "icon": "🎬", "title": "Broadcast hash join",
     "desc": "A whiteboard animation: how a small table travels to every worker.", "module": "broadcast-hash-join"},
    {"id": "optimize-vacuum", "icon": "🧹", "title": "OPTIMIZE & VACUUM",
     "desc": "A slide deck about the small-file problem and how Delta cleans it up.", "module": "small-files-problem"},
]


def _datasets():
    from . import data
    return {n: {k: v for k, v in data.describe(n).items() if k in ("name", "title", "icon", "summary")} for n in data.NAMES}


def _js_json(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def page(route="home", height=DEFAULT_HEIGHT, bar=False, only=None, compress=True, web=False):
    """The whole app as one self-contained HTML document.

    only       list of module ids to include (default: everything)
    compress   False embeds the content uncompressed (bigger page, works in very old browsers)
    web        True for the public website: the app fills the browser window, extras use relative links
    """
    cats, content = [], {}
    for c in catalog.categories():
        mods = [m for m in c["modules"] if only is None or m["id"] in only]
        if not mods:
            continue
        cats.append({"id": c["id"], "title": c["title"], "icon": c["icon"], "desc": c.get("desc", ""),
                     "cta": bool(c.get("cta")), "modules": mods})
        for m in mods:
            blob = catalog.web_blob(m["id"])
            content[m["id"]] = {"z": blob} if compress else {
                "j": json.loads(gzip.decompress(base64.b64decode(blob)).decode("utf-8"))}
    courses = []
    for c in catalog.courses():
        lessons = [m for m in c["modules"] if only is None or m["id"] in only]
        for m in lessons:
            blob = catalog.web_blob(m["id"])
            content[m["id"]] = {"z": blob} if compress else {
                "j": json.loads(gzip.decompress(base64.b64decode(blob)).decode("utf-8"))}
        keep = {k: v for k, v in c.items() if k not in ("workspace_files", "modules", "setup")}
        setup = {k: v for k, v in c["setup"].items() if k not in ("notes", "extra_files")}
        setup["extra_files"] = [f["path"] for f in c["setup"].get("extra_files", [])]
        setup["workspace_files"] = sorted(c.get("workspace_files", {}))
        courses.append(dict(keep, setup=setup, modules=lessons))
    extras = [dict(x, url=("extras/%s/" % x["id"]) if web else "%sextras/%s/" % (SITE_URL, x["id"])) for x in EXTRAS]
    data = {"version": __version__, "cfg": {"route": route, "height": height, "bar": bool(bar), "web": bool(web),
                                            "page": bool(web), "site": SITE_URL},
            "categories": cats, "content": content, "extras": extras,
            "tracks": catalog.tracks(), "courses": courses,
            "datasets": _datasets()}
    css = catalog.asset("dbx.css") + catalog.asset("viz.css") + catalog.asset("app.css")
    js = catalog.asset("viz.js") + "\n" + catalog.asset("quiz.js") + "\n" + catalog.asset("app.js")
    return ('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width, initial-scale=1"><title>databricksedu</title>'
            '<meta name="description" content="Bite-sized Databricks lessons: animated slides, notes, notebooks '
            'with exercises and seeded demo data.">'
            "<style>" + css + "</style></head><body>"
            '<div id="dbe" style="height:%dpx"></div>' % height
            + "<script>window.DBE=" + _js_json(data) + ";</script><script>" + js + "</script></body></html>")


# ------------------------------------------------------------------ displaying HTML
def _ipython():
    try:
        from IPython import get_ipython
        return get_ipython()
    except Exception:
        return None


def _databricks_display_html():
    ip = _ipython()
    if ip is not None and callable(ip.user_ns.get("displayHTML")):
        return ip.user_ns["displayHTML"]
    try:
        import os
        if os.environ.get("DATABRICKS_RUNTIME_VERSION"):
            from databricks.sdk.runtime import displayHTML
            return displayHTML
    except Exception:
        pass
    return None


def iframe(doc, height):
    """Wrap a full HTML document in an iframe (used outside Databricks, where output is not isolated)."""
    return ('<iframe data-dbe="1" srcdoc="%s" style="width:100%%;height:%dpx;border:0;border-radius:14px" '
            'allow="fullscreen; clipboard-write" allowfullscreen></iframe>' % (_html.escape(doc, quote=True), height + 4))


def display_html(doc, height=DEFAULT_HEIGHT, fallback_browser=True, framed=True):
    """Show an HTML document: displayHTML on Databricks, an iframe in Jupyter, the browser otherwise."""
    dbx = _databricks_display_html()
    if dbx is not None:
        dbx(doc)
        return "databricks"
    ip = _ipython()
    if ip is not None and getattr(ip, "kernel", None) is not None:
        from IPython.display import HTML, display
        display(HTML(iframe(doc, height) if framed else doc))
        return "jupyter"
    if fallback_browser:
        import os
        import tempfile
        import webbrowser
        path = os.path.join(tempfile.mkdtemp(prefix="databricksedu_"), "databricksedu.html")
        with open(path, "w", encoding="utf-8") as f:
            f.write(doc)
        webbrowser.open("file://" + path)
        print("Opened %s in your browser." % path)
        return "browser"
    return None


# ------------------------------------------------------------------ the save bar (ipywidgets)
def _save_bar(target=None):
    """A small row of real buttons above the app: choose what to save, press the button."""
    import ipywidgets as W
    from . import workspace

    options = [("Everything (all modules)", "all")]
    for c in catalog.courses():
        options.append(("🎓 Course: %s (install with its Classroom Setup)" % c["title"], "course:" + c["id"]))
    for c in catalog.categories():
        options.append(("%s %s: the whole track (%d modules)" % (c["icon"], c["title"], len(c["modules"])), c["id"]))
        options += [("      %s %s" % (m["icon"], m["title"]), m["id"]) for m in c["modules"]]
    state = {"clients": None, "error": None}
    try:                                   # connect now, while the cell is running and auth is available
        state["clients"] = workspace.connect()
    except Exception as exc:
        state["error"] = exc
    default = target or ("/Workspace/Users/%s/%s" % (state["clients"].user, workspace.DEFAULT_FOLDER)
                         if state["clients"] else "")
    what = W.Dropdown(options=options, value=options[1][1] if len(options) > 1 else "all",
                      layout=W.Layout(width="420px"))
    folder = W.Text(value=default, placeholder="/Workspace/Users/<you>/databricksedu",
                    layout=W.Layout(width="380px"))
    button = W.Button(description="Save to workspace", icon="save", button_style="danger",
                      layout=W.Layout(width="190px"))
    status = W.HTML()
    label = W.HTML('<b style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px">💾 Save to '
                   'workspace</b>')

    def note(text, color="#475569"):
        status.value = ('<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:13px;'
                        'color:%s;padding:2px 0">%s</div>' % (color, text))

    def on_click(_):
        button.disabled = True
        note("Saving…")
        try:
            if state["clients"] is None:
                state["clients"] = workspace.connect()
            if what.value.startswith("course:"):
                r = workspace.install_course(what.value[7:], target=folder.value.strip() or None,
                                             clients=state["clients"], quiet=True)
                results = [{"title": r["title"] + " (start with 00 - Course Overview)", "url": r["url"], "folder": r["folder"]}]
            else:
                results = workspace.save(what.value, target=folder.value.strip() or None,
                                         clients=state["clients"], quiet=True)
            status.value = workspace.links_html(results)
        except Exception as exc:
            note("Could not save from the button (%s: %s). Run this in a cell instead: "
                 "<code>databricksedu.save(\"%s\")</code>" % (type(exc).__name__, _html.escape(str(exc))[:300],
                                                             what.value), "#B91C1C")
        finally:
            button.disabled = False

    button.on_click(on_click)
    if state["error"] is not None:
        note("Workspace connection is not available here, so the button may not work. "
             "<code>databricksedu.save(...)</code> does the same from a cell.")
    return W.VBox([W.HBox([label, what, folder, button], layout=W.Layout(align_items="center", flex_flow="row wrap")),
                   status])


# ------------------------------------------------------------------ public API
def start(route="home", ui="auto", height=DEFAULT_HEIGHT, target=None, compress=True):
    """Open the databricksedu app in the notebook.

    route     "home" (the academy), "track/<id>", "course/<id>", "library", "cat/<category id>", "storyboards",
              "slides/<module id>" or "doc/<module id>"
    ui        "auto": the app plus a Save-to-workspace button bar (needs ipywidgets and a workspace)
              "html": only the app (saving is done with databricksedu.save(...) from a cell)
    height    height of the app window in pixels (the ↕ button in the app changes it too)
    target    workspace folder for the Save bar (default /Workspace/Users/<you>/databricksedu)
    """
    if ui not in ("auto", "html"):
        raise ValueError('ui must be "auto" or "html"')
    bar = None
    ip = _ipython()
    if ui == "auto" and ip is not None and getattr(ip, "kernel", None) is not None:
        try:
            bar = _save_bar(target)
        except Exception:
            bar = None
    if bar is not None:
        from IPython.display import display
        display(bar)
    display_html(page(route=route, height=height, bar=bar is not None, compress=compress), height)


def _one(module, mode, height):
    _, m = catalog.resolve(module)[0] if len(catalog.resolve(module)) == 1 else (None, None)
    if m is None:
        raise ValueError("present() and read() take one module id. Run databricksedu.modules() to list them.")
    display_html(page(route="%s/%s" % (mode, m["id"]), height=height), height)


def present(module, height=DEFAULT_HEIGHT):
    """Play the animated slides of one module."""
    _one(module, "slides", height)


def read(module, height=DEFAULT_HEIGHT):
    """Open one module as a scrolling document (the rendered Markdown notes)."""
    _one(module, "doc", height)


# ------------------------------------------------------------------ simulators in a notebook cell
def sim_page(target, height=640):
    """A storyboard frame as one self-contained HTML page (scripts and styles inlined, no iframe)."""
    import os
    board, _, scene = str(target).partition("#")
    url = "%sextras/%s/#%s" % (SITE_URL, board, scene)
    path = os.path.join(catalog._CONTENT, "sims", board + ".html.gz")
    if not os.path.exists(path):
        return None, url
    with open(path, "rb") as f:
        page = gzip.decompress(f.read()).decode("utf-8")
    h = int(height)
    opts = "<script>window.SB_EMBED_OPTS=%s;</script>" % _js_json({"mode": "one", "scene": scene, "url": url})
    # the notebook sizes the output to the page, so the page needs a real height (the board uses 100vh / fixed)
    fit = ("<style>html.embed,html.embed body{height:%dpx!important;overflow:hidden}"
           "html.embed #win{position:absolute!important;height:%dpx!important}"
           "html.embed .window{height:%dpx!important;width:100%%!important}</style>" % (h, h, h))
    page = page.replace("<head>", "<head>" + opts, 1).replace("</body>", fit + "</body>", 1)
    return page, url


def sim(target, height=640):
    """Show one interactive storyboard frame in the notebook: databricksedu.sim("ingestion-storyboard#menu")."""
    page, url = sim_page(target, height)
    if page is None:
        page = ('<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px">'
                '<iframe src="%s" style="width:100%%;height:%dpx;border:0;border-radius:14px"></iframe>'
                '<div>If the frame stays empty, <a href="%s" target="_blank">open the simulator in a new tab ↗</a>.</div></div>'
                % (_html.escape(url.replace("/#", "/?embed=one#")), int(height), _html.escape(url)))
    if display_html(page, height=int(height), fallback_browser=True) is None:
        print("Open the simulator: %s" % url)
