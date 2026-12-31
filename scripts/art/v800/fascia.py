"""Front sculpted MAEXTRO chrome header bar, 3-zone lower bumper & stacked diamond emblem."""
from math import cos, pi, sin
from mathutils import Vector

from . import geometry as g
from . import body as b
from .geometry import lod, mix, sequence, grid, line, tube, block, patch, piano, chrome, inset, trim, P


def _front_p(w_abs):
    lo, hi = -170.0, 120.0
    for _ in range(20):
        m = (lo + hi) * 0.5
        if b.section(m, 5.0)[1] < w_abs:
            lo = m
        else:
            hi = m
    return (lo + hi) * 0.5


def front_side(s):
    g.group = "04  /  Front fascia & grille"

    # ---- 1. Wide sculpted front chrome header bar (h=216..234 center, tapering to slim brow over headlamps) ----
    p_mid = _front_p(109.0)
    p_end = _front_p(174.0)
    ps_c = sequence(-170.0, p_mid, lod(12, 7, 4))
    ps_o = sequence(p_mid, p_end, lod(10, 6, 4))
    patch("Front MAEXTRO chrome header", chrome, ps_c, sequence(0, 1, lod(4, 2, 1)),
          lambda p, t: b.side(p, mix(217.0, 234.0, t), s, 1.85 + 0.72 * sin(pi * t)), s < 0)
    patch("Front chrome eyebrow", chrome, ps_o, sequence(0, 1, lod(3, 2, 1)),
          lambda p, t: b.side(p, mix(219.5, 226.5, t), s, 1.55 + 0.50 * sin(pi * t)), s < 0)
    # Crisp shadow reveal beneath chrome header bar
    line("Front header groove", inset, lod(16, 10, 6),
         lambda u: b.side(mix(-170.0, p_end, u), 216.2 if u < 0.62 else 218.8, s, 0.92),
         lod(0.68, 0.78, 0.88), 4)

    # ---- 2. Architectural 3-zone lower front bumper (Photos 1 & 3) ----
    # Center intake zone (w = 0..92 px, h = 52..88 px)
    p_ctr = _front_p(92.0)
    ps_gc = sequence(-170.0, p_ctr, lod(12, 7, 4))
    patch("Lower center intake recess", inset, ps_gc, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(54.0, 88.0, t), s, 0.55), s < 0)
    # Crisp horizontal splitter slats inside center intake
    for hh in (66.0, 77.0):
        line("Center intake horizontal slat", piano, lod(10, 6, 4),
             lambda u: b.side(mix(-170.0, p_ctr, u), hh, s, 1.15), lod(0.95, 1.15, 1.35), 4)
    # Vertical ribs inside center intake (3 per side = 6 total!)
    for w_rib in (30.0, 56.0, 82.0):
        pr = _front_p(w_rib)
        line("Center intake vertical rib", piano, 4,
             lambda t: b.side(pr, mix(55.0, 87.0, t), s, 1.25), lod(1.1, 1.3, 1.5), 4)
    # Continuous bottom mirror-chrome splitter lip across center
    patch("Lower center chrome lip", chrome, ps_gc, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(52.0, 56.5, t), s, 1.65 + 0.45 * sin(pi * t)), s < 0)

    # Outer air-curtain pod (w = 94..168 px, h = 56..92 px) framed by gleaming thick chrome L/C bracket!
    p_pod_in = _front_p(94.0)
    p_pod_out = _front_p(168.0)
    ps_pod = sequence(p_pod_in, p_pod_out, lod(10, 6, 4))
    patch("Air-curtain pod recess", piano, ps_pod, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(58.0, 90.0, t), s, 0.72), s < 0)
    # Thick mirror-chrome inboard vertical pillar & bottom sweeping L-bracket
    patch("Air-curtain chrome inner pillar", chrome, sequence(_front_p(92.0), _front_p(103.5), 3),
          [0.0, 0.5, 1.0], lambda p, t: b.side(p, mix(56.0, 92.0, t), s, 2.05), s < 0)
    patch("Air-curtain chrome lower sill", chrome, ps_pod, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(56.0, 62.5, t), s, 1.95 + 0.4 * sin(pi * t)), s < 0)
    # Twin parallel bright silver horizontal accent louvres inside each air-curtain pod
    for hh in (70.0, 81.5):
        line("Air-curtain louvre", chrome, lod(8, 5, 3),
             lambda u: b.side(mix(p_pod_in + 6.0, p_pod_out - 2.0, u), hh, s, 1.85),
             lod(1.15, 1.35, 1.6), 4)

    # Ultrasonic parking sensors (studio & desktop)
    if not g.MOBILE:
        for w_s, h_s in [(64.0, 114.0), (132.0, 118.0)]:
            pp = _front_p(w_s)
            loop = [b.side(pp + 1.8 * cos(a), h_s + 1.8 * sin(a), s, 0.45)
                    for a in sequence(0, 2 * pi, lod(16, 8, 6))[:-1]]
            tube("Front ultrasonic sensor", trim, loop, 0.25, lod(5, 3, 3), True)


def _emblem_pt(x_px, h_px, d_px=0.0):
    base = b.side(-170.0, h_px, 1.0, d_px)
    return Vector((x_px * g.SY, base.y + d_px * 0.0005, h_px * g.SZ))


def center():
    g.group = "04  /  Front fascia & grille"

    # Centered square twin-lens ADAS radar/camera box directly below the front license plate (Photo 3)
    base_rad = b.side(-170.0, 72.0, 1.0, 0.0)
    rad_u = (g.MID - base_rad.y / g.SX) + 0.8
    block("Front ADAS radar module", piano, (rad_u, 0.0, 71.0), (4.2, 24.0, 22.0), 1.4)
    if not g.GAME:
        for dx in (-5.0, 5.0):
            loop = [Vector(((dx + 3.2 * cos(a)) * g.SY, base_rad.y + 0.012, (71.5 + 3.2 * sin(a)) * g.SZ))
                    for a in sequence(0, 2 * pi, 14)[:-1]]
            tube("Front radar lens ring", chrome, loop, 0.35, 5, True)

    # True stacked-diamond MAEXTRO emblem with central nameplate band (Photos 1 & 3)
    cy_bot, cy_mid, cy_top, hw = 138.0, 173.0, 208.0, 14.8
    outline = [
        (0.0, cy_top),
        (hw, cy_top - 16.0),
        (hw, cy_bot + 16.0),
        (0.0, cy_bot),
        (-hw, cy_bot + 16.0),
        (-hw, cy_top - 16.0),
    ]
    ring_back = [_emblem_pt(x * 1.06, mix(cy_mid, y, 1.04), 0.75) for x, y in outline]
    ring_front = [_emblem_pt(x, y, 1.95) for x, y in outline]
    g.join_rings("MAEXTRO emblem bezel", piano, [ring_back, ring_front], False, True, False)
    g.mesh("MAEXTRO emblem bed", piano, ring_front, [tuple(range(len(ring_front)))], False)

    # Bold beveled mirror-chrome hexagonal outer frame
    chrome_pts = [_emblem_pt(x, y, 2.38) for x, y in outline]
    tube("MAEXTRO emblem chrome frame", chrome, chrome_pts, lod(1.15, 1.32, 1.50), lod(6, 4, 3), True)

    # Central horizontal nameplate band dividing upper and lower geometric triangles
    r_lat = lod(0.68, 0.85, 1.0)
    for hh in (cy_mid - 5.0, cy_mid + 5.0):
        tube("MAEXTRO band edge", chrome,
             [_emblem_pt(-hw + 1.0, hh, 2.48), _emblem_pt(hw - 1.0, hh, 2.48)], r_lat * 0.9, lod(5, 3, 3))

    # Upper & lower geometric V / diamond crystal lattice triangles
    for dx in (-1, 1):
        # Upper section triangles
        tube("MAEXTRO upper lattice", chrome,
             [_emblem_pt(0.0, cy_top - 1.5, 2.46), _emblem_pt(dx * hw * 0.55, cy_mid + 5.0, 2.46)], r_lat, 4)
        tube("MAEXTRO upper lattice outer", chrome,
             [_emblem_pt(dx * (hw - 1.2), cy_top - 16.0, 2.46), _emblem_pt(0.0, cy_mid + 5.0, 2.46)], r_lat, 4)
        # Lower section triangles
        tube("MAEXTRO lower lattice", chrome,
             [_emblem_pt(0.0, cy_bot + 1.5, 2.46), _emblem_pt(dx * hw * 0.55, cy_mid - 5.0, 2.46)], r_lat, 4)
        tube("MAEXTRO lower lattice outer", chrome,
             [_emblem_pt(dx * (hw - 1.2), cy_bot + 16.0, 2.46), _emblem_pt(0.0, cy_mid - 5.0, 2.46)], r_lat, 4)
    # Central vertical spine above and below band
    tube("MAEXTRO upper spine", chrome, [_emblem_pt(0.0, cy_mid + 5.0, 2.52), _emblem_pt(0.0, cy_top - 1.5, 2.52)], r_lat * 1.1, 4)
    tube("MAEXTRO lower spine", chrome, [_emblem_pt(0.0, cy_bot + 1.5, 2.52), _emblem_pt(0.0, cy_mid - 5.0, 2.52)], r_lat * 1.1, 4)
