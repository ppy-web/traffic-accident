"""Minimal Blender studio lighting and inspection cameras for V800."""
from math import cos, pi, sin
import bpy
from mathutils import Vector
from . import geometry as g
from .geometry import sc, link, colour, material, bsdf, sequence, REFERENCE

g.group = "09  /  Lighting studio"


def node(tree, kind, x, y):
    n = tree.nodes.new(kind)
    n.location = (x, y)
    return n


def gradient(tree, source, stops, x, y):
    ramp = node(tree, "ShaderNodeValToRGB", x, y)
    col = ramp.color_ramp
    col.interpolation = "EASE"
    col.elements.remove(col.elements[1])
    for i, (pos, c) in enumerate(stops):
        e = col.elements[0] if not i else col.elements.new(pos)
        e.color, e.position = colour(c), pos
    tree.links.new(source, ramp.inputs[0])
    return ramp.outputs[0]


def finish_shaders():
    """Upgrade studio paint shaders for rich flagship Espresso Bronze + Champagne Gold metallic flop."""
    # Rich Espresso Bronze lower paint (Photos 1 & 2)
    tree = g.paint.node_tree
    shade = bsdf(g.paint)
    fres = node(tree, "ShaderNodeLayerWeight", -860, 440)
    fres.inputs[0].default_value = 0.56
    tint = gradient(tree, fres.outputs["Facing"], [
        (0.0, "2A1B12"), (0.45, "4B3527"), (0.80, "6A4D39"), (1.0, "876850")
    ], -520, 455)
    tree.links.new(tint, shade.inputs["Base Color"])
    coords = node(tree, "ShaderNodeNewGeometry", -1080, 100)
    grain = node(tree, "ShaderNodeTexNoise", -820, 100)
    grain.inputs["Scale"].default_value = 1450
    grain.inputs["Detail"].default_value = 2
    grain.inputs["Roughness"].default_value = 0.42
    tree.links.new(coords.outputs["Position"], grain.inputs["Vector"])
    rough = node(tree, "ShaderNodeMapRange", -440, 55)
    rough.inputs[3].default_value = 0.17
    rough.inputs[4].default_value = 0.24
    tree.links.new(grain.outputs[0], rough.inputs[0])
    tree.links.new(rough.outputs[0], shade.inputs["Roughness"])
    shade.inputs["Metallic"].default_value = 0.58
    shade.inputs["Coat Weight"].default_value = 0.68
    shade.inputs["Coat Roughness"].default_value = 0.075
    shade.inputs["Specular IOR Level"].default_value = 0.45

    # Warm Ivory Champagne Gold upper paint
    tree2 = g.champagne.node_tree
    shade2 = bsdf(g.champagne)
    fres2 = node(tree2, "ShaderNodeLayerWeight", -860, 440)
    fres2.inputs[0].default_value = 0.52
    tint2 = gradient(tree2, fres2.outputs["Facing"], [
        (0.0, "C5B7A3"), (0.45, "DFD4C3"), (0.82, "EDE4D6"), (1.0, "F7F0E6")
    ], -520, 455)
    tree2.links.new(tint2, shade2.inputs["Base Color"])
    shade2.inputs["Metallic"].default_value = 0.48
    shade2.inputs["Roughness"].default_value = 0.22
    shade2.inputs["Coat Weight"].default_value = 0.56
    shade2.inputs["Coat Roughness"].default_value = 0.09

    # Subtle blue-violet solar-reflective front windshield sheen (strictly front windshield only!)
    tree3 = g.windshield_glass.node_tree
    shade3 = bsdf(g.windshield_glass)
    fres3 = node(tree3, "ShaderNodeLayerWeight", -680, 320)
    fres3.inputs[0].default_value = 0.48
    tint3 = gradient(tree3, fres3.outputs["Facing"], [
        (0.0, "14233F"), (0.58, "244684"), (1.0, "3E6BBA")
    ], -420, 320)
    tree3.links.new(tint3, shade3.inputs["Base Color"])
    shade3.inputs["Metallic"].default_value = 0.22
    shade3.inputs["Roughness"].default_value = 0.065
    shade3.inputs["Alpha"].default_value = 0.60

    # Extra crisp mirror polish on solid champagne pie-dish wheels
    bsdf(g.dish_gold).inputs["Metallic"].default_value = 0.88
    bsdf(g.dish_gold).inputs["Roughness"].default_value = 0.13

    # Glowing golden koi OLED taillight texture (packed into .blend when present)
    koi_path = g.ROOT / "public/assets/textures/v800-koi.webp"
    if koi_path.exists():
        tree4 = g.tail_koi.node_tree
        shade4 = bsdf(g.tail_koi)
        tex = node(tree4, "ShaderNodeTexImage", -420, 220)
        img = bpy.data.images.load(str(koi_path), check_existing=True)
        img.colorspace_settings.name = "sRGB"
        if not img.packed_file:
            img.pack()
        tex.image = img
        tex.extension = "CLIP"
        tree4.links.new(tex.outputs["Color"], shade4.inputs["Base Color"])
        tree4.links.new(tex.outputs["Color"], shade4.inputs["Emission Color"])
        shade4.inputs["Emission Strength"].default_value = 3.2
        shade4.inputs["Metallic"].default_value = 0.12
        shade4.inputs["Roughness"].default_value = 0.14
        shade4.inputs["Coat Weight"].default_value = 0.85
        shade4.inputs["Coat Roughness"].default_value = 0.06


def cyclorama():
    g.group = "09  /  Lighting studio"
    scene_floor = material("Seamless  /  warm stone", "C2C6CC", .05, .48)
    rings = []
    profile = [(.001, -.0012), (5.5, -.0012), (13, -.0012)]
    profile += [(14 + 4.5 * sin(a), 4.5 - 4.5 * cos(a) - .0012) for a in sequence(0, pi / 2, 20)]
    profile += [(18.5, 9), (18.5, 24)]
    for r, z in profile:
        rings.append([(r * cos(t), r * sin(t), z) for t in sequence(0, pi * 2, 120)[:-1]])
    floor = g.join_rings("Studio cyclorama", scene_floor, rings, True)
    g.parts[g.roles[scene_floor]].remove(floor)
    floor.hide_select = True
    floor.hide_set(True)

    tree = scene_floor.node_tree
    coord = node(tree, "ShaderNodeNewGeometry", -1010, 460)
    sep = node(tree, "ShaderNodeSeparateXYZ", -810, 460)
    tree.links.new(coord.outputs["Position"], sep.inputs[0])
    z = node(tree, "ShaderNodeMapRange", -645, 450)
    z.inputs[1].default_value = 0.08
    z.inputs[2].default_value = 9.0
    tree.links.new(sep.outputs[2], z.inputs[0])
    color = gradient(tree, z.outputs[0], [(0.0, "CFD3D8"), (0.34, "8F97A3"), (1.0, "343C48")], -417, 440)
    shader = bsdf(scene_floor)
    tree.links.new(color, shader.inputs["Base Color"])
    tree.links.new(color, shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value = 0.09
    return floor


def panel(name, pos, target, width, height, energy, tint):
    geo = bpy.data.meshes.new(name)
    obj = link(name, geo, "09  /  Lighting studio")
    obj.location = pos
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat('Z', 'Y').to_euler()
    geo.from_pydata([(-width / 2, -height / 2, 0), (width / 2, -height / 2, 0),
                     (width / 2, height / 2, 0), (-width / 2, height / 2, 0)], [], [(0, 1, 2, 3)])
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.cycles.emission_sampling = 'NONE'
    tr = mat.node_tree
    tr.nodes.clear()
    u = node(tr, 'ShaderNodeTexCoord', -900, 0)
    d = node(tr, 'ShaderNodeVectorMath', -650, 0)
    d.operation = 'DISTANCE'
    d.inputs[1].default_value = (0.5, 0.5, 0.0)
    tr.links.new(u.outputs['Generated'], d.inputs[0])
    r = node(tr, 'ShaderNodeValToRGB', -455, 0)
    ramp = r.color_ramp
    ramp.interpolation = 'EASE'
    ramp.elements[0].position = 0.05
    ramp.elements[0].color = (*tint, 1.0)
    ramp.elements[1].position = 0.495
    ramp.elements[1].color = (0.03, 0.035, 0.042, 1.0)
    tr.links.new(d.outputs['Value'], r.inputs[0])
    em = node(tr, 'ShaderNodeEmission', -140, 0)
    em.inputs[1].default_value = energy
    tr.links.new(r.outputs[0], em.inputs[0])
    out = node(tr, 'ShaderNodeOutputMaterial', 65, 0)
    tr.links.new(em.outputs[0], out.inputs[0])
    geo.materials.append(mat)
    obj.visible_camera = obj.visible_shadow = obj.visible_diffuse = obj.visible_transmission = False
    obj.hide_set(True)
    return obj


def aim(obj, pos, look=(0, 0, 0.96)):
    obj.location = pos
    obj.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()


def camera(name, pos, scale, look=(0, 0, 0.96)):
    cam = link(name, bpy.data.cameras.new(name))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    aim(cam, pos, look)
    return cam


def setup_studio():
    finish_shaders()
    sc.world = bpy.data.worlds.new("Studio dome")
    sc.world.use_nodes = True
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.72, 0.75, 0.80, 1.0)
    bg.inputs[1].default_value = 0.36

    for name, pos, target, power, width, height, tint, glossy in [
        ("Key", (-3.2, 2.2, 6.0), (0, 0, 0.90), 460, 5.6, 3.0, "FFF7EC", False),
        ("Softbox  /  right rim", (4.2, -2.5, 4.2), (0, 0, 1.05), 540, 7.0, 2.0, "E9F1FF", False),
        ("Strip  /  rear edge", (-0.2, -6.2, 3.1), (0, -2.2, 1.15), 260, 5.4, 1.6, "FFF5EA", True),
        ("Grazing  /  front", (2.8, 6.2, 2.8), (0, 2.3, 0.95), 310, 4.8, 1.5, "FFFAF2", True),
        ("Side wash", (-5.8, -0.5, 2.4), (0, 0.0, 1.0), 210, 6.0, 2.2, "ECF5FF", True),
        ("Crown strip", (0.0, 0.4, 6.0), (0, 0.0, 1.0), 220, 6.5, 1.1, "FFFFFF", True),
    ]:
        lamp = link(name, bpy.data.lights.new(name, "AREA"))
        lamp.data.energy = power
        lamp.data.shape = "RECTANGLE"
        lamp.data.color = colour(tint)[:3]
        lamp.data.size, lamp.data.size_y = width, height
        lamp.visible_glossy = glossy
        aim(lamp, pos, target)

    panel("Scrim  /  right shoulder", (4.2, -2.8, 3.4), (0, 1.2, 1.0), 9.5, 5.0, 5.4, (0.90, 0.94, 1.0))
    panel("Scrim  /  high diffused", (-4.3, 2.6, 4.8), (0, -1.0, 1.0), 8.6, 4.8, 4.2, (0.94, 0.96, 1.0))
    panel("Scrim  /  crown", (3.6, 0.9, 5.6), (0, 1.0, 1.0), 8.2, 2.8, 4.6, (1.0, 0.97, 0.92))
    cyclorama()

    views = {
        "front": camera("Front three-quarter", (-7.6, 9.2, 2.8), 6.5),
        "rear": camera("Rear three-quarter", (7.6, -9.2, 2.8), 6.5),
        "real-front34": camera("Real photo front 3/4", (-4.8, 7.6, 1.48), 5.0, (0.0, 0.35, 0.90)),
        "real-rear34": camera("Real photo rear 3/4", (-5.2, -7.2, 1.55), 5.0, (0.0, -0.35, 0.92)),
        "real-front": camera("Real photo front", (0.0, 7.4, 1.25), 3.6, (0.0, 0.0, 0.96)),
        "side": camera("Side elevation", (-12, 0, 0.96), 6.4),
        "nose": camera("Front elevation", (0, 12, 0.96), 3.6),
        "back": camera("Rear elevation", (0, -12, 0.96), 3.6),
        "top": camera("Plan view", (0, 0, 12), 6.4, (0, 0, 0.96)),
        "lamp": camera("Headlight detail", (-2.6, 5.2, 1.08), 1.65, (-0.52, 2.60, 0.85)),
        "tail": camera("Taillight detail", (2.8, -5.8, 1.15), 2.1, (0.45, -2.62, 1.02)),
        "wheel": camera("Forged wheel", (-4.8, 2.15, 0.45), 1.25, (-0.88, 1.86, 0.409)),
        "lidar": camera("Roof LiDAR", (-1.8, 3.2, 2.35), 1.35, (0.0, 0.92, 1.88)),
    }
    views["top"].rotation_euler = (0, 0, -pi / 2)
    for key in ("front", "rear", "real-front34", "real-rear34", "real-front", "lamp", "tail"):
        views[key].data.type = "PERSP"
        views[key].data.lens = 58 if key.startswith("real-") else (65 if key in ("front", "rear") else 55)

    # Pack original blueprint reference image
    if REFERENCE.exists():
        ref = link("V800 reference  /  four views", None, "10  /  Reference")
        ref.empty_display_type = "IMAGE"
        ref.data = bpy.data.images.load(str(REFERENCE), check_existing=True)
        if not ref.data.packed_file:
            ref.data.pack()
        ref.empty_display_size = 6.2
        ref.hide_render = ref.hide_viewport = True

    sc.camera = views["front"]
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 36
    sc.cycles.max_bounces = 5
    sc.cycles.use_denoising = True
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.adaptive_threshold = 0.018
    sc.render.resolution_x = 1600
    sc.render.resolution_y = 1000
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    sc.view_settings.exposure = -0.10
    sc.render.filepath = "//V800-front.png"

    # Hide transparent lens covers in solid viewport mode so optics remain visible while editing
    layer = sc.view_layers[0]
    layer.update()
    for obj in g.parts.get("Details", []):
        if obj.name.startswith(("Curved polycarbonate", "Smoked lens  /  encapsulation")):
            obj.hide_set(True, view_layer=layer)

    sc["wheelbase_mm"] = 3560
    sc["track_mm"] = [1680, 1680]
    sc["nominal_body_mm"] = [5500, 2000, 1950]
    sc["paint"] = "Espresso Bronze / Champagne Gold"

    bpy.context.view_layer.update()
    return views
