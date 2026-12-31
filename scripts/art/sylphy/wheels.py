"""195/60 R16: seven swept spokes, drum, ventilated disc and four hubs."""
from math import cos, sin, pi
from .mesh import AXLES, RADIUS, V, n, grid, fan, line, box, LOW, BLACK, DARK, GREY, sample


def wheel(key,pos):
    # The right wheel is an instance turned through 180 degrees around Z.
    c = V(pos)
    part = "Wheel_"+key
    count = n(64,28)
    def pt(x,r,a):
        return c+V((x,r*cos(a),r*sin(a)))
    def lathe(points,color,steps=count):
        rings = [[pt(x,r,a) for a in sample(0,2*pi,steps)[:-1]] for x,r in points]
        # Profiles go from the hub out to the tread. Reverse the rows so
        # front-face culling in Three.js retains the outside of the tyre.
        grid(part,list(reversed(rings)),None,color,True)
    # Increasing radius on outward face, decreasing X along tread.
    lathe([(87,201),(96,219),(99,249),(97,280),(92,302),(79,316),
           (62,RADIUS),(-62,RADIUS),(-85,311),(-96,286),(-96,213),(-80,197),(87,201)],"202226")
    if not LOW:
        for r,x in [(225,97),(232,98),(268,99),(289,96)]:
            lathe([(x-1,r-2),(x+1,r),(x-1,r+2)],"303236")
        for x in [-53,-18,18,53]:
            lathe([(x+4,RADIUS+.1),(x-4,RADIUS+.1)],BLACK)
        for a in sample(0,2*pi,48)[:-1]:
            for sign in (-1,1):
                grid(part,[[pt(x*sign,r,a+da+dy) for x,r,da in
                            [(50,320.6,0),(69,319,.014),(86,312,.027),(95,296,.033)]]
                           for dy in [0,.012]],(0,cos(a),sin(a)),BLACK)
    lathe([(-86,195),(73,191),(93,193),(96,205),(92,212),(77,211)],"BBC0C2")
    lathe([(83,180),(89,187),(93,192)],"777D83")
    lathe([(45,1),(45,139),(42,154),(35,156),(34,1)],"62666B",n(40,18))
    lathe([(95,1),(95,31),(87,35),(81,53),(75,77)],"AFB5B9",n(32,16))
    lathe([(96,30),(96,34),(89,36)],"303235",n(32,16))
    for a in sample(0,2*pi,7)[:-1]:
        # Each blade flares into a diamond-cut lip above a darker bevel.
        path = [(55,-.33),(87,-.17),(149,-.066),(197,.005),(201,.315),
                (175,.32),(132,.21),(81,.26),(54,.31)]
        if LOW:
            path = [path[i] for i in (0,2,3,4,6,8)]
        ring = [pt(82+10*(r/200)**2,r,a+w) for r,w in path]
        grid(part,[[q-V((25,0,0)) for q in ring],ring],None,"545C64",True)
        lip = [pt(88+9*(r/200)**2,r,a+w*.83) for r,w in path]
        grid(part,[ring,lip],None,"969DA2",True)
        fan(part,lip,(1,0,0),"D6D9DC",pt(93,119,a+.07))
        if not LOW:
            line(part,[pt(94,95,a+.003),pt(97,144,a+.088),pt(98,189,a+.17)],2,"AEB4B7")
    for a in sample(0,2*pi,5)[:-1]:
        for radius,x,color in [(13,90,BLACK),(8,94,"82868B")]:
            fan(part,[pt(x,50,a)+V((0,radius*cos(u),radius*sin(u)))
                      for u in sample(0,2*pi,n(10,6))[:-1]],(1,0,0),color)
    fan(part,[pt(97,24,a) for a in sample(0,2*pi,n(20,8))[:-1]],(1,0,0),DARK)
    box(part,c+V((98,0,0)),(3,43,8),"DDDFE0")


def build():
    wheel("FL",AXLES["FL"])
    for key,pos in AXLES.items():
        box("BrakePad_"+key,V(pos)+V((48 if pos[0]>0 else -48,121,0)),(35,53,115),"515964",n(9,0))
