"""Continuous shoulder, fender and deck loft of the SU7 Max.

Each numbered section sweeps around the vehicle from front centre to rear
centre. The curves run through all four elevations. The outer skin uses C2
longitudinal rails and a cubic B-spline section, not flat front/rear caps.
"""
from functools import lru_cache
from math import pi, sin, cos, sqrt

from mathutils import Vector
from . import geometry as g
from .geometry import (P, SX, SY, SZ, FRONT, REAR, RADII, patch, trimmed, mesh, lod, paint,
                       inset, piano, rails, ramp, mix, bell, sequence, join_rings)

NOSE, TAIL = -110, 1230
MAX_V = 14
# Each triple is (u,w,h). Auxiliary rows control the roll of the bumper,
# lower waist, light shelf, wheel shoulders, upper crease and glass ledge.
sections = {
    -110: [(32,0,43),(33,0,49),(39,0,56),(45,0,73),(42,0,89),
           (34,0,98),(30.8,0,111),(30,0,121),(30,0,126),(30,0,130),
           (31,0,133),(34,0,137),(40,0,145),(48,0,152),(56,0,159.2)],
    -55: [(33,55,43),(34,55,49),(40,55,56),(46,55,73),(43,55,89),
          (35,55,98),(32,55,111),(31.3,55,121),(31.5,55,126),(32,55,130),
          (33,55,133),(36,55,137),(42,55,145),(50,54,152),(57.8,54,161.3)],
    0: [(37,110,43),(38,110,49),(44,110,56),(49,110,73),(47,110,88),
        (40,110,97),(37,110,110),(36,110,121),(36,110,127),(36.5,110,131),
        (38,110,135),(42,109,140),(49,107,146),(57,103,153),(66,99,161.1)],
    36: [(44,144,44),(45,144,49),(50,144,56),(53,145,74),(51,145,87),
         (46,145,97),(43,145,109),(42,145,121),(42.6,145,128),(44,145,133),
         (47,144,138),(52,142,144),(59,138,151),(69,131,158),(79,119,164.4)],
    68: [(60,171,46),(61,172,51),(63,172,58),(65,173,76),(63,174,91),
         (60,175,99),(57,175,110),(56,175,123),(57,175,132),(59,175,139),
         (63,174,145),(68,172,152),(75,166,160),(85,152,166.4),(97,134,171.1)],
    98: [(86,192,45),(86,194,50),(87,195,58),(86,196,79),(84,197,95),
         (82,197.8,105),(81,198,116),(81,198.4,131),(82,198.4,139),(84,198,146),
         (87,196,154),(92,192,162),(99,182,172),(108,164,176.3),(118,145,181.6)],
    126: [(118,201,43),(118,203,49),(119,204,57),(119,206,79),(118,207,99),
          (117.5,208,112),(117.5,208.6,127),(118,208.5,140),(119,208,149),(120,207.5,154),
          (122,205.5,164),(125,200,175),(129,190,185),(133,174,190),(138,152,194.7)],
    154: [(151,205,39),(151,207,46),(151,209,55),(151,211,79),(151,212,101),
          (151,212.6,117),(151,213,137),(151,213,148),(151,212.8,156),(151.5,212,161),
          (152,210,173),(153,204,186),(154,193,196),(157,178,202),(161,158,204)],
}


def side_station(p, width, shoulder, crown, belt, w, door):
    """The double light break on the doors fades into both wheel blisters."""
    bottom = [(36,-9),(44,-5.7),(52,-4),(76,-3.2),(98,-1.5),(111,-.74),
              (130,-.45),(belt-16,0),(belt-2,.2),(belt+1,.06)]
    section = []
    offsets = [-2,-2,-4.8,-6,-2.4,-3.2,-7.6,-5.3,0,.2]
    for (h,y),d in zip(bottom,offsets):
        section.append((p,width+y+door*d,h+9*ramp(949,1015,p)*ramp(142,74,h)))
    section.extend([(p,width-.35,belt+8),
                    (p,width-3.2,mix(belt+8,shoulder,.57)),
                    (p,width-8,shoulder),
                    (p,mix(width-9,w,.50),mix(shoulder,crown,.78)),
                    (p,w,crown)])
    return section


for row in [
        (198,214.2,201,213,164,165,0),
        (240,214.5,205,219.3,166,170,0),
        (287,213.7,206,221.1,168,171.5,.09),
        (324,211.7,207,221.2,170,172,.46),
        (360,209.3,208,221,172.5,182,.88),
        (426,208,208,222,175,184,1),
        (554,206.6,208,225,179.6,183.5,1),
        (658,206.4,211,228.5,183,182,1),
        (735,208.4,216,232,183,180,.75),
        (796,211.9,219,236,178,177.9,.33),
        (836,214,222,240,170,174,.07),
        (876,214.5,223.5,244,168,169,0),
        (919,213.7,222,243,169.5,157,0),
        (959,212,218,240.5,172,140,0),
        (986,209,215,238,174,129,0)]:
    sections[row[0]] = side_station(*row)

sections.update({
    1020: [(1011,191,50),(1012,195,56),(1013,198,65),(1015,201,82),
           (1016,202,102),(1017,202.2,114),(1018,202.5,132),(1017.5,202.8,154),
           (1017,202.6,171),(1016,202,179),(1015,201,188),(1014,198,199),
           (1015,193,216),(1015,182,227),(1017,138,232.2)],
    1055: [(1044,171,56),(1048,177,62),(1051,181,71),(1053,184,91),
           (1054,185,109),(1053,185,118),(1051,185.2,137),(1052,185.4,158),
           (1051,185.3,174),(1048,185,182),(1047,184.5,191),(1045,182,201),
           (1042,176,218),(1040,166,224),(1040,139,227.2)],
    1092: [(1067,136,53),(1071,143,61),(1075,147,74),(1079,151,94),
           (1079,152,111),(1077,152,119),(1076,152,140),(1077,152,159),
           (1075,152,176),(1070,152,181),(1068,152,191),(1065,151,202),
           (1065,149,217),(1062,145,221),(1057,128,224.8)],
    1134: [(1075,97,51),(1080,100,60),(1084,103,76),(1087,103,99),
           (1087.6,103,110),(1085,103,120),(1083,103,140),(1084,103,158),
           (1081,103,175),(1077,103,181),(1076,103,191),(1071,103,203),
           (1070,103,218),(1071,102,222),(1063,96,224.5)],
    1180: [(1078,50,50),(1082,51,59),(1086,52,74),(1089.5,52,99),
           (1090,52,109),(1087,52,119),(1085,52,140),(1086,52,158),
           (1084,52,175),(1080,52,181),(1078,52,191),(1073,52,203),
           (1072,52,219),(1072,52,223),(1066,50,225)],
    1230: [(1079,0,50),(1083,0,59),(1087,0,74),(1090,0,99),
           (1090,0,109),(1088,0,119),(1086,0,140),(1087,0,158),
           (1085,0,175),(1081,0,181),(1079,0,191),(1074,0,203),
           (1073,0,219),(1073,0,223),(1067,0,225.5)],
})
# The Max valance sweeps up behind the rear wheels, exposing more tyre.
for p,controls in sections.items():
    if p>=1018:
        sections[p] = [(u,w,h+11.85*ramp(990,1088,p)*ramp(112,49,h)) for u,w,h in controls]

# Use an interpolating end pair so the hood and cabin have exact joining rails.
_loft = [rails([(p,*s[k]) for p,s in sorted(sections.items())],flat=(1,3))
         for k in range(MAX_V+1)]

@lru_cache(maxsize=20000)
def profile(p):
    samples = [tuple(f(p) for f in rail) for rail in _loft]
    a,b,c,d = samples[0],samples[1],samples[-1],samples[-2]
    return [tuple(2*x-y for x,y in zip(a,b)),*samples,
            tuple(2*x-y for x,y in zip(c,d))]


def basis(v):
    k = min(MAX_V-1,max(0,int(v)))
    t = v-k
    return k, ((1-t)**3/6, (4+t*t*(-6+3*t))/6, (1+t*(3+t*(3-3*t)))/6, t**3/6)


def deck_roll(p,v):
    # Roll the shoulders down into the ends of the active lip. The falloff
    # stays above the lamp aperture and fades across the trunk opening.
    if 986<p<1129 and v>11.6:
        return 4.65*ramp(986,1045,p)*ramp(1129,1080,p)*ramp(11.6,13.84,v)
    return 0


def vh(p,v):
    pts = profile(p)
    i,(a,b,c,d) = basis(v)
    return pts[i][2]*a+pts[i+1][2]*b+pts[i+2][2]*c+pts[i+3][2]*d-deck_roll(p,v)


@lru_cache(maxsize=40000)
def at_height(p,h):
    lo, hi = 0., MAX_V
    for _ in range(21):
        m = (lo+hi)*.5
        if vh(p,m) < h:
            lo = m
        else:
            hi = m
    return (lo+hi)*.5


def section(p,v):
    pts = profile(p)
    k,(a,b,c,d) = basis(v)
    pa,pb,pc,pd = pts[k:k+4]
    u,w,h = (pa[i]*a+pb[i]*b+pc[i]*c+pd[i]*d for i in range(3))
    h -= deck_roll(p,v)
    # A subtle crease along the hem of each wheel opening. Use world distances
    # for a constant-width roll despite the drawing's different X/Z scales.
    for axle,r in zip((FRONT,REAR),RADII):
        if abs(p-axle)<148:
            x = (p-axle)*SX
            y = max(0,h*SZ-r)
            distance = sqrt(x*x+y*y)-r-.036
            w += (1.13*bell(distance,.012,.031)-.33*bell(distance,.061,.017))*ramp(148,108,abs(p-axle))
    # Bring the outermost pressed arch beads in by 2.7 mm each.
    return u,w*(.9815/.9842),h


def surf(p,v,s):
    u,w,h = section(p,v)
    return P(u,w*s,h)


def normal(p,v,s):
    a,b,c = surf(p+.12,v,s)-surf(p-.12,v,s),surf(p,v+.009,s),surf(p,v-.009,s)
    return a.cross(b-c).normalized()*-s


def skin(p,v,s,d=0):
    pt = surf(p,v,s)
    if d:
        pt += normal(p,v,s)*(SY*d)
    return pt


def side(p,h,s,d=0):
    return skin(p,at_height(p,h),s,d)


def sill(p,s):
    return surf(p,MAX_V,s)


def hem(axle,radius):
    """From the rocker panel up and around to the far jamb."""
    rx, rz, centre = (radius+.041)/SX,(radius+.036)/SZ,radius/SZ
    arc = []
    for a in sequence(0,pi,lod(76,38,24)):
        p,h = axle-rx*cos(a), centre+rz*sin(a)
        arc.append((p,at_height(p,h)))
    a,b = arc[0][0],arc[-1][0]
    return ([(a,v) for v in sequence(0,arc[0][1],lod(9,5,3))[:-1]]+arc+
            [(b,v) for v in sequence(arc[-1][1],0,lod(9,5,3))[1:]])


arches = [hem(x,r) for x,r in zip((FRONT,REAR),RADII)]
# High-density rows where the bumper rolls into the hood. Shared vertices
# keep the painted deck, aperture flanges, quarter-glass and fenders together.
def stations():
    result = [NOSE]
    for a,b,n in [
            (NOSE,0,(23,12,7)),(0,154,(42,25,14)),(154,324,(32,19,12)),
            (324,360,(9,6,4)),(360,615,(34,21,12)),(615,796,(30,16,9)),
            (796,919,(26,16,9)),(919,986,(16,8,6)),(986,1020,(10,6,4)),
            (1020,1092,(19,13,8)),(1092,TAIL,(24,17,9))]:
        result.extend(sequence(a,b,lod(*n))[1:])
    return result


P_ROWS = sorted(set(stations()+[98,198,240,287,426,554,658,735,836,876,959,1055,1134,1180]))
V_ROWS = sequence(0,14,lod(42,22,15))
BASE = [(p,0.) for p in P_ROWS]
for arc in arches:
    BASE = [pt for pt in BASE if pt[0]<arc[0][0]]+arc+[pt for pt in BASE if pt[0]>arc[-1][0]]


def shell(s,holes=(),cutouts=None):
    g.group = "01  /  Continuous bodywork"
    outer = (BASE + [(TAIL,v) for v in V_ROWS[1:-1]] +
             [(p,14) for p in reversed(P_ROWS)] + [(NOSE,v) for v in reversed(V_ROWS[1:-1])])
    if cutouts:
        outer = cutouts(outer)
    # Restrict the sampling near the wheel returns, with a rake of points
    # following the lip that cannot be approximated by a Cartesian grid.
    core = [(p,v) for p in P_ROWS[1:-1] for v in V_ROWS[1:-1]]
    for axle, rad in zip((FRONT,REAR), RADII):
        for offset in ([.018,.046,.074] if not g.MOBILE else [.034]):
            for a in sequence(0,pi,lod(50,30,17)):
                p = axle-(rad+.041+offset)*cos(a)/SX
                h = (rad+(rad+.036+offset)*sin(a))/SZ
                core.append((p,at_height(p,h)))
    if holes:
        for boundary in holes:
            mp = sum(a[0] for a in boundary)/len(boundary)
            mv = sum(a[1] for a in boundary)/len(boundary)
            for p,v in boundary[::2]:
                core.append((mix(mp,p,1.08),mix(mv,v,1.10)))
    trimmed("Max  /  stamped skin",paint,outer,list(holes),core,lambda p,v:surf(p,v,s),
            s>0,lambda p,v:normal(p,v,s),aspect=13)
    for arch in arches:
        lip = [surf(p,v,s) for p,v in arch]
        def inside(d):
            return [pt-Vector((s*d,0,0)) for pt in lip]
        join_rings("Folded arch edge",paint,[lip,inside(.012)],s<0,False)
        join_rings("Acoustic liner",inset,[inside(.012),inside(.338)],s<0,False)
        ring = inside(.338)
        ring = ring+[Vector((pt.x,pt.y,.148)) for pt in (ring[-1],ring[0])]
        mesh("Wheel tub",inset,ring,[tuple(range(len(ring)))],False)
    for start,end in [(NOSE,arches[0][0][0]),(arches[0][-1][0],arches[1][0][0]),(arches[1][-1][0],TAIL)]:
        ps = [start]+[p for p in P_ROWS if start<p<end]+[end]
        def lower(p,t):
            a = skin(p,0,s)
            n = normal(p,0,s)
            extra = ramp(930,1080,p)
            rocker = ramp(300,380,p)*ramp(830,766,p)
            z = t*(7+3*extra+1*rocker)
            d = -2+4.25*sin(pi*t)-4*t+4.5*rocker
            return a+n*(d*SY)-Vector((0,0,z*SZ))
        patch("Rocker and undertray",piano,ps,sequence(0,1,lod(6,3,2)),lower,s<0)
        patch("Underfloor return",inset,ps,[0,1],lambda p,t:lower(p,1).lerp(
              Vector((lower(p,1).x*.71,lower(p,1).y*.86,.149+.079*ramp(936,1108,p))),t),s<0)
