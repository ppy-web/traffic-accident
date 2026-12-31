"""Visible interior and live instruments. Keep the sedan controller pivots."""
from math import cos, sin, pi
from .mesh import STEERING, V, n, grid, fan, box, line, quad, sample, BLACK, DARK, GREY, LOW


def seats():
    box("Trim",(0,2530,320),(1520,2420,144),DARK)
    for s in (-1,1):
        # Door cards below the window sill, console recess and arm rest.
        box("Trim",(s*763,2440,640),(75,2240,570),"22272B",n(35,0))
        box("Trim",(s*710,2170,700),(92,492,73),GREY,n(25,0))
        box("Trim",(s*740,1780,820),(47,155,37),"A5ABAF",n(12,0))
        box("Trim",(s*370,2470,470),(529,543,147),"252B32",n(57,21))
        box("Trim",(s*370,2745,825),(513,163,657),"282C32",n(70,25))
        if not LOW:
            box("Trim",(s*370,2658,825),(359,33,518),"39404A",16)
            for sign in (-1,1):
                box("Trim",(s*370+sign*209,2623,806),(94,151,520),"23272E",43)
                box("Trim",(s*370+sign*66,2750,1166),(13,13,104),"9FA4A9")
        box("Trim",(s*370,2755,1240),(309,168,197),"242930",n(55,32))
        box("Trim",(s*424,3535,1087),(280,130,148),"232930",n(46,20))
    box("Trim",(0,3316,502),(1340,515,173),"242930",n(70,0))
    box("Trim",(0,3592,773),(1310,211,486),"282E34",n(72,20))
    box("Trim",(0,3750,1027),(1300,344,60),"21272E",n(22,0))
    box("Trim",(0,2200,567),(257,1020,254),"242830",n(42,0))
    box("Trim",(0,2042,701),(198,369,20),"7B8188",n(9,0))
    box("Trim",(0,2042,713),(163,316,15),DARK)
    line("Trim",[(0,2000,720),(0,2020,810)],19,"51585D")
    box("Trim",(0,2020,815),(62,90,75),DARK,n(29,0))


def dash():
    # The two screens share the project's 1024 x 220 canvas.
    box("Trim",(0,1410,792),(1450,482,342),"252B31",n(65,22))
    box("Trim",(0,1615,853),(1395,130,196),"252930",n(36,12))
    box("Trim",(0,1687,806),(1370,15,12),"959CA3")
    box("Trim",(0,1650,770),(300,126,355),BLACK,n(38,8))
    box("Trim",(365,1551,952),(430,255,210),"1C2127",n(59,21))
    for x,z,y,w,h,u0,u1 in [(365,967,1688,351,125,0,.61),(0,824,1724,238,132,.61,1)]:
        box("Trim",(x,y-4,z),(w+18,12,h+17),BLACK,n(5,0))
        quad("Screens",[(x+dx,y+5,z+dz) for dx,dz in
                        [(w/2,h/2),(-w/2,h/2),(-w/2,-h/2),(w/2,-h/2)]],u0,u1)
    for x in (-600,-73,73,605):
        y = 1714 if abs(x)<100 else 1686
        z = 926 if abs(x)<100 else 892
        box("Trim",(x,y,z),(103,12,46),BLACK)
        if not LOW:
            for h in (-14,-5,5,14):
                box("Trim",(x,y+9,z+h),(96,3,3),"5B6267")
    for x in (-84,0,84):
        ring = [V((x+27*cos(a),1720,706+27*sin(a))) for a in sample(0,2*pi,n(18,9))[:-1]]
        line("Trim",ring,4,"B8C0C4",True)
    # Centre rear-view mirror with UVs for the existing live feed.
    box("Trim",(0,1861,1333),(274,36,80),DARK,n(15,4))
    line("Trim",[(0,1861,1340),(0,1780,1350)],13,BLACK)
    quad("Mirror",[(x,1880,1333+z) for x,z in [(126,31),(-126,31),(-126,-31),(126,-31)]])


def steering():
    key = "Steering_Wheel"
    c = V(STEERING)
    ring = [c+V((178*cos(a),-10,178*sin(a))) for a in sample(0,2*pi,n(52,24))[:-1]]
    line(key,ring,19,"20242B",True,steps=n(12,6))
    for dir in (-1,1):
        line(key,[c+V((dir*x,0,z)) for x,z in [(40,0),(99,2),(166,25)]],21,"30363B")
        line(key,[c+V((dir*x,12,z)) for x,z in [(18,-41),(33,-92),(41,-166)]],10,"999FA4")
        box(key,c+V((dir*108,22,9)),(58,12,34),BLACK,n(5,0))
    box(key,c+V((0,0,0)),(145,78,126),"23282E",n(37,17))
    line(key,[c+V((24*cos(a),42,24*sin(a))) for a in sample(0,2*pi,n(20,9))[:-1]],3,"B7BCC3",True)
    box(key,c+V((0,45,0)),(55,5,11),"B7BCC3")


def build():
    seats()
    dash()
    steering()
