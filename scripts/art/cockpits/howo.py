"""HOWO 7 tipper with a high cab, four-spoke wheel and a driver-facing switch bank."""
from math import cos, sin, pi, tau
from mathutils import Vector as V, Matrix
from su7 import geometry as g
from .common import (SIDES, FLAT, silver, brushed, gloss, felt, white, cluster, media,
                     mirror, tube, box, slab, display, arc, dial, finish, trim, pedals, vent)

WHEEL = "HOWOWheel"
HUB = V((-.53,3.075,2.268))
PITCH = -.48
EYE = V((-.53,2.45,2.682))
CAMERAS = (
    ("wide",(0,1.458,2.702),(0,3.411,2.146),21),
    ("driver",EYE,(-.53,3.68,2.467),16.1),
    ("controls",(-.669,2.398,2.653),(-.484,3.189,2.269),40),
    ("console",(-.425,2.53,2.55),(.063,3.331,2.146),35),
)
PAINT = g.material("Tangerine enamel","F46721",.29,.27,"Paint")
pad = g.material("Graphite vinyl","484D51",.03,.61,"Nappa")
granite = g.material("Basalt panel","62666B",.08,.52,"Nappa")
ash = g.material("Dove grey","999994",.03,.49,"Nappa")
trimBlack = g.material("Black ABS","22272B",.01,.49,"Nappa")
rim = g.material("Leather rim","222528",.04,.49,"Nappa")
rubber = g.material("Rubber key","32363C",.04,.55,"Nappa")
wood = g.material("Burl strip","83442A",.25,.36,"Hardware")
red = g.material("Emergency red","D53D2A",.04,.38,"Hardware")
amber = g.material("Amber LED","FFB442",.08,.29,"LightGuide",1.35)
green = g.material("Green LED","76EAAB",.06,.23,"LightGuide",1.3)
TILT = Matrix.Rotation(-.27,3,'X')


def steering():
    g.group = "02  /  Steering"
    g.wheel_label = WHEEL
    def p(t,r=.229):
        return V((r*cos(t),0,r*sin(t)))
    tube("Truck rim",rim,[p(i*tau/96) for i in range(96)],.023,14,True)
    for s in SIDES:
        tube("Horizontal spoke",pad,[(s*.073,.014,.018),(s*.162,.01,.034),
                                      (s*.218,.003,.056)],.042,10)
        tube("Lower spoke",rim,[(s*.043,.011,-.064),(s*.101,.008,-.117),
                                 (s*.148,.001,-.165)],.036,10)
        tube("Grip return",rim,[(s*.195,.004,.017),(s*.206,.002,.076),
                                 (s*.189,0,.118)],.026,10)
        slab("Horn pad",rim,(s*.166,-.032,.031),.09,.062,.015,.027)
        trim("Horn pad seam",rubber,(s*.166,-.033,.031),.087,.059,.014,.0017)
        for i in (-1,0,1):
            x=s*.166+i*.02
            slab("Horn rib",pad,(x,-.036,.031),.012,.039,.005,.009)
        tube("Horn icon",silver,[(s*.16,-.037,.027),(s*.168,-.037,.024),
             (s*.168,-.037,.038),(s*.16,-.037,.035)],.0012,4,True)
        tube("Stitch",pad,[(s*.093,-.045,-.081),(s*.109,-.044,-.06),
                            (s*.116,-.043,.069)],.002)
    slab("Hub casing",rim,(0,-.035,-.024),.245,.204,.052,.083)
    slab("Hub pad",pad,(0,-.048,-.024),.238,.198,.048,.049)
    trim("Airbag seam",rim,(0,-.049,-.024),.226,.187,.045,.0017)
    # Triangular CNHTC crest with the central wedge and base bar.
    for dx,m in ((.03,brushed),(.024,silver)):
        tube("Triangular crest",m,[(0,-.052,.044),(-dx,-.052,-.012),(dx,-.052,-.012)],.0024,6,True)
    tube("Centre wedge",silver,[(0,-.052,.037),(-.003,-.052,-.006),(.014,-.052,-.006)],.0027)
    # Compact raised lettering beneath the crest.
    for j,points in enumerate([[(4,5),(0,5),(0,0),(4,0)],[(0,0),(0,5),(4,0),(4,5)],
                                [(0,0),(0,5),(0,3),(4,3),(4,5),(4,0)],
                                [(0,5),(4,5),(2,5),(2,0)],[(4,5),(0,5),(0,0),(4,0)]]):
        tube("CNHTC",brushed,[((6*j+x-14)*.002,-.051,z*.002-.032) for x,z in points],.00094,5)
    g.wheel_label = None


def panel():
    # Local coordinates on the angled centre stack keep the rocker faces coplanar.
    rot=Matrix.Rotation(-.295,3,'Z') @ Matrix.Rotation(-.126,3,'X')
    def p(x,z,y=0):
        return V((.079,3.255,2.16))+rot@V((x,y,z))
    slab("Wraparound panel",granite,p(0,0),.659,.348,.036,.243,rot)
    trim("Panel return",pad,p(0,0,-.001),.647,.336,.031,.004,rot)
    slab("Recessed bank",trimBlack,p(-.103,.039,-.003),.387,.185,.013,.03,rot)
    for row in range(2):
        for i in range(7):
            x,z=-.265+i*.054,.087-.086*row
            hazard=(i==3 and row==0)
            m=red if hazard else (pad if i>=5 and row else rubber)
            slab("Rocker",m,p(x,z,-.014),.046,.074,.006,.014,rot)
            if row and i>=5:
                continue
            def stroke(points,mat=white):
                tube("Switch glyph",mat,[p(x+a,z+b,-.016) for a,b in points],.00145,4)
            if hazard:
                stroke([(-.013,-.009),(0,.013),(.013,-.009),(-.013,-.009)])
            elif row:
                stroke([(-.012,.011),(-.012,-.009),(-.012,0),(.012,0),(.012,-.009),(.012,.011)])
                stroke([(-.005,.006),(.005,-.006)])
            elif i<3:
                stroke([(-.003,.01),(.007,.009),(.011,0),(.007,-.009),(-.003,-.01),(-.003,.01)])
                for k in (-1,0,1):
                    stroke([(-.015,k*.007-.003),(-.008,k*.007)])
            else:
                stroke([(-.012,-.005),(-.006,-.005),(.009,-.012),(.009,.012),(-.006,.005),(-.012,.005)])
            stroke([(-.009,.025),(.009,.025)],amber if (row or i==3) else green)
            stroke([(-.015,-.024),(.015,-.024)],trimBlack)
    # Vertical HVAC unit with an amber status LCD, presets and real louvres.
    slab("HVAC tower",trimBlack,p(.16,.012,-.004),.117,.248,.009,.017,rot)
    display("HVAC",media,p(.16,.079,-.009),.106,.078,rot,.006)
    for i in range(3):
        for s in SIDES:
            pt=p(.16+s*.024,.016-.041*i,-.012)
            slab("Climate key",granite,pt,.04,.028,.006,.013,rot)
            tube("White mark",white,[pt+rot@V((x,-.002,0)) for x in (-.009,.009)],.0014)
    vent(p(.264,.049,-.007),.062,.154,rot,True)
    tube("24 volt socket",red,[p(.267,-.084,-.009),p(.267,-.084,-.024)],.023,18)
    tube("Socket insert",felt,[p(.267,-.084,-.024),p(.267,-.084,-.035)],.017,18)
    slab("Radio",felt,p(-.1,-.098,-.006),.31,.073,.009,.012,rot)
    slab("Radio LCD",gloss,p(-.11,-.089,-.009),.169,.034,.004,.006,rot)
    for i in range(6):
        x=-.193+.033*i
        slab("Preset",granite,p(x,-.122,-.011),.026,.012,.003,.009,rot)
        tube("Station bar",amber,[p(x,-.096,-.012),p(x,-.089+.009*cos(i),-.012)],.002)
    for x in (-.222,.024):
        tube("Tuning",brushed,[p(x,-.094,-.007),p(x,-.094,-.034)],.02,16)
    tube("Burl belt",wood,[p(-.308,-.153,-.004),p(.308,-.153,-.004)],.009,7)


def dash():
    g.group="01  /  Cab fascia"
    box("Engine wall",pad,(0,3.627,1.927),(2.21,.379,.713),.065)
    box("Top shelf",pad,(0,3.612,2.257),(2.171,.269,.111),.044)
    box("Outer bolster",granite,(.752,3.375,2.055),(.675,.453,.449),.041)
    box("Passenger lid",pad,(.725,3.14,2.096),(.56,.029,.213),.012)
    box("Latch",trimBlack,(.724,3.121,2.162),(.138,.027,.032),.012)
    tube("Burl insert",wood,[(.42,3.131,1.995),(1.041,3.131,1.995)],.009,7)
    vent((.986,3.11,2.119),.09,.19,None,True)
    box("Driver knee panel",granite,(-.652,3.415,1.995),(.854,.379,.455),.044)
    box("Pedal cover",trimBlack,(-.554,3.29,1.812),(.486,.184,.141),.041)
    # A raised hood for the two main gauges and four small auxiliary gauges.
    slab("Instrument hood",pad,(-.53,3.349,2.313),.722,.315,.088,.298,TILT)
    # Recess the front cover by stepping its cockpit-facing lip forward.
    slab("Instrument bezel",trimBlack,(-.53,3.326,2.329),.581,.241,.055,.063,TILT)
    display("Six dial cluster",cluster,(-.53,3.308,2.337),.464,.181,TILT,.028)
    for s in SIDES:
        x=-.53+s*.294
        vent((x,3.297,2.292),.067,.16,TILT,True)
        tube("Combination switch",rim,[(-.53+s*.053,3.168,2.194),
                                      (-.53+s*.271,3.104,2.21)],.011,9)
        tube("Wiper stalk",trimBlack,[(-.53+s*.21,3.123,2.207),
                                      (-.53+s*.285,3.101,2.211)],.019,11)
        for i in range(3):
            a=.24+i*.012
            tube("Stalk ridge",silver,[(-.53+s*a,3.114-i*.003,2.209),
                                        (-.53+s*(a+.002),3.114-i*.003,2.209)],.0194,10)
    tube("Column",rim,[(-.53,3.211,1.998),(-.53,3.094,2.248)],.062,11)
    for s in SIDES:
        box("Demister",trimBlack,(s*.622,3.546,2.314),(.377,.085,.013),.005)
        for i in range(4):
            box("Demist fin",granite,(s*.622,3.522+i*.016,2.321),(.347,.005,.006))
    panel()
    pedals(1.693,3.246,-.53)
def tunnel():
    g.group="03  /  Raised engine tunnel"
    box("Floor",trimBlack,(0,2.642,1.50),(2.211,1.997,.121),.045)
    box("Tunnel",granite,(0,2.509,1.676),(.592,1.487,.292),.083)
    box("Storage tray",trimBlack,(0,2.807,1.83),(.551,.613,.097),.034)
    box("Recess",felt,(0,2.949,1.879),(.462,.249,.009),.004)
    for s in SIDES:
        x=s*.163
        tube("Cup well",felt,[(x,2.689,1.866),(x,2.689,1.882)],.079,24)
        arc("Cup lip",pad,(x,2.689,1.881),.079,.008,FLAT,24)
    # Gaiter, dog-leg shaft and mechanical shift knob.
    x=-.177
    for i in range(5):
        tube("Bellows",rim,[(x,2.449,1.804+i*.027),(x,2.449,1.826+i*.027)],.099-i*.014,16)
    tube("Gear lever",brushed,[(x,2.449,1.925),(x,2.45,2.015),(-.232,2.451,2.126)],.016,10)
    box("Splitter",rim,(-.234,2.45,2.144),(.092,.083,.09),.038)
    box("Range rocker",red,(-.234,2.41,2.126),(.047,.011,.026),.005)
    for s in SIDES:
        box("Seat",pad,(s*.556,2.384,1.855),(.571,.581,.168),.073)


def frame():
    g.group = "04  /  Cab frame"
    for s in SIDES:
        def p(x,y,z):
            return V((s*x,y,z))
        box("Door shell",PAINT,p(1.118,2.787,1.788),(.074,1.411,.483),.021)
        box("Door trim",granite,p(1.069,2.787,1.79),(.094,1.398,.441),.034)
        box("Sill",trimBlack,p(1.072,2.814,2.001),(.112,1.397,.059),.023,-.046)
        box("Elbow pad",pad,p(1.018,2.651,1.88),(.126,.63,.137),.043)
        box("Latch",brushed,p(1.015,3.059,1.841),(.038,.168,.054),.015)
        for i in range(2):
            box("Window control",rim,p(.993,2.811+.052*i,1.953),(.035,.041,.016),.006)
        tube("Door flange",PAINT,[p(1.111,3.489,1.94),p(1.072,3.397,3.021)],.059,10)
        tube("Window rubber",trimBlack,[p(1.096,3.457,1.94),p(1.049,3.369,3.019)],.042,10)
        tube("A pillar",ash,[p(1.058,3.544,1.944),p(1.005,3.423,3.015)],.074,12)
        tube("Grab handle",trimBlack,[p(1.036,3.424,2.171),p(1.008,3.322,2.215),
                                      p(.979,3.274,2.734),p(1.009,3.369,2.771)],.021,9)
        for z in (2.159,2.774):
            box("Mount",pad,p(1.03,3.394,z),(.064,.095,.078),.014)
        tube("Mirror carrier",trimBlack,[p(1.117,3.56,2.956),p(1.323,3.588,2.96),
             p(1.382,3.579,2.88),p(1.382,3.576,1.98),p(1.291,3.566,1.898),
             p(1.125,3.553,1.898)],.029,8)
        rot=Matrix.Rotation(-s*.34,3,'Z')
        for z,h,crop in ((2.597,.57,(.255,1,.5)),(2.178,.216,(.57,.74,.37))):
            slab("Twin mirror case",trimBlack,p(1.363,3.503,z),.288,h,.043,.116,rot)
            display("Mirror",mirror,p(1.363,3.482,z),.256,h-.038,rot,.036,crop)
        # Two parked pantograph blades.
        tube("Wiper root",rim,[p(.863,3.653,2.037),p(.641,3.668,2.261),p(.517,3.67,2.318)],.012)
        tube("Blade",trimBlack,[p(.898,3.669,2.323),p(.14,3.669,2.337)],.009)
    box("Roof",ash,(0,2.639,3.094),(2.257,1.933,.165),.039)
    box("Overhead bins",granite,(0,3.198,3.045),(2.098,.391,.153),.049)
    for s in SIDES:
        box("Bin lid",pad,(s*.563,2.993,3.055),(.719,.047,.112),.018)
        box("Release",trimBlack,(s*.563,2.958,3.03),(.118,.034,.029),.009)
        box("Visor",ash,(s*.574,3.136,2.972),(.693,.31,.037),.013,.085)
    slab("Overhead head unit",trimBlack,(0,2.979,3.039),.321,.103,.013,.055)
    box("Radio slot",felt,(0,2.975,3.051),(.192,.01,.016))


def build():
    dash()
    steering()
    tunnel()
    frame()
    finish(WHEEL,HUB,PITCH)
