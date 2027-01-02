"""Build the three-door Changan Lumin (糯玉米), +Y forward. All dimensions in metres.

Public dimensions (EPA0 platform, 3-door 4-seat hatchback):
- Length 3,270 mm (Y in [-1.635, +1.635]), Width 1,700 mm (X in [-0.850, +0.850]), Height 1,545 mm
- Wheelbase 1,980 mm (front axle Y = +0.965, rear axle Y = -1.015; front/rear overhangs 670 / 620 mm)
- Track 1,470 mm (half-track 0.735 m), Tyres 165/70 R14 (outer radius 0.293 m, 14-inch cover radius 0.188 m)
"""
import sys
from pathlib import Path
from math import pi, sin, cos, tau, atan2, sqrt
import bpy
from mathutils import Vector as V, Matrix

if not bpy.app.background:
    raise RuntimeError("Use an isolated background process.")
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from su7 import geometry as g
from su7.game import batch
from cockpits.common import SIDES, box, slab, rect, trim, arc, tube
from cockpits.lumin import lumin_word, flat_bottom_rim, HUB, PITCH

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

g.sc.name = "Changan Lumin  /  Moss Green"
g.sc.unit_settings.system = 'METRIC'

# Materials (role names match BlenderBody.ts / VehicleMaterials.ts / BodyDamage.ts contracts)
paint = g.material("Moss Green", "A7D7B8", .16, .29, "Coachwork")
eyelid = g.material("Milky White", "F4F7FA", .06, .24, "Accent")
glass = g.material("Privacy Glass", "182834", .04, .08, "Glass")
g.bsdf(glass).inputs["Alpha"].default_value = .56
black = g.material("Piano Black", "10141A", .22, .18)
pillar_blk = g.material("Satin Pillar Black", "13171F", .14, .22)
rubber = g.material("Tyre Graphite", "1D2127", .02, .72, "Rubber")
seam = g.material("Shut Line", "0A1014", 0, .68, "Rubber")
chrome = g.material("Bright Chrome", "C8D2DC", .90, .16, "Chrome")
ruby = g.material("Ruby Lens", "960818", .26, .16)
led = g.material("Daylight LED", "EEF9FF", .10, .18, "Led", 1.35)
tail = g.material("Tail LED", "FF0D24", .08, .18, "Tail", .65)
backup = g.material("Reverse Lens", "DDEBF2", .32, .18, "Backup")
indicator = g.material("Side Amber", "FFB042", .18, .26)
plate = g.material("Number Plate", "FFFFFF", .08, .34, "Plate")
seat_light = g.material("Mist Grey Fabric", "CFD5D8", .02, .74, "Interior")
seat_dark = g.material("Slate Fabric", "404B52", .02, .72, "Interior")
cabin_teal = g.material("Cabin Teal", "3B8793", .04, .54, "Interior")
cabin_pink = g.material("Cabin Pink", "D4969A", .04, .50, "Interior")

# Core metric dimensions
HALF_L = 1.635
AXLES = (.965, -1.015)   # Wheelbase 1.980 m; front overhang 0.670 m, rear overhang 0.620 m
TRACK = .735             # Half-track 0.735 m (1,470 mm track)
R = .293                 # 165/70 R14 tyre outer radius
RIM_R = .188             # 14-inch aero wheel cover radius
ARCH_R = .336            # Wheel arch opening radius
N = 16 if g.MOBILE else 32
FRONT = Matrix.Rotation(pi, 3, 'Z')
REAR = Matrix.Identity(3)

# Lamp centres (shared between bodywork recess pockets and actual lamp housings -> zero z-fighting/clipping!)
FRONT_LAMP_X, FRONT_LAMP_Z, FRONT_LAMP_R = .555, .762, .122
REAR_LAMP_X, REAR_LAMP_Z, REAR_LAMP_R = .555, .785, .114


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


def side_width(z, y=0.0):
    """Plump, soft rounded side cross-section: 0.850 m peak belly, gently tucked sill & shoulder."""
    t = max(0.0, min(1.0, (z - .19) / .76))
    belly = .850 - .058 * ((t - .46) / .54) ** 2 - .016 * max(0.0, (t - .68) / .32) ** 2
    door_mask = max(0.0, 1.0 - max(0.0, abs(y + .02) - .46) / .18)
    scallop = .010 * door_mask * max(0.0, 1.0 - abs(z - .315) / .068) ** 2
    end_taper = .020 * max(0.0, (abs(y) - 1.16) / .24) ** 2
    return belly - scallop - end_taper


def shoulder_z(y):
    """Beltline height along Y: crisp flat waist along doors, dipping cleanly into front fender."""
    if y > .90:
        t = min(1.0, (y - .90) / .735)
        return .950 - .145 * (t ** 1.32)
    if y < -1.25:
        t = min(1.0, (-1.25 - y) / .385)
        return .955 + .016 * t - .024 * (t ** 2)
    return .950 + .005 * max(0.0, -y)


def front_base_y(x, z):
    """Outer skin Y of the rounded front face before carving lamp & smiling-grille recesses."""
    nx = min(1.05, abs(x) / .84)
    plan = 1.635 - .118 * (nx ** 2.4) - .072 * (nx ** 4.8)
    tz = (z - .47) / .38
    # Plump rounded chin tuck and soft upper roll into clamshell bonnet
    vert = -.044 * (tz ** 2) - .036 * max(0.0, (z - .66) / .22) ** 2 - .055 * max(0.0, (.31 - z) / .12) ** 2
    return plan + vert


def front_profile(x, z, carve=True):
    """Rounded nose Y-coordinate with real recessed cavities for both round lamps & smiling intake."""
    y = front_base_y(x, z)
    if not carve:
        return y
    # 1. Carve genuine deep circular lamp pockets so lamp bowls sit inside bodywork with zero clipping!
    d_lamp = sqrt((abs(x) - FRONT_LAMP_X) ** 2 + (z - FRONT_LAMP_Z) ** 2)
    if d_lamp < FRONT_LAMP_R + .022:
        k = 1.0 - smoothstep(FRONT_LAMP_R - .015, FRONT_LAMP_R + .022, d_lamp)
        y -= .055 * k
    # 2. Carve genuine recessed smiling lower grille pocket so bumper never pokes through!
    if .230 < z < .388 and abs(x) < .485:
        # Rounded trapezoid mask (slightly wider at top, softly smiling corners)
        half_w = .415 + .045 * ((z - .230) / .158)
        rx = max(0.0, abs(x) - (half_w - .052))
        rz = max(0.0, abs(z - .308) - (.074 - .052))
        dist = sqrt(rx * rx + rz * rz)
        if dist < .060:
            k = 1.0 - smoothstep(.040, .060, dist)
            y -= .050 * k
    return y


def rear_base_y(x, z):
    """Outer skin Y (negative) of the rounded rear face before carving taillamp & plate pockets."""
    nx = min(1.05, abs(x) / .84)
    plan = -1.635 + .112 * (nx ** 2.4) + .068 * (nx ** 4.8)
    tz = (z - .47) / .42
    vert = .042 * (tz ** 2) + .048 * max(0.0, (z - .72) / .26) ** 1.8 + .058 * max(0.0, (.31 - z) / .12) ** 2
    return plan + vert


def rear_profile(x, z, carve=True):
    """Rounded tail Y-coordinate with real recessed cavities for round taillamps & lower plate pocket."""
    y = rear_base_y(x, z)
    if not carve:
        return y
    # 1. Deep circular taillamp pockets so ruby bowls never intersect green rear skin!
    d_lamp = sqrt((abs(x) - REAR_LAMP_X) ** 2 + (z - REAR_LAMP_Z) ** 2)
    if d_lamp < REAR_LAMP_R + .022:
        k = 1.0 - smoothstep(REAR_LAMP_R - .015, REAR_LAMP_R + .022, d_lamp)
        y += .052 * k
    # 2. Subtle recessed trapezoid number-plate pocket in lower rear bumper
    if .272 < z < .468 and abs(x) < .345:
        pz = min(1.0, min(z - .272, .468 - z) / .028)
        half_p = .295 + .035 * ((z - .272) / .196)
        px = min(1.0, max(0.0, (half_p - abs(x)) / .034))
        recess = .028 * (pz * pz * (3 - 2 * pz)) * (px * px * (3 - 2 * px))
        y += recess
    return y


def cabin_side_x(z, y=0.0):
    """Tapered greenhouse side X-coordinate from waist (0.790) to roof edge (0.625)."""
    t = max(0.0, min(1.0, (z - .945) / .560))
    x = .790 - .165 * (t ** 1.08) + .013 * sin(pi * t)
    if y > .42:
        x -= .022 * ((y - .42) / .52) ** 2
    elif y < -1.15:
        x -= .024 * ((-1.15 - y) / .42) ** 2
    return x


def front_top_z(a):
    """Top edge Z of front apron: horizontal bonnet crease across nose (0.808), rising smoothly over fenders."""
    # a in [0, 1]: 0..0.60 across centre between lamps, rising over lamp outer shoulders toward fender waist
    return .808 + (shoulder_z(1.385) - .808) * smoothstep(.58, .92, a)


def front_apron_pt(u, v, carve=True):
    t = 2 * u - 1
    s_sign = 1.0 if t >= 0 else -1.0
    a = abs(t)
    # Softly curved lower chin profile (tucks up nicely at bumper corners like real side elevation)
    lo = .198 + .022 * (a ** 2.4)
    hi = front_top_z(a)
    z = lo + (hi - lo) * v
    if a <= .76:
        f = a / .76
        w_scale = side_width(z, 1.385) / .815
        x = s_sign * f * .735 * w_scale
        y = front_profile(x, z, carve=carve)
    else:
        ang = ((a - .76) / .24) * (pi / 2)
        y_corner = 1.385
        w_side = side_width(z, y_corner)
        x0 = .735 * (w_side / .815)
        y0 = front_profile(x0, z, carve=carve)
        x = s_sign * (x0 + (w_side - x0) * sin(ang))
        y = y_corner + (y0 - y_corner) * cos(ang)
    return (x, y, z)


def rear_apron_pt(u, v, carve=True):
    t = 2 * u - 1
    s_sign = 1.0 if t >= 0 else -1.0
    a = abs(t)
    lo = .196 + .024 * (a ** 2.4)
    hi = .960 + (shoulder_z(-1.385) - .960) * smoothstep(.65, 1.0, a)
    z = lo + (hi - lo) * v
    if a <= .76:
        f = a / .76
        w_scale = side_width(z, -1.385) / .815
        x = s_sign * f * .735 * w_scale
        y = rear_profile(x, z, carve=carve)
    else:
        ang = ((a - .76) / .24) * (pi / 2)
        y_corner = -1.385
        w_side = side_width(z, y_corner)
        x0 = .735 * (w_side / .815)
        y0 = rear_profile(x0, z, carve=carve)
        x = s_sign * (x0 + (w_side - x0) * sin(ang))
        y = y_corner + (y0 - y_corner) * cos(ang)
    return (x, y, z)


def lower():
    """Plump rounded lower body, open circular wheel arches, doors, flush handles, and clamshell bonnet."""
    g.group = "01  /  Coachwork"
    spans = []
    for axle in reversed(AXLES):
        arch = [(axle - ARCH_R * cos(pi * j / N), R + ARCH_R * sin(pi * j / N)) for j in range(N + 1)]
        if axle < 0:
            spans = [(-1.385, .220)]
        else:
            spans.extend([(-.58 + i * .115, .192) for i in range(11)])
        spans += [(axle - ARCH_R - .008, .194), *arch, (axle + ARCH_R + .008, .194)]
        for s in SIDES:
            tube("Wheel arch lip", paint,
                 [(s * (side_width(z, y) + .002), y, z) for y, z in arch], .008, 6)
            tube("Arch inner seal", rubber,
                 [(s * (side_width(z, y) - .012), y, z - .008) for y, z in arch], .013, 6)
            g.grid("Wheelhouse", rubber, N, 2, lambda u, v: (
                s * (side_width(R + ARCH_R * sin(pi * u), axle) - .010 - v * .27),
                axle - (ARCH_R + .004) * cos(pi * u),
                R + (ARCH_R + .004) * sin(pi * u),
            ), s > 0)
    spans.extend([(1.33, .206), (1.385, .220)])

    for s in SIDES:
        def side_panel(u, v):
            y, bottom = spans[round(u * (len(spans) - 1))]
            top_z = shoulder_z(y)
            z = bottom + (top_z - bottom) * v
            return (s * side_width(z, y), y, z)
        g.grid("Side panel", paint, len(spans) - 1, 14, side_panel, s < 0)

        box("Under sill", rubber, (s * .732, -.025, .180), (.095, 1.32, .048), .016)

        door_pts = [(.585, .948), (.575, .36), (.545, .275), (.490, .248),
                    (-.485, .248), (-.545, .285), (-.575, .42), (-.585, .952)]
        line = []
        for (y0, z0), (y1, z1) in zip(door_pts, door_pts[1:]):
            for j in range(8):
                t = j / 8
                yy = y0 + (y1 - y0) * t
                zz = z0 + (z1 - z0) * t
                line.append((s * (side_width(zz, yy) + .0025), yy, zz))
        line.append((s * (side_width(.952, -.585) + .0025), -.585, .952))
        tube("Door shut line", seam, line, .0030, 5)

        # Signature flush pop-out pill-shaped hidden door handle
        hy, hz = -.345, .838
        hx = side_width(hz, hy)
        side_rot = Matrix.Rotation(s * pi / 2, 3, 'Z')
        trim("Handle seam", seam, (s * (hx + .0015), hy, hz), .166, .030, .013, .0024, side_rot)
        slab("Flush handle", paint, (s * (hx + .0035), hy, hz), .158, .024, .011, .008, side_rot)

    # Left front fender charging port flap seam (driver side)
    cy, cz = .705, .825
    cx = side_width(cz, cy)
    trim("Charge flap seam", seam, (-(cx + .002), cy, cz), .128, .106, .018, .0022, Matrix.Rotation(-pi / 2, 3, 'Z'))

    # High-resolution carved front & rear aprons (dense enough for smooth lamp/grille recesses!)
    g.grid("Front apron", paint, N * 2, 22, lambda u, v: front_apron_pt(u, v, True), True)
    g.grid("Rear apron", paint, N * 2, 22, lambda u, v: rear_apron_pt(u, v, True), False)

    box("Battery tray", rubber, (0, -.02, .255), (1.26, 2.98, .170), .055)
    for y in AXLES:
        box("Axle housing", seam, (0, y, .315), (1.34, .31, .210), .052)

    # Independent clamshell Bonnet mesh (exported as HoodPanel) strictly mated to front_apron top edge!
    # At v=1 (front edge), bonnet_pt(u, 1) matches front_apron_pt(u_mapped, 1) cleanly with zero overhanging wings!
    def bonnet_pt(u, v):
        # u in [0, 1] maps to apron parameter u_a in [0.16, 0.84] (from right outer lamp edge to left outer lamp edge)
        t = 2 * u - 1
        u_apron = .5 + .34 * t  # a in [0, 0.68], covers both lamps smoothly
        front_edge = V(front_apron_pt(u_apron, 1.0, False))
        # Back edge sits neatly at the windshield cowl (y ~ 0.905, half-width ~ 0.755)
        back_edge = V((t * .755, .905 - .044 * (t * t), .955 + .018 * (1 - t * t)))
        p = back_edge.lerp(front_edge, v)
        # Soft plump clamshell dome along longitudinal profile
        dome = .044 * sin(pi * (v ** .82)) * (1.0 - .32 * t * t)
        p.z += dome
        # Slight upward carve right at the upper eyelid arc of both round headlamps so lamp sits cleanly
        d_lamp = sqrt((abs(p.x) - FRONT_LAMP_X) ** 2 + (p.z - FRONT_LAMP_Z) ** 2)
        if d_lamp < FRONT_LAMP_R + .012 and v > .65:
            k = 1.0 - smoothstep(FRONT_LAMP_R - .015, FRONT_LAMP_R + .012, d_lamp)
            p.y -= .024 * k
        return p
    g.grid("Bonnet", paint, N, 14, bonnet_pt)

    # Clean bonnet shut lines along both sides and across the central nose crease
    for s in SIDES:
        tube("Bonnet side seam", seam, [bonnet_pt(.5 + s * .5, j / 14) for j in range(15)], .0028, 5)
    # Front horizontal crease between the two lamps (leaving lamps unbroken!)
    tube("Bonnet front seam", seam,
         [bonnet_pt(.5 + (j / 16 - .5) * .68, 1.0) for j in range(17)], .0030, 5)

    # Seamless painted fender crown bridging bonnet side edges (u_apron=0.16 / 0.84) to outer side_panel!
    for s in SIDES:
        def fender_crown(u, v):
            # u=0 at cowl (y=0.905), u=1 at front corner (matching front_apron top edge from a=0.68 to 1.0)
            b = V(bonnet_pt(.5 + s * .5, u))
            y_out = .905 + (1.385 - .905) * u
            z_out = shoulder_z(y_out)
            x_out = s * side_width(z_out, y_out)
            out_pt = V((x_out, y_out, z_out))
            # At u=1, blend strictly onto front_apron top edge for zero seam crack!
            apron_u = .5 + s * (.34 + .16 * v)
            front_tie = V(front_apron_pt(apron_u, 1.0, False))
            linear = b.lerp(out_pt, v)
            linear.z += .016 * sin(pi * v) * (1.0 - .6 * u)
            blend_front = smoothstep(.78, 1.0, u)
            return linear.lerp(front_tie, blend_front)
        g.grid("Fender crown", paint, 14, 8, fender_crown, s > 0)


def canopy():
    """Flush wrap-around gloss/satin black A/B/C pillars + glazing with seamless body-coloured floating roof."""
    g.group = "02  /  Floating roof"

    def side_pt(s, y, z):
        return V((s * cabin_side_x(z, y), y, z))

    for s in SIDES:
        # Flush side windows matching real Lumin side elevation: large front window + compact narrower rear quarter
        front_win = [(.585, .962), (.290, 1.452), (-.495, 1.452), (-.495, .962)]
        rear_win = [(-.665, .962), (-.665, 1.452), (-1.035, 1.452), (-1.075, .968)]
        for pts, rad in ((front_win, .085), (rear_win, .062)):
            ring = [side_pt(s, y, z) for y, z in g.rounded(pts, rad, 4)]
            g.mesh("Side glass", glass, ring, [list(range(len(ring)))[::s]], False)
            # Subtle flush rubber gasket (much slimmer than a bulky frame!)
            tube("Window seal", black, [p - V((s * .003, 0, 0)) for p in ring], .009, 6, True)

        # Flush black B-pillar between front door glass and rear quarter glass
        g.grid("B pillar", pillar_blk, 4, 8,
               lambda u, v: side_pt(s, -.670 + .180 * u, .948 + .540 * v), s < 0)

        # Wide flush black C-pillar wrapping smoothly from rear quarter glass (-1.03) around to rear glass!
        def c_pillar(u, v):
            z = .948 + .540 * v
            w_side = cabin_side_x(z, -1.35)
            # Match rear glass parabolic back surface smoothly so top corner has zero protruding ear!
            y_rear_edge = -1.552 + .188 * v + .046 * (.88 ** 2)
            if u <= .52:
                f = u / .52
                y = -1.030 + (-1.365 - (-1.030)) * f
                x = s * cabin_side_x(z, y)
            else:
                ang = ((u - .52) / .48) * (pi / 2)
                x_inner = w_side - .155
                x = s * (x_inner + (w_side - x_inner) * cos(ang))
                y = -1.365 + (y_rear_edge - (-1.365)) * sin(ang)
            return (x, y, z)
        g.grid("C pillar wrap", pillar_blk, 12, 10, c_pillar, s < 0)

        # Flush black A-pillar sweeping smoothly up to meet the painted floating roof
        def a_pillar(u, v):
            z = .946 + .542 * v
            y_front = .918 - .538 * v
            y_back = .605 - .312 * v
            y = y_front + (y_back - y_front) * u
            x = s * cabin_side_x(z, y)
            return (x, y, z)
        g.grid("A pillar black", pillar_blk, 4, 10, a_pillar, s > 0)

        # Flush black header band & thin lower waist weatherstrip
        g.grid("Window header", pillar_blk, 10, 2,
               lambda u, v: side_pt(s, -1.35 + 1.65 * u, 1.448 + .040 * v), s < 0)
        tube("Belt weatherstrip", black, [side_pt(s, y, .954) for y in (-1.37, -.55, .60)], .0095, 6)
        tube("Door A jamb", seam, [side_pt(s, .592, .952), side_pt(s, .288, 1.465)], .0030, 5)

        # Cute rounded egg-shaped body-coloured exterior mirrors on compact black stalks
        tube("Mirror stalk", black, [(s * .780, .520, .948), (s * .922, .505, 1.012)], .019, 8)
        m_rot = Matrix.Rotation(-s * .28, 3, 'Z')
        slab("Mirror shell", paint, (s * .952, .482, 1.032), .192, .136, .064, .078, m_rot)
        slab("Mirror lower", black, (s * .952, .475, .992), .166, .048, .022, .064, m_rot)
        slab("Mirror turn", indicator, (s * 1.022, .510, 1.030), .046, .011, .004, .010,
             Matrix.Rotation(-s * .95, 3, 'Z'))
        slab("Mirror glass", chrome, (s * .952, .466, 1.032), .172, .118, .054, .012, m_rot)

    # Front windshield & flush black-framed rear window (clean single-sided optical surface, no rear wiper!)
    for front in (True, False):
        def shield(u, t):
            x_n = 2 * u - 1
            z = .948 + .545 * t + .012 * (1 - x_n * x_n)
            w_half = cabin_side_x(z, .60 if front else -1.45) - (.024 if front else .088)
            x = x_n * w_half
            if front:
                y = .918 - .540 * t - .054 * (x_n * x_n)
            else:
                y = -1.552 + .188 * t + .046 * (x_n * x_n)
            return V((x, y, z))
        g.grid("Windshield" if front else "Rear glass", glass, N, 8, shield, front)
        for u in (0, 1):
            tube("Glass edge", black, [shield(u, t / 8) for t in range(9)], .014, 6)
        for t in (0, 1):
            tube("Glass border", black, [shield(j / N, t) for j in range(N + 1)], .015, 6)
        if not front and not g.MOBILE:
            for k in range(1, 9):
                tube("Demister", rubber, [shield(j / 14, .10 + k * .088) for j in range(1, 14)], .0009, 4)

    # Twin black front wipers
    for x0, x1, y0, y1 in ((.52, -.02, .912, .878), (.06, -.52, .918, .880)):
        tube("Front wiper arm", black, [(x0, y0, .958), ((x0 + x1) * .5, (y0 + y1) * .5 - .008, .982),
                                        (x1, y1, .992)], .008, 6)
        tube("Front wiper blade", rubber, [(x0 - .08, y0 - .008, .974), (x1 - .06, y1 - .008, .996)], .0055, 5)

    # Slim high-mounted LED stop lamp tucked inside top centre of rear glass
    slab("Centre stop", tail, (0, -1.394, 1.438), .255, .018, .008, .010)

    # SEAMLESS BODY-COLOURED FLOATING ROOF SHELL (clean 3cm rolled painted cap over black pillars!)
    def roof_pt(u, v):
        t = 2 * u - 1
        s = 2 * v - 1
        # Map outer perimeter smoothly down onto the black pillar top (z = 1.486) with soft rolled radius
        bevel_u = max(0.0, (abs(t) - .84) / .16)
        bevel_v = max(0.0, (abs(s) - .86) / .14)
        # Span from rear roof lip (-1.390) to front header (+0.395) so painted cap clearly crowns all 4 sides
        y_core = -.498 + .892 * s
        y = y_core - .044 * (t * t) * s
        w_max = cabin_side_x(1.488, y) + .011 - .005 * (bevel_u ** 2)
        x = t * w_max
        dome = .042 * ((1 - min(1.0, t * t)) ** .58) * ((1 - min(1.0, s * s)) ** .40)
        edge_drop = .028 * (bevel_u ** 1.85 + bevel_v ** 1.85)
        z = 1.516 + dome - min(.032, edge_drop)
        return (x, y, z)
    g.grid("Floating roof", paint, N, N, roof_pt)
    for s in SIDES:
        tube("Roof ditch", black, [(s * .555, y, 1.531) for y in (-1.24, .24)], .0038, 5)

    # Tiny authentic rear-roof micro antenna stub
    box("Micro antenna", black, (0, -1.14, 1.564), (.022, .056, .034), .009, -.25)


def round_lamp_front(s):
    """Iconic Changan Lumin circular 'sleepy-eye' headlamp recessed cleanly into the front cheek."""
    cx = s * FRONT_LAMP_X
    cz = FRONT_LAMP_Z
    # Anchor right on the UNCARVED outer skin surface so lamp sits flush (while carved bodywork stays 5.5cm behind!)
    cy = front_base_y(cx, cz) + .002
    yaw = -s * .27
    pitch = -.11
    rot = FRONT @ Matrix.Rotation(yaw, 3, 'Z') @ Matrix.Rotation(pitch, 3, 'X')
    center = V((cx, cy, cz))

    def pt(x, d, z):
        # Local +Y goes inward into lamp housing (FRONT flips +Y to -Y), -d protrudes forward
        return center + rot @ V((x, d, z))

    rad = FRONT_LAMP_R
    n_seg = 28 if g.MOBILE else 44

    # 1. Crisp gloss-black outer bezel barrel (extends 4.2cm back into carved cavity to seal gap completely!)
    g.join_rings("Headlamp barrel", black, [
        [pt((rad + .005) * cos(tau * i / n_seg), .042, (rad + .005) * sin(tau * i / n_seg)) for i in range(n_seg)],
        [pt((rad + .003) * cos(tau * i / n_seg), -.002, (rad + .003) * sin(tau * i / n_seg)) for i in range(n_seg)],
        [pt((rad - .007) * cos(tau * i / n_seg), -.004, (rad - .007) * sin(tau * i / n_seg)) for i in range(n_seg)],
        [pt((rad - .010) * cos(tau * i / n_seg), .028, (rad - .010) * sin(tau * i / n_seg)) for i in range(n_seg)],
    ], flip=True, loop=True, smooth=True)

    # 2. Deep smoked-black interior lamp bowl (sits cleanly inside the carved recess, 100% black!)
    b_r = rad - .010
    b_verts = [pt(0, .032, 0)] + [pt(b_r * cos(tau * i / n_seg), .022,
                                     b_r * sin(tau * i / n_seg)) for i in range(n_seg)]
    b_faces = [(0, i + 1, (i + 1) % n_seg + 1) for i in range(n_seg)]
    g.mesh("Headlamp bowl", black, b_verts, b_faces, True)

    # 3. Bright white LED circular DRL ring hugging the inner black bezel
    drl_r = rad - .014
    tube("Headlamp DRL ring", led,
         [pt(drl_r * cos(tau * i / n_seg), .002, drl_r * sin(tau * i / n_seg)) for i in range(n_seg)],
         .0052, 6, True)

    # 4. SIGNATURE MILKY-WHITE UPPER EYELID (~30% upper chord, straight horizontal bottom cut)
    cut_z = .034
    e_r = rad - .008
    half_x = sqrt(max(.0001, e_r * e_r - cut_z * cut_z))
    a0 = atan2(cut_z, half_x)
    a1 = pi - a0
    arc_n = 18 if g.MOBILE else 30
    top_arc = [(e_r * cos(a0 + (a1 - a0) * i / arc_n),
                e_r * sin(a0 + (a1 - a0) * i / arc_n)) for i in range(arc_n + 1)]
    mid_z = (cut_z + e_r) * .52
    e_verts = [pt(0, -.005, mid_z)] + [pt(x, .001, z) for x, z in top_arc]
    for i in range(1, 9):
        bx = -half_x + 2 * half_x * i / 9
        e_verts.append(pt(bx, -.002, cut_z))
    rl = len(e_verts) - 1
    e_faces = [(0, i + 1, (i + 1) % rl + 1) for i in range(rl)]
    g.mesh("Headlamp eyelid", eyelid, e_verts, e_faces, True)
    tube("Eyelid lash", black, [pt(-half_x, -.003, cut_z), pt(0, -.005, cut_z - .002),
                                pt(half_x, -.003, cut_z)], .0028, 5)

    # 5. Deep smoked main projector lens + gleaming chrome ring + crisp LED pupil
    proj_z = -.012
    tube("Projector chrome rim", chrome,
         [pt(.050 * cos(tau * i / 28), .008, proj_z + .050 * sin(tau * i / 28)) for i in range(28)],
         .0050, 6, True)
    slab("Projector glass", black, pt(0, .009, proj_z), .088, .088, .043, .016, rot)
    slab("Projector hotspot", led, pt(0, .005, proj_z), .036, .036, .017, .007, rot)
    # Subtle lower reflector chrome crescent
    tube("Inner accent arc", chrome,
         [pt(.082 * cos(a), .016, .082 * sin(a)) for a in [(-pi * .82 + pi * .64 * i / 14) for i in range(15)]],
         .0026, 5)


def round_lamp_rear(s):
    """Matching circular Lumin taillamp recessed cleanly into the rear cheek with zero paint clipping!"""
    cx = s * REAR_LAMP_X
    cz = REAR_LAMP_Z
    cy = rear_base_y(cx, cz) - .002
    yaw = s * .22
    pitch = .05
    rot = REAR @ Matrix.Rotation(yaw, 3, 'Z') @ Matrix.Rotation(pitch, 3, 'X')
    center = V((cx, cy, cz))

    def pt(x, d, z):
        # Local -Y points backward out of rear face; +d protrudes backward, -d goes inward
        return center + rot @ V((x, -d, z))

    rad = REAR_LAMP_R
    n_seg = 28 if g.MOBILE else 40

    # 1. Outer deep ruby barrel & luminous ruby outer ring (seals 4cm back into carved cavity!)
    g.join_rings("Tail housing barrel", ruby, [
        [pt((rad + .004) * cos(tau * i / n_seg), -.038, (rad + .004) * sin(tau * i / n_seg)) for i in range(n_seg)],
        [pt((rad + .002) * cos(tau * i / n_seg), .003, (rad + .002) * sin(tau * i / n_seg)) for i in range(n_seg)],
        [pt((rad - .014) * cos(tau * i / n_seg), .004, (rad - .014) * sin(tau * i / n_seg)) for i in range(n_seg)],
        [pt((rad - .016) * cos(tau * i / n_seg), -.026, (rad - .016) * sin(tau * i / n_seg)) for i in range(n_seg)],
    ], flip=False, loop=True, smooth=True)

    # Outer bright glowing red LED ring
    tube("Tail ruby ring", tail,
         [pt((rad - .005) * cos(tau * i / n_seg), .005, (rad - .005) * sin(tau * i / n_seg)) for i in range(n_seg)],
         .0095, 7, True)

    # 2. Inner crisp white/silver accent ring (double-ring signature from real rear photos)
    in_r = rad - .017
    tube("Tail bright ring", eyelid,
         [pt(in_r * cos(tau * i / n_seg), .004, in_r * sin(tau * i / n_seg)) for i in range(n_seg)],
         .0038, 6, True)

    # 3. Deep smoked-ruby inner circular bowl (completely unobstructed!)
    b_r = rad - .018
    b_verts = [pt(0, -.026, 0)] + [pt(b_r * cos(tau * i / n_seg), -.018,
                                      b_r * sin(tau * i / n_seg)) for i in range(n_seg)]
    b_faces = [(0, (i + 1) % n_seg + 1, i + 1) for i in range(n_seg)]
    g.mesh("Tail bowl", black, b_verts, b_faces, True)

    # 4. Matching milky-white upper eyelid
    cut_z = .031
    e_r = rad - .016
    half_x = sqrt(max(.0001, e_r * e_r - cut_z * cut_z))
    a0 = atan2(cut_z, half_x)
    a1 = pi - a0
    arc_n = 16 if g.MOBILE else 26
    top_arc = [(e_r * cos(a0 + (a1 - a0) * i / arc_n),
                e_r * sin(a0 + (a1 - a0) * i / arc_n)) for i in range(arc_n + 1)]
    mid_z = (cut_z + e_r) * .52
    e_verts = [pt(0, .005, mid_z)] + [pt(x, .001, z) for x, z in top_arc]
    for i in range(1, 8):
        bx = -half_x + 2 * half_x * i / 8
        e_verts.append(pt(bx, .003, cut_z))
    rl = len(e_verts) - 1
    e_faces = [(0, (i + 1) % rl + 1, i + 1) for i in range(rl)]
    g.mesh("Tail eyelid", eyelid, e_verts, e_faces, True)

    # 5. Deep red central circular brake lamp core
    tube("Tail core bezel", ruby,
         [pt(.044 * cos(tau * i / 24), -.005, -.014 + .044 * sin(tau * i / 24)) for i in range(24)],
         .006, 6, True)
    slab("Tail brake core", tail, pt(0, -.004, -.014), .078, .078, .038, .012, rot)


def nose_and_tail():
    """Front/rear lamps, 'lumin' badges, curved smiling intake, clean hatch seam, plates & reflectors."""
    g.group = "03  /  Lights and brightwork"

    # ---- FRONT ----
    for s in SIDES:
        round_lamp_front(s)

    # Horizontal pill-shaped gloss-black 'lumin' front badge right on the bonnet crease
    by = front_base_y(0.0, .808) + .005
    slab("Front badge pill", black, (0, by, .808), .224, .045, .021, .016, FRONT)
    lumin_word((0, by + .005, .808), .140, .022, eyelid, FRONT, .0025)

    # Curved smiling lower intake grille (follows front_base_y curvature cleanly inside carved pocket!)
    def grille_pt(x, z, depth_off=0.0):
        return (x, front_base_y(x, z) - depth_off, z)

    # Curved black backing mesh inside the carved smiling intake
    g.grid("Grille backing", black, 18, 6, lambda u, v: (
        (2 * u - 1) * (.405 + .042 * v),
        front_base_y((2 * u - 1) * (.405 + .042 * v), .236 + .144 * v) - .038,
        .236 + .144 * v,
    ), True)
    # Curved smiling surround frame + 2 horizontal bars + side struts
    g_ring = []
    for i in range(15):
        x = -.39 + .78 * i / 14
        g_ring.append(grille_pt(x, .374, .012))
    for i in range(1, 9):
        a = pi / 2 - pi * i / 8
        x = .39 + .056 * cos(a)
        z = .310 + .064 * sin(a)
        g_ring.append(grille_pt(x, z, .012))
    for i in range(1, 15):
        x = .39 - .78 * i / 14
        z = .246 + .009 * ((x / .39) ** 2)
        g_ring.append(grille_pt(x, z, .012))
    for i in range(1, 9):
        a = -pi / 2 - pi * i / 8
        x = -.39 + .056 * cos(a)
        z = .310 + .064 * sin(a)
        g_ring.append(grille_pt(x, z, .012))
    tube("Grille surround", rubber, g_ring, .0085, 6, True)
    for z_bar in (.285, .335):
        tube("Grille bar", rubber, [grille_pt(-.42 + .84 * i / 16, z_bar, .016) for i in range(17)], .008, 6)
    for sx in (-.29, 0.0, .29):
        tube("Grille strut", rubber, [grille_pt(sx, .248 + .124 * j / 6, .022) for j in range(7)], .007, 5)

    # Circular tow-hook cover on right front bumper
    ty = front_base_y(-.42, .422) + .002
    arc("Tow cover", seam, (-.42, ty, .422), .023, .0018, FRONT, n=18)

    # Front licence plate right above the smiling intake
    fy = front_base_y(0.0, .488) + .007
    slab("Front plate frame", rubber, (0, fy, .488), .486, .154, .014, .016, FRONT)
    f_plate = g.mesh("Front plate face", plate, [
        (-x, fy + .005, .488 + dz) for x, dz in [(-.232, -.068), (.232, -.068), (.232, .068), (-.232, .068)]
    ], [(0, 1, 2, 3)], False)
    uv = f_plate.data.uv_layers.new(name="UVMap")
    for item, co in zip(uv.data, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        item.uv = co

    # ---- REAR ----
    for s in SIDES:
        round_lamp_rear(s)

    # Crisp freestanding silver 'lumin' letters directly on the clean rear hatch
    ry_badge = rear_base_y(0.0, .892) - .006
    lumin_word((0, ry_badge, .892), .182, .028, chrome, REAR, .0036)

    # Smoothly rounded continuous rear hatch shut line curving gracefully inside both taillamps!
    hatch_ctrl = [
        (-.600, .958), (-.465, .912), (-.418, .815), (-.418, .695), (-.445, .585),
        (-.365, .560), (0.0, .558), (.365, .560),
        (.445, .585), (.418, .695), (.418, .815), (.465, .912), (.600, .958),
    ]
    hatch_smooth = g.path([(x, z, 0.0) for x, z in hatch_ctrl], 4, closed=False)
    hatch_loop = [(p.x, rear_base_y(p.x, p.y) - .0045, p.y) for p in hatch_smooth]
    tube("Hatch gap", seam, hatch_loop, .0032, 5)
    slab("Hatch release", black, (0, rear_base_y(0.0, .556) - .003, .556), .136, .022, .009, .016, REAR)

    # Rear licence plate inside recessed lower bumper pocket
    py_rear = rear_profile(0.0, .372, True) - .005
    slab("Rear plate frame", rubber, (0, py_rear, .372), .486, .154, .014, .014, REAR)
    r_plate = g.mesh("Rear plate face", plate, [
        (x, py_rear - .005, .372 + dz) for x, dz in [(-.232, -.068), (.232, -.068), (.232, .068), (-.232, .068)]
    ], [(0, 1, 2, 3)], False)
    uv2 = r_plate.data.uv_layers.new(name="UVMap")
    for item, co in zip(uv2.data, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        item.uv = co

    # Pair of discrete rear parking sensors above plate recess
    for s in SIDES:
        sx = s * .295
        arc("Parking sensor", seam, (sx, rear_base_y(sx, .488) - .003, .488), .010, .0016, REAR, n=12)

    # Lower corner reflectors: left solid red, right half crystal-white reverse lamp + half red reflector!
    for s in SIDES:
        rx = s * .535
        rz = .268
        ry = rear_base_y(rx, rz) - .007
        rot_r = REAR @ Matrix.Rotation(s * .16, 3, 'Z')
        slab("Corner reflector frame", black, (rx, ry, rz), .182, .042, .019, .014, rot_r)
        if s < 0:
            slab("Left reflector", ruby, (rx, ry - .004, rz), .166, .030, .014, .008, rot_r)
            slab("Left fog core", tail, (rx, ry - .006, rz), .122, .018, .008, .005, rot_r)
        else:
            # Put lenses cleanly proud of black housing along rotated local -Y
            p_red = V((rx, ry, rz)) + rot_r @ V((.039, -.005, 0))
            p_bak = V((rx, ry, rz)) + rot_r @ V((-.041, -.005, 0))
            slab("Right reflector", ruby, p_red, .086, .029, .013, .008, rot_r)
            slab("Right backup lamp", backup, p_bak, .082, .028, .013, .008, rot_r)


def cabin():
    """Exterior-visible simplified interior with two-tone seats, floating screens, pink dash strap & wheel."""
    g.group = "04  /  Interior"
    for s in SIDES:
        for y in (-.18, -1.04):
            x = s * .365
            box("Seat cushion", seat_light, (x, y + .18, .44), (.54, .46, .115), .050)
            box("Seat bolster", seat_dark, (x, y + .02, .775), (.51, .145, .62), .062, .12)
            box("Seat centre", seat_light, (x, y + .08, .810), (.36, .062, .46), .030, .12)
            box("Headrest", seat_light, (x, y - .03, 1.185), (.265, .125, .205), .055)
            box("Buckle", ruby, (s * .095, y + .14, .525), (.046, .052, .036), .012)
        box("Door card teal", cabin_teal, (s * .735, -.02, .635), (.095, 1.24, .58), .035)
        box("Door card light", seat_light, (s * .690, -.04, .695), (.030, .96, .34), .020)
        box("Quarter trim", seat_dark, (s * .715, -.98, .895), (.135, .68, .125), .032)

    box("Parcel shelf", seat_dark, (0, -1.32, .915), (1.38, .26, .046), .018)
    box("Dashboard body", cabin_teal, (0, .69, .855), (1.46, .42, .185), .052)
    box("Dash pink strap", cabin_pink, (.385, .69, .952), (.058, .34, .024), .010)
    box("Cluster screen", black, (-.365, .592, 1.036), (.210, .026, .130), .015, -.14)
    box("Media screen", black, (.052, .545, 1.046), (.318, .028, .164), .016, -.11)

    g.wheel_label = 'SteeringWheel'
    rot = Matrix.Rotation(PITCH, 3, 'X')
    flat_bottom_rim("Rim", seat_dark, HUB, .172, .170, -.136, .0185, rot, n=32)
    box("Cross spoke", seat_dark, HUB, (.326, .032, .044), .014, PITCH)
    box("Pink bottom spoke", cabin_pink, HUB + rot @ V((0, 0, -.105)), (.052, .024, .072), .010, PITCH)
    box("Airbag hub", cabin_teal, HUB + rot @ V((0, -.016, .008)), (.142, .064, .122), .032, PITCH)
    g.wheel_label = None


def petal_contour(r_in, r_out, half_ang):
    """Build a bold, plump rounded-sector aero blade filling the 14-inch Lumin wheel cover."""
    a_in = half_ang * .68
    a_out = half_ang * .98
    pts = [
        (r_in * cos(-a_in), r_in * sin(-a_in)),
        (r_out * cos(-a_out), r_out * sin(-a_out)),
        (r_out * cos(-a_out * .50), r_out * sin(-a_out * .50)),
        (r_out * cos(0.0), r_out * sin(0.0)),
        (r_out * cos(a_out * .50), r_out * sin(a_out * .50)),
        (r_out * cos(a_out), r_out * sin(a_out)),
        (r_in * cos(a_in), r_in * sin(a_in)),
    ]
    return g.rounded(pts, .26, 3 if g.MOBILE else 5)


def wheels():
    """165/70 R14 tyres with iconic bold black/white 3-petal low-drag Lumin wheel covers & calipers."""
    g.group = "05  /  Wheels"
    g.wheel_label = "Wheel"
    n = 28 if g.MOBILE else 56

    def lathe(mat, profile):
        def point(u, v):
            x, rad = profile[round(v * (len(profile) - 1))]
            return (x, rad * cos(u * tau), rad * sin(u * tau))
        g.grid("Wheel lathe", mat, n, len(profile) - 1, point, wrap=True)

    # Plump 165/70 R14 tyre section (width 0.165 m, outer radius 0.293 m, 3 tread grooves)
    lathe(rubber, [
        (-.078, .178), (-.085, .258), (-.074, .285), (-.060, R),
        (-.034, R), (-.030, R - .005), (-.026, R),
        (-.004, R), (0.000, R - .005), (.004, R),
        (.026, R), (.030, R - .005), (.034, R),
        (.060, R), (.074, .285), (.085, .256), (.086, .212), (.080, .185),
    ])

    # Recessed steel wheel barrel & full-face satin-black 14-inch aero cover base
    lathe(black, [
        (-.074, .002), (-.074, .180), (.076, .188), (.082, .186),
        (.086, .178), (.084, .112), (.088, .048), (.089, .002),
    ])
    lathe(black, [(.078, .188), (.085, .186), (.087, .178), (.082, .175)])

    # ICONIC BOLD 3 WHITE ROUNDED-PETAL AERO BLADES (generous coverage, slim black Y-spokes!)
    contour = petal_contour(.052, .178, .84)
    m_pts = len(contour)
    for k in range(3):
        ang = tau * k / 3.0 + pi / 6.0
        ca, sa = cos(ang), sin(ang)
        cy = sum(p[0] for p in contour) / m_pts
        cz = sum(p[1] for p in contour) / m_pts

        def rot_yz(py, pz, scale=1.0):
            ly = cy + (py - cy) * scale
            lz = cz + (pz - cz) * scale
            return (ly * ca - lz * sa, ly * sa + lz * ca)

        ring_base = [(.082, *rot_yz(py, pz, 1.00)) for py, pz in contour]
        ring_top = [(.091, *rot_yz(py, pz, .95)) for py, pz in contour]
        centre_pt = (.094, *rot_yz(cy, cz, 1.0))
        verts = [centre_pt] + ring_top + ring_base
        faces = []
        for i in range(m_pts):
            ni = (i + 1) % m_pts
            faces.append((0, 1 + i, 1 + ni))
            faces.append((1 + i, 1 + m_pts + i, 1 + m_pts + ni, 1 + ni))
        g.mesh("White aero petal", eyelid, verts, faces, True)

    # Centre black cap with crisp subtle ring and tiny white 'lumin' badge
    lathe(black, [(.086, .045), (.092, .042), (.093, .002)])
    axis = Matrix.Rotation(pi / 2, 3, 'Z')
    lumin_word((.095, 0, 0), .044, .008, eyelid, axis, .0010)

    g.wheel_label = "Caliper"
    box("Brake caliper", seat_dark, (.010, -.105, .012), (.046, .058, .112), .014)
    g.wheel_label = None


def setup_studio():
    """Cycles studio lighting and 8 inspection cameras for visual QA against real photos."""
    g.group = "09  /  Studio"
    sc = g.sc
    sc.world = bpy.data.worlds.new("Lumin Studio")
    sc.world.use_nodes = True
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (.76, .79, .83, 1.0)
    bg.inputs[1].default_value = .45

    floor_mat = g.material("Studio floor", "D6DAE0", .02, .52)
    floor = g.mesh("Studio floor", floor_mat, [(-12, -12, -.001), (12, -12, -.001),
                                               (12, 12, -.001), (-12, 12, -.001)], [(0, 1, 2, 3)], False)
    g.parts[g.roles[floor_mat]].remove(floor)

    def aim(obj, pos, target=(0, 0, .74)):
        obj.location = pos
        obj.rotation_euler = (V(target) - V(pos)).to_track_quat('-Z', 'Y').to_euler()

    for name, pos, target, power, w, h, rgb in [
        ("Key", (-3.0, 3.2, 4.6), (0, .1, .72), 340, 4.2, 2.8, (1.0, .97, .93)),
        ("Fill", (3.8, -1.8, 3.6), (0, -.1, .76), 240, 5.0, 2.4, (.90, .95, 1.0)),
        ("Front rim", (1.6, 5.2, 2.2), (0, 1.3, .72), 180, 3.4, 1.5, (1.0, .99, .96)),
        ("Rear rim", (-1.4, -5.2, 2.4), (0, -1.3, .76), 190, 3.6, 1.6, (.96, .98, 1.0)),
        ("Top softbox", (0, 0, 5.2), (0, 0, .80), 210, 4.5, 2.2, (1.0, 1.0, 1.0)),
    ]:
        lamp = g.link(name, bpy.data.lights.new(name, "AREA"), "09  /  Studio")
        lamp.data.energy = power
        lamp.data.shape = "RECTANGLE"
        lamp.data.size, lamp.data.size_y = w, h
        lamp.data.color = rgb
        aim(lamp, pos, target)

    def cam(name, pos, target=(0, 0, .74), lens=55, ortho=None):
        c = g.link(name, bpy.data.cameras.new(name), "09  /  Studio")
        if ortho is not None:
            c.data.type = "ORTHO"
            c.data.ortho_scale = ortho
        else:
            c.data.type = "PERSP"
            c.data.lens = lens
        aim(c, pos, target)
        return c

    cams = {
        "front": cam("Front 3/4", (-3.4, 4.4, 1.28), (0, .05, .74), 52),
        "rear": cam("Rear 3/4", (3.4, -4.4, 1.32), (0, -.05, .74), 52),
        "nose": cam("Front straight", (0, 5.0, .92), (0, .2, .74), 58),
        "back": cam("Rear straight", (0, -5.0, .92), (0, -.2, .74), 58),
        "side": cam("Side elevation", (-7.0, 0, .77), (0, 0, .77), ortho=3.9),
        "lamp": cam("Headlamp detail", (-1.15, 2.85, .86), (-.35, 1.50, .78), 65),
        "tail": cam("Taillamp detail", (1.25, -2.95, .88), (.30, -1.52, .76), 65),
        "wheel": cam("Wheel detail", (-2.6, .965, .36), (-.735, .965, .293), 65),
    }
    sc.camera = cams["front"]
    sc.render.engine = "CYCLES"
    sc.cycles.samples = 16 if "draft" in ARGS else 32
    sc.cycles.use_denoising = True
    sc.cycles.max_bounces = 4
    sc.render.resolution_x, sc.render.resolution_y = (960, 640) if "draft" in ARGS else (1280, 854)
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    return cams


def bake():
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    bpy.ops.object.select_all(action="DESELECT")
    total = 0
    for name, objects in g.parts.items():
        center = HUB if name == 'SteeringWheel' else V()
        data = batch(name, objects, center, graph)
        role = 'Coachwork' if name == 'HoodPanel' else name
        mat = bpy.data.materials.get(role) or g.material(role, 'FFFFFF', .13, .31, role)
        g.bsdf(mat).inputs["Coat Weight"].default_value = 0
        if name == 'Glass':
            g.bsdf(mat).inputs["Alpha"].default_value = .56
            mat.surface_render_method = "BLENDED"
        data.materials.append(mat)
        if name in ['Wheel', 'Caliper']:
            nodes = [(name + '_' + a + b, (s * TRACK, y, R)) for a, y in zip('FR', AXLES) for s, b in zip(SIDES, 'LR')]
        else:
            nodes = [(name, center)]
        for label, pos in nodes:
            obj = g.link(label, data, "06  /  Game")
            obj.location = pos
            if len(nodes) > 1 and pos[0] < 0:
                obj.scale.x = -1
            obj.select_set(True)
            total += len(data.polygons)
    if total > (40000 if g.MOBILE else 110000):
        raise ValueError(f"Too many triangles: {total}")
    target = g.ROOT / 'public/assets/models' / ('player-lumin-mobile.glb' if g.MOBILE else 'player-lumin.glb')
    bpy.ops.export_scene.gltf(
        filepath=str(target), use_selection=True, export_format="GLB", export_yup=True,
        export_vertex_color="ACTIVE", export_texcoords=True, export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=11,
        export_draco_color_quantization=8)
    print(f"Exported {target.name}, {total:,} triangles, {target.stat().st_size:,} bytes", flush=True)


lower()
canopy()
nose_and_tail()
cabin()
wheels()
if g.GAME:
    bake()
else:
    for role in ("Wheel", "Caliper"):
        for obj in g.parts[role]:
            for s, y in [(-1, AXLES[0]), (-1, AXLES[1]), (1, AXLES[1])]:
                copy = obj.copy()
                obj.users_collection[0].objects.link(copy)
                copy.location = (s * TRACK, y, R)
                copy.scale.x = s
            obj.location = (TRACK, AXLES[0], R)
    cams = setup_studio()
    out = g.ROOT / 'output/Lumin'
    out.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out / 'Lumin.blend'), compress=True)
    for view in ARGS:
        if view in cams:
            g.sc.camera = cams[view]
            g.sc.render.filepath = str(out / f'{view}.png')
            bpy.ops.render.render(write_still=True)
