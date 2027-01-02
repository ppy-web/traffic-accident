"""Shared modelling units, materials and parametric mesh operations for V800.

u increases aft in the side elevation, w runs from the plan centreline
and h is measured up from the ground in the supplied 1122 x 1402 drawing.
Calibrate the three axes independently, and locate the four wheel hubs
from PLAYER_VEHICLES.v800 in metres.
"""
from bisect import bisect_right
from collections import defaultdict
from math import cos, pi, sin, exp, sqrt
from pathlib import Path
import sys

import bpy
import mathutils
from mathutils import Vector, Matrix

ROOT = Path(__file__).resolve().parents[3]
REFERENCE = ROOT / "ui/car/尊界V800豪华MPV四视图-1.png"
MOBILE = "--mobile" in sys.argv
GAME = MOBILE or "--game" in sys.argv
LIVE = not bpy.app.background

# Reference blueprint pixel spans (1122 x 1402):
# Side elevation: x=15..1111 (1096 px), y=44..447 (403 px, ground y=447).
# Top plan view body (excluding mirrors): half-width = 185 px (370 px full).
SX = 5.500 / 1096.0
SY = 2.000 / 370.0
SZ = 1.950 / 403.0
MID = 563.0

# Exact wheel hub coordinates from src/core/PlayerVehicles.ts (v800):
# wheelBaseHalf=1.78, axleCenterZ=-0.08, wheelTrackHalf=0.84, wheelRadius=0.409
# Blender +Y = forward, so front Y=+1.860, rear Y=-1.700.
FRONT = MID - 1.860 / SX   # ~192.35 px
REAR = MID + 1.700 / SX    # ~901.76 px
WHEEL_RADIUS = 0.409       # metres
RIM_RADIUS = 0.312         # flagship large forged pie-dish wheel matching blueprint
AXLES = {
    "FL": (FRONT, -0.840),
    "FR": (FRONT,  0.840),
    "RL": (REAR,  -0.840),
    "RR": (REAR,   0.840),
}

sc = bpy.context.scene
groups = {}
roles = {}
parts = defaultdict(list)
group = "01  /  Coachwork"
wheel_label = None


def lod(studio, desktop, mobile):
    return mobile if MOBILE else desktop if GAME else studio


def link(name, data, category=None):
    label = category or group
    if label not in groups:
        groups[label] = bpy.data.collections.new(label)
        sc.collection.children.link(groups[label])
    obj = bpy.data.objects.new(name, data)
    groups[label].objects.link(obj)
    return obj


def colour(h):
    def channel(i):
        a = int(h[i:i+2], 16) / 255
        return a/12.92 if a <= .04045 else ((a+.055)/1.055)**2.4
    return (*[channel(i) for i in (0, 2, 4)], 1.)


def material(name, tint, metallic=.05, rough=.35, role="Details", emit=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = colour(tint)
    node = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    for slot, value in [
        ("Base Color", m.diffuse_color),
        ("Metallic", metallic),
        ("Roughness", rough),
        ("Emission Color", m.diffuse_color),
        ("Emission Strength", emit),
        ("Coat Weight", .45 if role in ("Coachwork", "Accent") else .08),
        ("Coat Roughness", .12 if role in ("Coachwork", "Accent") else .14),
    ]:
        node.inputs[slot].default_value = value
    roles[m] = role
    return m


def bsdf(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


# Calibrated Maextro V800 flagship launch livery (from real studio photos):
# Coachwork = lower Rich Espresso Bronze (ONLY tintable body region in Garage)
# Accent    = upper Warm Ivory Champagne Gold (stays champagne during Garage repaint)
# cladding  = Satin Titanium Warm-Grey lower rocker & rear valance (stays grey on repaint)
paint = material("Espresso bronze  /  clearcoat", "4B3527", .58, .21, "Coachwork")
champagne = material("Champagne gold  /  clearcoat", "DFD4C3", .48, .22, "Accent")
cladding = material("Satin titanium cladding", "6A6562", .36, .34, "Details")
chrome = material("Mirror chrome", "ECEFF2", .90, .13, "Chrome")
champ_chrome = material("Champagne chrome", "DDD1C1", .88, .14, "Chrome")
brushed = material("Brushed champagne silver", "D4C7B7", .82, .24, "Chrome")
dish_gold = material("Champagne forged dish", "DDD2C3", .84, .16, "Chrome")
machined = material("Forged diamond cut", "E3E6EA", .80, .20, "Chrome")
alloy_dark = material("Graphite forging", "32363D", .65, .28, "Details")
glass = material("Front side thermal glass", "0C1118", .12, .08, "Glass")
windshield_glass = material("Solar windshield glass", "15223C", .18, .07, "Glass")
privacy = material("Rear privacy glass", "090E14", .12, .08, "Glass")
piano = material("Obsidian lacquer", "0E1217", .22, .16, "Details")
lidar_ruby = material("LiDAR ruby optical", "5A2B36", .25, .10, "Details")
rubber = material("Sidewall", "191B1F", .01, .64, "Rubber")
inset = material("Recess", "090C10", .01, .58, "Rubber")
trim = material("Anthracite", "2B3038", .38, .36, "Details")
smoke = material("Lens bed", "1E222A", .38, .20, "Details")
ruby = material("Smoked ruby lens", "4A0A14", .32, .18, "Details")
led = material("Starlight DRL  /  white", "F2F7FF", .06, .18, "Led", 1.85)
tail = material("Starlight tail  /  ruby", "FF3422", .04, .22, "Tail", 1.65)
tail_koi = material("Starlight Koi OLED", "FFFFFF", .12, .14, "TailKoi", 1.8)
backup = material("Reverse lamp", "9BA6B4", .28, .22, "Backup", 0.0)
white = material("Porcelain", "F0F2F4", .05, .38, "Chrome")
plate = material("Plate", "FFFFFF", .08, .32, "Plate")
seat_beige = material("Warm beige leather", "C4BCB0", .015, .58, "Interior")
dash_dark = material("Graphite cabin", "242930", .03, .56, "Interior")

bsdf(glass).inputs["Alpha"].default_value = .78
bsdf(glass).inputs["Specular IOR Level"].default_value = .24
bsdf(glass).inputs["Coat Weight"].default_value = .18
bsdf(windshield_glass).inputs["Alpha"].default_value = .58
bsdf(windshield_glass).inputs["Specular IOR Level"].default_value = .30
bsdf(windshield_glass).inputs["Coat Weight"].default_value = .26
bsdf(privacy).inputs["Alpha"].default_value = .82
bsdf(privacy).inputs["Specular IOR Level"].default_value = .28
bsdf(privacy).inputs["Coat Weight"].default_value = .20
bsdf(paint).inputs["Coat Weight"].default_value = .68
bsdf(paint).inputs["Coat Roughness"].default_value = .075
bsdf(champagne).inputs["Coat Weight"].default_value = .56
bsdf(champagne).inputs["Coat Roughness"].default_value = .095


def P(u, w, h):
    return Vector((w * SY, (MID - u) * SX, h * SZ))


def mix(a, b, t):
    return a + (b - a) * t


def ramp(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def bell(x, c, w):
    return exp(-((x - c) / w) ** 2)


def spline(table, x, col=1):
    i = min(len(table) - 2, max(0, bisect_right(table, (x, float("inf"))) - 1))
    a, b = table[i:i+2]
    prev, nex = table[max(0, i-1)], table[min(len(table)-1, i+2)]
    d = b[0] - a[0]
    t = min(1, max(0, (x - a[0]) / d))
    m = d * (b[col] - prev[col]) / (b[0] - prev[0])
    n = d * (nex[col] - a[col]) / (nex[0] - a[0])
    return mix(a[col], b[col], t * t * (3 - 2 * t)) + t * (1 - t) * ((1 - t) * m - t * n)


def mesh(name, m, verts, faces, smooth=True):
    geo = bpy.data.meshes.new(name)
    geo.from_pydata(verts, [], faces)
    geo.update()
    if smooth:
        geo.polygons.foreach_set("use_smooth", [True] * len(faces))
    obj = link(name, geo)
    geo.materials.append(m)
    role = wheel_label or roles[m]
    if name == "Champagne hood":
        role = "HoodPanel"
    parts[role].append(obj)
    return obj


def grid(name, m, nu, nv, point, flip=False, smooth=True, wrap=False):
    n = nu if wrap else nu + 1
    points = [point(i / nu, j / nv) for j in range(nv + 1) for i in range(n)]
    faces = []
    for j in range(nv):
        for i in range(nu):
            a, b = j * n + i, j * n + (i + 1) % n
            f = (a, b, b + n, a + n)
            faces.append(f[::-1] if flip else f)
    return mesh(name, m, points, faces, smooth)


def tube(name, m, points, r, sides=6, loop=False):
    vs, fs, normal = [], [], None
    for i, p in enumerate(points):
        a = points[i - 1] if i or loop else p
        b = points[(i + 1) % len(points)] if i + 1 < len(points) or loop else p
        delta = b - a
        axis = delta.normalized() if delta.length > 1e-8 else Vector((0, 1, 0))
        if normal is None:
            normal = axis.orthogonal().normalized()
        normal = (normal - axis * axis.dot(normal))
        normal = normal.normalized() if normal.length > 1e-8 else axis.orthogonal().normalized()
        other = axis.cross(normal)
        for k in range(sides):
            t = 2 * pi * k / sides
            vs.append(p + (normal * cos(t) + other * sin(t)) * r * SY)
            if i + 1 < len(points) or loop:
                x, y = i * sides + k, i * sides + (k + 1) % sides
                fs.append((x, y, (y + sides) % (len(points) * sides), (x + sides) % (len(points) * sides)))
    if not loop:
        fs.extend([tuple(reversed(range(sides))), tuple(range(len(vs) - sides, len(vs)))])
    return mesh(name, m, vs, fs)


def line(name, m, n, f, r, sides=5):
    return tube(name, m, [f(i / n) for i in range(n + 1)], r, sides)


def block(name, m, pos, size, bevel=0, angle=0):
    dims = Vector((size[1] * SY, size[0] * SX, size[2] * SZ))
    mat = Matrix.Rotation(angle, 3, 'X')
    vs = [
        P(*pos) + mat @ Vector((x * dims.x / 2, y * dims.y / 2, z * dims.z / 2))
        for z in (-1, 1) for x, y in [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    ]
    o = mesh(
        name, m, vs,
        [(3, 2, 1, 0), (4, 5, 6, 7)] + [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)],
        False,
    )
    if bevel:
        mod = o.modifiers.new("Edge radius", 'BEVEL')
        mod.width, mod.segments = bevel * SY, lod(4, 2, 1)
        mod.harden_normals = True
    return o


def rounded(points, amount=.2, n=4):
    path_pts = []
    for i, p in enumerate(points):
        a, b, c = Vector(points[i - 1]), Vector(p), Vector(points[(i + 1) % len(points)])
        for k in range(n + 1):
            t = k / n
            path_pts.append(b + (a - b) * (amount * (1 - t) ** 2) + (c - b) * (amount * t * t))
    return path_pts


def sequence(a, b, segments):
    return [mix(a, b, i / segments) for i in range(segments + 1)]


def path(points, steps, closed=False):
    """Centripetal Catmull-Rom through measured points."""
    pts = [Vector(p) for p in points]
    out = []
    for i in range(len(pts) if closed else len(pts) - 1):
        b, c = pts[i], pts[(i + 1) % len(pts)]
        a = pts[i - 1] if (i or closed) else b * 2 - c
        d = pts[(i + 2) % len(pts)] if closed or i + 2 < len(pts) else 2 * c - b
        ab, bc, cd = [max(.0001, sqrt((p - q).length)) for p, q in [(a, b), (b, c), (c, d)]]
        l = ((b - a) * (bc / ab) + (c - b) * (ab / bc)) * (bc / (ab + bc))
        r = ((c - b) * (cd / bc) + (d - c) * (bc / cd)) * (bc / (bc + cd))
        for j in range(steps):
            f = j / steps
            out.append(b.lerp(c, f * f * (3 - 2 * f)) + (l * (1 - f) - r * f) * (f * (1 - f)))
    if not closed:
        out.append(pts[-1])
    return out


class Rail:
    """C2 cubic interpolation along a rail, with optional clamped end slopes."""

    def __init__(self, rows, start=None, end=None):
        self.xx, yy = zip(*rows)
        self.y = yy
        dx = [b - a for a, b in zip(self.xx, self.xx[1:])]
        k = [(b - a) / h for a, b, h in zip(yy, yy[1:], dx)]
        n = len(yy)
        upper, rhs = [0.] * n, [0.] * n
        if start is not None:
            upper[0], rhs[0] = .5, 3 * (k[0] - start) / dx[0]
        for i in range(1, n - 1):
            a, b = dx[i - 1], dx[i]
            d = 2 * (a + b) - a * upper[i - 1]
            upper[i] = b / d
            rhs[i] = (6 * (k[i] - k[i - 1]) - a * rhs[i - 1]) / d
        if end is not None:
            rhs[-1] = (6 * (end - k[-1]) / dx[-1] - rhs[-2]) / (2 - upper[-2])
        for i in range(n - 2, -1, -1):
            rhs[i] -= upper[i] * rhs[i + 1]
        self.poly = [
            (y, m - h * (2 * a + b) / 6, a / 2, (b - a) / (6 * h))
            for y, m, h, a, b in zip(yy, k, dx, rhs, rhs[1:])
        ]

    def __call__(self, x):
        i = max(0, min(len(self.xx) - 2, bisect_right(self.xx, x) - 1))
        t = x - self.xx[i]
        a, b, c, d = self.poly[i]
        return a + t * (b + t * (c + t * d))


def rails(rows, flat=()):
    return [
        Rail([(item[0], item[col]) for item in rows], *([0., 0.] if col in flat else []))
        for col in range(1, len(rows[0]))
    ]


def surf_norm(f, a, b, step=.03):
    u = f(a + step, b) - f(a - step, b)
    v = f(a, b + step) - f(a, b - step)
    c = u.cross(v)
    return c.normalized() if c.length > 1e-9 else Vector((0, 0, 1))


def tangent_shading(obj, normals):
    obj.data.normals_split_custom_set_from_vertices(normals)
    return obj


def patch(name, mat, xs, ys, sample, flip=False, normal=None, uv=None):
    n = len(xs)
    m = len(ys)
    verts = [sample(x, y) for y in ys for x in xs]
    faces = [(k, k + 1, k + 1 + n, k + n) for k in range(len(verts) - n) if k % n != n - 1]
    if flip:
        faces = [f[::-1] for f in faces]
    obj = mesh(name, mat, verts, faces)
    if uv:
        uvs = [
            uv(i / max(1, n - 1), j / max(1, m - 1))
            for j in range(m) for i in range(n)
        ]
        layer = obj.data.uv_layers.new(name="UVMap")
        for poly in obj.data.polygons:
            for loop_idx, v_idx in zip(poly.loop_indices, poly.vertices):
                layer.data[loop_idx].uv = uvs[v_idx]
    if normal:
        tangent_shading(obj, [normal(x, y) for y in ys for x in xs])
    return obj


def trimmed(name, mat, outer, holes, interior, sample, flip=False, normal=None, aspect=1.0):
    verts, polys = [], []
    for contour in [outer] + holes:
        inds = list(range(len(verts), len(verts) + len(contour)))
        poly = [Vector((x, y * aspect)) for x, y in contour]
        if sum(a.x * b.y - a.y * b.x for a, b in zip(poly, poly[1:] + poly[:1])) < 0:
            inds.reverse()
        verts.extend(poly)
        polys.append(inds)
    verts.extend(Vector((x, y * aspect)) for x, y in interior)
    out, _, fs, _, _, ids = mathutils.geometry.delaunay_2d_cdt(verts, [], polys, 0, .0005)
    faces = [f for f, origin in zip(fs, ids) if len(origin) == 1 and origin[0] == 0]
    used = sorted({i for face in faces for i in face})
    remap = {i: k for k, i in enumerate(used)}
    uv = [(out[i].x, out[i].y / aspect) for i in used]
    obj = mesh(
        name, mat, [sample(x, y) for x, y in uv],
        [tuple(remap[i] for i in (face[::-1] if flip else face)) for face in faces],
    )
    if normal:
        tangent_shading(obj, [normal(x, y) for x, y in uv])
    return obj


def join_rings(name, m, rings, flip=False, loop=True, smooth=True):
    n = len(rings[0])
    assert all(len(r) == n for r in rings)
    faces = []
    for j in range(len(rings) - 1):
        for i in range(n if loop else n - 1):
            a, b = n * j + i, n * j + (i + 1) % n
            face = (a, b, b + n, a + n)
            faces.append(face[::-1] if flip else face)
    return mesh(name, m, [v for r in rings for v in r], faces, smooth)
