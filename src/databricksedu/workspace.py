"""Turn the packaged cells into Databricks notebooks and copy them into the workspace."""
import base64
import json
import re

from . import catalog
from . import catalog as _catalog_mod

DEFAULT_FOLDER = "databricksedu"


# ------------------------------------------------------------------ notebook source
def _magic(text):
    return "\n".join("# MAGIC " + line if line else "# MAGIC" for line in text.splitlines())


_CSS_JS = {}


def _css_loader(with_viz):
    """A script that adds the stylesheet. Databricks runs the scripts of a %md-sandbox cell, but its
    Markdown pass can break a long <style> block (CSS is full of * and _); base64 has neither."""
    if with_viz not in _CSS_JS:
        css = catalog.asset("dbx.css") + (catalog.asset("viz.css") if with_viz else "")
        b64 = base64.b64encode(css.encode("utf-8")).decode("ascii")
        b64 = "'+\n'".join(b64[i:i + 400] for i in range(0, len(b64), 400))     # short lines
        _CSS_JS[with_viz] = ("(function(){var b=atob('%s'),u=new Uint8Array(b.length);"
                             "for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);"
                             "var s=document.createElement('style');s.textContent=new TextDecoder('utf-8').decode(u);"
                             "(document.head||document.documentElement).appendChild(s);})();\n" % b64)
    return _CSS_JS[with_viz]


def _sandbox(cell):
    """A %md-sandbox cell. No blank lines (they would end the HTML block) and no bare $ (KaTeX)."""
    body = cell["h"].replace("$", "&#36;")
    body = "\n".join(line if line.strip() else "<span></span>" for line in body.splitlines())
    out = "%md-sandbox\n<div class=\"dbx\">\n" + body + "\n</div>"
    script = _css_loader(bool(cell.get("viz")))
    if cell.get("viz"):
        script += catalog.asset("viz.js") + "\nDBXViz.init(document, {autoplay: true});\n"
    if cell.get("quiz"):
        quiz = json.dumps(cell["quiz"], ensure_ascii=False).replace("$", "\\u0024").replace("</", "<\\/")
        script += catalog.asset("quiz.js") + "\ndbxQuiz('dbxquiz', " + quiz + ");\n"
    out += "\n<script>\n" + script.replace("$", "\\u0024") + "</script>"
    return out


def notebook_source(cells):
    """Cells -> Databricks notebook source (Python notebook with %md-sandbox and %sql cells)."""
    parts = []
    for cell in cells:
        kind = cell["k"]
        title = "# DBTITLE 1,%s\n" % cell["t"].replace("\n", " ") if cell.get("t") else ""
        if kind == "md":
            parts.append(_magic(_sandbox(cell)))
        elif kind == "pip":
            parts.append("# DBTITLE 1,Run this first: install databricksedu\n# MAGIC %pip install -q databricksedu")
        elif kind == "magic":
            parts.append(title + _magic(cell["c"]))
        elif kind == "sql":
            parts.append(title + _magic("%sql\n" + cell["c"]))
        else:
            parts.append(title + cell["c"])
    return "# Databricks notebook source\n" + "\n\n# COMMAND ----------\n\n".join(parts) + "\n"


def _safe(name):
    return re.sub(r'[\\/:*?"<>|]+', " ", name).strip()


def files_for(category, module):
    """[(relative path, kind, text)] for one module. kind is 'notebook' or 'file'."""
    bundle = catalog.notebook_bundle(module["id"])
    folder = "%s/%s" % (_safe(category["title"]), _safe("%02d %s" % (module.get("n", 0), module["title"])))
    out = [("%s/%s" % (folder, _safe(nb["name"])), "notebook", notebook_source(nb["cells"]))
           for nb in bundle["notebooks"]]
    out.append(("%s/%s.md" % (folder, module["id"]), "file", bundle["md"]))
    return folder, out


# ------------------------------------------------------------------ workspace client
class _Clients(object):
    """Workspace clients. The second one pins the token seen while a cell was running, so that
    button callbacks (which run outside a cell) can still authenticate."""

    def __init__(self):
        from databricks.sdk import WorkspaceClient
        self.primary = WorkspaceClient()
        self.pinned = None
        self.user = self.primary.current_user.me().user_name
        self.host = (self.primary.config.host or "").rstrip("/")
        try:
            auth = self.primary.config.authenticate().get("Authorization", "")
            if auth.lower().startswith("bearer ") and self.host:
                self.pinned = WorkspaceClient(host=self.host, token=auth[7:])
        except Exception:
            pass

    def call(self, fn):
        try:
            return fn(self.primary)
        except Exception:
            if self.pinned is None:
                raise
            return fn(self.pinned)


def connect():
    return _Clients()


def save(what="all", target=None, overwrite=True, include_notes=True, clients=None, quiet=False):
    """Copy modules into your workspace as notebooks.

    what       "all", a track id ("data-engineering"), or a module id ("delta-table-anatomy")
    target     workspace folder; default /Workspace/Users/<you>/databricksedu
    Returns a list of {"title", "folder", "url", "files"} dicts, one per module.
    """
    from databricks.sdk.service.workspace import ImportFormat, Language

    selected = catalog.resolve(what)
    clients = clients or connect()
    base = (target or "/Workspace/Users/%s/%s" % (clients.user, DEFAULT_FOLDER)).rstrip("/")
    results = []
    for category, module in selected:
        folder, files = files_for(category, module)
        full = "%s/%s" % (base, folder)
        clients.call(lambda w: w.workspace.mkdirs(full))
        saved = []
        for rel, kind, text in files:
            path = "%s/%s" % (base, rel)
            payload = base64.b64encode(text.encode("utf-8")).decode("ascii")
            if kind == "notebook":
                clients.call(lambda w: w.workspace.import_(path=path, content=payload, format=ImportFormat.SOURCE,
                                                           language=Language.PYTHON, overwrite=overwrite))
            elif include_notes:
                try:
                    clients.call(lambda w: w.workspace.import_(path=path, content=payload, format=ImportFormat.RAW,
                                                               overwrite=overwrite))
                except Exception:
                    continue            # notes are a bonus: never fail the save because of them
            else:
                continue
            saved.append(path)
        url = None
        try:
            oid = clients.call(lambda w: w.workspace.get_status(full).object_id)
            url = "%s/browse/folders/%s" % (clients.host, oid) if clients.host else None
        except Exception:
            pass
        results.append({"title": module["title"], "folder": full, "url": url, "files": saved})
        if not quiet:
            print("saved  %s  ->  %s" % (module["title"], full))
    if not quiet:
        _show_links(results)
    return results


def links_html(results):
    rows = "".join(
        '<div style="margin:3px 0">&#9989; <b>%s</b>: %s</div>'
        % (r["title"], '<a href="%s" target="_blank">%s</a>' % (r["url"], r["folder"]) if r["url"] else r["folder"])
        for r in results)
    return ('<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;padding:10px 14px;'
            'border-radius:12px;background:#ECFDF3;border:1px solid #A7F3D0;color:#065F46">'
            '<b>Saved %d module(s) to your workspace.</b>%s</div>' % (len(results), rows))


def _show_links(results):
    from .app import display_html
    try:
        display_html(links_html(results), fallback_browser=False)
    except Exception:
        pass


# ------------------------------------------------------------------ courses
def _setup_code(course, catalog=None, schema=None, volume=None):
    """The visible setup cell: config + one call per thing it creates."""
    s = course["setup"]
    lines = ["from databricksedu import classroom, data", "",
             "# Your lab environment: change these if you want another place",
             'CATALOG = %s   # None = the default catalog of your workspace' % ('"%s"' % catalog if catalog else "None"),
             'SCHEMA  = "%s"   # created if it does not exist' % (schema or s["schema"]),
             'VOLUME  = "%s"   # raw files and stream checkpoints' % (volume or s.get("volume", "landing")), "",
             'DA = classroom.connect(CATALOG, SCHEMA, VOLUME, course="%s")   # CREATE SCHEMA / VOLUME IF NOT EXISTS, then USE them'
             % course["id"]]
    from . import data as _data
    for name in s.get("datasets", []):
        tabs = ", ".join(t["name"] for t in _data.describe(name)["tables"])
        lines.append('DA.tables("%s")   # Delta tables: %s' % (name, tabs))
    for f in s.get("files", []):
        args = '"%s", folder="%s", n_files=%d' % (f["dataset"], f["folder"], int(f.get("n_files", 1)))
        if f.get("fmt", "csv") != "csv":
            args += ', fmt="%s"' % f["fmt"]
        if f.get("rows_per_file"):
            args += ", rows_per_file=%d" % int(f["rows_per_file"])
        lines.append("DA.files(%s)   # raw %s files in <volume>/%s/" % (args, f.get("fmt", "csv").upper(), f["folder"]))
    if s.get("extra_files"):
        lines.append("DA.hand_made_files()   # %s" % ", ".join(f["path"] for f in s["extra_files"]))
    lines += ["", "CATALOG, SCHEMA, VOLUME_PATH = DA.catalog, DA.schema, DA.volume_path"]
    return "\n".join(lines)


def _course_tables(course):
    from . import data as _data
    return [t["name"] for name in course["setup"].get("datasets", []) for t in _data.describe(name)["tables"]]


def _needs(course, cells):
    """Which course tables, landing folders and hand-made files a notebook's code mentions."""
    code = "\n".join(c.get("c", "") for c in cells if c["k"] in ("py", "sql", "magic") and not c.get("sim"))
    word = lambda w: re.search(r"(?<![\w.])%s(?!\w)" % re.escape(w), code) is not None
    ref = lambda p: re.search(r"""["'/]%s(?=["'/])""" % re.escape(p.strip("/")), code) is not None  # "x", /x/, x/'...
    tables = [t for t in _course_tables(course) if word(t)]
    folders = [f["folder"] for f in course["setup"].get("files", []) if ref(f["folder"])]
    files = []
    for f in course["setup"].get("extra_files", []):
        folder = f["path"].rsplit("/", 1)[0]
        if f["path"] in code:
            files.append(f["path"])
        elif ref(folder) and folder not in files:
            files.append(folder)
    return tables, folders, files


def _check_code(course, needs):
    """The first code cell of a course notebook: a few lines that check (not create) the classroom."""
    tables, folders, files = needs
    args = ['"%s"' % course["id"]]
    if tables:
        args.append("tables=[%s]" % ", ".join('"%s"' % t for t in tables))
    if folders:
        args.append("folders=[%s]" % ", ".join('"%s"' % f for f in folders))
    if files:
        args.append("files=[%s]" % ", ".join('"%s"' % f for f in files))
    call = "DA = classroom.check(" + ", ".join(args) + ")"
    if len(call) > 110:
        call = "DA = classroom.check(" + (",\n" + " " * len("DA = classroom.check(")).join(args) + ")"
    return "\n".join([
        "from databricksedu import classroom, data", "",
        "# 00 - Classroom Setup made the data once and noted where. This finds it, checks it and shows it:",
        call,
        "CATALOG, SCHEMA, VOLUME_PATH = DA.catalog, DA.schema, DA.volume_path"])


def _check_md(course, needs):
    tables, folders, files = needs
    uses = ["<code>%s</code>" % _html_escape(t) for t in tables] + ["<code>%s/</code>" % _html_escape(f) for f in folders] \
        + ["<code>%s</code>" % _html_escape(f) for f in files]
    return ('<div class="sec-head"><span class="sec-num">▶</span><span class="sec-icon">🏫</span><h2>Check the classroom '
            'setup</h2></div><p>The data of this course is made once, by <b>00 - Classroom Setup</b>, which also notes '
            'where it put it. The next cell only checks it and sets <code>CATALOG</code>, <code>SCHEMA</code>, '
            '<code>VOLUME_PATH</code> and <code>DA</code>: if everything is there it shows the data this notebook works with (columns, a few rows, the raw '
            'files), and you can go on. If something is missing, it links to the Classroom Setup and stops: run that '
            'notebook, then come back.</p>%s' % ("<p>This notebook uses: %s.</p>" % ", ".join(uses) if uses else ""))


def _setup_md(course):
    s = course["setup"]
    items = ['<li><code>classroom.connect(...)</code> creates your schema and volume if they are missing and makes them the '
             'current ones, so plain table names work.</li>']
    if s.get("datasets"):
        items.append('<li><code>DA.tables(...)</code> generates the demo tables (%s) with a fixed seed, so your numbers match '
                     'the lesson.</li>' % ", ".join(_html_escape(d) for d in s["datasets"]))
    if s.get("files"):
        items.append('<li><code>DA.files(...)</code> writes raw files into the volume, like a source system delivering them. '
                     '<code>DA.land(folder)</code> later drops a new batch.</li>')
    if s.get("extra_files"):
        items.append('<li><code>DA.hand_made_files()</code> writes small hand-made files (bad rows, nested JSON, ...) the '
                     'lessons use.</li>')
    return ('<div class="sec-head"><span class="sec-num">▶</span><span class="sec-icon">🏫</span><h2>Lab environment</h2></div>'
            '<p>The next cell prepares everything this notebook needs. Every call is safe to re-run: the first run creates, '
            'later runs only check (a second).</p><ul>%s</ul>' % "".join(items))


_RUN_SETUP_MD = ('<div class="sec-head"><span class="sec-num">▶</span><span class="sec-icon">🏫</span><h2>Load the classroom '
                 'setup</h2></div><p>The next cell runs <b>00 - Classroom Setup</b> inside this notebook. You get its '
                 'settings (your catalog and the schema names) and its helper functions. It creates nothing twice: '
                 'what already exists is only checked. Run <b>00 - Classroom Setup</b> on its own first, once, '
                 'after you typed your catalog into it.</p>')


def _course_cells(cells, course, kind="lesson"):
    """A module's notebook cells, adapted to a course: no per-module data setup, a check of the classroom instead."""
    if kind == "setup":
        return list(cells)                              # the hand-written Classroom Setup itself
    out, done = [], False
    if course.get("own_setup"):
        block = [{"k": "md", "h": _RUN_SETUP_MD},
                 {"k": "magic", "t": "🏫 Load the classroom setup: settings and helper functions",
                  "c": '%%run "./%s"' % SETUP_NOTEBOOK}]
    else:
        needs = _needs(course, cells)
        block = [{"k": "md", "h": _check_md(course, needs)},
                 {"k": "py", "t": "🏫 Check the classroom setup and show the data of this notebook",
                  "c": _check_code(course, needs)}]
    if not any(c["k"] in ("py", "sql", "magic") and not c.get("present") and not c.get("sim") for c in cells):
        block = []                                      # nothing runs on data here (a quiz-only exam): no check
    for cell in cells:
        if cell.get("setup"):
            continue                                    # data.create(... FILL_IN ...) is done by the setup cell
        if cell.get("setup_md"):
            name = cell["setup_md"]
            out.append({"k": "md", "h": cell.get("head", "") + (
                '<div class="tryit"><span style="font-size:22px">🏫</span><div><b>The data is ready.</b> '
                '00 - Classroom Setup created the <code>%s</code> tables in your schema, and the check cell at the top of '
                'this notebook confirmed them. Plain table names work in the next cells.</div></div>' % _html_escape(name))})
            continue
        out.append(cell)
        if cell["k"] == "pip" and not done:
            out += block
            done = True
    if not done:
        out[1:1] = [{"k": "pip"}] + block
    return out


def _html_escape(s):
    import html
    return html.escape(str(s))


def _overview_notebook(course, setup_code):
    s = course["setup"]
    hero = ('<div class="hero"><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div class="hero-in">'
            '<div class="kicker">%s · start here</div><h1><span class="hero-icon">🏫</span>Classroom Setup</h1>'
            '<p class="sub">Run this notebook first. It creates your lab environment (a schema, a volume for raw files) and '
            'all the data of the course, and shows what was made. Every other notebook starts with a quick check of '
            'what is made here, and sends you back here if something is missing.</p></div></div>' % _html_escape(course["title"]))
    return [
        {"k": "md", "h": hero},
        {"k": "pip"},
        {"k": "md", "h": _setup_md(course)},
        {"k": "py", "t": "🏫 Lab environment: catalog, schema, volume and data", "c": setup_code},
        {"k": "md", "h": '<div class="sec-head"><span class="sec-num">02</span><span class="sec-icon">🗃️</span><h2>What we '
                         'generated, and why</h2></div><p>The report lists every table with its row count and every raw file '
                         'in the volume.</p>' + (s.get("notes_html") or "")},
        {"k": "py", "t": "📋 Show the tables and files of the course", "c": "DA.report()"},
        {"k": "md", "h": '<div class="sec-head"><span class="sec-num">03</span><span class="sec-icon">🛠️</span><h2>Handy '
                         'helpers</h2></div><ul><li><code>DA.land("folder")</code> drops new files into a landing folder, as if '
                         'the source system delivered another batch.</li><li><code>DA.reset()</code> rebuilds all tables and files '
                         'from scratch.</li><li><code>DA.cleanup()</code> removes the course tables and files; '
                         '<code>DA.cleanup(drop_schema=True)</code> drops the whole schema.</li></ul>'},
        {"k": "py", "t": "♻️ Optional: rebuild everything from scratch", "c": "# DA.reset()"},
    ]


OVERVIEW_NOTEBOOK = "00 - Course Overview"
SETUP_NOTEBOOK = "00 - Classroom Setup"
_KIND = {"setup": ("🏫", "Setup"), "lesson": ("📖", "Lesson"), "demo": ("🧪", "Demo"), "lab": ("✍️", "Lab"), "exam": ("🎯", "Final exam")}


def _course_notebooks(course):
    """[(notebook name, item, entry, kind)] in course order: what the overview lists."""
    out = []
    for it in course["items"]:
        entry = catalog_entry(it["id"])
        kind = it.get("kind", "lesson")
        title = re.sub(r"^(demo|lab|lesson|final exam|exam)\s*:\s*", "", entry["title"], flags=re.I)
        for k, _ in enumerate(entry.get("notebooks") or [None]):
            if kind == "setup":
                if k:
                    continue
                name, kk = SETUP_NOTEBOOK, "setup"
            elif kind == "exam":
                name, kk = "%02d - Final Exam - %s" % (it["n"], title), "exam"
            elif k == 0:
                name, kk = "%02d - %s - %s" % (it["n"], {"lab": "Lab", "demo": "Demo"}.get(kind, "Lesson"), title), kind
            else:
                name, kk = "%02dL - Lab - %s" % (it["n"], title), "lab"
            out.append((_safe(name), it, entry, kk, k))
    return out


def _overview_cells(course, links=None):
    """00 - Course Overview: what the course is, then every notebook (a link when known) with what you do in it."""
    links = links or {}
    a = lambda name, label: ('<a href="%s" target="_blank">%s</a>' % (_html_escape(links[name]), label)
                             if links.get(name) else label)
    hero = ('<div class="hero"><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div class="hero-in">'
            '<div class="kicker">%s · %s · about %s hours</div><h1><span class="hero-icon">%s</span>%s</h1>'
            '<p class="sub">%s</p></div></div>'
            % (_html_escape(course.get("level", "")), _html_escape(course.get("short", "")), _html_escape(course.get("hours", "")),
               course.get("icon", "🎓"), _html_escape(course["title"]), _html_escape(course["summary"])))
    about = course.get("about_html") or ""
    learn = "".join("<li>%s</li>" % _html_escape(o) for o in course.get("outcomes", []))
    pre = "".join("<li>%s</li>" % _html_escape(o) for o in course.get("prerequisites", []))
    intro = (about + ('<h3>What you will learn</h3><ul>%s</ul>' % learn if learn else "")
             + ('<h3>Before you start</h3><ul>%s</ul>' % pre if pre else ""))
    rows = [] if course.get("own_setup") else [
        '<tr><td style="white-space:nowrap">🏫</td><td><b>%s</b><div style="color:#64748b">Run it first, once. It creates '
        'your schema, volume and all the data of the course, and shows what it made. Every other notebook starts by '
        'checking it.</div></td><td style="white-space:nowrap">5 min</td></tr>' % a("00 - Classroom Setup", "00 - Classroom Setup")]
    for name, it, entry, kind, k in _course_notebooks(course):
        icon, label = _KIND.get(kind, ("📖", "Lesson"))
        if k == 0:
            what = entry["summary"]
        else:
            what = ("The exercises of %s: work through the tasks, each with a starter cell and a hidden solution."
                    % entry["title"])
        rows.append('<tr><td style="white-space:nowrap">%s</td><td><b>%s</b> <span style="font-size:11.5px;color:#64748b;'
                    'text-transform:uppercase;letter-spacing:.06em">%s</span><div style="color:#475569">%s</div></td>'
                    '<td style="white-space:nowrap">%s</td></tr>'
                    % (icon, a(name, _html_escape(name)), label, _html_escape(what),
                       "%s min" % entry.get("minutes", "") if k == 0 else ""))
    table = ('<div class="sec-head"><span class="sec-num">01</span><span class="sec-icon">🗂️</span><h2>The notebooks of '
             'the course</h2></div><p>Work through them in order. %s</p><div class="tbl"><table><tr><th></th><th>notebook · what '
             'you do and learn in it</th><th>time</th></tr>%s</table></div>'
             % ("Click a name to open it." if links else "They are in the same folder as this notebook.", "".join(rows)))
    return [{"k": "md", "h": hero}, {"k": "md", "h": intro}, {"k": "md", "h": table}]


def course_files(course, catalog=None, schema=None, volume=None, links=None):
    """[(relative path, kind, text)] for a whole course, under a folder named after it."""
    folder = _safe(course["title"])
    out = []
    if course.get("overview", True):
        out.append(("%s/%s" % (folder, OVERVIEW_NOTEBOOK), "notebook", notebook_source(_overview_cells(course, links))))
    if not course.get("own_setup"):
        code = _setup_code(course, catalog, schema, volume)
        out.append(("%s/%s" % (folder, SETUP_NOTEBOOK), "notebook", notebook_source(_overview_notebook(course, code))))
    for name, it, entry, kind, k in _course_notebooks(course):
        nb = _catalog_mod.notebook_bundle(it["id"])["notebooks"][k]
        out.append(("%s/%s" % (folder, name), "notebook", notebook_source(_course_cells(nb["cells"], course, kind))))
    for rel, text in sorted((course.get("workspace_files") or {}).items()):
        out.append(("%s/%s" % (folder, rel), "file", text))
    readme = ["# %s" % course["title"], "", course["summary"], "",
              ("Open **00 - Course Overview** for what each notebook teaches. " if course.get("overview", True) else "")
              + "Run **00 - Classroom Setup** once, then work through the numbered notebooks.", ""]
    readme += ["- %02d %s" % (it["n"], catalog_entry(it["id"])["title"]) for it in course["items"]]
    out.append(("%s/README.md" % folder, "file", "\n".join(readme) + "\n"))
    return folder, out


def catalog_entry(module_id):
    return _catalog_mod.module_entry(module_id)


def install_course(course_id, catalog=None, schema=None, volume=None, target=None, overwrite=True, clients=None,
                   quiet=False):
    """Copy a whole course into your workspace, ready to run.

        databricksedu.install_course("lakeflow-connect")
        databricksedu.install_course("lakeflow-connect", catalog="main", schema="my_connect_lab")

    catalog / schema / volume   written into the setup cell of every notebook (default: current catalog, course schema)
    target                      workspace folder (default /Workspace/Users/<you>/databricksedu)
    Open "00 - Course Overview" for the plan, and run "00 - Classroom Setup" once: it generates the course data.
    Every other notebook starts with classroom.check(), which confirms that data and shows it.
    """
    from databricks.sdk.service.workspace import ImportFormat, Language
    from . import catalog as _cat

    course = _cat.course(course_id)
    clients = clients or connect()
    base = (target or "/Workspace/Users/%s/%s" % (clients.user, DEFAULT_FOLDER)).rstrip("/")
    folder, files = course_files(course, catalog, schema, volume)
    full = "%s/%s" % (base, folder)
    saved = []
    overview = "%s/%s" % (folder, OVERVIEW_NOTEBOOK)

    def put(rel, kind, text):
        path = "%s/%s" % (base, rel)
        parent = path.rsplit("/", 1)[0]
        clients.call(lambda w: w.workspace.mkdirs(parent))
        payload = base64.b64encode(text.encode("utf-8")).decode("ascii")
        if kind == "notebook":
            clients.call(lambda w: w.workspace.import_(path=path, content=payload, format=ImportFormat.SOURCE,
                                                       language=Language.PYTHON, overwrite=overwrite))
        else:
            try:
                clients.call(lambda w: w.workspace.import_(path=path, content=payload, format=ImportFormat.AUTO,
                                                           overwrite=overwrite))
            except Exception:
                try:
                    clients.call(lambda w: w.workspace.upload(path, text.encode("utf-8"), format=ImportFormat.AUTO,
                                                              overwrite=overwrite))
                except Exception as exc:
                    print("  could not copy %s (%s)" % (rel, exc))
                    return
        saved.append(path)

    has_overview = course.get("overview", True)
    for rel, kind, text in files:
        if rel != overview:
            put(rel, kind, text)
    if not has_overview:
        overview = "%s/%s" % (folder, SETUP_NOTEBOOK)
    links = {}                                          # the overview links every notebook: it needs their ids
    if clients.host:
        try:
            for obj in clients.call(lambda w: list(w.workspace.list(full))):
                if obj.object_id and obj.path:
                    links[obj.path.rsplit("/", 1)[-1]] = "%s/editor/notebooks/%s" % (clients.host, obj.object_id)
        except Exception:
            pass
    if has_overview:
        put(overview, "notebook", notebook_source(_overview_cells(course, links)))
    url = start_url = None
    try:
        oid = clients.call(lambda w: w.workspace.get_status(full).object_id)
        url = "%s/browse/folders/%s" % (clients.host, oid) if clients.host else None
        sid = clients.call(lambda w: w.workspace.get_status("%s/%s" % (base, overview)).object_id)
        start_url = "%s/editor/notebooks/%s" % (clients.host, sid) if clients.host else None
    except Exception:
        pass
    result = {"title": course["title"], "folder": full, "url": url, "start": start_url, "files": saved,
              "start_name": overview.rsplit("/", 1)[-1]}
    if not quiet:
        print("installed  %s  ->  %s  (%d notebooks)" % (course["title"], full, len([f for f in files if f[1] == "notebook"])))
        _show_course(result)
    return result


def _show_course(r):
    from .app import display_html
    link = lambda u, t: '<a href="%s" target="_blank">%s</a>' % (u, t) if u else t
    h = ('<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;padding:12px 16px;border-radius:12px;'
         'background:#ECFDF3;border:1px solid #A7F3D0;color:#065F46"><b>🎓 %s is in your workspace.</b><br>'
         'Folder: %s<br>▶ Next: open %s. %s</div>'
         % (_html_escape(r["title"]), link(r["url"], _html_escape(r["folder"])),
            link(r["start"], "<b>%s</b>" % _html_escape(r.get("start_name", OVERVIEW_NOTEBOOK))),
            "It lists every notebook and what you learn in it. Run <b>00 - Classroom Setup</b> once: it creates your "
            "schema, volume and the course data." if r.get("start_name", OVERVIEW_NOTEBOOK) == OVERVIEW_NOTEBOOK else
            "Type your catalog into its first cell and run it once, then go on with the numbered notebooks."))
    try:
        display_html(h, fallback_browser=False, framed=False)
    except Exception:
        pass
