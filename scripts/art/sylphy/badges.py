"""Rolled emblems, chrome model script and plates. All lettering is mesh."""
from math import cos, sin, pi

from .body import bumper
from .mesh import (V, BLACK, DARK, LOW, GAME, n, grid, fan, quad, box,
                   strip, sample)

# Compact strokes read from upper left, on a nine unit cap height.
GLYPHS = {
    "N": (8, ["09008980"]), "I": (2, ["1019"]),
    "S": (8, ["80100103147586887909"]), "A": (9, ["09405099", "2676"]),
    "Y": (9, ["004549", "9045"]), "L": (7, ["000979"]),
    "P": (8, ["09007081847505"]), "H": (8, ["0009", "8089", "0484"]),
    "C": (8, ["801000081989"]),
    "R": (8, ["09007081847505", "4589"]),
    "0": (7, ["01607078190801"]), "1": (6, ["023039", "0969"]),
    "5": (7, ["700004146375786909"]), "6": (7, ["70100108196978756404"]),
    "8": (7, ["0410607174641405081969787564"]), "9": (7, ["096978711001041575"]),
    "/": (5, ["0950"]), " ": (4, []),
    "东": (9, ["0191", "401585", "535939", "2608", "7688"]),
    "风": (9, ["09171080878998", "2176", "61743518"]),
    "日": (9, ["19118189", "1484", "1989"]),
    "产": (9, ["4051", "0191", "2234", "7264", "091494"]),
}


def letters(word, point, normal, width, height, weight, color, part="Chrome"):
    """Miter joined ribbons. No operating-system fonts or raster textures."""
    spacing = 3
    total = sum(GLYPHS[c][0] for c in word)+spacing*(len(word)-1)
    cursor = -total/2
    for char in word:
        size, strokes = GLYPHS[char]
        for stroke in strokes:
            coords = []
            for x, y in zip(stroke[::2], stroke[1::2]):
                q = V(((cursor+int(x))*width/total, (4.5-int(y))*height/9))
                if not coords or (q-coords[-1]).length > .001:
                    coords.append(q)
            rows = []
            for j, pos in enumerate(coords):
                a = pos-coords[j-1] if j else coords[1]-pos
                b = coords[j+1]-pos if j+1 < len(coords) else a
                tangent = (a.normalized()+b.normalized()).normalized()
                across = V((-tangent.y, tangent.x))*(.5*weight/max(.6, tangent.dot(a.normalized())))
                rows.append([point(*q) for q in (pos-across, pos+across)])
            grid(part, rows, normal, color)
        cursor += size+spacing


def emblem(point, normal, r, part="Chrome", backing=True):
    """The annular frame and curved transverse bar share a local face."""
    angles = sample(0, 2*pi, n(44, 20))[:-1]

    def circle(radius, depth):
        return [point(radius*r*cos(a), radius*r*sin(a), r*depth) for a in angles]
    if backing:
        fan(part, circle(1.01, -.015), normal, "0F1316")
    profile = [(1, -.04), (1, .048), (.967, .092), (.909, .112), (.775, .074), (.74, .012)]
    rings = [circle(*p) for p in profile]
    # Orientation comes from the annular face, including the outer return.
    grid(part, rings, normal, [c for c in ["36393C", "979EAA", "FFFFFF", "A9B0BC",
                                          "EDEEF2", "454A51"] for _ in angles], True)
    section = []
    for u in [-1.098, -1.044, -.84, -.41, 0, .41, .84, 1.044, 1.098]:
        h = (.226 if abs(u) < 1.05 else .18)
        section.append([point(u*r, r*h*k, r*(d-.048*u*u)) for k, d in
                        [(-1, .07), (-.89, .18), (-.1, .204), (.87, .18), (1, .091)]])
    strip(part, section, normal, ["3B434B", "F1F1F1", "B3BAC3", "FFFFFF", "626B75"])
    if not LOW:
        letters("NISSAN", lambda x, z: point(x, z, r*(.223-.048*(x/r)**2)),
                normal, r*1.73, r*.248, r*.065, "111418",
                "Intake" if part == "Chrome" else part)


def script():
    for s, word, width in [(1, "SYLPHY", 224), (-1, "东风日产", 146)]:
        normal = (s*.25, 1, 0)
        def mapping(x, z, d=9):
            return bumper(s, True, 523-s*x, 965+z, d)
        if not LOW:
            letters(word, lambda x, z: mapping(x, z-2, 6), normal, width, 23, 5.7, "202329")
        letters(word, mapping, normal, width, 22, 5.2, "C4CAD1")
    # Small dark enamel Classic plaque below the chrome script.
    def tab(x, z, d=11):
        return bumper(1, True, 474-x, 938+z, d)
    grid("Chrome", [[tab(x, z, 6) for z in (-9, 9)] for x in (-63, 0, 63)], (0, 1, 0), "2D3033")
    if not LOW:
        letters("CLASSIC", tab, (0, 1, 0), 105, 10, 2, "D0D4D6")


def plates():
    for sign, y, z in [(-1, -18, 382), (1, 4551, 730)]:
        normal = (0, sign, 0)
        box("Moulding", (0, y-sign*10, z), (452, 20, 151), DARK, n(7, 0))
        if GAME:
            quad("Plate", [(sign*x, y+sign*2, z+h) for x, h in
                           [(220, 70), (-220, 70), (-220, -70), (220, -70)]], normal=normal)
        else:
            # A studio show plate. Gameplay binds an animated canvas instead.
            box("Moulding", (0, y+sign*2, z), (443, 4, 141), "F0F0F0", 2)
            for word, h, w, height, weight in [("SYLPHY", 13, 314, 41, 8), ("CLASSIC", -30, 136, 14, 3)]:
                letters(word, lambda x, dz: V((-sign*x, y+sign*5, z+h+dz)),
                        normal, w, height, weight, "171D26", "Moulding")


def build():
    for back, z, r, d in [(False, 612, 60, 29), (True, 960, 46, 7)]:
        def point(x, dz, depth):
            sign = -1 if back else 1
            return bumper(sign if x >= 0 else -sign, back, abs(x), z+dz, d+depth)
        emblem(point, (0, 1 if back else -1, 0), r, backing=not back)
    script()
    plates()
