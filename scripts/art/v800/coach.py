"""V800 real-photo side details: luxury chrome handles, fender ADAS spear, chrome mirrors & flush LiDAR."""
from math import cos, pi, sin
from mathutils import Vector

from . import geometry as g
from . import body as b
from . import canopy as c
from .geometry import (
    lod, mix, path, rounded, sequence, grid, tube, line, block, join_rings, P,
    material, piano, chrome, champ_chrome, champagne, paint, inset, smoke, lidar_ruby, led,
)

mirror_glass = material("Electrochromic mirrors", "718493", .94, .065, "Chrome")


def bodyside(s):
    g.group = "01  /  Door and fender details"

    # 1. Clean MPV door shut lines (front seam cleanly behind front wheel arch)
    for p_seam in (290.0, 514.0, 774.0):
        hs = sequence(48.0, 264.0, lod(16, 9, 5))
        pts = [b.side(p_seam - (4.0 if p_seam < 320 else 0.0) * ((h - 48.0) / 216.0), h, s, 0.25)
               for h in hs]
        tube("Door shut line", inset, pts, lod(0.40, 0.55, 0.68), lod(6, 4, 3))

    # 2. Paired B-pillar-hugging "摘星" chrome pull handles with recessed starry pocket (light-03.jpg!)
    for p_ctr in (483.0, 545.0):
        h_ctr = 212.0
        half_len = 27.5
        bezel_pts = [
            b.side(p_ctr - half_len - 2.5, h_ctr - 5.2, s, 0.30),
            b.side(p_ctr + half_len + 2.5, h_ctr - 5.2, s, 0.30),
            b.side(p_ctr + half_len + 2.5, h_ctr + 5.2, s, 0.30),
            b.side(p_ctr - half_len - 2.5, h_ctr + 5.2, s, 0.30),
        ]
        g.mesh("Handle recessed pocket", piano, bezel_pts, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], False)
        # Bold sculpted mirror-chrome pull bar bridging right up to the B-pillar seam
        line("Door handle chrome bridge", chrome, lod(10, 6, 4),
             lambda u: b.side(mix(p_ctr - half_len, p_ctr + half_len, u), h_ctr + 0.6, s, 2.25),
             lod(1.85, 2.05, 2.30), lod(6, 4, 3))
        # Subtle starry micro-glints recessed behind handle bar (studio & desktop)
        if not g.MOBILE:
            for k in (-2, -1, 0, 1, 2):
                sp = p_ctr + k * 9.0
                dot = [
                    b.side(sp, h_ctr - 2.2, s, 1.05),
                    b.side(sp + 1.1, h_ctr - 3.1, s, 1.05),
                    b.side(sp, h_ctr - 4.0, s, 1.05),
                    b.side(sp - 1.1, h_ctr - 3.1, s, 1.05),
                ]
                g.mesh("Handle starry accent", led, dot, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], False)

    # 3. Prominent chrome-topped front fender ADAS spear cleanly ahead of front door seam (p < 290, kv.jpg!)
    p_cam, h_cam = 259.0, 223.0
    spear_pts = rounded([
        (p_cam - 21.0, h_cam - 5.2),
        (p_cam + 21.0, h_cam - 3.8),
        (p_cam + 22.0, h_cam + 4.0),
        (p_cam - 19.0, h_cam + 5.6),
    ], 0.28, lod(4, 2, 1))
    rim_out = [b.side(p, h, s, 0.35) for p, h in spear_pts]
    rim_front = [b.side(p, h, s, 2.35) for p, h in spear_pts]
    join_rings("ADAS spear chrome bezel", chrome, [rim_out, rim_front], s > 0, True)
    g.mesh("ADAS spear gloss face", piano, rim_front,
           [tuple(range(len(rim_front))) if s > 0 else tuple(reversed(range(len(rim_front))))], False)
    line("ADAS spear chrome wing", chrome, 6,
         lambda u: b.side(mix(p_cam - 16.0, p_cam + 19.0, u), h_cam + 2.4, s, 2.72), lod(1.35, 1.55, 1.8), 4)

    # 4. Rear quarter charging flap (Photo 2)
    flap = rounded([(922.0, 188.0), (982.0, 188.0), (982.0, 222.0), (922.0, 222.0)], 0.25, lod(5, 3, 2))
    tube("Charging flap seam", inset, [b.side(p, h, s, 0.24) for p, h in flap], lod(0.38, 0.48, 0.58), lod(5, 4, 3), True)


def mirror(s):
    g.group = "05  /  Sensor suite"
    # Champagne-gold shoulder stalk flowing out of the A-pillar shoulder (Photos 1, 2, 3)
    p_base, h_base = 306.0, 256.0
    theta = sequence(0, 2 * pi, lod(24, 12, 8))[:-1]
    arm_coords = [
        (p_base - 8.0, 181.0, h_base - 3.0, 9.5, 5.0),
        (p_base - 4.0, 190.0, h_base + 2.5, 8.8, 4.4),
        (p_base + 2.0, 199.0, h_base + 9.0, 7.2, 4.2),
        (p_base + 5.0, 204.0, h_base + 14.0, 6.8, 4.0),
    ]
    arm = [[P(u + du * cos(a), s * w, h + dz * sin(a)) for a in theta] for u, w, h, du, dz in arm_coords]
    join_rings("Mirror champagne stalk", champagne, arm, s > 0)

    # Sculpted executive rectangular-teardrop mirror: mirror-chrome upper cap + obsidian lower base (kv.jpg!)
    outline = path([
        (-29.0, -4.0), (-27.0, 10.5), (-14.0, 15.2), (9.0, 14.8),
        (24.0, 10.2), (28.5, 1.8), (24.5, -8.8), (8.0, -12.6), (-18.0, -12.2),
    ], lod(4, 2, 1), True)

    def mpt(x, y, d, t=1.0):
        return P(314.0 + d - 8.5 * (x / 29.0) * t, s * (206.0 + x * t), 278.0 + y * t)

    def ring(t, d):
        return [mpt(x, y, d, t) for x, y in outline]

    join_rings("Mirror lower shell", piano,
               [ring(0.08, -24.0), ring(0.48, -22.5), ring(0.78, -16.5), ring(0.95, -9.5), ring(1.0, -2.5), ring(0.96, 0.6)], s < 0)
    cap_pts = [(x, y) for x, y in outline if y >= -4.5]
    if len(cap_pts) >= 4:
        join_rings(
            "Mirror chrome upper cap", chrome,
            [[mpt(x, y + 0.6, d, t) for x, y in cap_pts] for t, d in [(0.12, -24.2), (0.50, -22.2), (0.82, -15.5), (1.0, -2.8), (0.97, 0.0)]],
            s < 0, False,
        )
    join_rings("Mirror glass", mirror_glass, [ring(0.92, 0.6), ring(0.55, 1.0), ring(0.05, 1.3)], s < 0)
    line("Mirror LED indicator", led, lod(10, 6, 4),
         lambda u: P(293.0 + 8.0 * u * u, s * mix(186.0, 229.0, u), 275.5 - 1.5 * u),
         lod(0.85, 1.0, 1.25), 4)


def lidar():
    g.group = "05  /  Sensor suite"
    # Flush sleek roof LiDAR recessed into front edge of black panoramic roof (Photos 1 & 3)
    us = sequence(382.0, 444.0, lod(12, 8, 5))
    thetas = sequence(0, pi, lod(16, 10, 6))

    def pod_pt(u, a, scale_w=1.0, scale_h=1.0, z_bias=0.0):
        t = max(0.0, min(1.0, (u - 382.0) / (444.0 - 382.0)))
        half_w = 29.0 * scale_w * mix(1.0, 0.62, t ** 1.35) * (0.50 + 0.50 * sin(min(1.0, t * 4.5) * pi * 0.5))
        h_pod = 7.4 * scale_h * sin((t ** 0.45) * pi) * (1.0 - 0.12 * t)
        w = cos(a) * half_w
        uu = max(382.0, min(444.0, u))
        q = min(1.0, abs(w) / max(1.0, c.rail_w(uu)))
        roof_p = c.roof(uu, q, 1.0 if w >= 0 else -1.0)
        return Vector((w * g.SY, roof_p.y, roof_p.z + z_bias * g.SZ + sin(a) * h_pod * g.SZ))

    # Gloss-black recessed housing fairing blending into the panoramic roof
    g.patch("LiDAR flush fairing", piano, us, thetas, lambda u, a: pod_pt(u, a, 1.04, 1.02, -1.0), False)
    # Ruby-rose tinted forward optical lens window (clearly visible in Photos 1 & 3!)
    g.grid("LiDAR ruby optical window", lidar_ruby, lod(10, 6, 4), 2,
           lambda q, t: pod_pt(381.0 + 3.0 * t + 3.0 * (2 * q - 1) ** 2, mix(0.22, pi - 0.22, q), 0.78, 0.76 * (0.28 + 0.72 * t), -0.4), False)
    # Subtle brushed silver trim lip beneath ruby sensor window
    line("LiDAR trim lip", champ_chrome, lod(10, 6, 4),
         lambda q: pod_pt(381.5 + 3.2 * (2 * q - 1) ** 2, mix(0.20, pi - 0.20, q), 0.82, 0.22, -0.3), 0.45, 4)

    # Matching gloss-black ADAS camera trapezoid tucked inside top-center of front windshield (Photo 3)
    block("Windshield ADAS pod", piano, (366.0, 0.0, 369.5), (32.0, 42.0, 12.0), 2.8, 0.28)
