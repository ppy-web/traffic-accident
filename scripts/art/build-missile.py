"""Highway Judge arcade power-up. Blender +Y forward, game -Z forward."""
from math import pi, sin, cos, tau
from pathlib import Path
import sys
import bpy
from mathutils import Vector

if not bpy.app.background:
    raise RuntimeError("Use --background to preserve any open scene.")
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from su7 import geometry as g
from su7.game import batch

args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
out = g.ROOT/"output/qa/missile"
out.mkdir(exist_ok=True, parents=True)
scene = g.sc
scene.name = "Highway Judge  /  Impact 07"
red = g.material("Vermilion lacquer", "FF3523", .18, .23)
ruby = g.material("Oxide red", "AB0C1C", .24, .3)
ivory = g.material("Ceramic white", "F5F6F3", .16, .29)
gold = g.material("Race yellow", "FFBC13", .16, .27)
ink = g.material("Ink", "10192B", .28, .32)
steel = g.material("Steel blue", "435268", .62, .27)
alloy = g.material("Alloy", "A8B6C1", .78, .26)
orange = g.material("Amber louvres", "FF6912", .17, .36, emit=.32)
hot = g.material("Hot ring", "FFD161", .1, .4, emit=1.6)
sides = 24 if "game" in args else 80


def point(z, r, t, w=0):
    """Draw in game space. z increases aft, w is tangent to the current ring."""
    return (r*cos(t)-w*sin(t), -z, r*sin(t)+w*cos(t))


def lathe(name, mat, profile):
    rings = [[point(z,r,tau*i/sides) for i in range(sides)] for z,r in profile]
    g.join_rings(name, mat, rings)


def band(name, mat, start, end, radius):
    lathe(name, mat, [(start, radius), (end, radius)])


def arc(name, mat, t, width, start, end, r):
    g.grid(name, mat, max(2, round(width*8)), 1,
           lambda u,v: point(g.mix(start,end,v), r, t+width*(u-.5)))


def blade(name, mat, t, contour, thick, bevel=0):
    """Clockwise in the side view, with chamfered trailing faces for the chase camera."""
    n = len(contour)
    verts = [point(z,r,t,w) for w in (-thick/2, thick/2) for z,r in contour]
    faces = [tuple(range(n)), tuple(reversed(range(n,2*n)))]
    faces.extend((i+n, (i+1)%n+n, (i+1)%n, i) for i in range(n))
    obj = g.mesh(name, mat, verts, faces, False)
    if bevel:
        edge = obj.modifiers.new("Edge highlight", 'BEVEL')
        edge.width = bevel
        edge.segments = 1 if "game" in args else 3
        edge.harden_normals = True


def shell():
    g.group = "01  /  Nose and fairing"
    # Close the tip with a small flat rather than coincident vertices.
    lathe("Rounded nose", red, [(-2.04,.032),(-2.027,.071),(-1.98,.125),
          (-1.85,.215),(-1.67,.304),(-1.47,.368),(-1.28,.403),
          (-1.13,.412),(-1.105,.408),(-1.096,.387)])
    g.mesh("Tip", red, [point(-2.04,.032,tau*i/sides) for i in range(sides)],
           [tuple(reversed(range(sides)))], False)
    band("Divider", ink, -1.11, -.98, .397)
    lathe("Front seam", alloy, [(-1.076,.393),(-1.067,.412),(-1.038,.412),(-1.031,.393)])
    lathe("Monocoque", ivory, [(-1.014,.397),(-.997,.412),(-.95,.416),
          (.46,.416),(.48,.411),(.493,.387)])
    band("Yellow collar", gold, -.942, -.829, .418)
    band("Keyline", ink, -.829, -.794, .418)
    band("Shoulder", ink, .475, .65, .396)
    lathe("Tail housing", red, [(.509,.393),(.528,.427),(.576,.442),
          (1.202,.442),(1.253,.431),(1.275,.382)])
    band("Inset", ruby, .64, .73, .444)
    band("White hoop", ivory, .58, .64, .444)

    # A curved paint mask follows the shell. Break long strokes at ring boundaries.
    g.group = "02  /  Racing graphics"
    for i in range(4):
        t = i*pi/2
        for z, mat in ((.13, ink),(.30, red)):
            for sign in (-1,1):
                g.grid("Arrow", mat, 5, 1, lambda u,v:
                       point(z+.155*u+.122*v,.421,t+sign*.59*u), flip=sign<0)
        for j in range(3):
            arc("Cooling slot", ink, t, .287, .834+.107*j, .899+.107*j, .449)
        arc("Rear index", gold, t, .33, 1.145, 1.209, .449)
        # Slanted '07' competition number, always readable from the outside.
        def mark(x1, x2, y1, y2):
            def sample(u,v):
                h = g.mix(y1,y2,u)
                return point(-.336-g.mix(x2,x1,v)-h*.22,.421,t+h/.416)
            g.grid("07", ink, max(1,round((y2-y1)*17)), 1, sample)
        mark(-.264,-.197,-.161,.161)
        mark(-.082,-.015,-.161,.161)
        mark(-.197,-.082,.096,.161)
        mark(-.197,-.082,-.161,-.096)
        mark(.032,.251,.096,.161)
        g.grid("07", ink, 5, 1, lambda u,v:
               point(-.336-.107-.166*u+.071*v,.421,t+g.mix(-.161,.096,u)/.416))


def fins():
    g.group = "03  /  Swept fins"
    for i in range(4):
        t = pi/4+i*pi/2
        blade("Root", ink, t, [(.245,.377),(.404,.505),(1.304,.505),
              (1.372,.388),(1.15,.355)], .202, .029)
        blade("Swept vane", red, t, [(.332,.46),(.96,.988),(1.156,1.093),
              (1.74,1.093),(1.527,.765),(1.351,.459)], .137, .024)
        blade("White stripe", ivory, t, [(.829,.867),(.948,.967),
              (1.667,.967),(1.602,.867)], .144, .006)
        blade("Winglet", ruby, t, [(1.034,1.008),(1.134,1.12),
              (1.744,1.12),(1.797,1.052),(1.724,1.008)], .213, .027)
        blade("Winglet tip", gold, t, [(1.565,1.019),(1.65,1.102),
              (1.75,1.102),(1.803,1.05),(1.754,1.019)], .216, .012)
        blade("Canard", steel, t, [(-.717,.392),(-.391,.606),
              (-.158,.606),(-.236,.392)], .076, .015)
        blade("Canard cap", red, t, [(-.421,.577),(-.372,.627),
              (-.134,.627),(-.153,.577)], .083, .01)


def exhaust():
    g.group = "04  /  Exhaust bezel"
    lathe("Rear socket", ink, [(1.226,.384),(1.266,.419),(1.305,.421),
          (1.345,.405),(1.464,.405),(1.516,.364),(1.549,.362)])
    lathe("Machined rim", alloy, [(1.302,.414),(1.313,.431),
          (1.348,.431),(1.353,.399)])
    lathe("Amber annulus", orange, [(1.354,.405),(1.358,.418),
          (1.445,.418),(1.491,.383)])
    for i in range(12):
        t = i*tau/12
        blade("Exhaust petal", steel, t, [(1.337,.393),(1.364,.445),
              (1.465,.445),(1.577,.378),(1.577,.339),(1.424,.335)], .157)
    lathe("Nozzle lip", alloy, [(1.509,.349),(1.567,.375),
          (1.596,.371),(1.608,.352),(1.608,.317),(1.587,.309)])
    lathe("Inner sleeve", ink, [(1.602,.317),(1.56,.307),(1.425,.241)])
    lathe("Ignition ring", orange, [(1.554,.299),(1.535,.281),(1.518,.279)])
    lathe("Chamber", ruby, [(1.46,.257),(1.447,.232),(1.407,.208)])
    lathe("Core", orange, [(1.422,.219),(1.395,.19),(1.39,.16)])
    g.mesh("Emitter", hot, [point(1.39,.16,tau*i/sides) for i in range(sides)],
           [tuple(range(sides))], False)


def export():
    bpy.context.view_layer.update()
    data = batch("Impact", g.parts["Details"], Vector(), bpy.context.evaluated_depsgraph_get())
    total = len(data.loop_triangles)
    if total > 5500:
        raise ValueError(f"Exceeds power-up budget: {total}")
    mat = g.material("Impact paint","FFFFFF",.22,.32)
    g.bsdf(mat).inputs["Coat Weight"].default_value = 0
    g.bsdf(mat).inputs["Coat Roughness"].default_value = .03
    mat.use_backface_culling = True
    data.materials.append(mat)
    g.link("Impact", data, "05  /  Game").select_set(True)
    path = g.ROOT/"public/assets/models/impact.glb"
    bpy.ops.export_scene.gltf(
        filepath=str(path), use_selection=True, export_format='GLB', export_yup=True,
        export_vertex_color='ACTIVE', export_animations=False, export_texcoords=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_color_quantization=8)
    print(f"Exported {total:,} triangles | {path.stat().st_size:,} bytes")


def studio():
    draft = "draft" in args
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 6 if draft else 32
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 3
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.color = (.42,.48,.6)
    scene.render.image_settings.file_format = 'PNG'
    scene.render.resolution_x, scene.render.resolution_y = (1024,640) if draft else (1920,1200)
    bpy.ops.mesh.primitive_plane_add(size=600, location=(0,0,-1.25))
    floor = bpy.context.object
    floor.data.materials.append(g.material("Backdrop", "1F2B3D", .18, .61))

    def aim(obj, target=Vector()):
        obj.rotation_euler = (target-obj.location).to_track_quat('-Z','Y').to_euler()

    def softbox(pos, power, size, colour):
        bpy.ops.object.light_add(type='AREA', location=pos)
        lamp = bpy.context.object
        lamp.data.energy, lamp.data.size, lamp.data.color = power, size, colour
        aim(lamp)

    softbox((2,4,6), 640, 4, (1,.94,.87))
    softbox((-4,-3,3), 820, 3, (.62,.78,1))
    softbox((4,-3,1), 320, 3.5, (1,.82,.66))
    bpy.ops.object.camera_add()
    cam = scene.camera = bpy.context.object
    cam.data.lens = 68
    for name, eye in (("front",(7.25,5,2.88)),("aft",(7.1,-6.1,2.98)),
                      ("rear",(0,-7.8,1.1)),("side",(8.9,0,.3))):
        cam.location = eye
        aim(cam, Vector((0,-1.1,0)) if name == "rear" else Vector())
        if name == "front":
            bpy.ops.wm.save_as_mainfile(filepath=str(out/("draft.blend" if draft else "Impact.blend")), compress=True)
        if name in args:
            scene.render.filepath = str(out/(name+".png"))
            bpy.ops.render.render(write_still=True)


shell()
fins()
exhaust()
if "game" in args:
    export()
else:
    studio()
