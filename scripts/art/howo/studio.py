"""Repeatable Cycles lighting for inspecting both ends and the driving silhouette."""
import bpy
from mathutils import Vector
from . import geometry as g


def aim(obj, where, at):
    obj.location = where
    obj.rotation_euler = (Vector(at)-Vector(where)).to_track_quat('-Z','Y').to_euler()


def setup():
    sc = g.SCENE
    g.group = "10  /  Studio"
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 6 if 'draft' in g.ARGS else 24
    sc.cycles.max_bounces = 4
    sc.cycles.use_denoising = True
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'PNG'
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    sc.world = bpy.data.worlds.new("Daylight")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (.64,.75,.94,1)
    bg.inputs[1].default_value = .58
    floor = g.mat("Porcelain concrete", "A1ABB7", .03, .69)
    g.box("Cyclorama", floor, (0,0,-.055), (2000,2000,.106))
    for name, where, power, width, height, color in (
        ("Key", (-5,6,9), 1450, 5, 6, (1,.87,.74)),
        ("Strip", (4,1,7), 1050, 3, 7, (.86,.93,1)),
        ("Back", (-2,-6,7), 1300, 5, 4, (1,.94,.88)),
        ("Bounce", (1,8,4), 430, 5, 2, (.88,.94,1)),
    ):
        lamp = bpy.data.lights.new(name, 'AREA')
        lamp.shape = 'RECTANGLE'
        lamp.energy, lamp.size, lamp.size_y, lamp.color = power, width, height, color
        aim(g.link(name,lamp), where, (0,0,1.42))
    cameras = {}
    for name, where, at, focal in (
        ("front", (-8.85,12.64,4.56), (0,.38,1.56), 62),
        ("rear", (9.2,-12.98,5.7), (0,-.36,1.53), 62),
        ("side", (-17,0,2.16), (0,0,1.64), 66),
        ("nose", (0,10.42,2.42), (0,3.4,1.68), 42),
        ("chase", (0,-11.86,5.19), (0,-2.24,1.74), 49),
    ):
        lens = bpy.data.cameras.new(name)
        lens.lens = focal
        cam = cameras[name] = g.link(name, lens)
        aim(cam, where, at)
    sc.camera = cameras["front"]
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.shading.color_type = 'MATERIAL'
                view.overlay.show_overlays = False
                view.region_3d.view_perspective = 'CAMERA'
    return cameras


def renders(cameras):
    sc = g.SCENE
    draft = "draft" in g.ARGS
    sc.render.resolution_x, sc.render.resolution_y = (960,640) if draft else (1920,1280)
    target = g.OUT / ("draft" if draft else "studio")
    target.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target/"HOWO-7.blend"), compress=True)
    for name in g.ARGS:
        if name in cameras:
            sc.camera = cameras[name]
            sc.render.filepath = str(target/(name+".png"))
            bpy.ops.render.render(write_still=True)
