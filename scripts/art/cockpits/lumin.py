"""Changan Lumin (糯玉米) first-person cockpit.

Based on public production interior photography:
- Two-tone misty teal / light-grey sculpted dashboard with signature pink stitched strap on passenger side
- Floating 7-inch rounded-rectangle digital cluster + floating 10.25-inch widescreen centre touchscreen
- Full-width concealed air-vent slot above a satin-silver HVAC bar (blue-ringed start button, twin knurled dials,
  6 vertical capsule buttons, standalone red hazard switch)
- Flat-bottom 3-spoke steering wheel with teal rounded-square airbag, white 'lumin' emblem, and signature pink bottom spoke
- Gloss-black central island with chrome rotary R/N/D gear selector, E/S mode button, twin window switches, lock toggle
"""
from math import sin, cos, pi, tau
from mathutils import Matrix, Vector as V
from su7 import geometry as g
from .common import (SIDES, box, slab, rect, tube, arc, trim, display, pedals, finish,
                     mirror, media, cluster, silver, brushed, felt, white, gloss)

WHEEL = "LuminWheel"
HUB = V((-.365, .36, .965))
PITCH = -.24
EYE = V((-.365, -.22, 1.258))
CAMERAS = (
    ("wide", (0, -.68, 1.22), (0, .74, .90), 24),
    ("driver", EYE, (-.365, .82, 1.07), 17),
    ("controls", (-.26, -.16, 1.18), (.04, .52, .85), 29),
    ("console", (-.24, -.26, 1.14), (0, .20, .58), 38),
)

# Default Moss Green (苔绿) exterior clearcoat used for visible bonnet and mirror caps.
PAINT = g.material("Moss Green", "A7D7B8", .16, .29, "Paint")

# Lumin cabin palette calibrated from production interior photos.
teal_dash = g.material("Lumin Teal", "3B8793", .04, .48, "Nappa")
teal_deep = g.material("Lumin Deep Teal", "255C66", .04, .52, "Nappa")
ivory = g.material("Porcelain White", "E8ECF0", .04, .46, "Nappa")
mist_grey = g.material("Mist Grey Cloth", "B7C0C5", .02, .72, "Nappa")
charcoal = g.material("Charcoal Rim", "23282E", .05, .44, "Nappa")
pink_accent = g.material("Sakura Strap", "D8989D", .04, .48, "Nappa")
stitch = g.material("Warm Stitch", "8F565D", .02, .62, "Nappa")
satin_silver = g.material("Satin Silver Bar", "B6C0C8", .58, .30, "Hardware")
blue_glow = g.material("Start Ring Glow", "47B0FF", .05, .25, "LightGuide", .95)
red_warn = g.material("Hazard Red", "D6323A", .05, .30, "LightGuide", .55)
guide = g.material("Lumin Cyan Glow", "58D4FF", .04, .30, "LightGuide", .75)

# Rounded modern geometric lowercase-style 'lumin' strokes matching production badging.
LUMIN_STROKES = {
    'L': [(.08, 1.0), (.08, .22), (.16, .08), (.32, .02), (.92, .02)],
    'U': [(.06, .95), (.06, .26), (.16, .08), (.34, .02), (.66, .02), (.84, .08), (.94, .26), (.94, .95)],
    'M': [(.04, .02), (.04, .74), (.12, .92), (.26, .98), (.42, .92), (.50, .74), (.50, .02),
          (.50, .74), (.58, .92), (.74, .98), (.88, .92), (.96, .74), (.96, .02)],
    'I': [(.50, .02), (.50, .96)],
    'N': [(.08, .02), (.08, .72), (.18, .92), (.38, .98), (.66, .98), (.84, .90), (.92, .72), (.92, .02)],
}


def lumin_word(center, width, height, material, rotation=None, thickness=None):
    """Build crisp 3D 'lumin' lettering in the local XZ plane."""
    rot = rotation or Matrix.Identity(3)
    letters = "LUMIN"
    weights = [0.76, 0.92, 1.24, 0.44, 0.92]
    gap = 0.22
    total = sum(weights) + gap * (len(letters) - 1)
    scale = width / total
    r = thickness if thickness is not None else height * .105
    cursor = -width * .5
    for ch, w_rel in zip(letters, weights):
        lw = w_rel * scale
        pts = [V(center) + rot @ V((cursor + u * lw, 0, (v - .5) * height))
               for u, v in LUMIN_STROKES[ch]]
        tube("Lumin " + ch, material, pts, r, 5)
        cursor += lw + gap * scale


def flat_bottom_rim(name, m, center, rx, rz, flat_z, t, rot=None, n=64):
    """Flat-bottom steering wheel rim contour."""
    mat = rot or Matrix.Identity(3)
    pts = []
    for i in range(n):
        a = tau * i / n
        x = rx * cos(a)
        z = rz * sin(a)
        if z < flat_z:
            z = flat_z + (z - flat_z) * .28
        pts.append(V(center) + mat @ V((x, 0, z)))
    return tube(name, m, pts, t, 8, True)


def smooth_slab(name, m, center, w, h, r, d, rotation=None, seg=8):
    """High-smoothness rounded plate for close-up interior consoles."""
    rotation = rotation or Matrix.Identity(3)
    contour = rect(w, h, r, seg)
    n = len(contour)
    bevel = min(r * .35, d * .32, .005)
    rings = [[V(center) + rotation @ V((x * sc, dep, z * sc_h)) for x, z in contour]
             for sc, sc_h, dep in ((1 - 2 * bevel / w, 1 - 2 * bevel / h, 0), (1, 1, bevel), (1, 1, d))]
    faces = [tuple(range(n)), tuple(reversed(range(2 * n, 3 * n)))]
    for j in (0, n):
        for i in range(n):
            a, b = j + i, j + (i + 1) % n
            faces.append((a, a + n, b + n, b))
    return g.mesh(name, m, [p for ring in rings for p in ring], faces, True)


def wheel():
    g.wheel_label = WHEEL
    flat_bottom_rim("Rim", charcoal, (0, 0, 0), .172, .170, -.136, .0185, n=64)
    for s in SIDES:
        for i in range(5):
            a = .16 + i * .05
            arc("Thumb grip", felt, (s * .172 * cos(a), 0, .170 * sin(a)), .0188, .0009,
                Matrix.Rotation(-s * a, 3, 'Y') @ Matrix.Rotation(pi / 2, 3, 'X'), n=12)
        box("Spoke core", charcoal, (s * .108, .004, .002), (.112, .034, .052), .014, s * .02)
        slab("Control cluster", gloss, (s * .114, -.016, .002), .068, .044, .014, .012)
        trim("Control frame", silver, (s * .114, -.018, .002), .060, .036, .011, .0016)
        for j in (-1, 0, 1):
            box("Switch bar", white, (s * (.102 + j * .014), -.019, .002), (.007, .002, .002))
    # Signature wide flat pink third spoke at the bottom ("pink tongue").
    box("Bottom spoke core", charcoal, (0, .008, -.104), (.054, .030, .086), .010)
    slab("Pink tongue", pink_accent, (0, -.012, -.108), .050, .072, .016, .016)
    trim("Pink tongue rim", silver, (0, -.014, -.108), .044, .064, .013, .0015)
    # Rounded-square teal airbag pad with centred white 'lumin' badge.
    slab("Airbag pad", teal_dash, (0, -.032, .008), .142, .122, .038, .064)
    trim("Airbag crease", teal_deep, (0, -.033, .008), .128, .108, .033, .0014)
    lumin_word((0, -.035, .012), .074, .015, white, Matrix.Identity(3), .0015)
    g.wheel_label = None


def dash():
    # Sculpted rounded upper dashboard in Lumin Teal (front face at y = 0.490, top at z = 0.966).
    box("Dash upper", teal_dash, (0, .715, .898), (1.52, .45, .135), .054)
    box("Dash lower", teal_deep, (0, .728, .668), (1.50, .38, .225), .048)

    # Signature seamless wrapped pink stitched leather strap hugging the rounded upper dash nose & crown.
    strap_arc = []
    # Wrap smoothly around the front-top radius of Dash upper (centre y=0.544, z=0.912, r=0.056)
    for i in range(10):
        ang = pi + (pi / 2) * (i / 9)  # from front-facing (pi) up to top (3*pi/2 -> sin=-1)
        # Wait: front is -Y, top is +Z! Use angle from 0 (-Y) to pi/2 (+Z)
        a = (pi / 2) * (i / 9)
        strap_arc.append((.544 - .057 * cos(a), .912 + .057 * sin(a)))
    # Continue straight back along the top of the dash towards the windshield
    for i in range(1, 9):
        strap_arc.append((.544 + .365 * (i / 8), .969))
    # Build clean continuous ribbon with slightly crowned edges
    def strap_pt(u, v):
        idx = v * (len(strap_arc) - 1)
        i0 = min(len(strap_arc) - 2, int(idx))
        f = idx - i0
        y = strap_arc[i0][0] * (1 - f) + strap_arc[i0 + 1][0] * f
        z = strap_arc[i0][1] * (1 - f) + strap_arc[i0 + 1][1] * f
        t = 2 * u - 1
        x = .385 + t * .034
        # Soft crown height along outward normal (approximate +Z on top, -Y on front)
        lift = .0055 * (1 - t * t)
        ny = max(0.0, (.544 - y) / .057)
        nz = max(0.0, (z - .912) / .057)
        norm = max(.001, (ny * ny + nz * nz) ** .5)
        return (x, y - lift * ny / norm, z + lift * nz / norm)
    g.grid("Pink dash strap", pink_accent, 8, len(strap_arc) - 1, strap_pt)
    for side_x in (-.027, .027):
        s_pts = [(.385 + side_x, y - .0025 * max(0.0, (.544 - y) / .057),
                  z + .0025 * max(0.0, (z - .912) / .057)) for y, z in strap_arc]
        tube("Strap stitch", stitch, s_pts, .0016, 4)

    # Full-width concealed horizontal air-vent slot.
    slab("Vent channel", felt, (0, .504, .845), 1.46, .042, .012, .036)
    for z in (.836, .854):
        box("Vent vane", charcoal, (0, .501, z), (1.42, .008, .004))
    for x in (-.54, -.10, .14, .54):
        slab("Vent tab", silver, (x, .498, .845), .030, .009, .003, .008)

    # Satin-silver full-width HVAC fascia bar directly beneath the vent slot.
    slab("Silver fascia bar", satin_silver, (0, .499, .774), 1.46, .092, .018, .032)

    # Left: blue-ringed circular START ENGINE STOP push button.
    start_pos = (-.175, .494, .774)
    slab("Start surround", gloss, start_pos, .054, .054, .026, .014)
    arc("Start glow ring", blue_glow, (-.175, .492, .774), .023, .0026, n=28)
    slab("Start cap", charcoal, (-.175, .491, .774), .038, .038, .018, .008)
    box("Start text", white, (-.175, .489, .774), (.018, .002, .006))

    # Centre: recessed oval HVAC pod with twin chrome-knurled rotary dials + 3x2 vertical capsule buttons.
    slab("HVAC recess", brushed, (.032, .497, .774), .295, .072, .034, .012)
    for x_dial in (-.078, .142):
        slab("Dial base", gloss, (x_dial, .492, .774), .054, .054, .026, .016)
        arc("Dial chrome ring", silver, (x_dial, .486, .774), .024, .0036, n=28)
        slab("Dial face", satin_silver, (x_dial, .485, .774), .040, .040, .019, .010)
        box("Dial mark", charcoal, (x_dial, .482, .782), (.004, .003, .010))
    for col in (-1, 0, 1):
        cx = .032 + col * .038
        slab("Key capsule", satin_silver, (cx, .491, .774), .029, .056, .014, .010)
        box("Key divider", charcoal, (cx, .489, .774), (.024, .002, .002))
        for dz in (-.013, .013):
            box("Key glyph", charcoal, (cx, .489, .774 + dz), (.012, .002, .003))

    # Right: standalone vertical capsule red hazard warning button.
    slab("Hazard frame", charcoal, (.228, .494, .774), .036, .058, .014, .010)
    slab("Hazard button", ivory, (.228, .491, .774), .028, .050, .011, .008)
    box("Hazard tri", red_warn, (.228, .488, .774), (.012, .002, .012))

    # Lower USB / 12V tray clearly protruding forward from the lower dash slope (unburied!).
    tray_rot = Matrix.Rotation(.12, 3, 'X')
    slab("Power tray", charcoal, (.045, .526, .622), .172, .058, .015, .028, tray_rot)
    arc("12V cap", silver, (-.008, .520, .622), .015, .0025, tray_rot, n=20)
    box("USB port", felt, (.026, .521, .622), (.014, .008, .022))
    slab("Aux pocket", felt, (.082, .521, .622), .062, .026, .008, .014, tray_rot)

    # 7-inch floating digital cluster: cleanly framed inside the upper steering wheel opening!
    c_rot = Matrix.Rotation(-.14, 3, 'X')
    box("Cluster stand", charcoal, (-.365, .625, .958), (.145, .062, .058), .012)
    display("Digital cluster", cluster, (-.365, .592, 1.036), .208, .128, c_rot, .015)

    # 10.25-inch floating wide central infotainment touchscreen cleanly seated on top of the dash!
    m_rot = Matrix.Rotation(-.11, 3, 'X')
    box("Media plinth", charcoal, (.052, .588, .945), (.250, .072, .048), .014)
    display("Infotainment", media, (.052, .545, 1.046), .316, .162, m_rot, .016)

    # Steering column and stalks.
    tube("Column", charcoal, [HUB + V((0, .045, -.01)), (-.365, .645, .825)], .052, 22)
    for s in SIDES:
        tube("Stalk", charcoal, [(-.365, .48, .958), (-.365 + s * .168, .455, .974)], .0105)
    pedals(.365, .845, -.365)

    # Central tunnel island with high-smoothness gloss-black top, chrome R/N/D rotary shifter, E/S & window switches.
    box("Tunnel base", teal_dash, (0, .08, .385), (.215, .86, .195), .046)
    smooth_slab("Shifter island", gloss, (0, .205, .494), .162, .355, .068, .026, Matrix.Rotation(-pi / 2, 3, 'X'), 10)
    tube("Shifter collar", silver, [(0, .300, .494), (0, .300, .526)], .036, 32)
    tube("Shifter cap", satin_silver, [(0, .300, .525), (0, .300, .533)], .031, 32)
    slab("ES mode", silver, (0, .236, .506), .042, .022, .006, .010, Matrix.Rotation(-pi / 2, 3, 'X'))
    for sx in (-.024, .024):
        slab("Window switch", silver, (sx, .165, .509), .030, .046, .008, .012, Matrix.Rotation(-pi / 2, 3, 'X'))
    slab("Lock rocker", silver, (0, .102, .506), .058, .024, .008, .010, Matrix.Rotation(-pi / 2, 3, 'X'))
    tube("Handbrake", charcoal, [(0, -.12, .45), (0, -.01, .53)], .017, 12)
    tube("Handbrake button", silver, [(0, -.01, .53), (0, .006, .54)], .011, 10)


def frame():
    box("Footwell", felt, (0, .945, .58), (1.58, .05, .64))
    box("Carpet", felt, (0, .02, .25), (1.62, 1.92, .055))
    box("Headliner", ivory, (0, -.36, 1.495), (1.36, 1.82, .062), .024)
    box("Sun header", ivory, (0, .46, 1.482), (1.36, .12, .066), .026)
    # Exterior bonnet top visible through windshield (driven by live garage paint!).
    box("Hood", PAINT, (0, 1.24, .878), (1.48, .66, .062), .034, -.21)
    for s in SIDES:
        tube("A pillar trim", ivory, [(s * .735, .895, .935), (s * .610, .385, 1.485)], .046, 12)
        tube("Door seal", charcoal, [(s * .700, .900, .935), (s * .572, .388, 1.485)], .015, 10)
        box("Door upper", teal_dash, (s * .765, -.02, .620), (.110, 1.38, .720), .044)
        box("Door inner white", ivory, (s * .712, -.05, .695), (.038, 1.02, .420), .024)
        box("Door armrest", mist_grey, (s * .680, -.04, .655), (.108, .58, .072), .030)
        box("Door pull", silver, (s * .706, .20, .840), (.024, .118, .026), .010)
        box("B pillar", charcoal, (s * .722, -.58, 1.190), (.115, .105, .650), .026)
        tube("Mirror stalk", charcoal, [(s * .785, .515, .945), (s * .945, .505, 1.015)], .022, 10)
        rot = Matrix.Rotation(-s * .30, 3, 'Z')
        slab("Mirror cover", PAINT, (s * .972, .475, 1.032), .212, .148, .068, .074, rot)
        display("Side mirror", mirror, (s * .972, .465, 1.032), .198, .132, rot, .058)
    tube("Rear-view post", charcoal, [(0, .475, 1.472), (0, .445, 1.385)], .012)
    display("Mirror", mirror, (0, .422, 1.378), .224, .068, Matrix.Rotation(-.15, 3, 'Z'), .016)


def build():
    frame()
    dash()
    wheel()
    finish(WHEEL, HUB, PITCH)
