"""Double-layer petal wheels. All tyre, brake and wheel-section units are mm."""
from math import cos, sin, pi
from mathutils import Vector
from . import geometry as g
from .geometry import (RADII, AXLES, P, SY, SZ, lod, trim, inset, piano, bright, rubber,
                       silver, tube, mesh, path, sequence, material, join_rings, rounded)

disc = material("Cross-drilled rotor","73747A",.82,.39)
machined = material("Forged diamond cut","DFDFDE",.73,.23)
dark = material("Graphite forging","42454A",.68,.265)
caliper = material("Performance red","E71824",.35,.22)
edge = material("Tyre lettering","343638",0,.6)
centres = {label: P(u,x/SY,RADII[i//2]/SZ) for i,(label,(u,x)) in enumerate(AXLES.items())}


def build(label):
    g.group = "07  /  Wheels and brakes  /  "+label
    g.wheel_label = "Wheel_"+label
    centre = centres[label]
    front = label[0]=="F"
    s = -1 if label[1]=="L" else 1
    r = RADII[0 if front else 1]*1000
    w = 122.5 if front else 132.5
    offset = w-122.5
    n = lod(120,42,28)

    def at(y,z,x):
        return centre+Vector((s*x,y,z))*.001

    def point(a,rad,d):
        return at(rad*cos(a),rad*sin(a),d)

    def revolve(name,m,profile,count=n):
        az = sequence(0,2*pi,count)[:-1]
        return join_rings(name,m,[[point(a,rad,d) for a in az] for d,rad in profile],s<0)

    def cast(name,m,coords,depth,thickness,radius=0):
        ring = [at(y,z,depth) for y,z in coords]
        if sum(a.x*b.y-a.y*b.x for a,b in zip(map(Vector,coords),map(Vector,coords[1:]+coords[:1])))*s<0:
            ring.reverse()
        nn = len(ring)
        vs = ring+[a-Vector((s*thickness*.001,0,0)) for a in ring]
        faces = [tuple(range(nn)),tuple(reversed(range(nn,nn*2)))]
        faces.extend(((i+1)%nn,i,i+nn,(i+1)%nn+nn) for i in range(nn))
        o = mesh(name,m,vs,faces,False)
        if radius and not g.GAME:
            bevel = o.modifiers.new("Milled radius","BEVEL")
            bevel.width,bevel.segments,bevel.harden_normals = .001*radius,3,True
        return o

    def spun(name,m,coords,phase,depth,thickness,bevel=0):
        return cast(name,m,[(y*cos(phase)-z*sin(phase),z*cos(phase)+y*sin(phase))
                            for y,z in coords],depth+offset,thickness,bevel)

    # Tyre shoulders, circumferential evacuation channels and fine sidewall beads.
    crown = [(-w+26,r-.8),(w-26,r-.8)]
    if not g.GAME:
        crown = [(-w+26,r-1)]
        for c in (-65,-21,21,65):
            crown.extend([(c-5,r),(c-4,r-6),(c+4,r-6),(c+5,r)])
        crown.append((w-26,r-1))
    profile = [(-w+9,267),(-w,298),(-w+1,r-21),(-w+10,r-6),
               *crown,(w-10,r-6),(w-1,r-21),(w,r-42),(w-4,282),(w-11,267)]
    if g.MOBILE:
        profile = [(-w,269),(-w,r-12),(-w+19,r),(w-19,r),(w,r-12),(w,273)]
    if g.GAME and not g.MOBILE:
        profile = [(-w,269),(-w,r-16),(-w+17,r),(w-17,r),(w,r-16),(w,r-43),(w-6,270)]
    revolve("P Zero  /  "+("245-35 R21" if front else "265-35 R21"),rubber,profile)
    if not g.GAME:
        for rad,d in [(285,w-3.1),(288,w-2.7),(r-33,w+.1),(r-30,w-.1)]:
            revolve("Sidewall ring",edge,[(d-1,rad+1),(d+.5,rad),(d-1,rad-1)])
        for outer in [-1,1]:
            vs, fs = [], []
            for k in range(82):
                a = (k+.33*(k%2))*2*pi/82
                for delta in [-.005,.005]:
                    vs.extend([point(a+delta+.053,r-.45,outer*(w-45)),
                               point(a+delta+.011,r-.5,outer*(w-25)),
                               point(a+delta,r-5.9,outer*(w-9.6)),
                               point(a+delta-.005,r-20,outer*(w-.7)),
                               point(a+delta-.008,r-25,outer*(w-.1))])
                j = len(vs)-10
                fs.extend([(i,i+1,i+6,i+5) for i in range(j,j+4)])
            mesh("Tread sipes",inset,vs,fs)
    revolve("Drop centre",piano,[(w-5,274),(w-5,265),(-w+8,254),(-w,266)])
    revolve("Bright rim",dark,[(w-3,281),(w,278),(w-3,270)])
    if not g.MOBILE:
        revolve("Bead glint",silver,[(w-.75,280),(w+.65,278),(w-.75,276)])
    # Vented rotors and friction track. Brake calipers are on separate,
    # non-rolling nodes so they can follow steering in the game.
    dr = 194 if front else 181
    revolve("Brake rotor",disc,[(50,dr-1),(68,dr),(70,dr-4),(70,86)],lod(90,28,16))
    revolve("Rotor hub",trim,[(70,96),(77,83),(78,3)],lod(64,20,12))
    if not g.GAME:
        for ring in [dr-8,dr-17,dr-37,dr-50,dr-64,98]:
            revolve("Machining trace",dark,[(70.3,ring+.55),(70.35,ring-.55)],88)
        dots,fs = [],[]
        for k in range(27):
            for j in range(4):
                a = 2*pi*k/27+j*.035
                t = dr-13-16*j
                y,z = t*cos(a),t*sin(a)
                first = len(dots)
                dots.extend(at(y+2.32*cos(q),z+2.32*sin(q),70.48) for q in sequence(0,2*pi,8)[:-1])
                fs.append(tuple(range(first,first+8)))
        mesh("Drilled cooling ports",inset,dots,fs,False)

    g.wheel_label = "Caliper_"+label
    phase = pi/2 if front else -pi/2
    pad = [(-105,152),(-94,189),(-57,211),(53,212),(93,188),(103,150),
           (81,124),(-79,124)]
    if not front:
        pad = [(a*.73,b*.92) for a,b in pad]
    spun("Fixed caliper",caliper,pad,phase,83-offset,59,8)
    if not g.GAME:
        for k in [-1,1]:
            spun("Piston",caliper,[(k*19,126),(k*62,128),(k*71,195),(k*15,202)],phase,87-offset,18,4)
        for k in [0,1]:
            h = 165 if front else 155
            tube("Caliper mark",bright,[at((-h+9*cos(a))*(1 if front else -1),
                       9*sin(a)+6,89) for a in sequence(.15+k*1.6,4.8+k*1.1,14)],.3,5)

    g.wheel_label = "Wheel_"+label
    # In the official 21-inch close-up, each outer petal is open. A second,
    # graphite Y behind it links the back of the hub and the rim.
    for j in range(5):
        a = 2*pi*j/5
        spine = [(-20,49),(-71,121),(-90,149),(-93,167),(-80,233),(-72,254),
                 (-56,264),(0,270),(56,264),(72,254),(80,233),(93,167),
                 (90,149),(71,121),(20,49)]
        if g.MOBILE:
            spine = [(-18,51),(-93,151),(-75,257),(0,270),(75,257),(93,151),(18,51)]
        pts = path(spine,lod(5,1,1))
        def outline(extra,d):
            out = []
            for i,v in enumerate(pts):
                tangent = (pts[min(len(pts)-1,i+1)]-pts[max(i-1,0)]).normalized()
                u = (v+Vector((-tangent.y,tangent.x))*extra)
                out.append(at(u.x*cos(a)-u.y*sin(a),u.y*cos(a)+u.x*sin(a),
                              d+offset-15*(1-min(1,u.length/228))**2))
            return out
        bands = [(-7.9,122),(-6.1,124.5),(6.1,124.5),(7.9,122)]
        if g.GAME:
            bands = [(-8.3,124),(8.3,124)]
        join_rings("Petal  /  brushed silver",machined,[outline(x,d) for x,d in bands],s>0,False)
        if not g.MOBILE:
            for f in [-1,1]:
                join_rings("Petal  /  side chamfer",dark,
                           [outline(f*8,122),outline(f*10,111),outline(f*11,92)],
                           f*s<0,False)
            for sign in [-1,1]:
                coords = [(x*sign,y) for x,y in [(1,37),(40,116),(96,260),(106,253),(63,128),(27,37)]]
                spun("Inner split spoke",dark,coords,a,99,16,2.1)
                spun("Inset spoke web",piano,[(sign*x,y) for x,y in [(64,155),(112,245),(134,232)]],
                     a,92,12,1.4)
        hub = [(-37,21),(-29,60),(-11,120),(10,120),(29,60),(37,21)]
        spun("Hub flare",machined,hub,a+pi/5,108,16,2)
        yz = [(17*cos(t),55+17*sin(t)) for t in sequence(0,2*pi,lod(24,9,6))[:-1]]
        spun("Lug bore",inset,yz,a,112,8,1.7)
        if not g.MOBILE:
            stud = [(10*cos(t),55+10*sin(t)) for t in sequence(0,2*pi,6)[:-1]]
            spun("Lug",dark,stud,a,114,7,1.6)
    revolve("Hub",machined,[(103+offset,74),(109+offset,62),(110+offset,18)],lod(58,24,12))
    revolve("Centre cap",piano,[(111+offset,31),(114+offset,26),(114+offset,.01)],lod(48,16,10))
    if not g.MOBILE:
        mi = rounded([(-17,-16),(17,-16),(17,16),(-17,16)],.46,lod(7,2,1))
        spun("Mi centre",bright,mi,0,116,2)
        if not g.GAME:
            for shape in [[(-11,-8),(-8,-8),(-8,5),(1,5),(2,3),(2,-8),(5,-8),(5,5),(2,8),(-11,8)],
                          [(-5,-8),(-2,-8),(-2,2),(-5,2)],[(8,-8),(11,-8),(11,8),(8,8)]]:
                spun("Mi centre inlay",inset,[(x*-s,y) for x,y in shape],0,117,1)
    g.wheel_label = None
