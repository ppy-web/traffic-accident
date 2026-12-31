"""Bake Rally 27 into game-space batches. Run inside Blender 5.3, see README.md."""
from collections import defaultdict
from pathlib import Path

import bpy
from mathutils import Vector

target = Path(__file__).resolve().parents[2] / "public/assets/models/player-rally27.glb"
graph = bpy.context.evaluated_depsgraph_get()
batches = defaultdict(list)


def batch(o):
    if o.parent and o.parent.name.startswith("Front • right"):
        return "Wheel"
    if o.parent and o.parent.parent:
        return None  # The other wheels instance this mesh.
    if o.name.startswith("Rear lens"):
        return "Tail"
    if o.name.startswith(("Headlamp", "Fog optic", "Optic rib", "Prism")):
        return "Led"
    if o.name.startswith(("Windscreen", "Door glass", "Quarter glass", "Window glint")):
        return "Glass"
    if o.active_material.name.startswith(("Taxi yellow", "Saffron")) or o.users_collection[0].name.startswith("05"):
        return "Coachwork"
    return "Details"


# Bake modifiers, rotate from Blender -X forward to glTF -Z forward.
for original in bpy.context.scene.objects:
    if original.type != "MESH" or original.name.startswith("Seamless"):
        continue
    key = batch(original)
    if not key:
        continue
    o = original.evaluated_get(graph)
    origin = o.parent.matrix_world.translation if key == "Wheel" else Vector()
    color = tuple(o.active_material.diffuse_color)
    mesh = o.data
    points = [o.matrix_world @ v.co - origin for v in mesh.vertices]
    for tri in mesh.loop_triangles:
        face = [points[i] for i in tri.vertices]
        batches[key].append(([(p.y, -p.x, p.z) for p in face], color))
        # Carry the door number to the rear plate for the chase camera.
        if o.name.startswith("Race no.") and face[0].y < 0:
            batches["Details"].append(([
                ((p.x + .207) * .34, -2.072, .758 + (p.z - .674) * .32) for p in face
            ], color))

# Dedicated reversing lenses in the inner corners of the tail clusters.
for side in (-1, 1):
    batches["Backup"].append(([(side*x, -2.062, z) for x, z in
                               [(.38, .71), (.49, .71), (.49, .756), (.38, .756)]],
                              (.55, .68, .78, 1)))

bpy.ops.object.select_all(action="DESELECT")
for name, faces in batches.items():
    geo = bpy.data.meshes.new(name)
    vertices = {}
    indices = [[vertices.setdefault((p, color), len(vertices)) for p in face]
               for face, color in faces]
    geo.from_pydata([p for p, _ in vertices], [], indices)
    colors = geo.color_attributes.new(name="Tint", type="BYTE_COLOR", domain="POINT")
    for i, (_, color) in enumerate(vertices):
        colors.data[i].color = color
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (1, 1, 1, 1)
    shader.inputs["Metallic"].default_value = .23 if name == "Coachwork" else .1
    shader.inputs["Roughness"].default_value = {"Coachwork": .31, "Glass": .19, "Wheel": .58}.get(name, .42)
    geo.materials.append(material)
    positions = {name: (0, 0, 0)} if name != "Wheel" else {
        "Wheel_FL": (-.865, 1.24, .38), "Wheel_FR": (.865, 1.24, .38),
        "Wheel_RL": (-.865, -1.24, .38), "Wheel_RR": (.865, -1.24, .38),
    }
    for label, pos in positions.items():
        part = bpy.data.objects.new(label, geo)
        bpy.context.scene.collection.objects.link(part)
        part.location = pos
        if pos[0] < 0:
            part.scale.x = -1
        part.select_set(True)

bpy.ops.export_scene.gltf(
    filepath=str(target), use_selection=True, export_format="GLB", export_yup=True,
    export_vertex_color="ACTIVE", export_draco_mesh_compression_enable=True,
    export_draco_mesh_compression_level=7, export_draco_position_quantization=15,
    export_draco_normal_quantization=10, export_draco_color_quantization=8,
)
