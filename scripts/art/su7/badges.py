"""Geometry-only enamel badge, plate graphics and rear appliqués.

The small glyphs are made from strokes. They survive the game mesh bake with
no system font, text raster, remote texture, or extra draw call.
"""
from math import cos, pi, sin
from mathutils import Vector
from . import geometry as g
from . import body as b
from . import canopy as c
from .geometry import (P, ramp, lod, sequence, path, rounded, block, tube, mesh, join_rings,
                       material, trim, piano, inset, bright, silver, white, plate)

enamel = material("Max  /  vermilion enamel","DA1424",.24,.23)
# Stroke coordinates start at the lower left of a 10-unit lettering height.
letters = {
    "x": (10,[[(.8,.4),(9.2,9.6)],[(.8,9.6),(9.2,.4)]]),
    "i": (2,[[(1,0),(1,10)]]),
    "a": (9.6,[[(1.3,8.9),(5.6,9.1),(7.6,8.64),(8.38,7.53),(8.53,5.85),
                (8.52,1.3),(5.2,1),(2.6,1.2),(1.34,1.97),(1.07,3.36),
                (1.71,4.69),(3.38,5.25),(8.52,5.22)]]),
    "o": (10.4,[[(5.2,9.03),(7.2,8.86),(8.67,7.94),(9.26,6.22),(9.26,3.78),
                 (8.67,2.06),(7.2,1.14),(5.2,.97),(3.2,1.14),(1.73,2.06),
                 (1.14,3.78),(1.14,6.22),(1.73,7.94),(3.2,8.86),(5.2,9.03)]]),
    "m": (14.4,[[(1.02,0),(1.02,8.45),(3.9,8.97),(10.7,8.97),(12.32,8.59),
                 (13.25,7.44),(13.36,5.67),(13.36,0)],[(7.15,8.5),(7.15,0)]]),
    "S": (9,[[(8.33,8.97),(3.46,8.97),(1.82,8.58),(1.13,7.69),(1.12,6.7),
              (1.84,5.57),(3.34,5.1),(5.67,4.9),(7.05,4.54),(7.93,3.43),
              (7.86,2.15),(7.16,1.31),(5.7,1.03),(.71,1.03)]]),
    "U": (9.3,[[(1.02,10),(1.02,4.01),(1.33,2.33),(2.34,1.35),(4.65,1),
                (6.96,1.35),(7.97,2.33),(8.28,4.01),(8.28,10)]]),
    "7": (8.7,[[(.5,9),(7.84,9),(7.84,7.82),(3.1,.27)]]),
    "M": (11,[[(1,0),(1.29,9.26),(2.04,9.26),(5.5,2.3),(8.96,9.26),(9.71,9.26),(10,0)]]),
    "小": (10,[[(1,2),(2,4.1),(2.58,6.79)],[(5,10),(5,1.4),(4.66,.74),(2.87,.8)],
               [(7.46,6.79),(8.12,4.35),(9.15,2.23)]]),
    "米": (10,[[(.16,5.71),(9.84,5.71)],[(5,10),(5,0)],[(1.39,9.41),(3.04,6.95)],
               [(8.61,9.4),(6.94,6.95)],[(4.28,5.4),(2.67,3.01),(.33,1.29)],
               [(5.72,5.4),(7.33,3.01),(9.67,1.29)]]),
    "t": (6.8,[[(3.4,10),(3.4,1.8),(4,.86),(6.6,.86)],[(.2,7.5),(6.3,7.5)]]),
    "r": (6.6,[[(1,0),(1,9)],[(1,6.7),(3.8,8.93),(6.5,8.93)]]),
    " ": (3.4,[]),
}


def lettering(name,text,mat,point,width,height,space=1.8,weight=1.87):
    total = sum(letters[c][0] for c in text)+space*(len(text)-1)
    cursor = -total/2
    verts,faces = [],[]
    for c in text:
        cw,strokes = letters[c]
        for stroke in strokes:
            linepts = [Vector(v) for v in stroke]
            base = len(verts)
            for j,at in enumerate(linepts):
                v = at-linepts[j-1] if j else linepts[1]-at
                w = linepts[j+1]-at if j+1<len(linepts) else v
                tangent = (v.normalized()+w.normalized()).normalized()
                off = Vector((-tangent.y,tangent.x))*(weight*.5/max(.56,tangent.dot(v.normalized())))
                for u in [at-off,at+off]:
                    verts.append(point((u.x+cursor)*width/total,(u.y-5)*height/10))
                if j:
                    k = base+2*(j-1)
                    faces.append((k,k+2,k+3,k+1))
        cursor += cw+space
    mesh(name,mat,verts,faces,False)


def hood_emblem():
    def pt(w,a,d=.92):
        u = 75.5+a
        return P(u,-w,c.hood_z(u)+d)
    outline = rounded([(-9.3,8),(9.3,8),(9.3,-8),(-9.3,-8)],.485,lod(10,4,2))
    rings = [[pt(w*k,h*k,d) for w,h in outline] for k,d in [(1,0),(1,.77),(.952,1.05)]]
    join_rings("Hood emblem  /  bevel",silver,rings)
    mesh("Hood emblem  /  platinum",bright,rings[-1],[tuple(reversed(range(len(outline))))],False)
    for poly in [[(-5.7,-4),(-4.08,-4),(-4.08,2.44),(.35,2.44),(1,1.8),(1,-4),
                  (2.66,-4),(2.66,2),(2.07,3.27),(.67,4),(-5.7,4)],
                 [(-2.38,-4),(-.72,-4),(-.72,1),(-2.38,1)],[(4,-4),(5.7,-4),(5.7,4),(4,4)]]:
        mesh("Mi  /  black inlay",piano,[pt(x,y,1.31) for x,y in poly],
             [tuple(reversed(range(len(poly))))],False)


def plates():
    g.group = "08  /  Badging and registration"
    for front in (True,False):
        u,h = (29.4,103.4) if front else (1090.2,98.55)
        d = -1 if front else 1
        if front:
            block("Plate stand",piano,(35.7,0,h),(10.7,102,27),2.4)
        else:
            block("Inset plate carrier",inset,(1087.3,0,h),(4.5,154,51),2.1)
            block("Number light shelf",piano,(1089,0,124.5),(7.1,155,4),1.5)
            block("Parking camera shroud",piano,(1090.8,0,117.25),(5,12,6),1.8)
        block("Plate rim",piano,(u,0,h),(3.75,111.6,34.6),1.3)
        if g.GAME:
            hw, hh = 54.2, 15.7
            # 朝前(d=-1)法线 +Y，观众左手为 +X；朝后(d=+1)法线 -Y，观众左手为 -X。
            sx = -d
            verts = [
                P(u + d * 2.55, sx * hw, h - hh),
                P(u + d * 2.55, -sx * hw, h - hh),
                P(u + d * 2.55, -sx * hw, h + hh),
                P(u + d * 2.55, sx * hw, h + hh),
            ]
            obj = mesh("Plate  /  front" if front else "Plate  /  rear", plate, verts, [(0, 1, 2, 3)], False)
            uv = obj.data.uv_layers.new(name="UVMap")
            for idx, coord in enumerate(((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0))):
                uv.data[idx].uv = coord
        else:
            block("Plate enamel",white,(u+2*d,0,h),(.89,108.4,31.4),.39)
            def face(x,y):
                return P(u+d*2.74,x*d,h+y)
            lettering("Display plate  /  Xiaomi","xiaomi",inset,lambda x,y:face(x-18.6,y),50.8,9.2,1.96,2.36)
            lettering("Display plate  /  SU7","SU7",inset,lambda x,y:face(x+28.2,y),29.5,10.5,1.72,2.25)
    hood_emblem()
    def garnish(w,h,d=1):
        p = b.TAIL-abs(w)
        return b.side(p,h,1 if w>=0 else -1,d)
    lettering("Xiaomi logotype","xiaomi",bright,lambda x,y:garnish(x,201.2+y),43.5,5.63,3.1,1.56)
    lettering("Left badge","小米",bright,lambda x,y:garnish(x-98.5,159.1+y),19.6,7,1.75,1.39)
    lettering("Model","SU7",bright,lambda x,y:garnish(x+87.2,159.15+y),17.3,6.14,1.33,1.74)
    lettering("Max","Max",enamel,lambda x,y:garnish(x+105.6,159.2+y*.88),15.5,6.45,1.14,2.26)
    for s in [-1,1]:
        # The lid crosses the light strip and rolls in along the lower edge.
        contour = [(1230,148.5),(1160,148.5),(1134,148.75),(1120,150.2),(1113,154),
                   (1109,160),(1107.4,168),(1106.3,178.5),(1106.2,189),(1106.1,205),
                   (1105.4,212),(1104.3,b.section(1104.3,12)[2])]
        cut = [b.side(p,h,s,.22+2.41*ramp(176,179,h)*ramp(209,206,h))
               for p,h in path(contour,lod(7,4,2))]
        tube("Trunk opening",inset,cut,.51,lod(7,4,3))
    if not g.MOBILE:
        for front in (True,False):
            for w in [-1,1]:
                for p,h in ([(35,100.7),(160.2,135.75)] if front else [(1157,133),(1018,123)]):
                    loop = [b.side(p+1.8*cos(a),h+1.8*sin(a),w,.26) for a in sequence(0,2*pi,lod(20,8,6))[:-1]]
                    tube("Ultrasonic sensor",trim,loop,.19,lod(5,3,3),True)
