"""Metre-based cabin parts and display UVs. Blender +Y forward, +Z up."""
from math import cos, sin, pi, tau
from mathutils import Vector as V, Matrix
from su7 import geometry as g

SIDES = (-1, 1)
felt = g.material("Deep recess", "090D16", .02, .65, "Nappa")
brushed = g.material("Brushed titanium", "737986", .6, .29, "Hardware")
silver = g.material("Polished chamfer", "CBD3DC", .74, .22, "Hardware")
gloss = g.material("Black glass", "0C1320", .24, .19, "Hardware")
white = g.material("Legends", "E3EAF2", .04, .38, "Hardware", .25)
cluster = g.material("Speed display", "111D33", .05, .22, "Cluster", .25)
media = g.material("Navigation", "1D3957", .06, .17, "Media", .32)
mirror = g.material("Anti-glare silver", "95A9BA", .87, .08, "CabinMirror")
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


def face(m,center,w,h,r,rotation,crop=(1,1,.5)):
    ring = rect(w,h,r,5)
    sx,sz,mid = crop
    panels.append((m,[V(center)+rotation@V((x,0,z)) for x,z in ring],
                   [(sx*x/w+.5,sz*z/h+mid) for x,z in ring]))


def display(name,m,center,w,h,rotation,r=.011,crop=(1,1,.5)):
    slab(name+" shell",gloss,center,w,h,r,.026,rotation)
    p = V(center)
    tube(name+" edge",brushed,[p+rotation@V((x,.002,z)) for x,z in rect(w,h,r)],.0016,5,True)
    face(m,p+rotation@V((0,-.0012,0)),w-.012,h-.012,r*.64,rotation,crop)


def arc(name,m,pos,r,t,axis=None,n=32):
    rot = axis or Matrix.Identity(3)
    tube(name,m,[V(pos)+rot@V((r*cos(tau*i/n),0,r*sin(tau*i/n))) for i in range(n)],t,6,True)


def dial(name,m,pos,r,d,n=24):
    x,y,z = pos
    return tube(name,m,[(x,y+d,z),(x,y,z)],r,n)


def screens():
    # One mirror material with a separate UV rectangle for each pane.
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


def finish(wheel, hub, pitch):
    g.wheel_label = None
    g.group = "04  /  Mirrors and displays"
    screens()
    axis = g.link("Steering axis", None, "02  /  Steering")
    axis.location = hub
    axis.rotation_euler.x = pitch
    for obj in g.parts[wheel]:
        obj.parent = axis


def trim(name, m, pos, w, h, r, size, rot=None):
    rot = rot or Matrix.Identity(3)
    tube(name, m, [V(pos)+rot@V((x,0,z)) for x,z in rect(w,h,r)], size, 6, True)


def pedals(level, forward, x):
    for dx, w, h in ((-.114,.095,.079),(.071,.065,.132)):
        box("Pedal", brushed, (x+dx,forward,level), (w,.024,h), .008, -.23)
        for i in range(5):
            z = (i-2)*h*.15
            box("Grip", felt, (x+dx,forward-.013+z*.232,level+z), (w*.85,.006,.006), .002)


def vent(pos, w, h, rot=None, vertical=False):
    rot = rot or Matrix.Identity(3)
    def point(x,y,z):
        return V(pos)+rot@V((x,y,z))
    slab("Vent recess", felt, pos,w,h,.009,.019,rot)
    trim("Vent perimeter",brushed,point(0,-.001,0),w,h,.009,.0025,rot)
    if vertical:
        for i in (-2,-1,0,1,2):
            x = i*w*.145
            tube("Vertical vane",brushed,[point(x,-.002,z*h) for z in (-.41,.41)],.002)
    else:
        for i in (-1,0,1):
            tube("Horizontal vane",brushed,[point(x*w,-.002,i*h*.19) for x in (-.45,.45)],.0016)
    slab("Vent tab",silver,point(0,-.007,0),.027,.007,.002,.006,rot)
