"""Champagne hood, tall luxury MPV greenhouse, D-pillar chrome hockey-stick & spoiler."""
from functools import lru_cache
from math import pi, sin, cos

from mathutils import Vector
from . import geometry as g
from . import body as b
from .geometry import (
    P, SY, SZ, Rail, rails, path, mix, bell, ramp, sequence,
    champagne, glass, windshield_glass, privacy, piano, chrome, trim, inset, tail,
    patch, trimmed, line, tube, grid, join_rings, lod,
)

# Hood spans p in [A_HOOD .. C_WINDSHIELD], canopy p in [C_WINDSHIELD .. D_REAR],
# rear tailgate glass cap meets the vertical tailgate edge cleanly at B_REAR.
A_HOOD = 58
C_WINDSHIELD = 212
D_REAR = 1090
B_REAR = 1098

# Exact blueprint side roof profile (measured from ground y=447):
# Hood flows smoothly from x=35 (h=232) -> x=212 (h=268)
# Windshield sweeps up from x=212 (h=268) -> x=395 (h=390)
# Roof runs gently crowned from x=395 (h=396) -> x=700 (h=403 = 1.950m) -> x=1065 (h=388)
# Rear glass sweeps down cleanly at x=1075..1100
roof_z = Rail([
    (195, 268.0),
    (212, 272.0),
    (245, 294.0),
    (285, 323.0),
    (325, 350.0),
    (365, 376.0),
    (395, 391.5),
    (435, 397.5),
    (500, 400.5),
    (590, 402.5),
    (700, 403.0),
    (820, 402.0),
    (930, 399.0),
    (1015, 395.0),
    (1068, 389.0),
    (1086, 384.0),
])

# Side greenhouse roof rail (tumblehome matches front/rear elevations):
# Front view: at h=265 (sill) half-width ~ 179 px; at h=340 hw ~ 154 px; at h=395 hw ~ 138 px.
# Keep roof rail aligned with center_u bow on front windshield.
center_u, rail_w, rail_h = rails([
    (212, 200.0, 173.5, 264.0),
    (250, 238.0, 169.5, 286.0),
    (295, 284.0, 163.5, 316.0),
    (345, 336.0, 156.5, 349.0),
    (395, 389.0, 148.5, 378.0),
    (450, 446.0, 144.0, 387.0),
    (540, 538.0, 141.5, 391.0),
    (660, 660.0, 141.0, 392.0),
    (780, 780.0, 141.0, 391.0),
    (900, 900.0, 141.0, 388.5),
    (995, 996.0, 140.5, 384.5),
    (1055, 1058.0, 139.0, 379.5),
    (1086, 1091.0, 137.0, 374.5),
])

hood_z = Rail([
    (35.0, 232.0),
    (55.0, 238.0),
    (90.0, 248.0),
    (130.0, 256.5),
    (170.0, 263.5),
    (212.0, 268.0),
])

hood_u = Rail([
    (58.0, 35.0),
    (95.0, 70.0),
    (140.0, 122.0),
    (178.0, 164.0),
    (212.0, 200.0),
])


def roof(p, q, s, d=0):
    u = mix(center_u(p), p, q ** (3.2 + 1.2 * ramp(750, 1086, p)))
    rz = roof_z(min(1086.0, max(195.0, u)))
    h = rz + (rail_h(p) - roof_z(min(1086.0, max(195.0, p)))) * (0.68 * q * q + 0.32 * q ** 6)
    return P(u, s * rail_w(p) * q, h + d)


def qr(p, s, out=0):
    return roof(p, 1.0, s, out)


def green(p, t, s, d=0):
    a = b.sill(p, s)
    c = qr(p, s)
    pt = a.lerp(c, t)
    # Subtle barrel curvature on luxury MPV tall side glass
    wt = ramp(212, 340, p) * ramp(1086, 980, p)
    pt.x += s * SY * (d + 1.8 * wt * 4 * t * (1 - t))
    return pt


@lru_cache(maxsize=2048)
def front_end_row(q):
    a, c = b.NOSE, A_HOOD
    target = b.section(c, 12)[1] * q
    if q <= 0:
        return b.section(a, 12)
    if q >= 1:
        return b.section(c, 12)
    lo, hi = a, c
    for _ in range(22):
        p = (lo + hi) * 0.5
        if b.section(p, 12)[1] < target:
            lo = p
        else:
            hi = p
    return b.section((lo + hi) * 0.5, 12)


def hood_pt(p, q, s, d=0):
    p0, p1 = A_HOOD, C_WINDSHIELD
    t = (p - p0) / (p1 - p0)
    u0, w0, h0 = front_end_row(q)
    x0 = b.section(p0, 12)[0]
    uc = hood_u(p)
    w = b.section(p, 12)[1] * q
    xx, _, h_edge = b.section(p, 12)
    shape = q ** 3.6
    u = uc + (xx - uc) * shape + (u0 - mix(35.0, x0, shape)) * (1 - t) ** 2
    h = hood_z(max(35.0, min(212.0, u))) + (h_edge - hood_z(max(35.0, min(212.0, xx)))) * q ** 3.2
    edge0 = hood_z(max(35.0, min(212.0, u0))) + (b.section(p0, 12)[2] - hood_z(max(35.0, min(212.0, x0)))) * q ** 3.2
    h += (h0 - edge0) * (1 - t) ** 2
    # Bold sculpted twin longitudinal hood power-domes matching Photo 3
    rise = 6.2 * bell(q, 0.78, 0.115) - 1.6 * bell(q, 0.94, 0.055)
    rise -= q ** 5 * (6.2 * bell(1.0, 0.78, 0.115) - 1.6 * bell(1.0, 0.94, 0.055))
    h += rise * ramp(0.0, 0.20, t) * ramp(1.0, 0.88, t)
    # Lock seamlessly into front edge of windshield
    corner = roof(p1, q, 1.0)
    end_x = mix(200.0, p1, shape)
    h += (corner.z / SZ - (hood_z(max(35.0, min(212.0, end_x))) + (b.section(p1, 12)[2] - hood_z(max(35.0, min(212.0, p1)))) * q ** 3.2)) * t ** 5
    return P(u, s * w, h + d)


def hood(s):
    g.group = "02  /  Bonnet and roof"
    ps = [p for p in b.P_ROWS if A_HOOD <= p <= C_WINDSHIELD]
    if ps[0] > A_HOOD:
        ps.insert(0, A_HOOD)
    if ps[-1] < C_WINDSHIELD:
        ps.append(C_WINDSHIELD)
    qs = [b.section(p, 12)[1] / b.section(A_HOOD, 12)[1] for p in b.P_ROWS if p <= A_HOOD]
    qs = sorted(set([0.0] + [min(1.0, max(0.0, q)) for q in qs] + [1.0]))
    patch("Champagne hood", champagne, ps, qs, lambda p, q: hood_pt(p, q, s), s < 0)
    # Clean hood shut line above chrome brow
    lip = [b.sill(p, s) for p in b.P_ROWS if p <= C_WINDSHIELD]
    tube("Hood shut line", inset, lip, lod(0.42, 0.52, 0.65), lod(6, 4, 3))
    # Subtle side hood seam along fender crest
    if not g.MOBILE:
        seam_pts = [hood_pt(p, 0.84, s, 0.16) for p in sequence(A_HOOD + 18, C_WINDSHIELD - 4, 14)]
        tube("Hood fender seam", inset, seam_pts, lod(0.32, 0.42, 0.55), lod(5, 3, 3))


def canopy(s):
    g.group = "03  /  Glass, roof and D-pillar"
    glass_rows = sorted(set([p for p in b.P_ROWS if C_WINDSHIELD <= p <= 1086] + [212, 395, 700, 920, 1086]))
    q_glass = sequence(0, 1, lod(28, 15, 9))

    # 1. Front windshield (p = 212 .. 395) — subtle blue-violet solar reflective glass
    ws_ps = [p for p in glass_rows if 212 <= p <= 395]
    patch("Windshield", windshield_glass, ws_ps, q_glass, lambda p, q: roof(p, q, s), s < 0)
    # Clean narrow black ceramic frit strictly hugging bottom & top edges (zero overlap artifacts in plan view)
    for p0, p1 in [(212, 220), (387, 395)]:
        patch("Windshield frit", piano, [p0, p1], q_glass,
              lambda p, q: roof(p, q, s, -0.35), s < 0)
    # Side outer A-pillar champagne painted strip matching reference (clean & slim)
    grid("A-pillar champagne strip", champagne, 2, lod(10, 6, 4),
         lambda u, t: roof(mix(212, 395, t), mix(0.958, 1.0, u), s, 0.22), s < 0)
    # Parked wipers along lower windshield cowl (studio & desktop)
    if not g.MOBILE:
        line("Wiper arm", inset, 14, lambda t: roof(217.0 + 4.0 * t, mix(0.08, 0.80, t), s, 0.85), 0.72, 5)
        line("Wiper blade", piano, 16, lambda t: roof(221.0 + 2.5 * t, mix(0.04, 0.86, t), s, 0.92), 0.52, 4)
    tube("Windshield header seal", piano, [roof(395, q, s, 0.1) for q in q_glass], 0.85, lod(6, 4, 3))
    tube("Windshield cowl seal", piano, [roof(212, q, s, 0.1) for q in q_glass], 1.05, lod(6, 4, 3))

    # 2. Gloss-black panoramic center roof + thick Warm Champagne Gold outer cantrails (Photos 1 & 3)
    rf_ps = [p for p in glass_rows if 395 <= p <= 1086]
    q_center = sequence(0.0, 0.78, lod(16, 10, 6))
    q_rail = sequence(0.78, 1.0, lod(8, 5, 3))
    patch("Panoramic glass roof", piano, rf_ps, q_center, lambda p, q: roof(p, q, s), s < 0)
    patch("Champagne roof cantrail", champagne, rf_ps, q_rail, lambda p, q: roof(p, q, s), s < 0)
    # Rear champagne bridge header behind panoramic glass
    rf_end_ps = [p for p in rf_ps if p >= 1018.0]
    if len(rf_end_ps) >= 2:
        patch("Rear roof champagne bridge", champagne, rf_end_ps, q_center,
              lambda p, q: roof(p, q, s, 0.18), s < 0)
    # Crisp flush seam line framing the panoramic roof edge
    if not g.MOBILE:
        line("Panoramic cantrail seam", inset, 24,
             lambda t: roof(mix(395, 1020, t), 0.78, s, 0.22), lod(0.45, 0.55, 0.65), 4)

    # Champagne roof side rail drip cap
    tube("Roof side rail seal", champagne, [qr(p, s, 0.2) for p in rf_ps], 1.15, lod(6, 4, 3))

    # 3. Side greenhouse: window sill -> roof rail (t in [0..1])
    # Iconic wide Champagne D-pillar slopes forward smoothly at the rear (p ~ 1005..1030)
    # with the signature wide mirror-chrome hockey-stick C-clamp framing the glass!
    def d_pillar_front(t):
        # Returns longitudinal pixel p where glass ends and Champagne D-pillar begins
        return 1032.0 - 20.0 * t - 8.0 * (2 * t - 1) ** 6

    side_ps = sorted(set([p for p in glass_rows if 212 <= p <= 1086] + [255, 505, 525, 765, 785, 1005, 1032]))
    t_rows = sequence(0, 1, lod(10, 6, 4))

    # Front glass window (p = 212 .. 515)
    fg_ps = [p for p in side_ps if 212 <= p <= 515]
    patch("Front side glass", glass, fg_ps, t_rows, lambda p, t: green(p, t, s), s > 0)

    # Rear privacy glass (p = 515 .. d_pillar_front(t))
    def rg_pt(u, t):
        p = mix(515.0, d_pillar_front(t), u)
        return green(p, t, s)
    grid("Rear privacy glass", privacy, lod(28, 16, 10), lod(10, 6, 4), rg_pt, s > 0)

    # Wide Champagne D-pillar seamlessly closing the rear corner
    def dp_pt(u, t):
        p = mix(d_pillar_front(t), 1086.0, u)
        return green(p, t, s, 0.35)
    grid("Champagne D-pillar", champagne, lod(8, 5, 3), lod(10, 6, 4), dp_pt, s > 0)

    # D-pillar rear return wrap around smoothly to rear windshield corner (tucked flush)
    def rear_pillar_return(u, t):
        p_side = green(1086.0, t, s, 0.12)
        w_top = rail_w(1086.0) * 0.895
        w_bot = b.section(1086.0, 12)[1] * 0.895
        p_rear = P(mix(1101.0, 1089.5, t), s * mix(w_bot, w_top, t), mix(269.0, 376.0, t))
        return p_side.lerp(p_rear, u)
    grid("Rear D-pillar return", champagne, lod(6, 4, 2), lod(10, 6, 4), rear_pillar_return, s > 0)

    # Flush gloss-black pillars separating the windows:
    def pillar_strip(name, p_bot, p_top, half_w):
        grid(name, piano, 2, lod(8, 5, 3),
             lambda u, t: green(mix(p_bot, p_top, t) + half_w * (2 * u - 1), t, s, 0.38), s > 0)

    pillar_strip("A-quarter mullion", 295.0, 336.0, 3.0)
    pillar_strip("B-pillar appliqué", 512.0, 520.0, 12.0)
    pillar_strip("C-pillar appliqué", 772.0, 774.0, 9.2)

    # Flush A-pillar painted outer edge along windshield rake
    def a_pillar_band(u, t):
        p_edge = mix(212.0, 395.0, t)
        return green(p_edge + mix(0.0, 12.0, u), t, s, 0.42)
    grid("A-pillar frame", champagne, 2, lod(10, 6, 4), a_pillar_band, s > 0)

    # Signature refined chrome perimeter molding wrapping the rear quarter window (Photo 2)
    grid("Chrome window sill", chrome, lod(36, 20, 12), 2,
         lambda u, t: green(mix(226.0, d_pillar_front(0.03) + 1.0, u), 0.004 + 0.036 * t, s, 0.85), s > 0)
    grid("Chrome upper drip line", chrome, lod(32, 18, 10), 2,
         lambda u, t: green(mix(252.0, d_pillar_front(0.95) + 1.0, u), 0.958 + 0.036 * t, s, 0.88), s > 0)
    # Gloss-black recessed D-pillar vertical trim strip bordered by slim chrome outer C-clamp
    def d_black_pt(u, t):
        tt = mix(0.004, 0.994, t)
        w_blk = 14.0 + 4.5 * sin(pi * t)
        p = d_pillar_front(tt) + u * w_blk
        return green(p, tt, s, 0.65)
    grid("D-pillar black glass wrap", piano, lod(4, 2, 2), lod(12, 8, 5), d_black_pt, s > 0)

    def d_chrome_edge(u, t):
        tt = mix(0.004, 0.994, t)
        w_blk = 14.0 + 4.5 * sin(pi * t)
        p = d_pillar_front(tt) + w_blk + u * 5.2
        return green(p, tt, s, 1.02 + 0.18 * sin(pi * u))
    grid("Chrome D-pillar slim trim", chrome, lod(3, 2, 2), lod(14, 9, 6), d_chrome_edge, s > 0)

    # 4. Rear dark-tinted windshield (vertical luxury MPV tailgate glass)
    def rear_glass_pt(q, t):
        w = mix(b.section(1086.0, 12)[1] * 0.895, rail_w(1086.0) * 0.895, t)
        u = mix(1103.0, 1090.0, t) - 2.0 * (1.0 - q * q)
        h = mix(269.0, 376.0, t)
        return P(u, s * w * q, h)

    grid("Rear windshield", privacy, lod(16, 10, 6), lod(10, 6, 4), rear_glass_pt, s > 0)
    # Rear glass black ceramic surround
    for t0, t1 in [(0.0, 0.07), (0.91, 1.0)]:
        grid("Rear glass ceramic border", piano, lod(14, 8, 5), 1,
             lambda q, v: rear_glass_pt(q, mix(t0, t1, v)) - Vector((0, 0.004, 0)), s > 0)
    # Subtle rear defroster traces (studio only)
    if not g.GAME:
        for idx in range(7):
            tt = mix(0.16, 0.84, idx / 6)
            line("Rear heater trace", trim, 12, lambda q: rear_glass_pt(q * 0.94, tt) - Vector((0, 0.002, 0)), 0.14, 4)

    # 5. Integrated Champagne Gold rear roof spoiler & flush wide red CHMSL brake light
    def spoiler_pt(q, t):
        w = rail_w(1086.0) * mix(0.99, 0.955, t)
        u = mix(1062.0, 1106.0, t) - 3.5 * q * q
        h = mix(389.0, 381.0, t) - 1.5 * q * q
        return P(u, s * w * q, h)

    def spoiler_bot(q, t):
        w = rail_w(1086.0) * mix(0.96, 0.94, t)
        u = mix(1084.0, 1106.0, t) - 3.5 * q * q
        h = mix(374.5, 377.5, t) - 1.5 * q * q
        return P(u, s * w * q, h)

    qs = sequence(0, 1, lod(16, 10, 6))
    ts = sequence(0, 1, lod(6, 4, 2))
    patch("Rear roof spoiler top", champagne, qs, ts, spoiler_pt, s > 0)
    patch("Rear roof spoiler underside", piano, qs, ts, spoiler_bot, s < 0)
    # Rear spoiler trailing edge cap & side endplate
    join_rings("Rear roof spoiler lip", champagne,
               [[spoiler_pt(q, 1.0) for q in qs], [spoiler_bot(q, 1.0) for q in qs]], s > 0, False)
    join_rings("Rear roof spoiler side", champagne,
               [[spoiler_pt(1.0, t) for t in ts], [spoiler_bot(1.0, t) for t in ts]], s < 0, False)

    # Flush gloss-black vertical rear aero side-fins flanking rear glass (Photo 2)
    def side_fin_pt(u, t):
        w_base = mix(b.section(1086.0, 12)[1] * 0.895, rail_w(1086.0) * 0.895, t)
        u_pos = mix(1101.0, 1090.0, t) + 3.2 * u
        w_pos = w_base + mix(2.2, -1.5, u)
        return P(u_pos, s * w_pos, mix(269.0, 376.0, t))
    grid("Rear glass aero side fin", piano, 2, lod(8, 5, 3), side_fin_pt, s > 0)

    # Wide flush red CHMSL & small centered streaming camera pod under rear spoiler lip (Photo 2)
    grid("CHMSL housing", piano, lod(10, 6, 4), 2,
         lambda u, v: P(1103.5 - 1.8 * (u * 0.48) ** 2, s * u * 78.0, 377.5 + 3.2 * v), s > 0)
    grid("CHMSL red LED bar", tail, lod(10, 6, 4), 2,
         lambda u, v: P(1104.2 - 1.8 * (u * 0.46) ** 2, s * u * 72.0, 378.2 + 1.9 * v), s > 0)
    if s > 0:
        from .geometry import block
        block("Rear spoiler camera pod", piano, (1101.5, 0.0, 372.5), (7.5, 16.0, 7.2), 1.6)
