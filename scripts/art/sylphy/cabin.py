"""Visible interior and live instruments. Keep the sedan controller pivots."""
from math import copysign, cos, sin, pi
from .badges import emblem
from .mesh import STEERING, V, n, grid, fan, box, line, patch, quad, sample, BLACK, DARK, LOW


def front_seat(s):
    # The squab and the backrest use the same cross-section: dark outer
    # bolster, recessed piping, then a flatter woven centre pad.
    center = 370*s
    profile = [(0, .58, "35373B"), (.41, .59, "393B3E"), (.59, .66, "34373A"),
               (.64, .57, "13161A"), (.71, .87, "323438"), (.83, 1, "313337"),
               (.94, .88, "27292D"), (1, .43, "232428"), (.97, -.21, "25272C"),
               (.87, -.44, "22242A"), (0, -.58, "1B1E23")]
    if LOW:
        profile = [profile[i] for i in (0, 3, 5, 7, 9, 10)]
    profile += [(-u, v, c) for u, v, c in profile[-2:0:-1]]
    seat = [(2183, 453, 190, 30), (2203, 453, 232, 79), (2240, 453, 254, 104),
            (2350, 451, 257, 108), (2545, 445, 252, 93), (2683, 436, 226, 66)]
    back = [(2634, 472, 209, 67), (2648, 559, 255, 123), (2676, 719, 259, 138),
            (2716, 884, 245, 134), (2755, 1043, 231, 115), (2762, 1104, 208, 86),
            (2765, 1128, 161, 55)]
    for upright, section in [(False, seat), (True, back)]:
        rings = []
        for y, z, w, depth in section:
            rings.append([V((center+w*u, y-v*depth, z)) if upright
                          else V((center+w*u, y, z+v*depth)) for u, v, _ in profile])
        grid("Trim", rings, None, [c for _, _, c in profile]*len(rings), True)
        fan("Trim", rings[0], (0, 0, -1) if upright else (0, -1, 0), "272B30")
        fan("Trim", rings[-1], (0, 0, 1) if upright else (0, 1, 0), "313339")
    for dx in (-68, 68):
        line("Trim", [(center+dx, 2745, z) for z in (1110, 1189)], 6, "8D9398", steps=n(8, 4))
    # The head restraint leans forward from its pair of chrome posts.
    outline = [(-1, .42), (-.91, .79), (-.65, .96), (0, 1), (.65, .96), (.91, .79),
               (1, .42), (.99, -.5), (.78, -.91), (0, -1), (-.78, -.91), (-.99, -.5)]
    head = [[(center+w*u, y-v*h, z) for u, v in outline] for y, z, w, h in
            [(2751, 1161, 109, 54), (2746, 1178, 137, 77), (2732, 1229, 145, 93),
             (2721, 1304, 136, 85), (2718, 1339, 111, 58), (2718, 1347, 79, 36)]]
    grid("Trim", head, None, "26282B", True)
    fan("Trim", head[0], (0, 0, -1), DARK)
    fan("Trim", head[-1], (0, 0, 1), "2C2E31")
    if not LOW:
        for i in (1, 5):
            line("Trim", [row[i] for row in head], 1.1, "626363", steps=3)
        box("Trim", (s*132, 2562, 561), (37, 59, 84), "18191B", 12)
        box("Trim", (s*132, 2562, 603), (24, 43, 6), "A81C23")


def door_card(s):
    # Broad charcoal insert under the sill, padded elbow rest and a
    # recessed chrome pull. The lower pocket sits clear of the seat.
    normal = (-s, 0, 0)
    grid("Trim", [[V((x*s, y, z)) for x, z in
                  [(753, 366), (728, 481), (724, 678), (744, 768),
                   (738, 853), (731, 883), (732, 911)]]
                 for y in (1320, 2415, 3460)], normal, "23262B")
    box("Trim", (s*714, 2168, 674), (96, 510, 64), "292B30", n(26, 0))
    grid("Trim", [[(s*727, y, z) for z in (lo, hi)] for y, lo, hi in
                  [(1547, 826, 906), (1784, 829, 901), (2077, 835, 890), (2131, 837, 847)]],
         normal, "13151A")
    def bezel(k, depth):
        return [V((s*(717+depth), 1848+k*u, 841+k*v)) for u, v in
                [(-95, 34), (-76, 42), (-28, 44), (42, 41), (89, 28), (106, 4),
                 (98, -14), (68, -28), (-20, -42), (-52, -40), (-81, -17), (-96, 17)]]
    grid("Trim", [bezel(1.08, 7), bezel(1, -2), bezel(.8, -1), bezel(.75, 7)],
         normal, "A6ABB0", True)
    fan("Trim", bezel(.75, 7), normal, "101319")
    line("Trim", [(s*716, y, z) for y, z in [(1785, 859), (1804, 834), (1830, 830), (1904, 833)]],
         7, "979D9F", steps=n(6, 3))
    if not LOW:
        box("Trim", (s*695, 2012, 707), (61, 165, 14), "15181B", 5)
        for y in (1967, 2010, 2053):
            box("Trim", (s*694, y, 715), (39, 24, 8), "545659")
        line("Trim", [(s*722, y, z) for y, z in [(2412, 406), (2412, 667), (2452, 910)]],
             4, BLACK, steps=4)


def console():
    box("Trim", (0, 2197, 510), (257, 1020, 214), "24272B", n(42, 0))
    box("Trim", (0, 2004, 628), (203, 348, 26), "4D5256", n(12, 0))
    box("Trim", (0, 2004, 642), (144, 264, 14), BLACK, n(6, 0))
    box("Trim", (-11, 2004, 650), (42, 204, 5), "686D72")
    line("Trim", [(-11, 1979, 650), (-11, 2003, 736)], 16, "8B9196", steps=n(9, 4))
    box("Trim", (-11, 2007, 748), (63, 88, 95), "232529", n(31, 16))
    box("Trim", (0, 2480, 635), (206, 373, 71), "202427", n(30, 0))
    if not LOW:
        for s in (-1, 1):
            line("Trim", [(s*x, y, z) for x, y, z in
                          [(130, 1730, 670), (110, 1820, 641), (106, 2120, 637), (95, 2178, 619)]],
                 7, "A7AAAC", steps=5)
        line("Trim", [(98, 2278, 576), (106, 2214, 623), (109, 2072, 681)],
             16, "191B1E", steps=7)
        for y in range(1933, 2100, 39):
            box("Trim", (42, y, 651), (8, 9, 2), "ADB3B6" if y != 2050 else "D55A32")


def seats():
    box("Trim", (0, 2530, 320), (1520, 2420, 144), DARK)
    for s in (-1, 1):
        door_card(s)
        front_seat(s)
        box("Trim", (s*424, 3535, 1087), (280, 130, 148), "232930", n(46, 20))
    box("Trim", (0, 3316, 502), (1340, 515, 173), "242930", n(70, 0))
    box("Trim", (0, 3592, 773), (1310, 211, 486), "282E34", n(72, 20))
    box("Trim", (0, 3750, 1027), (1300, 344, 60), "21272E", n(22, 0))
    console()


def vent(x, y, z, w, h, skew):
    # Tapered outlets with a bright perimeter, vanes and an adjuster.
    normal = (0, 1, 0)
    def rim(k, d):
        return [V((x+k*(w*u+skew*v), y+d, z+k*h*v)) for u, v in
                [(-.45, -.5), (.45, -.5), (.5, -.39), (.5, .38),
                 (.46, .5), (-.46, .5), (-.5, .38), (-.5, -.39)]]
    grid("Trim", [rim(1.11, -4), rim(1.07, 3), rim(1, 3)], normal, "BBBEC2", True)
    fan("Trim", rim(1, 2), normal, BLACK)
    for t in sample(-.32, .32, n(4, 2)):
        box("Trim", (x+skew*t, y+4, z+h*t), (w*.96, 4, 3), "55595C")
    box("Trim", (x, y+9, z), (w*.3, 9, 6), "9C9D9D")


def dash():
    # Contoured crash pad and curved instrument binnacle. Keep the two
    # displays on the original 1024 x 220 live canvas.
    rows = []
    for x in sample(-778, 778, n(24, 10)):
        k = (x/778)**2
        rows.append([(x, 1134+123*k, 947-42*k)]+[(x, y-48*k, z-35*k) for y, z in
                     [(1324, 979), (1511, 972), (1592, 960),
                      (1656, 922), (1676, 868), (1683, 801), (1672, 760),
                      (1614, 702), (1580, 571), (1415, 521)]])
    grid("Trim", rows, (0, 1, .3), "292C31")
    for s in (-1, 1):
        line("Trim", [(s*x, 1682-48*(x/778)**2, 779-35*(x/778)**2)
                      for x in sample(148, 747, n(18, 8))], 5, "B6B7B7", steps=n(6, 3))
        vent(s*640, 1666, 844, 123, 64, -s*18)
        # Header trim and sun visors tuck behind the front screen seal.
        box("Trim", (s*351, 2163, 1369), (367, 186, 28), "A4A19C", n(12, 0))
    arch = sample(-.14, pi+.14, n(36, 16))
    def hood(rx, rz, y):
        def arc(t):
            return copysign(abs(t)**.54, t)
        return [V((365+rx*arc(cos(a)), y, 905+rz*arc(sin(a)))) for a in arch]
    grid("Trim", [hood(185, 82, 1275), hood(212, 151, 1461),
                  hood(228, 175, 1597), hood(227, 174, 1691), hood(218, 164, 1711)],
         (0, 0, 1), "25282F")
    grid("Trim", [hood(218, 164, 1711), hood(205, 151, 1704), hood(201, 144, 1670)],
         (0, 1, 0), "101319")
    fan("Trim", hood(211, 160, 1670), (0, 1, 0), BLACK)
    box("Trim", (0, 1645, 790), (305, 147, 343), "373A3E", n(40, 15))
    for x, z, y, w, h, u0, u1 in [(365, 981, 1688, 349, 122, 0, .61), (0, 821, 1724, 225, 123, .61, 1)]:
        box("Trim", (x, y-4, z), (w+18, 12, h+17), BLACK, n(5, 0))
        quad("Screens", [(x+dx, y+5, z+dz) for dx, dz in
                         [(w/2, h/2), (-w/2, h/2), (-w/2, -h/2), (w/2, -h/2)]], u0, u1)
    for s in (-1, 1):
        vent(s*83, 1719, 927, 111, 52, s*17)
        line("Trim", [(s*x, 1720, z) for x, z in
                      [(140, 956), (151, 942), (145, 877), (138, 777), (119, 655), (91, 548)]],
             7, "8D8F93", steps=n(6, 3))
    box("Trim", (0, 1722, 926), (34, 8, 39), DARK, n(3, 0))
    line("Trim", [(-8, 1727, 921), (0, 1727, 933), (8, 1727, 921)], 1.9, "D33A35", True, 3)
    for x in (-83, 0, 83):
        ring = [V((x+27*cos(a), 1725, 695+27*sin(a))) for a in sample(0, 2*pi, n(20, 10))[:-1]]
        fan("Trim", ring, (0, 1, 0), "22252A")
        line("Trim", ring, 4, "B8C0C4", True, steps=n(5, 3))
        box("Trim", (x-4, 1731, 714), (3, 4, 9), "C8C9C9")


def rearview():
    # Pivot from the header, away from the glass. The housing turns a few
    # degrees towards the driver's seat without crossing the mirror surface.
    line("Trim", [(0, 1946, 1378), (0, 1914, 1370), (0, 1830, 1340), (0, 1835, 1310)],
         9.5, "16191D", steps=n(9, 5))
    box("Trim", (0, 1934, 1367), (55, 48, 22), BLACK, n(9, 0))
    corners = [(x*100+12*cos(a), z*17+12*sin(a))
               for i, (x, z) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1)))
               for a in sample(i*pi/2, (i+1)*pi/2, n(4, 2))]
    def ring(d, w, h):
        return [V((x*w, 1855-.13*x*w+d, 1295+z*h)) for x, z in corners]
    rings = [ring(*p) for p in [(-24, .9, .78), (-12, 1.07, 1.23),
                                (9, 1.072, 1.25), (13, 1.048, 1.18), (11, 1, 1)]]
    fan("Trim", rings[0], (0, -1, 0), DARK)
    grid("Trim", rings, (0, 1, 0), DARK, True)
    k = len(corners)
    patch("Mirror", rings[-1]+[V((0, 1866, 1295))], [(k, i, (i+1)%k) for i in range(k)],
          normal=(0, 1, 0), uv=[(.5-x/224, .5+z/58) for x, z in corners]+[(.5, .5)])


def steering():
    key = "Steering_Wheel"
    c = V(STEERING)
    angles = sample(0, 2*pi, n(56, 28))[:-1]
    def circle(r, depth):
        return [c+V((r*cos(a), depth, r*sin(a))) for a in angles]

    # The grip diameter, fore-aft offset and centre are also used by the
    # driver's articulated hands and steering animation in SedanRig.
    line(key, circle(178, -10), 19, "20242B", True, steps=n(11, 6))
    for s in (-1, 1):
        rows = []
        for x, bottom, top, depth in [(0, -87, 53, 24), (59, -78, 46, 21),
                                      (111, -42, 38, 16), (146, -8, 35, 4), (170, -9, 32, 0)]:
            rows.append([c+V((s*x, depth-k, bottom+(top-bottom)*t))
                         for t, k in [(0, 16), (.12, 0), (.69, -5), (.94, 0), (1, 15)]])
        grid(key, rows, (0, 1, 0), "25292F")
        # Silver thumb rest and black inset, following the three-spoke hub.
        for color, section in [
            ("C1C4C6", [(72, 1, 37), (112, 6, 32), (131, 15, 27)]),
            ("141619", [(68, -54, -5), (81, -46, -4), (115, -11, -2)])]:
            grid(key, [[c+V((s*x, 37-.163*(x-70), z)) for z in (lo, hi)]
                       for x, lo, hi in section], (0, 1, 0), color)
        box("Trim", c+V((s*146, -78, 6)), (139, 28, 28), DARK, n(12, 0))
    grid(key, [[c+V((width*t, y-13*t*t, z)) for t in sample(-1, 1, n(6, 4))]
               for z, width, y in [(-58, 67, 31), (-81, 47, 25), (-110, 30, 17),
                                    (-141, 28, 13), (-172, 39, 6)]], (0, 1, 0), "23262A")
    grid(key, [circle(71, 3), circle(69, 34), circle(61, 41), circle(40, 44)],
         (0, 1, 0), "24282B", True)
    fan(key, circle(40, 44), (0, 1, 0), "282B2D")
    emblem(lambda x, z, d: c+V((-x, 46+d, z)), (0, 1, 0), 26, key, False)


def build():
    seats()
    dash()
    rearview()
    steering()
