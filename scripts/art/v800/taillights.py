"""Smoked-crystal vertical taillights, brushed champagne MAEXTRO bar & silver rear diffuser."""
from math import cos, pi, sin
from mathutils import Vector

from . import geometry as g
from . import body as b
from .optics import smoke_lens
from .geometry import (
    lod, mix, sequence, line, tube, patch,
    piano, chrome, champ_chrome, brushed, cladding, ruby, tail, tail_koi, backup, inset, trim, champagne,
)


def _rear_p(w_abs):
    lo, hi = 1045.0, 1295.0
    for _ in range(20):
        m = (lo + hi) * 0.5
        if b.section(m, 5.0)[1] > w_abs:
            lo = m
        else:
            hi = m
    return (lo + hi) * 0.5


def taillight(s):
    g.group = "06  /  Galactic Red Taillights"

    # Jewel-like smoked vertical taillights framed on ALL 4 sides by champagne-chrome bezel (Photo 2)
    p_inner = _rear_p(142.0)
    p_outer = _rear_p(171.0)
    p_wrap = 1072.0
    ps = sorted(set(sequence(p_wrap, p_inner, lod(9, 6, 4)) + [p_outer]))
    hs = sequence(144.0, 246.5, lod(12, 8, 5))

    def tl_pt(p, h, d=0.0):
        return b.side(p, h, s, d)

    # Deep smoked obsidian optical housing & OLED bed for crisp golden koi contrast
    patch("Taillight housing", piano, ps, hs, lambda p, h: tl_pt(p, h, 0.72), s > 0)
    patch("Taillight smoked OLED bed", piano,
          sequence(p_wrap + 4.0, p_inner - 3.0, lod(7, 4, 3)),
          sequence(148.0, 242.5, lod(10, 6, 4)),
          lambda p, h: tl_pt(p, h, 1.15), s > 0)

    # Gleaming champagne-chrome perimeter frame around ALL 4 sides of the taillight
    frame_pts = [
        tl_pt(p_wrap, 144.0, 1.75), tl_pt(p_inner, 144.0, 1.75),
        tl_pt(p_inner, 246.5, 1.75), tl_pt(p_wrap, 246.5, 1.75),
    ]
    tube("Taillight champagne-chrome frame", champ_chrome, frame_pts, lod(1.15, 1.35, 1.60), lod(5, 4, 3), True)

    # Reference signature: twin stacked warm coral-red horizontal bars at top
    for hh in (236.5, 225.0):
        line("Taillight upper horizontal bar", tail, lod(8, 5, 3),
             lambda u, y=hh: tl_pt(mix(p_outer + 3.0, p_inner - 5.5, u), y, 1.88),
             lod(1.75, 2.05, 2.40), lod(5, 4, 3))

    # Centre luminous golden koi OLED panel (symmetrically mirrored toward rear centerline)
    ps_koi = sequence(p_outer + 0.5, p_inner - 3.0, lod(8, 5, 3))
    hs_koi = sequence(158.5, 220.5, lod(10, 6, 4))
    patch("Taillight Koi OLED", tail_koi, ps_koi, hs_koi,
          lambda p, h: tl_pt(p, h, 1.84), s > 0,
          uv=lambda u, v: (1.0 - u, v))

    # Reference signature: single warm coral-red horizontal bar at bottom
    line("Taillight lower horizontal bar", tail, lod(8, 5, 3),
         lambda u: tl_pt(mix(p_outer + 3.0, p_inner - 5.5, u), 153.0, 1.88),
         lod(1.75, 2.05, 2.40), lod(5, 4, 3))

    # Slim side marker blade on wrap-around flank (tucked forward so rear OLED stays clean)
    line("Taillight side vertical blade", tail, lod(10, 6, 4),
         lambda u: tl_pt(p_wrap + 3.5, mix(154.0, 236.0, u), 1.82),
         lod(1.10, 1.35, 1.65), lod(5, 3, 3))

    # Smoked clear polycarbonate outer lens cover (studio only)
    if not g.GAME:
        patch("Smoked lens  /  encapsulation tail", smoke_lens, ps, hs,
              lambda p, h: tl_pt(p, h, 2.36), s > 0)

    # ---- Sculpted brushed-silver trapezoidal lower rear diffuser surround + dark center + red reflectors ----
    p_diff = _rear_p(156.0)
    ps_d = sequence(p_diff, 1295.0, lod(10, 6, 4))
    patch("Rear silver diffuser bar", brushed, ps_d, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(59.0, 79.0 - 4.0 * max(0.0, (1295.0 - p) / (1295.0 - p_diff)), t), s, 1.65 + 0.45 * sin(pi * t)), s > 0)
    # Dark obsidian lower center diffuser inlay framed by the silver surround (step_42_shot_1.png!)
    p_din = _rear_p(90.0)
    patch("Rear diffuser center inlay", piano, sequence(p_din, 1295.0, lod(8, 5, 3)), [59.0, 68.5],
          lambda p, h: b.side(p, h, s, 2.02), s > 0)

    # Inset slim horizontal red reflectors cleanly embedded inside left & right wings of diffuser
    p_ref_in = _rear_p(94.0)
    p_ref_out = _rear_p(144.0)
    ps_r = sequence(p_ref_out, p_ref_in, lod(5, 3, 2))
    patch("Rear reflector recess", piano, ps_r, [66.5, 73.5],
          lambda p, h: b.side(p, h, s, 2.10), s > 0)
    patch("Rear red reflector", ruby, sequence(p_ref_out + 2.0, p_ref_in - 2.0, lod(4, 3, 2)), [67.8, 72.2],
          lambda p, h: b.side(p, h, s, 2.32), s > 0)
    line("Rear reflector LED", tail, lod(5, 3, 2),
         lambda u: b.side(mix(p_ref_out + 3.0, p_ref_in - 3.0, u), 70.0, s, 2.52),
         lod(0.60, 0.78, 0.98), 4)

    # Discreet reverse lamp lens (`Backup` material, illuminated when reversing in-game)
    p_bk_in = _rear_p(106.0)
    p_bk_out = _rear_p(132.0)
    patch("Rear reverse lamp", backup, sequence(p_bk_out, p_bk_in, lod(4, 2, 2)), [74.5, 78.0],
          lambda p, h: b.side(p, h, s, 2.22), s > 0)

    if not g.MOBILE:
        for w_s in (54.0, 122.0):
            pp = _rear_p(w_s)
            loop = [b.side(pp + 1.8 * cos(a), 114.0 + 1.8 * sin(a), s, 0.45)
                    for a in sequence(0, 2 * pi, lod(16, 8, 6))[:-1]]
            tube("Rear ultrasonic sensor", trim, loop, 0.25, lod(5, 3, 3), True)

    return [], []


def rear_bar():
    g.group = "06  /  Galactic Red Taillights"
    p_edge = _rear_p(142.0)
    for s in (-1, 1):
        ps = sequence(p_edge, 1295.0, lod(14, 8, 5))
        # Satin brushed champagne-silver full-width tailgate bar (Photo 2)
        patch("Rear brushed champagne bar", brushed, ps, sequence(0, 1, lod(4, 2, 1)),
              lambda p, t: b.side(p, mix(222.0, 246.5, t), s, 1.45 + 0.55 * sin(pi * t)), s > 0)
        line("Rear bar chrome lip", chrome, lod(12, 7, 5),
             lambda u: b.side(mix(p_edge, 1295.0, u), 247.0, s, 1.92),
             lod(0.75, 0.90, 1.05), 4)
        line("Rear bar lower seam", inset, lod(12, 7, 5),
             lambda u: b.side(mix(p_edge, 1295.0, u), 221.2, s, 0.95),
             lod(0.55, 0.65, 0.8), 4)
        patch("Rear upper champagne trim", champagne, ps, [0.0, 1.0],
              lambda p, t: b.side(p, mix(248.0, 267.5, t), s, 0.45), s > 0)
