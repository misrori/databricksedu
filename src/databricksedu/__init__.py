"""databricksedu: bite-sized Databricks lessons that run inside your notebook.

    %pip install databricksedu

    import databricksedu
    databricksedu.start()                      # the app: browse modules, play slides, read notes
    databricksedu.present("delta-table-anatomy")   # just one presentation
    databricksedu.read("delta-table-anatomy")      # the same module as a document
    databricksedu.sim("ingestion-storyboard#menu") # one interactive simulator in a cell
    databricksedu.save("delta-table-anatomy")      # copy its notebooks into your workspace
    databricksedu.save("data-engineering")         # ...a whole track, or save("all")
    databricksedu.modules()                    # list everything
    databricksedu.courses()                    # the academy: tracks and courses
    databricksedu.install_course("lakeflow-connect")   # a whole course, with its Classroom Setup

    from databricksedu import data
    shop = data.generate("retail", seed=42)    # seeded fake data with primary and foreign keys

Unofficial educational material. Not affiliated with or endorsed by Databricks.
"""
from . import data
from ._version import __version__
from .app import present, read, sim, start
from .catalog import course_list as courses
from .catalog import modules
from .workspace import install_course, notebook_source, save

__all__ = ["start", "present", "read", "sim", "save", "modules", "courses", "install_course", "notebook_source", "data",
           "__version__"]
