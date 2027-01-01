"""Build the new-generation Xiaomi SU7 Max. Run from Blender's Python."""
from pathlib import Path
import sys
import time

import bpy


def build():
    started = time.monotonic()
    args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
    art_dir = Path(__file__).resolve().parent
    if str(art_dir) not in sys.path:
        sys.path.insert(0,str(art_dir))
    if bpy.app.background:
        bpy.ops.wm.read_factory_settings(use_empty=True)
    elif not globals().get("MCP_PREVIEW"):
        raise RuntimeError("Use a clean Blender background process for file exports.")
    else:
        # A new scene leaves the previously opened comparison model untouched.
        for key in list(sys.modules):
            if key == "su7" or key.startswith("su7."):
                del sys.modules[key]
        bpy.context.window.scene = bpy.data.scenes.new("SU7 Max study")
    from su7 import geometry as g, body, canopy, headlights, taillights, fascia, coach, active, deck, wheels
    sc = g.sc
    sc.name = "SU7 Max  /  Capri Blue"
    sc.unit_settings.system = "METRIC"
    sc.unit_settings.length_unit = "MILLIMETERS"
    for s in [-1,1]:
        cuts = [headlights.headlamp(s), taillights.halo(s)]+fascia.nose(s)+fascia.rear(s)
        cuts += coach.bodyside(s)
        coach.mirror(s)
        body.shell(s,cuts,deck.opening)
        canopy.hood(s)
        canopy.canopy(s)
        deck.trunk(s)
    fascia.radar()
    active.lidar()
    active.animate()
    for label in g.AXLES:
        wheels.build(label)
    from su7 import badges, cabin
    badges.plates()
    cabin.build()
    out = g.ROOT / ("output/qa/su7-max" if "study" in args else "output/SU7")
    out.mkdir(parents=True,exist_ok=True)
    print("Built",len(sc.objects),"objects in",round(time.monotonic()-started,2),"s",flush=True)
    if g.GAME and "counts" in args:
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        for name,obs in g.parts.items():
            items = sorted([(len(o.evaluated_get(graph).data.loop_triangles),o.name) for o in obs],reverse=True)
            print(name,sum(n for n,_ in items),items[:5])
        return
    if g.GAME:
        from su7.game import export_glb
        export_glb(out if "study" in args else g.ROOT/"public/assets/models")
        return
    from su7 import studio
    if g.LIVE:
        return
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(out/"SU7.blend"),compress=True)
    if "proof" in args:
        from su7 import view_pose
        for key in args[args.index("proof")+1:]:
            view,frame = view_pose(key)
            scene = studio.outside if view=="coast" else sc
            scene.render.resolution_percentage = 50
            scene.render.resolution_x,scene.render.resolution_y = {
                "halo":(3000,620),"max":(1542,710),"lamp":(2098,1212),"coast":(1600,900),
                "wing-back":(1600,640)
            }.get(view,(1600,1000))
            scene.cycles.samples = 5
            bpy.data.objects["Strip  /  edge"].visible_glossy = view not in ("halo","max")
            scene.frame_set(frame)
            if view!="coast":
                scene.camera = studio.views[view]
            scene.render.filepath = str(out/("proof-"+key+".png"))
            bpy.ops.render.render(write_still=True,scene=scene.name)


build()
