"""Water-drop optics. Digitised landmarks from the supplied 1049 x 606 close-up."""
from functools import lru_cache
from math import sin, cos, radians, pi
from mathutils import Vector

from . import geometry as g
from . import body as b
from .geometry import (lod, path, line, tube, grid, join_rings, mix, bell, rounded, material,
                       trim, silver, inset, smoke, piano)
from .optics import aperture, fill, crystal, black

# Calibrate the view against the hood seam and corners of the original opening.
# Solve on the actual panel. The other side uses exactly the same parameters.
A, E = radians(27.5), radians(6.8)
TARGET = Vector((-.750,2.27,.627))
AXIS = Vector((-sin(A)*cos(E),cos(A)*cos(E),sin(E)))
RIGHT = Vector((-cos(A),-sin(A),0))
UP = Vector((sin(A)*sin(E),-cos(A)*sin(E),cos(E)))
WIDTH = .81
reflector = material("Matrix  /  vapour deposited alloy","8691A6",.62,.25,"Chrome")
prism = material("Matrix  /  dichroic coating","354964",.54,.112)
glass_edge = material("Matrix  /  inner silver","AAB6C6",.42,.24,"Chrome")
diode = material("Matrix  /  pencil beam","C3CDDF",.26,.16,"Led",.61)
socket = material("Matrix  /  deep aperture","0D1220",.18,.165)
satin = material("Matrix  /  satin shield","535D71",.51,.271)
white = material("Matrix  /  daylight blade","F2F6FF",.07,.19,"Led",1.72)
flint = material("Matrix  /  caustic edge","BBC8D8",.67,.184,"Chrome",.19)
veil = material("DRL  /  frosted edge","98A6BD",.36,.28,"Chrome",.17)


@lru_cache(maxsize=8192)
def pick(x,y,depth=0):
    # A two-coordinate Newton solve keeps the liner on the curved wing.
    ray = TARGET + (RIGHT*(x-524.5)+UP*(303-y))*(WIDTH/1049)
    p,h = (x-152)*.175+7,133+(347-y)*.173
    for _ in range(5):
        pt = b.side(p,h,-1,depth)
        r = ray-pt
        u,v = b.side(p+.34,h,-1,depth)-pt,b.side(p,h+.34,-1,depth)-pt
        a,bx,c,d = u.dot(RIGHT),u.dot(UP),v.dot(RIGHT),v.dot(UP)
        p += .34*(r.dot(RIGHT)*d-r.dot(UP)*c)/(a*d-bx*c)
        h += .34*(r.dot(UP)*a-r.dot(RIGHT)*bx)/(a*d-bx*c)
        if abs(r.dot(RIGHT))+abs(r.dot(UP)) < .00005:
            break
    return p,h


outline = [(150,350),(161,331),(191,307),(266,263),(383,208),(504,162),
           (606,131),(732,98),(815,85),(845,86),(864,95),(875,118),
           (874,161),(866,207),(853,251),(834,291),(808,318),(762,340),
           (683,361),(548,389),(440,400),(339,399),(249,392),(184,380),(157,368)]


def headlamp(s):
    g.group = "06  /  Water drop optics"
    def W(p,h,d=0):
        return b.side(p,h,s,d)
    def point(x,y,d):
        return W(*pick(x,y,-2.47),d)
    loop = path([pick(x,y) for x,y in outline],lod(5,2,1),True)
    # Body-colour fender cap above the outer lamp edge. A second panel line
    # continues across the bumper until it meets the wheel arch.
    corner,h = pick(504,162)
    end = b.at_height(corner,h)
    line("Fender cap joint",inset,lod(15,7,4),
         lambda t:b.skin(mix(80.1,corner,t),mix(14,end-.025,t),s,.23),.245,lod(6,4,3))
    seam = path([pick(867,196),(144.8,160.1),(169.2,162.87),(193.7,164.12),
                 (211.6,163.54)],lod(7,3,2))
    tube("Bumper corner joint",inset,[W(p,h,.23) for p,h in seam],.264,lod(6,4,3))
    def ring(scale,depth):
        return [W(mix(75,p,scale),mix(150,h,scale),depth) for p,h in loop]
    join_rings("Water drop  /  rolled rim",piano,
               [ring(1,0),ring(.99,.35),ring(.967,-.15),ring(.934,-5.76)])
    tube("Water drop  /  gasket",inset,ring(1,-.01),.72,lod(7,4,3),True)
    if not g.MOBILE:
        tube("Lens moulding",trim,ring(.966,.02),.53,lod(6,4,3),True)
    fill("Optical carrier",black,loop,lambda p,h:W(p,h,-5.68),lod(3.3,6,10))
    if not g.GAME:
        fill("Curved polycarbonate",crystal,loop,
             lambda p,h:W(p,h,.12+1.13*bell(p,74,51)*bell(h,152,18)),2.43)

    def ribbon(name,m,rows,depth,segments=1):
        # Matched pairs of rails define the changing width and rake of a blade.
        rails = []
        for i in (0,2):
            uv = [pick(row[i],row[i+1],depth) for row in rows]
            rails.append([W(p,h,depth) for p,h in path(uv,segments)])
        join_rings(name,m,rails,s>0,False)

    # Dark surround and satin return, widening into a small inward pointing fin.
    upper = [(366,274,367,274.9),(416,240,467,245),(510,188,536,196),
             (604,154,603,158),(732,121,730,125),(800,110,799,114),
             (819,114,814,119),(824,136,819,137),(815,190,808,191)]
    lower = [(362,352,362,353),(461,329,445,371),(532,354,514,376),
             (654,344,652,361),(740,322,731,339),(767,310,763,323),
             (788,274,786,298),(802,231,808,226)]
    for j,curve in enumerate((upper,lower)):
        depth = -2.81 if j==0 else -3.58
        ribbon("Reflector  /  "+("upper" if j==0 else "lower"),reflector,curve,depth,lod(6,3,1))
        if not g.MOBILE:
            edge = path([pick(*xy[:2],depth) for xy in curve],lod(5,2,1))
            tube("Faceted trim",glass_edge,[W(p,h,depth+.15) for p,h in edge],.243,lod(5,3,3))

    # Four compact, rounded-square projector cups. The rows are staggered.
    for idx,(cx,cy) in enumerate(((645,179),(770,157),(608,300),(735,276))):
        def local(x,y,d):
            return point(cx+x-.195*y,cy+y+.19*x,d)
        def frame(width,height,d):
            corners = [(-width,-height),(width,-height),(width,height),(-width,height)]
            return [local(x,y,d) for x,y in rounded(corners,.286,lod(6,2,1))]
        join_rings("Matrix projector "+str(idx+1),socket,
                   [frame(22,22,-5.8),frame(21,21,-2.83),frame(18,20,-2.52)])
        join_rings("Cut aluminium cup",glass_edge,[frame(19.2,20.4,-2.56),frame(17.2,18.85,-2.47)])
        join_rings("Lens chamfer",satin,[frame(17.2,18.85,-2.47),frame(12.6,13.4,-3.89)])
        grid("Dichroic lens",prism,lod(10,4,2),lod(10,3,2),
             lambda t,v:local((t-.5)*32,(v-.5)*35,-3.23+.87*sin(pi*t)*sin(pi*v)))
        if not g.MOBILE:
            grid("Lower prism",reflector,lod(8,2,1),1,
                 lambda t,v:local(-15+t*27,13-3*t-12*v*(1-t),-2.38+.12*sin(pi*t)))
            if not g.GAME:
                # Cut inner and outer walls in the recessed projector cup.
                grid("Prism  /  sloping wall",flint,4,9,
                     lambda t,v:local(-16+t*(1+6*v),-16+29*v,-2.33+.35*sin(pi*v)*t))
                grid("Prism  /  lower facet",satin,7,2,
                     lambda t,v:local(-7+t*20,8+5*t+v*4,-2.24+.13*v))
                grid("Prism  /  return",glass_edge,3,5,
                     lambda t,v:local(8+6*v-5*v*t,-16+9*v,-2.26+.19*t))
                grid("Projection  /  lens",prism,14,12,
                     lambda t,v:local(-10+21*t,-12+20*v,
                                      -2.65+1.26*sin(pi*t)*sin(pi*v)))
            line("Projector glint",diode,lod(7,2,1),lambda t:local(14.8-3*t*t,-9+t*19,-2.29),
                 .236,lod(5,3,3))
        if not g.GAME:
            grid("Concave baffle",socket,12,6,
                 lambda t,v:local(-9+19*t,-11+v*(7+2*sin(pi*t)),-2.41+.26*sin(t*pi)))
            tube("Lens perimeter",satin,frame(20,22,-2.8),.28,6,True)
    for cx,cy in ((708,170),(674,291)):
        ribbon("Beam separator",diode,[(cx+1,cy-16,cx+8,cy-17),
                                       (cx-7,cy+15,cx-1,cy+14)],-2.21)

    # Wide smoked spar and a single continuous tapered daytime guide.
    spine = [(175,346,175,355),(242,317,248,360),(422,271,438,331),
             (632,222,638,287),(772,202,781,252),(850,189,844,211)]
    ribbon("Projector bridge",smoke,spine,-1.86,lod(8,4,2))
    guide = [(204,347,204,348),(219,335,225,346),(277,324,285,337),
             (383,304,391,318),(496,281,503,296),(606,255,615,269),
             (704,230,714,245),(767,214,766,230),(780,213,778,223)]
    if not g.GAME:
        ribbon("Daylight  /  diffuser",veil,
               [(x-1,y-1.8,u+1,v+1.7) for x,y,u,v in guide],-1.12,8)
    else:
        # Preserve the DRL at the smaller on-screen footprint of game LODs.
        pad = lod(0,1.4,2.25)
        guide = [(x,y-pad,u,v+pad) for x,y,u,v in guide]
    ribbon("Daylight  /  tapered light guide",white,guide,-.87,lod(8,4,2))
    if not g.MOBILE:
        edge = path([pick(*row[2:],-.87) for row in guide],lod(6,2,1))
        tube("DRL  /  light pipe",silver,[W(p,h,-1.19) for p,h in edge],.35,lod(6,3,3))
    if not g.GAME:
        from .badges import lettering
        def etched(x,y):
            u = 816.6-x*s
            return W(*pick(u,210.4-.28*(u-816.6)-y,-1.21),-1.21)
        lettering("Guide etch","xiaomi matrix",diode,etched,37.5,3.26,1.82,1.83)
    return aperture(loop)
