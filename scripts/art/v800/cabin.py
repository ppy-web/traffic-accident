"""Warm beige 3-row luxury MPV cabin visible through the V800 glasshouse."""
from math import pi, sin, cos
from . import geometry as g
from . import canopy as c
from .geometry import lod, mix, sequence, rails, block, mesh, tube, P, seat_beige, dash_dark, piano, inset


def _cushion(name, mat, rows):
    zz = [a[0] for a in rows]
    uc, wc, rx, ry = rails(rows)
    heights = sequence(zz[0], zz[-1], lod(len(rows) * 2, len(rows), 4))
    th = sequence(0, 2 * pi, lod(20, 12, 8))[:-1]

    def sgn_pow(x):
        return (1 if x >= 0 else -1) * abs(x) ** 0.56

    rings = [
        [P(uc(h) + ry(h) * sgn_pow(cos(t)), wc(h) + rx(h) * sgn_pow(sin(t)), h) for t in th]
        for h in heights
    ]
    n = len(th)
    vs = [v for ring in rings for v in ring]
    faces = [
        (j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i)
        for i in range(n) for j in range(len(heights) - 1)
    ]
    faces.extend([tuple(reversed(range(n))), tuple(range(len(vs) - n, len(vs)))])
    mesh(name, mat, vs, faces)


def _seat(u, w, rear_bench=False):
    block("Seat base", seat_beige, (u - 22, w, 196), (76, 84, 24), 8)
    _cushion("Seat back", seat_beige, [
        (196, u + 4, w, 38, 13),
        (240, u + 10, w, 40, 14),
        (285, u + 18, w, 37, 13),
        (306, u + 22, w, 28, 10),
    ])
    _cushion("Headrest", seat_beige, [
        (308, u + 22, w, 18, 9),
        (322, u + 24, w, 23, 12),
        (338, u + 25, w, 21, 11),
        (345, u + 25, w, 12, 7),
    ])
    if rear_bench and not g.GAME:
        block("Rear armrest pad", dash_dark, (u - 10, w, 212), (48, 14, 10), 4)


def build():
    g.group = "03  /  Beige luxury cabin"
    # Cabin floor & side door cards
    block("Cabin floor", inset, (640, 0, 145), (760, 316, 26), 6)
    block("Dashboard core", dash_dark, (282, 0, 250), (96, 310, 62), 14)
    block("Center console", dash_dark, (382, 0, 218), (186, 52, 54), 10)
    block("Wide display screen", piano, (318, 0, 272), (6, 98, 28), 2, -0.22)

    # Left-hand steering wheel clearly visible in top & front views
    sw_pts = [P(332 - 3.5 * sin(a), -74 + 28 * cos(a), 275 + 26 * sin(a))
              for a in sequence(0, 2 * pi, lod(28, 16, 10))[:-1]]
    g.wheel_label = "SteeringWheel"
    tube("Steering wheel rim", dash_dark, sw_pts, 3.2, lod(8, 5, 4), True)
    block("Steering hub", dash_dark, (330, -74, 274), (10, 22, 18), 4, 0.2)
    for s in (-1, 1):
        block("Steering spoke", dash_dark, (332, -74+s*18, 274), (5, 19, 6), 1.3, 0.14)
    g.wheel_label = None

    # Interior rear-view mirror mounted under windshield header
    block("Interior mirror stem", inset, (358, 0, 366), (8, 8, 18), 2)
    block("Interior rear-view mirror", piano, (366, 0, 355), (8, 38, 11), 2.5)

    for s in (-1, 1):
        block("Inner door card", dash_dark, (615, s * 158, 225), (680, 16, 105), 6)
        # Front 2 captain seats
        _seat(430.0, s * 74.0)
        # Second-row 2 zero-gravity captain chairs
        _seat(678.0, s * 76.0)
        # Third-row outer seats
        _seat(932.0, s * 86.0, True)
    # Third-row center headrest & backrest (clearly visible in rear elevation blueprint!)
    _seat(932.0, 0.0, True)
