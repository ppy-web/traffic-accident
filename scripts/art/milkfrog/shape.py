"""Milk frog in turnaround drawing coordinates (x from midline, forward, row)."""
from math import sin, cos, exp, pi, sqrt
import bpy
import bmesh
from mathutils import Vector

UNIT = 2.408 / 719
GOLD = (1, .612, .064)
HIP = (.867, .49, .048)
CREAM = (.995, .736, .364)
COCOA = (.125, .061, .016)
INK = (.005, .003, .002)


def point(p):
    x, f, row = p
    return Vector((x, -f, 760-row)) * UNIT


def smooth(a, b, v):
    t = min(max((v-a)/(b-a), 0), 1)
    return t*t*(3-2*t)


def blend(a, b, t):
    return tuple(x+(y-x)*t for x, y in zip(a, b))


def weights(a, b, w):
    return {a: 1-w, b: w}


def curve(rows, steps=3):
    """Chord-length Catmull-Rom avoids folds where narrow and wide rings meet."""
    spans = [sqrt(sum((b-a)**2 for a, b in zip(p, q))) for p, q in zip(rows, rows[1:])]
    for i in range(len(rows)-1):
        p, q, r, s = [rows[max(0, min(j, len(rows)-1))] for j in (i-1, i, i+1, i+2)]
        length = spans[i]
        before = spans[i-1] if i else 0
        after = spans[i+1] if i+1 < len(spans) else 0
        for k in range(steps):
            t = k/steps
            yield tuple(b+(c-b)*t*t*(3-2*t) + t*(1-t)*length*(
                        (1-t)*(c-a)/(before+length)-t*(d-b)/(length+after))
                        for a, b, c, d in zip(p, q, r, s))
    yield rows[-1]


class Skin:
    def __init__(self):
        self.vertices, self.faces, self.colors, self.groups = [], [], [], []
        self.normals = {}

    def vertex(self, p, color, group):
        self.vertices.append(point(p))
        self.colors.append((*color, 1))
        self.groups.append(group if isinstance(group, dict) else {group: 1})
        return len(self.vertices)-1

    def loft(self, rings, cap_start=True, cap_end=True):
        last = None
        for ring in rings:
            if last is None:
                if cap_start:
                    self.faces.append(tuple(reversed(ring)))
            else:
                for i in range(len(ring)):
                    self.faces.append((last[i-1], last[i], ring[i], ring[i-1]))
            last = ring
        if cap_end:
            self.faces.append(tuple(last))

    def oval(self, origin, size, color, group, yaw=0, flat=False, segments=16, rows=10):
        rings = []
        for k in range(rows+1):
            v = (k/rows-.5)*(pi-.03)
            ring = []
            for i in range(segments):
                u = i*2*pi/segments
                x, f = size[0]*cos(v)*sin(u), size[1]*cos(v)*cos(u)
                y = origin[2]+size[2]*sin(v)
                if flat:
                    y = min(y, 760)
                p = (origin[0]+x*cos(yaw)+f*sin(yaw), origin[1]+f*cos(yaw)-x*sin(yaw), y)
                ring.append(self.vertex(p, color, group))
            rings.append(ring)
        self.loft(rings)

    def tube(self, profile, style, steps=3, segments=16):
        line = list(curve(profile, steps))
        rings = []
        normal = Vector((0, 0, 1))
        for k, row in enumerate(line):
            tangent = (Vector(line[min(k+1, len(line)-1)][:3])-Vector(line[max(0, k-1)][:3])).normalized()
            side = tangent.cross(normal).normalized()
            normal = side.cross(tangent).normalized()
            color, group = style(k/steps, row)
            ring = []
            for i in range(segments):
                u = i*2*pi/segments
                p = Vector(row[:3]) + row[3]*cos(u)*side + row[4]*sin(u)*normal
                ring.append(self.vertex(p, color, group))
            rings.append(ring)
        self.loft(rings)

    def mesh(self, name, rig, roughness):
        geo = bpy.data.meshes.new(name)
        geo.from_pydata(self.vertices, [], self.faces)
        bm = bmesh.new()
        bm.from_mesh(geo)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        if any(not e.is_manifold for e in bm.edges):
            raise RuntimeError(name+" has an open seam")
        bm.to_mesh(geo)
        bm.free()
        geo.polygons.foreach_set("use_smooth", [True]*len(geo.polygons))
        if self.normals:
            geo.normals_split_custom_set_from_vertices([
                self.normals.get(v.index, (0, 0, 0)) for v in geo.vertices])
        color = geo.color_attributes.new(name="Tint", type='BYTE_COLOR', domain='POINT')
        for entry, rgba in zip(color.data, self.colors):
            entry.color = rgba
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        tree = mat.node_tree
        shader = tree.nodes.get("Principled BSDF")
        shader.inputs["Roughness"].default_value = roughness
        shader.inputs["Specular IOR Level"].default_value = .26
        tint = tree.nodes.new('ShaderNodeVertexColor')
        tint.layer_name = color.name
        tint.location = (-360, 220)
        tree.links.new(tint.outputs[0], shader.inputs["Base Color"])
        geo.materials.append(mat)
        obj = bpy.data.objects.new(name, geo)
        bpy.context.collection.objects.link(obj)
        obj.parent = rig
        for b in rig.data.bones:
            if b.use_deform:
                obj.vertex_groups.new(name=b.name)
        for i, groups in enumerate(self.groups):
            for key, w in groups.items():
                if w > .0001:
                    obj.vertex_groups[key].add([i], w, 'REPLACE')
        obj.modifiers.new("Milk frog", 'ARMATURE').object = rig
        return obj


# Drawing row, half-width, front, back. The muzzle is local to the midline.
PROFILE = [
    (41, 1, 24, 22), (43, 16, 42, 4), (51, 35, 62, -17),
    (65, 48, 79, -36), (82, 57, 91, -49), (99, 62, 97, -59),
    (114, 65, 99, -66), (123, 67, 98, -71), (127, 68, 97, -73),
    (131, 69, 97, -75), (142, 72, 93, -81), (160, 79, 84, -91),
    (183, 92, 77, -104), (204, 107, 80, -115), (226, 119, 90, -126),
    (249, 129, 105, -136), (254, 131, 109, -138), (270, 138, 121, -144), (302, 152, 141, -155),
    (340, 164, 160, -166), (384, 173, 174, -175), (425, 176, 179, -177),
    (461, 172, 174, -174), (479, 167, 168, -170), (484, 165, 165, -168), (511, 151, 148, -155),
]


def torso(skin):
    def surface(row, angle):
        y, radius, front, back = row
        x = radius*sin(angle)
        f = (front+back)/2 + (front-back)*cos(angle)/2
        if cos(angle) > 0:
            f += (17*exp(-((y-126)/15)**2)-4.3*exp(-((y-126)/2.3)**2))*exp(-(x/32)**2)
        return x, f, y

    rings = []
    rows = list(curve(PROFILE, 3))
    for k, row in enumerate(rows):
        y = row[0]
        # Extra edge loops keep the bib crisp without another texture or draw call.
        bib = 1.145*sqrt(max(0, 1-((y-366.5)/117.5)**2))
        edge = max(.055, bib, .81*(1-smooth(171, 249, y)), .76*smooth(484, 545, y))
        angles = [edge*i/13 for i in range(14)] + [
            edge+.018+(pi-edge-.018)*i/21 for i in range(22)]
        angles += [-a for a in reversed(angles[1:-1])]
        group = weights("Chest", "Head", 1-smooth(158, 250, y)) if y < 250 else (
            weights("Chest", "Pelvis", smooth(320, 520, y)))
        ring = []
        for angle in angles:
            base = CREAM if bib > 0 and abs(angle) <= edge+.001 else GOLD
            color = blend(base, (.65, .29, .021), .38*smooth(395, 572, y))
            idx = skin.vertex(surface(row, angle), color, group)
            ring.append(idx)
            # The angular spacing changes at the bib. Differentiate the actual
            # surface, so a change in tessellation doesn't draw a belt of shadow.
            if 0 < k and y <= 484:
                u = point(surface(row, angle+.005))-point(surface(row, angle-.005))
                v = point(surface(rows[k+1], angle))-point(surface(rows[k-1], angle))
                skin.normals[idx] = v.cross(u).normalized()
        rings.append(ring)
    skin.loft(rings, cap_end=False)
    # Thin recessed mouth follows the curve of the snout.
    skin.tube([(x, 110.9-14*(x/24)**2, 126+.7*(x/24)**2,
                1.9*(1-.9*(x/24)**2), 1.55*(1-.9*(x/24)**2))
               for x in range(-24, 25, 6)], lambda t, row: (INK, "Head"), 2, 8)
    # Both thighs share this inseam and the last ring of the belly.
    bridge = []
    for i in range(1, 10):
        a = pi*i/10
        bridge.append(skin.vertex((0, -3.5-151.5*cos(a), 511+68*sin(a)), HIP, "Pelvis"))
    return rings[-1], bridge


def face(eyes, s, suffix):
    group = "Eye"+suffix
    # Curved green irises taper into a dark limbal ring.
    rings = []
    sections = list(curve(PROFILE))

    def surface(x, y):
        low = next(k for k, row in enumerate(sections) if row[0] >= y)
        a, b = sections[low-1:low+1]
        _, radius, front, back = blend(a, b, (y-a[0])/(b[0]-a[0]))
        return (front+back+(front-back)*sqrt(max(.01, 1-(x/radius)**2)))/2

    for r, relief, rgb in [(1, -16, (.046, .113, .025)), (1, -1.4, (.038, .11, .02)),
                           (.96, 1.7, (.105, .265, .057)), (.83, 4.8, (.166, .387, .075)),
                           (.56, 7.4, (.269, .49, .119)), (.54, 7.7, INK),
                           (.43, 8.6, INK), (.2, 9.6, INK), (.005, 10, INK)]:
        ring = []
        for i in range(28):
            a = i*2*pi/28
            x = s*37.5 + r*16*sin(a) + s*r*1.65*cos(a)
            y = 87.5+r*19*cos(a)
            p = (x, surface(x, y)+relief*.71+max(0, 88-y)*.32, y)
            ring.append(eyes.vertex(p, rgb, group))
        rings.append(ring)
    eyes.loft(rings)
    x = s*37.5-3.4
    eyes.oval((x, surface(x, 82.7)+6.5, 82.7), (2, 2, 2), (1, .98, .86), group, segments=10, rows=6)

    # Smile and Jaw rest underneath the skin, including on the unrigged item.
    lid = []
    for i in range(-5, 6):
        t = i/5
        x, row = s*36 + 16*t, 83 + 10*t*t
        r = 3.7*(1-.81*t*t)
        lid.append((x, surface(x, row)-30.2, row, r, r))
    eyes.tube(lid, lambda t, row: (INK, "Smile"), 2, 8)
    eyes.oval((s*45, surface(45, 108)-30, 108), (10, 2.2, 5.2),
              (.996, .248, .106), "Smile", s*.86, segments=16, rows=6)


def grin(skin):
    # A curved rim around the dark mouth, with a coral tongue at its base.
    rings = []
    for i in range(-12, 13):
        u = i/12
        x = 36*u
        top, bottom = 121-6*u*u, 148-33*u*u
        front = 116-27*u*u-32
        height = max(1, bottom-top)
        tongue = min(.96, .70+.59*u*u)
        ring = []
        for t, relief in [(0, -5), (0, 0), (.04, 1), (.25, 2), (.55, 1), (tongue-.04, 0),
                          (tongue, 0), (.5+.5*tongue, -.4), (.99, -1), (1, -2), (1, -6)]:
            color = (.98, .13, .116) if tongue <= t < 1 and abs(u) < .7 else (.043, .007, .013)
            falloff = smooth(.42, 1, t) * (7-5*u*u)
            ring.append(skin.vertex((x, front+relief-falloff, top+t*height), color, "Jaw"))
        rings.append(ring)
    skin.loft(rings)


def arm(skin, s, suffix):
    # One continuous shoulder, elbow, wrist and palm. Blend across both joints.
    def style(t, row):
        upper, lower, hand = [name+suffix for name in ("Arm", "Forearm", "Palm")]
        group = weights(upper, lower, smooth(2.4, 4.55, t)) if t < 5 else (
            weights(lower, hand, smooth(5, 6.9, t)))
        return blend(GOLD, COCOA, smooth(5, 7, t)), group

    skin.tube([(s*x, f, y, r, h) for x, f, y, r, h in [
        (59, -7, 215, 32, 38), (95, 3, 249, 53, 51), (123, 36, 288, 51, 52),
        (140, 64, 326, 47, 48), (138, 101, 354, 46, 46), (118, 136, 377, 37, 39),
        (93, 161, 387, 28, 32), (76, 173, 392, 24, 34), (59, 177, 394, 18, 29),
        (52, 176, 394, 3, 16)]], style, 3, 20)
    for i, (y, dx, dy) in enumerate(((368, 51, -9), (382, 34, 7), (399, 36, 9), (412, 49, 10))):
        group = ("Thumb" if not i else "Fingers")+suffix
        skin.tube([(s*x, f, h, r, r) for x, f, h, r in [
            (82, 170, y+(.48*(392-y)), 6), (68, 185, y, 10), (dx, 189, y+dy, 8.8),
            (dx-6, 189, y+dy, 6.4), (dx-8.5, 189, y+dy, .9)]],
            lambda t, row: (COCOA, weights("Palm"+suffix, group, smooth(0, 1.6, t))), 2, 10)


def leg(skin, s, suffix, waist, bridge):
    half = len(waist)//2
    rim = [waist[s*i] for i in range(half+1)]+bridge
    rings = [rim]
    n = len(rim)
    angles = [pi/2+(i-half/2)*2*pi/n for i in range(n)]
    # Continuous saddle from the pear silhouette into the thigh. Keep the
    # shared seam on the pelvis, gradually transfer the outer loops to each leg.
    for step in range(1, 8):
        u = step/8
        ring = []
        for idx, a in zip(rim, angles):
            p = skin.vertices[idx]/UNIT
            start = Vector((p.x, -p.y, 760-p.z))
            end = Vector((s*(74+50*sin(a)), -9+57*cos(a), 590))
            pos = start.lerp(end, u+.12*sin(pi*u))
            pos.z = start.z + (end.z-start.z)*(u-.58*smooth(529, 579, start.z)*u*(1-u))
            pos.y += 6*sin(pi*u)*cos(a)
            weight = weights("Pelvis", "Leg"+suffix, smooth(0, .9, u))
            color = blend(skin.colors[idx][:3], HIP, u)
            ring.append(skin.vertex(pos, color, weight))
        rings.append(ring)
    for y, x, f, rx, rf in curve([
        (590, 74, -9, 50, 57), (632, 73, -13, 38, 43), (678, 72, -17, 23, 26),
        (701, 72, -20, 19, 22), (716, 73, -15, 23, 31), (734, 75, -6, 29, 44),
        (754, 78, 0, 23, 37)], 2):
        color = blend(HIP, (.241, .108, .022), smooth(599, 719, y))
        group = weights("Leg"+suffix, "Foot"+suffix, smooth(669, 719, y))
        rings.append([skin.vertex((s*(x+rx*sin(a)), f+rf*cos(a), y), color, group) for a in angles])
    skin.loft(rings, cap_start=False)
    group = "Foot"+suffix
    skin.oval((s*79, 9, 738), (39, 67, 27), (.217, .099, .023), group, s*.16, True, 22)
    for i in (-1, 0, 1):
        skin.tube([(s*x+i*(16+14*t), f, y, r, h) for t, x, f, y, r, h in [
            (0, 81, -15, 737, 13, 16), (.25, 84, 26, 736, 19, 22), (.65, 89, 64, 739, 18, 21),
            (1, 94, 92-abs(i)*5, 742, 16, 18), (1, 95, 105-abs(i)*5, 744, 12, 14),
            (1, 95, 110-abs(i)*5, 745, 3, 4)]],
            lambda t, row: (blend((.22, .1, .025), COCOA, smooth(1, 4, t)), group), 2, 12)


def relax_hips(skin):
    # Redistribute the vertices where a single loop splits into two.
    neighbors = {}
    for face in skin.faces:
        for k, v in enumerate(face):
            if 484 < 760-skin.vertices[v].z/UNIT < 629:
                neighbors.setdefault(v, set()).update((face[k-1], face[(k+1) % len(face)]))
    for _ in range(11):
        updated = {}
        for i, adjacent in neighbors.items():
            p = skin.vertices[i]
            y = 760-p.z/UNIT
            falloff = smooth(484, 515, y)*(1-smooth(595, 629, y))
            if falloff > 0:
                center = sum((skin.vertices[v] for v in adjacent), Vector())/len(adjacent)
                updated[i] = p.lerp(center, .64*falloff)
        for i, p in updated.items():
            skin.vertices[i] = p


def build(rig):
    skin, eyes = Skin(), Skin()
    waist, bridge = torso(skin)
    grin(skin)
    for s, suffix in [(-1, "_R"), (1, "_L")]:
        leg(skin, s, suffix, waist, bridge)
    relax_hips(skin)
    for s, suffix in [(-1, "_R"), (1, "_L")]:
        face(eyes, s, suffix)
        arm(skin, s, suffix)
    for i, v in enumerate(skin.vertices):
        if v.z < .009:
            skin.vertices[i].z = 0
    return skin.mesh("MilkFrogBody", rig, .69), eyes.mesh("Iris", rig, .26)
