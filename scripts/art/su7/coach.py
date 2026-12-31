"""Body shut lines, semi-flush pulls, side cameras and suspended mirrors."""
from math import pi, cos, sin
from mathutils import Vector
from . import geometry as g
from . import body as b
from .optics import aperture, fill
from .geometry import (P, Rail, mix, path, rounded, lod, sequence, tube, line, grid, material,
                       join_rings, trim, inset, paint, piano, smoke)

mirror_glass = material("Electrochromic mirrors","718493",.94,.062,"Chrome")


def bodyside(s):
    g.group = "01  /  Door and fender details"
    holes = []
    # Each door follows the actual B-spline section instead of being drawn
    # onto a plane. The last few points turn inwards onto the shoulder.
    for stations in [
        [(48,365),(72,360),(122,359.3),(168,361),(196,365),(210,371),(221,380)],
        [(54,608),(95,606),(153,608),(193,613),(211,619),(227,626)],
        [(49,746),(86,770),(145,807),(188,833),(207,843),(221,842),(239,828)]]:
        rail = Rail(stations)
        start = b.at_height(stations[0][1],stations[0][0])
        ps = []
        for v in sequence(start,14,lod(52,28,16)):
            p = rail(b.vh(stations[2][1],v))
            p = rail(b.vh(p,v))
            ps.append(b.skin(p,v,s,.26))
        tube("Door reveal",inset,ps,lod(.45,.65,.82),lod(7,4,3))
    for x,h in [(566,188),(781,195.5)]:
        # Inset pocket with a rounded, body-coloured mechanical pull above it.
        pts = [(x-24,h-3),(x-20,h+3),(x-14,h+5.2),(x+20,h+6.2),(x+24,h+4.8),
               (x+22,h-.3),(x+17,h-4.1),(x+11,h-5.3),(x-20,h-6.1)]
        loop = path(pts,lod(5,3,2),True)
        holes.append(aperture(loop))
        def rim(t,d):
            return [b.side(mix(x,p,t),mix(h,z,t),s,d) for p,z in loop]
        join_rings("Door pull pocket",paint,[rim(1,0),rim(.954,-.8),rim(.887,-4.1)])
        fill("Grip recess",inset,loop,lambda p,z:b.side(p,z,s,-4.11),lod(4,9,14))
        grip = path([(x-22,h-.9),(x-17,h+3.3),(x-11,h+4.2),(x+21,h+5.05),
                     (x+22,h+2),(x+18,h+.5),(x-15,h-.87)],lod(4,2,1),True)
        rings = [[b.side(mix(x,p,k),mix(h+2,z,k),s,d) for p,z in grip]
                 for k,d in [(1,-3.9),(1,.57),(.963,1.01)]]
        join_rings("Semi-flush pull",paint,rings)
        fill("Release blade",paint,grip,lambda p,z:b.side(p,z,s,1.01),lod(4,11,16))
        line("Underside shadow",trim,6,lambda t:b.side(x-19+t*38,h-.5+1.2*t,s,.6),.49,4)
    f = path([(311,169.8),(326,172),(359.8,174.8),(359,158),
              (329.7,158.2),(321,161.7)],lod(6,3,2),True)
    holes.append(aperture(f))
    rim = [b.side(p,h,s,.05) for p,h in f]
    join_rings("Camera bezel",piano,[rim,[b.side(p,h,s,-3.8) for p,h in f]])
    fill("Fender camera",piano,f,lambda p,h:b.side(p,h,s,-3.71),lod(3,8,12))
    tube("Obsidian accent",trim,rim,.67,lod(7,4,3),True)
    line("Fender insert",trim,lod(14,6,3),lambda t:b.side(323+32*t,165+1.46*t,s,-1.97),2.1,lod(9,5,3))
    if not g.MOBILE:
        tube("Side camera lens",smoke,[b.side(352+2.4*cos(a),166.5+2.45*sin(a),s,-1.12)
             for a in sequence(0,2*pi,lod(20,9,6))[:-1]],.81,lod(6,3,3),True)
    if s<0:
        loop = rounded([(934,215),(979,210),(982,181),(936,184)],.315,lod(8,4,2))
        tube("Charging flap",inset,[b.side(p,h,s,.15) for p,h in loop],.53,lod(6,4,3),True)
    # Rocker moulding and the elongated inset at its trailing edge.
    left,right = b.arches[0][-1][0]+.58,b.arches[1][0][0]-.38
    def rocker(t,v):
        p = mix(left,right,t)
        h = mix(35.75,47.9+9.4*sin(t*pi)**.89,v)
        return b.side(p,h,s,1.08+2.1*sin(pi*v))
    grid("Lower sill",piano,lod(62,34,18),lod(7,4,2),rocker,s>0)
    grid("Rocker bright line",trim,lod(45,20,11),2,
         lambda t,v:rocker(.076+.831*t,.32+.18*v*sin(pi*t))+Vector((s*.004,0,0)),s>0)
    return holes


def mirror(s):
    g.group = "05  /  Sensor suite"
    # A tapered stalk extends from the door below the beltline.
    coords = [(417,191,207,11,5),(421,198,207,12,5.8),(429,207,213,9,4.2),
              (434,216,219,6.1,4),(434,222,227,7.1,4.7)]
    theta = sequence(0,2*pi,lod(36,15,9))[:-1]
    arm = [[P(u+du*cos(a),s*w,h+dz*sin(a)) for a in theta] for u,w,h,du,dz in coords]
    join_rings("Suspended mirror stem",piano,arm,s>0)
    outline = path([(-22.5,-4.5),(-22,6),(-17,13),(-7,15),(5,13),(17,9),
                    (23,2),(22,-4),(15,-9),(5,-11.7),(-12,-12.6),(-20,-10)],
                   lod(5,2,1),True)
    def mirror_pt(x,y,d,t=1):
        return P(443+d-10.4*(x/23)*t,s*(225+x*t),237+y*t)
    def front(t,d):
        return [mirror_pt(x,y,d,t) for x,y in outline]
    shells = [(.03,-28),(.38,-26),(.68,-21),(.91,-13),(1,-4),(.985,-.5),(.93,.73)]
    join_rings("Black teardrop housing",piano,[front(t,d) for t,d in shells],s<0)
    if not g.MOBILE:
        tube("Mirror gasket",trim,front(.95,.55),.64,lod(7,4,3),True)
    join_rings("Mirror",mirror_glass,[front(.93,.38),front(.62,.65),front(.012,1.1)],s<0)
    line("Mirror camera",smoke,3,lambda t:P(433,s*(222+5*t),225),2.15,lod(9,5,3))
