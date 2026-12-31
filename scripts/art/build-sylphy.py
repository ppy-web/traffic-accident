"""Blender 5.3: build the shared family sedan / patrol car asset."""
from pathlib import Path
import sys

import bpy

if not bpy.app.background:
    raise RuntimeError("Use a separate Blender --background process to preserve open scenes.")
sys.path.insert(0, str(Path(__file__).resolve().parent))
bpy.ops.wm.read_factory_settings(use_empty=True)

from sylphy import mesh as m, body, canopy, cabin, wheels, trim, studio, nose, tail, badges

for side in (-1, 1):
    body.build(side)
    canopy.build(side)
    nose.build(side)
    tail.build(side)
    trim.build(side)
trim.center()
badges.build()
cabin.build()
wheels.build()
m.bake()
if m.GAME:
    m.export()
else:
    studio.save()
