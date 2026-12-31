"""Driver's view of the 2026 SU7 Max. Metres, +Y forward, +Z up.

This close-range asset has its own LOD and pivots. It is never rendered at
the same time as the exterior silhouette in cabin.py.
"""
from math import cos, sin, pi, tau
from mathutils import Vector as V, Matrix
from . import geometry as g

SIDES = (-1, 1)
HUB = V((-.398, .475, .866))
PITCH = -.27
EYE = V((-.398, -.152, 1.185))
WHEEL = "SU7Wheel"
leather = g.material("Midnight leather", "303541", .03, .53, "Nappa")
coal = g.material("Black suede", "181D26", .02, .68, "Nappa")
pad = g.material("Warm graphite", "555866", .03, .48, "Nappa")
seam = g.material("Waxed thread", "919597", .06, .48, "Nappa")
felt = g.material("Deep recess", "090D16", .02, .65, "Nappa")
brushed = g.material("Brushed titanium", "737986", .6, .29, "Hardware")
silver = g.material("Polished chamfer", "CBD3DC", .74, .22, "Hardware")
gloss = g.material("Black glass", "0C1320", .24, .19, "Hardware")
switch = g.material("Ceramic keys", "3A4151", .29, .26, "Hardware")
blue = g.material("Ice blue", "679FFF", .1, .24, "LightGuide", 1.6)
indigo = g.material("Indirect light", "223E95", .12, .31, "LightGuide", .55)
red = g.material("Boost collar", "E44437", .34, .22, "Hardware")
white = g.material("Legends", "E3EAF2", .04, .38, "Hardware", .25)
cluster = g.material("Speed display", "111D33", .05, .22, "Cluster", .25)
media = g.material("Navigation", "1D3957", .06, .17, "Media", .32)
mirror = g.material("Anti-glare silver", "95A9BA", .87, .08, "CabinMirror")
capri = g.material("Capri blue", "167DD9", .45, .25, "Paint")
TILT = Matrix.Rotation(-.14, 3, 'X')
FLAT = Matrix.Rotation(-pi/2, 3, 'X')
panels = []


def tube(name, m, points, r, n=6, loop=False):
    return g.tube(name, m, [V(p) for p in points], r/g.SY, n, loop)


def box(name, m, pos, size, r=0, pitch=0):
    x,y,z = pos
    w,d,h = size
    return g.block(name, m, (g.MID-y/g.SX,x/g.SY,z/g.SZ), (d/g.SX,w/g.SY,h/g.SZ), r/g.SY, pitch)


def rect(w,h,r,n=4):
    pts = []
    for i, (sx,sz) in enumerate(((1,1),(-1,1),(-1,-1),(1,-1))):
        for j in range(n+1):
            angle = (i+j/n)*pi/2
            pts.append((sx*(w/2-r)+r*cos(angle), sz*(h/2-r)+r*sin(angle)))
    return pts


def slab(name,m,center,w,h,r,d,rotation=None):
    """Rounded face. Its centre is on the visible surface, thickness extends back."""
    rotation = rotation or Matrix.Identity(3)
    contour = rect(w,h,r)
    n = len(contour)
    bevel = min(r*.48, d*.34, .004)
    rings = [[V(center)+rotation@V((x*scale,depth,z*height)) for x,z in contour]
             for scale,height,depth in ((1-2*bevel/w,1-2*bevel/h,0),(1,1,bevel),(1,1,d))]
    faces = [tuple(range(n)),tuple(reversed(range(2*n,3*n)))]
    for j in (0,n):
        for i in range(n):
            a, b = j+i, j+(i+1)%n
            faces.append((a,a+n,b+n,b))
    return g.mesh(name,m,[p for ring in rings for p in ring],faces,False)


def face(m,center,w,h,r,rotation):
    ring = rect(w,h,r,5)
    panels.append((m,[V(center)+rotation@V((x,0,z)) for x,z in ring],
                   [(x/w+.5,z/h+.5) for x,z in ring]))


def display(name,m,center,w,h,rotation,r=.011):
    slab(name+" shell",gloss,center,w,h,r,.026,rotation)
    p = V(center)
    tube(name+" edge",brushed,[p+rotation@V((x,.002,z)) for x,z in rect(w,h,r)],.0016,5,True)
    face(m,p+rotation@V((0,-.0012,0)),w-.012,h-.012,r*.64,rotation)


def arc(name,m,pos,r,t,axis=None,n=32):
    rot = axis or Matrix.Identity(3)
    tube(name,m,[V(pos)+rot@V((r*cos(tau*i/n),0,r*sin(tau*i/n))) for i in range(n)],t,6,True)


def dial(name,m,pos,r,d,n=24):
    x,y,z = pos
    return tube(name,m,[(x,y+d,z),(x,y,z)],r,n)


def steering():
    g.group = "02  /  Sport steering wheel"
    # Work in wheel space. One tilted parent turns the rim, switch pods and airbag.
    g.wheel_label = WHEEL
    def rim(a, r=.178, y=0):
        return V((r*cos(a),y,max(-.152,r*sin(a))))
    tube("Flat-bottom rim",coal,[rim(a) for a in g.sequence(0,tau,g.lod(120,80,56))[:-1]],.0195,12,True)
    for s in SIDES:
        angles = g.sequence(-.64,.69,24)
        tube("Perforated grip",leather,[(s*x,y,z) for x,y,z in map(rim,angles)],.0205,10)
        for a in (-.66,.7):
            t = a if s>0 else pi-a
            tube("Grip join",felt,[rim(t-.009),rim(t+.009)],.0206,12)
        tube("Thumb rest",leather,[(s*.124,.009,.009),(s*.139,.006,.039),(s*.154,.001,.074)],.018,9)
        tube("Y spoke",gloss,[(s*.055,.014,-.018),(s*.121,.014,-.005),
                              (s*.17,.009,.012)],.021,9)
        slab("Switch surround",gloss,(s*.113,-.015,.006),.098,.058,.018,.027)
        slab("Switch plate",switch,(s*.113,-.017,.006),.09,.047,.014,.01)
        tube("Silver brow",silver,[(s*.069,-.019,.029),(s*.141,-.019,.029),(s*.155,-.018,.023)],.0018)
        tube("Thumb roller",silver,[(s*.101,-.02,.008),(s*.125,-.02,.008)],.006,12)
        for i in range(6):
            x = s*(.103+i*.004)
            tube("Knurl",brushed,[(x,-.02,.008),(x+s*.0013,-.02,.008)],.0062,8)
        for x in (.084,.14):
            box("Key legend",white,(s*x,-.019,.007),(.006,.001,.002))
        # Separate quick controls suspended below both spokes.
        x = s*.088
        tube("Pod bracket",gloss,[(s*.058,.014,-.027),(x,.009,-.057)],.012)
        dial("Drive dial",gloss,(x,-.015,-.062),.0185,.024)
        arc("Drive dial rim",red if s>0 else silver,(x,-.016,-.062),.015,.0021,n=22)
        if s<0:
            arc("Custom button",white,(x,-.016,-.062),.006,.0012,n=10)
        else:
            for z in (-.06,-.064):
                box("Boost label",white,(x,-.016,z),(.012,.001,.0018))
        tube("Lower blade",brushed,[(s*.031,.014,-.034),(s*.023,.006,-.118),
                                    (s*.018,0,-.144)],.011,8)
        tube("Spoke highlight",silver,[(s*.036,-.002,-.063),(s*.022,-.009,-.136),
                                        (s*.009,-.012,-.145)],.002,5)
    slab("Lower spoke",gloss,(0,-.005,-.096),.042,.101,.014,.029)
    slab("Airbag barrel",coal,(0,-.023,0),.148,.141,.062,.083)
    slab("Horn brightwork",brushed,(0,-.028,0),.134,.127,.056,.011)
    slab("Horn cushion",leather,(0,-.032,0),.128,.121,.052,.011)
    tube("Centre index",silver,[rim(pi/2-.024),rim(pi/2+.024)],.0201,14)
    # Lower-case wordmark, drawn as strokes so Blender needs no external font.
    glyphs = [
        [[(0,0),(4,5)],[(0,5),(4,0)]], [[(2,0),(2,5)],[(2,6),(2,7)]],
        [[(4,0),(4,4),(3,5),(0,5)],[(4,3),(1,3),(0,2),(0,1),(1,0),(4,0)]],
        [[(3,0),(1,0),(0,1),(0,4),(1,5),(3,5),(4,4),(4,1),(3,0)]],
        [[(0,0),(0,5),(2,5),(2,0)],[(2,5),(4,5),(4,0)]],
        [[(2,0),(2,5)],[(2,6),(2,7)]],
    ]
    for offset, glyph in zip((-14,-10,-6,0,6,10), glyphs):
        for path in glyph:
            tube("Xiaomi",silver,[((offset+x)*.00183,-.033,(z-3)*.00179) for x,z in path],.001,6)
    g.wheel_label = None


def dashboard():
    g.group = "01  /  Dashboard"
    # The dash sweeps back at both doors and rolls under the passenger shelf.
    def profile(x,y,z):
        u = x/.817
        return V((x,y-.109*u**4,z-.022*u*u))
    xs = g.sequence(-.825,.825,44)
    def sweep(name,m,points):
        rows = [[profile(x,y,z) for x in xs] for y,z in points]
        g.join_rings(name,m,rows,loop=False)
    sweep("Upper pad",leather,[(.726,.94),(.705,.964),(.709,.984),(.741,.994),(.832,.999),
                              (.962,.982),(1.123,.952)])
    sweep("Shadow cut",felt,[(.713,.907),(.706,.942),(.719,.965)])
    sweep("Passenger bolster",pad,[(.674,.756),(.637,.778),(.63,.808),(.635,.847),
                                    (.649,.879),(.681,.923),(.71,.936)])
    sweep("Concealed vent",felt,[(.662,.7),(.64,.754),(.635,.786)])
    sweep("Lower dash",coal,[(.944,.401),(.758,.559),(.688,.643),(.644,.709),(.647,.739)])
    for z,y,r,m in ((.747,.638,.004,brushed),(.755,.635,.0026,blue),
                    (.934,.696,.006,indigo),(.945,.701,.002,blue),(.992,.733,.0014,seam)):
        tube("Wing trim",m,[profile(x,y,z) for x in xs],r)
    box("Fire wall",felt,(0,1.026,.593),(1.795,.217,.695),.047)
    for s in SIDES:
        box("Footwell return",felt,(s*.832,.882,.571),(.128,.431,.68),.032)
    box("Carpet",coal,(0,.183,.24),(1.739,1.675,.062),.022)
    box("Steering column",coal,(-.398,.601,.843),(.113,.26,.103),.038,-.16)
    for s in SIDES:
        tube("Stalk",gloss,[(-.398+s*.041,.571,.858),(-.398+s*.141,.567,.885),
                             (-.398+s*.209,.563,.891)],.011,8)
        tube("Stalk sleeve",switch,[(-.398+s*.151,.567,.886),(-.398+s*.211,.563,.891)],.016,10)
        for k in range(3):
            x = -.398+s*(.19+k*.004)
            tube("Stalk ring",silver,[(x,.563,.89),(x+s*.0013,.563,.89)],.0161,10)
    slab("Instrument cowl",coal,(-.398,.623,.929),.259,.109,.028,.113,TILT)
    display("Instrument",cluster,(-.398,.613,.922),.214,.084,TILT,.012)
    display("Centre display",media,(0,.562,.874),.362,.238,TILT,.013)
    slab("Display mount",coal,(0,.576,.796),.161,.183,.024,.112,TILT)
    for s in SIDES:
        for k in range(3):
            tube("Defroster",felt,[profile(s*x,.929+k*.009,.992) for x in (.216,.482,.605)],.0032)
    # Body-coloured hood glimpsed through the windscreen.
    g.grid("Windscreen cowl",felt,24,2,lambda u,v: V(((u-.5)*1.794,.872+.23*v,
           .928+.04*(2*u-1)**2-.021*v)))
    g.grid("Hood",capri,28,10,lambda u,v: V(((u-.5)*1.836,1.02+1.41*v,
           .937-.26*v**1.7+.04*(2*u-1)**2-.015*v)))


def console():
    g.group = "03  /  Centre console"
    box("Floating bridge",coal,(0,.107,.461),(.307,1.077,.302),.046)
    box("Split armrest",leather,(0,-.212,.614),(.319,.452,.108),.048)
    tube("Armrest seam",felt,[(0,-.424,.668),(0,.002,.668)],.003)
    slope = Matrix.Rotation(.177,3,'X') @ FLAT
    def deck(x,d,h):
        return (x,.304+d,.63+d*.18+h)
    slab("Satin console",brushed,deck(0,0,0),.292,.415,.042,.035,slope)
    slab("Inductive pads",felt,deck(0,.039,.004),.254,.224,.029,.014,slope)
    for s in SIDES:
        slab("Charging liner",coal,deck(s*.061,.042,.007),.106,.185,.014,.007,slope)
        x=s*.061
        tube("Charge mark",brushed,[deck(x+a,.04+b,.008) for a,b in
             ((.004,.016),(-.006,0),(.006,0),(-.004,-.016))],.0014,5)
    box("Tray divider",brushed,deck(0,.036,.017),(.009,.185,.019),.004,.177)
    slab("Toggle rail",silver,deck(0,-.126,.008),.237,.031,.014,.012,slope)
    for x in (-.083,-.027,.027,.083):
        box("Piano key",gloss,deck(x,-.126,.017),(.049,.024,.016),.006,.177)
        box("Metal rocker",silver,deck(x,-.125,.026),(.043,.018,.007),.003,.177)
    slab("Cup holder surround",silver,(0,.049,.619),.251,.117,.051,.018,FLAT)
    slab("Cup holder",felt,(0,.049,.621),.244,.109,.049,.018,FLAT)
    for s in SIDES:
        arc("Cup ring",coal,(s*.062,.049,.623),.048,.003,FLAT,24)
        for a in (0,2.09,4.19):
            box("Spring clip",leather,(s*.062+.044*cos(a),.049+.044*sin(a),.626),(.012,.017,.009),.004)
    box("Passenger bolster",leather,(.411,-.067,.442),(.535,.504,.147),.071)
    for s in SIDES:
        box("Seat cushion wing",coal,(.411+s*.209,-.05,.499),(.112,.433,.125),.051)
    for i in range(9):
        tube("Diamond quilt",pad,[(.268+.031*i,-.21,.517),(.312+.031*i,.035,.517),
                                   (.268+.031*i,.102,.517)],.0014,4)
    for x,w in ((-.488,.105),(-.327,.054)):
        box("Pedal",brushed,(x,.765,.387),(w,.029,.103),.012,-.29)
        for i in range(4):
            box("Rubber ridge",coal,(x,.741+i*.005,.361+.017*i),(w*.82,.009,.006),.002,-.29)


def doors():
    g.group = "04  /  Doors and glazing frame"
    for s in SIDES:
        def p(x,y,z):
            return V((s*x,y,z))
        box("Door card",coal,p(.865,.026,.571),(.114,1.458,.675),.05)
        box("Door cap",leather,p(.857,.033,.886),(.116,1.471,.096),.041)
        for j in range(3):
            tube("Quilted belt",leather,[p(.8,y,.865-.029*j-.048*(.68-y))
                                        for y in (.711,.415,-.035,-.611)],.018,9)
        sweep = [p(.791,y,.753-.167*(.61-y)**2) for y in (.619,.55,.389,.178,.072,-.044,-.183)]
        tube("Door inlay",brushed,sweep,.009)
        tube("Door guide",blue,[v+V((-.004*s,0,.006)) for v in sweep],.0024)
        tube("Indirect light",indigo,[p(.796,.631,.914),p(.793,.193,.885),p(.794,-.449,.822)],.005)
        box("Arm support",leather,p(.772,.039,.592),(.128,.638,.112),.043)
        tube("Door pull",pad,[p(.74,.021,.624),p(.742,.201,.646),p(.766,.356,.704)],.023,10)
        box("Latch",silver,p(.785,.398,.719),(.024,.112,.023),.01)
        for k in range(4 if s<0 else 1):
            box("Window switch",gloss,p(.721,.069+k*.044,.655),(.032,.033,.016),.005)
        # Curved padded A-pillar and roof return frame the road.
        pillar = g.path([p(.844,.904,.908),p(.816,.727,1.004),p(.743,.444,1.194),
                         p(.658,.143,1.347),p(.625,-.322,1.367)],5)
        tube("A-post",coal,pillar,.039,12)
        tube("A-post welt",leather,[v+V((-.028*s,-.014,.012)) for v in pillar],.014,8)
        tube("Sail",gloss,[p(.839,.509,.924),p(.828,.659,.976),p(.832,.755,.939)],.03)
        tube("Mirror foot",gloss,[p(.82,.506,.909),p(.938,.559,.904),p(1.014,.576,.946)],.015)
        rot = Matrix.Rotation(-s*.36,3,'Z')
        slab("Mirror housing",capri,p(1.019,.519,.982),.232,.124,.047,.077,rot)
        display("Wing mirror",mirror,p(1.019,.51,.982),.225,.115,rot,.045)
    box("Headliner",coal,(0,-.28,1.393),(1.364,.904,.089),.038)
    box("Header",coal,(0,.171,1.365),(1.371,.148,.057),.028)
    box("Sensor hood",coal,(0,.281,1.358),(.156,.238,.048),.023,-.13)
    tube("Mirror neck",gloss,[(0,.382,1.35),(0,.409,1.277)],.013)
    display("Interior mirror",mirror,(0,.374,1.272),.224,.062,Matrix.Rotation(-.16,3,'Z'),.019)


def screens():
    # All three mirrors share a single material and a separate full UV range.
    for m in (cluster,media,mirror):
        verts, faces, coords = [], [], []
        for material, points, uv in panels:
            if m != material:
                continue
            faces.append(tuple(range(len(verts),len(verts)+len(points))))
            verts.extend(points)
            coords.extend(uv)
        role = g.roles[m]
        item = g.mesh(role,m,verts,faces,False)
        layer = item.data.uv_layers.new(name="UVMap")
        for loop in item.data.loops:
            layer.data[loop.index].uv = coords[loop.vertex_index]
        if m == mirror:
            # MirrorSystem selects left for positive local X (sedan convention).
            item.data.transform(Matrix.Rotation(pi,4,'Z'))
            item.rotation_euler.z = pi


def build():
    dashboard()
    steering()
    console()
    doors()
    screens()
    wheel = g.link("Steering axis",None,"02  /  Sport steering wheel")
    wheel.location = HUB
    wheel.rotation_euler.x = PITCH
    for obj in g.parts[WHEEL]:
        obj.parent = wheel
