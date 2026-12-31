"""HW76 short sleeper cab, swept glass and the stepped HOWO 7 fascia."""
from math import cos, sin, pi

from . import geometry as g
from .geometry import (
    SIDES, LOW, amber, black, box, chrome, glass, iron, led, lod, paint, panel, rubber,
    seat, side, skin, steel, trim, tube,
)


def windshield():
    # Front bows outward at the centre and recedes into the rounded A-posts.
    def pos(t, z, extra=0):
        return (t*(1.111-.052*(z-1.92)), 3.754-.133*(z-1.92)-.088*t**4+extra, z)

    n = lod(24, 12, 36)
    ts = [2*i/n-1 for i in range(n+1)]
    skin("Laminated windshield", glass, [[pos(t, z) for t in ts] for z in (1.908, 3.014)], flip=True)
    for z, r in ((1.925, .029), (2.985, .036)):
        tube("Screen seal", black, [pos(t, z) for t in ts], r)
    for s in SIDES:
        tube("Screen seal", black, [pos(s*.99, z) for z in (1.93, 3.01)], .026)
        tube("A pillar", paint, [pos(s*1.005, z, -.06) for z in (1.865, 3.05)], .073, lod(12, 7))
        x = s*.5
        tube("Wiper spindle", trim, [(x, 3.75, 1.89), (x, 3.805, 1.92)], .035)
        tube("Wiper linkage", black, [(x, 3.8, 1.92), (x-.1, 3.8, 1.953), (x-.29, 3.783, 2.03)], .014)
        tube("Wiper blade", trim, [pos((x+d)/1.11, 2.017-d*.065, .042) for d in (-.44, 0, .36)], .018)
    # Sunshade follows the glass curvature, with small marker lamps at its upper edge.
    rows = []
    for y, z, width in ((3.617, 3.145, 1.093), (3.76, 3.124, 1.136),
                        (3.821, 2.943, 1.155), (3.787, 2.93, 1.155), (3.61, 3.11, 1.093)):
        rows.append([(width*t, y-.153*t**4, z-.023*t*t) for t in ts])
    skin("Brow", trim, rows, smooth=False)
    for x in (-.89, 0, .89):
        y = 3.782-.153*(x/1.136)**4
        box("Clearance lamp gasket", black, (x, y, 3.077), (.151, .052, .055), .016)
        box("Clearance lamp", amber, (x, y+.023, 3.077), (.12, .025, .034), .012)
    if not LOW:
        for i in range(7):
            x = (i-3)*.331
            tube("Brow fastener", iron, [(x, 3.767-.1*x**4, 2.988), (x, 3.824-.1*x**4, 2.988)], .013)


def doors(s):
    # Separate metal stampings around the open window, with a short sleeper aft.
    side("Sleeper", paint, s*.99, [(1.46, 1.626), (2.305, 1.626), (2.30, 3.067),
                                   (1.52, 3.053)], s*.149, .048)
    side("Front post", paint, s*1.056, [(3.418, 1.803), (3.682, 1.803), (3.544, 3.04),
                                        (3.298, 3.04)], s*.091, .035)
    side("Waist", paint, s*1.072, [(2.16, 1.582), (3.62, 1.582), (3.55, 1.848),
                                   (2.283, 2.019)], s*.08, .014)
    window = [(2.258, 2.016), (3.406, 1.867), (3.467, 1.898), (3.339, 2.922),
              (3.275, 2.96), (2.287, 2.96), (2.252, 2.899)]
    g.mesh("Door glass", glass, [(s*1.135, y, z) for y, z in window],
           [tuple(range(len(window)))[::s]])
    tube("Window rubber", black, [(s*1.154, y, z) for y, z in window], .03, loop=True)
    tube("Quarter light", trim, [(s*1.135, 3.217, 1.902), (s*1.135, 3.119, 2.958)], .018)
    box("Rain deflector", trim, (s*1.159, 2.817, 2.925), (.065, 1.157, .085), .028)
    box("Door pull", black, (s*1.163, 2.377, 1.851), (.048, .217, .075), .022)
    box("Handle", iron, (s*1.183, 2.377, 1.868), (.025, .177, .022), .009)
    tube("Lock", steel, [(s*1.148, 2.344, 1.772), (s*1.164, 2.344, 1.772)], .016)
    for z, h in ((2.482, .808), (1.688, .403)):
        box("Sleeper reveal", paint, (s*1.139, 1.854, z), (.039, .476, h), .018)
        box("Sleeper press", paint, (s*1.153, 1.854, z), (.025, .425, h-.063), .012)
    tube("Door gap", trim, [(s*1.148, y, z) for y, z in
         [(2.186, 2.99), (2.186, 1.76), (2.16, 1.695), (2.16, 1.156), (2.24, 1.124)]], .006, 4)
    tube("Swage line", paint, [(s*1.149, 2.18, 1.631), (s*1.158, 3.617, 1.631)], .019, 5)
    for z in (.442, .761, 1.055):
        box("Entry tread", paint, (s*1.017, 3.32, z), (.354, .546, .069), .02)
        box("Grip", trim, (s*1.042, 3.32, z+.039), (.309, .478, .022), .009)
        if not LOW:
            for i in range(7):
                box("Grip rib", steel, (s*1.073, 3.13+i*.061, z+.053), (.226, .017, .009))
    box("Entry riser", iron, (s*.884, 3.32, .759), (.093, .523, .68), .024)
    box("Entry cheek", paint, (s*1.006, 3.052, .714), (.32, .052, .614), .015)
    # The fender encloses the front tire without a solid block through the wheel well.
    angles = [-.125+(pi+.25)*i/lod(24, 12) for i in range(lod(24, 12)+1)]
    arc = [(2.47+.579*cos(a), .51+.579*sin(a)) for a in angles]
    outer = [(2.47+.675*cos(a), .51+.675*sin(a)) for a in angles]
    side("Wheel arch", paint, s*.825, arc + outer[::-1], s*.388, .018)
    side("Wing", paint, s*.858, [(3.182, 1.139), (3.10, .506)] + arc[1:-1] +
         [(1.864, .735), (1.466, .735), (1.466, 1.241), (3.182, 1.241)], s*.282, .009)
    box("Front mud flap", rubber, (s*1.015, 1.841, .428), (.362, .039, .472), .01)
    box("Side repeater", amber, (s*1.16, 1.82, 1.321), (.039, .12, .052), .013)
    # Twin mirror heads and a bent cantilever.
    tube("Mirror cradle", trim, [(s*1.13, 3.54, 2.967), (s*1.301, 3.583, 2.956),
         (s*1.387, 3.591, 2.845), (s*1.387, 3.591, 1.937),
         (s*1.312, 3.561, 1.812), (s*1.114, 3.52, 1.812)], .032)
    for z, h in ((2.597, .571), (2.178, .215)):
        box("Mirror shell", trim, (s*1.363, 3.577, z), (.289, .174, h), .067)
        box("Mirror silver", chrome, (s*1.363, 3.485, z), (.253, .014, h-.05), .006)
    if s > 0:
        tube("Kerb mirror arm", trim, [(1.074,3.449,3.036), (1.261,3.456,3.141),
             (1.341,3.51,3.145), (1.357,3.573,3.078)], .018)
        box("Kerb mirror", trim, (1.356,3.579,3.056), (.185,.247,.077), .034)
        box("Kerb mirror glass", chrome, (1.356,3.579,3.015), (.158,.21,.009), .004)


def grille():
    box("Bumper", paint, (0, 3.662, .687), (2.373, .285, .595), .046)
    box("Bumper core", trim, (0, 3.378, .711), (1.786, .413, .532), .045)
    box("Lower valance", iron, (0, 3.593, .385), (2.184,.265,.066), .02)
    box("Engine cowl", paint, (0, 3.58, 1.258), (2.31, .321, .725), .058)
    box("Upper apron", paint, (0, 3.555, 1.766), (2.319, .402, .292), .06)
    panel("Cooling stack", black, 3.699, [(-.981,1.636), (.981,1.636),
          (.639,.886), (-.639,.886)], .106, .031)
    for s in SIDES:
        for i in range(2):
            box("Fascia joint", trim, (s*1.153,3.59,1.578+i*.052), (.015,.041,.043), .005)
        panel("Cheek", paint, 3.667, [(s*.95,1.618), (s*1.156,1.618), (s*1.173,1.124),
              (s*.761,1.124)], .136, .04)
        panel("Air slot", black, 3.747, [(s*.752,1.122), (s*1.137,1.122),
              (s*1.137,1.015), (s*.708,1.015)], .038, .012)
    for i in range(3):
        w = .93-i*.101
        z = 1.563-i*.222
        # Turn the ends upwards where each slat meets the chamfered side cheek.
        profile = [(w,z), (w-.168,z), (w-.202,z-.039), (w-.251,z-.049),
                   (-w+.251,z-.049), (-w+.202,z-.039), (-w+.168,z), (-w,z),
                   (-w+.05,z-.116), (-w+.103,z-.148), (w-.103,z-.148), (w-.05,z-.116)]
        panel("Swept grille slat", paint, 3.775, profile, .08, .014)
    if not LOW:
        for x in range(-17, 18):
            h = .619-.38*max(0, abs(x)-14)/3
            box("Radiator fin", iron, (x*.048, 3.809, 1.61-h/2), (.009, .011, h))
    panel("Lower intake", black, 3.785, [(-.552,.775), (.552,.775), (.493,.543),
          (.426,.502), (-.426,.502), (-.493,.543)], .038, .018)
    for z in (.575, .635, .695):
        box("Intake louver", iron, (0,3.828,z), (.94, .018, .014))
    for s in SIDES:
        outline = [(.645,.689), (.706,.921), (1.126,.958), (1.132,.688)]
        for k, y, m in ((1.1,3.783,paint), (1.,3.808,black), (.928,3.821,chrome), (.817,3.831,iron)):
            panel("Headlamp bezel", m, y, [(s*(.9+(x-.9)*k),.809+(z-.809)*k)
                  for x,z in outline], .022, .01)
        for j, x in enumerate((.772, .915, 1.047)):
            r = (.058, .069, .048)[j]
            for k, y, m in ((1,3.851,chrome), (.78,3.859,trim), (.63,3.865,led if j < 2 else amber)):
                tube("Optic", m, [(s*x,y,.806+j*.006), (s*x,y+.012,.806+j*.006)], r*k, lod(16, 8))
        if not LOW:
            for i in range(4):
                box("Reflector flute", chrome, (s*(.759+i*.091),3.855,.731), (.065,.009,.012))
        box("Fog light pocket", black, (s*.88,3.798,.551), (.458,.044,.137), .022)
        box("Fog light housing", chrome, (s*.961,3.827,.551), (.214,.02,.104), .009)
        box("Fog light", led, (s*.961,3.838,.551), (.157,.013,.065), .006)
        for z in (.532, .574):
            box("Fog intake", iron, (s*.758,3.828,z), (.196,.017,.013))


def build():
    g.group = "01  /  Cab"
    box("Cab pan", paint, (0,2.535,1.406), (2.291,2.163,.574), .06)
    box("Bulkhead", paint, (0,1.528,2.17), (2.24,.143,1.776), .045)
    box("Sleeper lining", seat, (0,1.611,2.474), (2.131,.047,1.093), .022)
    box("Roof gutter", paint, (0,2.53,3.034), (2.305,2.191,.156), .062)
    box("Roof crown", paint, (0,2.544,3.107), (2.212,2.024,.144), .066)
    for x in (-.75,-.5,-.25,0,.25,.5,.75):
        box("Roof channel", paint, (x,2.483,3.175), (.067,1.477,.024), .012)
    for s in SIDES:
        doors(s)
    windshield()
    g.group = "02  /  Fascia"
    grille()
    g.group = "03  /  Interior"
    box("Fascia pad", trim, (0,3.313,1.893), (2.138,.615,.211), .065)
    box("Sleeper bunk", seat, (0,1.844,1.959), (2.07,.503,.157), .048)
    for s in SIDES:
        box("Seat cushion", seat, (s*.538,2.586,1.87), (.604,.581,.194), .076)
        box("Back rest", seat, (s*.538,2.247,2.166), (.58,.223,.813), .093)
        box("Head restraint", trim, (s*.538,2.226,2.65), (.382,.181,.236), .07)
    tube("Steering column", trim, [(-.53,3.25,1.863), (-.53,2.946,2.113)], .052)
    g.hub = "SteeringWheel"
    tube("Steering rim", black, [(-.53+.237*cos(i*pi/12),2.946+.203*sin(i*pi/12),
         2.113+.118*sin(i*pi/12)) for i in range(24)], .021, loop=True)
    box("Wheel pad", trim, (-.53,2.945,2.112), (.45,.108,.075), .023)
    g.hub = None
