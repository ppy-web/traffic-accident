"""Braced steel tipper, canvas cover and hinged tailboard."""
from math import sin, pi

from . import geometry as g
from .geometry import (
    LOW, SIDES, amber, black, box, canvas, iron, lod, paint, panel, red, reverse, rubber,
    ruby, side, skin, steel, tail, trim, tube, webbing, white, yellow,
)


def cover():
    # Bowed roof over hoops, with tension folds near the rolled side edges.
    def point(u, v, offset=0):
        x = u * 1.15
        y = -3.682+4.874*v
        a = abs(u)
        fold = sin(16*pi*v+2*u)*.014 + sin(42*pi*v-3*u)*.006
        z = 2.887+.163*(1-u*u)-.137*a**12 + fold*a**3
        z -= .037*sin(pi*5*v)**2*(1-.7*a)
        return (x, y, z+offset)

    nu, nv = lod(36, 20, 60), lod(60, 25, 95)
    us = [2*i/nu-1 for i in range(nu+1)]
    vs = [j/nv for j in range(nv+1)]
    skin("Canvas crown", canvas, [[point(u, v) for u in us] for v in vs])
    for s in SIDES:
        edge = [point(s, v) for v in vs]
        skin("Canvas hem", webbing, [[(x,y,2.711) for x,y,z in edge], edge], flip=s > 0)
        tube("Side rope", webbing, edge, .022)
    for v in (0, 1):
        edge = [point(u, v) for u in us]
        skin("Canvas apron", canvas, [[(x,y,2.716) for x,y,z in edge], edge], flip=v == 1)
        tube("Rolled edge", webbing, edge, .018)
    for i in range(1, 5):
        skin("Tie-down strap", black, [[point(u, i/5+d, .009) for u in us] for d in (-.006,.006)])
        for s in SIDES:
            box("Ratchet", steel, (s*1.166, -3.682+4.874*i/5, 2.765), (.028,.095,.058), .009)


def bed():
    box("Load bed", paint, (0,-1.252,1.313), (2.348,4.959,.217), .025)
    box("Box body", paint, (0,-1.235,2.018), (2.122,4.863,1.349), .038)
    for s in SIDES:
        for z, h in ((1.407,.147),(2.041,.13),(2.684,.158)):
            box("Continuous rail", paint, (s*1.112,-1.239,z), (.156,4.954,h), .014)
        for i in range(9):
            y = -3.626+i*.596
            profile = [(y-.079,1.459), (y+.079,1.459), (y+.057,1.989),
                       (y+.057,2.083), (y+.072,2.629), (y-.072,2.629),
                       (y-.057,2.083), (y-.057,1.989)]
            side("Pressed stake", paint, s*1.054, profile, s*.124, .012)
            if i % 2:
                box("Side retroreflector", amber, (s*1.197,y,1.275), (.026,.129,.048), .008)
        # Tapered shoulders on each pressed recess catch the light below the rails.
        for i in range(8):
            y = -3.328+i*.596
            for z in (1.724,2.354):
                rows = []
                for depth, w, h in ((1.114,.251,.277),(1.071,.199,.224)):
                    rows.append([(s*depth,y+w*a,z+h*b) for a,b in
                                 ((-1,-1),(1,-1),(1,1),(-1,1))])
                skin("Pressed recess", paint, rows, wrap=True, flip=s<0, smooth=False)
                box("Recess floor", paint, (s*1.057,y,z), (.029,.411,.46))
        for i in range(16):
            box("Body conspicuity", red if i % 2 else white, (s*1.193,-3.543+i*.302,1.411),
                (.009,.293,.074))
        side("Cab shield", paint, s*1.052, [(1.002,2.674), (1.223,2.344),
             (1.585,3.197), (2.128,3.251), (2.128,3.37), (1.002,3.349)], s*.117, .018)
    box("Headboard", paint, (0,1.169,2.397), (2.248,.106,1.826), .022)
    box("Headboard cap", paint, (0,1.57,3.302), (2.337,1.129,.111), .022)
    for x in (-.86,-.45,0,.45,.86):
        box("Shield stiffener", paint, (x,1.567,3.358), (.084,1.065,.035), .012)
    for y in (.672, 1.069):
        tube("Access rail", steel, [(-1.151,y,1.265), (-1.244,y,1.282),
             (-1.244,y,2.841), (-1.208,y,2.882), (-1.146,y,2.874), (-1.138,y,2.744)], .019)
    for i in range(5):
        tube("Ladder tread", iron, [(-1.244,.674,1.334+i*.314),(-1.244,1.071,1.334+i*.314)], .021)
    for y in (-3.38,-2.68,-1.98,-1.28,-.58,.12,.82):
        box("Bed crossmember", iron, (0,y,1.188), (2.294,.106,.114), .009)


def gate():
    box("Tailboard", paint, (0,-3.696,2.032), (2.292,.104,1.363), .026)
    for z, h in ((1.385,.167),(2.032,.114),(2.684,.147)):
        box("Gate frame", paint, (0,-3.76,z), (2.344,.141,h), .014)
    for s in SIDES:
        box("Gate jamb", paint, (s*1.101,-3.765,2.023), (.134,.166,1.435), .016)
        box("Gate rib", paint, (s*.38,-3.762,1.735), (.092,.098,.515), .012)
        x = s*.735
        box("Hinge ear", iron, (x,-3.804,1.325), (.153,.087,.359), .014)
        box("Over-centre latch", steel, (x,-3.854,1.38), (.075,.044,.295), .009)
        tube("Lock pin", iron, [(x-.102,-3.842,1.25), (x+.102,-3.842,1.25)], .042)
        for x in (.983,1.123):
            box("Tilt pivot", paint, (s*x,-3.75,2.696), (.061,.188,.261), .018)
        tube("Hinge barrel", iron, [(s*.942,-3.808,2.767), (s*1.177,-3.808,2.767)], .056)
        tube("Hinge cap", steel, [(s*1.178,-3.808,2.767), (s*1.196,-3.808,2.767)], .042)
        for j in range(3):
            x = .479+j*.182
            panel("Chevron", black, -3.747, [(s*x,1.595), (s*(x+.095),1.595),
                  (s*(x+.232),1.897), (s*(x+.137),1.897)], -.005)
        box("Vertical strip", white, (s*1.104,-3.855,2.017), (.072,.009,.955))
        for z in (1.67,2.016,2.362):
            box("Vertical strip", red, (s*1.104,-3.861,z), (.072,.006,.166))
    box("Warning sign rim", iron, (0,-3.75,2.346), (1.942,.043,.449), .019)
    box("Warning sign", yellow, (0,-3.775,2.346), (1.898,.012,.402), .005)
    for x in (-.913, .913):
        for z in (2.196,2.498):
            tube("Sign bolt", steel, [(x,-3.785,z), (x,-3.795,z)], .014, 6)
    for i in range(7):
        box("Tape", red if i%2 else white, ((i-3)*.169,-3.836,1.388), (.164,.011,.075))
    box("Gate press", paint, (0,-3.756,1.735), (.58,.048,.361), .023)
    box("Gate release", iron, (0,-3.794,1.697), (.243,.038,.066), .015)
    tube("Release handle", steel, [(-.088,-3.807,1.708),(-.088,-3.857,1.703),
         (.088,-3.857,1.703),(.088,-3.807,1.708)], .013)


def lights():
    box("Tail light carrier", iron, (0,-3.694,.948), (2.289,.164,.344), .028)
    for s in SIDES:
        box("Rubber apron", rubber, (s*.884,-3.798,.541), (.615,.042,.614), .013)
        box("Light gasket", black, (s*.834,-3.78,.942), (.614,.07,.261), .024)
        for x, m, w in ((.636,reverse,.125), (.823,tail,.229), (1.026,amber,.148)):
            box("Lamp bezel", ruby if m == tail else trim, (s*x,-3.819,.949), (w+.014,.034,.196), .012)
            box("Lens", m, (s*x,-3.846,.949), (w,.033,.161), .014)
            if not LOW:
                for i in (-1, 0, 1):
                    box("Optical rib", m, (s*x,-3.864,.949+i*.041), (w*.93,.009,.012), .004)
        box("Bumper bracket", iron, (s*.483,-3.663,.708), (.112,.141,.581), .01)
    box("Rear protection", iron, (0,-3.811,.483), (2.285,.146,.168), .016)
    for i in range(-6, 7):
        box("Bumper reflector", red if i%2 == 0 else white, (i*.168,-3.888,.485), (.164,.009,.088))


def build():
    g.group = "04  /  Tipper"
    bed()
    g.group = "05  /  Cover"
    cover()
    g.group = "06  /  Tailgate"
    gate()
    lights()
