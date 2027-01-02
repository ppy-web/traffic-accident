"""Deep vertical 3-lens Galactic Starlight Headlights with starry dot matrix matching official V800 photos."""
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

    # ---- 1. Flush sweeping upper horizontal brow wrapping gently around fender corner (h = 206..222) ----
    p_in = _front_p(108.0)
    p_corner = _front_p(171.0)
    p_side_end = 94.0
    ps_h = sorted(set(sequence(p_in, p_corner, lod(9, 6, 4)) + sequence(p_corner, p_side_end, lod(6, 4, 3))))

    def brow_pt(p, t, d=0.0):
        frac = max(0.0, (p - p_in) / (p_side_end - p_in))
        h_mid = mix(214.0, 223.0, frac ** 1.25)
        half_h = mix(8.2, 4.2, max(0.0, (p - p_corner) / (p_side_end - p_corner)) ** 1.05)
        return b.side(p, h_mid + (2 * t - 1) * half_h, s, d)

    patch("Headlamp brow housing", piano, ps_h, sequence(0, 1, 2), lambda p, t: brow_pt(p, t, 0.55), s < 0)
    # Refined chrome upper trim line merging seamlessly into front MAEXTRO header bar
    line("Headlamp brow chrome rim", chrome, lod(16, 10, 6),
         lambda u: brow_pt(mix(p_in + 1.0, p_side_end - 3.0, u), 0.96, 1.38),
         lod(0.75, 0.90, 1.1), 4)
    # Glowing crisp horizontal crystal DRL blade
    line("DRL horizontal brow blade", led, lod(18, 11, 7),
         lambda u: brow_pt(mix(p_in + 2.0, p_side_end - 6.0, u), 0.54, 1.65),
         lod(1.85, 2.10, 2.45), lod(6, 4, 3))
    if not g.GAME:
        patch("Curved polycarbonate brow", crystal, ps_h, sequence(0, 1, 4),
              lambda p, t: brow_pt(p, t, 2.10 + 0.45 * sin(pi * t)), s < 0)

    # ---- 2. Deep monumental vertical 3-lens optical tower (w = 132..172, h = 104..215) ----
    p_v_in = _front_p(132.0)
    p_v_out = _front_p(171.5)
    hs_v = sequence(104.0, 215.0, lod(14, 9, 5))
    ps_v = sequence(p_v_in, p_v_out, lod(6, 4, 2))

    def vert_pt(p, h, d=0.0):
        frac = (h - 104.0) / (215.0 - 104.0)
        return b.side(p + (1.0 - frac) * 2.5, h, s, d)

    # Deep gloss-black optical cavity & smoked metallic reflector bed
    patch("Headlamp tower housing", piano, ps_v, hs_v, lambda p, h: vert_pt(p, h, 0.68), s < 0)
    patch("Headlamp tower bed", smoke, sequence(p_v_in + 2.5, p_v_out - 2.5, 2), sequence(107.0, 212.0, 6),
          lambda p, h: vert_pt(p, h, 1.05), s < 0)

    # Sleek contour-hugging chrome L-bezel (follows curved surface smoothly with zero bulky overhang)
    line("Headlamp bezel outer", chrome, lod(12, 8, 5),
         lambda u: vert_pt(p_v_out, mix(106.0, 213.0, u), 1.52), lod(1.05, 1.25, 1.5), 4)
    line("Headlamp bezel bottom", chrome, lod(6, 4, 3),
         lambda u: vert_pt(mix(p_v_in + 1.5, p_v_out, u), 105.5, 1.52), lod(1.05, 1.25, 1.5), 4)
    line("Headlamp bezel inner", chrome, lod(10, 6, 4),
         lambda u: vert_pt(p_v_in + 1.0, mix(107.0, 206.0, u), 1.38), lod(0.82, 0.95, 1.15), 4)

    # ---- 3. Official 3-lens layout (HUAWEI XPIXEL top square + lower vertical twin-lens capsule!) ----
    p_mid = mix(p_v_in, p_v_out, 0.44)

    def projector_module(h_lo, h_hi, half_p, lens_centers):
        corners = [
            (p_mid - half_p, h_lo), (p_mid + half_p, h_lo),
            (p_mid + half_p, h_hi), (p_mid - half_p, h_hi),
        ]
        cup_pts = rounded(corners, 0.26, lod(4, 2, 1))
        join_rings("Projector silver cup", alloy_dark, [
            [vert_pt(pp, hh, 1.08) for pp, hh in cup_pts],
            [vert_pt(mix(p_mid, pp, 0.88), mix((h_lo + h_hi) * 0.5, hh, 0.90), 1.58) for pp, hh in cup_pts],
        ], s < 0, True)
        tube("Projector chrome rim", chrome, [vert_pt(pp, hh, 1.66) for pp, hh in cup_pts], lod(0.62, 0.78, 0.95), 4, True)
        for hc, r_lens, is_sq in lens_centers:
            # Dark optical bezel around each projector
            if is_sq:
                l_pts = rounded([
                    (p_mid - r_lens, hc - r_lens * 0.82), (p_mid + r_lens, hc - r_lens * 0.82),
                    (p_mid + r_lens, hc + r_lens * 0.82), (p_mid - r_lens, hc + r_lens * 0.82),
                ], 0.24, lod(3, 2, 1))
            else:
                l_pts = [(p_mid + r_lens * cos(a), hc + r_lens * sin(a))
                         for a in sequence(0, 2 * pi, lod(14, 8, 6))[:-1]]
            disc_loop = [vert_pt(pp, hh, 1.55) for pp, hh in l_pts]
            g.mesh("Projector optical lens", piano, disc_loop,
                   [tuple(range(len(disc_loop))) if s < 0 else tuple(reversed(range(len(disc_loop))))], False)
            # Crisp glowing crystal projector core
            c_rad = r_lens * 0.52
            core_loop = [vert_pt(p_mid + c_rad * cos(a), hc + c_rad * sin(a), 1.78)
                         for a in sequence(0, 2 * pi, lod(14, 10, 6))[:-1]]
            g.mesh("Projector crystal core", led, core_loop,
                   [tuple(range(len(core_loop))) if s < 0 else tuple(reversed(range(len(core_loop))))], False)

    # Top HUAWEI XPIXEL square projector module
    projector_module(172.0, 200.0, 11.2, [(186.0, 7.6, True)])
    # Lower tall capsule housing two stacked crystal projector lenses
    projector_module(114.0, 163.0, 11.0, [(149.0, 7.4, False), (127.0, 6.8, False)])

    # ---- 4. Sparkling "浩瀚星河" starry micro-dot matrix along outer & bottom perimeter (Photo light-02!) ----
    if not g.MOBILE:
        p_star_out = mix(p_v_in, p_v_out, 0.85)
        p_star_in2 = mix(p_v_in, p_v_out, 0.74)
        star_pts = [(p_star_out, mix(110.0, 204.0, k / 10)) for k in range(11)]
        star_pts.extend([(p_star_in2, mix(116.0, 198.0, k / 5)) for k in range(6)])
        star_pts.extend([(mix(p_v_in + 5.0, p_v_out - 4.0, k / 3), 109.0) for k in range(4)])
        star_r = lod(1.05, 1.25, 1.5)
        for sp, sh in star_pts:
            diamond = [
                vert_pt(sp, sh + star_r, 1.72),
                vert_pt(sp + star_r * 0.9, sh, 1.72),
                vert_pt(sp, sh - star_r, 1.72),
                vert_pt(sp - star_r * 0.9, sh, 1.72),
            ]
            g.mesh("Starlight micro crystal", led, diamond,
                   [(0, 1, 2, 3) if s < 0 else (3, 2, 1, 0)], False)

    # Clear curved outer polycarbonate lens cover (studio only)
    if not g.GAME:
        patch("Curved polycarbonate column", crystal, ps_v, hs_v,
              lambda p, h: vert_pt(p, h, 2.32), s < 0)

    return [], []
