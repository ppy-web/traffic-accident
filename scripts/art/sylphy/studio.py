"""A repeatable studio with fixed cameras for visual checks."""
from math import sin, cos, pi
from mathutils import Vector
import bpy
from .mesh import SCENE as sc, OUT, ARGS, sample


def aim(obj,pos,target):
    obj.location = pos
    obj.rotation_euler = (Vector(target)-Vector(pos)).to_track_quat('-Z','Y').to_euler()


def cyclorama():
    # Continuous floor-to-wall roll, with no horizon crossing the roof or
    # glass. The radius leaves room for the long-lens inspection cameras.
    steps = 112
    rings = [(8+4.8*sin(a), -.002+4.8*(1-cos(a))) for a in sample(0, pi/2, 18)]
    rings.append((12.8, 16))
    vertices = [(r*cos(t), r*sin(t), z) for r, z in rings for t in sample(0, 2*pi, steps)[:-1]]
    faces = [tuple(range(steps))]
    for i in range(len(rings)-1):
        for j in range(steps):
            a = i*steps+j
            b = i*steps+(j+1)%steps
            faces.append((a, a+steps, b+steps, b))
    mesh = bpy.data.meshes.new("Cyclorama")
    mesh.from_pydata(vertices, [], faces)
    mesh.polygons.foreach_set("use_smooth", [True]*len(faces))
    ground = bpy.data.objects.new(mesh.name, mesh)
    sc.collection.objects.link(ground)
    mat = bpy.data.materials.new("Basalt")
    mat.use_nodes = True
    inputs = mat.node_tree.nodes.get("Principled BSDF").inputs
    inputs["Base Color"].default_value = (.085, .108, .145, 1)
    inputs["Roughness"].default_value = .375
    ground.data.materials.append(mat)


def save():
    sc.world = bpy.data.worlds.new("Slate sky")
    sc.world.color = (.31,.37,.43)
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 32 if "final" in ARGS else 4
    sc.cycles.max_bounces = 5
    sc.cycles.diffuse_bounces = 1
    sc.view_settings.exposure = -.68
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 1920 if "final" in ARGS else 920
    sc.render.resolution_y = int(sc.render.resolution_x*.62)
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = 'AgX - Medium High Contrast'
    cyclorama()
    # Long strips trace the shoulders and a low, broad fill picks up the
    # concave wheel castings. Keep the cabin fill out of exterior shots.
    lights = [((2.5, -2.5, 6.2), 6, 3.8, 660), ((-3.8, 1.2, 3.4), 5.7, .72, 435),
              ((.8, 5, 3.8), 5.5, 1.8, 420), ((3.8, 0, 2.15), 6, .36, 178),
              ((-.6, -5, 1.64), 3.8, 1.86, 204), ((3.2, -.73, .7), 3.4, .72, 56),
              ((-3.2, .93, .8), 3.4, .72, 76), ((-1.3, -2, 5.3), 3, .26, 83),
              ((0, .29, 1.25), .82, .26, 6)]
    for i,(p,w,h,power) in enumerate(lights):
        lamp = bpy.data.lights.new("Strip %i"%i,'AREA')
        lamp.shape = "RECTANGLE"
        lamp.size,lamp.size_y,lamp.energy = w,h,power
        obj = bpy.data.objects.new(lamp.name,lamp)
        sc.collection.objects.link(obj)
        aim(obj,p,(0,0,.65))
    cabin_light = obj
    cabin_light.hide_render = True
    aim(cabin_light,lights[-1][0],(0,-.74,.86))
    views = {"front":((6.2,-8.8,3.25),69),"rear":((-6.2,8.8,2.99),69),
             "nose":((0,-6.7005,1.1274),69.4), "back":((0,7.7,1.16),69),
             "match":((0,-6.7005,1.1274),79.805), "elevation":((0,-7,1.02),3.13),
             "side":((7,0,1.79),5.42),"top":((0,0,10),8.0),
             "catalog":((5.72,-5.62,1.47),55), "quarter":((-5.72,5.62,1.57),55),
             "hero":((-1.915, -4.96, .491), 43.9),
             "headlamp":((2.1,-3.66,1.06),85), "taillamp":((2.1,3.65,1.10),85),
             "wheel":((2.82,-1.48,.43),54), "driver":((.365,.155,1.21),18),
             "cabin":((0,.205,1.268),14)}
    targets = {"nose":(0,0,.5495), "match":(0,0,.5495), "back":(0,0,.617),
               "hero":(0,0,.678),
               "headlamp":(.633,-2.11,.669), "taillamp":(.635,2.129,.843),
               "wheel":(.828,-1.4075,.38), "driver":(.365,-1.044,1.008),
               "cabin":(0,-.648,.895)}
    cameras = {}
    for name,(pos,f) in views.items():
        data = bpy.data.cameras.new(name)
        cam = bpy.data.objects.new(name,data)
        sc.collection.objects.link(cam)
        aim(cam,pos,targets.get(name, (0,0,.73)))
        if name in ("catalog", "quarter"):
            data.shift_x = -.045
            data.shift_y = -.028
        if name in ("match", "nose"):
            data.shift_y = .01
        if name == "hero":
            data.shift_x = .122
            data.shift_y = -.015
        data.clip_start = .06
        if f < 10:
            data.type = 'ORTHO'
            data.ortho_scale = f
        else:
            data.lens = f
        cameras[name] = cam
    sc.camera = cameras["catalog"]
    bpy.ops.object.select_all(action="DESELECT")
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.region_3d.view_perspective = 'CAMERA'
            space.shading.color_type = 'MATERIAL'
            space.overlay.show_overlays = False
    bpy.context.preferences.filepaths.save_version = 1
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT/"Sylphy-Classic.blend"),compress=True)
    size = sc.render.resolution_x, sc.render.resolution_y
    for name in ARGS:
        if name in cameras:
            sc.camera = cameras[name]
            # 2.60 × 1.88 crop of the front reference, for projecting
            # landmarks at a constant scale in successive iterations.
            sc.render.resolution_x, sc.render.resolution_y = (1040, 752) if name == "match" else size
            cabin_light.hide_render = name not in ("driver", "cabin")
            sc.render.filepath = str(OUT/(name+".png"))
            bpy.ops.render.render(write_still=True)
