"""Hood, fastback canopy and trunk panels with shared borders."""
from math import pi, sin
from functools import lru_cache

from . import geometry as g
from . import body as b
from .geometry import (P, SY, SZ, Rail, rails, path, mix, bell, ramp, sequence, paint, glass,
                       piano, trim, inset, patch, trimmed, line, tube, grid, lod)

A, C, D, B = 98, 360, 986, 1020
# Side silhouette and the changing plan width of the windscreen, panorama
# and backlight. p follows the sill. The centre of each glass is bowed.
roof_z = Rail([(280,218.5),(286,219),(316,220.5),(338,222.5),(353,228.5),
               (406,258.4),(468,289),(521,310),(563,321.2),(615,326.6),
               (644,327),(700,325),(760,319.5),(815,310.8),(866,298),
               (917,281.9),(960,265),(992,251.8),(1007,245.9)])
center_u,rail_w,rail_h = rails([
    (360,286,182,221),(380,315,181,231),(412,367,177.8,248),
    (465,442,169.6,275.7),(510,500,162,295),(555,551,155,309),
    (610,610,148,317.6),(670,670,144,318.6),(740,740,141.2,314),
    (801,801,139.4,305),(849,851,138.9,294),(898,904,137.4,278),
    (940,953,135,260.9),(966,985,132,249.3),(986,1007,129,238)])
hood_z = Rail([(54,158.5),(56,159.2),(77,166.8),(104,175.82),(135,184.8),
               (180,197),(227,208.1),(260,214.4),(286,219),(319,220.7),
               (360,221)])
hood_u = Rail([(98,56),(126,80),(154,107),(198,152),(240,192),
               (287,233),(324,262),(360,286)])
boot_z = Rail([(980,255),(986,253.4),(1007,245.9),(1025,239.6),
               (1044,233.7),(1058,229.5),(1067,225.5)])


def roof(p,q,s,d=0):
    u = mix(center_u(p),p,q**(3.2+1.8*ramp(800,986,p)))
    rz = roof_z(u)
    h = rz + (rail_h(p)-roof_z(p))*(.73*q*q+.27*q**6)
    return P(u,s*rail_w(p)*q*(.9815/.9842),h+d)


def qr(p,s,out=0):
    return roof(p,1,s,out)


def green(p,t,s,d=0):
    a, c = b.sill(p,s), qr(p,s)
    pt = a.lerp(c,t)
    # Barrel curvature of the glass and the flowing C-pillar.
    wt = ramp(360,481,p)*ramp(986,872,p)
    sail = ramp(786,907,p)*ramp(986,925,p)
    pt.x += s*SY*(d+(2.4*wt+1.65*sail)*4*t*(1-t))
    pt.z += SZ*(sail*2.1*4*t*(1-t))
    return pt


@lru_cache(maxsize=2048)
def end_row(front,q):
    a,c = (b.NOSE,A) if front else (b.TAIL,B)
    target = b.section(c,14)[1]*q
    if q<=0:
        return b.section(a,14)
    if q>=1:
        return b.section(c,14)
    lo,hi = a,c
    for _ in range(22):
        p = (lo+hi)*.5
        if b.section(p,14)[1] < target:
            lo = p
        else:
            hi = p
    return b.section((lo+hi)*.5,14)


def deck(p,q,s,d=0):
    front = p<=C
    p0,p1 = (A,C) if front else (B,D)
    t = (p-p0)/(p1-p0)
    u0,w0,h0 = end_row(front,q)
    x0 = b.section(p0,14)[0]
    uc = hood_u(p) if front else mix(1067,1007,t)
    w = b.section(p,14)[1]*q
    xx,_,h_edge = b.section(p,14)
    shape = q**(3.2 if front else 5)
    u = uc+(xx-uc)*shape+(u0-mix(56 if front else 1067,x0,shape))*(1-t)**2
    line_z = hood_z if front else boot_z
    h = line_z(u)+(h_edge-line_z(xx))*q**3
    edge0 = line_z(u0)+(b.section(p0,14)[2]-line_z(x0))*q**3
    h += (h0-edge0)*(1-t)**2
    # Pair of die-formed bonnet spines and outward-facing light channels.
    if front:
        y = .57+.213*ramp(61,305,u)
        rise = 8.8*bell(q,y,.124)-1.85*bell(q,.94,.074)
        rise -= q**5*(8.8*bell(1,y,.124)-1.85*bell(1,.94,.074))
        h += rise*ramp(0,.27,t)*ramp(1,.82,t)
    else:
        h += 1.5*sin(pi*t)*q*q*(1-q)
    # Close exactly against the curved glass, including the corner tangents.
    corner = roof(p1,q,1)
    end_x = mix(286 if front else 1007,p1,shape)
    h += (corner.z/SZ-(line_z(end_x)+(b.section(p1,14)[2]-line_z(p1))*q**3))*t**5
    return P(u,s*w,h+d)


def hood(s):
    g.group = "02  /  Bonnet and deck"
    for lo,hi,front in [(A,C,True),(D,B,False)]:
        end = A if front else B
        ps = [p for p in b.P_ROWS if lo<=p<=hi]
        qs = [b.section(p,14)[1]/b.section(end,14)[1] for p in b.P_ROWS
              if (p<=end if front else p>=end)]
        if not front:
            qs.reverse()
        if not front:
            from .active import trunk
            trunk(s,ps,qs)
            continue
        patch("Bonnet",paint,ps,qs,lambda p,q:deck(p,q,s),s<0)
        if front:
            lip = [b.sill(p,s) for p in b.P_ROWS if p<=354]
            tube("Hood opening",inset,lip,lod(.46,.52,.64),lod(7,4,3))


PILLARS = [360,518,842,986]
glass_rows = [p for p in b.P_ROWS if C<=p<=D]
q_glass = sequence(0,1,lod(38,19,11))


def canopy(s):
    g.group = "03  /  Glass and pillars"
    for name,j,k in zip(("Windshield","Panoramic roof","Backlight"),PILLARS,PILLARS[1:]):
        ps = [j]+[p for p in glass_rows if j<p<k]+[k]
        patch(name,glass,ps,q_glass,lambda p,q:roof(p,q,s),s<0)
        if j==518:
            patch("Infrared shield",piano,ps[::2]+([k] if len(ps)%2==0 else []),
                  sequence(0,1,lod(15,9,5)),lambda p,q:roof(p,q,s,-1.3),s<0)
    for p in PILLARS:
        tube("Glazing joint",piano,[roof(p,q,s) for q in q_glass],1.15,lod(7,4,3))
    # Frameless side glass. Rounded end of the quarter window tapers within
    # the sail panel, well before the upper rail meets the trunk lid.
    line_pts = [(375,.19),(395,.07),(478,.031),(598,.03),(722,.032),
                (799,.06),(846,.105),(869,.205),(875,.35),(873,.46),
                (860,.572),(834,.669),(791,.75),(735,.81),(665,.847),
                (613,.858),(559,.85),(494,.817),(431,.747),(395,.584),(378,.354)]
    # Stair-step sampling in parameter space would pinch the upper gasket.
    # Sample with v in approximately the same units as p.
    loop = [(p,v/75) for p,v in path([(p,v*75) for p,v in line_pts],lod(6,4,2),True)]
    rows = [t for t in sequence(0,1,lod(10,6,4))]
    outside = [(p,0) for p in glass_rows]+[(p,1) for p in reversed(glass_rows)]
    interior = [(p,t) for p in glass_rows[1:-1] for t in rows[1:-1]]
    def sample(p,t):
        return green(p,t,s)
    def normal(p,t):
        return g.surf_norm(sample,p,t,.003)*-s
    trimmed("A-rail and sail",paint,outside,[loop],interior,sample,s>0,normal,85)
    trimmed("Side glazing",glass,loop,[],interior,sample,s>0,normal,85)
    tube("Window surround",piano,[green(p,v,s,.25) for p,v in loop],
         lod(1.86,2.02,2.3),lod(9,5,4),True)
    for a,c,r,lo,hi in [(622,644,15,.02,.861),(805,797,4,.065,.747)]:
        grid("Pillar cap",piano,2,lod(10,6,3),
             lambda t,v:green(mix(a,c,v)+r*(2*t-1),mix(lo,hi,v),s,.75),s>0)
    tube("Roof channel",piano,[qr(p,s,.25) for p in glass_rows],1.04,lod(6,4,3))
    for edge in (0,1):
        tube("Frit band",piano,[roof(mix(360,986,t),1-.009*edge,s,-.6)
                                for t in sequence(0,1,lod(70,40,27))],1.6,lod(6,4,3))
    if not g.GAME:
        for p in range(864,966,9):
            line("Heater trace",trim,24,lambda q:roof(p,q*.942,s,-.36),.155,4)
