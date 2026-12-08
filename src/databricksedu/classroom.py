"""The lab environment of a course, built by a few visible calls at the top of every notebook:

    from databricksedu import classroom

    CATALOG, SCHEMA, VOLUME = "main", "dbxedu_lakeflow_connect", "landing"
    DA = classroom.connect(CATALOG, SCHEMA, VOLUME, course="lakeflow-connect")  # schema + volume, USE them
    DA.tables("retail")                                   # Delta tables of a dataset (kept if they exist)
    DA.files("retail", folder="orders_csv", n_files=3)    # raw files in the volume (kept if they exist)
    DA.hand_made_files()                                  # the course's hand-written raw files

Every call is idempotent: the first run creates, later runs only check (a second). DA.report() shows it all.
classroom.setup(course_id, ...) does the same in one call. Those calls live in 00 - Classroom Setup only; every other
notebook starts with classroom.check(...), which creates nothing: it confirms the data is there and shows it, or
sends you to the Classroom Setup.
"""
import contextlib
import html as _html
import io
import os

from . import catalog as _catalog
from . import data as _data
from ._version import __version__
from .data import _load
from .data._core import _clean, _q, get_spark



def _quiet(fn, *args, **kwargs):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        return fn(*args, **kwargs)


def _size(n):
    return _load._size(n)


class Classroom(object):
    """What setup() returns (DA in the notebooks): names, paths and a few helpers."""

    def __init__(self, course, catalog, schema, volume, spark):
        self.course = course
        self.course_id = course["id"]
        self.catalog = catalog
        self.schema = schema
        self.volume = volume
        self.spark = spark
        self.volume_path = "%s/%s/%s/%s" % (_load.VOLUMES_ROOT, catalog, schema, volume)
        self.paths = {f["folder"]: "%s/%s" % (self.volume_path, f["folder"].strip("/"))
                      for f in course["setup"].get("files", [])}
        self.created = False
        self.setup_at = None
        self._file_specs = {f["folder"]: f for f in course["setup"].get("files", [])}

    # ---------------------------------------------------------------- names
    @property
    def full_schema(self):
        return "%s.%s" % (_q(self.catalog), _q(self.schema))

    def table(self, name):
        """Fully qualified name of a table in the course schema."""
        return "%s.%s" % (self.full_schema, _q(name))

    def path(self, *parts):
        """A path inside the course volume: DA.path("orders_csv", "fact_orders")."""
        return "/".join([self.volume_path] + [p.strip("/") for p in parts if p])

    def checkpoint(self, name):
        """A fresh-looking checkpoint folder for a stream: /Volumes/.../<volume>/_checkpoints/<name>."""
        return self.path("_checkpoints", name)

    def table_names(self):
        out = []
        for name in self.course["setup"].get("datasets", []):
            out += [t["name"] for t in _data.describe(name)["tables"]]
        return out

    # ---------------------------------------------------------------- the visible setup calls
    def tables(self, dataset, replace=False):
        """Create the Delta tables of a dataset in this schema (seed 42). Existing tables are kept unless replace=True."""
        names = [t["name"] for t in _data.describe(dataset)["tables"]]
        missing = [t for t in names if not _load._exists(self.spark, "%s.%s.%s" % (self.catalog, self.schema, t))]
        if missing or replace:
            _quiet(_data.create, dataset, self.catalog, self.schema, spark=self.spark)
            print("🗃️  %s tables created: %s" % (dataset, ", ".join(names)))
        else:
            print("🗃️  %s tables ready: %s" % (dataset, ", ".join(names)))
        return self

    def files(self, dataset, folder, n_files=1, fmt="csv", rows_per_file=None, replace=False):
        """Write raw files of a dataset into <volume>/<folder>/ (a landing zone). Kept if the folder has files."""
        base = self.path(folder)
        has = any(n.startswith("part_") for _, _, ns in os.walk(base) for n in ns) if os.path.isdir(base) else False
        spec = {"dataset": dataset, "folder": folder, "fmt": fmt, "n_files": n_files, "rows_per_file": rows_per_file}
        self._file_specs[folder] = spec
        if has and not replace:
            print("📂 %s/ ready" % base)
            return self
        _quiet(_data.files, dataset, self.catalog, self.schema, self.volume, n_files=int(n_files), fmt=fmt,
               folder=folder, rows_per_file=rows_per_file, fresh=True, seed=100 + len(self._file_specs), spark=self.spark)
        print("📂 %s/ written: %d %s file(s) of %s" % (base, int(n_files), fmt.upper(), dataset))
        return self

    def hand_made_files(self, replace=False):
        """Write the course's hand-written raw files (malformed rows, nested JSON, ...) into the volume."""
        out = []
        for f in self.course["setup"].get("extra_files", []):
            p = self.path(f["path"])
            if replace or not os.path.exists(p):
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, "w", encoding="utf-8", newline="") as fh:
                    fh.write(f["text"])
            out.append(f["path"])
        if out:
            print("🧩 hand-made files ready: %s" % ", ".join(out))
        return self

    # ---------------------------------------------------------------- data
    def land(self, folder=None, n_files=1, quiet=False):
        """Drop NEW raw files into a landing folder, as if a source system just delivered them.

        folder   one of the course's landing folders (default: the first one)
        Every call adds n_files files with new rows and new ids, so incremental loaders see only them.
        """
        specs = list(self._file_specs.values())
        if not specs:
            raise ValueError("No landing folders yet: call DA.files(dataset, folder=...) first.")
        spec = specs[0] if folder is None else self._file_specs.get(folder)
        if spec is None:
            raise ValueError("Unknown landing folder %r. Use one of: %s" % (folder, ", ".join(f["folder"] for f in specs)))
        call = _data.files
        args = (spec["dataset"], self.catalog, self.schema, self.volume)
        kwargs = dict(n_files=n_files, fmt=spec.get("fmt", "csv"), folder=spec["folder"],
                      rows_per_file=spec.get("rows_per_file"), spark=self.spark)
        return _quiet(call, *args, **kwargs) if quiet else call(*args, **kwargs)

    def reset(self):
        """Drop the course tables, delete the course files and build everything again from scratch."""
        import shutil
        for t in self.table_names():
            self.spark.sql("DROP TABLE IF EXISTS %s" % self.table(t))
        shutil.rmtree(self.volume_path, ignore_errors=True)
        setup(self.course_id, self.catalog, self.schema, self.volume, reset=True, spark=self.spark)
        self.report()
        return self

    def cleanup(self, drop_schema=False):
        """Remove what the course made. drop_schema=True drops the whole schema (CASCADE)."""
        if drop_schema:
            self.spark.sql("DROP SCHEMA IF EXISTS %s CASCADE" % self.full_schema)
            print("Dropped schema %s.%s and everything in it." % (self.catalog, self.schema))
            return
        for t in self.table_names():
            self.spark.sql("DROP TABLE IF EXISTS %s" % self.table(t))
        import shutil
        shutil.rmtree(self.volume_path, ignore_errors=True)
        print("Dropped the course tables and emptied %s." % self.volume_path)

    # ---------------------------------------------------------------- report
    def _count(self, name):
        try:
            return self.spark.table(self.table(name)).count()
        except Exception:
            return None

    def _files(self):
        out = []
        for f in self._file_specs.values():
            base = self.path(f["folder"])
            for dirpath, _, names in sorted(os.walk(base)):
                files = sorted(n for n in names if not n.startswith("_"))
                if files:
                    size = sum(os.path.getsize(os.path.join(dirpath, n)) for n in files)
                    out.append((dirpath, files, size))
        for f in self.course["setup"].get("extra_files", []):
            p = self.path(f["path"])
            if os.path.exists(p):
                out.append((os.path.dirname(p), [os.path.basename(p)], os.path.getsize(p)))
        return out

    def report_html(self):
        c, s = self.course, self.course["setup"]
        rows = []
        for name in s.get("datasets", []):
            d = _data.describe(name)
            for t in d["tables"]:
                n = self._count(t["name"])
                cols = ", ".join(col[0] for col in t["columns"][:8]) + (" …" if len(t["columns"]) > 8 else "")
                rows.append('<tr><td>%s <code>%s</code></td><td style="text-align:right">%s</td><td>%s</td>'
                            '<td style="color:#64748b">%s</td></tr>'
                            % (d["icon"], _html.escape(t["name"]), "-" if n is None else "{:,}".format(n),
                               _html.escape(t["comment"]), _html.escape(cols)))
        files = []
        for folder, names, size in self._files():
            shown = ", ".join(names[:4]) + (" … (%d files)" % len(names) if len(names) > 4 else "")
            files.append('<tr><td><code>%s/</code></td><td style="text-align:right">%d</td><td>%s</td><td>%s</td></tr>'
                         % (_html.escape(folder), len(names), _size(size), _html.escape(shown)))
        style = ("font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;color:#1B3139;"
                 "border:1px solid #e2e8f0;border-radius:14px;padding:16px 18px;background:#fff;max-width:1100px")
        tbl = "border-collapse:collapse;width:100%;font-size:13px;margin:6px 0 14px"
        h = ['<div style="%s">' % style,
             '<div style="display:flex;align-items:center;gap:12px;margin-bottom:10px"><span style="font-size:34px">%s</span>'
             '<div><div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#FF3621;font-weight:700">'
             'Classroom setup · databricksedu %s</div><div style="font-size:20px;font-weight:800">%s</div></div></div>'
             % (c["icon"], __version__, _html.escape(c["title"])),
             '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:12px">']
        for label, value in (("CATALOG", self.catalog), ("SCHEMA", self.schema), ("VOLUME", self.volume),
                             ("VOLUME_PATH", self.volume_path)):
            h.append('<div style="background:#F1F5F9;border-radius:10px;padding:6px 10px"><div style="font-size:11px;'
                     'color:#64748b">%s</div><code style="font-size:13px">%s</code></div>' % (label, _html.escape(value)))
        h.append('</div>')
        if rows:
            h.append('<b>🗃️ Tables in %s.%s</b><table style="%s"><tr style="text-align:left;color:#64748b"><th>table</th>'
                     '<th style="text-align:right">rows</th><th>what it is</th><th>columns</th></tr>%s</table>'
                     % (_html.escape(self.catalog), _html.escape(self.schema), tbl, "".join(rows)))
        if files:
            h.append('<b>📂 Raw files in the volume</b> <span style="color:#64748b">(the landing zone the ingestion lessons read)'
                     '</span><table style="%s"><tr style="text-align:left;color:#64748b"><th>folder</th><th style="text-align:right">'
                     'files</th><th>size</th><th>names</th></tr>%s</table>' % (tbl, "".join(files)))
        if s.get("notes_html"):
            h.append('<div style="border-top:1px solid #e2e8f0;padding-top:10px;line-height:1.5">%s</div>' % s["notes_html"])
        h.append('<div style="margin-top:10px;font-size:12.5px;color:#64748b">In every notebook: <code>CATALOG</code>, '
                 '<code>SCHEMA</code>, <code>VOLUME_PATH</code> and <code>DA</code> are set, and the current catalog and schema '
                 'point here, so plain table names work. <code>DA.land()</code> drops new files into the landing zone, '
                 '<code>DA.reset()</code> rebuilds everything, <code>DA.cleanup()</code> removes it.</div></div>')
        return "".join(h)

    def _table_html(self, name):
        try:
            df = self.spark.table(self.table(name))
            fields = [(f.name, f.dataType.simpleString()) for f in df.schema.fields]
            rows = [r.asDict() for r in df.limit(3).collect()]
            n = df.count()
        except Exception as exc:
            return '<div><code>%s</code>: %s</div>' % (_html.escape(name), _html.escape(str(exc).splitlines()[0][:160]))
        what = ""
        for ds in self.course["setup"].get("datasets", []):
            for t in _data.describe(ds)["tables"]:
                if t["name"] == name:
                    what = t["comment"]
        cut = lambda v: _html.escape(str(v)[:40] + ("…" if len(str(v)) > 40 else "")) if v is not None else '<i style="color:#94a3b8">null</i>'
        head = "".join('<th style="padding:3px 8px;text-align:left;white-space:nowrap">%s<div style="font-weight:400;'
                       'color:#94a3b8;font-size:11px">%s</div></th>' % (_html.escape(k), _html.escape(t)) for k, t in fields)
        body = "".join("<tr>%s</tr>" % "".join('<td style="padding:3px 8px;border-top:1px solid #eef2f6;white-space:nowrap">%s</td>'
                                               % cut(r.get(k)) for k, _ in fields) for r in rows)
        return ('<div style="margin:10px 0 4px"><b>🗃️ <code>%s</code></b> <span style="color:#64748b">· {:,} rows · %d columns'
                '%s</span></div><div style="overflow-x:auto;border:1px solid #e2e8f0;border-radius:10px">'
                '<table style="border-collapse:collapse;font-size:12.5px;width:100%%"><tr style="background:#F8FAFC">%s</tr>%s'
                '</table></div>').format(n) % (_html.escape(name), len(fields), (" · " + _html.escape(what)) if what else "",
                                               head, body)

    def _files_html(self, path, label):
        names = []
        for dirpath, _, ns in sorted(os.walk(path)) if os.path.isdir(path) else [(os.path.dirname(path), [], [os.path.basename(path)])]:
            names += [os.path.join(dirpath, n) for n in sorted(ns) if not n.startswith("_")]
        size = sum(os.path.getsize(n) for n in names)
        first = ""
        if names:
            try:
                with open(names[0], "r", encoding="utf-8", errors="replace") as fh:
                    lines = [fh.readline().rstrip("\n") for _ in range(3)]
                first = "\n".join(l[:160] + ("…" if len(l) > 160 else "") for l in lines if l)
            except Exception:
                pass
        return ('<div style="margin:10px 0 4px"><b>📂 <code>%s</code></b> <span style="color:#64748b">· %d file(s) · %s</span>'
                '</div>%s' % (_html.escape(label), len(names), _size(size),
                              '<pre style="margin:0;background:#1B3139;color:#E2E8F0;border-radius:10px;padding:8px 12px;'
                              'font-size:12px;overflow-x:auto">%s</pre>' % _html.escape(first) if first else ""))

    def notebook_report_html(self, tables=(), folders=(), files=()):
        """What one notebook works with: its tables (columns, types, 3 rows) and raw files (first lines)."""
        parts = ['<div style="%sbackground:#fff;border:1px solid #A7F3D0">' % _BOX,
                 '<div style="display:flex;align-items:center;gap:10px"><span style="font-size:26px">✅</span><div>'
                 '<div style="font-size:18px;font-weight:800">Classroom ready</div><div style="color:#64748b;font-size:13px">'
                 'Using <code>%s.%s</code> · volume <code>%s</code>%s. Plain table names work in this notebook.</div></div></div>'
                 % (_html.escape(self.catalog), _html.escape(self.schema), _html.escape(self.volume_path),
                    " · made by 00 - Classroom Setup on %s" % _html.escape(self.setup_at) if self.setup_at else "")]
        if tables or folders or files:
            parts.append('<div style="margin-top:10px;font-weight:700">The data of this notebook</div>')
        for t in tables:
            parts.append(self._table_html(t))
        for f in folders:
            parts.append(self._files_html(self.path(f), self.path(f) + "/"))
        for f in files:
            parts.append(self._files_html(self.path(f), self.path(f)))
        parts.append('<div style="margin-top:10px;font-size:12.5px;color:#64748b"><code>CATALOG</code>, <code>SCHEMA</code>, '
                     '<code>VOLUME_PATH</code> and <code>DA</code> are set. <code>DA.land()</code> drops new files into the '
                     'landing zone, <code>DA.report()</code> lists everything the course made.</div></div>')
        return "".join(parts)

    def report(self):
        """Show the tables and files of the course with row counts, sizes and what they are for."""
        from .app import display_html
        if display_html(self.report_html(), fallback_browser=False, framed=False) is None:
            print(self)

    def __repr__(self):
        return "Classroom(%s: %s.%s, volume %s)" % (self.course_id, self.catalog, self.schema, self.volume_path)


# ------------------------------------------------------------------ where the Classroom Setup put things
def _record_paths(spark, course_id):
    """Candidate files for the record: the user's workspace home (survives restarts), then the local home."""
    out = []
    try:
        user = spark.sql("SELECT current_user()").first()[0]
        out.append("/Workspace/Users/%s/.databricksedu/classroom/%s.json" % (user, course_id))
    except Exception:
        pass
    out.append(os.path.join(os.path.expanduser("~"), ".databricksedu", "classroom", "%s.json" % course_id))
    return out


def _save_record(da):
    """Remember where this course's data lives, so classroom.check() needs no settings."""
    import datetime
    import json
    rec = {"course": da.course_id, "catalog": da.catalog, "schema": da.schema, "volume": da.volume,
           "volume_path": da.volume_path, "version": __version__,
           "at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M")}
    for path in _record_paths(da.spark, da.course_id):
        try:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", encoding="utf-8") as f:
                json.dump(rec, f, indent=1)
            return path
        except Exception:
            continue
    return None


def _load_record(spark, course_id):
    import json
    for path in _record_paths(spark, course_id):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            continue
    return None


def _ensure_schema(spark, catalog, schema):
    try:
        spark.sql("CREATE SCHEMA IF NOT EXISTS %s.%s COMMENT 'databricksedu course schema'" % (_q(catalog), _q(schema)))
    except Exception as exc:
        try:
            spark.sql("DESCRIBE SCHEMA %s.%s" % (_q(catalog), _q(schema)))
        except Exception:
            raise RuntimeError(
                "Could not create the schema %s.%s (%s). Ask an admin for USE CATALOG and CREATE SCHEMA on %s, "
                "or set CATALOG and SCHEMA in the setup cell to a schema you can write to."
                % (catalog, schema, str(exc).splitlines()[0][:200], catalog))


def connect(catalog=None, schema=None, volume=None, course=None, spark=None):
    """Use (and create if needed) the schema and volume of your lab. Returns DA.

    catalog   None = the workspace's current catalog
    schema    created if it does not exist (needs CREATE SCHEMA on the catalog)
    volume    created if it does not exist, for raw files and stream checkpoints
    course    a course id: lets DA.report() / DA.hand_made_files() / DA.land() know the course
    """
    c = _catalog.course(course) if course else {"id": "lab", "title": "Lab", "short": "Lab", "icon": "🧪",
                                                "setup": {"schema": "dbxedu_lab", "volume": "landing"}}
    spark = get_spark(spark)
    catalog = _clean(catalog) if catalog and "FILL_IN" not in str(catalog) else spark.sql("SELECT current_catalog()").first()[0]
    schema = _clean(schema) if schema and "FILL_IN" not in str(schema) else c["setup"]["schema"]
    volume = _clean(volume) if volume else c["setup"].get("volume", "landing")
    _ensure_schema(spark, catalog, schema)
    spark.sql("USE CATALOG %s" % _q(catalog))
    spark.sql("USE SCHEMA %s" % _q(schema))
    spark.sql("CREATE VOLUME IF NOT EXISTS %s.%s.%s COMMENT 'databricksedu course files'" % (_q(catalog), _q(schema), _q(volume)))
    da = Classroom(c, catalog, schema, volume, spark)
    if course:
        _save_record(da)                              # classroom.check() in the other notebooks reads it
    print("🏫 Using %s.%s · volume %s" % (catalog, schema, da.volume_path))
    return da


# ------------------------------------------------------------------ the check cell of every course notebook
class SetupMissing(RuntimeError):
    """The course data is not there yet: run 00 - Classroom Setup first."""


SETUP_NOTEBOOK = "00 - Classroom Setup"


def _setup_url():
    """Link to the 00 - Classroom Setup notebook next to the running notebook (None outside Databricks)."""
    try:
        from databricks.sdk.runtime import dbutils
        ctx = dbutils.notebook.entry_point.getDbutils().notebook().getContext()
        here = ctx.notebookPath().get()
        host = ctx.browserHostName().get() if ctx.browserHostName().isDefined() else None
        from databricks.sdk import WorkspaceClient
        w = WorkspaceClient()
        oid = w.workspace.get_status(here.rsplit("/", 1)[0] + "/" + SETUP_NOTEBOOK).object_id
        host = ("https://" + host) if host else (w.config.host or "").rstrip("/")
        return "%s/editor/notebooks/%s" % (host, oid) if host else None
    except Exception:
        return None


def _schema_exists(spark, catalog, schema):
    try:
        spark.sql("DESCRIBE SCHEMA %s.%s" % (_q(catalog), _q(schema)))
        return True
    except Exception:
        return False


def _has_files(path):
    if os.path.isfile(path):
        return True
    return os.path.isdir(path) and any(n for _, _, ns in os.walk(path) for n in ns if not n.startswith("_"))


_BOX = ("font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;color:#1B3139;"
        "border-radius:14px;padding:14px 18px;max-width:1100px;line-height:1.5")


def _missing_html(course, catalog, schema, missing, url):
    link = ('<a href="%s" target="_blank" style="display:inline-block;margin-top:8px;padding:7px 14px;border-radius:999px;'
            'background:#FF3621;color:#fff;font-weight:700;text-decoration:none">▶ Open %s</a>' % (_html.escape(url), SETUP_NOTEBOOK)
            if url else "<b>%s</b> (in the same folder as this notebook)" % SETUP_NOTEBOOK)
    items = "".join("<li><code>%s</code></li>" % _html.escape(m) for m in missing[:12])
    more = "<li>… and %d more</li>" % (len(missing) - 12) if len(missing) > 12 else ""
    return ('<div style="%sbackground:#FFF4F2;border:1px solid #FFB4A8"><div style="font-size:18px;font-weight:800">'
            '🏫 The classroom is not set up yet</div><div>This notebook works with data in <code>%s.%s</code> that is not '
            'there yet:</div><ul style="margin:6px 0">%s%s</ul><div>Run <b>%s</b> once: it creates your schema, volume and '
            'all the data of <b>%s</b>. Then come back and run this cell again.</div>%s</div>'
            % (_BOX, _html.escape(catalog), _html.escape(schema), items, more, SETUP_NOTEBOOK,
               _html.escape(course["title"]), link))


def check(course, tables=None, folders=None, files=None, catalog=None, schema=None, volume=None, spark=None):
    """The first cell of every course notebook: is the classroom ready? Creates nothing.

        DA = classroom.check("lakeflow-connect", tables=["fact_orders"], folders=["orders_csv"])

    Where the data is comes from 00 - Classroom Setup, which records its catalog, schema and volume when it runs
    (catalog / schema / volume here override that). Then:
    Ready   -> USE the course schema, show what this notebook works with (tables, columns, a few rows, raw
               files) and return DA, the same object the Classroom Setup made.
    Missing -> show what is missing with a link to 00 - Classroom Setup, and stop (SetupMissing).

    tables / folders / files   what this notebook uses: table names, landing folders, hand-made file paths
    """
    c = _catalog.course(course)
    spark = get_spark(spark)
    rec = _load_record(spark, c["id"]) or {}
    catalog = _clean(catalog) if catalog else rec.get("catalog") or spark.sql("SELECT current_catalog()").first()[0]
    schema = _clean(schema) if schema else rec.get("schema") or c["setup"]["schema"]
    volume = _clean(volume) if volume else rec.get("volume") or c["setup"].get("volume", "landing")
    da = Classroom(c, catalog, schema, volume, spark)
    da.setup_at = rec.get("at")
    tables, folders, files = list(tables or []), list(folders or []), list(files or [])
    missing = []
    if not _schema_exists(spark, catalog, schema):
        missing.append("schema %s.%s" % (catalog, schema))
        missing += ["table %s" % t for t in tables]
    else:
        missing += ["table %s.%s.%s" % (catalog, schema, t) for t in tables
                    if not _load._exists(spark, "%s.%s.%s" % (catalog, schema, t))]
        if not os.path.isdir(da.volume_path):
            missing.append("volume %s" % da.volume_path)
        else:
            missing += ["files in %s/" % da.path(f) for f in folders if not _has_files(da.path(f))]
            missing += ["file %s" % da.path(f) for f in files if not _has_files(da.path(f))]
    if missing:
        url = _setup_url()
        from .app import display_html
        if display_html(_missing_html(c, catalog, schema, missing, url), fallback_browser=False, framed=False) is None:
            print("The classroom is not set up yet. Missing: %s" % ", ".join(missing))
        raise SetupMissing("Run '%s' first (%s), then run this cell again. Missing: %s"
                           % (SETUP_NOTEBOOK, url or "same folder as this notebook", ", ".join(missing[:5])))
    spark.sql("USE CATALOG %s" % _q(catalog))
    spark.sql("USE SCHEMA %s" % _q(schema))
    from .app import display_html
    if display_html(da.notebook_report_html(tables, folders, files), fallback_browser=False, framed=False) is None:
        print("✅ Classroom ready: %s.%s · volume %s" % (catalog, schema, da.volume_path))
    return da


def setup(course_id, catalog=None, schema=None, volume=None, reset=False, quiet=False, spark=None):
    """Everything a course needs in one call: connect(), then its tables, landing files and hand-made files."""
    run = _quiet if quiet else (lambda fn, *a, **k: fn(*a, **k))
    da = run(connect, catalog, schema, volume, course=course_id, spark=spark)
    s = da.course["setup"]
    for name in s.get("datasets", []):
        run(da.tables, name, replace=reset)
    for f in s.get("files", []):
        run(da.files, f["dataset"], f["folder"], n_files=int(f.get("n_files", 1)), fmt=f.get("fmt", "csv"),
            rows_per_file=f.get("rows_per_file"), replace=reset)
    run(da.hand_made_files, replace=reset)
    return da
