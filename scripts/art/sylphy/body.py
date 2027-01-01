"""Continuous side pressings, rolled wheel arches and the two bumper returns.

The longitudinal coordinate y runs from the nose to the tail. At each end
u is a sweep in millimetres from the centreline out to the side panel.
"""
from functools import lru_cache
from math import pi, sin, cos, sqrt

from .mesh import (V, FRONT, REAR, LOW, BLACK, DARK, n, grid, line, box, patch,
                   interp, fade, sample, clamp)

START, END = 480, 4060
BOW, STERN = 1100, 1200
COWL, SHELF = 1230, 3900
BELT = [(300, 807), (START, 858), (720, 898), (990, 948), (COWL, 984), (1410, 962),
        (1720, 952), (2120, 958), (2700, 991), (3320, 1025), (3630, 1043), (END, 1040)]
WIDTH = [(START, 856), (900, 875), (1380, 860), (2180, 856), (2950, 860),
         (3600, 876), (END, 869)]
LOWER = [(START, 202), (1280, 196), (2060, 189), (3240, 191), (END, 222)]
# The die line fades into the headlamp and reappears above the tail lamp.
SWAGE = [(START, 720), (860, 773), (1250, 840), (1500, 861), (2110, 886),
         (2730, 920), (3410, 958), (3700, 974), (END, 969)]
ARCHES = ((FRONT, 371, 411), (REAR, 375, 402))
HANDLES = ((2238, 807), (3195, 853))


@lru_cache(None)
def belt(y):
    return interp(BELT, y)


@lru_cache(None)
def section(y):
    """Width of the side at the sill, lower kick, shoulder and window ledge."""
    k = fade(1150, 1470, y)*fade(3440, 3050, y)
    crease = interp(SWAGE, y)
    hem = 277 + k*6 + 41*fade(1540, 3070, y)
    # The scallop below the handles runs into a crisp rib on the sill.
    profile = [(160, -79), (202, -49), (226, -38), (hem-17, -33),
               (hem, -33+12*k), (hem+16, -29+7*k), (hem+87, -24-9*k),
               (512, -17-11*k), (crease-112, -7-6*k), (crease-24, -2-5*k),
               (crease-4, 0), (crease+6, -1), (crease+25, -11),
               (belt(y)-14, -40), (belt(y), -57)]
    return interp(WIDTH, y), profile


def fender_roll(z):
    # In the front elevation the widest part of the bumper is below the
    # lamps. Its outer cheek then rolls gently into the narrower bonnet.
    return interp([(160, 8), (236, 24), (306, 18), (403, 2), (551, 5),
                   (638, 1), (698, -10), (727, -21), (791, -34),
                   (858, -36), (935, -11), (981, 0)], z)


def width(y, z):
    maximum, profile = section(y)
    w = maximum + interp(profile, z)
    if y < 913:
        w += fade(913, START, y)*fender_roll(z)
    for hub, a, b in ARCHES:
        if abs(y-hub) < a+110:
            d = sqrt((y-hub)**2 + (max(0, z-320)*a/b)**2) - a
            # Pressed flare, flat lip and a rolled inner edge.
            lip = 875-42*fade(458, 187, z)
            w += (lip-w)*fade(104, 4, d) + interp([(-10, -8), (0, 0), (9, 4),
                                                 (34, 5), (70, 0)], d)
    for h, v in HANDLES:
        r2 = ((y-h)/73)**2 + ((z-v)/61)**2
        w -= 17*fade(1, .075, r2)
    return w


def side(s, y, z, off=0):
    return V((s*(width(y, z)+off), y, z))


def arch_height(y, extra=0):
    for hub, a, b in ARCHES:
        if abs(y-hub) <= a+extra:
            return 320 + b*sqrt(max(0, (1+extra/a)**2-((y-hub)/a)**2))
    return interp(LOWER, y)


def stations():
    ys = set([START, END, COWL, SHELF, 1270, 1325, 2400, 2492, 3365, 3420])
    for hub, a, b in ARCHES:
        for u in sample(-pi/2, pi/2, n(32, 18)):
            ys.add(hub+a*sin(u))
        for d in (1, 15, 41, 70, 103):
            for sign in (-1, 1):
                y = hub+sign*(a+d)
                if START < y < END:
                    ys.add(y)
    ys.update(sample(1380, 3110, n(19, 9)))
    for h, _ in HANDLES:
        ys.update(h+i for i in ((-84, -60, -38, 0, 38, 60, 84) if not LOW else (-72, 0, 72)))
    return sorted(ys)


def levels(y):
    # Keep the shoulder stations independent of wheel height so highlights
    # stay straight across the doors, wheel openings and fenders.
    bottom = arch_height(y)
    top = belt(y)
    c = interp(SWAGE, y)
    hem = section(y)[1][4][0]
    values = [bottom, hem-12, hem+8, hem+87, 517, c-104, c-25, c-4, c+6, c+25, top-14, top]
    if LOW:
        values = [bottom, hem, hem+86, c-101, c-3, c+15, top]
    for d in ((9, 34, 65, 104) if not LOW else (21, 79)):
        z = arch_height(y, d)
        if z > bottom:
            values.append(z)
    for h, v in HANDLES:
        if abs(y-h) < 115:
            values.extend([v-87, v-60, v-32, v, v+34, v+60] if not LOW else [v-62, v])
    if any(abs(y-h) == a for h, a, _ in ARCHES):
        values.append(interp(LOWER, y))
        bottom = interp(LOWER, y)
    return sorted(set(z for z in values if bottom <= z <= top))


def skin(s, ys, front, rear):
    """Stitch bumper ends to the sides, sharing the fender boundary exactly."""
    middle = [[side(s, y, z) for z in levels(y)] for y in ys]
    rows = front[:-1]+middle+rear[-2::-1]
    faces, start = [], 0
    for k, (a, b) in enumerate(zip(rows, rows[1:])):
        if k < len(front)-2 or k >= len(front)+len(middle)-1:
            w = len(a)
            faces.extend((i, i+w, i+w+1, i+1) for i in range(start, start+w-1))
            start += w
            continue
        i = j = 0
        while i < len(a)-1 or j < len(b)-1:
            l, r = start+i, start+len(a)+j
            if j == len(b)-1 or (i < len(a)-1 and
                    (a[i+1]-b[j]).length_squared < (b[j+1]-a[i]).length_squared):
                faces.append((l, r, l+1))
                i += 1
            else:
                faces.append((l, r, r+1))
                j += 1
        start += len(a)
    if s < 0:
        faces = [tuple(reversed(face)) for face in faces]
    patch("Coachwork", [v for row in rows for v in row], faces)
    for hub, a, b in ARCHES:
        curve = [(hub-a, interp(LOWER, hub-a))]
        curve.extend((y, arch_height(y)) for y in ys if abs(y-hub) <= a)
        curve.append((hub+a, interp(LOWER, hub+a)))
        lip = [side(s, y, z) for y, z in curve]
        folded = [pt-V((s*15, 0, 0)) for pt in lip]
        inner = [V((s*574, y, z)) for y, z in curve]
        grid("Coachwork", [lip, folded], (0, 0, -1))
        grid("Moulding", [folded, inner], (0, 0, -1), BLACK)
        grid("Moulding", [inner[1:-1], [V((s*574, y, 166)) for y, _ in curve[1:-1]]],
             (s, 0, 0), BLACK)
        # Small deflectors visible behind the sill.
        end = hub-a if hub == FRONT else hub+a
        z = interp(LOWER, end)
        box("Moulding", (s*766, end, z-16), (150, 9, 55), BLACK)
        if not LOW:
            line("Moulding", [(s*741, hub, z) for z in (358, 680)], 32, DARK)
            coil = [(s*(741+63*sin(a)), hub+63*cos(a), 535+5.5*a)
                    for a in sample(0, 9*pi, 50)]
            line("Moulding", coil, 7, "474C54", steps=4)
    low, high = [(hub-a, hub+a) for hub, a, _ in ARCHES]
    for a, b in [(START, low[0]), (low[1], high[0]), (high[1], END)]:
        sub = sorted(set([a, b]+[y for y in ys if a < y < b]))
        grid("Moulding", [[side(s, y, interp(LOWER, y)) for y in sub],
                          [V((s*578, y, 158)) for y in sub]], (0, 0, -1), BLACK)


# End panels. The grille and lamp assemblies use these same stations and
# surface normals. Depth is measured perpendicular to the local panel.
NOSE_X = [(-100, -100), (0, 0), (300, 298), (450, 444), (560, 549),
          (660, 640), (740, 707), (810, 758), (900, 812), (1000, 846), (BOW, 856)]
NOSE_Y = [(0, 0), (170, 6), (300, 18), (450, 42), (560, 71), (660, 116),
          (740, 163), (810, 207), (900, 281), (1000, 375), (BOW, START), (1200, 580)]
TAIL_X = [(-100, -100), (0, 0), (360, 359), (570, 566), (685, 673), (765, 745),
          (840, 802), (900, 833), (990, 855), (1090, 866), (STERN, 869)]
TAIL_Y = [(0, 0), (360, 12), (570, 32), (685, 49), (765, 73), (840, 114),
          (900, 180), (990, 293), (1090, 427), (STERN, 571), (1310, 706)]
FRONT_Z = [(0, 706), (278, 716), (462, 735), (572, 755), (670, 786),
           (790, 812), (903, 838), (975, 845), (BOW, 858), (1250, 884)]
# The top of the headlight sits well inboard of the lower bumper. Rolling
# the fender over this ledge keeps a painted reveal outside the lamp.
WING_ROLL = [(510, 0), (610, 7), (700, 27), (800, 57), (882, 74),
             (959, 78), (1002, 68), (1041, 41), (BOW, 0)]
BACK_Z = [(0, 1043), (480, 1036), (670, 1024), (840, 1011), (990, 1025),
          (STERN, 1040), (1320, 1041)]
FRONT_CURVE = [(164, 18), (185, 2), (210, 8), (255, 19), (343, 13),
               (396, 0), (456, 3), (528, 12), (631, 33), (731, 62), (830, 105)]
BACK_CURVE = [(135, 137), (184, 79), (241, 49), (324, 17), (391, 7),
              (434, 0), (477, 6), (499, 33), (511, 49), (534, 36),
              (739, 35), (860, 42), (946, 51), (1016, 67), (1044, 88)]


@lru_cache(None)
def plan(back, u):
    if back:
        x, y, end = TAIL_X, TAIL_Y, STERN
    else:
        x, y, end = NOSE_X, NOSE_Y, BOW
    v = (min(end, u+2), max(0, u-2))
    ny = interp(x, v[0])-interp(x, v[1])
    nx = interp(y, v[0])-interp(y, v[1])
    length = max(.001, sqrt(nx*nx + ny*ny))
    return interp(x, u), interp(y, u), nx/length, ny/length


def rail(back, u):
    return interp(BACK_Z if back else FRONT_Z, u)


def skirt(back, u):
    if back:
        return interp([(0, 151), (518, 156), (635, 183), (791, 198), (995, 211), (STERN, 222)], u)
    return interp([(0, 180), (380, 180), (489, 158), (706, 178), (940, 225), (BOW, 202)], u)


def recess(u, z):
    """Conical opening pressed into the boot lid, including the bottom fillet."""
    limit = interp([(587, 239), (614, 279), (651, 312), (825, 397), (872, 418)], z)
    return 62*fade(591, 634, z)*fade(871, 839, z)*fade(limit+22, limit-34, u)


@lru_cache(None)
def bumper_crease(u):
    return interp([(0, 458), (384, 458), (467, 424), (548, 486), (611, 504),
                   (813, 523), (1033, 546), (BOW, 556)], u)


def bumper(s, back, u, z, off=0):
    x, y, nx, ny = plan(back, u)
    join, flat, end = (END, 869, STERN) if back else (START, 856, BOW)
    lateral = fade(end-420, end, u)
    w = width(join, z)
    # Radius across the eyebrow at each outer corner.
    tuck = interp([(169, -49), (240, -27), (338, -6), (463, 0), (651, 1),
                   (737, -5), (841, -18), (950, -37), (1050, -100)], z)
    x += x/flat*(tuck*(1-lateral) + (w-flat)*lateral)
    if back:
        y += interp(BACK_CURVE, z)*(1-lateral)
        y += recess(u, z)
        y += 27*fade(625, 697, u)*fade(966, 814, u)*fade(424, 371, z)*fade(271, 320, z)
        y += 32*fade(691, 536, u)*fade(324, 272, z)
        y = 4631-y
    else:
        # Blend the cheek into the last 160 mm of the return, leaving
        # the inner corner of the headlight fixed relative to the V.
        x += fender_roll(z)*(fade(940, BOW, u)-plan(False, u)[0]/flat*lateral)
        x -= interp(WING_ROLL, u)*fade(502, 866, z)
        # Below the lamps a folded shelf turns down to meet the intake.
        # The indentation should run around the corner, not just aft.
        ridge = bumper_crease(u)
        dent = 15*fade(370, 567, u)*fade(BOW, 904, u)
        dent *= fade(ridge+7, ridge-18, z)*fade(340, ridge-27, z)
        x -= nx*dent
        y += ny*dent
        y += interp(FRONT_CURVE, z)*(1-lateral)
        y += 17*fade(457, 502, z)*fade(681, 484, u)
        y += 17*fade(215, 266, z)*fade(377, 335, z)*fade(599, 435, u)
        y += 22*fade(542, 640, u)*fade(1000, 869, u)*fade(215, 262, z)*fade(407, 354, z)
        y -= 14*fade(277, 200, z)*fade(355, 473, u)*fade(711, 519, u)
    # Wrap the shallow outer tip of each lens flush with the quarter.
    scale = 1-.66*fade(end-310, end-35, u)
    return V((s*(x+nx*off*scale), y+(1 if back else -1)*ny*off*scale, z))


def bonnet_ribs(t, k):
    # V grille to the A posts. The centre is a broad crown, with a soft
    # inner fold and a tighter outer break flowing into each fender.
    inner = .323+.148*k
    ridge = .526+.285*k-.033*k*k
    crown = 4.6*(1-t*t)**2
    flute = 2.9*fade(inner-.14, inner, t)*fade(inner+.065, inner, t)
    shoulder = 9.8*fade(ridge-.073, ridge+.035, t)*fade(1, ridge+.068, t)
    return (crown-flute+shoulder)*fade(1, .64, k)


def deck(s, y, t):
    """Bonnet and trunk cross-sections, with raised shoulders over the wings."""
    front = y <= COWL
    root = START if front else END
    base = COWL if front else SHELF
    w = width(y, belt(y))
    k = clamp((y-root)/(base-root))
    # Swept foot of the windscreen/backlight, proud of the two fenders.
    yshift = ((-127 if front else 100)*k*k)*(1-t*t)
    z = belt(y) + (23-3*(1-k) if front else 46)*(1-t**3.6)
    if front:
        z += bonnet_ribs(t, .4+.6*k)
    else:
        z += 6*fade(.54, .76, t)*fade(1, .81, t)*k
    return V((s*w*t, y+yshift, z))


def deck_fraction(back, u):
    x = plan(back, u)[0]
    return x/869 if back else (x-.21*interp(WING_ROLL, u))/856


def cap(s, back, u, k):
    """Hermite-style run-out from the bumper to the deck, also used by seams."""
    join = END if back else START
    f = deck_fraction(back, u)
    a = bumper(s, back, u, rail(back, u))
    b = deck(s, join, f)
    v = a.lerp(b, k)
    if back:
        v.z += (26*fade(0, .18, k)*fade(1, .18, k)+4*sin(pi*k))*fade(STERN, 620, u)
    else:
        rib = bonnet_ribs(f, .4)
        # Interpolate the base pressing only. The same continuous rib field
        # spans cap and deck, so its derivative must not be counted twice.
        next_rib = bonnet_ribs(f, .4+.6*5/(COWL-START))
        slope = ((deck(s, join+5, f).z-next_rib)-(b.z-rib))/5
        v.z += (b.z-rib-a.z-slope*(b.y-a.y))*k*(1-k)
        v.z += bonnet_ribs(f, .4*k)*fade(0, .66, k)-rib*k
    return v


def bonnet_edge(y):
    start = deck_fraction(False, 975)
    if y <= 1120:
        return start+(.943-start)*(y-START)/640
    return interp([(1120, .943), (1137, .941), (1148, .929), (1158, .903), (COWL, .899)], y)


def end_panel(s, back):
    end, join = (STERN, END) if back else (BOW, START)
    us = sample(0, end, n(46, 24))
    if not back:
        us = sorted(set(us+[975]))
    rows = []
    for u in us:
        z0, z1 = skirt(back, u), rail(back, u)
        # Sample both bumper apexes even on mobile so the shell keeps
        # the nominal length. Plate holders and badges project beyond it.
        if back:
            vals = [z0, z0+18, 259, 300, 324, 363, 399, 434, 461, 485,
                    503, 514, 539, 591, 615, 638, 698, 762, 831, 857, 881, 951, z1-24, z1-8, z1]
            if LOW:
                vals = [z0, 270, 322, 368, 434, 509, 541, 599, 640, 760, 842, 888, z1-18, z1]
        else:
            ridge = bumper_crease(u)
            vals = [z0, z0+11, max(225, z0+21), 261, 314, 343, 370, 396, ridge-20,
                    ridge-3, ridge+9, max(538, ridge+27), 596, 649, z1-42, z1-13, z1]
            if LOW:
                vals = [z0, z0+17, 258, 337, 396, ridge-12, ridge+10, 617, z1-32, z1]
        rows.append([bumper(s, back, u, z) for z in vals])
    # One mesh through the cap-to-deck join avoids a horizontal highlight
    # break across the bonnet. The outside corner converges to a single point.
    top_rows = [[cap(s, back, u, k) for u in us] for k in sample(0, 1, n(9, 4))]
    fs = [deck_fraction(back, u) for u in us]
    ys = sample(join, SHELF if back else COWL, n(6, 3) if back else n(23, 11))
    if back:
        top_rows += [[deck(s, y, f) for f in fs] for y in ys[1:]]
        grid("Coachwork", top_rows, (0, 0, 1))
    else:
        # Split at the actual curved shut line, sharing its samples with the
        # stationary fender. The garage can hinge the full pressing as-is.
        cut = us.index(975)
        f0 = fs[cut]
        for y in sorted(set(ys[1:]+[1120, 1137, 1148, 1158])):
            seam = bonnet_edge(y)
            top_rows.append([deck(s, y, f*seam/f0 if f <= f0 else
                                  seam+(f-f0)*(1-seam)/(1-f0)) for f in fs])
        grid("HoodPanel", [row[:cut+1] for row in top_rows], (0, 0, 1))
        grid("Coachwork", [row[cut:] for row in top_rows], (0, 0, 1))
    edge = [r[0] for r in rows]
    lip = [V((pt.x*.995, pt.y+(7 if not back else -7), pt.z-11)) for pt in edge]
    grid("Moulding", [edge, lip], (s*.45, 1 if back else -1, 0), DARK)
    grid("Moulding", [lip, [V((r.x*.93, join, 158)) for r in lip]], (0, 0, -1), BLACK)
    return rows


def build(s):
    ys = stations()
    skin(s, ys, end_panel(s, False), end_panel(s, True))
    if s > 0:
        box("Moulding", (0, 2300, 176), (1330, 3890, 43), BLACK)
