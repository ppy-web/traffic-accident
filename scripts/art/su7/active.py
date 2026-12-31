"""Roof lidar and animated, flush-fitting deck wing for the new SU7 Max."""
from math import cos, sin, pi
from mathutils import Vector, Matrix
from . import geometry as g
from . import canopy as c
from .geometry import (P, sc, mix, lod, sequence, patch, grid, join_rings, tube, block, mesh,
                       bsdf, material, piano, inset, paint)

PIVOT = Vector((0,-2.22,1.04))
WING_LIFT = .145
CRUISE = -.345
BRAKE = -.51
blade = paint.copy()
blade.name = "Capri blue  /  active airfoil"
g.roles[blade] = "Spoiler"
arm = material("Wing bracket  /  satin carbon","171C23",.38,.29,"Spoiler")
seal = material("Wing underside","111418",.2,.41,"Spoiler")


def trunk(s,ps,qs):
    """The moving panel and stationary trunk meet on a single shut-line."""
    g.group = "02  /  Bonnet and deck"
    a,b = 988.9,1016.8
    mid = [a]+[p for p in ps if a<p<b]+[b]
    stop = .973
    span = [q for q in qs if q<stop]+[stop]
    def lid(p,q):
        return c.deck(p,q,s)
    patch("Trunk shoulder",paint,[p for p in ps if p<a]+[a],qs,lid,s<0)
    patch("Trailing edge",paint,[b]+[p for p in ps if p>b],qs,lid,s<0)
    patch("Deck return",paint,mid,[stop]+[q for q in qs if q>stop],lid,s<0)
    # Recess the well below the outer surface. It remains visible at full lift.
    contour = ([(a,q) for q in span[:-1]]+[(p,stop) for p in mid[:-1]]+
               [(b,q) for q in reversed(span)])
    edge = [lid(p,q) for p,q in contour]
    z = Vector((0,0,.032))
    tube("Spoiler perimeter gasket",inset,edge,.75,lod(8,5,3))
    join_rings("Spoiler well return",inset,[edge,[p-z for p in edge]],s>0,False)
    patch("Spoiler well",piano,mid,span,lambda p,q:lid(p,q)-z,s<0)
    for u in [1008,1019]:
        block("Actuator socket",inset,(u,s*89,230-((u-1008)*.3)),(10,17,5),1.7)
    g.group = "04  /  Active aero"
    def foil(p,q):
        v = (p-a)/(b-a)
        return c.deck(mix(a+.45,b-.47,v),q*.993,s,.4+1.2*sin(v*pi)*(1-.6*q*q))
    patch("Retractable wing",blade,mid,span,foil,s<0)
    flange = [foil(p,q) for p,q in contour]
    down = Vector((0,0,.014))
    join_rings("Painted wing edge",blade,[flange,[v-down*.36 for v in flange]],s<0,False)
    join_rings("Dark wing lip",arm,[[v-down*.36 for v in flange],[v-down for v in flange]],s<0,False)
    patch("Airfoil undersurface",seal,mid,span,lambda p,q:foil(p,q)-down,s>0)
    # Paired folded links disappear below the well on retraction.
    for u in [1009,1020]:
        block("Wing support",arm,(u,s*89,215-(u-1009)*.34),(6,8,45),1.4,.11)
    block("Wing saddle",arm,(1013,s*89,234.5),(22,12,4),1.45,.31)


def animate():
    rig = g.link("SU7 Max  /  active rear spoiler",None,"04  /  Active aero")
    rig.location = PIVOT
    rig.empty_display_size = .075
    for obj in g.parts["Spoiler"]:
        obj.parent = rig
        obj.matrix_parent_inverse = Matrix.Translation(-PIVOT)
    if not g.GAME:
        sc.frame_start, sc.frame_end = 1, 94
        for t,lift,angle,key in [(1,0.,0.,"Retracted"),(32,WING_LIFT,CRUISE,"Raised"),
                                  (60,WING_LIFT,BRAKE,"Air brake"),(94,0.,0.,"Return")]:
            rig.location.z = PIVOT.z+lift
            rig.rotation_euler.x = angle
            rig.keyframe_insert(data_path="location",frame=t)
            rig.keyframe_insert(data_path="rotation_euler",frame=t)
            sc.timeline_markers.new(key,frame=t)
        sc.frame_set(32)
    return rig


def lidar():
    """A miniature transverse optical window under a sculpted black radome."""
    g.group = "05  /  Sensor suite"
    dark = material("Lidar optical glass","080E17",.14,.164)
    # Anti-reflective cover with a faint blue-black return.
    bsdf(dark).inputs["Specular IOR Level"].default_value = .075
    bsdf(dark).inputs["Coat Weight"].default_value = .033
    bsdf(dark).inputs["Coat Roughness"].default_value = .17
    # Horizontal sections tuck directly below the roof at the rear.
    # h is absolute: the top of the radome sits just above the roof highlight.
    stations = [(486,2,299.2,297.7),(488,17,304.4,295.6),(490.5,25.8,313,295.6),
                (493.3,30.4,319.5,296.7),(498,32,324.3,297.8),(505,32.7,327.2,301),
                (515,31.4,329.1,305.2),(527,29.1,330.4,309.8),(542,25.1,330.4,314.4),
                (558,19.7,328.7,318.3),(574,12,325.9,321),(585,1.8,324.6,323.5)]
    rw,top,base = g.rails(stations)
    def cap(u,q):
        k = q*pi
        w = rw(u)*sin(k)
        # The circular crown falls away to a low leading face.
        f = ((cos(k)+1)*.5)**.62
        return P(u,w,mix(base(u),top(u),f))
    xs = [a[0] for a in stations]
    if not g.MOBILE:
        xs = sorted(xs+[(a+b)*.5 for a,b in zip(xs,xs[1:])])
    rings = [[cap(u,q) for q in sequence(0,2,lod(44,22,14))[:-1]] for u in xs]
    join_rings("Roof lidar  /  streamlined fairing",piano,rings)
    for ring in [rings[0],rings[-1]]:
        mesh("Sensor housing cap",piano,ring,[tuple(range(len(ring)))])
    def window(t,v):
        k = t*2-1
        return P(485.6+3.7*v+4.1*k*k, (24+v*2.2)*k,
                 299.85+16.6*v+1.35*(1-k*k))
    grid("Lidar  /  optical window",dark,lod(28,14,8),lod(7,3,2),window,True)
    for v in (0,1):
        g.line("Optical bezel",piano,lod(28,14,8),lambda t:window(t,v),.88,lod(8,5,3))
    for k in (-1,1):
        g.line("Optical bezel",piano,4,lambda t:window(.5+.5*k,t),1,lod(7,4,3))
    if not g.MOBILE:
        shield = material("Lidar aperture","0D1726",.14,.167)
        bsdf(shield).inputs["Specular IOR Level"].default_value = .055
        bsdf(shield).inputs["Coat Weight"].default_value = .021
        for j in [-1,0,1]:
            grid("Receiver",shield,lod(8,3,2),2,
                lambda t,v:window(.5+j*.16+.085*(t-.5),.37+.32*v)+Vector((0,.0024,0)),True)
