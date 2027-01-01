"""Blender inspection cameras and studio."""
from math import pi
import bpy
from mathutils import Vector
from . import geometry as g
from .geometry import sc, link, REFERENCE

g.group = "09  /  Lighting studio"
from . import lighting, deck, headlights, taillights
for material in (g.paint,deck.blade):
    lighting.enamel(material)

def aim(obj, pos, look=(0,0,.73)):
    obj.location = pos
    obj.rotation_euler = (Vector(look)-Vector(pos)).to_track_quat('-Z','Y').to_euler()


def camera(name, pos, scale):
    cam = link(name,bpy.data.cameras.new(name))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    aim(cam,pos)
    return cam


views = {
    "front":camera("Front three-quarter",(-6.9,8.24,2.48),6),
    "rear":camera("Rear three-quarter",(6.95,-8.25,2.65),6.1),
    "side":camera("Side elevation",(-10,0,.73),5.8),
    "nose":camera("Front elevation",(0,10,.73),3.35),
    "back":camera("Rear elevation",(0,-10,.73),3.35),
    "top":camera("Plan view",(0,0,10),8.6),
}
views["top"].rotation_euler = (0,0,-pi/2)
views["top"].data.ortho_scale = 5.9
views["rim"] = camera("Forged alloy",(-4.6,1.9,.74),1.46)
aim(views["rim"],(-4.6,1.9,.74),(-.91,1.53,.40))
views["lamp"] = camera("Headlight detail",headlights.TARGET+headlights.AXIS*4,headlights.WIDTH)
aim(views["lamp"],headlights.TARGET+headlights.AXIS*4,headlights.TARGET)
views["halo"] = camera("Halo detail",taillights.CAM,1.86)
views["halo"].data.type = "PERSP"
views["halo"].data.lens = 47.3
aim(views["halo"],taillights.CAM,taillights.AIM)
views["max"] = camera("Max rear reference",(0,-10.35,.92),4)
views["max"].data.type = "PERSP"
views["max"].data.lens = 1700*36/771
views["max"].data.shift_x = -11/771
aim(views["max"],(0,-10.35,.92),(0,0,.7337))
views["wing"] = camera("Active aero",(-1.739,-3.97,1.84),1.98)
views["wing"].data.type = "PERSP"
views["wing"].data.lens = 60
aim(views["wing"],(-1.739,-3.97,1.84),(-.065,-2.22,1.025))
views["wing-back"] = camera("Aero rear elevation",(0,-11.2,1.75),1.83)
aim(views["wing-back"],(0,-11.2,1.75),(0,-2.33,1.012))
views["links"] = camera("Aero actuators",(-.96,-3.36,1.29),.61)
aim(views["links"],(-.96,-3.36,1.29),(-.31,-2.321,1.032))
views["lidar"] = camera("Roof LiDAR",(-1.3,2.62,1.92),1.017)
aim(views["lidar"],(-1.3,2.62,1.92),(0,.216,1.398))
views["grille"] = camera("Millimetre wave radar",(-1.61,5.04,.99),2.33)
aim(views["grille"],(-1.61,5.04,.99),(0,2.345,.477))
views["catalog"] = camera("Exterior catalogue",(-8.61,7.28,1.8),5.84)
views["catalog"].data.type = "PERSP"
views["catalog"].data.lens = 67
aim(views["catalog"],(-8.61,7.28,1.8),(0,.15,.7))
for title in ["front","rear"]:
    views[title].data.type = "PERSP"
    views[title].data.lens = 70
plane = lighting.stage(aim)
ref = link("SU7 reference  /  earlier generation",None,"10  /  Reference")
ref.empty_display_type = "IMAGE"
ref.data = bpy.data.images.load(str(REFERENCE))
ref.data.pack()
ref.empty_display_size = 5.8
ref.hide_render = ref.hide_viewport = True
for key, title in [("halo","Halo detail"),("rear","Max rear elevation"),("lamp","Headlight detail")]:
    source = g.ROOT/"output/qa/su7-max/references"/(key+".png")
    if source.exists():
        detail = link("Reference  /  "+title,None,"10  /  Reference")
        detail.empty_display_type = "IMAGE"
        detail.data = bpy.data.images.load(str(source))
        detail.data.pack()
        detail.hide_render = detail.hide_viewport = True
sc.camera = views["wing"]
sc.frame_set(60)
outside = lighting.coast(aim)
# Solid mode renders the transparent lens covers as opaque plastic. Hide
# only those covers in the two editing view layers. Keep them in F12 renders.
for scene in (sc, outside):
    layer = scene.view_layers[0]
    layer.update()
    for obj in g.parts["Details"]:
        if obj.name.startswith(("Curved polycarbonate", "Smoke lens  /  encapsulation")):
            obj.hide_set(True,view_layer=layer)
    scene["wheelbase_mm"] = 3000
    scene["track_mm"] = [1693,1682]
    scene["nominal_body_mm"] = [4997,1963,1445]
    scene["paint"] = "Capri Blue"
notes = bpy.data.texts.new("SU7 Max  /  导览")
notes.write("""新一代小米 SU7 Max   ·   卡布里蓝   ·   21 英寸轮毂

两个场景共用同一套车身、轮组与尾翼。Capri Blue 为摄影棚，Daylight 为海岸日光。
第 1 帧收翼，16、32、60 帧依次展示 5°、12°、25°，第 94 帧收回。
点选 SU7 Max  /  active rear spoiler 可调整尾翼的升降、后移与倾角。
两组连杆各自朝向固定导向座。Active aero、Aero rear elevation、Aero actuators
三台相机分别展示后侧、正后方和连杆细节。尾翼行程与机构按公开照片比例估算。

06  /  Water drop optics  包含四颗透镜、反射杯、斜向日行灯和透明外罩。
06  /  Halo signature  包含熏黑灯壳、主光带、三道回纹和尾门接缝。
实体编辑视图隐藏四个透明灯罩以便观察结构，F12 渲染包含这些灯罩。
10  /  Reference  中的参考图已打包。原四视图用于造型，轮心以实际轴距为准。

复现参考角度时请选择以下相机并设置对应分辨率。
Headlight detail    1049 × 606
Halo detail         1867 × 384   第 1 帧
Max rear reference   771 × 355   第 1 帧

车头沿 +Y，Z 轴向上。尺寸以米建模，界面显示毫米。
模型依据公开外观与用户参考图重建。内饰、底部、感知组件内部和尾翼行程为造型近似。
""")
for scene in (sc,outside):
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.max_bounces = 5
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 1000 if scene==sc else 900
    scene.render.resolution_percentage = 100
    scene.cycles.adaptive_threshold = .015
    scene.render.fps = 24
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -.18 if scene==sc else -.37
    scene.render.filepath = "//SU7-wing.png" if scene==sc else "//SU7-coast.png"
for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        v = area.spaces.active
        v.overlay.show_overlays = False
        v.shading.type = 'SOLID'
        v.shading.color_type = 'MATERIAL'
        v.shading.light = 'STUDIO'
        v.shading.show_specular_highlight = True
        v.shading.background_type = 'VIEWPORT'
        v.shading.background_color = (.063,.079,.095)
        v.shading.show_cavity = False
        v.shading.studio_light = "studio.sl"
        v.region_3d.view_rotation = sc.camera.rotation_euler.to_quaternion()
        v.region_3d.view_distance = 3.0
        v.region_3d.view_location = (-.065,-2.22,1.025)
        v.region_3d.view_perspective = 'PERSP'
bpy.context.view_layer.update()
