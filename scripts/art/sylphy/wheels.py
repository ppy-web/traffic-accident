"""195/60 R16 tyre and ten-window turbine casting. Units are millimetres."""
from math import cos, sin, pi
from .badges import letters
from .mesh import AXLES, RADIUS, V, n, grid, fan, box, LOW, BLACK, DARK, sample


def wheel():
    c = V(AXLES["FL"])
    part = "Wheel_FL"
    count = n(52, 24)

    def pt(x, r, angle):
        return c+V((x, r*cos(angle), r*sin(angle)))

    def lathe(section, steps=count):
        # Profiles go from the face out over the tread and down the inside.
        angles = sample(0, 2*pi, steps)[:-1]
        rows = [[pt(x, r, a) for a in angles] for x, r, _ in reversed(section)]
        colors = [shade for _, _, shade in reversed(section) for _ in angles]
        grid(part, rows, None, colors, True)

    tyre = [(77, 193, BLACK), (89, 213, "141518"), (95, 234, "202124"),
            (97.5, 258, "242527"), (96, 284, "1D1E21"), (92, 302, "25272B"),
            (84, 315, "18191C"), (68, RADIUS, "25262A"), (-68, RADIUS, "242528"),
            (-85, 314, "191A1D"), (-97.5, 271, "1D1E20"),
            (-92, 219, "191A1D"), (-73, 193, BLACK), (77, 193, BLACK)]
    if LOW:
        tyre = [tyre[i] for i in (0, 1, 3, 5, 7, 8, 10, 12, 13)]
    lathe(tyre)
    if not LOW:
        for x, r in [(95, 232), (97, 278)]:
            lathe([(x, r-2, "111317"), (x+1.2, r, "383A3E"), (x, r+2, "17191B")])
        for x in [-52, -18, 18, 52]:
            lathe([(x+4, RADIUS+.12, BLACK), (x-4, RADIUS+.12, BLACK)])
        for a in sample(0, 2*pi, 39)[:-1]:
            for sign in (-1, 1):
                grid(part, [[pt(x*sign, r, a+da+dy) for x, r, da in
                             [(49, 320.5, 0), (69, 320.4, .014), (85, 315, .03), (94, 299, .04)]]
                            for dy in (0, .013)], (0, cos(a), sin(a)), BLACK)
        # Embossed section and speed rating wrap around the actual wheel,
        # including the reversed instance on the opposite side.
        letters("195/60R16 89H", lambda u, v: pt(97.9+.064*v, 249+v, pi/2-u/249),
                (1, 0, 0), 177, 13, 1.9, "404148", part)

    lathe([(-80, 188, "0E0F11"), (54, 188, "1A1D22"), (70, 195, "80868A"),
           (86, 212, "DBDFE2"), (89, 218, "CACFD2"), (86, 222, "737479"),
           (80, 223, "212229")], n(50, 30))
    lathe([(35, 2, DARK), (36, 97, "383B40"), (39, 103, "7A7A76"),
           (38, 151, "888985"), (34, 154, "383C40"), (22, 154, "202223")], n(32, 18))
    lathe([(91, 1, "BCC1C5"), (93, 31, "E1E4E5"), (89, 35, "898F96"),
           (83, 54, "BDC1C5"), (86, 76, "959AA1")], n(40, 20))

    # Each opening has a splayed cast return and a narrow machined lip.
    # The outside ring of one sector meets both neighbours along the blades.
    da = pi/10
    opening = [(82, -.051), (90, -.162), (119, -.215), (162, -.213),
               (197, -.193), (203, -.156), (204, 0), (203, .171),
               (197, .194), (158, .226), (119, .228), (90, .151), (82, .048)]
    border = [(71, -.10), (71, -da), (119, -da), (163, -da), (211, -da),
              (213, -.157), (213, 0), (213, .157), (211, da), (163, da),
              (119, da), (71, da), (71, .10)]
    if LOW:
        indices = (0, 1, 2, 4, 6, 8, 10, 11, 12)
        opening, border = [[shape[i] for i in indices] for shape in (opening, border)]

    def cast(x, r, a):
        sweep = .174-.268*(max(r-70, 0)/144)**1.36
        return pt(x, r, a+sweep)

    for i in range(10):
        a = pi/2+i*pi/5-.073
        def shoulder(r):
            return 87+10*sin(pi*(r-70)/144)
        outer = [cast(shoulder(r), r, a+u) for r, u in border]
        lip, bevel, throat, face, shade = [], [], [], [], []
        for r, u in opening:
            # Alternate apertures reach into the five recesses between lugs.
            r -= max(0, (119-r)*.38)*(i%2)
            lip.append(cast(shoulder(r)-1.4, r, a+u))
            bevel.append(cast(76, r+(145-r)*.11, a+u*.85))
            throat.append(cast(58, r+(145-r)*.2, a+u*.77))
            face.append("F2F3F2" if u < 0 else "BAC0C7")
            shade.append("969FA7" if u < 0 else "72777B")
        grid(part, [outer, lip], (1, 0, 0), ["C6CCD1"]*len(outer)+face, True)
        rings = [lip, throat] if LOW else [lip, bevel, throat]
        colors = shade+([] if LOW else ["999EA3"]*len(bevel))+["34383E"]*len(throat)
        grid(part, rings, (1, 0, 0), colors, True)
    # Five lug recesses, hex bolt heads, valve and central medallion.
    for a in sample(pi/2, 2.5*pi, 5)[:-1]:
        center = pt(0, 55, a)
        def ring(radius, x, sides):
            return [center+V((x, radius*cos(u), radius*sin(u)))
                    for u in sample(0, 2*pi, sides)[:-1]]
        if LOW:
            fan(part, ring(16, 88, 6), (1, 0, 0), "52565B")
        else:
            grid(part, [ring(18, 88, 10), ring(16, 90, 10), ring(12, 87, 10)],
                 (1, 0, 0), ["CED3D7"]*10+["EBEDF0"]*10+["3D4248"]*10, True)
            grid(part, [ring(12, 87, 6), ring(10, 92, 6), ring(7, 94, 6)],
                 (1, 0, 0), ["42474B"]*6+["D2D6D9"]*6+["F0F3F6"]*6, True)
        fan(part, ring(10 if LOW else 7, 94, 6), (1, 0, 0), "C3C8CC")
    lathe([(96, 1, BLACK), (96, 27, "181A1D"), (98, 29, "D4D7DA"),
           (93, 33, "43464A")], n(20, 10))
    lathe([(98, 16, "676B6E"), (100, 20, "E5E6E7"), (98, 22, "66696C")], n(18, 9))
    box(part, c+V((100, 0, 0)), (4, 47, 9), "C1C5C8")
    if not LOW:
        letters("NISSAN", lambda u, v: c+V((102.7, u, v)), (1, 0, 0),
                36, 5, 1.1, BLACK, part)
        box(part, pt(79, 185, 1.5*pi), (25, 9, 10), DARK)


def build():
    wheel()
    for key, pos in AXLES.items():
        box("BrakePad_"+key, V(pos)+V((48 if pos[0] > 0 else -48, 121, 0)),
            (35, 56, 114), "616468", n(9, 0))
