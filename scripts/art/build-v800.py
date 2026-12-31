"""Build the Maextro (尊界) V800 luxury MPV. Run from Blender's Python."""
from pathlib import Path
import sys
import time

import bpy


def build():
    started = time.monotonic()
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    art_dir = Path(__file__).resolve().parent
    if str(art_dir) not in sys.path:
        sys.path.insert(0, str(art_dir))
    if bpy.app.background:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    elif not globals().get("MCP_PREVIEW"):
        raise RuntimeError("Use a clean Blender background process for file exports.")
    else:
        for key in list(sys.modules):
            if key == "v800" or key.startswith("v800."):
                del sys.modules[key]
        bpy.context.window.scene = bpy.data.scenes.new("Maextro V800  /  Champagne & Charcoal")

    from v800 import geometry as g, body, canopy
    sc = g.sc
    sc.name = "Maextro V800  /  Champagne & Charcoal"
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.length_unit = "MILLIMETERS"

    # Stage 2 detail modules load automatically once present
    has_details = (art_dir / "v800/headlights.py").exists()
    for s in [-1, 1]:
        low_holes, high_holes = [], []
        if has_details:
            from v800 import headlights, taillights, fascia, coach
            lh, hh = headlights.headlamp(s)
            low_holes.extend(lh)
            high_holes.extend(hh)
            tl, th = taillights.taillight(s)
            low_holes.extend(tl)
            high_holes.extend(th)
            fascia.front_side(s)
            coach.bodyside(s)
            coach.mirror(s)
        body.shell(s, low_holes, high_holes)
        canopy.hood(s)
        canopy.canopy(s)

    if has_details:
        from v800 import fascia, coach, taillights, wheels, badges, cabin
        fascia.center()
        taillights.rear_bar()
        coach.lidar()
        for label in g.AXLES:
            wheels.build(label)
        badges.build()
        cabin.build()

    out = g.ROOT / "output/V800"
    out.mkdir(parents=True, exist_ok=True)
    print("Built", len(sc.objects), "objects in", round(time.monotonic() - started, 2), "s", flush=True)

    if g.GAME and "counts" in args:
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        for name, obs in g.parts.items():
            items = sorted([(len(o.evaluated_get(graph).data.loop_triangles), o.name) for o in obs], reverse=True)
            print(name, sum(n for n, _ in items), items[:5])
        return
    if g.GAME:
        from v800.game import export_glb
        export_glb(g.ROOT / "public/assets/models")
        return

    from v800 import studio
    views = studio.setup_studio()
    if g.LIVE:
        for area in bpy.context.screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.shading.type = 'SOLID'
                space.shading.color_type = 'MATERIAL'
                space.shading.show_specular_highlight = True
                space.region_3d.view_perspective = 'CAMERA'
        return

    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "V800.blend"), compress=True)
    print(f"Saved {out / 'V800.blend'}", flush=True)


build()
