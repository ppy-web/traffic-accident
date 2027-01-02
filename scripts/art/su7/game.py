"""Bake a compact glTF, keeping each independently driven component separate."""
import bpy
from mathutils import Vector
from . import geometry as g
from .active import ORIGINS, GUIDE, LIFTS, SETBACKS, PITCHES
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
            faces.append(tuple(base+i for i in tri.vertices))
            normals.extend((to_world_normal @ geo.corner_normals[k].vector).normalized() for k in tri.loops)
            if has_uv:
                if uv_layer is not None:
                    uvs.extend(tuple(uv_layer.data[k].uv) for k in tri.loops)
                else:
                    uvs.extend([(0.0, 0.0)] * 3)
    data = bpy.data.meshes.new(name)
    data.from_pydata(positions, [], faces)
    data.polygons.foreach_set("use_smooth", [True]*len(faces))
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
        kind, _, axle = name.partition("_")
        if axle:
            # One shared mesh per axle. Rear and front tyres differ in section,
            # diameter, caliper size and orientation, even on the mobile model.
            if axle.endswith("L"):
                continue
            origin = centres[axle]
            instances = {kind+"_"+key: pos for key,pos in centres.items() if key[0]==axle[0]}
        elif name == "SteeringWheel":
            kind = "Interior"
            origin = g.P(461,-89,201)
            instances = {name:origin}
        else:
            origin = ORIGINS.get(name,Vector())
            instances = {name:origin}
        kind = {"HoodPanel":"Coachwork", "HoodBadge":"Chrome"}.get(kind, kind)
        data = batch(name, objects, origin, graph)
        if kind not in materials:
            metallic, rough = {
                "Coachwork":(.46,.255), "Glass":(.16,.17), "Wheel":(.21,.45),
                "Spoiler":(.46,.255), "Chrome":(.62,.23), "Caliper":(.28,.3),
                "Rubber":(0,.6), "Interior":(0,.68), "Plate":(.08,.32),
            }.get(kind,(.13,.34))
            mat = g.material(kind,"FFFFFF",metallic,rough,kind)
            # Do not export an extra clearcoat shader for the lightweight game.
            g.bsdf(mat).inputs["Coat Weight"].default_value = 0
            g.bsdf(mat).inputs["Coat Roughness"].default_value = .03
            if kind=="Glass":
                g.bsdf(mat).inputs["Alpha"].default_value = .68
                mat.surface_render_method = "BLENDED"
            materials[kind] = mat
        data.materials.append(materials[kind])
        for label, pos in instances.items():
            part = g.link(label,data,"09  /  Game export")
            part.location = pos
            if label=="Spoiler":
                part["lift"] = LIFTS
                part["setback"] = SETBACKS
                part["pitch"] = PITCHES
                part["guideHeight"] = GUIDE
            if axle and pos.x<0:
                part.scale.x = -1
            part.select_set(True)
        total += len(data.polygons)*len(instances)
    limit = 40000 if g.MOBILE else 110000
    if total >= limit:
        raise ValueError(f"Triangle budget exceeded ({total} >= {limit})")
    directory.mkdir(exist_ok=True,parents=True)
    target = directory / ("player-su7-mobile.glb" if g.MOBILE else "player-su7.glb")
    bpy.ops.export_scene.gltf(
        filepath=str(target), use_selection=True, export_format="GLB",
        export_yup=True, export_vertex_color="ACTIVE", export_animations=False, export_extras=True,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=11,
        export_draco_color_quantization=8,
    )
    print(f"Exported {target.name} | {total:,} tris | {target.stat().st_size:,} bytes")
