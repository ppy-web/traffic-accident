"""Longitudinal body sections, four open wheel wells, glazed upper cabin."""
from math import cos, sin, sqrt, pi
from .mesh import (V, FRONT, REAR, LOW, n, grid, line, box, interp, fade, sample,
                   clamp, BLACK, DARK, GREY, LIGHT)

# Belt-rail height measured along the side. End caps use the same station
# function as the doors, with a swept plan-view curve into each bumper.
BELT = [(0,707),(230,762),(440,804),(908,884),(1220,938),(1650,955),
        (2420,987),(3240,1037),(3640,1055),(4200,1047),(4631,1025)]
WIDTH = [(440,848),(908,880),(1420,866),(2250,862),(3080,865),
         (3608,880),(3980,874),(4200,860)]
LOWER = [(440,223),(910,208),(1310,198),(2730,195),(3608,210),(4200,248)]
FRONT_PLAN = [(0,0),(.33,15),(.56,53),(.72,101),(.82,154),(.9,225),(.96,315),(1,440)]
REAR_PLAN = [(0,0),(.45,14),(.68,40),(.82,78),(.91,136),(.96,204),(1,431)]
# The end parameter is arc-like, so the corner remains well sampled.
FRACTION = [(0,0),(.1,.129),(.36,.46),(.56,.70),(.70,.844),(.83,.947),(.94,.994),(1,1)]


def frac(t):
    if t < .1:
        return t*1.29
    return interp(FRACTION,t)


def rise(y):
    return interp(BELT,y)


def width(y,z):
    w = interp(WIDTH,y)
    top = rise(y)
    crease = top-92
    # Bodyside character line over a tucked-in sill.
    return w+interp([(150,-51),(211,-38),(243,-26),(302,-29),
                     (505,-12),(crease-39,-4),(crease,0),
                     (crease+24,-5),(top-27,-26),(top,-53)],z)


def side(s,y,z,off=0):
    return V((s*(width(y,z)+off),y,z))


def end_y(back,t):
    x = frac(t)
    # Blend to the tangent at the join instead of clamping to the last point.
    if back:
        return 4631-(interp(REAR_PLAN,x) if t<.83 else
                     interp([(.7,87),(.83,183),(.94,335),(1.1,592)],t))
    return interp(FRONT_PLAN,x) if t<.83 else interp([(.70,173),(.83,291),(.94,389),(1.1,525)],t)


def bumper(s,back,t,z,off=0):
    y = end_y(back,t)
    join = 4200 if back else 440
    # Exactly meet the lateral panel at t = 1.
    y += (join-end_y(back,1))*fade(.82,1,t)
    x = frac(t)*width(join,z)
    if back:
        curve = interp([(175,104),(241,49),(325,19),(464,0),(531,10),
                        (582,36),(655,43),(852,42),(940,44),(1025,78),(1080,104)],z)
        indent = 48*fade(605,705,z)*fade(912,850,z)*fade(411,298,x)
        y -= (curve+indent)*fade(1,.62,t)
    else:
        curve = interp([(175,25),(209,9),(275,22),(427,0),(520,5),(677,22),(800,52)],z)
        y += curve*fade(1,.6,t)
    lateral = fade(.56,1,t)*pi/2
    return V((s*(x+sin(lateral)*off), y+(1 if back else -1)*off*cos(lateral), z))


def rail(s,back,t):
    join = 4200 if back else 440
    y = end_y(back,t)+(join-end_y(back,1))*fade(.82,1,t)
    return bumper(s,back,t,rise(y))


def stations():
    values = set(sample(440,4200,n(39,18)))
    for hub in (FRONT,REAR):
        for u in sample(-pi/2,pi/2,n(34,16)):
            values.add(hub+367*sin(u))
        for d in (373,385,408):
            values.update((hub-d,hub+d))
    return sorted(values)


def arch(y):
    gap = min(abs(y-FRONT),abs(y-REAR))
    return 323+sqrt(max(0,367**2-gap**2)) if gap <= 367 else interp(LOWER,y)


def levels(top,bottom):
    # The last rows always trace the shoulder crease above the arch.
    # Distribute all samples above the cutout. Collapsing rows to the
    # same height creates a fan of incorrect normals above either tyre.
    vals = [bottom+(top-106-bottom)*t for t in (0,.067,.15,.36,.60,.84)]
    vals += [top-92,top-68,top-28,top]
    if LOW:
        vals = [vals[i] for i in (0,2,4,6,8,9)]
    return vals


def shell(s):
    ys = stations()
    rows = [[side(s,y,z) for z in levels(rise(y),arch(y))] for y in ys]
    grid("Coachwork",rows,(s,0,0))
    for hub in (FRONT,REAR):
        # Recessed black liners, with a narrow folded metal return.
        curve = [(hub-367,201),(hub-367,323)]
        curve += [(y,arch(y)) for y in ys if abs(y-hub)<366.999]
        curve += [(hub+367,323),(hub+367,207)]
        edge = [side(s,y,z) for y,z in curve]
        grid("Coachwork",[edge,[v-V((s*14,0,0)) for v in edge]],(0,0,-1))
        inner = [V((s*610,y,z)) for y,z in curve]
        grid("Moulding",[edge,inner],(0,0,-1),BLACK)
        grid("Moulding",[inner,[V((s*610,y,176)) for y,z in curve]],(s,0,0),BLACK)
        line("Moulding",[v-V((s*6,0,1)) for v in edge],5,BLACK)
        if not LOW:
            outer = []
            for y,z in curve:
                d = V((0,y-hub,max(z-323,0))).normalized()
                outer.append(side(s,y+d.y*41,z+d.z*41,1.4))
            grid("Coachwork",[outer,[v+V((s*3,0,0)) for v in edge]],(s,0,0))
    line("Moulding",[side(s,y,214,2) for y in sample(1295,3220,n(23,8))],6,DARK)
    for back in (False,True):
        rows = []
        steps = sample(0,1,n(39,19))
        for t in steps:
            top = rail(s,back,t).z
            bottom = (202+46*t*t if back else 181+42*t*t)
            zs = ([bottom,270,326,406,465,527,572,587,604,645,690,735,823,862,903,951,top]
                  if back else [bottom,214+12*t,267,365,426,493,535,610,top-49,top])
            if LOW:
                zs = [z for i,z in enumerate(zs) if i%2==0 or i==len(zs)-1]
            rows.append([bumper(s,back,t,z) for z in zs])
        grid("Coachwork",rows,(s*.4,1 if back else -1,0))
        # Return under the end panel to the undertray.
        grid("Moulding",[[r[0] for r in rows],
             [V((r[0].x*.95,4180 if back else 470,177)) for r in rows]],(0,0,-1))
    for lo,hi in [(440,FRONT-367),(FRONT+367,REAR-367),(REAR+367,4200)]:
        sub = [y for y in ys if lo<=y<=hi]
        grid("Moulding",[[side(s,y,arch(y)) for y in sub],
             [V((s*580,y,180)) for y in sub]],(0,0,-1),BLACK)


def crown(y,f):
    # Hood ribs run from the V grille to the bottom of the A pillars.
    height = 46+12*fade(600,1200,y)-12*fade(3300,3750,y)
    rib = 14*fade(1430,1050,y)*fade(.42,.72,f)*fade(.92,.73,f)
    return height*(1-f**3.8)+rib


def deck(s,y,f):
    return V((s*f*width(y,rise(y)),y,rise(y)+crown(y,f)))


def panels(s):
    fs = sample(0,1,n(24,11))
    # Rings in the end caps sweep out to the quarter panels.
    for back,join in [(False,440),(True,4200)]:
        rows = []
        for t in sample(0,1,n(39,19)):
            f = frac(t)
            a = rail(s,back,t)
            b = deck(s,join,f)
            row = []
            for k in sample(0,1,n(7,3)):
                v = a.lerp(b,k)
                v.z += (14 if back else 12)*sin(k*pi)*(1-t)
                row.append(v)
            rows.append(row)
        grid("Coachwork", rows, (0,0,1))
    # Cabin sits in an open tub rather than on a solid hood across the cockpit.
    ys = sorted(set(stations()+[1250,3920]))
    for a,b in [(440,1250),(3920,4200)]:
        grid("Coachwork",[[deck(s,y,f) for f in fs] for y in ys if a<=y<=b],(0,0,1))
    grid("Coachwork",[[deck(s,y,f) for f in [.91,.966,1]] for y in ys if 1250<=y<=3920],(0,0,1))
    line("Moulding",[deck(s,y,.78+.14*fade(510,1290,y))+V((0,0,1))
                     for y in sample(440,1250,n(26,10))],2.2,BLACK)


ROOF = [(1130,982),(1260,1068),(1560,1240),(1900,1395),(2150,1466),
        (2420,1499),(2620,1503),(3010,1486),(3260,1444),(3500,1362),
        (3760,1236),(4050,1110),(4150,1089)]


def roof(y):
    return interp(ROOF,y)


def sill(y):
    return rise(y)+7


def shoulder(y,z):
    return width(y,rise(y))+2-.249*max(0,z-sill(y))-.00016*max(0,z-sill(y))**2


def flank(s,y,z,off=0):
    return V((s*(shoulder(y,z)+off),y,z))


def roof_edge(y):
    return max(sill(y)+3,roof(y)-72)


def top(s,y,t,off=0):
    # Circular roof return into the stamped side frame.
    k = roof_edge(y)
    a = shoulder(y,k)
    return V((s*a*t, y, roof(y)-(roof(y)-k)*(.47*t*t+.53*t**12)+off))


def window(s,y,r,off=0):
    return flank(s,y,sill(y)+(roof_edge(y)-sill(y))*r,off)


def cabin_shell(s):
    ys = sorted(set(sample(1130,4120,n(56,31))+[1250,3920,2050,3240,1300,3800]))
    ts = [0,.25,.48,.69,.82,.88,.92,.95,.975,.99,1]
    if LOW:
        ts = [0,.5,.79,.90,.96,1]
    # Paint on the roof and A/C pillars. Glass runs all the way through so
    # hiding the windows for the cockpit reveals the road and mirrors.
    def span(y):
        return .922-.09*fade(1730,1260,y) if y<2400 else .9-.096*fade(3270,3920,y)
    for a,b,mat in [(1130,1250,"Coachwork"),(1250,2050,"Glass"),
                    (2050,3240,"Coachwork"),(3240,3920,"Glass"),(3920,4120,"Coachwork")]:
        sub = [y for y in ys if a<=y<=b]
        if mat=="Glass":
            grid(mat,[[top(s,y,t*span(y)) for t in ts] for y in sub],(0,0,1))
            grid("Coachwork",[[top(s,y,span(y)+(1-span(y))*t) for t in [0,.45,.78,1]]
                               for y in sub],(0,0,1))
            line("Moulding",[top(s,y,span(y),1) for y in sub],8,BLACK)
            for end in (a,b):
                line("Moulding",[top(s,end,t*span(end),2) for t in ts],7,BLACK)
        else:
            grid(mat,[[top(s,y,t) for t in ts] for y in sub],(0,0,1))
    # Belt return. Wider fill below the bottom edge of the windshield.
    for a in (1250,3920):
        grid("Moulding",[[top(s,a,t) for t in ts],[deck(s,a,t) for t in ts]],
             (0,-1 if a==1250 else 1,0),DARK)
    grid("Coachwork",[[side(s,y,rise(y)),window(s,y,0)] for y in ys],(s,0,0))
    # Allocate the windows with curved lower corners and a steep C-pillar cut.
    window_ys = [1300,1335,1400,1560,1810,2020,2160,2310,2420,2480,
                 2680,2880,3070,3190,3260,3340,3490,3580,3620,3640]
    ys = sorted(set(ys+window_ys))
    def cuts(y):
        u = max(1,roof_edge(y)-sill(y))
        lo = 12+93*fade(3350,3640,y)+23*fade(1380,1300,y)
        hi = u-19-31*fade(1610,1300,y)-36*fade(3470,3640,y)
        return min(lo/u,.59),max(hi/u,.61)
    def edge(y,i):
        return window(s,y,cuts(y)[i],3)
    ends = [1300,2420,2480,3190,3260,3640]
    for a,b in zip(ends,ends[1:]):
        sub = [y for y in ys if a<=y<=b]
        glass = a in [1300,2480,3260]
        for j,mat in enumerate(["Coachwork","Glass" if glass else "Moulding","Coachwork"]):
            rows = []
            for y in sub:
                lo,hi = cuts(y)
                rs = [0,lo,hi,1]
                rows.append([window(s,y,r) for r in sample(rs[j],rs[j+1],n(4,2) if j==1 else 1)])
            grid(mat,rows,(s,0,0))
    for a,b in [(1130,1300),(3640,4120)]:
        grid("Coachwork",[[window(s,y,r) for r in sample(0,1,n(6,3))]
                          for y in ys if a<=y<=b],(s,0,0))
    sub = [y for y in ys if 1300<=y<=3640]
    border = [edge(y,0) for y in sub]+[edge(y,1) for y in reversed(sub)]
    line("Moulding",border,10,BLACK,True)
    line("Chrome",[pt+V((s*6,0,-3)) for pt in border[:len(sub)]],5,LIGHT)
    for y in ends[1:-1]:
        line("Moulding",[window(s,y,t,2) for t in sample(*cuts(y),6)],5,BLACK)
    # Seal narrow end triangles into the front and rear decks.
    for a in (1130,4120):
        grid("Coachwork",[[top(s,a,t) for t in ts],[deck(s,a,t) for t in ts]],
             (0,-1 if a==1130 else 1,0))


def build(s):
    shell(s)
    panels(s)
    cabin_shell(s)
    if s>0:
        box("Moulding",(0,2300,173),(1320,4090,38),BLACK)
