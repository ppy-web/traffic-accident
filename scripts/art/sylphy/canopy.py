"""Continuous roof, swept screens, A/C pillars and recessed side glass."""
from .mesh import V, n, LOW, BLACK, DARK, grid, strip, line, interp, fade, sample
from .body import COWL, SHELF, belt, width, deck

ROOF = [(1050, 948), (COWL, 1007), (1410, 1118), (1610, 1225), (1810, 1328),
        (2010, 1413), (2170, 1466), (2350, 1490), (2540, 1503), (2770, 1500),
        (2990, 1482), (3160, 1452), (3360, 1388), (3610, 1258), (SHELF, 1089),
        (4090, 1020)]
FRONT, BACK = 2010, 3200
A, C = 1320, 3600


def edge(y):
    drop = 23+48*fade(COWL, 1930, y)-23*fade(3410, SHELF, y)
    return max(belt(y), interp(ROOF, y)-drop)


def flank(s, y, z, off=0):
    dz = max(0, z-belt(y))
    w = width(y, belt(y)) - dz*(.276 + .000172*dz)
    return V((s*(w+off), y, z))


def top(s, y, t, off=0):
    if y in (COWL, SHELF):
        return deck(s, y, t)+V((0, 0, off))
    z = interp(ROOF, y)
    k = edge(y)
    f = fade(COWL, 1650, y)*fade(SHELF, 3510, y)
    arc = (1-f)*t**3.6 + f*(.48*t*t+.52*t**13)
    sweep = interp([(COWL, -127), (FRONT, -63), (2470, 0), (BACK, 61), (SHELF, 100)], y)
    return V((flank(s, y, k).x*t, y+sweep*(1-t*t), z-(z-k)*arc+off))


def span(y):
    return interp([(COWL, .878), (1410, .928), (1710, .936), (FRONT, .904),
                   (BACK, .909), (3590, .906), (SHELF, .868)], y)


def glasshouse(s):
    # A single arc under the upper gasket keeps the bright reflection
    # continuous as it passes from the windscreen onto the roof.
    ts = [0, .17, .33, .48, .61, .72, .82, .89, .94, .976, 1]
    if LOW:
        ts = [0, .31, .57, .76, .91, 1]
    for a, b, count in [(COWL, FRONT, n(17, 9)), (FRONT, BACK, n(21, 11)),
                        (BACK, SHELF, n(16, 8))]:
        ys = sample(a, b, count)
        if a == FRONT:
            ys[round((2540-FRONT)*count/(BACK-FRONT))] = 2540
            roof = [0, .18, .35, .55, .68, .8, .87, .91, .95, .974, .99, 1]
            if LOW:
                roof = [0, .33, .62, .82, .92, .978, 1]
            grid("Coachwork", [[top(s, y, t) for t in roof] for y in ys], (0, 0, 1))
            continue
        def pane(y, t, off=0):
            return top(s, y, t*span(y), off)
        grid("Glass", [[pane(y, t) for t in ts] for y in ys], (0, 0, 1))
        grid("Coachwork", [[top(s, y, span(y)+(1-span(y))*t)
                           for t in (0, .37, .72, 1)] for y in ys], (0, 0, 1))
        # Frit bands and swept corners follow the same glass surface.
        for end, sign in [(a, 1), (b, -1)]:
            inset = 57 if end == COWL else 34 if end == SHELF else 23
            grid("Moulding", [[pane(end+sign*k*(inset+58*t**19), t, 2.6)
                               for t in ts] for k in (0, .55, 1)], (0, 0, 1), BLACK)
            line("Moulding", [pane(end, t, 2) for t in ts], 4, DARK, steps=4)
        grid("Moulding", [[pane(y, t, 2.4) for t in (.958, .98, 1)] for y in ys],
             (0, 0, 1), BLACK)
        line("Moulding", [pane(y, 1, 3) for y in ys], 5, DARK, steps=4)
        # The outside shells are culled from inside the car. Wrap the
        # headlining around the actual window openings, including the corners.
        rows = []
        for y in ys:
            lower = opening(y)[1] if A <= y <= C else belt(y)
            rows.append([pane(y, .964, -2), pane(y, .958, -16),
                         flank(s, y, edge(y)-14, -34), flank(s, y, lower-6, -20),
                         flank(s, y, lower-7, -4)])
        colors = ["191A20", "A9A399", "C5BFB3", "A4A197", DARK]
        strip("Trim", rows, (-s, 0, -1), colors)
        # The screen is swept across the roof in plan. Close the open
        # cross-section between its padded pillar and the headlining.
        end = FRONT if b == FRONT else BACK
        z = opening(end)[1]
        corner = [top(s, end, t*.97, -21) for t in (.96, 1)]
        corner += [flank(s, end, z-4, -19), flank(s, end, z, -5)]
        pillar = rows[-1] if end == FRONT else rows[0]
        strip("Trim", [pillar[1:], corner], (0, 1 if end == FRONT else -1, 0), colors[1:])
    ceiling = [0, .28, .56, .78, .9, .96, 1]
    def liner(y, t):
        return top(s, y, t*.97, -21)
    grid("Trim", [[liner(y, t) for t in ceiling] for y in sample(FRONT, BACK, n(14, 7))],
         (0, 0, -1), "B6B1A7")
    for y in (FRONT, BACK):
        strip("Trim", [[top(s, y, t, -1), top(s, y, t*.988, -14), liner(y, t)]
                       for t in ceiling], (0, 1 if y == FRONT else -1, -.5),
              ["101319", "898579", "BCB6AA"])
    grid("Trim", [[liner(y, 1), flank(s, y, opening(y)[1]-4, -19),
                   flank(s, y, opening(y)[1], -5)] for y in sample(FRONT, BACK, n(14, 7))],
         (-s, 0, -1), "A6A199")
    # Roof gutters, with a fine break just above each front and rear door.
    gutter = sample(1860, 3450, n(29, 13))
    line("Moulding", [top(s, y, .935, 1) for y in gutter], 4.3, "34383C", steps=4)
    if not LOW:
        line("Moulding", [top(s, y, .948, 1) for y in gutter], 1.75, DARK, steps=4)
        # Thin resistive traces directly inside the sloped rear glass.
        for y in sample(3330, 3830, 11):
            grid("Trim", [[top(s, y+delta, t*span(y), -1.2) for t in ts]
                          for delta in (-.8, .8)], (0, 0, 1), "554337")


def opening(y):
    lo = belt(y)+9 + interp([(A, 14), (1380, 1), (1660, 0), (3270, 0),
                             (3370, 2), (3410, 9), (3485, 44), (3565, 93), (C, 111)], y)
    hi = edge(y)-23-interp([(A, 0), (1510, 8), (1960, 2), (3210, 3), (3470, 14), (C, 23)], y)
    if y == A or y == C:
        return lo, lo+4
    return lo, max(lo+5, hi)


def side_windows(s):
    # Slant the B-pillar and the divider of the rear quarter glass relative
    # to the side shut lines. Sample the glass between the true frame edges.
    ys = sorted(set(sample(A, C, n(43, 21))+
                    [1344, 1410, 1660, 2460, 3110, 3290, 3360, 3405, 3460, 3565, 3586]))
    for a, b in [(COWL, A), (C, SHELF)]:
        grid("Coachwork", [[flank(s, y, z) for z in sample(belt(y), edge(y), n(4, 2))]
                           for y in sample(a, b, n(9, 5))], (s, 0, 0))
    rows = []
    for y in ys:
        lo, hi = opening(y)
        grid_z = sample(lo, hi, n(5, 3))
        rows.append([flank(s, y, z, -6) for z in grid_z])
    grid("Glass", rows, (s, 0, 0))
    for idx in (0, 1):
        def edge_row(y):
            end = edge(y) if idx else belt(y)
            z = opening(y)[idx]
            return [flank(s, y, end), flank(s, y, z), flank(s, y, z, -7)]
        grid("Coachwork", [edge_row(y)[:2] for y in ys], (s, 0, 0))
        grid("Moulding", [edge_row(y)[1:] for y in ys],
             (0, 0, -1 if idx else 1), BLACK)
        dz = -1 if idx else 1
        strip("Moulding", [[flank(s, y, opening(y)[idx]+dz*d, off) for d, off in
                           [(-4, 2), (4, 5), (13, 1), (22, -2)]] for y in ys],
              (s, 0, 0), [BLACK, "282A2E", DARK, BLACK])
        if not idx:
            strip("Chrome", [[flank(s, y, opening(y)[0]+d, off) for d, off in
                             [(-6, 2), (-3, 6), (5, 7), (8, 5)]] for y in ys],
                  (s, 0, 0), ["585E65", "FFFFFF", "C0C5C8", "686C70"])
        else:
            line("Moulding", [flank(s, y, opening(y)[1]+12, 1) for y in ys],
                 1.65, "47494C", steps=3)
    for a, b, slant in [(A, 1496, 10), (2370, 2515, 64), (3285, 3377, -116), (3566, C, 0)]:
        def frame(y, t, off):
            y += slant*t
            lo, hi = opening(y)
            return flank(s, y, lo+(hi-lo)*t, off)
        ts = sample(0, 1, n(9, 4))
        strip("Moulding", [[frame(a+(b-a)*k, t, d) for k, d in
                            [(0, -2), (.05, 2), (.17, 4), (.83, 4), (.96, 1), (1, -3)]]
                           for t in ts], (s, 0, 0), [BLACK, "343940", DARK, DARK, "393D40", BLACK])
        grid("Trim", [[frame(a, t, -9), frame(b, t, -9)] for t in ts], (-s, 0, 0), DARK)
        if a != A and b != C:
            line("Moulding", [frame(b-10, t, 5) for t in ts], 3.3, BLACK, steps=4)
        if a == 2370:
            line("Moulding", [frame(2445, t, 5) for t in ts], 4.5, BLACK, steps=4)
            line("Moulding", [frame(2436, t, 4.5) for t in ts], 1.8, "636566", steps=3)
            line("Moulding", [flank(s, 2509, z, 2) for z in
                              sample(opening(2509)[1], edge(2509), 4)], 2.2, DARK, steps=3)
    # Window ledge and the inside of the door close off the void above the
    # sill. In the cockpit this also hides the cut ends of the mirror stalks.
    strip("Trim", [[flank(s, y, opening(y)[0], -6), flank(s, y, belt(y)+4, -43),
                    flank(s, y, belt(y)-15, -69), V((s*729, y, 846))]
                   for y in ys], (-s, 0, .7), ["15171B", "393C40", "303337", DARK])


def build(s):
    glasshouse(s)
    side_windows(s)
