"""Ladder chassis, sprung axles and dished 10-stud wheels."""
from math import cos, sin, tau

from . import geometry as g
from .geometry import (
    AXLES, LOW, GAME, SIDES, black, box, chrome, iron, lod, red, rubber,
    skin, steel, trim, tube, white,
)


def chassis():
    g.group = "07  /  Chassis"
    for s in SIDES:
        box("Longeron", iron, (s*.462,-.035,.951), (.149,7.222,.342), .015)
        box("Subframe", trim, (s*.463,-1.103,1.133), (.129,5.079,.101), .009)
        for y in (-1.286, .927):
            box("Sideguard post", iron, (s*1.092,y,.817), (.074,.074,.693), .009)
        for z in (.526, .864):
            box("Sideguard", red, (s*1.119,-.155,z), (.076,2.393,.089), .01)
            for y in (-.812,.462):
                box("Safety white", white, (s*1.16,y,z), (.009,.556,.078))
        for y in (-1.32,1.01):
            box("Sideguard end", red, (s*1.118,y,.694), (.075,.074,.417), .009)
        box("Tandem fender", rubber, (s*.888,-2.7,1.096), (.593,2.24,.082), .033)
        tube("Fender lip", trim, [(s*1.168,-3.787,.846), (s*1.168,-3.78,1.018),
             (s*1.168,-3.684,1.089), (s*1.168,-1.71,1.089), (s*1.168,-1.584,1.003),
             (s*1.168,-1.562,.842)], .032)
        box("Splash shield", rubber, (s*.878,-1.585,.707), (.593,.041,.735), .013)
        for y in (2.47, -2.17, -3.25):
            for k in range(lod(3, 1)):
                box("Leaf spring", trim, (s*.512,y,.654+.039*k), (.12,.785+.115*k,.036))
    for y in (2.47,-2.17,-3.25):
        tube("Axle", iron, [(-1.026,y,.51),(1.026,y,.51)], .106, 12)
        tube("Differential", trim, [(-.191,y,.51),(.191,y,.51)], .199, 12)
    tube("Prop shaft", iron, [(0,2.53,.674),(0,-3.25,.51)], .062)
    box("Engine sump", trim, (0,2.733,.894), (1.381,1.525,.579), .086)
    box("Diesel tank", steel, (-.833,-.16,.792), (.54,2.018,.628), .114)
    for y in (-.825,.494):
        box("Tank band", iron, (-.833,y,.792), (.559,.092,.645), .025)
    tube("Fuel cap", black, [(-.948,.206,1.082),(-.948,.206,1.142)], .085)
    box("Battery carrier", trim, (.838,.485,.797), (.54,.838,.594), .062)
    for z in (.647,.954):
        tube("Air reservoir", iron, [(.881,-1.23,z),(.881,-.021,z)], .153, lod(16, 8))
    tube("Exhaust", steel, [(.368,1.938,.757),(.754,1.493,.69),(1.137,1.417,.559)], .084)
    tube("Exhaust bore", black, [(1.128,1.419,.562),(1.14,1.417,.558)], .069)
    tube("Hydraulic ram", steel, [(0,1.346,1.135),(0,1.346,2.943)], .099)
    tube("Hoist cylinder", iron, [(0,1.346,1.135),(0,1.346,2.312)], .138)


def wheel(label):
    """A tandem hub owns both its tires. Only FR and RR need baking for the GLB."""
    g.group = "08  /  " + label
    g.hub = "Wheel_" + label
    x, y, z = AXLES[label]
    s = 1 if x > 0 else -1
    front = label[0] == 'F'
    n = lod(40, 24, 64)

    def p(axial, r, a):
        return (x+s*axial, y+r*cos(a), z+r*sin(a))

    def lathe(name, m, profile, count=n):
        skin(name, m, [[p(d, r, tau*i/count) for i in range(count)] for d,r in profile],
             wrap=True, flip=s < 0)

    def cap(name, m, a, d, r, angle=0, radius=0, count=12):
        tube(name, m, [p(a, radius, angle), p(d, radius, angle)], r, count)

    for offset in ([0] if front else [0, -.298]):
        profile = [(-.1,.282),(-.139,.325),(-.145,.404),(-.127,.48),(-.108,.507)]
        if not LOW and not offset:
            for t in (-.068,0,.068):
                profile += [(t-.007,.51),(t-.005,.497),(t+.005,.497),(t+.007,.51)]
        else:
            profile += [(0,.51)]
        profile += [(.108,.507),(.127,.48),(.144,.414),(.144,.354),(.13,.307),(.103,.282)]
        lathe("12.00 radial", rubber, [(a+offset,r) for a,r in profile], n if not offset else lod(24, 16, 48))
        if offset:
            cap("Inner rim", iron, offset-.122, -.081, .301, count=lod(20, 12, 36))
    if not LOW:
        for r in (.337, .432):
            lathe("Sidewall bead", trim, [(.141,r-.003),(.148,r),(.141,r+.003)])
        for i in range(lod(36, 0, 64)):
            a = tau*i/lod(36, 0, 64)
            skin("Shoulder notch", black, [[p(d,r,a+b+f) for d,r,b in
                 ((.082,.51,0),(.11,.508,.012),(.13,.475,.031),(.139,.448,.033))]
                 for f in (0,.016)], flip=s > 0, smooth=False)
    # Front positive offset and rear recessed steel dishes have distinct silhouettes.
    dish = .127 if front else .008
    lathe("Rim well", steel, [(-.127,.306),(.119,.306),(.142,.296),(.143,.276),
                              (.117,.268),(dish-.038,.25),(dish,.213),(dish,.115)])
    lathe("Polished lip", chrome, [(.133,.305),(.148,.30),(.15,.289),(.14,.286)])
    cap("Brake drum", iron, -.127, dish-.041, .27, count=lod(24, 16, 40))
    cap("Reduction hub", steel, dish-.045, dish+.046, .122, count=lod(20, 12, 32))
    cap("Hub cap", iron, dish+.045, dish+.062, .091, count=lod(16, 10, 24))
    cap("Hub medallion", chrome, dish+.061, dish+.07, .066, count=lod(16, 10, 24))
    for i in range(10):
        a = tau*i/10
        cap("Vent", black, dish-.012, dish+.002, .034, a, .202, lod(10, 6, 16))
        cap("Lug nut", chrome, dish, dish+.026, .018, a+tau/20, .144, 6)
        if not LOW:
            cap("Stud", iron, dish+.026, dish+.033, .01, a+tau/20, .144, 6)
    g.hub = None


def build():
    chassis()
    for label in (("FR","RR") if GAME else AXLES):
        wheel(label)
