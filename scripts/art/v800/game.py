"""Bake compact Draco-compressed glTF exports for Maextro V800.

Keeps independently driven components separate:
- Coachwork (lower Starlight Charcoal ONLY — tintable in Garage)
- Accent    (upper Warm Champagne Gold ONLY — stays champagne on repaint)
- Glass, Chrome, Details, Rubber, Interior, Led, Tail, TailKoi, Backup
- Wheel_FL/FR/RL/RR (all 4 share ONE instanced mesh, left mirrored via scale.x = -1)
- Caliper_FL/FR/RL/RR (all 4 share ONE instanced mesh at exact wheel hub origins)
"""
import bpy
from mathutils import Vector
from . import geometry as g
from .wheels import centres


def batch(name, objects, origin, graph):
    positions, normals, tints, faces, uvs = [], [], [], [], []
    has_uv = any(obj.evaluated_get(graph).data.uv_layers.active is not None for obj in objects)
    for obj in objects:
        source = obj.evaluated_get(graph)
        geo = source.data
        geo.calc_loop_triangles()
        world = source.matrix_world
        to_world_normal = world.to_3x3().inverted().transposed()
        uv_layer = geo.uv_layers.active
        base = len(positions)
        positions.extend(world @ v.co - origin for v in geo.vertices)
        tints.extend([tuple(source.active_material.diffuse_color)] * len(geo.vertices))
        for tri in geo.loop_triangles:
            faces.append(tuple(base + i for i in tri.vertices))
            normals.extend((to_world_normal @ geo.corner_normals[k].vector).normalized() for k in tri.loops)
            if has_uv:
                if uv_layer is not None:
                    uvs.extend(tuple(uv_layer.data[k].uv) for k in tri.loops)
                else:
                    uvs.extend([(0.0, 0.0)] * 3)
    data = bpy.data.meshes.new(name)
    data.from_pydata(positions, [], faces)
    data.polygons.foreach_set("use_smooth", [True] * len(faces))
    data.normals_split_custom_set(normals)
    if has_uv:
        layer = data.uv_layers.new(name="UVMap")
        for idx, uv in enumerate(uvs):
            layer.data[idx].uv = uv
    attr = data.color_attributes.new(name="Tint", type="BYTE_COLOR", domain="POINT")
    for item, tint in zip(attr.data, tints):
        item.color = tint
    return data


def export_glb(directory):
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    graph = bpy.context.evaluated_depsgraph_get()
    materials = {}
    total = 0

    for name, objects in g.parts.items():
        if not objects:
            continue
        kind, _, axle = name.partition("_")
        if axle:
            # Square setup: all 4 wheels & calipers share one right-front template mesh.
            if axle != "FR":
                continue
            origin = centres[axle]
            instances = {kind + "_" + key: pos for key, pos in centres.items()}
        elif name == "SteeringWheel":
            kind = "Interior"
            origin = g.P(332, -74, 275)
            instances = {name: origin}
        else:
            origin = Vector()
            instances = {name: origin}

        kind = {"HoodPanel": "Accent"}.get(kind, kind)
        data = batch(name, objects, origin, graph)
        if kind not in materials:
            metallic, rough = {
                "Coachwork": (0.50, 0.24),
                "Accent":    (0.45, 0.25),
                "Glass":     (0.14, 0.14),
                "Wheel":     (0.24, 0.40),
                "Chrome":    (0.76, 0.20),
                "Caliper":   (0.40, 0.30),
                "Rubber":    (0.0,  0.62),
                "Interior":  (0.0,  0.66),
                "TailKoi":   (0.12, 0.14),
                "Plate":     (0.08, 0.32),
            }.get(kind, (0.14, 0.32))
            mat = g.material(kind, "FFFFFF", metallic, rough, kind)
            g.bsdf(mat).inputs["Coat Weight"].default_value = 0
            g.bsdf(mat).inputs["Coat Roughness"].default_value = 0.03
            if kind == "Glass":
                g.bsdf(mat).inputs["Alpha"].default_value = 0.64
                mat.surface_render_method = "BLENDED"
            materials[kind] = mat
        data.materials.append(materials[kind])

        for label, pos in instances.items():
            part = g.link(label, data, "09  /  Game export")
            part.location = pos
            if axle and pos.x < 0:
                part.scale.x = -1
            part.select_set(True)
        total += len(data.polygons) * len(instances)

    limit = 40000 if g.MOBILE else 110000
    if total >= limit:
        raise ValueError(f"Triangle budget exceeded ({total} >= {limit})")
    directory.mkdir(exist_ok=True, parents=True)
    target = directory / ("player-v800-mobile.glb" if g.MOBILE else "player-v800.glb")
    bpy.ops.export_scene.gltf(
        filepath=str(target), use_selection=True, export_format="GLB",
        export_yup=True, export_texcoords=True, export_vertex_color="ACTIVE", export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=11,
        export_draco_color_quantization=8,
    )
    print(f"Exported {target.name} | {total:,} tris | {target.stat().st_size:,} bytes", flush=True)
