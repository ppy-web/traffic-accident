"""Closure shut lines, door furniture, wing mirrors and wipers."""
from math import cos, pi, sin, sqrt

from .body import ARCHES, HANDLES, START, COWL, belt, bumper, cap, deck, deck_fraction, side
from .canopy import flank, span, top
from .mesh import (V, BLACK, DARK, LOW, n, grid, fan, line, box, patch, sample, path, strip)


def seams(s):
    # The two rear door edges lean in opposite directions at the shoulder.
    # Continue the panel gap around the rocker instead of ending at the arch.
    doors = [
        [(1359, 268), (1332, 273), (1315, 292), (1302, 365), (1296, 548),
         (1305, 750), (1320, 874), (1314, 928), (1299, belt(1299))],
        [(1359, 268), (1750, 270), (2140, 271), (2424, 273), (2870, 277),
         (3006, 282), (3050, 292), (3080, 316), (3136, 410), (3284, 657),
         (3405, 818), (3426, 862), (3430, 913), (3404, 980), (3375, 1027)],
        [(2424, 273), (2404, 392), (2398, 597), (2417, 831), (2444, 976)],
    ]
    for points in doors:
        line("Moulding", [side(s, y, z, 2) for y, z in path(points, n(5, 2))],
             n(2.05, 2.55), "393B3E", steps=n(4, 3))
    # Front bumper-to-wing and quarter-to-bumper cuts.
    for back, bridge, points, height in [
        (False, [(895, 645), (947, 613), (967, 607), (1100, 609)],
         [(480, 609), (587, 616)], 627),
        (True, [(1048, 732), (1130, 616), (1151, 598), (1172, 591), (1200, 590)],
         [(4060, 590), (3960, 591)], 594)]:
        hub, a, b = ARCHES[int(back)]
        tip = a*sqrt(1-((height-320)/b)**2)
        points.append((hub+(tip if back else -tip), height))
        pts = [bumper(s, back, u, z, 2.4) for u, z in path(bridge, n(4, 2))[:-1]]
        line("Moulding", pts+[side(s, y, z, 2) for y, z in path(points, n(4, 2))],
             1.65, "575859", steps=n(4, 3))
    pts = [cap(s, False, 975, t)+V((0, 0, 1.7)) for t in sample(0, 1, n(10, 4))]
    f = deck_fraction(False, 975)
    pts += [deck(s, y, f+(.943-f)*(y-START)/640)+V((0, 0, 1.2))
            for y in sample(START, 1120, n(20, 9))[1:]]
    pts.extend(deck(s, y, t)+V((0, 0, 1.5))
               for y, t in [(1137, .941), (1148, .929), (1158, .903), (COWL, .899)])
    line("Moulding", pts, 2.1, "393B40", steps=n(4, 3))
    if s < 0:
        # Rounded rectangular flap on the passenger side.
        pts = []
        for k, (dy, dz) in enumerate([(1, 1), (-1, 1), (-1, -1), (1, -1)]):
            for a in sample(k*pi/2, (k+1)*pi/2, n(5, 2)):
                pts.append(side(s, 3723+dy*66+39*cos(a)-dz*10, 868+dz*62+38*sin(a), 2.8))
        line("Moulding", pts, 2.2, "484849", True, steps=n(4, 3))


def handle(s, y, z):
    # Sculpted closed grip spanning the pocket pressed into the door skin.
    center = side(s, y, z, 17)
    profile = [(-124, 2, 0), (-117, 11, 8), (-96, 15, 23), (-57, 16, 29),
               (9, 18, 31), (53, 19, 29), (83, 20, 22), (107, 20, 9), (113, 16, 3)]
    if LOW:
        profile = profile[::2]
    angles = sample(0, 2*pi, n(10, 5))[:-1]

    def ring(dy, r, off):
        return [center+V((s*(off+.67*r*cos(a)), dy, .06*dy+r*sin(a))) for a in angles]
    rows = [ring(*values) for values in profile]
    grid("Chrome", rows[::-1] if s > 0 else rows, None, "D2D6DB", True)
    fan("Chrome", rows[-1], (0, 1, 0), "737C84")
    line("Moulding", [center+V((s*x, dy, dz)) for dy, x, dz in
                      [(-118, 1, -5), (-89, 17, -12), (70, 15, -7), (104, 4, -2)]],
         9, DARK, steps=n(6, 3))
    if not LOW:
        line("Moulding", ring(73, 20, 24), 1.35, DARK, True, steps=3)
        if s > 0 and y < 2400:
            c = center+V((s*32, 91, 6))
            fan("Moulding", [c+V((0, 7*cos(a), 7*sin(a))) for a in angles], (s, 0, 0), "33373C")


def repeater(s):
    angles = sample(0, 2*pi, n(20, 10))[:-1]
    rings = [[side(s, 1187+36*r*cos(a), 744+16*r*sin(a), off) for a in angles]
             for r, off in [(1, 1), (.87, 7), (.4, 9)]]
    grid("Chrome", rings, (s, 0, 0), "D3D5D7", True)
    fan("Optics", rings[-1], (s, 0, 0), "9D6D36")
    if not LOW:
        for dy in (-18, -9, 0, 9, 18):
            line("Optics", [side(s, 1187+dy, z, 10) for z in (736, 752)], 1, "E0DEDE", steps=3)


def mirror(s):
    # Painted cap above a black foot, swept towards the driver's eye.
    line("Moulding", [(s*780, 1415, 992), (s*838, 1444, 981), (s*897, 1488, 994)],
         23, BLACK, steps=n(9, 5))
    grid("Moulding", [[flank(s, y, z, 7) for z in (belt(y)+4, h)]
                      for y, h in [(1333, 990), (1385, 1015), (1447, 1034), (1493, 1041)]],
         (s, 0, 0), BLACK)
    # Clockwise outline in the mirror plane, with a flattened lower edge.
    outline = [(-101, -38), (-105, -2), (-98, 34), (-80, 51), (-50, 65),
               (-17, 70), (27, 68), (76, 53), (104, 33), (111, 17),
               (110, -30), (101, -49), (84, -56), (0, -62), (-81, -57), (-94, -51)]
    if LOW:
        outline = [outline[i] for i in (0, 2, 4, 6, 8, 9, 10, 12, 14)]

    def profile(y, k):
        return [V((s*(889+.85*x*k), y+.2*x*k, 1056+z*k)) for x, z in outline]
    rings = [profile(y, k) for y, k in
             [(1401, .18), (1407, .52), (1424, .8), (1457, .98), (1493, 1), (1530, .964)]]
    split = 6 if LOW else 10
    grid("Coachwork", [r[:split+1] for r in rings], (0, -.5, 1))
    grid("Moulding", [r[split:]+[r[0]] for r in rings], (0, -.5, -1), DARK)
    fan("Coachwork", rings[0], (0, -1, 0))
    inner = profile(1531, .82)
    grid("Moulding", [rings[-1], profile(1535, .924), inner], (0, 1, 0), BLACK, True)
    # All three mirrors share a batch. UV origin is upper left in GLB,
    # viewed from the driver's eye (+X is the left side of the car).
    points = inner+[V((s*889, 1535, 1056))]
    uv = [(.5-(v.x-s*889)/156, (v.z-1004)/111) for v in points]
    count = len(inner)
    patch("Mirror", points, [(count, i, (i+1)%count) for i in range(count)],
          normal=(0, 1, 0), uv=uv)


def wipers(s):
    # Opposed blades, parked over the opaque lower windscreen border.
    def point(t, y, d):
        return top(1 if t >= 0 else -1, y, abs(t)*span(y), d)
    u = -.46 if s < 0 else .413
    v = 1257 if s > 0 else 1245
    line("Moulding", [point(u+t, v+t*23, 6) for t in sample(-.385, .385, n(13, 6))],
         5.8, BLACK, steps=n(5, 3))
    line("Moulding", [point(u+t, max(COWL, v+d), 8) for t, d in [(.31, -23), (.29, -17), (.14, -6), (0, 2)]],
         6.3, DARK, steps=n(5, 3))


def build(s):
    seams(s)
    for center in HANDLES:
        handle(s, *center)
    repeater(s)
    mirror(s)
    wipers(s)


def center():
    box("Trim", (0, 3756, 1097), (291, 133, 56), DARK, n(16, 4))
    box("Stop_lamp", (0, 3825, 1103), (245, 9, 21), bevel=n(4, 0))
