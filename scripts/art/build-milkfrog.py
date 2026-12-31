"""Blender 5.3. Generate an editable rig, the game GLB and a proof sheet."""
from pathlib import Path
from math import radians
import sys
import bpy
from mathutils import Vector

if not bpy.app.background:
    raise RuntimeError("Use --background to preserve any open scene.")
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from milkfrog import shape, rig

root = Path(__file__).resolve().parents[2]
folder = root / "output/MilkFrog"
folder.mkdir(parents=True, exist_ok=True)
args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
draft = "draft" in args
stage = folder / ("proof" if draft else "MilkFrog")
scene = bpy.context.scene
scene.name = "Milk frog"
scene.render.fps = 24
scene.frame_start, scene.frame_end = 0, 96
actor = rig.skeleton()
parts = shape.build(actor)
rig.animations(actor)
for obj in parts:
    obj.select_set(True)
triangles = sum(len(o.data.loop_triangles) for o in parts)
print("Body triangles:", triangles)
if triangles > 24000:
    raise RuntimeError("Frog exceeds triangle budget")
glb = folder / "proof.glb" if draft else root / "public/assets/models/milk-frog.glb"
bpy.ops.export_scene.gltf(
    filepath=str(glb), use_selection=True, export_format='GLB', export_yup=True,
    export_vertex_color='ACTIVE', export_animations=True, export_animation_mode='ACTIONS',
    export_force_sampling=True, export_frame_step=1, export_reset_pose_bones=True,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14, export_draco_normal_quantization=11,
    export_draco_color_quantization=8, export_draco_generic_quantization=12,
)
print(glb, glb.stat().st_size, "bytes")

scene.render.engine = 'CYCLES'
scene.cycles.samples = 8 if draft else 48
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 3
scene.view_settings.view_transform = 'Standard'
scene.world = bpy.data.worlds.new("Soft fill")
scene.world.color = (.50, .52, .55)
scene.view_settings.exposure = -1.16
scene.render.image_settings.file_format = 'PNG'


def aim(obj, at):
    obj.rotation_euler = (Vector(at)-obj.location).to_track_quat('-Z', 'Y').to_euler()


def softbox(pos, watts, size, tint):
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.data.energy, light.data.size, light.data.color = watts, size, tint
    aim(light, (0, 0, 1))


softbox((-3.5, -4.5, 6.5), 630, 5.5, (1, .96, .89))
softbox((4.5, -3, 4.5), 390, 4.0, (.96, .98, 1))
softbox((1, 3.2, 5.5), 640, 4, (1, .97, .84))
bpy.ops.mesh.primitive_plane_add(size=150, location=(0, 0, -.001))
floor = bpy.context.object
floor.name = "Porcelain sweep"
mat = bpy.data.materials.new("White")
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get("Principled BSDF")
bsdf.inputs["Base Color"].default_value = (1, 1, 1, 1)
bsdf.inputs["Emission Color"].default_value = (1, 1, 1, 1)
bsdf.inputs["Emission Strength"].default_value = 1.15
floor.data.materials.append(mat)
bpy.ops.object.camera_add(location=(0, -12, 1.92))
scene.camera = camera = bpy.context.object
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 2.88
aim(camera, (0, 0, 1.20))
scene.render.resolution_x = scene.render.resolution_y = 1024
actor.animation_data.action = bpy.data.actions["Idle"]
scene.frame_set(0)
bpy.ops.object.select_all(action='DESELECT')
actor.select_set(True)
bpy.context.view_layer.objects.active = actor
bpy.ops.wm.save_as_mainfile(filepath=str(stage.with_suffix(".blend")), compress=True)

# Linked rest meshes on a common ground plane, outside the saved rig file.
actor.animation_data.action = None
for name, offset, rotation in [("Front", -2.30, 0), ("Side", -.77, -90), ("Back", .77, 180), ("Turn", 2.30, -49)]:
    for source in parts:
        copy = bpy.data.objects.new(name+" "+source.name, source.data)
        bpy.context.collection.objects.link(copy)
        copy.location.x = offset
        copy.rotation_euler.z = radians(rotation)
        source.hide_render = True
# The sweep fades to white above the contact patch.
floor_nodes = mat.node_tree.nodes
coords = floor_nodes.new('ShaderNodeNewGeometry')
xyz = floor_nodes.new('ShaderNodeSeparateXYZ')
falloff = floor_nodes.new('ShaderNodeMapRange')
falloff.inputs["From Min"].default_value = .35
falloff.inputs["From Max"].default_value = 3
falloff.inputs["To Min"].default_value = 1.15
falloff.inputs["To Max"].default_value = 2.3
mat.node_tree.links.new(coords.outputs["Position"], xyz.inputs[0])
mat.node_tree.links.new(xyz.outputs["Y"], falloff.inputs[0])
mat.node_tree.links.new(falloff.outputs[0], bsdf.inputs["Emission Strength"])
camera.data.ortho_scale = 6.38
scene.render.resolution_x, scene.render.resolution_y = (1440, 612) if draft else (2304, 980)
scene.render.filepath = str(stage.with_suffix(".png"))
bpy.ops.render.render(write_still=True)
