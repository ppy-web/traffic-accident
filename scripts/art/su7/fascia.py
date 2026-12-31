"""Open bumper ducts, second-generation grille, radar, and rear valance."""
from math import pi, sin
from mathutils import Vector
from . import geometry as g
from . import body as b
from .optics import aperture, fill
from .geometry import (P, SY, SZ, mix, path, sequence, lod, mesh, tube, line, block, patch,
                       join_rings, trim, paint, piano, inset, ruby, smoke, backup)

def duct(s,coords,what,depth):
    """Shape the body-coloured outer return and recessed inner guide vane."""
    loop = path(coords,lod(6,3,2),True)
    def f(p,h,d):
        return b.side(p,h,s,d)
    mid = sum(loop,Vector((0.,0.)))/len(loop)
    def ring(t,d):
        return [f(*pt.lerp(mid,t),d) for pt in loop]
    join_rings(what+"  /  edge",paint,[ring(0,0),ring(.053,-.19),ring(.09,-1.05)])
    join_rings(what+"  /  wall",piano,[ring(.09,-1.05),ring(.18,-2.33),ring(.23,-depth)])
    fill(what+"  /  shadow",inset,loop,lambda p,h:f(p,h,-depth),lod(3,7,11))
    return aperture(loop)


def nose(s):
    g.group = "01  /  Front bumper"
    slots = [duct(s,[(88,116),(95,122.6),(113.3,128.2),(120.4,126.7),(117.4,111),
                     (108,93),(99,74),(94,70),(91,75),(88,96)],"Air curtain",9.5)]
    line("Deflector",trim,lod(14,7,4),lambda t:b.side(97.5+5.7*t,77+44*t,s,-6.2),.76,lod(7,4,3))
    # The centre of the trapezoid grille houses the large 4D radar on MY26.
    coords = [(-110,95.8),(-70,95.9),(-24,95.7),(-4,95.2),(8,92.9),
              (19,86.6),(35,73),(50,58.4),(52.7,51),(52,46.7),
              (40,45.7),(0,45.6),(-63,45.7),(-110,45.8)]
    loop = path(coords,lod(6,3,2))
    slots.append(aperture(loop))
    def lip(p,h):
        return b.side(p,h,s)
    def ring(t,d):
        result = []
        for p,h in loop:
            a = lip(p,h)
            w = abs(a.x/SY)
            # Project this surface back into a deep, near-vertical throat.
            inner = P(43+14*(w/164)**3+d,s*w*.932,mix(69,h,.837))
            result.append(a.lerp(inner,t))
        return result
    edge = ring(0,0)
    throat = ring(1,0)
    join_rings("Gloss black grille surround",piano,[edge,ring(.38,-10),throat],s<0,False)
    join_rings("Air shutter box",inset,[throat,ring(1,21)],s>0,False)
    mesh("Air shutter panel",inset,ring(1,21),[tuple(range(len(loop)))],False)
    tube("Grille lip",piano,edge,1.18,lod(7,4,3))
    # Thick outboard gurney, top and bottom painted fins and the dark side inlet.
    points = [(77,87.2),(99,87.3),(112,85.2),(130,72),(143,58),(141,54.2),(83,54),(76,57)]
    profile = path(points,lod(6,3,2),True)
    def mouth(w,h,k=0):
        return P(39.8+13*(w/164)**3+k,s*w,h)
    rim = [mouth(w,h) for w,h in profile]
    join_rings("Brake air guide",piano,[rim,[mouth(w,h,21) for w,h in profile]],s>0)
    mesh("Brake duct backing",inset,[mouth(w,h,20) for w,h in profile],
         [tuple(range(len(profile)))],False)
    line("Brake duct vane",trim,7,lambda t:mouth(78+49*t,72,5),.9,lod(6,4,3))
    tube("Painted air guide",paint,rim,1.78,lod(8,5,4),True)
    for h in (60.7,72.8,84.7):
        line("Horizontal shutter",trim,lod(9,4,2),lambda t:P(48+3*t*t,s*77*t,h),.92,lod(6,4,3))
    for w in [22,45,69.8]:
        block("Shutter upright",inset,(50,s*w,70),(9,1.9,39),.6)
    # Ground-effect trim follows the exact lower edge of the bumper.
    ps = [p for p in b.P_ROWS if p<=b.arches[0][0][0]]+[b.arches[0][0][0]]
    def splitter(p,v):
        a = b.surf(p,0,s)
        n = b.normal(p,0,s)
        return a+n*SY*(1.24+2.1*sin(pi*v)-2.85*v**4)-Vector((0,0,SZ*v*7.45))
    patch("Leading splitter",piano,ps,sequence(0,1,lod(7,3,2)),splitter,s<0)
    return slots


def radar():
    g.group = "05  /  Sensor suite"
    block("4D radar  /  mount",piano,(45,0,70),(16,45,34),3.1)
    block("4D radar  /  window",smoke,(36.7,0,70),(2.5,39,29),1.63)
    block("4D radar  /  lens",trim,(35.35,0,70),(.72,37,27),.28)


def rear(s):
    g.group = "01  /  Rear bumper"
    slots = [duct(s,[(1076,137),(1065,151),(1055,145),(1049,124),
                    (1043,104),(1046,102),(1061,112),(1073,126)],"Rear extraction",10)]
    line("Extractor vane",trim,5,lambda t:b.side(1051+t*20,131+t*2,s,-4),1.05,4)
    # Rear diffuser climbs into the bumper corners. A deep plate recess lies
    # between the two sculpted body-colour exhaust-free fairings.
    profile = [(1230,126.5),(1164,126.5),(1114,126.2),(1091,123.1),(1067,113),
               (1048,97),(1039,85),(1037,76),(1041,71),(1060,69.8),
               (1093,66.7),(1150,64.6),(1230,64.5)]
    loop = path(profile,lod(6,3,2))
    slots.append(aperture(loop))
    def fixed(p,h,d=0):
        return b.side(p,h,s,d)
    def valance(p,h,d=0):
        original = fixed(p,h)
        w = abs(original.x/SY)
        u = 1088.3-3.2*(w/118)**2-42*(w/197)**7
        return P(u+d,w*s,h)
    ring = [fixed(p,h) for p,h in loop]
    inner = [valance(p,h,-1.5) for p,h in loop]
    join_rings("Diffuser surround",piano,[ring,inner],s<0,False)
    fill("Valance tray",piano,loop,lambda p,h:valance(p,h,-1.8),lod(5,9,16))
    tube("Diffuser perimeter",piano,ring,1.25,lod(7,4,3))
    # Body-colour arch over each reflector pocket.
    top = [(78,63),(78.5,94),(84,109),(99,115.3),(123,115),(144,112),
           (158,105),(169,92),(172,76),(172,62)]
    lower = [(84,63),(85,81),(91,88),(101,90),(122,90),(143,89),
             (154,86),(162,81),(165,73),(165,62)]
    def band(w,h,d):
        u = 1088.3-3.2*(w/118)**2-42*(w/197)**7
        return P(u+d,w*s,h)
    aa,cc = [path(poly,lod(6,3,2)) for poly in (top,lower)]
    def fair(t,d):
        return [band(*a.lerp(c,t),d) for a,c in zip(aa,cc)]
    join_rings("Diffuser blade",paint,[fair(0,1),fair(.14,2.37),fair(.48,2.52),fair(1,1.85)],s<0,False)
    join_rings("Fairing return",trim,[fair(0,1),fair(0,-2)],s<0,False)
    join_rings("Reflector return",inset,[fair(1,1.85),fair(1,-2)],s>0,False)
    line("Rear cat's eye",ruby,lod(22,10,5),lambda t:band(91+t*60,83.5-t**3*2,1.3),2.47,lod(8,5,3))
    line("Reverse blade",backup,lod(20,9,5),lambda t:band(94+t*56,70-t**3,1),1.02,lod(6,4,3))
    rim = [(w,h) for w,h in path([(0,60),(68,60),(131,60.5),(163,61),(181,65),
                                   (190,71),(197,79)],lod(7,4,2))]
    join_rings("Diffuser keel",inset,[[band(w,h+d,k) for w,h in rim]
               for d,k in [(9,0),(5,1),(0,-1),(-2,-9)]],s>0,False)
    return slots
