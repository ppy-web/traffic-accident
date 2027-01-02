"""Geometry-only stroke badges, display plates & tailgate shut lines for Maextro V800.

All glyphs are pure polygons — zero external font/texture dependencies and zero
extra draw calls after the game mesh bake.
"""
from mathutils import Vector
from . import geometry as g
from . import body as b
from .geometry import lod, mix, sequence, path, tube, block, mesh, P, piano, chrome, brushed, white, inset, plate

# Stroke coordinates in a 10-unit tall box (width, [strokes])
LETTERS = {
    "M": (10.5, [[(0.8, 0), (1.1, 9.6), (1.9, 9.6), (5.25, 2.2), (8.6, 9.6), (9.4, 9.6), (9.7, 0)]]),
    "A": (9.4, [[(0.6, 0), (4.7, 9.6), (8.8, 0)], [(2.2, 3.2), (7.2, 3.2)]]),
    "E": (7.8, [[(7.0, 9.4), (1.2, 9.4), (1.2, 0.4), (7.0, 0.4)], [(1.2, 5.0), (6.0, 5.0)]]),
    "X": (8.6, [[(0.8, 9.5), (7.8, 0.3)], [(0.8, 0.3), (7.8, 9.5)]]),
    "T": (8.2, [[(0.4, 9.4), (7.8, 9.4)], [(4.1, 9.4), (4.1, 0.2)]]),
    "R": (8.6, [[(1.2, 0.2), (1.2, 9.4), (6.0, 9.4), (7.4, 8.2), (7.4, 6.2), (6.0, 5.0), (1.2, 5.0)],
                [(4.6, 5.0), (7.6, 0.2)]]),
    "O": (9.4, [[(4.7, 9.5), (7.4, 8.6), (8.6, 6.6), (8.6, 3.2), (7.4, 1.2), (4.7, 0.3),
                 (2.0, 1.2), (0.8, 3.2), (0.8, 6.6), (2.0, 8.6), (4.7, 9.5)]]),
    "V": (8.8, [[(0.6, 9.6), (4.4, 0.2), (8.2, 9.6)]]),
    "8": (8.4, [[(4.2, 5.1), (1.8, 6.0), (1.4, 7.6), (2.2, 9.0), (4.2, 9.5), (6.2, 9.0), (7.0, 7.6), (6.6, 6.0), (4.2, 5.1)],
                [(4.2, 5.1), (1.4, 4.0), (1.0, 2.2), (2.2, 0.8), (4.2, 0.3), (6.2, 0.8), (7.4, 2.2), (7.0, 4.0), (4.2, 5.1)]]),
    "0": (8.4, [[(4.2, 9.5), (6.6, 8.6), (7.5, 6.6), (7.5, 3.2), (6.6, 1.2), (4.2, 0.3),
                 (1.8, 1.2), (0.9, 3.2), (0.9, 6.6), (1.8, 8.6), (4.2, 9.5)]]),
    "尊": (10.0, [[(2.5, 9.6), (3.8, 8.1)], [(7.5, 9.6), (6.2, 8.1)], [(0.8, 7.9), (9.2, 7.9)],
                 [(1.8, 6.4), (8.2, 6.4), (8.2, 3.6), (1.8, 3.6), (1.8, 6.4)],
                 [(3.8, 7.9), (3.8, 4.8)], [(6.2, 7.9), (6.2, 4.8)],
                 [(1.8, 4.8), (8.2, 4.8)], [(0.6, 2.3), (9.4, 2.3)], [(7.0, 3.3), (7.0, 0.4), (5.5, 0.6)],
                 [(2.8, 1.9), (3.9, 0.8)]]),
    "界": (10.0, [[(1.8, 9.4), (8.2, 9.4), (8.2, 5.4), (1.8, 5.4), (1.8, 9.4)],
                 [(5.0, 9.4), (5.0, 5.4)], [(1.8, 7.4), (8.2, 7.4)],
                 [(4.1, 5.4), (0.7, 2.7)], [(5.9, 5.4), (9.3, 2.7)],
                 [(3.4, 4.0), (3.4, 0.4)], [(6.6, 4.0), (6.6, 0.4)]]),
    "江": (10.0, [[(1.0, 8.2), (2.6, 7.2)], [(0.6, 5.2), (2.4, 4.4)], [(0.9, 1.2), (2.6, 3.4)],
                 [(3.8, 8.2), (9.2, 8.2)], [(6.5, 8.2), (6.5, 1.0)], [(3.4, 1.0), (9.6, 1.0)]]),
    "淮": (10.0, [[(0.9, 8.2), (2.5, 7.2)], [(0.6, 5.2), (2.3, 4.4)], [(0.9, 1.2), (2.4, 3.4)],
                 [(4.8, 9.2), (3.2, 5.6)], [(4.0, 7.0), (4.0, 0.6)], [(6.2, 9.2), (6.9, 7.6)],
                 [(4.0, 7.2), (9.2, 7.2)], [(6.6, 7.2), (6.6, 0.8)],
                 [(4.0, 5.0), (8.8, 5.0)], [(4.0, 2.9), (8.8, 2.9)], [(4.0, 0.8), (9.4, 0.8)]]),
    " ": (4.2, []),
}


def lettering(name, text, mat, point, width, height, space=2.2, weight=1.45):
    total = sum(LETTERS[c][0] for c in text) + space * (len(text) - 1)
    cursor = -total / 2.0
    verts, faces = [], []
    for c in text:
        cw, strokes = LETTERS[c]
        for stroke in strokes:
            linepts = [Vector(v) for v in stroke]
            base = len(verts)
            for j, at in enumerate(linepts):
                v = at - linepts[j - 1] if j else linepts[1] - at
                w = linepts[j + 1] - at if j + 1 < len(linepts) else v
                vn = v.normalized() if v.length > 1e-6 else Vector((1, 0))
                wn = w.normalized() if w.length > 1e-6 else vn
                tangent = (vn + wn).normalized() if (vn + wn).length > 1e-6 else vn
                off = Vector((-tangent.y, tangent.x)) * (weight * 0.5 / max(0.56, abs(tangent.dot(vn))))
                for u in (at - off, at + off):
                    verts.append(point((u.x + cursor) * width / total, (u.y - 5.0) * height / 10.0))
                if j:
                    k = base + 2 * (j - 1)
                    faces.append((k, k + 2, k + 3, k + 1))
        cursor += cw + space
    mesh(name, mat, verts, faces, False)


def _front_header_pt(x_px, y_px, d_out=2.85):
    from .fascia import _front_p
    s = 1.0 if x_px >= 0 else -1.0
    p = _front_p(abs(x_px))
    return b.side(p, y_px, s, d_out)


def _rear_plate_pt(x_px, y_px, d_out=0.0):
    base = b.side(1295.0, y_px, 1.0, 0.0)
    return Vector((x_px * g.SY, base.y - d_out * g.SY, y_px * g.SZ))


def build():
    g.group = "08  /  Badging and registration"

    # 1. Front license plate (GAME exports UV-mapped Plate; studio keeps display lettering)
    fp_h = 102.0
    fp_base = b.side(-170.0, fp_h, 1.0, 0.0)
    fp_u = (g.MID - fp_base.y / g.SX) - 1.2
    block("Front plate rim", chrome, (fp_u - 1.2, 0.0, fp_h), (2.8, 102.0, 26.0), 0.9)
    if g.GAME:
        hw, hh = 49.25, 11.4
        verts = [
            P(fp_u - 2.9, hw, fp_h - hh),
            P(fp_u - 2.9, -hw, fp_h - hh),
            P(fp_u - 2.9, -hw, fp_h + hh),
            P(fp_u - 2.9, hw, fp_h + hh),
        ]
        obj = mesh("Plate  /  front", plate, verts, [(0, 1, 2, 3)], False)
        uv = obj.data.uv_layers.new(name="UVMap")
        for idx, coord in enumerate(((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
            uv.data[idx].uv = coord
    else:
        block("Front plate enamel", piano, (fp_u - 2.3, 0.0, fp_h), (1.1, 98.5, 22.8), 0.4)
        lettering("Front plate  /  MAEXTRO V800", "MAEXTRO V800", white,
                  lambda x, y: P(fp_u - 3.05, -x, fp_h + y), 82.0, 9.0, 1.8, 1.65)

    # 2. Rear license plate (aligned to recessed tailgate dish; moves with tailgate)
    rp_h = 186.0
    rp_base = b.side(1295.0, rp_h, 1.0, 0.0)
    rp_u = (g.MID - rp_base.y / g.SX) + 0.5
    block("Rear plate recess", inset, (rp_u - 0.5, 0.0, rp_h), (2.6, 98.0, 32.0), 1.4)
    block("Rear plate rim", chrome, (rp_u + 1.2, 0.0, rp_h), (2.4, 88.0, 25.0), 0.8)
    if g.GAME:
        hw, hh = 42.3, 11.0
        verts = [
            P(rp_u + 2.8, -hw, rp_h - hh),
            P(rp_u + 2.8, hw, rp_h - hh),
            P(rp_u + 2.8, hw, rp_h + hh),
            P(rp_u + 2.8, -hw, rp_h + hh),
        ]
        obj = mesh("Plate  /  rear", plate, verts, [(0, 1, 2, 3)], False)
        uv = obj.data.uv_layers.new(name="UVMap")
        for idx, coord in enumerate(((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
            uv.data[idx].uv = coord
    else:
        block("Rear plate enamel", piano, (rp_u + 2.2, 0.0, rp_h), (1.0, 84.6, 22.0), 0.4)
        lettering("Rear plate  /  V800", "V800", white,
                  lambda x, y: P(rp_u + 3.0, x, rp_h + y), 44.0, 9.2, 2.2, 1.55)

    # 3. Spaced metallic MAEXTRO lettering across the FRONT brushed-silver header bar (centered & crisp!)
    lettering("Front header  /  MAEXTRO", "MAEXTRO", piano,
              lambda x, y: _front_header_pt(-x, 224.2 + y, 2.65), 114.0, 6.4, 8.8, 1.65)

    # 4. Spaced metallic MAEXTRO lettering across the rear brushed champagne bar (Photo 2)
    lettering("Rear bar  /  MAEXTRO", "MAEXTRO", piano,
              lambda x, y: _rear_plate_pt(x, 234.5 + y, 2.68), 114.0, 7.0, 8.0, 1.55)

    # 5. Lower-left 江淮 & lower-right 尊界 V800 chrome tailgate badges (crisp spacing from taillights!)
    lettering("Left badge  /  江淮", "江淮", chrome,
              lambda x, y: _rear_plate_pt(-110.0 + x, 146.0 + y, 1.85), 27.0, 9.8, 2.4, 1.52)
    lettering("Right badge  /  尊界 V800", "尊界 V800", chrome,
              lambda x, y: _rear_plate_pt(100.0 + x, 146.0 + y, 1.85), 48.0, 9.0, 2.0, 1.48)

    # 5. Clean rear tailgate shut lines
    for s in (-1, 1):
        pts = [b.side(1152.0, h, s, 0.28) for h in sequence(122.0, 220.0, lod(10, 6, 4))]
        tube("Tailgate vertical shut line", inset, pts, lod(0.38, 0.48, 0.58), lod(5, 4, 3))
    bottom_pts = [b.side(p, 118.0, s, 0.28) for s in (-1, 1) for p in sequence(1154.0, 1295.0, lod(8, 5, 3))]
    tube("Tailgate lower shut line", inset, bottom_pts[:len(bottom_pts)//2], lod(0.38, 0.48, 0.58), 4)
    tube("Tailgate lower shut line R", inset, bottom_pts[len(bottom_pts)//2:], lod(0.38, 0.48, 0.58), 4)
