"""A repeatable studio with fixed cameras for visual checks."""
from mathutils import Vector
import bpy
from .mesh import SCENE as sc, OUT, ARGS


def aim(obj,pos,target):
    obj.location = pos
    obj.rotation_euler = (Vector(target)-Vector(pos)).to_track_quat('-Z','Y').to_euler()


def save():
    sc.world = bpy.data.worlds.new("Slate sky")
    sc.world.color = (.31,.37,.43)
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 12 if "final" in ARGS else 3
    sc.cycles.max_bounces = 3
    sc.cycles.diffuse_bounces = 1
    sc.view_settings.exposure = -.6
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 1600 if "final" in ARGS else 920
    sc.render.resolution_y = int(sc.render.resolution_x*.62)
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = 'AgX - Medium High Contrast'
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.002))
    ground = bpy.context.object
    ground.name = "Cyclorama"
    mat = bpy.data.materials.new("Basalt")
    mat.use_nodes = True
    mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (.075,.10,.14,1)
    ground.data.materials.append(mat)
    for i,(p,w,h,power) in enumerate([((2,-3,6),5,3,530),((-4,2,3.4),5,1,440),
                                        ((1,5,4),5,2,380),((4,0,2),4,.42,125),
                                        ((-1,-5,1.85),3,1.8,185)]):
        lamp = bpy.data.lights.new("Strip %i"%i,'AREA')
        lamp.shape = "RECTANGLE"
        lamp.size,lamp.size_y,lamp.energy = w,h,power
        obj = bpy.data.objects.new(lamp.name,lamp)
        sc.collection.objects.link(obj)
        aim(obj,p,(0,0,.65))
    views = {"front":((6.2,-8.8,3.25),69),"rear":((-6.2,8.8,2.99),69),
             "nose":((0,-10,1.08),3.13),"back":((0,10,1.08),3.13),
             "side":((10,0,.74),5.42),"top":((0,0,10),8.0)}
    cameras = {}
    for name,(pos,f) in views.items():
        data = bpy.data.cameras.new(name)
        cam = bpy.data.objects.new(name,data)
        sc.collection.objects.link(cam)
        aim(cam,pos,(0,0,.73))
        if f < 10:
            data.type = 'ORTHO'
            data.ortho_scale = f
        else:
            data.lens = f
        cameras[name] = cam
    sc.camera = cameras["front"]
    bpy.ops.object.select_all(action="DESELECT")
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.region_3d.view_perspective = 'CAMERA'
            space.shading.color_type = 'MATERIAL'
            space.overlay.show_overlays = False
    bpy.context.preferences.filepaths.save_version = 1
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/"Sylphy-Classic.blend"),compress=True)
    for name in ARGS:
        if name in cameras:
            sc.camera = cameras[name]
            sc.render.filepath = str(OUT/(name+".png"))
            bpy.ops.render.render(write_still=True)
