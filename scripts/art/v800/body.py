"""Continuous luxury MPV hull loft for Maextro V800 with clean two-tone split.

Uses a clean longitudinal parameter p in [NOSE, TAIL] mapped onto blueprint
pixel coordinates (15..1111) and vertical parameter v in [0..MAX_V].
Vertices below V_SPLIT belong to Starlight Charcoal ('Coachwork', tintable in
Garage) and vertices above V_SPLIT belong to Warm Champagne Gold ('Accent').
Because both skins share the exact V_SPLIT boundary curve, there is zero gap
and zero z-fighting along the two-tone beltline.
"""
from functools import lru_cache
from math import pi, sin, cos, sqrt

from mathutils import Vector
from . import geometry as g
from .geometry import (
    P, SX, SY, SZ, FRONT, REAR, WHEEL_RADIUS,
    patch, trimmed, mesh, lod, paint, champagne, cladding, inset, piano, chrome, champ_chrome, tube,
    rails, ramp, mix, bell, sequence, join_rings,
)

# Blueprint X positions: nose=15, tail=1111 -> wrap parameter p around front & rear!
NOSE, TAIL = -170, 1295
MAX_V = 12
V_SPLIT = 9  # exact clean split between lower Charcoal and upper Champagne Gold

# Helper: build a clean vertical MPV station at longitudinal pixel p.
# Bottom h=42 (rocker), lower chrome lip ~46..55, dignified nearly-flat door
# with subtle lower tuck-in and refined shoulder crease below the two-tone split.
def _station(p, w_max, split_h, sill_h, bot_h=42, tuck=6.5, shoulder_in=2.8, corner_u=None, u_bow=0.0):
    u0 = p if corner_u is None else corner_u
    # 13 control points (v=0..12) from bottom rocker lip to window sill edge.
    # v=9 is EXACTLY the two-tone split line (split_h).
    # v=12 is the window sill / hood-edge rail (sill_h).
    h_vals = [
        bot_h,
        bot_h + 7,
        bot_h + 18,
        mix(bot_h + 18, split_h, 0.24),
        mix(bot_h + 18, split_h, 0.50),
        mix(bot_h + 18, split_h, 0.72),
        split_h - 32,
        split_h - 14,
        split_h - 4,
        split_h,                      # v = 9 (exact two-tone split!)
        mix(split_h, sill_h, 0.42),
        mix(split_h, sill_h, 0.80),
        sill_h,                       # v = 12 (window sill / hood rail)
    ]
    w_offs = [
        -tuck - 5.5,
        -tuck - 1.5,
        -tuck * 0.55,
        -tuck * 0.20,
        0.0,
        0.35,
        0.15,
        -0.55,
        -1.30,
        -1.75,                        # subtle crisp crease right at two-tone line
        -shoulder_in * 0.78,
        -shoulder_in * 1.05,
        -shoulder_in * 1.45,
    ]
    # Gentle vertical roll-in near bottom bumper & subtle bow near top sill
    u_offs = [
        u_bow * 0.65,
        u_bow * 0.30,
        0.0,
        -u_bow * 0.15,
        -u_bow * 0.25,
        -u_bow * 0.25,
        -u_bow * 0.18,
        -u_bow * 0.08,
        0.0,
        0.04,
        u_bow * 0.18,
        u_bow * 0.42,
        u_bow * 0.70,
    ]
    return [(u0 + du, max(0.0, w_max + dw), h) for h, dw, du in zip(h_vals, w_offs, u_offs)]


def _end_station(u_base, w, split_h, sill_h, bot_h=56, lip_out=0.0, top_in=8.0, front=True):
    """Vertical closed front/rear fascia station swept cleanly across width w."""
    sgn = 1.0 if front else -1.0  # positive pushes toward +u (aft) for front roll-back
    h_vals = [
        bot_h,
        bot_h + 8,
        bot_h + 22,
        mix(bot_h + 22, split_h, 0.24),
        mix(bot_h + 22, split_h, 0.50),
        mix(bot_h + 22, split_h, 0.72),
        split_h - 32,
        split_h - 14,
        split_h - 4,
        split_h,
        mix(split_h, sill_h, 0.42),
        mix(split_h, sill_h, 0.80),
        sill_h,
    ]
    # Front nose is dignified upright (x=15..17 from h=60 to 190), rolling back slightly at top.
    # Rear tailgate is crisp vertical (x=1107..1111 from h=70 to 260).
    if front:
        u_profile = [
            lip_out + 10.0, lip_out + 3.0, lip_out, lip_out - 0.5,
            lip_out - 0.5, lip_out, lip_out + 0.8, lip_out + 2.2,
            lip_out + 3.8, lip_out + 5.2, lip_out + 7.8, lip_out + 11.2,
            lip_out + top_in,
        ]
    else:
        u_profile = [
            -12.0, -4.0, -0.5, 0.0, 0.0, 0.2, 0.6, 1.0,
            1.4, 1.8, 2.5, 3.8, 5.2,
        ]
        u_profile = [-x for x in u_profile]
    return [(u_base + sgn * du, w, h) for h, du in zip(h_vals, u_profile)]


sections = {
    # Front closed fascia wrapped smoothly from centreline (p=-170 -> w=0) out to fender corner (p=60)
    -170: _end_station(15.0,   0.0, 224.0, 233.5, bot_h=54, lip_out=0.0,  top_in=15.0, front=True),
    -110: _end_station(15.8,  58.0, 224.2, 234.0, bot_h=54, lip_out=0.6,  top_in=15.5, front=True),
    -55:  _end_station(18.5, 110.0, 224.6, 235.2, bot_h=53, lip_out=2.0,  top_in=16.5, front=True),
    -10:  _end_station(28.0, 146.5, 225.2, 237.2, bot_h=51, lip_out=4.5,  top_in=16.5, front=True),
    25:   _end_station(47.0, 169.0, 226.0, 240.0, bot_h=48, lip_out=7.5,  top_in=15.5, front=True),
    58:   _station(58,   178.8, 226.5, 243.0, bot_h=46, tuck=6.5, shoulder_in=3.0, corner_u=68.0,  u_bow=6.0),
    95:   _station(95,   182.8, 227.5, 249.5, bot_h=43, tuck=6.2, shoulder_in=2.8, corner_u=98.0,  u_bow=3.0),
    140:  _station(140,  185.0, 228.5, 256.5, bot_h=41, tuck=6.0, shoulder_in=2.6, corner_u=142.0, u_bow=1.0),
    192:  _station(192,  185.8, 229.5, 261.0, bot_h=41, tuck=5.8, shoulder_in=2.5),
    245:  _station(245,  185.4, 230.2, 262.8, bot_h=42, tuck=6.2, shoulder_in=2.5),
    310:  _station(310,  184.8, 231.0, 263.8, bot_h=42, tuck=6.8, shoulder_in=2.5),
    420:  _station(420,  184.6, 232.0, 264.8, bot_h=42, tuck=7.0, shoulder_in=2.5),
    560:  _station(560,  184.8, 233.2, 265.8, bot_h=43, tuck=7.0, shoulder_in=2.5),
    700:  _station(700,  184.6, 234.4, 266.8, bot_h=43, tuck=6.8, shoulder_in=2.5),
    820:  _station(820,  184.8, 235.6, 267.8, bot_h=43, tuck=6.2, shoulder_in=2.6),
    902:  _station(902,  185.2, 236.5, 268.2, bot_h=43, tuck=5.8, shoulder_in=2.8),
    970:  _station(970,  183.6, 237.2, 268.5, bot_h=47, tuck=6.0, shoulder_in=3.0),
    1025: _station(1025, 180.2, 238.0, 268.5, bot_h=52, tuck=6.5, shoulder_in=3.2, corner_u=1028.0, u_bow=-2.0),
    1068: _station(1068, 174.0, 238.5, 268.5, bot_h=56, tuck=6.8, shoulder_in=3.2, corner_u=1074.0, u_bow=-4.5),
    # Rear closed tailgate wrapped smoothly flush with rear glass sill (u~1103..1110, h=268.2)
    1102: _end_station(1098.0, 161.0, 239.0, 268.2, bot_h=58, front=False),
    1140: _end_station(1106.0, 134.0, 239.5, 268.0, bot_h=59, front=False),
    1185: _end_station(1109.5,  96.0, 239.8, 267.8, bot_h=59, front=False),
    1240: _end_station(1110.5,  48.0, 240.0, 267.5, bot_h=59, front=False),
    1295: _end_station(1111.0,   0.0, 240.0, 267.5, bot_h=59, front=False),
}

_loft = [
    rails([(p, *s[k]) for p, s in sorted(sections.items())], flat=(1, 3))
    for k in range(MAX_V + 1)
]


@lru_cache(maxsize=24000)
def profile(p):
    samples = [tuple(f(p) for f in rail) for rail in _loft]
    a, b, c, d = samples[0], samples[1], samples[-1], samples[-2]
    return [
        tuple(2 * x - y for x, y in zip(a, b)),
        *samples,
        tuple(2 * x - y for x, y in zip(c, d)),
    ]


def basis(v):
    k = min(MAX_V - 1, max(0, int(v)))
    t = v - k
    return k, (
        (1 - t) ** 3 / 6,
        (4 + t * t * (-6 + 3 * t)) / 6,
        (1 + t * (3 + t * (3 - 3 * t))) / 6,
        t ** 3 / 6,
    )


def vh(p, v):
    pts = profile(p)
    i, (a, b, c, d) = basis(v)
    return pts[i][2] * a + pts[i + 1][2] * b + pts[i + 2][2] * c + pts[i + 3][2] * d


@lru_cache(maxsize=48000)
def at_height(p, h):
    lo, hi = 0.0, float(MAX_V)
    for _ in range(22):
        m = (lo + hi) * 0.5
        if vh(p, m) < h:
            lo = m
        else:
            hi = m
    return (lo + hi) * 0.5


def section(p, v):
    pts = profile(p)
    k, (a, b, c, d) = basis(v)
    pa, pb, pc, pd = pts[k:k + 4]
    u, w, h = (pa[i] * a + pb[i] * b + pc[i] * c + pd[i] * d for i in range(3))

    # 1. Subtle refined lip around both wheel arches
    for axle in (FRONT, REAR):
        if abs(p - axle) < 128:
            x = (p - axle) * SX
            y = max(0.0, h * SZ - WHEEL_RADIUS)
            distance = sqrt(x * x + y * y) - WHEEL_RADIUS - 0.036
            w += (0.82 * bell(distance, 0.015, 0.036) - 0.18 * bell(distance, 0.068, 0.022)) * ramp(128, 94, abs(p - axle))

    # 2. Protruding central front shield with twin vertical relief creases (Photos 1 & 3)
    if p < 12.0 and 82.0 < h < 232.0:
        shield = (1.0 - ramp(102.0, 118.0, w)) * ramp(84.0, 96.0, h) * ramp(232.0, 216.0, h)
        u -= 8.8 * shield

    # 3. Sculpted lower-door outward swell + gentle mid-door sweep (Photos 1 & 2)
    if 260.0 < p < 890.0 and 74.0 < h < 208.0:
        env = ramp(260.0, 325.0, p) * ramp(890.0, 815.0, p)
        w += (2.1 * bell(h, 108.0, 28.0) - 1.2 * bell(h, 162.0, 28.0)) * env

    # 4. Rear tailgate soft trapezoidal recess around license plate (Photo 2)
    if p > 1130.0 and w < 104.0 and 146.0 < h < 218.0:
        recess = (1.0 - ramp(72.0, 102.0, w)) * ramp(146.0, 162.0, h) * ramp(218.0, 206.0, h)
        u -= 3.6 * recess

    return u, max(0.0, w), h


def surf(p, v, s):
    u, w, h = section(p, v)
    return P(u, w * s, h)


def normal(p, v, s):
    dp = 0.14
    dv = 0.01
    p0 = max(NOSE + 0.001, p - dp)
    p1 = min(TAIL - 0.001, p + dp)
    v0 = max(0.001, v - dv)
    v1 = min(MAX_V - 0.001, v + dv)
    a = surf(p1, v, s) - surf(p0, v, s)
    b = surf(p, v1, s) - surf(p, v0, s)
    n = a.cross(b)
    if n.length < 1e-9:
        return Vector((s, 0, 0))
    return n.normalized() * (-s)


def skin(p, v, s, d=0):
    pt = surf(p, v, s)
    if d:
        pt += normal(p, v, s) * (SY * d)
    return pt


def side(p, h, s, d=0):
    return skin(p, at_height(p, h), s, d)


def sill(p, s):
    return surf(p, MAX_V, s)


def hem(axle, radius):
    """Wheel arch cutout starting at rocker bottom up and around to far jamb."""
    rx = (radius + 0.038) / SX
    rz = (radius + 0.035) / SZ
    centre = radius / SZ
    arc = []
    for a in sequence(0, pi, lod(72, 36, 22)):
        p = axle - rx * cos(a)
        h = max(41.0, centre + rz * sin(a))
        arc.append((p, at_height(p, h)))
    a, b = arc[0][0], arc[-1][0]
    return (
        [(a, v) for v in sequence(0, arc[0][1], lod(8, 5, 3))[:-1]]
        + arc
        + [(b, v) for v in sequence(arc[-1][1], 0, lod(8, 5, 3))[1:]]
    )


arches = [hem(x, WHEEL_RADIUS) for x in (FRONT, REAR)]


def stations():
    result = [NOSE]
    for a, b, n in [
        (NOSE, 58, (28, 16, 10)),
        (58, 192, (26, 15, 9)),
        (192, 310, (18, 10, 6)),
        (310, 560, (24, 13, 8)),
        (560, 820, (24, 13, 8)),
        (820, 970, (22, 12, 8)),
        (970, 1095, (20, 12, 8)),
        (1095, TAIL, (26, 15, 9)),
    ]:
        result.extend(sequence(a, b, lod(*n))[1:])
    return result


P_ROWS = sorted(set(stations() + [-110, -55, -10, 25, 95, 140, 245, 420, 700, 902, 1025, 1068, 1140, 1185, 1240]))
V_LOW_ROWS = sequence(0, V_SPLIT, lod(22, 12, 8))
V_HIGH_ROWS = sequence(V_SPLIT, MAX_V, lod(10, 6, 4))

BASE = [(p, 0.0) for p in P_ROWS]
for arc in arches:
    BASE = [pt for pt in BASE if pt[0] < arc[0][0]] + arc + [pt for pt in BASE if pt[0] > arc[-1][0]]


def shell(s, low_holes=(), high_holes=()):
    g.group = "01  /  Continuous bodywork"

    # ---- Lower Starlight Charcoal skin (v in [0 .. V_SPLIT]) ----
    outer_low = (
        BASE
        + [(TAIL, v) for v in V_LOW_ROWS[1:-1]]
        + [(p, float(V_SPLIT)) for p in reversed(P_ROWS)]
        + [(NOSE, v) for v in reversed(V_LOW_ROWS[1:-1])]
    )
    core_low = [(p, v) for p in P_ROWS[1:-1] for v in V_LOW_ROWS[1:-1]]
    for axle in (FRONT, REAR):
        for offset in ([0.016, 0.038, 0.062, 0.090] if not g.MOBILE else [0.032]):
            for a in sequence(0, pi, lod(60, 32, 18)):
                p = axle - (WHEEL_RADIUS + 0.038 + offset) * cos(a) / SX
                h = (WHEEL_RADIUS + (WHEEL_RADIUS + 0.035 + offset) * sin(a)) / SZ
                vv = at_height(p, h)
                if 0.05 < vv < V_SPLIT - 0.05:
                    core_low.append((p, vv))
    for boundary in low_holes:
        mp = sum(a[0] for a in boundary) / len(boundary)
        mv = sum(a[1] for a in boundary) / len(boundary)
        for p, v in boundary[::2]:
            np_ = mix(mp, p, 1.06)
            nv = mix(mv, v, 1.06)
            if NOSE + 0.5 < np_ < TAIL - 0.5 and 0.05 < nv < V_SPLIT - 0.05:
                core_low.append((np_, nv))

    trimmed(
        "V800  /  lower charcoal skin", paint, outer_low, list(low_holes), core_low,
        lambda p, v: surf(p, v, s), s > 0, lambda p, v: normal(p, v, s), aspect=16,
    )

    # ---- Upper Warm Champagne Gold shoulder belt (v in [V_SPLIT .. MAX_V]) ----
    outer_high = (
        [(p, float(V_SPLIT)) for p in P_ROWS]
        + [(TAIL, v) for v in V_HIGH_ROWS[1:-1]]
        + [(p, float(MAX_V)) for p in reversed(P_ROWS)]
        + [(NOSE, v) for v in reversed(V_HIGH_ROWS[1:-1])]
    )
    core_high = [(p, v) for p in P_ROWS[1:-1] for v in V_HIGH_ROWS[1:-1]]
    for boundary in high_holes:
        mp = sum(a[0] for a in boundary) / len(boundary)
        mv = sum(a[1] for a in boundary) / len(boundary)
        for p, v in boundary[::2]:
            np_ = mix(mp, p, 1.05)
            nv = mix(mv, v, 1.05)
            if NOSE + 0.5 < np_ < TAIL - 0.5 and V_SPLIT + 0.05 < nv < MAX_V - 0.05:
                core_high.append((np_, nv))

    trimmed(
        "V800  /  upper champagne belt", champagne, outer_high, list(high_holes), core_high,
        lambda p, v: surf(p, v, s), s > 0, lambda p, v: normal(p, v, s), aspect=16,
    )

    # Crisp subtle shadow line right along the two-tone split
    if not g.MOBILE:
        split_pts = [skin(p, V_SPLIT, s, 0.22) for p in P_ROWS if -168 <= p <= 1293]
        tube("Two-tone seam", inset, split_pts, lod(0.32, 0.42, 0.5), lod(5, 4, 3))

    # ---- Wheel arch folded lips & acoustic liners ----
    for arch in arches:
        lip = [surf(p, v, s) for p, v in arch]

        def inside(d):
            return [pt - Vector((s * d, 0, 0)) for pt in lip]

        join_rings("Folded arch edge", paint, [lip, inside(0.012)], s < 0, False)
        join_rings("Acoustic liner", inset, [inside(0.012), inside(0.360)], s < 0, False)
        ring = inside(0.360)
        ring = ring + [Vector((pt.x, pt.y, 0.195)) for pt in (ring[-1], ring[0])]
        mesh("Wheel tub", inset, ring, [tuple(range(len(ring)))], False)

    # ---- Lower rocker skirt, undertray & wrap-around chrome lower lip ----
    for start, end in [(NOSE, arches[0][0][0]), (arches[0][-1][0], arches[1][0][0]), (arches[1][-1][0], TAIL)]:
        ps = [start] + [p for p in P_ROWS if start < p < end] + [end]

        def lower(p, t):
            a = skin(p, 0, s)
            n = normal(p, 0, s)
            z = t * 4.5
            d = -1.0 + 1.4 * sin(pi * t) - 2.8 * t
            return a + n * (d * SY) - Vector((0, 0, z * SZ))

        patch("Rocker and undertray", piano, ps, sequence(0, 1, lod(5, 3, 2)), lower, s < 0)
        patch(
            "Underfloor return", inset, ps, [0, 1],
            lambda p, t: lower(p, 1).lerp(Vector((lower(p, 1).x * 0.68, lower(p, 1).y * 0.88, 0.215)), t),
            s < 0,
        )

    # Two-part lower sill system matching real studio photos (Photos 1 & 2):
    # (1) Satin titanium warm-grey lower rocker cladding (sides & lower rear valance)
    def cladding_band(p, t):
        h_lo = 42.0 if p < 980.0 else mix(42.0, 59.0, ramp(980.0, 1085.0, p))
        h_hi = 77.0 if p < 960.0 else mix(77.0, 102.0, ramp(960.0, 1085.0, p))
        return side(p, mix(h_lo, h_hi, t), s, 0.48 + 0.25 * sin(pi * t))

    for a, b in [(arches[0][-1][0] + 1.5, arches[1][0][0] - 1.5), (arches[1][-1][0] + 1.5, TAIL)]:
        ps = [a] + [p for p in P_ROWS if a < p < b] + [b]
        patch("Titanium lower cladding", cladding, ps, sequence(0, 1, lod(4, 2, 2)), cladding_band, s > 0)

    # (2) Prominent warm champagne-chrome horizontal waist trim bar above the grey cladding
    def trim_band(p, t):
        h_base = 76.5 if p < 960.0 else mix(76.5, 101.5, ramp(960.0, 1085.0, p))
        h_band = 6.2
        return side(p, h_base + h_band * t, s, 0.95 + 0.68 * sin(pi * t))

    for a, b in [(arches[0][-1][0] + 1.5, arches[1][0][0] - 1.5), (arches[1][-1][0] + 1.5, TAIL)]:
        ps = [a] + [p for p in P_ROWS if a < p < b] + [b]
        patch("Champagne-chrome belt molding", champ_chrome, ps, sequence(0, 1, lod(4, 2, 2)), trim_band, s > 0)

    # Front corner lower return chrome molding leading cleanly into the front air-curtain pod
    ps_fc = [p for p in P_ROWS if 18.0 <= p <= arches[0][0][0] - 1.5]
    if len(ps_fc) >= 2:
        patch("Front corner chrome return", chrome, ps_fc, [0.0, 0.5, 1.0],
              lambda p, t: side(p, mix(62.0, 68.0, t), s, 0.95 + 0.55 * sin(pi * t)), s > 0)
