"""SU7 Max racetrack lamps. One lower bridge, short upper returns, three nested traces."""
from functools import lru_cache
from math import sqrt
from mathutils import Vector
from . import geometry as g
from . import body as b
from .geometry import (Rail, lod, patch, tube, mix, sequence, path, join_rings, material, bsdf,
                       piano, inset, ramp)
from .optics import aperture, black

main = material("Halo  /  red light pipe","FF3825",.035,.235,"Tail",1.48)
trace = material("Halo  /  red echo","D92230",.11,.26,"Tail",.787)
reflector = material("Halo  /  ruby reflector","700917",.30,.2)
gunmetal = material("Halo  /  smoked rim","5B5152",.44,.286)
lens = material("Halo  /  smoked polycarbonate","241626",.092,.144)
bsdf(lens).inputs["Alpha"].default_value = .148
bsdf(lens).inputs["Coat Weight"].default_value = .129
bsdf(lens).inputs["Specular IOR Level"].default_value = .22
bsdf(lens).inputs["Coat Roughness"].default_value = .114
shade = material("Halo  /  optical cavity","18171E",.085,.33)

# Half-width in the supplied detail, measured from the centre of the logo.
# At the trunk cut x=690. The lateral projection compresses around the corners.
travel = Rail([(0,0),(170,32.14),(345,64.1),(423,78.6),(550,100.3),
               (640,115.15),(690,123.8),(746,134),(803,144.7),
               (844,155.7),(867,163.2),(883,171.2),(894,178.7),(900,184)])
upper_rail = Rail([(0,254.3),(137,253.6),(300,250.4),(390,246.6),(429,242.1),
              (467,229),(503,205.6),(533,179.8),(550,165.8),(564,159.3),
              (582,158.1),(642,158.5),(690,159.6),(774,163),(833,169),
              (865,178.5),(885,190.8),(896,207.5),(900,232.8)],0)
lower_rail = Rail([(0,334.5),(154,333.8),(303,331.1),(450,326),(560,320.9),
              (690,311.6),(766,304.6),(826,295.8),(865,283.4),
              (884,273.8),(895,261.8),(900,233.2)],0)


def upper(x):
    t = max(0,(x-803)/97)
    return mix(upper_rail(x),230-64.25*sqrt(max(.000003,1-t**2.23)),ramp(805,851,x))


def lower(x):
    t = max(0,(x-803)/97)
    return mix(lower_rail(x),230+69.87*sqrt(max(.000003,1-t**2.14)),ramp(805,851,x))


# The wings roll inward at their ends. Fit the last part of the
# guide to the close-up in perspective to keep the radii smooth.
CAM = Vector((0,-4.57,1.07))
AIM = Vector((0,-2.423,.895))
FWD = (AIM-CAM).normalized()
UP = Vector((0,-FWD.z,FWD.y))


def project(p,h):
    offset = b.side(p,h,1)-CAM
    scale = 1867*(47.3/36)/offset.dot(FWD)
    return offset.x*scale,192-offset.dot(UP)*scale


@lru_cache(maxsize=4096)
def uv(x,y):
    u,z = b.TAIL-travel(x),190.93+.186*(254-y)-.94*(x/690)**2
    if x<=697:
        return u,z
    p,h = u,z
    for _ in range(5):
        i,j = project(p,h)
        a,c = project(p+.21,h)
        d,e = project(p,h+.21)
        a,c,d,e = a-i,c-j,d-i,e-j
        scale = .21/(a*e-d*c)
        p += ((x-i)*e-(y-j)*d)*scale
        h += ((y-j)*a-(x-i)*c)*scale
        if abs(x-i)+abs(y-j)<.03:
            break
    blend = ramp(697,808,x)
    return mix(u,p,blend),mix(z,h,blend)


def halo(s):
    g.group = "06  /  Halo signature"
    def at(x,y,d=0):
        return b.side(*uv(x,y),s,d)
    def pos(x,t,d):
        return at(x,mix(upper(x),lower(x),t),d)
    xs = [0]
    for end,count in [(359,(13,7,4)),(565,(25,12,7)),(690,(11,5,3)),
                      (857,(21,10,6)),(899,(16,8,5)),(900,(4,2,1))]:
        xs += sequence(xs[-1],end,lod(*count))[1:]
    edge = [uv(x,upper(x)) for x in xs]+[uv(x,lower(x)) for x in reversed(xs)]
    def rim(d,t):
        return [pos(x,t,d) for x in xs]+[pos(x,1-t,d) for x in reversed(xs)]
    join_rings("Lens return",piano,[rim(0,0),rim(-.51,.026),rim(-4.11,.054)],s>0,False)
    tube("Tail aperture gasket",inset,rim(.05,.0),.723,lod(7,4,3))
    patch("Black light housing",shade,xs,sequence(0,1,lod(8,4,2)),
          lambda x,t:pos(x,t,-3.78),s<0)
    if not g.MOBILE:
        join_rings("Lower bezel reflection",gunmetal,
                   [[at(x,lower(x)-inset_px*ramp(898,817,x),d) for x in xs if x<898]
                    for inset_px,d in [(12.1,-1.2),(4.2,-.79)]],s>0,False)
    # Ribbon widths are measured across the optical path, not along Z. The
    # outer arc therefore keeps its visible thickness even at the two turns.
    def strip(name,mat,route,depth,width,steps):
        pts = path(route,steps)
        rings = []
        for side in (-1,1):
            row = []
            for i,p in enumerate(pts):
                v = (pts[min(len(pts)-1,i+1)]-pts[max(0,i-1)]).normalized()
                n = Vector((-v.y,v.x))
                if i==0:
                    n.x = 0
                off = n*(side*.5*width)
                q = p+off
                # A bevelled end where the two short arms meet the shoulders.
                if i==len(pts)-1:
                    q.x -= .78*off.y
                row.append(at(q.x,q.y,depth))
            rings.append(row)
        join_rings(name,mat,rings,s<0,False)
    # The upper arm terminates well outboard of the badge. Nothing runs
    # across the painted centre except the lower bridge and its three echoes.
    guide = [(0,307.65),(160,306.6),(315,304.2),(470,299.4),
             (585,293.3),(690,284.8),(764,275.6),(810,267.6),
             (847,256.3),(866,245.1),(873,234.1),(871.8,224.4),
             (861,212.2),(837,202.6),(797,195.4),(743,190.5),
             (690,187.5),(627,185.1),(575,184.2),(545,184.2)]
    strip("Ruby diffuser",reflector,guide,-1.79,21.6,lod(6,3,2))
    strip("Halo  /  primary light guide",main,guide,-.61,lod(10.12,13.3,15.5),lod(8,4,2))
    for i in range(3):
        # The return legs nest together more tightly than the lower ones.
        y = 295.4-i*6.9
        start = [(0,y),(164,y-1),(317,y-3.8),(465,y-8.7),(589,y-14.1),
                 (690,273.4-i*7.0),(754,266.6-i*7.48),(799,257.2-i*7.5)]
        turn = [(827-9.7*i,247-6.28*i),(839-12.6*i,236.2-1.94*i),
                (840-12*i,225.9-.55*i),(826-12*i,215+i*2.58),
                (800-8.3*i,208.2+i*3.22),(751,201.4+i*3.75),
                (690,196.9+i*3.85),(607,194.4+i*3.85),(542-4.3*i,194.5+i*3.85)]
        strip("Halo  /  optical trace "+str(i+1),trace,start+turn,-.725,
              lod(1.57,1.93,2.32),lod(6,3,1))
    # The small wedge inside each return is the unlit part of the lamp.
    if not g.MOBILE:
        xs_in = sequence(0,1,lod(16,7,3))
        patch("Reflector pocket",black,xs_in,[0,.52,1],
              lambda x,t:at(mix(492,791,x),mix(246-23*ramp(0,.32,x),247-14*x*x,t),-2.71),s<0)
        strip("Inner reflex",reflector,[(545,228),(603,224),(690,224.8),(765,227)],-2.42,4.36,lod(4,2,1))
    if not g.GAME:
        patch("Smoke lens  /  encapsulation",lens,xs,sequence(0,1,10),
              lambda x,t:pos(x,t,.32+4*t*(1-t)*1.18),s<0)
    # The physical cut between the two lens sections also interrupts the LEDs.
    ys = sequence(0,1,lod(16,6,3))
    patch("Tail lens division",piano,[685,695],ys,lambda x,t:pos(x,t,2.34),s<0)
    return aperture(edge)
