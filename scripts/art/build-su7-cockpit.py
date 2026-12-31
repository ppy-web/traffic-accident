"""Compatibility entry point for the original SU7 build commands."""
from pathlib import Path
import runpy

runpy.run_path(str(Path(__file__).with_name("build-cockpit.py")), run_name="__main__")
