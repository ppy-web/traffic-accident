"""Front brushed-silver MAEXTRO header bar, unbroken sleek lower bumper & luminous crystal emblem."""
from math import cos, pi, sin
from mathutils import Vector

from . import geometry as g
from . import body as b
from .geometry import lod, mix, sequence, grid, line, tube, block, patch, piano, chrome, champ_chrome, brushed, inset, trim, led, P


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

    # ---- 1. Refined satin brushed-silver front MAEXTRO header bar (matching official photos & rear bar) ----
    p_mid = _front_p(108.0)
    p_end = _front_p(172.0)
    ps_c = sequence(-170.0, p_mid, lod(12, 7, 4))
    ps_o = sequence(p_mid, p_end, lod(10, 6, 4))
    patch("Front MAEXTRO brushed header", brushed, ps_c, sequence(0, 1, lod(4, 2, 1)),
          lambda p, t: b.side(p, mix(217.0, 232.0, t), s, 1.65 + 0.55 * sin(pi * t)), s < 0)
    # Slim bright upper chrome accent lip unifying header & headlamp brows
    line("Front header top chrome lip", chrome, lod(16, 10, 6),
         lambda u: b.side(mix(-170.0, p_end, u), 232.2 if u < 0.62 else mix(231.5, 224.5, (u - 0.62) / 0.38), s, 1.95),
         lod(0.65, 0.80, 0.95), 4)
    # Crisp shadow reveal beneath brushed header bar
    line("Front header groove", inset, lod(16, 10, 6),
         lambda u: b.side(mix(-170.0, p_end, u), 216.2 if u < 0.62 else 218.5, s, 0.88),
         lod(0.60, 0.72, 0.85), 4)

    # ---- 2. Sleek unbroken horizontal lower front bumper with glowing LED fog blades (kv.jpg!) ----
    p_outer = _front_p(168.0)
    p_fog_in = _front_p(94.0)
    p_fog_out = _front_p(164.0)
    ps_all = sequence(-170.0, p_outer, lod(18, 11, 7))
    ps_ctr = sequence(-170.0, p_fog_in, lod(10, 6, 4))
    ps_fog = sequence(p_fog_in, p_fog_out, lod(8, 5, 3))

    # Full-width recessed dark lower intake apron (h = 54..87 px)
    patch("Lower front intake recess", inset, ps_all, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(54.0, 86.0, t), s, 0.55), s < 0)
    # Clean horizontal dark aero slats across center intake (no jail-bar vertical ribs!)
    for hh in (65.0, 74.5, 83.0):
        line("Center intake horizontal slat", piano, lod(12, 7, 4),
             lambda u: b.side(mix(-170.0, p_fog_in, u), hh, s, 1.15), lod(0.85, 1.05, 1.25), 4)

    # Outer dark gloss fog-lamp pockets + signature glowing white horizontal LED light blades (kv.jpg!)
    patch("Lower fog pocket gloss", piano, ps_fog, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(65.0, 84.5, t), s, 0.85), s < 0)
    line("Lower fog LED blade", led, lod(10, 6, 4),
         lambda u: b.side(mix(p_fog_in + 4.0, p_fog_out - 3.0, u), 76.5, s, 1.88),
         lod(1.45, 1.70, 2.0), lod(5, 4, 3))
    # Subtle chrome brow above outer fog pocket
    line("Lower fog chrome brow", chrome, lod(8, 5, 3),
         lambda u: b.side(mix(p_fog_in + 2.0, p_fog_out - 2.0, u), 84.8, s, 1.65),
         lod(0.65, 0.78, 0.92), 4)

    # Continuous sweeping mirror-chrome lower bumper bar (wraps seamlessly into front-corner chrome return!)
    patch("Lower bumper chrome bar", chrome, ps_all, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(58.5, 64.0, t), s, 1.85 + 0.50 * sin(pi * t)), s < 0)
    # Slim bottom mirror-chrome front chin splitter lip
    patch("Lower chin chrome lip", chrome, ps_ctr, [0.0, 0.5, 1.0],
          lambda p, t: b.side(p, mix(51.5, 55.2, t), s, 1.55 + 0.35 * sin(pi * t)), s < 0)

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

    # Centered square twin-lens ADAS radar/camera box directly below the front license plate (kv.jpg)
    base_rad = b.side(-170.0, 72.0, 1.0, 0.0)
    rad_u = (g.MID - base_rad.y / g.SX) + 0.8
    block("Front ADAS radar module", piano, (rad_u, 0.0, 72.0), (4.2, 23.0, 20.0), 1.4)
    if not g.GAME:
        for dx in (-4.8, 4.8):
            loop = [Vector(((dx + 3.0 * cos(a)) * g.SY, base_rad.y + 0.012, (72.5 + 3.0 * sin(a)) * g.SZ))
                    for a in sequence(0, 2 * pi, 14)[:-1]]
            tube("Front radar lens ring", chrome, loop, 0.35, 5, True)

    # Illuminated faceted hexagonal MAEXTRO emblem with luminous crystal backing + dark MAEXTRO center band (light-01.jpg!)
    cy_bot, cy_mid, cy_top, hw = 138.0, 173.0, 208.0, 14.6
    outline = [
        (0.0, cy_top),
        (hw, cy_top - 15.5),
        (hw, cy_bot + 15.5),
        (0.0, cy_bot),
        (-hw, cy_bot + 15.5),
        (-hw, cy_top - 15.5),
    ]
    ring_back = [_emblem_pt(x * 1.08, mix(cy_mid, y, 1.05), 0.72) for x, y in outline]
    ring_front = [_emblem_pt(x, y, 1.88) for x, y in outline]
    g.join_rings("MAEXTRO emblem bezel", champ_chrome, [ring_back, ring_front], False, True, False)
    # Softly luminous crystal interior face (illuminated jewel look like light-01.jpg)
    inner_glow = [_emblem_pt(x * 0.90, mix(cy_mid, y, 0.93), 1.98) for x, y in outline]
    g.mesh("MAEXTRO crystal glow bed", led, inner_glow, [tuple(range(len(inner_glow)))], False)

    # Bold beveled champagne-chrome hexagonal outer frame
    chrome_pts = [_emblem_pt(x, y, 2.38) for x, y in outline]
    tube("MAEXTRO emblem chrome frame", champ_chrome, chrome_pts, lod(1.15, 1.30, 1.48), lod(6, 4, 3), True)

    # Solid dark obsidian central horizontal nameplate band (crisp contrast against luminous crystal!)
    band_pts = [
        _emblem_pt(-hw + 1.2, cy_mid - 4.8, 2.18),
        _emblem_pt(hw - 1.2, cy_mid - 4.8, 2.18),
        _emblem_pt(hw - 1.2, cy_mid + 4.8, 2.18),
        _emblem_pt(-hw + 1.2, cy_mid + 4.8, 2.18),
    ]
    g.mesh("MAEXTRO center band", piano, band_pts, [(0, 1, 2, 3)], False)

    r_lat = lod(0.62, 0.78, 0.95)
    for hh in (cy_mid - 4.8, cy_mid + 4.8):
        tube("MAEXTRO band edge", champ_chrome,
             [_emblem_pt(-hw + 1.0, hh, 2.45), _emblem_pt(hw - 1.0, hh, 2.45)], r_lat * 0.85, lod(5, 3, 3))

    # Upper & lower geometric V / diamond crystal lattice ribs
    for dx in (-1, 1):
        tube("MAEXTRO upper lattice", champ_chrome,
             [_emblem_pt(0.0, cy_top - 1.5, 2.44), _emblem_pt(dx * hw * 0.55, cy_mid + 4.8, 2.44)], r_lat, 4)
        tube("MAEXTRO upper lattice outer", champ_chrome,
             [_emblem_pt(dx * (hw - 1.2), cy_top - 15.5, 2.44), _emblem_pt(0.0, cy_mid + 4.8, 2.44)], r_lat, 4)
        tube("MAEXTRO lower lattice", champ_chrome,
             [_emblem_pt(0.0, cy_bot + 1.5, 2.44), _emblem_pt(dx * hw * 0.55, cy_mid - 4.8, 2.44)], r_lat, 4)
        tube("MAEXTRO lower lattice outer", champ_chrome,
             [_emblem_pt(dx * (hw - 1.2), cy_bot + 15.5, 2.44), _emblem_pt(0.0, cy_mid - 4.8, 2.44)], r_lat, 4)
    tube("MAEXTRO upper spine", champ_chrome, [_emblem_pt(0.0, cy_mid + 4.8, 2.50), _emblem_pt(0.0, cy_top - 1.5, 2.50)], r_lat * 1.05, 4)
    tube("MAEXTRO lower spine", champ_chrome, [_emblem_pt(0.0, cy_bot + 1.5, 2.50), _emblem_pt(0.0, cy_mid - 4.8, 2.50)], r_lat * 1.05, 4)
