"""Render Maextro V800 presentation & proof images from output/V800/V800.blend.

blender -b output/V800/V800.blend --python-exit-code 1 --python scripts/art/render-v800.py -- --proof sheet
blender -b output/V800/V800.blend --python-exit-code 1 --python scripts/art/render-v800.py -- front rear sheet lamp tail wheel
"""
import argparse
from base64 import b64encode
import json
from math import pi
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

CAMERAS = {
    "front": "Front three-quarter",
    "rear": "Rear three-quarter",
    "real-front34": "Real photo front 3/4",
    "real-rear34": "Real photo rear 3/4",
    "real-front": "Real photo front",
    "side": "Side elevation",
    "top": "Plan view",
    "nose": "Front elevation",
    "back": "Rear elevation",
    "lamp": "Headlight detail",
    "tail": "Taillight detail",
    "wheel": "Forged wheel",
    "lidar": "Roof LiDAR",
}


def object_in(scene, name, data, pos, look):
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (Vector(look) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
    return ob


def elevations(source):
    """Project linked copies of the real V800 geometry into the 1122 x 1402 blueprint layout."""
    scene = bpy.data.scenes.new("Maextro V800  /  Orthographic study")
    objects = [
        ob for group in source.collection.children
        if group.name[:2] in ("01", "02", "03", "04", "05", "06", "07", "08")
        for ob in group.objects
        if ob.type == 'MESH' and not ob.hide_render
    ]
    if len(objects) < 20:
        raise RuntimeError(f"Expected V800 meshes in .blend, found {len(objects)}")

    # Calibrated pixel scale matching ui/car/尊界V800豪华MPV四视图-1.png
    px = 1096.0 / 5.500
    # In Blender: car nose points +Y, right side +X, up +Z.
    # For orthographic camera at (0,-20,0) looking +Y (screen +X = right, screen +Y = up):
    # - Side view (nose left): rotate Z by +90 deg so +Y -> -X (nose left)
    # - Plan view (nose left, looking down on roof): rotate X by +90 deg then Z by +90 deg
    # - Front view (bottom left): rotate Z by 180 deg so +Y faces -Y (camera)
    # - Rear view (bottom right): identity so -Y faces -Y (camera)
    side = Matrix.Rotation(pi / 2, 4, "Z")
    # Vertical centers (blueprint y from top): side cy=245.5, top cy=688.5, front/rear cy=1169
    # Blueprint overall width=1122, height=1402, center=(561, 701)
    # Scale front/rear slightly to match blueprint's larger front/rear panels (h=433 vs 403)
    end_scale = px * (433.0 / 403.0)
    for cx, cy, scale, rotation in [
        (563.0, 245.5, px, side),
        (560.0, 688.5, px, Matrix.Rotation(pi / 2, 4, "X") @ side),
        (284.5, 1169.0, end_scale, Matrix.Rotation(pi, 4, "Z")),
        (837.5, 1169.0, end_scale, Matrix.Identity(4)),
    ]:
        centre = Matrix.Translation(((cx - 561.0) / px, 0.0, (701.0 - cy) / px))
        transform = centre @ Matrix.Scale(scale / px, 4) @ rotation @ Matrix.Translation((0.0, 0.0, -0.975))
        for ob in objects:
            duplicate = ob.copy()
            duplicate.parent = None
            duplicate.matrix_parent_inverse = Matrix.Identity(4)
            duplicate.matrix_world = transform @ ob.matrix_world
            scene.collection.objects.link(duplicate)

    cam = object_in(scene, "Four views", bpy.data.cameras.new("Four views"), (0, -24, 0), (0, 0, 0))
    cam.data.type, cam.data.ortho_scale = "ORTHO", 1402.0 / px
    scene.camera = cam

    # Paper-white background for unoccluded primary rays
    scene.world = bpy.data.worlds.new("Paper")
    scene.world.use_nodes = True
    tree = scene.world.node_tree
    bg = next(n for n in tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.94, 0.95, 0.97, 1.0)
    light = tree.nodes.new("ShaderNodeLightPath")
    primary = tree.nodes.new("ShaderNodeMath")
    primary.operation = 'SUBTRACT'
    primary.use_clamp = True
    tree.links.new(light.outputs['Is Camera Ray'], primary.inputs[0])
    tree.links.new(light.outputs['Transparent Depth'], primary.inputs[1])
    strength = tree.nodes.new("ShaderNodeMath")
    strength.operation = 'MULTIPLY_ADD'
    strength.inputs[1].default_value = 90.0
    strength.inputs[2].default_value = 0.45
    tree.links.new(primary.outputs[0], strength.inputs[0])
    tree.links.new(strength.outputs[0], bg.inputs[1])

    for title, pos, power, w, h, glossy in [
        ("Diffuse", (-1.5, -7.0, 4.5), 720, 9.0, 7.5, False),
        ("Fill", (4.5, -6.0, -2.0), 540, 6.5, 6.5, False),
        ("Left rim", (-6.2, -2.2, 1.2), 420, 2.2, 7.5, True),
        ("High reflection", (0.2, -3.0, 6.5), 420, 9.5, 1.6, True),
        ("Right edge", (6.0, -3.0, 3.2), 260, 2.0, 9.0, True),
    ]:
        ob = object_in(scene, title, bpy.data.lights.new(title, "AREA"), pos, (0, 0, 0))
        ob.data.shape = "RECTANGLE"
        ob.data.energy, ob.data.size, ob.data.size_y = power, w, h
        ob.visible_glossy = glossy

    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -0.05
    return scene


def compare(out):
    """Bundle reference PNG and final renders into standalone V800-compare.html."""
    images = {}
    ref_name = "尊界V800豪华MPV四视图-1.png"
    img = bpy.data.images.get(ref_name)
    if img and img.packed_file:
        images[ref_name] = img.packed_file.data
    else:
        ref_path = Path(__file__).resolve().parents[2] / "ui/car" / ref_name
        images[ref_name] = ref_path.read_bytes()
    for label in ("four-views", "real-front34", "real-rear34", "real-front", "front", "rear", "lamp", "tail", "wheel"):
        p = out / f"V800-{label}.png"
        if p.exists():
            images[p.name] = p.read_bytes()
    for ref_file in ("real-front34.jpg", "real-rear34.jpg", "real-front.jpg"):
        rp = out / "references" / ref_file
        if rp.exists():
            images[ref_file] = rp.read_bytes()
    values = {
        name: "data:image/png;base64," + b64encode(data).decode("ascii")
        for name, data in images.items()
    }
    tpl_path = Path(__file__).parent / "v800/compare.html"
    page = tpl_path.read_text(encoding="utf-8").replace("/* PACKED_PNGS */ {}", json.dumps(values, ensure_ascii=False))
    dest = out / "V800-compare.html"
    dest.write_text(page, encoding="utf-8")
    print(f"Comparison | {len(images)} images | {dest}", flush=True)


def main(argv):
    parser = argparse.ArgumentParser()
    parser.add_argument("views", nargs="*")
    parser.add_argument("--compare", action="store_true")
    parser.add_argument("--samples", type=int, default=36)
    parser.add_argument("--width", type=int, default=1600)
    parser.add_argument("--proof", action="store_true")
    opts = parser.parse_args(argv)
    if not opts.compare and not opts.views:
        opts.views = ["front", "rear", "sheet"]
    out = Path(bpy.data.filepath).parent
    studio = bpy.data.scenes["Maextro V800  /  Champagne & Charcoal"]

    for view in opts.views:
        name = "four-views" if view == "sheet" else view
        width = 800 if opts.proof else opts.width
        if view == "sheet":
            scene = elevations(studio)
            units = 1 if opts.proof else 2
            width, height = 1122 * units, 1402 * units
        else:
            scene = studio
            scene.camera = bpy.data.objects[CAMERAS[view]]
            aspect = {"lamp": 0.65, "tail": 0.65, "wheel": 0.85, "lidar": 0.72, "real-front34": 0.75, "real-rear34": 0.75, "real-front": 0.75}.get(view, 1000 / 1600)
            height = round(width * aspect)

        scene.render.engine = "CYCLES"
        scene.render.resolution_x, scene.render.resolution_y = width, height
        scene.render.resolution_percentage = 100
        scene.cycles.samples = 6 if opts.proof else opts.samples
        scene.cycles.use_denoising = True
        scene.cycles.use_adaptive_sampling = True
        scene.cycles.adaptive_threshold = 0.025 if opts.proof else 0.018
        scene.cycles.max_bounces = 4 if opts.proof else 5
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = 'RGB'
        scene.render.filepath = str(out / (("proof-" if opts.proof else "V800-") + name + ".png"))
        print(f"Render {name} | {width} x {height} | {scene.cycles.samples} samples", flush=True)
        bpy.ops.render.render(write_still=True, scene=scene.name)

    if opts.compare:
        compare(out)


if __name__ == "__main__":
    main(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
