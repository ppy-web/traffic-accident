"""MAEXTRO V800. Ivory leather, saddle, walnut and the crystal controller."""
from math import cos, sin, pi, tau
from mathutils import Vector as V, Matrix
from su7 import geometry as g
from .common import (SIDES, FLAT, silver, brushed, gloss, felt, white, cluster, media,
                     mirror, tube, box, slab, display, arc, dial, finish, trim, pedals, vent)

WHEEL = "V800Wheel"
HUB = V((-.411,1.314,1.159))
PITCH = -.39
EYE = V((-.411,.658,1.513))
CAMERAS = (
    ("wide",(0,-.237,1.527),(0,1.48,1.126),23),
    ("driver",EYE,(-.411,1.63,1.364),16.6),
    ("controls",(-.574,.74,1.365),(-.35,1.366,1.168),46),
    ("console",(-.278,.466,1.326),(0,1.011,.868),40),
)
PAINT = g.material("Champagne", "DFD4C3", .46, .26, "Paint")
cream = g.material("Porcelain hide","E2CEB6",.01,.47,"Nappa")
saddle = g.material("Saddle leather","AA613A",.03,.47,"Nappa")
mocha = g.material("Cocoa","4A302A",.02,.55,"Nappa")
wood = g.material("Walnut","713E27",.1,.24,"Wood")
grain = g.material("Walnut ribbon","965733",.15,.27,"Wood")
gold = g.material("Satin champagne","DFBA85",.67,.25,"Hardware")
crystal = g.material("Smoked crystal","ACC3D3",.58,.16,"Hardware")
halo = g.material("Silk light","FFB872",.06,.25,"LightGuide",1.7)
pearl = g.material("Pearl light","FFF2C9",.1,.26,"LightGuide",1.35)
ruby = g.material("Hazard switch","E34E2D",.24,.38,"Hardware")
TILT = Matrix.Rotation(-.135,3,'X')


def wheel():
    g.group = "02  /  Steering"
    g.wheel_label = WHEEL
    def p(t,r=.188,y=0):
        return V((r*cos(t),y,r*sin(t)))
    tube("Ivory rim",cream,[p(i*tau/96) for i in range(96)],.020,12,True)
    for start,end in ((.44,pi-.44),(pi+.62,tau-.62)):
        ts = g.sequence(start,end,35)
        tube("Walnut crown",wood,[p(t,.196,.003) for t in ts],.016,10)
        tube("Crown pinstripe",gold,[p(t,.196,-.018) for t in ts],.0013)
        for t in (start,end):
            tube("Ferrule",gold,[p(t-.013,.191),p(t+.013,.191)],.022,10)
    for s in SIDES:
        tube("Thumb rest",cream,[(s*.131,.014,.012),(s*.163,.004,.057),(s*.165,0,.093)],.02,10)
        tube("Sculpted spoke",cream,[(s*.042,.004,-.028),(s*.109,.012,.01),
                                     (s*.174,.008,.018)],.036,11)
        tube("Lower arm",cream,[(s*.102,.012,-.002),(s*.07,.009,-.064),
                                 (s*.05,.013,-.126),(s*.041,.009,-.171)],.022,9)
        tube("Spoke bevel",silver,[(s*.152,-.019,-.013),(s*.108,-.023,-.016),
                                   (s*.079,-.018,-.05),(s*.052,-.014,-.117),
                                   (s*.042,-.012,-.171)],.003,7)
        slab("Ivory key plate",cream,(s*.115,-.029,.016),.094,.056,.019,.026)
        trim("Switch blade",gold,(s*.115,-.03,.016),.094,.056,.019,.0014)
        x = s*.124
        dial("Crystal seat",gold,(x,-.034,.016),.014,.007)
        dial("Scroll crown",crystal,(x,-.04,.016),.011,.007,16)
        for i in range(12):
            t=tau*i/12
            tube("Cut",silver,[(x+r*cos(t),-.0407,.016+r*sin(t)) for r in (.004,.010)],.0007,4)
        for z in (.007,.025):
            box("Touch mark",mocha,(s*.098,-.03,z),(.009,.002,.0016))
    slab("Bridge",cream,(0,-.012,-.102),.116,.049,.021,.031)
    slab("Polished toe",gold,(0,-.013,-.163),.084,.013,.006,.023)
    slab("Airbag bezel",gold,(0,-.037,-.006),.167,.163,.076,.052)
    slab("Leather airbag",cream,(0,-.044,-.006),.159,.155,.073,.031)
    # Faceted elongated shield, split down the spine.
    for r,y,mat in ((1,-.046,gold),(.77,-.047,silver)):
        tube("Kite emblem",mat,[(x*r,y,z*r) for x,z in
             ((0,.034),(.016,.018),(.014,-.022),(0,-.039),(-.014,-.022),(-.016,.018))],.0018,6,True)
    for s in SIDES:
        for k in range(4):
            z=.014-.009*k
            tube("Shield facets",white,[(0,-.048,z-.006),(s*.01,-.048,z)],.0015)
    tube("Shield spine",gold,[(0,-.049,.029),(0,-.049,-.031)],.0015)
    g.wheel_label = None


def dash():
    g.group = "01  /  Grand fascia"
    xs=g.sequence(-.897,.897,42)
    def curve(x):
        return .108*(max(0,abs(x)-.67)/.23)**2
    def sweep(name,m,profile):
        g.join_rings(name,m,[[V((x,y-curve(x),z-.095*curve(x))) for x in xs]
                             for y,z in profile],loop=False)
    sweep("Saddle top",saddle,[(1.492,1.258),(1.49,1.3),(1.534,1.327),
          (1.716,1.331),(1.989,1.266),(2.09,1.222)])
    sweep("Porcelain lower",cream,[(1.735,.613),(1.515,.782),(1.44,.978),
          (1.429,1.058),(1.452,1.104),(1.535,1.178)])
    sweep("Veneer",wood,[(1.498,1.067),(1.511,1.129),(1.547,1.289),(1.533,1.312)])
    for z,y,r,m in ((1.311,1.5,.003,halo),(1.319,1.512,.0016,gold),
                    (1.074,1.44,.004,gold),(1.062,1.436,.002,halo)):
        tube("Wraparound",m,[(x,y-curve(x),z-.095*curve(x)) for x in xs],r)
    box("Firewall",mocha,(0,1.84,.85),(1.84,.34,.819),.043)
    box("Tufted floor",mocha,(0,1.012,.481),(1.81,1.82,.096),.027)
    # One continuous glass panel for the centre and passenger displays.
    slab("Panoramic glass",gloss,(-.094,1.459,1.191),1.243,.246,.025,.054,TILT)
    trim("Champagne screen frame",gold,(-.094,1.458,1.191),1.244,.247,.025,.003,TILT)
    display("Instruments",cluster,(-.411,1.451,1.215),.304,.133,TILT,.017)
    display("Twin cinema",media,(.119,1.439,1.191),.779,.227,TILT,.014)
    for s in SIDES:
        vent((s*.115,1.405,1.024),.177,.048,TILT)
        vent((s*.735,1.388,1.14),.075,.133,TILT,True)
        tube("Column stalk",silver,[(-.411+s*.064,1.403,1.174),
                                    (-.411+s*.22,1.384,1.195)],.012,10)
        box("Wheel return",mocha,(s*.84,1.62,.78),(.118,.45,.635),.023)
    box("Steering column",cream,(-.411,1.407,1.111),(.162,.253,.149),.04,-.32)
    slab("Hazard",gloss,(0,1.398,1.024),.043,.044,.008,.016)
    tube("Warning",ruby,[(-.011,1.397,1.015),(.011,1.397,1.015),(0,1.397,1.034)],.0019,5,True)
    # Arched sound diffuser with radial champagne blades.
    dial("Acoustic arch",mocha,(0,1.612,1.306),.079,.048,40)
    for i in range(-8,9):
        x=i*.0082
        tube("Acoustic fin",gold,[(x,1.607,1.318),(x*.92,1.607,1.378-.039*(i/8)**2)],.0022)
    tube("Illuminated arch",halo,[(.076*cos(t),1.608,1.305+.079*sin(t))
                                   for t in g.sequence(.17,pi-.17,31)],.002)
    # Hood and its dark windscreen base.
    g.grid("Bonnet",PAINT,22,10,lambda u,v: V(((u-.5)*1.85,1.91+.84*v,
           1.211-.255*v**1.3+.023*(2*u-1)**2)))
    pedals(.633,1.624,-.411)
def console():
    g.group = "03  /  Crystal bridge"
    box("Console body",mocha,(0,.934,.695),(.403,1.026,.342),.064)
    box("Leather lid",saddle,(0,.552,.881),(.391,.436,.099),.042)
    slab("Walnut deck",wood,(0,1.092,.878),.385,.687,.048,.052,FLAT)
    trim("Deck edge",gold,(0,1.092,.88),.38,.68,.044,.0023,FLAT)
    for i in range(5):
        for s in SIDES:
            tube("Wood figure",grain,[(s*(.168-.007*i+.002*sin(k*.76+i)),.818+k*.027,.879)
                                      for k in range(22)],.001,4)
    slab("Phone mat",saddle,(0,1.247,.883),.298,.204,.021,.01,FLAT)
    trim("Mat braid",cream,(0,1.247,.884),.285,.19,.02,.0012,FLAT)
    box("Divider",gold,(0,1.189,.889),(.007,.083,.012),.002)
    for s in SIDES:
        arc("Covered cup",silver,(s*.081,.898,.883),.068,.003,FLAT)
        for i in range(3):
            t=tau*i/3
            tube("Cup blade",silver,[(s*.081+r*cos(t),.898+r*sin(t),.884) for r in (.025,.06)],.002)
    slab("Function strip",gloss,(0,1.072,.888),.316,.061,.024,.016,FLAT)
    trim("Chrome strip",silver,(0,1.072,.89),.316,.061,.024,.0027,FLAT)
    for i in (-2,-1,1,2):
        box("Touch indicator",pearl,(.056*i,1.072,.889),(.018,.003,.002))
    tube("Knob base",gold,[(0,1.072,.89),(0,1.072,.91)],.044,32)
    rings = [[V((r*cos(t+o),1.072+r*sin(t+o),z)) for t in [j*tau/32 for j in range(32)]]
             for r,z,o in ((.038,.906,0),(.044,.916,.097),(.042,.935,0),(.034,.941,.097))]
    for j in range(3):
        for k in range(32):
            a,b,c,d=rings[j][k-1],rings[j][k],rings[j+1][k],rings[j+1][k-1]
            g.mesh("Cut crystal",crystal if (k+j)%3 else silver,[a,b,c,d],[(0,1,2),(2,3,0)],False)
    tube("Controller face",gloss,[(0,1.072,.933),(0,1.072,.942)],.035,32)
    arc("Dial light",pearl,(0,1.072,.943),.026,.0012,FLAT)


def frame():
    g.group = "04  /  Doors and glazing"
    for s in SIDES:
        def p(x,y,z):
            return V((s*x,y,z))
        box("Door card",cream,p(.899,.919,.839),(.114,1.519,.662),.046)
        box("Door top",saddle,p(.893,.88,1.158),(.117,1.52,.109),.034)
        box("Armrest",saddle,p(.824,.85,.835),(.166,.692,.174),.047)
        tube("Door veneer",wood,[p(.835,y,1.131+.056*(y-1)) for y in (.198,.825,1.399,1.562)],.028,9)
        tube("Champagne thread",halo,[p(.811,y,1.143+.056*(y-1)) for y in (.19,.825,1.399,1.566)],.003)
        tube("Pull",gold,[p(.818,.971,.944),p(.789,1.082,1.021),p(.805,1.25,1.041)],.012)
        for i in range(4 if s<0 else 1):
            box("Switch",crystal,p(.792,.81+.043*i,.924),(.032,.029,.012),.005)
        for y,r in ((1.306,.068),(1.153,.031)):
            center=p(.834,y,1.055)
            tube("Door speaker",brushed,[center,p(.815,y,1.055)],r,24)
            rot=Matrix.Rotation(pi/2,3,'Z')
            for j in range(1,6):
                arc("Concentric grille",gold,p(.814,y,1.055),r*j/5,.0018,rot,22)
        pillar=g.path([p(.916,1.928,1.178),p(.866,1.653,1.42),
                       p(.818,1.31,1.704),p(.791,.891,1.797),p(.773,.364,1.797)],5)
        tube("Leather pillar",cream,pillar,.052,12)
        tube("Seal",mocha,[a+p(.023,.011,-.035) for a in pillar],.024,8)
        tube("Quarterlight",mocha,[p(.913,1.448,1.178),p(.849,1.338,1.69)],.016)
        tube("Mirror foot",gloss,[p(.896,1.29,1.166),p(1.01,1.362,1.168),p(1.06,1.381,1.238)],.022)
        rot=Matrix.Rotation(-s*.36,3,'Z')
        slab("Champagne cap",PAINT,p(1.063,1.321,1.279),.232,.174,.042,.091,rot)
        display("Side mirror",mirror,p(1.063,1.302,1.279),.227,.166,rot,.038)
    box("Liner",cream,(0,.519,1.832),(1.69,1.687,.104),.044)
    box("Sensor",mocha,(0,1.296,1.761),(.252,.224,.071),.024,-.15)
    tube("Stem",gloss,[(0,1.321,1.768),(0,1.364,1.639)],.014)
    display("Interior mirror",mirror,(0,1.329,1.639),.257,.072,Matrix.Rotation(-.15,3,'Z'),.015)


def build():
    dash()
    wheel()
    console()
    frame()
    finish(WHEEL,HUB,PITCH)
