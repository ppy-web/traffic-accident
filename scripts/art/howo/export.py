"""Bake modifiers and colours into one draw per material, plus six moving hubs."""
from math import cos, sin, sqrt
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import bpy

from . import geometry as g

SURFACES = {
    "Coachwork": (.32,.28), "Rubber": (0,.66), "Metal": (.73,.25),
    "Wheel": (.22,.43), "Glass": (.14,.11), "Canvas": (.01,.83),
    "Interior": (.02,.61), "Led": (.24,.17), "Tail": (.12,.18), "Backup": (.25,.21),
    "Plate": (.08,.32),
}


def occluders(graph):
    """Bake short-range contact shadow into the paint, independent of the sun."""
    verts, faces = [], []
    for part in ("Coachwork", "Metal", "Details", "Rubber", "Canvas"):
        for obj in g.parts[part]:
            source = obj.evaluated_get(graph)
            base = len(verts)
            verts.extend(source.matrix_world @ v.co for v in source.data.vertices)
            faces.extend(tuple(base+i for i in f.vertices) for f in source.data.loop_triangles)
    return BVHTree.FromPolygons(verts, faces, all_triangles=True)


def shade(tree, point, normal):
    # Cosine-weighted spiral. Interior seams darken while exposed panels stay bright.
    axis = normal.orthogonal().normalized()
    other = normal.cross(axis)
    start = point + normal*.003
    hits = 0
    for i in range(24):
        r = sqrt((i+.5)/24)
        phi = i*2.399963
        ray = axis*(r*cos(phi)) + other*(r*sin(phi)) + normal*sqrt(1-r*r)
        distance = tree.ray_cast(start, ray, .24)[3]
        if distance is not None:
            hits += 1-distance/.24
    value = 1-.67*hits/24
    return (value, value, value, 1)


def batch(name, objects, origin, graph, tree):
    positions, faces, normals, colors, uvs = [], [], [], [], []
    has_uv = any(obj.evaluated_get(graph).data.uv_layers.active is not None for obj in objects)
    for obj in objects:
        evaluated = obj.evaluated_get(graph)
        data = evaluated.data
        matrix = evaluated.matrix_world
        normal_matrix = matrix.to_3x3().inverted().transposed()
        uv_layer = data.uv_layers.active
        start = len(positions)
        positions.extend(matrix @ v.co - origin for v in data.vertices)
        if name == "Coachwork":
            colors.extend(shade(tree, positions[start+v.index], (normal_matrix @ v.normal).normalized())
                          for v in data.vertices)
        else:
            colors.extend([tuple(evaluated.active_material.diffuse_color)] * len(data.vertices))
        data.calc_loop_triangles()
        for tri in data.loop_triangles:
            faces.append(tuple(start+i for i in tri.vertices))
            normals.extend((normal_matrix @ data.corner_normals[i].vector).normalized() for i in tri.loops)
            if has_uv:
                if uv_layer is not None:
                    uvs.extend(tuple(uv_layer.data[i].uv) for i in tri.loops)
                else:
                    uvs.extend([(0.0, 0.0)] * 3)
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(positions, [], faces)
    geo.polygons.foreach_set("use_smooth", [True]*len(faces))
    geo.normals_split_custom_set(normals)
    if name == "Canvas":
        layer = geo.uv_layers.new(name="UVMap")
        for loop in geo.loops:
            x, y, z = positions[loop.vertex_index]
            layer.data[loop.index].uv = ((y+3.7)/4.9, (x+1.15)/2.3 + (z-3)*.15)
    elif has_uv:
        layer = geo.uv_layers.new(name="UVMap")
        for idx, uv in enumerate(uvs):
            layer.data[idx].uv = uv
    tint = geo.color_attributes.new(name="Tint", type='BYTE_COLOR', domain='POINT')
    for vertex, rgba in zip(tint.data, colors):
        vertex.color = rgba
    return geo


def build():
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    tree = occluders(graph)
    total = 0
    materials = {}
    for label, objects in g.parts.items():
        kind, _, axle = label.partition("_")
        if axle:
            origin = g.AXLES[axle]
            copies = {"Wheel_"+code: p for code, p in g.AXLES.items() if (code[0] == 'F') == (axle[0] == 'F')}
        elif label == "SteeringWheel":
            kind = "Interior"
            origin = Vector((-.53, 2.946, 2.113))
            copies = {label: origin}
        else:
            origin = Vector()
            copies = {label: origin}
        data = batch(label, objects, origin, graph, tree)
        if kind not in materials:
            metal, rough = SURFACES.get(kind, (.17,.35))
            materials[kind] = g.mat(kind, "F46721" if kind == "Coachwork" else "FFFFFF", metal, rough, kind)
        data.materials.append(materials[kind])
        for name, p in copies.items():
            obj = g.link(name, data, "Game")
            obj.location = p
            if axle and p.x < 0:
                obj.scale.x = -1
            obj.select_set(True)
        count = len(copies)*len(data.polygons)
        print(label, count, flush=True)
        total += count
    if total >= (40000 if g.LOW else 110000):
        raise ValueError(f"Triangle budget exceeded: {total}")
    path = g.ROOT/"public/assets/models"/("player-howo-mobile.glb" if g.LOW else "player-howo.glb")
    bpy.ops.export_scene.gltf(
        filepath=str(path), use_selection=True, export_format='GLB', export_yup=True,
        export_vertex_color='ACTIVE', export_animations=False, export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7, export_draco_position_quantization=15,
        export_draco_normal_quantization=11, export_draco_color_quantization=8,
    )
    print(f"Exported {path.name} | {total:,} triangles | {path.stat().st_size:,} bytes")
