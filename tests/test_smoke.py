"""Smoke tests: seeded data, the content build, the app page and notebook export.

    python tools/build.py && python -m pytest
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from databricksedu import data  # noqa: E402


@pytest.mark.parametrize("name", data.NAMES)
def test_datasets_are_deterministic_and_keyed(name):
    a, b = data.generate(name, seed=42), data.generate(name, seed=42)
    assert a.fingerprint() == b.fingerprint()
    assert data.generate(name, seed=7).fingerprint() != a.fingerprint()
    for t in a:
        assert len(t) > 0
        if t.primary_key:
            idx = [t.column_names.index(c) for c in t.primary_key]
            keys = [tuple(r[i] for i in idx) for r in t.rows]
            assert len(keys) == len(set(keys)), "%s.%s: duplicate primary key" % (name, t.name)
        for col, ref_table, ref_col in t.foreign_keys:
            ref = a[ref_table]
            valid = {r[ref.column_names.index(ref_col)] for r in ref.rows}
            i = t.column_names.index(col)
            assert all(r[i] is None or r[i] in valid for r in t.rows), "%s.%s.%s: dangling FK" % (name, t.name, col)
    sql = a.sql()
    assert "CREATE SCHEMA" not in sql.upper() and "CREATE CATALOG" not in sql.upper()


def test_reference_module_checks():
    out = subprocess.run([sys.executable, str(ROOT / "tools" / "build.py"), "--check",
                          str(ROOT / "content" / "data-engineering" / "050-delta-table-anatomy")],
                         capture_output=True, text=True)
    assert out.returncode == 0, out.stdout + out.stderr


built = (ROOT / "src" / "databricksedu" / "_content" / "catalog.json").exists()


@pytest.mark.skipif(not built, reason="run python tools/build.py first")
def test_app_page_and_notebooks():
    from databricksedu import app, catalog, workspace

    mods = list(catalog.index())
    assert "delta-table-anatomy" in mods
    page = app.page()
    assert page.startswith("<!DOCTYPE html>") and "window.DBE=" in page
    for mid in mods:
        bundle = catalog.notebook_bundle(mid)
        assert bundle["notebooks"], mid
        for nb in bundle["notebooks"]:
            src = workspace.notebook_source(nb["cells"])
            assert src.startswith("# Databricks notebook source"), mid
    json.loads(json.dumps(catalog.categories()))


class _FakeDF(object):
    def __init__(self, n=0):
        self.n = n

    def count(self):
        return self.n

    def first(self):
        return {"sizeInBytes": 1024}

    def createOrReplaceTempView(self, name):
        pass


class _FakeSpark(object):
    """Records SQL; enough for data.create() and data.files() without a cluster."""

    def __init__(self, existing=()):
        self.log, self.existing = [], set(existing)
        spark = self

        class _Catalog(object):
            def tableExists(self, name):
                return any(name.endswith(e) for e in spark.existing)
        self.catalog = _Catalog()

    def sql(self, q):
        self.log.append(q)
        return _FakeDF()

    def table(self, name):
        return _FakeDF(1)

    def createDataFrame(self, rows, schema):
        return _FakeDF(len(rows))


def test_create_runs_the_table_sql_and_respects_drop_existing():
    spark = _FakeSpark()
    data.create("retail", "main", "lab", spark=spark)
    assert any(q.startswith("DROP TABLE") for q in spark.log)
    assert sum(q.startswith("CREATE TABLE") for q in spark.log) == 3
    spark = _FakeSpark(existing=["dim_customer"])
    data.create("retail", "main", "lab", drop_existing=False, spark=spark)
    assert not any(q.startswith("DROP") for q in spark.log)
    assert not any("CREATE TABLE `main`.`lab`.dim_customer" in q for q in spark.log)
    with pytest.raises(ValueError):
        data.create("retail", "FILL_IN", "FILL_IN", spark=_FakeSpark())


def test_files_adds_new_files_with_new_ids(tmp_path, monkeypatch):
    import csv
    from databricksedu.data import _load
    monkeypatch.setattr(_load, "VOLUMES_ROOT", str(tmp_path))
    spark = _FakeSpark()
    base = data.files("retail", "main", "lab", volume="landing", n_files=2, rows_per_file=500, spark=spark)
    data.files("retail", "main", "lab", volume="landing", n_files=1, rows_per_file=500, spark=spark)
    folder = Path(base) / "fact_orders"
    assert sorted(p.name for p in folder.iterdir()) == ["part_0001.csv", "part_0002.csv", "part_0003.csv"]
    ids = [int(r[0]) for p in sorted(folder.iterdir()) for r in list(csv.reader(p.open()))[1:]]
    assert len(ids) == 1500 and len(set(ids)) == 1500
    assert (Path(base) / "dim_customer" / "dim_customer.csv").exists()
    assert any("CREATE VOLUME IF NOT EXISTS" in q for q in spark.log)


_COURSE = {"id": "demo-course", "title": "Demo course", "short": "Demo", "icon": "🎓", "summary": "s", "track": "t",
           "items": [], "modules": [],
           "setup": {"schema": "dbxedu_demo", "volume": "landing", "datasets": ["retail"],
                     "files": [{"dataset": "retail", "folder": "orders_csv", "fmt": "csv", "n_files": 2, "rows_per_file": 100}],
                     "extra_files": [{"path": "raw/bad.csv", "text": "id,price\n1,$1.00\n"}], "notes_html": "<p>n</p>"}}


def test_classroom_setup_builds_once_and_lands_more(tmp_path, monkeypatch):
    from databricksedu import catalog, classroom
    from databricksedu.data import _load
    monkeypatch.setattr(_load, "VOLUMES_ROOT", str(tmp_path))
    monkeypatch.setattr(catalog, "course", lambda cid: _COURSE)

    class _S(_FakeSpark):
        def sql(self, q):
            self.log.append(q)
            if "current_catalog" in q:
                return _FakeDFRow("main")
            return _FakeDF()

    spark = _S()
    da = classroom.setup("demo-course", None, None, quiet=True, spark=spark)
    assert (da.catalog, da.schema, da.volume) == ("main", "dbxedu_demo", "landing")
    assert any(q.startswith("CREATE SCHEMA IF NOT EXISTS") for q in spark.log)
    assert sum(q.startswith("CREATE TABLE") for q in spark.log) == 3
    folder = Path(da.path("orders_csv", "fact_orders"))
    assert len(list(folder.iterdir())) == 2
    assert Path(da.path("raw", "bad.csv")).read_text().startswith("id,price")
    # second run: tables "exist", marker present -> nothing is rebuilt
    spark2 = _S(existing=["dim_customer", "dim_product", "fact_orders"])
    classroom.setup("demo-course", "main", "dbxedu_demo", quiet=True, spark=spark2)
    assert not any(q.startswith("CREATE TABLE") for q in spark2.log)
    da.land("orders_csv", n_files=1, quiet=True)
    assert len(list(folder.iterdir())) == 3
    assert "orders_csv" in da.report_html() and da.checkpoint("x").endswith("/landing/_checkpoints/x")


class _FakeDFRow(_FakeDF):
    def __init__(self, v):
        _FakeDF.__init__(self)
        self.v = v

    def first(self):
        return [self.v]


def test_courses_build_into_notebooks():
    from databricksedu import catalog, workspace
    courses = catalog.courses()
    assert catalog.tracks() and courses
    for c in courses:
        folder, files = workspace.course_files(c, catalog="main")
        names = [r for r, k, t in files]
        assert "%s/00 - Classroom Setup" % folder in names and not any("Includes" in n for n in names)
        for rel, kind, text in files:
            if kind == "notebook":
                assert "classroom.connect(CATALOG, SCHEMA, VOLUME" in text, rel
                # no %run cell (a lesson may still explain %run in its text)
                assert not re.search(r"^(# MAGIC )?%run\b", text, re.M), rel
                assert 'data.create("' not in text or "FILL_IN" not in text, rel
