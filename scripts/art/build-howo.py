"""Build HOWO 7 in Blender 5.3. See scripts/art/README.md for the commands."""
from pathlib import Path
import sys
import bpy

if not bpy.app.background:
    raise RuntimeError("Run as a Blender background job to preserve the current scene.")
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from howo import geometry as g, cab, tipper, running, markings

cab.build()
tipper.build()
running.build()
markings.build()
if g.GAME:
    from howo import export
    export.build()
else:
    from howo import studio
    studio.renders(studio.setup())
