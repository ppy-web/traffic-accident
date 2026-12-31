"""V-motion surround, punched intake grilles and swept halogen lamps."""
from math import cos, pi, sin
from .mesh import BLACK, LOW, fan, grid, line, n, patch, path, sample
from .fascia import Fascia


def clip(points, boundary):
    """Clip one hex cell against the convex edge of the intake."""
    for (x, y), (x1, y1) in zip(boundary, boundary[1:]+boundary[:1]):
        if not points:
            break
        def distance(p):
            return (x1-x)*(p[1]-y)-(y1-y)*(p[0]-x)
        out = []
        a, da = points[-1], distance(points[-1])
        for b in points:
            db = distance(b)
            if (da < 0) != (db < 0):
                t = da/(da-db)
                out.append((a[0]+t*(b[0]-a[0]), a[1]+t*(b[1]-a[1])))
            if db >= 0:
                out.append(b)
            a, da = b, db
        points = out
    # A vertex exactly on a clipping plane may be emitted twice.
    return [(x, y) for i, (x, y) in enumerate(points)
            if abs(x-points[i-1][0])+abs(y-points[i-1][1]) > .05]


def honeycomb(p, boundary, size, depth, lo, hi, start, rows):
    """The open cells have a satin lip and a sloping, darker throat."""
    w, h = size
    for i in range(lo, hi+1):
        if i == 0 and p.side < 0:
            continue
        for j in range(rows):
            u, z = .75*w*i, start+(j+.5*(i%2))*h
            if (u+w/2 <= 222 and z-h/2 > 310 and z < 367) or (i == 0 and abs(z-612) < 31):
                continue  # hidden behind the number plate or emblem
            ring = clip([(u+w*dx, z+h*dy) for dx, dy in
                         [(.5, 0), (.25, .5), (-.25, .5), (-.5, 0), (-.25, -.5), (.25, -.5)]],
                        boundary)
            if len(ring) < 3:
                continue
            # Move the pivot of cropped cells inside the remaining polygon.
            x, y = [sum(v)/len(v) for v in zip(*ring)]
            def inset(amount, d):
                return [p(x+(a-x)*amount, y+(b-y)*amount, depth+d) for a, b in ring]
            if LOW:
                grid("Moulding", [inset(1, 1), inset(.79, -3)], p.normal, "30363A", True)
            else:
                outer, rim, inner = inset(1, 0), inset(.892, 1.15), inset(.84, -6)
                grid("Moulding", [outer, rim], p.normal, "24272C", True)
                for k in range(len(ring)):
                    shade = "252B2D" if ring[k][1]+ring[k-1][1] < 2*y else "0A0C0F"
                    patch("Moulding", [rim[k-1], rim[k], inner[k], inner[k-1]],
                          [(0, 1, 2, 3)], shade, p.normal)


def grille(p):
    # The dark panel joins the inner tips of both lamps. A broad inclined
    # outer face and a narrower return give the chrome frame a real section.
    p.band("Optics", [(0, 482, 705), (162, 483, 709), (205, 485, 711),
                        (240, 492, 714), (261, 503, 716), (382, 599, 729),
                        (511, 699, 744), (574, 733, 754)], 9, "0A0B0C", wall=13, edge=3.1)
    p.band("Intake", [(0, 507, 695), (145, 508, 696), (184, 514, 700),
                      (206, 526, 702), (365, 698, 713)], 12)
    honeycomb(p, [(-500, 509), (154, 509), (205, 530), (362, 710), (-500, 693)],
              (94, 30) if not LOW else (108, 36), 20, 0, 6, 505, n(8, 7))
    p.brightwork([(0, 485, 0, 508), (84, 485, 84, 508), (149, 485, 143, 508),
                  (183, 487, 166, 511), (201, 491, 186, 517), (221, 505, 203, 528),
                  (269, 548, 233, 560), (323, 596, 274, 606), (374, 641, 317, 655),
                  (419, 681, 343, 686), (460, 725, 371, 709)], 20,
                 shades=["393B40", "E7EBEF", "99A0A8", "FDFEFF", "666E78"],
                 relief=9, steps=n(3, 1))
    p.seam([(0, 483), (105, 483), (171, 484), (200, 488), (220, 501),
            (309, 577), (410, 665), (460, 720)], 21, 2, "A3A9AF", "Chrome")
    p.seam([(u, 705+.000146*u*u) for u in sample(0, 574, n(21, 9))], 10, 2.6, BLACK)
    # Lower centre grille: only the upper edge is obscured by the plate.
    p.band("Intake", [(0, 211, 348), (257, 214, 348), (423, 221, 351),
                        (455, 224, 345), (479, 228, 332), (500, 230, 310),
                        (536, 239, 255), (541, 242, 249)], 8, wall=12, edge=2.3)
    honeycomb(p, [(-560, 213), (420, 223), (535, 240), (491, 320),
                  (465, 347), (423, 350), (-560, 349)],
              (82, 30) if not LOW else (108, 40), 15, 0, 9, 217, n(6, 4))
    # On the Anxin fascia these outboard openings are blanked off.
    p.band("Intake", [(569, 349, 354), (636, 267, 359), (663, 248, 362),
                       (700, 243, 365), (848, 253, 380), (880, 262, 379),
                       (901, 269, 366), (909, 289, 305)], 8, edge=2.3, wall=11)
    honeycomb(p, [(580, 348), (652, 251), (700, 245), (887, 262), (906, 294),
                  (893, 368), (844, 378), (584, 352)],
              (96, 30) if not LOW else (106, 43), 15, n(8, 7), n(13, 12), 241, n(6, 4))
    if p.side > 0:
        p.seam(path([(467, 408), (476, 463), (485, 473), (548, 487), (553, 482),
                     (547, 424), (543, 420), (471, 404), (467, 408)], n(3, 2)),
               4, 1.45, "696A6B")


def reflector(p, u, z, width, height, skew, count):
    """Fluted halogen reflector, with stepped scallops around a bulb shield."""
    # The vertical flutes change inclination at each boundary. A continuous
    # radial fan produces a pinwheel even when viewed from several metres.
    def point(x, y, lift=0):
        scale = (1-.72*x**4)**.5
        angle = skew*x
        depth = 14+10*(x*x+.68*y*y)+lift+1.2*sin(14*x+5*y)
        return p(u+width*(x+.104*y), z+height*y*scale+angle, depth)

    shades = ["7B8085", "D5DADE", "BFBDC0", "E6E9EF", "778189", "B6BEC2", "F6F7F4"]
    xs = sample(-1, 1, count//2)
    ys = [-1, -.81, -.32, .16, .61, .86, 1] if not LOW else [-1, -.63, .14, .71, 1]
    for i, (a, b) in enumerate(zip(xs, xs[1:])):
        for j, (lo, hi) in enumerate(zip(ys, ys[1:])):
            row = [[point(x, y, k) for x, k in [(a, 0), (b, 1.5)]] for y in (lo, hi)]
            c = shades[(j*3+i*5)%len(shades)]
            grid("Optics", row, p.normal, [c, "EEF0F0" if (i+j)%3 else "454B54",
                                          "606672" if (i-j)%4 else "FDFDFE", shades[(i+j)%7]])
        if not LOW and i%2 == 0:
            line("Chrome", [point(a, y, 2) for y in ys], .96, "EBEDEF", steps=3)
    rim = [point(x, -1, 1) for x in xs]+[point(1, y, 1) for y in ys[1:-1]]
    rim += [point(x, 1, 1) for x in reversed(xs)]+[point(-1, y, 1) for y in ys[-2:0:-1]]
    line("Chrome", rim, 2.6, "B9C1C7", True, steps=n(4, 3))
    # The lamp glows through the central aperture and selected reflective
    # facets, leaving the perimeter chrome visible with lights switched on.
    angles = sample(0, 2*pi, n(16, 8))[:-1]
    def bulb(r, d):
        return [p(u+r*cos(a), z+r*sin(a), d) for a in angles]
    grid("Optics", [bulb(20, 18), bulb(16, 23), bulb(11, 25)], p.normal, "363B42", True)
    grid("Chrome", [bulb(16, 23), bulb(13, 27), bulb(9, 26)], p.normal, "DDE3E5", True)
    fan("Projector", bulb(9, 26), p.normal, center=p(u, z, 29))
    for x in (-.75, -.44, .35, .63):
        grid("Projector", [[point(x+dx, y, 2.4) for dx in (0, .066)]
                           for y in (-.49, .34)], p.normal)
    if not LOW:
        line("Chrome", [p(u+du, z+dv, 28) for du, dv in
                        [(-23, -height*.92), (-16, -23), (-9, -14), (8, -13)]],
             3.2, "DAE0E3", steps=4)


def headlight(p):
    # Horizontal sections preserve the little reverse notch at the fender,
    # which a single convex hull or oval lens would fill in.
    shape = [(562, 486, 510), (566, 457, 550), (579, 408, 605),
             (590, 373, 655), (606, 391, 748), (625, 415, 828),
             (650, 447, 921), (667, 468, 953), (691, 499, 974),
             (737, 554, 1006), (770, 636, 1027), (780, 679, 1023),
             (787, 708, 970), (794, 741, 951), (808, 810, 960),
             (831, 909, 974), (841, 965, 978)]
    p.band("Optics", shape, 8, "0E1218", across=True, wall=14, edge=3.8, cuts=n(12, 6))
    p.band("Optics", [(448, 594, 615), (601, 581, 729), (710, 610, 747),
                      (896, 657, 770), (966, 706, 763)], 12, "101217")
    # Bright hooked inner eyebrow, descending into a stub at the point.
    p.brightwork([(508, 576, 484, 571), (466, 589, 438, 580),
                  (426, 603, 394, 597), (465, 637, 435, 635),
                  (521, 681, 499, 685), (586, 735, 568, 739),
                  (675, 765, 659, 775), (789, 788, 772, 796),
                  (926, 813, 917, 817)], 19, steps=n(3, 1))
    p.brightwork([(654, 648, 664, 654), (700, 609, 701, 623),
                  (756, 622, 760, 635), (852, 646, 857, 657),
                  (912, 662, 919, 673), (949, 687, 943, 692), (978, 735, 974, 735)], 22,
                 steps=n(2, 1))
    reflector(p, 805, 708, 121, 64, 21, n(28, 12))
    reflector(p, 625, 674, 73, 36, 23, n(18, 10))
    p.prisms([(487, 609, 611, -4), (522, 577, 617, -14), (592, 587, 627, 0),
              (654, 603, 643, -8), (686, 616, 625, -4)], 19, 591)
    if not LOW:
        p.seam([(583, 745), (683, 781), (789, 799), (965, 836)], 14, 1.7, "787F85", "Optics")
    p.band("Lens", shape, 32, across=True, wall=23, cuts=n(15, 7))


def build(s):
    panel = Fascia(s, False)
    grille(panel)
    headlight(panel)
