"""Deep vertical dual-projector Galactic Starlight Headlights matching real V800 photos."""
from math import cos, pi, sin
from mathutils import Vector

from . import geometry as g
from . import body as b
from .optics import crystal
from .geometry import lod, mix, sequence, rounded, line, tube, patch, join_rings, piano, chrome, led, smoke, alloy_dark


def _front_p(w_abs):
    lo, hi = -170.0, 120.0
    for _ in range(20):
        m = (lo + hi) * 0.5
        if b.section(m, 5.0)[1] < w_abs:
            lo = m
        else:
            hi = m
    return (lo + hi) * 0.5


def headlamp(s):
    g.group = "06  /  Galactic Starlight Headlights"

    # ---- 1. Sweeping upper horizontal brow wrapping around fender corner (h = 205..221) ----
    p_in = _front_p(109.0)
    p_corner = _front_p(172.0)
    p_side_end = 112.0
    ps_h = sorted(set(sequence(p_in, p_corner, lod(9, 6, 4)) + sequence(p_corner, p_side_end, lod(7, 4, 3))))

    def brow_pt(p, t, d=0.0):
        h_mid = mix(212.5, 224.0, (max(0.0, p - p_in) / (p_side_end - p_in)) ** 1.3)
        half_h = mix(8.8, 4.4, max(0.0, (p - p_corner) / (p_side_end - p_corner)) ** 1.05)
        return b.side(p, h_mid + (2 * t - 1) * half_h, s, d)

    patch("Headlamp brow housing", piano, ps_h, sequence(0, 1, 2), lambda p, t: brow_pt(p, t, 0.72), s < 0)
    # Crisp chrome upper rim above LED brow
    line("Headlamp brow chrome rim", chrome, lod(16, 10, 6),
         lambda u: brow_pt(mix(p_in + 2.0, p_side_end - 4.0, u), 0.96, 1.55),
         lod(0.85, 1.0, 1.2), 4)
    # Glowing crisp horizontal crystal LED blade
    line("DRL horizontal brow blade", led, lod(18, 11, 7),
         lambda u: brow_pt(mix(p_in + 3.0, p_side_end - 8.0, u), 0.56, 1.78),
         lod(1.75, 2.05, 2.45), lod(6, 4, 3))
    if not g.GAME:
        patch("Curved polycarbonate brow", crystal, ps_h, sequence(0, 1, 4),
              lambda p, t: brow_pt(p, t, 2.25 + 0.5 * sin(pi * t)), s < 0)

    # ---- 2. Deep monumental vertical dual-projector optical tower (w = 136..170, h = 104..214) ----
    p_v_in = _front_p(136.0)
    p_v_out = _front_p(170.5)
    hs_v = sequence(104.0, 214.0, lod(14, 9, 5))
    ps_v = sequence(p_v_in, p_v_out, lod(6, 4, 2))

    def vert_pt(p, h, d=0.0):
        frac = (h - 104.0) / (214.0 - 104.0)
        return b.side(p + (1.0 - frac) * 3.0, h, s, d)

    # Deep gloss-black optical cavity
    patch("Headlamp tower housing", piano, ps_v, hs_v, lambda p, h: vert_pt(p, h, 0.78), s < 0)
    patch("Headlamp tower bed", smoke, sequence(p_v_in + 2.5, p_v_out - 2.5, 2), sequence(107.0, 211.0, 6),
          lambda p, h: vert_pt(p, h, 1.10), s < 0)

    # Gleaming outer & lower metallic chrome L-bezel wrapping the vertical tower (Photos 1 & 3!)
    bezel_path = [
        vert_pt(p_v_out, 213.0, 1.72),
        vert_pt(p_v_out, 105.0, 1.72),
        vert_pt(mix(p_v_in, p_v_out, 0.12), 104.5, 1.72),
        vert_pt(p_v_in, 114.0, 1.72),
    ]
    tube("Headlamp chrome L-bezel", chrome, bezel_path, lod(1.45, 1.70, 2.0), lod(6, 4, 3))

    # Stacked dual recessed crystal projector cups (upper rounded-square + lower taller twin-lens module)
    p_mid = mix(p_v_in, p_v_out, 0.46)
    for h_lo, h_hi, half_p in [(164.0, 196.0, 11.5), (118.0, 156.0, 11.5)]:
        corners = [
            (p_mid - half_p, h_lo), (p_mid + half_p, h_lo),
            (p_mid + half_p, h_hi), (p_mid - half_p, h_hi),
        ]
        cup_pts = rounded(corners, 0.25, lod(4, 2, 1))
        join_rings("Projector silver cup", alloy_dark, [
            [vert_pt(pp, hh, 1.12) for pp, hh in cup_pts],
            [vert_pt(mix(p_mid, pp, 0.90), mix((h_lo + h_hi) * 0.5, hh, 0.90), 1.65) for pp, hh in cup_pts],
        ], s < 0, True)
        tube("Projector chrome rim", chrome, [vert_pt(pp, hh, 1.72) for pp, hh in cup_pts], lod(0.68, 0.85, 1.0), 4, True)
        # Inner dark projector lens disc
        hc = (h_lo + h_hi) * 0.5
        disc_loop = [vert_pt(p_mid + 6.5 * cos(a), hc + 6.5 * sin(a), 1.55)
                     for a in sequence(0, 2 * pi, lod(14, 8, 6))[:-1]]
        g.mesh("Projector optical lens", piano, disc_loop,
               [tuple(range(len(disc_loop))) if s < 0 else tuple(reversed(range(len(disc_loop))))], False)
        # Bright crisp LED signature inside cup
        line("Projector DRL element", led, 6,
             lambda u: vert_pt(mix(p_mid - 7.5, p_mid + 7.5, u), h_hi - 3.5, 1.88),
             lod(1.05, 1.25, 1.55), 4)

    # Lower bright white LED L-hook accent at bottom of optical tower
    tube("Headlamp lower LED hook", led, [
        vert_pt(p_v_out - 2.5, 128.0, 1.92),
        vert_pt(p_v_out - 2.5, 108.5, 1.92),
        vert_pt(p_v_in + 4.0, 108.5, 1.92),
    ], lod(1.45, 1.70, 2.05), lod(5, 4, 3))

    # Clear curved outer polycarbonate lens cover (studio only)
    if not g.GAME:
        patch("Curved polycarbonate column", crystal, ps_v, hs_v,
              lambda p, h: vert_pt(p, h, 2.42), s < 0)

    return [], []
