"""Small surface modeller. X left, Y aft, Z up. GLB noses point along +Z."""
from collections import defaultdict
from math import cos, sin, pi
from pathlib import Path
import sys

import bpy
from mathutils import Vector as V

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "output/Sylphy"
OUT.mkdir(exist_ok=True, parents=True)
ARGS = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
LOW = "mobile" in ARGS
GAME = LOW or "game" in ARGS
LENGTH = 4631
MID = LENGTH/2
FRONT, REAR = 908, 3608
RADIUS = 320.2
AXLES = {"FL": (770, FRONT, RADIUS), "FR": (-770, FRONT, RADIUS),
         "RL": (770, REAR, RADIUS), "RR": (-770, REAR, RADIUS)}
STEERING = (365, 1755, 906)
ORIGINS = {"Steering_Wheel": STEERING}
for axle, pos in AXLES.items():
    ORIGINS["Wheel_"+axle] = pos
    ORIGINS["BrakePad_"+axle] = pos
SCENE = bpy.context.scene
SCENE.name = "Sylphy Classic  ·  1.6 CVT"
SCENE.unit_settings.system = 'METRIC'
SCENE.unit_settings.length_unit = 'MILLIMETERS'


def n(high, low):
    return low if LOW else high


def sample(a, b, count):
    return [a+(b-a)*i/count for i in range(count+1)]


def clamp(t):
    return min(1., max(0., t))


def fade(a, b, x):
    t = clamp((x-a)/(b-a))
    return t*t*(3-2*t)


def interp(points, x):
    """Cubic Hermite through scalar stations, limiting tangents at extrema."""
    def slope(k):
        if k <= 0 or k >= len(points)-1:
            return 0
        x0, y0 = points[k-1]
        x1, y1 = points[k]
        x2, y2 = points[k+1]
        a, b = (y1-y0)/(x1-x0), (y2-y1)/(x2-x1)
        return 2*a*b/(a+b) if a*b > 0 else 0
    for i, ((a, h), (b, j)) in enumerate(zip(points, points[1:])):
        if x <= b:
            t = clamp((x-a)/(b-a))
            return h+(j-h)*t*t*(3-2*t)+(b-a)*t*(1-t)*((1-t)*slope(i)-t*slope(i+1))
    return points[-1][1]


def rgb(h):
    def linear(v):
        x = int(v, 16)/255
        return x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4
    return (*(linear(h[i:i+2]) for i in (0, 2, 4)), 1.)


# Material names double as the renderer's animation and paint contract.
palette = {
    "Coachwork": ("F0F0EB", .28, .225), "Glass": ("233339", .12, .115),
    "Moulding": ("1A1F25", .34, .34), "Chrome": ("D8DDE1", .91, .124),
    "Intake": ("07090B", .975, .78),
    "Rim": ("BAC0C6", .49, .315),
    "Trim": ("32383E", .02, .65), "Steering_Wheel": ("26292E", .04, .43),
    "Mirror": ("B6CEE0", .8, .09), "Plate": ("244777", .14, .35),
    "Screens": ("223746", .05, .25), "Lens": ("BAC9D2", .23, .06),
    "LED_Red": ("E41115", .24, .14), "Stop_lamp": ("B6070C", .21, .18),
    "Projector": ("FFF3DC", .52, .21), "Reverse": ("C0C5C9", .4, .21),
    "Ruby": ("9B0713", .23, .132), "Optics": ("707982", .8, .116),
}
groups = defaultdict(lambda: ([], [], [], []))
BLACK, DARK, GREY, LIGHT = "090D11", "171C23", "424952", "BABFC6"


def patch(part, pts, faces, tint=None, normal=None, uv=None):
    """Keep sharp edges between patches and continuous normals within each."""
    verts, polys, colors, coords = groups[part]
    start = len(verts)
    base = V(ORIGINS.get(part, (0, MID, 0)))
    flip = False
    if normal is not None:
        # Work from a non-degenerate central face (grid ends may meet at a tip).
        f = faces[len(faces)//2]
        a,b,c = (V(pts[i]) for i in f[:3])
        flip = (b-a).cross(c-a).dot(V(normal)) < 0
    for v in pts:
        verts.append((V(v)-base)*.001)
    for f in faces:
        if part in ("Coachwork", "HoodPanel") and len(f) == 4:
            # Tapered lofts converge at the deck corners and A/C pillars.
            # Collapse the repeated tip before Blender triangulates the quad.
            f = tuple(j for i, j in enumerate(f)
                      if (verts[start+j]-verts[start+f[i-1]]).length_squared > 1e-14)
            if len(f) < 3:
                continue
        polys.append(tuple(start+i for i in (reversed(f) if flip else f)))
    if isinstance(tint, list):
        assert len(tint) == len(pts)
        colors.extend(tint)
    else:
        color = tint or palette.get(part, palette["Rim"])[0]
        colors.extend([color]*len(pts))
    if uv is not None:
        coords.extend(uv)


def grid(part, rows, normal, tint=None, closed=False):
    w = len(rows[0])
    assert len(rows) > 1 and all(len(row) == w for row in rows), part
    faces = []
    for row in range(len(rows)-1):
        for j in range(w if closed else w-1):
            i = row*w+j
            k = row*w+(j+1)%w
            faces.append((i,k,k+w,i+w))
    patch(part, [pt for row in rows for pt in row], faces, tint, normal)


def fan(part, ring, normal, tint=None, center=None):
    pts = [V(p) for p in ring]
    c = V(center) if center is not None else sum(pts, V())/len(pts)
    patch(part, pts+[c], [(len(pts), i, (i+1)%len(pts)) for i in range(len(pts))], tint, normal)


def line(part, points, radius, tint=None, closed=False, steps=None):
    pts = [V(p) for p in points]
    steps = steps or n(6, 3)
    rows = []
    axis = None
    for i,p in enumerate(pts):
        prev = pts[i-1] if i or closed else p
        nxt = pts[(i+1)%len(pts)] if i+1<len(pts) or closed else p
        t = ((p-prev).normalized()+(nxt-p).normalized()).normalized()
        if axis is None or abs(t.dot(axis)) > .999:
            axis = t.orthogonal().normalized()
        axis = (axis-t*axis.dot(t)).normalized()
        b = t.cross(axis)
        rows.append([p+radius*(axis*cos(a)+b*sin(a)) for a in sample(0,2*pi,steps)[:-1]])
    if closed:
        rows.append(rows[0])
    grid(part, rows, None, tint, True)


def path(points, steps):
    """Sample a polyline without doubling the corners."""
    out = []
    for a, b in zip(points, points[1:]):
        for t in sample(0, 1, steps)[:-1]:
            out.append(tuple(x+(y-x)*t for x, y in zip(a, b)))
    return out+[points[-1]]


def strip(part, rows, normal, shades):
    """One smooth strip with a colour ramp across its section."""
    grid(part, rows, normal, list(shades)*len(rows))


def box(part, c, size, tint=None, bevel=0):
    x,y,z = c
    w,d,h = [v/2 for v in size]
    r = min(bevel, w*.95, d*.95, h*.95)
    if r:
        rings = []
        for a,b in [(-h,r), (-h+r,0), (h-r,0), (h,r)]:
            ring = []
            for i,(sx,sy) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
                for angle in sample(i*pi/2, (i+1)*pi/2, n(3,1)):
                    ring.append((x+sx*(w-r)+(r-b*.9)*cos(angle),
                                 y+sy*(d-r)+(r-b*.9)*sin(angle),z+a))
            rings.append(ring)
        grid(part, rings, None, tint, True)
        for ring,sign in [(rings[0],-1),(rings[-1],1)]:
            fan(part, ring, (0,0,sign), tint)
    else:
        for k in range(3):
            for s in (-1,1):
                corners = []
                for u,v in [(-1,-1),(1,-1),(1,1),(-1,1)]:
                    q = V(c)
                    q[k] += size[k]*s/2
                    q[(k+1)%3] += size[(k+1)%3]*u/2
                    q[(k+2)%3] += size[(k+2)%3]*v/2
                    corners.append(q)
                patch(part, corners, [(0,1,2,3)], tint, tuple(s if i==k else 0 for i in range(3)))


def quad(part, corners, u0=0., u1=1., normal=(0,1,0)):
    # upper left clockwise, seen from outside. glTF flips UV V on export.
    patch(part, corners, [(0,1,2,3)], None, normal, [(u0,1),(u1,1),(u1,0),(u0,0)])


def mat_for(name, use_colors):
    color, metal, rough = palette[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes = mat.node_tree.nodes
    shader = nodes.get("Principled BSDF")
    inputs = shader.inputs
    mat.diffuse_color = rgb(color)
    inputs["Metallic"].default_value = metal
    inputs["Roughness"].default_value = rough
    inputs["Base Color"].default_value = rgb(color)
    if use_colors:
        attr = nodes.new("ShaderNodeVertexColor")
        attr.layer_name = "Tint"
        mat.node_tree.links.new(attr.outputs["Color"],inputs["Base Color"])
    if name in ("Glass", "Lens"):
        inputs["Alpha"].default_value = .39 if name=="Glass" else .065
        mat.surface_render_method = 'BLENDED'
    if name=="Coachwork":
        inputs["Coat Weight"].default_value = .68
        inputs["Coat Roughness"].default_value = .09
    return mat


def bake():
    materials = {}
    count = 0
    for name,(verts,faces,colors,uvs) in groups.items():
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(verts, [], faces)
        mesh.polygons.foreach_set("use_smooth", [True]*len(faces))
        key = "Rim" if name.startswith(("Wheel_", "BrakePad_")) else name
        if name == "HoodPanel":
            key = "Coachwork"
        tinted = key in ("Chrome","Moulding","Trim","Rim","Ruby","Optics","Steering_Wheel")
        if tinted:
            attr = mesh.color_attributes.new(name="Tint", type="BYTE_COLOR", domain="POINT")
            lut = {c:rgb(c) for c in set(colors)}
            attr.data.foreach_set("color", [ch for c in colors for ch in lut[c]])
        if uvs:
            assert len(uvs)==len(verts)
            layer = mesh.uv_layers.new()
            for loop in mesh.loops:
                layer.data[loop.index].uv = uvs[loop.vertex_index]
        if key not in materials:
            materials[key] = mat_for(key,tinted)
        mesh.materials.append(materials[key])
        mesh.update()
        if "stats" in ARGS:
            print(name, len(mesh.loop_triangles), flush=True)
        obj = bpy.data.objects.new(name,mesh)
        SCENE.collection.objects.link(obj)
        if name in ORIGINS:
            obj.location = (V(ORIGINS[name])-V((0,MID,0)))*.001
        count += len(mesh.loop_triangles)
        if name == "Wheel_FL":
            # All four 195/60 R16s use the same mesh but independent pivots.
            for axle in ("FR","RL","RR"):
                wheel = bpy.data.objects.new("Wheel_"+axle,mesh)
                SCENE.collection.objects.link(wheel)
                wheel.location = (V(AXLES[axle])-V((0,MID,0)))*.001
                if axle.endswith("R"):
                    wheel.rotation_euler.z = pi
                count += len(mesh.loop_triangles)
    print("Sylphy triangles",count,"batches",len(groups),flush=True)


def export():
    target = ROOT/"public/assets/models"/("player-sedan-mobile.glb" if LOW else "player-sedan-draco.glb")
    bpy.ops.export_scene.gltf(filepath=str(target), export_format="GLB", export_yup=True,
        export_vertex_color="ACTIVE", export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=11,
        export_draco_color_quantization=8)
    print(target, target.stat().st_size, flush=True)
