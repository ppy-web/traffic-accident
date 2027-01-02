"""Hongguang MINI EV. Ivory fascia, body-coloured bezels and compact LCD."""
from math import sin, cos, pi, tau
from mathutils import Matrix, Vector as V
from su7 import geometry as g
from .common import (SIDES, box, slab, tube, arc, trim, display, pedals, finish,
                     mirror, media, cluster, silver, brushed, felt, white, gloss)

WHEEL = "MiniWheel"
HUB = V((-.32, .35, 1.022))
PITCH = -.24
EYE = V((-.32, -.247, 1.306))
CAMERAS = (
    ("wide", (0,-.66,1.25), (0,.75,.92), 25),
    ("driver", EYE, (-.32,.8,1.11), 17),
    ("controls", (-.26,-.17,1.23), (-.08,.52,.87), 29),
)
PAINT = g.material("Avocado", "90D2B2", .16,.31,"Paint")
ivory = g.material("Cream","F7F0DC",.05,.46,"Nappa")
slate = g.material("Slate","303D41",.04,.57,"Nappa")
fabric = g.material("Teal weave","516364",.01,.74,"Nappa")
guide = g.material("Guide","98FFCB",.04,.3,"LightGuide",.7)


def emblem(center, width, material, rotation):
    # Five separate raised facets, read from the front of the badge.
    for coords in [((-.5,.13),(-.34,.13),(-.18,-.08),(-.34,-.026)),
                   ((-.305,.13),(-.135,.13),(-.01,-.14),(-.155,-.085))]:
        for s in SIDES:
            contour = [(s*x,z) for x,z in coords]
            facet(center, width, material, rotation, contour if s>0 else contour[::-1])
    facet(center,width,material,rotation,[(-.097,.13),(0,.17),(.097,.13),(0,-.082)])


def facet(center,width,material,rotation,coords):
    verts = [V(center)+rotation@V((x*width,0,z*width)) for x,z in coords]
    g.mesh("Enamel",material,verts,[(3,2,1,0)],False)


def wheel():
    g.wheel_label = WHEEL
    arc("Rim",slate,(0,0,0),.17,.018,n=64)
    for s in SIDES:
        for i in range(7):
            a = .14+i*.042
            arc("Thumb grip",fabric,(s*.17*cos(a),0,.17*sin(a)),.0184,.0008,
                Matrix.Rotation(-s*a,3,'Y')@Matrix.Rotation(pi/2,3,'X'),n=14)
        box("Spoke",slate,(s*.108,0,-.009),(.115,.036,.049),.014,s*.025)
        slab("Ivory spoke",ivory,(s*.112,-.019,-.008),.085,.036,.011,.012)
        for i in range(3):
            slab("Button",gloss,(s*(.09+i*.022),-.022,-.007),.019,.023,.006,.006)
            box("Legends",white,(s*(.09+i*.022),-.023,-.007),(.008,.001,.0015))
    slab("Horn pad",slate,(0,-.033,0),.155,.132,.046,.072)
    trim("Perimeter",brushed,(0,-.034,0),.142,.119,.044,.0014)
    emblem((0,-.036,.007),.08,silver,Matrix.Identity(3))
    g.wheel_label = None


def round_vent(x):
    center = V((x,.517,.866))
    slab("Round bezel",PAINT,center,.098,.098,.048,.019)
    arc("Vent edge",silver,center,.042,.002)
    slab("Duct",felt,center+V((0,-.002,0)),.079,.079,.039,.012)
    for j in range(-3,4):
        box("Louver",brushed,(x,.512,.866+j*.01),(.074*(1-(j/4)**2)**.5,.006,.003),.001)
    slab("Tab",ivory,(x,.506,.866),.025,.009,.004,.01)


def dash():
    box("Dash top",slate,(0,.736,.907),(1.393,.42,.112),.043)
    box("Lower dash",slate,(0,.744,.705),(1.376,.354,.276),.05)
    slab("Cream fascia",ivory,(0,.532,.838),1.357,.195,.061,.10)
    box("Accent line",PAINT,(0,.528,.787),(1.25,.012,.012),.005)
    for x in [-.592,-.117,.159,.592]:
        round_vent(x)
    rot = Matrix.Rotation(-.15,3,'X')
    box("Instrument stand",slate,(-.32,.608,.982),(.193,.092,.094),.019)
    slab("Pod",PAINT,(-.32,.594,1.069),.324,.152,.036,.092,rot)
    display("Digital cluster",cluster,(-.32,.588,1.069),.311,.14,rot,.032)
    display("Radio",media,(.021,.521,.866),.151,.067,Matrix.Identity(3),.011)
    for j in range(6):
        x = .021+(j-2.5)*.023
        slab("Radio control",slate,(x,.52,.816),.021,.013,.003,.01)
        box("Radio glyph",white,(x,.518,.816),(.008,.002,.002))
    for i in range(3):
        x = (i-1)*.108
        slab("Air dial",gloss,(x,.519,.717),.083,.083,.041,.07)
        arc("Alloy bezel",silver,(x,.515,.717),.037,.003)
        box("Index",guide,(x,.511,.745),(.004,.006,.012))
    for row in range(3):
        for col in range(20):
            box("Dash grille",fabric,(.234+.015*col,.531,.854+.012*row),(.009,.003,.004))
    tube("Column",slate,[HUB+V((0,.04,-.01)),(-.32,.649,.854)],.054,22)
    for s in SIDES:
        tube("Stalk",slate,[(-.32,.47,1.01),(-.32+s*.165,.443,1.025)],.011)
    pedals(.398,.829,-.32)
    box("Tunnel",slate,(0,.025,.44),(.193,.97,.192),.041)
    tube("Selector",silver,[(0,.197,.533),(0,.197,.578)],.049,24)
    tube("Gear dial",gloss,[(0,.197,.579),(0,.197,.588)],.043,24)


def frame():
    box("Footwell",felt,(0,.919,.607),(1.41,.045,.63))
    box("Carpet",felt,(0,0,.273),(1.47,1.84,.055))
    box("Lining",ivory,(0,-.376,1.54),(1.29,1.72,.066),.024)
    box("Sun strip",slate,(0,.471,1.531),(1.345,.11,.07),.029)
    box("Hood",PAINT,(0,1.135,.892),(1.37,.55,.059),.026,-.18)
    for s in SIDES:
        tube("Pillar",ivory,[(s*.687,.886,.937),(s*.604,.437,1.54)],.047,12)
        tube("Seal",slate,[(s*.652,.89,.937),(s*.565,.44,1.54)],.015,10)
        box("Door",slate,(s*.688,-.013,.626),(.104,1.39,.703),.042)
        box("Door insert",ivory,(s*.636,-.02,.855),(.029,1.04,.145),.013)
        box("Armrest",fabric,(s*.603,-.03,.686),(.122,.61,.079),.032)
        box("Pull",silver,(s*.613,.186,.857),(.023,.135,.023),.009)
        box("B pillar",slate,(s*.648,-.56,1.212),(.111,.098,.663),.026)
        tube("Mirror stalk",slate,[(s*.711,.497,.965),(s*.86,.536,1.052)],.022,10)
        rot = Matrix.Rotation(-s*.33,3,'Z')
        slab("Mirror cover",PAINT,(s*.87,.502,1.078),.221,.145,.048,.079,rot)
        display("Side mirror",mirror,(s*.87,.491,1.078),.21,.131,rot,.042)
    tube("Rear-view post",slate,[(0,.517,1.52),(0,.483,1.435)],.013)
    display("Mirror",mirror,(0,.461,1.428),.23,.074,Matrix.Rotation(-.18,3,'Z'),.015)


def build():
    frame()
    dash()
    wheel()
    finish(WHEEL,HUB,PITCH)
