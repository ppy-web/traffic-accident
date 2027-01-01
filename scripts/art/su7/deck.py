"""SU7 Max rear deck, full-width moving lip and the recessed actuator tray.

t runs from the leading edge to the ducktail, q from the centre to the
quarter-panel shut. The same stations define both sides of the clearance.
"""
from math import cos, sin, pi
from mathutils import Vector

from . import geometry as g, body as b, canopy as c
from .geometry import (Rail, mix, lod, sequence, patch, trimmed, join_rings, tube, mesh,
                       paint, inset, piano, trim, silver, material)

blade = paint.copy()
blade.name = "Capri blue  /  active airfoil"
g.roles[blade] = "Spoiler"
liner = material("Wing  /  reinforcement", "1D2228", .24, .4, "Spoiler")
tray = material("Actuator cover  /  graphite", "505257", .29, .4)
Z = Vector((0,0,1))

# The outer skin turns through the top of the lamp and across the back.
# Cut it along that turn instead of projecting the overhanging shoulder
# onto the x axis (the same width can occur at several different stations).
START, END, CORNER = 1025, 1084, 1104.3
side_cut = Rail([(986,14),(999,13.93),(1013,13.88),(1025,13.86),(1036,13.863),
                 (1046,13.87),(1065,13.805),(1075,13.685),(1084,13.536),
                 (1091,13.345),(1095,13.14),(1100,12.69),(1103,12.33),(CORNER,12)],0,-.35)
front = sequence(c.D,START,lod(16,7,4))
chord = sequence(0,1,lod(16,8,5))
span = c.q_glass
corner = sequence(END,CORNER,lod(14,7,4))
back = [mix(b.TAIL,CORNER,q) for q in span]


def cut(p):
    return side_cut(p) if p<CORNER else 12


def opening(outer):
    rows = front[:-1]+[mix(START,END,t) for t in chord[:-1]]+corner[:-1]+back[::-1]
    return (outer[:outer.index((b.TAIL,0))+1] +
            [(b.TAIL,v) for v in b.V_ROWS if 0<v<cut(b.TAIL)] +
            [(p,cut(p)) for p in reversed(rows)] +
            outer[outer.index((c.D,14))+1:])


def edge(p,s):
    return b.surf(p,cut(p),s)


def surface(t,q,s):
    """Shallow reflex at the rear; both plan sweep and crown increase aft."""
    tip = edge(mix(START,END,t),s)
    depth = 2.244+.201*t
    height = 1.043-.056*t+.030*t*t+.003*t**8
    return Vector((tip.x*q, mix(-depth,tip.y,.86*q*q+.14*q**6),
                   mix(height,tip.z,.85*q*q+.15*q**4)))


def perimeter(ts,qs):
    return ([(ts[0],q) for q in qs[:-1]]+[(t,qs[-1]) for t in ts[:-1]]+
            [(ts[-1],q) for q in reversed(qs)])


def thickness(t,q):
    return (.0068+.0082*t+.0087*sin(pi*t))*(1-.28*q**4)


def foil(t,q,s,margin=0):
    # A real air gap, including on the mobile mesh. The rounded return sits
    # below the paint rather than drawing a dark line over the top surface.
    gap = lod(.0032,.0035,.004)+margin
    return surface(mix(gap/.20,1-gap/.20,t),q*(1-(gap+.0015*t**4)/.65),s)


def wing(s):
    g.group = "04  /  Active aero"
    def face(t,q):
        return foil(t,q,s,.0026)
    def underside(t,q):
        return foil(t,q,s,.0018)-Z*thickness(t,q)
    # Reflect the derivative across the centre so that neither half has
    # a longitudinal highlight at the mirror plane.
    def normal(t,q):
        return g.surf_norm(face,t,q,.0008)*s
    patch("Retractable wing",blade,chord,span,face,s<0,normal)
    path = perimeter(chord,span)
    rings = [[face(t,q) for t,q in path],
             [foil(t,q,s,.00065)-Z*.0007 for t,q in path],
             [foil(t,q,s)-Z*.0027 for t,q in path],
             [foil(t,q,s)-Z*(thickness(t,q)-.0018) for t,q in path],
             [underside(t,q) for t,q in path]]
    join_rings("Rolled wing edge",blade,rings,s<0,False)
    patch("Painted airfoil underside",blade,chord,span,underside,s>0)

    # The underside is painted out to the tips. Only the narrow centre
    # doubler, mounting pads and the six rubber stops are dark.
    ts,qs = sequence(.12,.85,lod(10,5,3)),sequence(0,.685,lod(24,11,6))
    def rib(t,q):
        return underside(t,q)-Z*(.003+.004*sin(pi*t))
    patch("Wing reinforcing plate",liner,ts,qs,rib,s>0)
    loop = perimeter(ts,qs)
    join_rings("Doubler edge",liner,[[f(t,q) for t,q in loop] for f in (underside,rib)],s<0,False)
    for t,q in [(.22,.206),(.155,.912),(.799,.918)]:
        p = (rib if q<.685 else underside)(t,q)
        tube("Rubber stop",liner,[p+Z*.002,p-Z*.008],1.58,lod(16,7,4))


def rounded_slot(a,b,left,right,half=False):
    """Rounded corners in (chord, span) coordinates, ~3.2:1 aspect."""
    n = lod(8,4,2)
    rt, rq = .141, .045
    pts = []
    def arc(x,y,start):
        for angle in sequence(start,start-pi/2,n):
            pts.append((x+rt*cos(angle),y+rq*sin(angle)))
    if half:
        for q in sequence(0,right-rq,lod(27,13,7))[:-1]:
            pts.append((a,q))
    else:
        arc(a+rt,left+rq,1.5*pi)
    arc(a+rt,right-rq,pi)
    arc(b-rt,right-rq,pi/2)
    if half:
        for q in sequence(right-rq,0,lod(27,13,7))[1:]:
            pts.append((b,q))
    else:
        arc(b-rt,left+rq,0)
    return pts


def well(s):
    """Painted pocket, removable moulding, two deep wells and a data plate."""
    path = perimeter(chord,span)
    # Use the same curved mould line as the blade, even at the two tips.
    def floor(t,q):
        return surface(t,q,s)+Vector((0,.012*t**6*(1-q*q),-.038-.002*sin(pi*t)))
    def cover(t,q):
        return floor(t,q)+Z*.007
    # The transverse lip is lower than the sides. Keep the entire side
    # wall to the tip and close the turn with a separate triangular cheek.
    sides = path[:-len(span)+1]
    join_rings("Deck  /  folded flange",paint,[[surface(t,q,s) for t,q in sides],
               [floor(t,q) for t,q in sides]],s>0,False)
    hem = [surface(1,q,s)+Vector((0,.012*(1-q*q),-thickness(1,q)-.003)) for q in span]
    join_rings("Deck  /  inner return",paint,[hem,[floor(1,q) for q in span]],s<0,False)
    cheek = [edge(p,s) for p in corner]+[hem[-1]]
    mesh("Lip corner",paint,cheek,[(i,i+1,len(corner))[::s] for i in range(len(corner)-1)])
    skin = [edge(p,s) for p in back]
    normals = [b.normal(p,cut(p),s) for p in back]
    def turn(t,q):
        # Match the tangent of the rear stamping below the sharp upper fold.
        a,z,n = hem[q],skin[q],normals[q]
        return a.lerp(z,t)+n*((z-a).dot(n)*t*t*(1-t))
    rows = sequence(0,1,lod(8,4,3))
    panel = patch("Deck  /  rear lip",paint,rows,range(len(span)),turn,s<0)
    g.tangent_shading(panel,[normals[i//len(rows)] if (i+1)%len(rows)==0 else v.normal
                             for i,v in enumerate(panel.data.vertices)])
    rim = rounded_slot(.054,.951,0,.745,True)
    socket = rounded_slot(.155,.87,.438,.656)
    samples = [(t,q) for t in chord[1:-1] for q in span[1:-1]]
    trimmed("Spoiler well",paint,path+rim[::-1],[],samples,floor,s<0,aspect=3.2)
    join_rings("Tray seal",inset,[[f(t,q) for t,q in rim] for f in (cover,floor)],s<0,False)
    centre = [(t,0) for t in reversed(chord[1:-1])]
    trimmed("Actuator cover",tray,rim+centre,[socket],samples,cover,s<0,aspect=3.2)
    throat = [cover(t,q) for t,q in socket]
    base = [Vector((v.x,v.y,.806)) for v in throat]
    join_rings("Actuator pocket",inset,[throat,base],s>0)
    mesh("Pocket floor",inset,base,[tuple(range(len(base)))[::-s]])
    if not g.MOBILE:
        tube("Actuator edge",trim,throat,.51,lod(8,4,3),True)
    if s==1:
        tube("Tray stiffener",inset,[cover(.302,q) for q in sequence(-.436,.436,lod(44,18,8))],
             1.04,lod(10,5,3))
        plaque(cover)


def plaque(cover):
    """Brushed insert and the profile engraved on the 2026 Max plate."""
    def pt(x,y,h=0):
        p = cover(.612-y/.203,abs(x)/.655)
        p.x = x
        return p+Z*(.002+h)
    pts = g.rounded([(-.073,-.033),(.073,-.033),(.073,.033),(-.073,.033)],.088,lod(6,3,1))
    rings = [[pt(x*k,y*k,h) for x,y in pts] for k,h in
             [(1.05,-.003),(1.035,.0009),(1,.0005)]]
    join_rings("Specification plate  /  bezel",piano,rings)
    mesh("Specification plate  /  brushed alloy",silver,rings[-1],[tuple(range(len(pts)))],False)
    if g.MOBILE:
        return
    for points in [[(-54,3),(-50,6),(-38,8),(-28,8),(-10,18),(3,21),(20,20),(42,15),(54,14)],
                   [(-28,8),(-15,13),(-4,17),(8,18),(23,16),(29,12),(28,7)],
                   [(-36,8),(-22,9),(10,11),(35,13),(48,14)]]:
        curve = g.path(points,lod(5,1,1))
        tube("Fastback etching",inset,[pt(x*.001,y*.001,.001) for x,y in curve],.098,lod(5,3,3))
    if not g.GAME:
        import bpy
        for label,y,size in [("22000 rpm  |  508 kW  |  866 N·m",-.006,.0086),
                             ("Powered by Xiaomi",-.022,.0043)]:
            data = bpy.data.curves.new(label,"FONT")
            data.body, data.align_x, data.align_y = label,"CENTER","CENTER"
            data.size = size
            data.materials.append(inset)
            text = g.link("Laser etch  /  "+label,data)
            text.location = pt(0,y,.0018)
            text.rotation_euler.x = .105


def trunk(s):
    g.group = "02  /  Bonnet and deck"
    def shoulder(p,q):
        t = (p-c.D)/(START-c.D)
        a,z = c.roof(c.D,q,s),surface(0,q,s)
        side = edge(c.D,s).lerp(edge(START,s),t)
        return a.lerp(z,t)+(edge(p,s)-side)*q**3-Z*(.006*t*(1-t)*(1-q*q))
    patch("Backlight to wing",paint,front,span,shoulder,s<0)
    seam = front[:-1]+[mix(START,END,t) for t in chord[:-1]]+corner
    tube("Quarter panel shut",inset,[edge(p,s) for p in seam],.45,lod(6,4,3))
    well(s)
    wing(s)
