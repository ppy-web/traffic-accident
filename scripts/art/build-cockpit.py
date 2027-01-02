"""Build one cockpit per background process. Pass su7, v800, macaron or howo after --."""
from pathlib import Path
import sys
import bpy
from mathutils import Vector

if not bpy.app.background:
    raise RuntimeError("Use a Blender background job to keep the current scene intact.")
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from su7 import geometry as g
from cockpits.common import cluster, media
from su7.game import batch

args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
if "howo" in args:
    from cockpits import howo as cab
    key, folder, label = "howo", "HOWO", "HOWO-7"
elif "macaron" in args:
    from cockpits import macaron as cab
    key, folder, label = "macaron", "Macaron", "Macaron"
elif "v800" in args:
    from cockpits import v800 as cab
    key, folder, label = "v800", "V800", "V800"
else:
    from su7 import cockpit as cab
    key, folder, label = "su7", "SU7", "SU7-Max"
sc = g.sc
sc.name = label+"  /  Cockpit"
sc.unit_settings.system = 'METRIC'
out = g.ROOT/"output"/folder/"cockpit"
out.mkdir(exist_ok=True, parents=True)


def export():
    steering = sc.objects["Steering axis"]
    steering.location = (0,0,0)
    steering.rotation_euler.x = 0
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for name, objects in g.parts.items():
        if name in ("Cluster","Media","CabinMirror"):
            node = objects[0]
        else:
            data = batch(name,objects,Vector(),graph)
            metal, rough = {"Hardware":(.54,.28),cab.WHEEL:(.15,.39)}.get(name,(.03,.59))
            if name == "Paint":
                # The same garage colour drives the hood and the two mirror caps.
                data.color_attributes.remove(data.color_attributes[0])
                mat = cab.PAINT
            else:
                mat = g.material(name,"FFFFFF",metal,rough,name)
            g.bsdf(mat).inputs["Coat Weight"].default_value = 0
            data.materials.append(mat)
            node = g.link(name,data,"05  /  Game")
            if name == cab.WHEEL:
                node.location = cab.HUB
                node.rotation_euler.x = cab.PITCH
        node.select_set(True)
        total += len(node.data.loop_triangles)
        print(name,len(node.data.loop_triangles),flush=True)
    if total > 40000:
        raise ValueError(f"Interior too dense: {total:,} triangles")
    path = g.ROOT/f"public/assets/models/player-{key}-cockpit.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(path), use_selection=True, export_format="GLB", export_yup=True,
        export_vertex_color="ACTIVE", export_texcoords=True, export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=11,
        export_draco_texcoord_quantization=12, export_draco_color_quantization=8)
    print(f"Exported {total:,} triangles | {path.stat().st_size:,} bytes")


def studio():
    for name, material in (("Cluster",cluster),("Media",media)):
        preview = out/(name+".png")
        if preview.exists():
            img = bpy.data.images.load(str(preview))
            img.pack()
            node = material.node_tree.nodes.new("ShaderNodeTexImage")
            node.image = img
            material.node_tree.nodes.active = node
            p = g.bsdf(material)
            for key in ("Base Color","Emission Color"):
                material.node_tree.links.new(node.outputs["Color"],p.inputs[key])
            p.inputs["Emission Strength"].default_value = 1.3
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 5 if "draft" in args else 20
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 3
    sc.render.resolution_x,sc.render.resolution_y = 1920,1080
    sc.render.resolution_percentage = 50 if "draft" in args else 100
    sc.world = bpy.data.worlds.new("Skylight")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (.68,.83,1,1)
    bg.inputs[1].default_value = .76
    sc.view_settings.look = 'AgX - Medium High Contrast'
    def aim(label,data,eye,target):
        obj = g.link(label,data,"06  /  Studio")
        obj.location = eye
        obj.rotation_euler = (Vector(target)-Vector(eye)).to_track_quat('-Z','Y').to_euler()
        return obj
    shift = cab.HUB - Vector((-.398,.475,.866))
    shift.x = 0
    for name, xyz, power, rgb in (
        ("Windscreen",(-1.6,1.96,2.1),105,(1,.91,.82)),
        ("Skylight",(.63,-.59,1.21),36,(.78,.87,1)),
        ("Fill",(-.94,-.32,1.36),26,(.81,.88,1)),
        ("Passenger", (1.6,.23,1.04),42,(.68,.78,1)),
    ):
        light = bpy.data.lights.new(name,"AREA")
        light.energy,light.color,light.size = power,rgb,.82
        aim(name,light,Vector(xyz)+shift,Vector((0,.56,.77))+shift)
    cameras = {}
    for name,eye,target,lens in getattr(cab,"CAMERAS",(
        ("wide",(0,-.842,1.156),(0,.69,.849),22),
        ("driver",cab.EYE,(-.398,1,.99),16.5),
        ("controls",(-.55,-.114,1.086),(-.34,.511,.878),43),
        ("console",(-.358,-.215,1.142),(0,.194,.625),42),
    )):
        data = bpy.data.cameras.new(name)
        data.lens, data.clip_start = lens,.01
        cameras[name] = aim(name,data,eye,target)
    sc.camera = cameras["wide"]
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.shading.color_type = 'TEXTURE'
                space.shading.show_cavity = True
                space.shading.cavity_type = 'WORLD'
                space.overlay.show_overlays = False
                space.region_3d.view_perspective = 'CAMERA'
                space.region_3d.view_camera_zoom = 20
    target = out/"draft" if "draft" in args else out
    target.mkdir(exist_ok=True,parents=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target/f"{label}-Cockpit.blend"),compress=True)
    for view in args:
        if view in cameras:
            sc.camera = cameras[view]
            sc.render.filepath = str(target/(view+".png"))
            bpy.ops.render.render(write_still=True)


cab.build()
if g.GAME:
    export()
else:
    studio()
