"""Render SU7 Max presentation images from the saved, editable model.

blender -b output/SU7/SU7.blend --python-exit-code 1 --python scripts/art/render-su7.py -- front rear coast sheet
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
    "front": "Front three-quarter", "rear": "Rear three-quarter",
    "coast": "Shoreline", "side": "Side elevation", "top": "Plan view",
    "nose": "Front elevation", "back": "Rear elevation",
    "halo": "Halo detail", "max": "Max rear reference",
    "lamp": "Headlight detail", "wheel": "Forged alloy", "wing": "Active aero",
    "wing-back": "Aero rear elevation", "links": "Aero actuators",
    "lidar": "Roof LiDAR", "grille": "Millimetre wave radar", "catalog": "Exterior catalogue",
}


def object_in(scene, name, data, pos, look):
    ob = bpy.data.objects.new(name, data)
    scene.collection.objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (Vector(look)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    return ob


def elevations(source):
    """Project linked copies of the real geometry. Leave the saved rig intact."""
    scene = bpy.data.scenes.new("SU7 Max  /  Orthographic study")
    source.frame_set(32)
    objects = [ob for group in source.collection.children if group.name[:2] in
               ("01","02","03","04","05","06","07","08") for ob in group.objects
               if ob.type=='MESH' and not ob.hide_render]
    if len(objects)<100:
        raise RuntimeError("Open the SU7 Max .blend before running the render script")
    # Match the reference drawing's side and plan scale. Give the front and
    # rear slightly more clearance by the outer tips of the new mirrors.
    px = 1060/4.997
    side = Matrix.Rotation(pi/2,4,"Z")
    for cx,cy,scale,rotation in [
            (561,243,px,side),
            (561,704,px,Matrix.Rotation(pi/2,4,"X") @ side),
            (283,1185,235.5,Matrix.Rotation(pi,4,"Z")),
            (839,1185,235.5,Matrix.Identity(4))]:
        centre = Matrix.Translation(((cx-561)/px,0,(701-cy)/px))
        transform = centre @ Matrix.Scale(scale/px,4) @ rotation @ Matrix.Translation((0,0,-.7225))
        for ob in objects:
            duplicate = ob.copy()
            duplicate.parent = None
            duplicate.matrix_parent_inverse = Matrix.Identity(4)
            duplicate.matrix_world = transform @ ob.matrix_world
            scene.collection.objects.link(duplicate)
    cam = object_in(scene,"Four views",bpy.data.cameras.new("Four views"),(0,-20,0),(0,0,0))
    cam.data.type,cam.data.ortho_scale = "ORTHO",1402/px
    scene.camera = cam
    # Paper-white background is limited to unoccluded primary rays.
    scene.world = bpy.data.worlds.new("Paper")
    scene.world.use_nodes = True
    tree = scene.world.node_tree
    bg = next(n for n in tree.nodes if n.type=="BACKGROUND")
    bg.inputs[0].default_value = (.85,.919,1,1)
    light = tree.nodes.new("ShaderNodeLightPath")
    primary = tree.nodes.new("ShaderNodeMath")
    primary.operation = 'SUBTRACT'
    primary.use_clamp = True
    tree.links.new(light.outputs['Is Camera Ray'],primary.inputs[0])
    tree.links.new(light.outputs['Transparent Depth'],primary.inputs[1])
    strength = tree.nodes.new("ShaderNodeMath")
    strength.operation = 'MULTIPLY_ADD'
    strength.inputs[1].default_value = 90
    strength.inputs[2].default_value = .415
    tree.links.new(primary.outputs[0],strength.inputs[0])
    tree.links.new(strength.outputs[0],bg.inputs[1])
    for title,pos,power,w,h,glossy in [
            ("Diffuse",(-1,-6,4),632,8,7,False),
            ("Fill",(4,-5,-2.5),517,6,6,False),
            ("Left rim",(-5.8,-2,1),411,2.15,7,True),
            ("High reflection",(.2,-2.67,6.2),405,9.3,1.43,True),
            ("Right edge",(5.72,-2.8,3),212,1.9,8.8,True)]:
        ob = object_in(scene,title,bpy.data.lights.new(title,"AREA"),pos,(0,0,0))
        ob.data.shape = "RECTANGLE"
        ob.data.energy,ob.data.size,ob.data.size_y = power,w,h
        ob.visible_glossy = glossy
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -.09
    return scene


def compare(out):
    """Bundle the unmodified packed references and matching renders for offline viewing."""
    images = {}
    refs = ("lamp.png","halo.png","rear.png","小米SU7四视图工程参考-2.png")
    for name in refs:
        img = bpy.data.images.get(name)
        if not img or not img.packed_file:
            raise RuntimeError(f"Expected {name} in the saved model's packed reference images")
        images[name] = img.packed_file.data
    for label in ("lamp","halo-down","max-down","four-views","wing-down","wing"):
        name = f"SU7-{label}.png"
        images[name] = (out/name).read_bytes()
    for name in ("SU7-wing-p1.png","SU7-wing-p2.png"):
        if (out/name).is_file():
            images[name] = (out/name).read_bytes()
    values = {name:"data:image/png;base64,"+b64encode(data).decode("ascii")
              for name,data in images.items()}
    template = (Path(__file__).parent/"su7"/"compare.html").read_text(encoding="utf-8")
    page = template.replace("/* PACKED_PNGS */ {}",json.dumps(values,ensure_ascii=False))
    dest = out/"SU7-compare.html"
    dest.write_text(page,encoding="utf-8")
    print(f"Comparison | {len(images)} images | {dest}",flush=True)


def main(argv):
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    from su7 import view_pose
    parser = argparse.ArgumentParser()
    parser.add_argument("views", nargs="*")
    parser.add_argument("--compare",action="store_true",help="Create a standalone comparison after rendering")
    parser.add_argument("--samples",type=int,default=48)
    parser.add_argument("--width",type=int,default=2240)
    parser.add_argument("--proof",action="store_true")
    opts = parser.parse_args(argv)
    if opts.compare and opts.proof:
        parser.error("--compare requires the full renders")
    if not opts.compare and not opts.views:
        opts.views = ["front","rear","coast","sheet"]
    out = Path(bpy.data.filepath).parent
    studio = bpy.data.scenes["SU7 Max  /  Capri Blue"]
    for view in opts.views:
        key,frame = view_pose(view)
        name = "four-views" if key=="sheet" else view
        width = 800 if opts.proof else opts.width
        if key=="sheet":
            scene = elevations(studio)
            units = 1 if opts.proof else 2
            width, height = 1122*units,1402*units
        else:
            scene = bpy.data.scenes["SU7 Max  /  Daylight"] if key=="coast" else studio
            bpy.data.objects["Strip  /  edge"].visible_glossy = key not in ("halo","max")
            scene.camera = bpy.data.objects[CAMERAS[key]]
            scene.frame_set(frame)
            aspect = {"halo":384/1867,"max":355/771,"lamp":606/1049,"coast":9/16,"wing-back":.4}
            height = round(width*aspect.get(key,5/8))
        scene.render.engine = "CYCLES"
        scene.render.resolution_x, scene.render.resolution_y = width,height
        scene.render.resolution_percentage = 100
        scene.cycles.samples = 5 if opts.proof else opts.samples
        scene.cycles.use_denoising = True
        scene.cycles.use_adaptive_sampling = True
        scene.cycles.adaptive_threshold = .018
        scene.cycles.max_bounces = 5
        scene.render.image_settings.file_format = "PNG"
        scene.render.image_settings.color_mode = 'RGB'
        scene.render.filepath = str(out/(("proof-" if opts.proof else "SU7-")+name+".png"))
        print(f"Render {name} | {width} x {height} | {scene.cycles.samples} samples",flush=True)
        bpy.ops.render.render(write_still=True,scene=scene.name)
    if opts.compare:
        compare(out)


if __name__=="__main__":
    main(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
