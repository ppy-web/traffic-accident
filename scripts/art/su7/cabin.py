"""Dark cockpit, sculpted seat bolsters and the glazing's inner frames.

The detailed cabin is for external inspection in Blender. The game uses its
own interactive cockpit and a lower-cost silhouette behind the tinted glass.
"""
from math import pi, sin, cos
from mathutils import Vector
from . import geometry as g
from . import canopy as c
from .geometry import (P, mix, path, sequence, rails, lod, tube, line, block, mesh, grid,
                       material, join_rings, piano, inset, silver, seat, pad, trim)

leather = material("Midnight  /  nappa","22272E",.04,.56,"Interior")
fluting = material("Midnight  /  microfibre","353B42",.02,.63,"Interior")
stitch = material("Pearl stitching","969FA7",.09,.54,"Interior")
vent = material("Vented console","10171E",.13,.35,"Interior")
azure = material("Ambient light","76D5FF",.18,.23,"Interior",1.75)
screen = material("Infotainment","203344",.1,.13,"Interior",.34)
mirrored = material("Rear view","8D9CA8",.94,.071,"Chrome")


def cushion(name,mat,rows,depth=.0):
    """Soft closed seat shell. Rows are (h,u,w,half width,half thickness)."""
    zz = [a[0] for a in rows]
    uc,wc,rx,ry = rails(rows)
    heights = sequence(zz[0],zz[-1],lod(len(rows)*3,len(rows),5))
    th = sequence(0,2*pi,lod(32,14,8))[:-1]
    def signed(x):
        return (1 if x>=0 else -1)*abs(x)**.58
    rings = [[P(uc(h)+ry(h)*signed(cos(t))+depth*abs(sin(t))**2,
                wc(h)+rx(h)*signed(sin(t)),h) for t in th] for h in heights]
    n = len(th)
    vs = [v for ring in rings for v in ring]
    faces = [(j*n+i,j*n+(i+1)%n,(j+1)*n+(i+1)%n,(j+1)*n+i)
             for i in range(n) for j in range(len(heights)-1)]
    faces.extend([tuple(reversed(range(n))),tuple(range(len(vs)-n,len(vs)))])
    mesh(name,mat,vs,faces)


def chair(x,w,back=False):
    z = -15 if back else 0
    def row(h,u,dx,a,d):
        return (h+z,x+u,w+dx,a,d)
    block("Seat cushion",leather,(x-27,w,128+z),(107,111,36),13)
    # A continuous wrap behind the shoulders with padded side wings.
    cushion("Rear back" if back else "Active sport back",seat,
            [row(118,-2,0,43,12),row(137,1,0,57,17),row(163,5,0,58,18),
             row(190,11,0,53,17),row(218,19,0,55,14),row(238,25,0,52,12),
             row(250,29,0,38,10),row(254,31,0,23,7)],-5)
    cushion("Sleep headrest" if back else "Front headrest",fluting,
            [row(246,26,0,15,6),row(249,26,0,27,12),row(256,27,0,30,16),
             row(279,30,0,28,15),row(287,31,0,23,13),row(290,31,0,15,8)])
    if not g.MOBILE:
        for sign in [-1,1]:
            cushion("Side bolster",leather,[row(144,-18,44*sign,8,12),
                    row(165,-14,45*sign,11,18),row(194,-5,40*sign,10,16),
                    row(219,1,43*sign,10,12),row(235,9,41*sign,9,9),row(248,21,30*sign,6,5)])
    if not g.GAME:
        cushion("Quilted insert",fluting,[row(145,-13,0,30,3),row(169,-12,0,36,4),
                row(202,-4,0,32,3),row(224,3,0,36,4),row(241,11,0,32,3)])
        for sign in [-1,1]:
            seam = [P(x+a,w+sign*y,h+z) for a,y,h in [(-35,48,153),(-31.5,49,170),(-21,44,194),
                    (-10,46,220),(1.5,44,235),(13,32,246)]]
            tube("Double stitching",stitch,path(seam,6),.24,5)
            tube("Headrest seam",seat,path([P(x+u,w+sign*y,h+z)
                 for u,y,h in [(26,27,250),(28,30,256),(30,28.2,279),(31,24,286),(31,11,290)]],4),.61,5)
            block("Seat pad",pad,(x-33,w+49*sign,149+z),(86,16,20),7.5)
        for h,offset in [(160,-16.2),(178,-14.9),(196,-9.6),(214,-4.9),(225,-1)]:
            line("Nappa stitching",seat,16,
                 lambda t:P(x+offset-1.02*sin(pi*t),w-31+62*t,h-3.8*sin(pi*t)+z),.28,4)


def controls():
    # Left-hand drive. The steering rim is flatter at the bottom, with a
    # separate gloss-black spoke, silver inlay, centre pad and two scrolls.
    def sw(x,h,d=0):
        return P(461-(h*.235)+d,-89+x,201+h)
    rim = [sw(38.2*cos(a),max(-34.8,38.6*sin(a))) for a in sequence(0,2*pi,lod(90,34,17))[:-1]]
    block("Steering column",vent,(432,-89,192),(44,32,30),7,.24)
    g.wheel_label = "SteeringWheel"
    tube("Nappa steering wheel",leather,rim,4.55,lod(13,6,4),True)
    block("Steering hub",leather,(459,-89,201),(12,40,29),5.9,.24)
    for sign in [-1,1]:
        tube("Wheel spoke",leather,[sw(sign*x,y) for x,y in [(12,-3),(23,1),(37,1)]],4.57,lod(9,5,3))
        if not g.MOBILE:
            tube("Lower spoke",trim,[sw(sign*14,-6),sw(sign*10,-14),sw(sign*5,-34)],3.4,lod(8,5,3))
        if not g.GAME:
            block("Thumb controls",piano,(463,-89+sign*25,202),(6,14.5,12),2.5,.25)
            tube("Wheel roller",silver,[sw(sign*x,2,5.5) for x in (22,28)],1.42,9)
            tube("Metal spoke inlay",silver,[sw(sign*x,y,4.6) for x,y in [(34,-4),(19,-6),(6,-28)]],.69,7)
    g.wheel_label = None
    # 16.1-inch central display and 7.1-inch driver binnacle.
    block("Centre display",vent,(421,0,217.4),(5.5,79,49),2.41,-.17)
    block("Driver display",piano,(407,-89,219),(10,42,17),3.96,-.12)
    if not g.GAME:
        block("Display glass",screen,(424,0,217.4),(.79,76.5,46.1),.35,-.17)
        block("Instruments",screen,(412.2,-89,218.8),(.64,38.5,14),.27,-.12)
        block("Charging tray",leather,(471,0,159),(110,53,11),4.9,.16)
        for k in [-1,1]:
            block("Phone pad",vent,(467,k*12.1,165),(45,19,2),.9,.16)
            line("Pad piping",silver,3,lambda t:P(429+t*79,k*24,172-13*t),.61,5)
        for u in (507,532):
            tube("Cupholder",trim,[P(u+11*cos(a),11*sin(a),159.6-.18*(u-508+11*cos(a)))
                 for a in sequence(0,2*pi,40)[:-1]],1,7,True)


def build():
    g.group = "03  /  Midnight interior"
    block("Cabin floor",inset,(631,0,92),(562,344,48),7.5)
    block("Firewall",vent,(336,0,142),(72,335,137),9)
    block("Rear bulkhead",seat,(869,0,160),(79,337,122),16)
    block("Parcel shelf",seat,(894,0,224),(134,289,13),5)
    block("Centre tunnel",seat,(508,0,122),(230,58,56),13)
    block("Armrest",leather,(576,0,157),(89,58,32),13)
    for s in [-1,1]:
        block("Inner door cards",seat,(605,s*173,151),(490,19,133),8)
        chair(549,89*s)
        chair(800,92*s,True)
        # The curved ledge stays below the exterior glass at the corners.
        pts = [c.roof(360,q,s,-5) for q in sequence(0,1,lod(34,17,8))]
        join_rings("Windshield scuttle",leather,[pts,[P(389,s*169*q,216-3*q*q) for q in sequence(0,1,len(pts)-1)],
                   [P(406,s*169*q,209-3*q*q) for q in sequence(0,1,len(pts)-1)]],s>0,False)
        line("A-pillar trim",seat,lod(26,13,6),lambda t:c.green(366+202*t,.939,s,-7.5)-Vector((0,0,.026)),5.46,lod(8,5,4))
        line("Inner waist trim",leather,lod(40,18,11),lambda t:c.green(368+495*t,0,s,-6),5.3,lod(9,5,4))
        # Black ceramic border under the windscreen and rear glass.
        for p0,p1,depth in [(360,371,1.2),(502,518,1),(842,852,1),(966,986,1)]:
            grid("Silk-screen border",vent,lod(24,14,7),2,lambda t,v:c.roof(mix(p0,p1,v),t,s,-depth))
        for p0,p1 in [(360,518),(842,986)]:
            grid("Glass edge frit",vent,lod(29,11,6),2,
                 lambda t,v:c.roof(mix(p0,p1,t),1-.046*v,s,-.9))
        if not g.GAME:
            for shift in [0,3.7,6.8]:
                line("Ambient light strip",azure,28,
                     lambda t:P(404+3.6*sin(t*pi),s*166*t,206-2*t*t-shift),.37,5)
            # Parked wiper arms follow the lower curvature of the screen.
            line("Wiper arm",inset,30,lambda t:c.roof(364+6*t,.12+.72*t,s,1.04),1.22,7)
            line("Wiper rubber",piano,35,lambda t:c.roof(370+3*t,.032+.83*t,s,1.08),.89,5)
    block("Dashboard",seat,(384,0,184),(47,328,50),10)
    block("ADAS camera binnacle",seat,(484,0,281.25),(56,56,13),6,-.36)
    block("Mirror neck",inset,(486,0,280),(9,9,16),2)
    block("Rear-view mirror",vent,(493,0,273),(7,51,16),3.25)
    if not g.GAME:
        block("Day/night rear-view mirror",mirrored,(496.82,0,273),(.66,48,13),.3)
    controls()
