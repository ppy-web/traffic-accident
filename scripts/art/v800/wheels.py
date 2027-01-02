"""Real-photo Maextro V800 forged wheel: huge solid champagne pie-dish + 16 outer crown vents.

Square 409 mm radius setup matching PLAYER_VEHICLES.v800. All four wheels share
one mesh (left side mirrored via scale.x = -1). Brake calipers stay separate on
non-rolling Caliper_* nodes.
"""
from math import cos, sin, pi
from mathutils import Vector

from . import geometry as g
from .geometry import (
    WHEEL_RADIUS, RIM_RADIUS, AXLES, P, SY, SZ, lod,
    trim, inset, piano, chrome, brushed, dish_gold, rubber, machined, alloy_dark,
    tube, mesh, sequence, material, join_rings,
)

disc = material("Brake rotor steel", "73767D", .82, .38)
caliper_mat = material("Luxury dark caliper", "353B44", .48, .28)
edge = material("Tyre sidewall ring", "2F3136", 0, .62)

centres = {
    label: P(u, x / SY, WHEEL_RADIUS / SZ)
    for label, (u, x) in AXLES.items()
}


def build(label):
    g.group = "07  /  Wheels and brakes  /  " + label
    g.wheel_label = "Wheel_" + label
    centre = centres[label]
    s = -1 if label[1] == "L" else 1
    r = WHEEL_RADIUS * 1000.0   # 409.0 mm
    rim = RIM_RADIUS * 1000.0   # 312.0 mm
    w = 132.0                   # half-width mm (264 mm luxury tyre)
    n = lod(112, 44, 28)

    def at(y, z, x):
        return centre + Vector((s * x, y, z)) * 0.001

    def point(a, rad, d):
        return at(rad * cos(a), rad * sin(a), d)

    def revolve(name, m, profile, count=n):
        az = sequence(0, 2 * pi, count)[:-1]
        return join_rings(name, m, [[point(a, rad, d) for a in az] for d, rad in profile], s < 0)

    # 1. Luxury sidewall tyre
    crown = [(-w + 26, r - 0.8), (w - 26, r - 0.8)]
    if not g.GAME:
        crown = [(-w + 26, r - 1)]
        for c_off in (-68, -22, 22, 68):
            crown.extend([(c_off - 5, r), (c_off - 4, r - 6), (c_off + 4, r - 6), (c_off + 5, r)])
        crown.append((w - 26, r - 1))
    profile = [
        (-w + 10, rim - 16), (-w, rim + 26), (-w + 2, r - 24), (-w + 12, r - 6),
        *crown,
        (w - 12, r - 6), (w - 2, r - 24), (w, r - 44), (w - 5, rim + 18), (w - 10, rim - 12),
    ]
    if g.MOBILE:
        profile = [(-w, rim - 12), (-w, r - 14), (-w + 20, r), (w - 20, r), (w, r - 14), (w, rim - 10)]
    elif g.GAME:
        profile = [(-w, rim - 12), (-w, r - 18), (-w + 18, r), (w - 18, r), (w, r - 18), (w, r - 44), (w - 6, rim - 10)]
    revolve("Luxury tyre", rubber, profile)

    if not g.GAME:
        for rad, d in [(rim + 22, w - 2.6), (rim + 26, w - 2.0), (r - 32, w + 0.1)]:
            revolve("Sidewall detail ring", edge, [(d - 1, rad + 1), (d + 0.5, rad), (d - 1, rad - 1)])

    # 2. Inner barrel & thick gleaming machined outer rim flange (r = 274..312 mm)
    revolve("Wheel inner barrel", piano, [(w - 6, rim - 10), (w - 6, rim - 24), (-w + 10, rim - 30), (-w, rim - 14)])
    revolve("Outer machined rim flange", machined, [
        (w - 8, rim + 4), (w + 1, rim + 2), (w + 3, rim - 12), (w + 2, rim - 38), (w - 6, rim - 42),
    ])

    # 3. Dark recessed backing strictly behind the outer 20 milled crown vents (r = 198..278 mm)
    revolve("Outer crown vent backing", alloy_dark, [(w - 22, rim - 30), (w - 20, 196.0)])

    # 4. HUGE solid mirror-polished forged concave pie-dish (r = 0..204 mm, sculpted luxury bowl matching light-05.jpg!)
    revolve("Solid champagne pie-dish", dish_gold, [
        (w + 2.4, 204.0),
        (w + 0.6, 184.0),
        (w - 4.8, 148.0),
        (w - 8.2, 110.0),
        (w - 4.5, 76.0),
        (w + 1.2, 54.0),
    ])
    # Crisp machined chamfer ring separating solid concave dish from 20 outer crown vents
    revolve("Pie-dish transition ring", chrome, [(w + 1.2, 208.0), (w + 2.8, 203.0), (w + 1.2, 198.0)])

    # 5. Official 20-hole outer crown ring of compact rounded-look diamond-cut radial bridges (r = 202..276 mm)
    num_spokes = 20
    az_step = 2 * pi / num_spokes
    for j in range(num_spokes):
        a0 = j * az_step
        w_in = 0.28 * az_step
        w_out = 0.30 * az_step
        r_in = 202.0
        r_out = rim - 35.0   # 277 mm
        face_pts = [
            at(r_in * cos(a0 - w_in), r_in * sin(a0 - w_in), w + 1.8),
            at(r_out * cos(a0 - w_out), r_out * sin(a0 - w_out), w + 2.4),
            at(r_out * cos(a0 + w_out), r_out * sin(a0 + w_out), w + 2.4),
            at(r_in * cos(a0 + w_in), r_in * sin(a0 + w_in), w + 1.8),
        ]
        mesh("Crown radial bridge", machined, face_pts,
             [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], False)
        if not g.MOBILE:
            back_pts = [p - Vector((s * 0.018, 0, 0)) for p in face_pts]
            join_rings("Crown bridge depth", alloy_dark, [face_pts, back_pts], s < 0, True, False)

    # 6. Official sculpted black-enamel center medallion + concentric mirror-chrome rings + MAEXTRO diamond crest (light-05.jpg!)
    revolve("Center medallion outer ring", chrome, [(w - 1.5, 58.0), (w + 3.4, 52.0), (w + 3.6, 46.0)])
    revolve("Center cap obsidian medallion", piano, [(w + 2.8, 46.0), (w + 4.4, 42.0), (w + 4.6, 0.2)], lod(36, 16, 10))
    revolve("Center cap chrome ring", chrome, [(w + 3.8, 47.0), (w + 5.4, 44.0), (w + 4.2, 41.0)], lod(32, 16, 10))
    d_pts = [
        at(0, 22, w + 5.6), at(10, 9, w + 5.6), at(10, -9, w + 5.6),
        at(0, -22, w + 5.6), at(-10, -9, w + 5.6), at(-10, 9, w + 5.6),
    ]
    tube("Center cap diamond emblem", chrome, d_pts, 0.44, 4, True)
    tube("Center cap diamond cross", chrome, [at(-9.5, 0, w + 5.6), at(9.5, 0, w + 5.6)], 0.36, 4)

    # 7. Vented brake rotor inside the wheel
    dr = 204.0
    revolve("Brake rotor", disc, [(48, dr - 1), (66, dr), (68, dr - 5), (68, 92)], lod(60, 24, 14))
    revolve("Rotor hub", trim, [(68, 98), (74, 82), (76, 4)], lod(44, 18, 10))

    # 8. Separate non-rolling luxury dark brake caliper
    g.wheel_label = "Caliper_" + label
    phase = pi / 2
    pad = [(-108, 156), (-96, 198), (-56, 222), (56, 222), (96, 198), (108, 156), (82, 128), (-82, 128)]
    ring_f = [at(y * cos(phase) - z * sin(phase), z * cos(phase) + y * sin(phase), 84.0) for y, z in pad]
    if sum(a.x * b.y - a.y * b.x for a, b in zip(map(Vector, pad), map(Vector, pad[1:] + pad[:1]))) * s < 0:
        ring_f.reverse()
    nn = len(ring_f)
    vs = ring_f + [p - Vector((s * 0.056, 0, 0)) for p in ring_f]
    fs = [tuple(range(nn)), tuple(reversed(range(nn, nn * 2)))]
    fs.extend(((i + 1) % nn, i, i + nn, (i + 1) % nn + nn) for i in range(nn))
    mesh("Fixed caliper", caliper_mat, vs, fs, False)

    g.wheel_label = None
