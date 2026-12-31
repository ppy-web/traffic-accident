"""Panel lines, mirrors, bumper parts and the two independently lit lamp sets."""
from math import cos, sin, pi, sqrt

from .mesh import (V, n, LOW, BLACK, DARK, GREY, LIGHT, grid, fan, sample, box, quad,
                   line, fade, interp)
from .body import bumper, side, rise, flank, deck, rail, width, sill


def band(s,back,part,profile,offset,color=None,edge=0,depth=0,steps=None):
    """Conform vertical sections to the bumper. Profile is (sweep, bottom, top)."""
    strips = []
    for left,right in zip(profile,profile[1:]):
        count = steps or max(1,round((right[0]-left[0])*n(50,21)))
        strips.extend(tuple(a+(b-a)*f for a,b in zip(left,right))
                      for f in sample(0,1,count)[:-1])
    strips.append(profile[-1])
    rows = []
    for t,a,b in strips:
        rows.append([bumper(s,back,t,z,offset) for z in sample(a,b,n(4,2))])
    normal = (s*.6,1 if back else -1,0)
    grid(part,rows,normal,color)
    outline = [r[0] for r in rows]+[r[-1] for r in reversed(rows)]
    if depth:
        inside = [bumper(s,back,t,a,offset-depth) for t,a,b in strips]
        inside += [bumper(s,back,t,b,offset-depth) for t,a,b in reversed(strips)]
        grid(part,[inside,outline],None,color,True)
    if edge:
        line("Moulding",outline,edge,BLACK,True)


def grille(s):
    def front(mat,shape,off,tint=None,**params):
        band(s,False,mat,shape,off,tint,**params)
    front("Moulding",[(0,456,705),(.197,461,711),(.24,480,713),
                      (.42,664,728),(.50,727,733)],10,BLACK,edge=5,depth=14)
    # Black hexagons in a satin frame, clipped against the V surround.
    front("Moulding",[(0,474,698),(.176,475,701),(.21,494,706),(.37,708,715)],15,DARK)
    if not LOW:
        for row in range(7):
            z = 494+31*row
            for i in range(9):
                t = .043*(i+(.5 if row%2 else 0))
                if t+.024 > .19+(z-507)/1380 or (i==0 and s<0 and row%2==0):
                    continue
                ring = [(t+.023*cos(a), z+16*sin(a)) for a in sample(0,2*pi,6)[:-1]]
                def loc(k,h):
                    return bumper(s if k>=0 else -s,False,abs(k),h,18)
                line("Moulding",[loc(k,h) for k,h in ring],2.3,"454A50",True,4)
    front("Chrome",[(0,463,481),(.18,470,490),(.21,477,515),(.26,520,578),
                    (.375,643,712),(.445,712,722)],24,"CCD2D7",depth=14)
    front("Chrome",[(.19,472,481),(.24,501,512),(.375,642,657),(.445,710,718)],26,"F7FAFF")
    front("Moulding",[(0,231,351),(.36,238,350),(.43,242,346),
                      (.47,245,320),(.515,256,268)],12,BLACK,edge=3,depth=15)
    for z in (252,276,301,326):
        line("Moulding",[bumper(s,False,t,z,17) for t in sample(0,.476-(z-252)*.00055,n(16,6))],
             3,"41444A",steps=4)
    if not LOW:
        for row in range(3):
            for i in range(10):
                t = .024+.045*i
                if t>.44-.018*row:
                    continue
                ring = [bumper(s,False,t+.024*cos(a),263+30*row+14*sin(a),18)
                        for a in sample(0,2*pi,6)[:-1]]
                line("Moulding",ring,1.8,"30343A",True,4)
    # XE has blank honeycomb inserts rather than fog lamps.
    front("Moulding",[(.58,369,375),(.655,275,385),(.70,271,395),
                      (.827,280,416),(.86,296,399),(.862,356,373)],10,"171B1E",edge=3,depth=15)
    for i in range(n(5,3)):
        z = 292+i*n(22,42)
        line("Moulding",[bumper(s,False,t,z+12*t,14)
                         for t in sample(.66-(z-292)*.00062,.84,n(8,4))],3,"34373A",steps=4)
    line("Moulding",[bumper(s,False,t,185+46*t*t,5) for t in sample(0,1,n(34,15))],8,DARK)


def headlight(s):
    def lens(mat,shape,off,tint=None,**params):
        band(s,False,mat,shape,off,tint,**params)
    # A black hooked return follows the inward tip of the swept lamp.
    outline = [(.373,565,575),(.408,544,607),(.5,532,701),(.575,554,729),
               (.70,577,745),(.81,602,761),(.912,642,781),(.965,744,784),(.985,778,783)]
    lens("Optics",outline,14,"151B23",edge=5.5,depth=20)
    lens("Optics",[(.404,567,575),(.495,544,682),(.565,576,710),
                   (.705,593,725),(.853,635,744),(.937,713,757)],20,"717A81")
    lens("Chrome",[(.418,565,574),(.518,544,564),(.70,587,604),
                   (.82,617,633),(.92,681,692)],23,"C6CDD3")
    lens("Chrome",[(.405,568,575),(.482,578,605),(.526,635,647),(.578,690,706),
                   (.835,735,745),(.958,767,772)],25,"DBE1E7")
    lens("Optics",[(.46,612,621),(.552,675,700),(.714,716,738),(.945,754,772)],
         27,"3B444D")
    # Two faceted reflector bowls and a warm directional insert.
    for t,z,rx,rz in [(.655,657,.084,61),(.815,685,.075,53)]:
        def ring(r,depth):
            return [bumper(s,False,t+r*rx*cos(a),z+rz*r*sin(a)+10*r*cos(a),depth)
                    for a in sample(0,2*pi,n(22,10))[:-1]]
        normal = (s*.7,-1,0)
        grid("Optics",[ring(1,28),ring(.73,32),ring(.38,27)],normal,"AEB9C3",True)
        line("Chrome",ring(1,28),3.2,"E0E4E8",True,4)
        fan("Projector",ring(.39,32),normal,center=bumper(s,False,t,z,38))
        if not LOW:
            for a in sample(-2.7,-.4,6):
                line("Chrome",[bumper(s,False,t+r*rx*cos(a),z+rz*r*sin(a),34)
                               for r in (.51,.93)],1.45,"F4F5F7",steps=3)
    lens("Optics",[(.487,571,577),(.538,565,621),(.586,582,610)],29,"EE8B2E")
    lens("Lens",outline,39)


def tail(s):
    def rear(mat,shape,off,tint=None,**params):
        band(s,True,mat,shape,off,tint,**params)
    # Lid and quarter panel are separated by the actual shut line below.
    shape = [(.384,754,767),(.415,747,828),(.46,746,878),(.504,745,895),
             (.623,742,906),(.78,741,924),(.916,753,946),(.95,767,952),
             (.99,884,955),(1,937,954)]
    # The outer lens wraps around the corner and pinches in below its tip.
    rear("Ruby",shape,13,"950419",edge=4,depth=16)
    rear("Ruby",[(.406,769,790),(.455,777,863),(.52,763,882),
                 (.69,764,884),(.83,779,910),(.964,827,940)],17,"5D0611")
    rear("LED_Red",[(.426,766,781),(.49,829,861),(.534,847,883),
                    (.65,855,891),(.805,865,901),(.925,912,931),(.985,937,945)],21)
    rear("LED_Red",[(.39,755,764),(.59,751,769),(.78,755,771),(.921,765,788)],21)
    rear("Reverse",[(.489,795,810),(.546,791,844),(.68,795,850),
                    (.783,803,851),(.831,856,865)],25)
    rear("Chrome",[(.542,839,847),(.8,850,859),(.96,918,926)],27,"F0F3F5")
    if not LOW:
        for t in sample(.565,.787,14):
            line("Optics",[bumper(s,True,t,z,28) for z in (804,841)],1.6,"9FA8B0",steps=3)
        for z in (776,785):
            line("Ruby",[bumper(s,True,t,z,25) for t in sample(.49,.881,16)],2,"E04438")
    line("Moulding",[bumper(s,True,t,z,31) for t,z in
         [(.549,746),(.566,795),(.582,853),(.604,906)]],4,BLACK)
    rear("Moulding",[(0,843,900),(.36,845,905),(.423,897,908)],10,BLACK,depth=12)
    rear("Chrome",[(0,859,899),(.355,863,904),(.413,897,906)],17,"CFD6DD",depth=7)
    rear("Moulding",[(0,207,349),(.465,221,350),(.512,222,339),(.631,229,237)],9,DARK,depth=12)
    rear("Moulding",[(.588,434,439),(.647,351,439),(.823,358,446),(.87,393,433)],11,BLACK,edge=3)
    rear("Ruby",[(.647,415,421),(.672,376,420),(.808,380,425),(.831,403,423)],18,"BC0712")
    # Trunk outline above and below the lamps, with an inset number-plate well.
    path = [(0,544),(.195,545),(.363,551),(.425,564),(.468,592),(.505,655),(.549,746)]
    for points in [path,[(.604,906),(.617,960),(.633,1014)]]:
        line("Moulding",[bumper(s,True,t,z,7) for t,z in points],3.1,"28282C")
    line("Chrome",[bumper(s,True,t,z,6) for t,z in
                   [(0,610),(.222,611),(.256,622),(.277,648),(.347,833)]],3.1,LIGHT)


def coach(s):
    for path in [[(1316,234),(1293,300),(1284,516),(1293,756),(1315,953)],
                 [(2420,226),(2402,322),(2399,662),(2426,981)],
                 [(2420,226),(2870,228),(3058,234),(3121,259),(3214,422),
                  (3352,644),(3457,835),(3464,902),(3427,978),(3361,1050)]]:
        pts = []
        for (y0,z0),(y1,z1) in zip(path,path[1:]):
            for t in sample(0,1,n(5,2))[:-1]:
                pts.append(side(s,y0+(y1-y0)*t,z0+(z1-z0)*t,3))
        pts.append(side(s,*path[-1],3))
        line("Moulding",pts,2.45,"27292D",steps=n(5,3))
    for y,z in [(2220,837),(3185,892)]:
        ring = [side(s,y+72*cos(a),z+38*sin(a),6) for a in sample(0,2*pi,n(22,10))[:-1]]
        fan("Moulding",ring,(s,0,0),"676C70")
        line("Moulding",[side(s,y+d,z+4,18) for d in (-127,-101,-44,63,102,122)],13,DARK)
        line("Chrome",[side(s,y+d,z+8,off) for d,off in
                       [(-127,9),(-108,25),(-57,36),(58,37),(108,26),(119,11)]],13,"E3E8EA",steps=n(9,5))
    # Side marker, body crease and rectangular fuel door.
    y,z = 1188,748
    fan("Chrome",[side(s,y+39*cos(a),z+17*sin(a),7) for a in sample(0,2*pi,14)[:-1]],(s,0,0))
    box("Optics",side(s,y,z,10),(7,42,12),"DE8629")
    if s<0:
        line("Moulding",[side(s,y,z,2.8) for y,z in [(3680,850),(3680,966),(3699,984),
             (3865,994),(3884,973),(3884,836),(3865,815),(3704,816)]],2.2,"393F44",True)
    # Mirror foot, gloss black lower skirt and painted cap.
    line("Moulding",[(s*770,1395,1003),(s*855,1405,998),(s*955,1420,1032)],26,DARK)
    normal = (0,1,0)
    rings = []
    for y,scale in [(1339,.07),(1350,.54),(1376,.89),(1421,1),(1476,.94)]:
        rings.append([V((s*(932+117*cos(a)*scale),y,1065+66*sin(a)*scale))
                      for a in sample(0,2*pi,n(24,12))[:-1]])
    grid("Coachwork",rings,(0,0,-1),closed=True)
    fan("Coachwork",rings[0],(0,-1,0))
    line("Moulding",rings[-1],8,DARK,True)
    fan("Chrome",rings[-1],normal,"8394A0")
    box("Moulding",(s*931,1427,1014),(190,99,26),BLACK,n(11,0))


def badge(y,z,sign,r):
    ring = [V((r*cos(a),y,z+r*sin(a))) for a in sample(0,2*pi,n(40,18))[:-1]]
    fan("Moulding",ring,(0,sign,0),BLACK)
    line("Chrome",ring,r*.115,"D3D9DE",True)
    box("Chrome",(0,y+sign*6,z),(r*2.34,11,r*.52),"DFE0E1",n(5,0))
    box("Moulding",(0,y+sign*13,z),(r*1.53,4,r*.205),DARK)
    if not LOW:
        for x in (-.53,-.32,-.11,.11,.32,.53):
            box("Chrome",(r*x,y+sign*16,z),(r*.113,2,r*.13),"ECEFF0")


def lettering():
    # Raised strokes with no external font, decals or bitmap dependencies.
    glyphs = {
        "S": ["90100103148495988909"], "Y":["004549","9045"], "L":["000999"],
        "P":["09008091938404"], "H":["0009","9099","0494"],
        "东":["0191","401595","505929","2709","7799"],
        "风":["0910808999","3177","7137"],
        "日":["1019898010","1484"], "产":["4051","0191","2334","7364","091494"],
    }
    for sign,word in [(1,"SYLPHY"),(-1,"东风日产")]:
        for i,char in enumerate(word):
            for path in glyphs[char]:
                pts = []
                for j in range(0,len(path),2):
                    x = sign*457+((len(word)-1)*.5-i)*40+(4.5-int(path[j]))*3.25
                    z = 981-int(path[j+1])*3.3
                    v = bumper(sign,True,abs(x)/1040,z,12)
                    pts.append(v)
                line("Chrome",pts,2.7,"BAC3CD",steps=n(5,3))


def center():
    lettering()
    badge(-16,589,-1,64)
    badge(4596,962,1,43)
    for sign,y,z in [(-1,-28,374),(1,4552,745)]:
        box("Moulding",(0,y-sign*9,z),(460,18,159),DARK,n(7,0))
        quad("Plate",[(sign*x,y+sign*2,z+h) for x,h in
                      [(220,70),(-220,70),(-220,-70),(220,-70)]],normal=(0,sign,0))
    box("Stop_lamp",(0,3765,1146),(275,21,21),bevel=n(7,0))


def build(s):
    grille(s)
    headlight(s)
    tail(s)
    coach(s)
