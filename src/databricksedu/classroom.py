"""The lab environment of a course, built by a few visible calls at the top of every notebook:

    from databricksedu import classroom

    CATALOG, SCHEMA, VOLUME = "main", "dbxedu_lakeflow_connect", "landing"
    DA = classroom.connect(CATALOG, SCHEMA, VOLUME, course="lakeflow-connect")  # schema + volume, USE them
    DA.tables("retail")                                   # Delta tables of a dataset (kept if they exist)
    DA.files("retail", folder="orders_csv", n_files=3)    # raw files in the volume (kept if they exist)
    DA.hand_made_files()                                  # the course's hand-written raw files

Every call is idempotent: the first run creates, later runs only check (a second). DA.report() shows it all.
classroom.setup(course_id, ...) does the same in one call.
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

    def report(self):
        """Show the tables and files of the course with row counts, sizes and what they are for."""
        from .app import display_html
        if display_html(self.report_html(), fallback_browser=False, framed=False) is None:
            print(self)

    def __repr__(self):
        return "Classroom(%s: %s.%s, volume %s)" % (self.course_id, self.catalog, self.schema, self.volume_path)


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
    print("🏫 Using %s.%s · volume %s" % (catalog, schema, da.volume_path))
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
