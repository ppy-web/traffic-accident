"""HOWO 7. Metres, +Y forward, +Z up. The GLB export turns +Y into -Z."""
from collections import defaultdict
from math import cos, sin, tau
from pathlib import Path
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / "output/HOWO"
ARGS = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
LOW = "mobile" in ARGS
GAME = LOW or "game" in ARGS
SCENE = bpy.context.scene
SCENE.name = "HOWO 7  /  6×4 Tipper"
SCENE.unit_settings.system = 'METRIC'
SIDES = (-1, 1)
AXLES = {axle + side: Vector((x, y, .51))
         for axle, y in (("F", 2.47), ("R", -2.17), ("T", -3.25))
         for side, x in (("L", -1.025), ("R", 1.025))}
parts = defaultdict(list)
roles = {}
groups = {}
group = "01 Cab"
hub = None


def lod(desktop, mobile, studio=None):
    if not GAME and studio is not None:
        return studio
    return mobile if LOW else desktop


def link(name, data, category=None):
    label = category or group
    if label not in groups:
        groups[label] = bpy.data.collections.new(label)
        SCENE.collection.children.link(groups[label])
    obj = bpy.data.objects.new(name, data)
    groups[label].objects.link(obj)
    return obj


def mat(name, hex_color, metal=0., rough=.44, role="Details", glow=0.):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    c = [int(hex_color[i:i+2], 16) / 255 for i in (0, 2, 4)]
    rgba = (*(v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in c), 1.)
    material.diffuse_color = rgba
    bsdf = material.node_tree.nodes.get("Principled BSDF")
    for key, value in (("Base Color", rgba), ("Metallic", metal), ("Roughness", rough),
                       ("Emission Color", rgba), ("Emission Strength", glow)):
        bsdf.inputs[key].default_value = value
    if role == "Coachwork":
        bsdf.inputs["Coat Weight"].default_value = .48
        bsdf.inputs["Coat Roughness"].default_value = .12
    if role == "Glass":
        bsdf.inputs["Alpha"].default_value = .59
        material.surface_render_method = "BLENDED"
    roles[material] = role
    return material


paint = mat("Tangerine enamel", "F46721", .29, .27, "Coachwork")
steel = mat("Zinc plating", "ABB2B7", .68, .32, "Metal")
chrome = mat("Polished aluminium", "E0E5E9", .82, .17, "Metal")
iron = mat("Powder coat", "353C43", .38, .41)
trim = mat("Graphite", "222731", .11, .4)
black = mat("Recess", "0B1016", 0, .62, "Rubber")
rubber = mat("Vulcanized rubber", "202227", .01, .65, "Rubber")
glass = mat("Blue solar glass", "243E4D", .16, .1, "Glass")
seat = mat("Cab upholstery", "54535A", 0, .74, "Interior")
canvas = mat("Forest canvas", "256155", .01, .82, "Canvas")
webbing = mat("Canvas seams", "153F39", .01, .83, "Canvas")
white = mat("Reflective vinyl", "F5F3E6", .18, .28)
red = mat("Red tape", "D71D24", .18, .26)
amber = mat("Indicator", "FF8C0E", .09, .22, glow=.25)
yellow = mat("Warning yellow", "FFB922", .12, .29)
plate = mat("Plate", "FFFFFF", .08, .32, "Plate")
led = mat("Low beam", "E3F1FF", .24, .17, "Led", .65)
tail = mat("Stop lamp", "E3151D", .09, .18, "Tail", .42)
reverse = mat("Reverse lamp", "B5C7D3", .3, .22, "Backup")
ruby = mat("Lens surround", "720D15", .12, .24)


def mesh(name, m, points, faces, smooth=False, bevel=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.update()
    if smooth:
        data.polygons.foreach_set("use_smooth", [True] * len(faces))
    obj = link(name, data)
    data.materials.append(m)
    parts[hub or roles[m]].append(obj)
    if bevel and (not LOW or bevel >= .025):
        mod = obj.modifiers.new("Rolled edge", 'BEVEL')
        mod.width = bevel
        mod.segments = lod(2 if bevel >= .022 else 1, 1, 3)
        mod.harden_normals = True
    return obj


def prism(name, m, points, direction, bevel=0):
    """Extrude a planar contour. Accept clockwise and mirrored profiles."""
    pts = [Vector(p) for p in points]
    d = Vector(direction)
    n = len(pts)
    if sum((pts[i-1].cross(pts[i])).dot(d) for i in range(n)) < 0:
        pts.reverse()
    faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
    faces += [(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)]
    return mesh(name, m, pts+[p+d for p in pts], faces, bevel=bevel)


def box(name, m, pos, size, bevel=0):
    x, y, z = pos
    w, d, h = size
    return prism(name, m, [(x+a*w/2, y+b*d/2, z-h/2)
                          for a, b in ((-1,-1), (1,-1), (1,1), (-1,1))], (0, 0, h), bevel)


def panel(name, m, y, contour, depth, bevel=0):
    return prism(name, m, [(x, y, z) for x, z in contour], (0, depth, 0), bevel)


def side(name, m, x, contour, depth, bevel=0):
    return prism(name, m, [(x, y, z) for y, z in contour], (depth, 0, 0), bevel)


def skin(name, m, rows, wrap=False, flip=False, smooth=True):
    n = len(rows[0])
    faces = []
    for j in range(len(rows)-1):
        for i in range(n if wrap else n-1):
            a, b = j*n+i, j*n+(i+1) % n
            f = (a, b, b+n, a+n)
            faces.append(f[::-1] if flip else f)
    return mesh(name, m, [p for row in rows for p in row], faces, smooth)


def tube(name, m, coords, radius, count=None, loop=False, smooth=True):
    points = [Vector(p) for p in coords]
    n = count or lod(8, 5, 12)
    verts, faces = [], []
    u = None
    for i, p in enumerate(points):
        a = points[i-1] if loop or i else p
        b = points[(i+1) % len(points)] if loop or i+1 < len(points) else p
        tangent = (b-a).normalized()
        u = tangent.orthogonal().normalized() if u is None else (u-tangent*tangent.dot(u)).normalized()
        v = tangent.cross(u)
        for k in range(n):
            angle = tau*k/n
            verts.append(p + radius*(u*cos(angle)+v*sin(angle)))
            if loop or i+1 < len(points):
                l, r = i*n+k, i*n+(k+1) % n
                faces.append((l, r, (r+n) % (n*len(points)), (l+n) % (n*len(points))))
    if not loop:
        faces += [tuple(reversed(range(n))), tuple(range(len(verts)-n, len(verts)))]
    obj = mesh(name, m, verts, faces, smooth)
    if not loop:
        for cap in obj.data.polygons[-2:]:
            cap.use_smooth = False
    return obj
