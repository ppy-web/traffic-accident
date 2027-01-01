"""Roof lidar and the two pairs of driven SU7 Max lift links."""
from math import cos, radians, sin, pi
from mathutils import Vector, Matrix
from . import geometry as g
from .geometry import (P, sc, mix, lod, sequence, grid, join_rings, tube, mesh,
                       bsdf, material, piano, inset, trim)

# Metres in the body frame. P1/P2/P3 angles from Xiaomi Auto Q&A 224.
# Travels and hard points fitted to the March 2026 Max walkaround.
PIVOT = Vector((0,-2.32,1.02))
HINGES = {"AeroFront":Vector((0,-2.300,.986)), "AeroRear":Vector((0,-2.361,.972))}
ORIGINS = {"Spoiler":PIVOT, **HINGES}
GUIDE = .945
LIFTS = [0.,.055,.073,.093]
SETBACKS = [0.,.012,.021,.030]
PITCHES = [0,5,12,25]
arm = material("Clevis  /  satin black","1A1D23",.4,.34,"Spoiler")
boss = material("Hinge  /  zinc alloy","56595F",.66,.26,"Spoiler")


def guides():
    """Fixed side plates, guide bosses and cross members in the two pockets."""
    g.group = "02  /  Bonnet and deck"
    for s in [-1,1]:
        for k in [-1,1]:
            x = s*.350+k*.017
            profile = [(2.278,.834),(2.278,.945),(2.291,.958),(2.306,.957),
                       (2.325,.948),(2.346,.950),(2.357,.961),(2.372,.961),
                       (2.381,.950),(2.381,.834)]
            n = len(profile)
            pts = [(x+off,-y,z) for off in (-.003,.003) for y,z in profile]
            faces = [tuple(range(n-1,-1,-1)),tuple(range(n,n*2))]
            faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
            obj = mesh("Actuator guide",trim,pts,faces,False)
            if not g.GAME:
                bevel = obj.modifiers.new("Folded edges","BEVEL")
                bevel.width,bevel.segments = .0015,3
            for axis in HINGES.values():
                cap = Vector((x,axis.y,GUIDE))
                tube("Guide boss",inset,[cap,cap+Vector((k*.006,0,0))],2.24,lod(16,8,5))
                if not g.MOBILE:
                    tube("Guide stud",trim,[cap,cap+Vector((k*.007,0,0))],1.14,lod(10,6,4))
        tube("Actuator crossbar",inset,[Vector((s*.350+dx,-2.329,.932)) for dx in (-.019,.019)],
             2.37,lod(16,8,5))


def link_pair(name,axis):
    """Both sides share one axis. The shanks slide into two dark guide slots."""
    g.group = "04  /  Active aero"
    front = name=="AeroFront"
    metal = material(name+"  /  cast link","30343A" if front else "22262C",.42,.32,name)
    # Down, forward offset, half depth and half width (mm). The front links
    # dog-leg around the clevis. The trailing pair is nearly straight.
    rows = ([(0,0,7,5),(15,12,8,5),(28,13,8,5),(58,3,8,5),(96,0,7,5),(153,0,6,5)]
            if front else [(0,0,6,5),(13,-3,6,5),(69,-9,5,4),(153,-2,6,4)])
    for s in [-1,1]:
        p = axis+Vector((s*.350,0,0))
        def point(x,y,z):
            return p+Vector((x,y,z))*.001
        rings = [[point(x,y+dy,-d) for x,dy in [(-w,-h),(w,-h),(w,h),(-w,h)]]
                 for d,y,h,w in rows]
        n = 4*(len(rings)-1)
        faces = [(0,1,2,3),(n+3,n+2,n+1,n)]
        for i in range(0,n,4):
            for k in range(4):
                a,b = i+k,i+(k+1)%4
                faces.append((a,a+4,b+4,b))
        obj = mesh("Lift link",metal,[v for row in rings for v in row],faces,False)
        if not g.MOBILE:
            bevel = obj.modifiers.new("Cast radius","BEVEL")
            bevel.width,bevel.segments,bevel.harden_normals = .0016,lod(3,1,1),True
        for k in [-1,1]:
            # A fork straddles the link, with the cross pin exposed at its ends.
            pts = [point(k*x,y,z) for x in (6,10) for y,z in
                   [(-8,15),(8,15),(8,0),(4,-6),(-4,-6),(-8,0)]]
            faces = [tuple(range(6)),tuple(range(11,5,-1))]
            faces.extend((i,i+6,(i+1)%6+6,(i+1)%6) for i in range(6))
            mesh("Wing clevis",arm,pts,[f[::k] for f in faces],False)
        tube("Clevis pin",boss,[point(-12,0,0),point(12,0,0)],1.04,lod(20,8,5))
        if not g.MOBILE:
            tube("Pin head",arm,[point(11*s,0,0),point(13*s,0,0)],.68,lod(12,6,4))


def animate():
    def mount(name,origin,title):
        rig = g.link(title,None,"04  /  Active aero")
        rig.location = origin
        rig.empty_display_size = .04
        for obj in g.parts[name]:
            obj.parent = rig
            obj.matrix_parent_inverse = Matrix.Translation(-origin)
        return rig

    guides()
    for name,axis in HINGES.items():
        link_pair(name,axis)
    rig = mount("Spoiler",PIVOT,"SU7 Max  /  active rear spoiler")
    for name,axis in HINGES.items():
        link = mount(name,axis,name+"  /  pivots")
        link.parent = rig
        link.location -= PIVOT
        if not g.GAME:
            # Track the same fixed guide as the runtime at every subframe.
            guide = g.link(name+"  /  guide",None,"02  /  Bonnet and deck")
            guide.location = (0,axis.y,GUIDE)
            guide.empty_display_size = .02
            track = link.constraints.new('DAMPED_TRACK')
            track.target,track.track_axis = guide,'TRACK_NEGATIVE_Z'
    if not g.GAME:
        sc.frame_start, sc.frame_end = 1,94
        for frame,stage in [(1,0),(16,1),(32,2),(60,3),(75,2),(85,1),(94,0)]:
            lift,pitch = LIFTS[stage],-radians(PITCHES[stage])
            rig.location.y = PIVOT.y-SETBACKS[stage]
            rig.location.z = PIVOT.z+lift
            rig.rotation_euler.x = pitch
            rig.keyframe_insert(data_path="location",frame=frame)
            rig.keyframe_insert(data_path="rotation_euler",frame=frame)
        for frame,title in [(1,"Retracted"),(16,"P1  /  5°"),(32,"P2  /  12°"),
                            (60,"P3  /  25°"),(94,"Return")]:
            sc.timeline_markers.new(title,frame=frame)
        sc.frame_set(32)
    return rig


def lidar():
    """A miniature transverse optical window under a sculpted black radome."""
    g.group = "05  /  Sensor suite"
    dark = material("Lidar optical glass","080E17",.14,.164)
    # Anti-reflective cover with a faint blue-black return.
    bsdf(dark).inputs["Specular IOR Level"].default_value = .075
    bsdf(dark).inputs["Coat Weight"].default_value = .033
    bsdf(dark).inputs["Coat Roughness"].default_value = .17
    # Horizontal sections tuck directly below the roof at the rear.
    # h is absolute: the top of the radome sits just above the roof highlight.
    stations = [(486,2,299.2,297.7),(488,17,304.4,295.6),(490.5,25.8,313,295.6),
                (493.3,30.4,319.5,296.7),(498,32,324.3,297.8),(505,32.7,327.2,301),
                (515,31.4,329.1,305.2),(527,29.1,330.4,309.8),(542,25.1,330.4,314.4),
                (558,19.7,328.7,318.3),(574,12,325.9,321),(585,1.8,324.6,323.5)]
    rw,top,base = g.rails(stations)
    def cap(u,q):
        k = q*pi
        w = rw(u)*sin(k)
        # The circular crown falls away to a low leading face.
        f = ((cos(k)+1)*.5)**.62
        return P(u,w,mix(base(u),top(u),f))
    xs = [a[0] for a in stations]
    if not g.MOBILE:
        xs = sorted(xs+[(a+b)*.5 for a,b in zip(xs,xs[1:])])
    rings = [[cap(u,q) for q in sequence(0,2,lod(44,22,14))[:-1]] for u in xs]
    join_rings("Roof lidar  /  streamlined fairing",piano,rings)
    for ring in [rings[0],rings[-1]]:
        mesh("Sensor housing cap",piano,ring,[tuple(range(len(ring)))])
    def window(t,v):
        k = t*2-1
        return P(485.6+3.7*v+4.1*k*k, (24+v*2.2)*k,
                 299.85+16.6*v+1.35*(1-k*k))
    grid("Lidar  /  optical window",dark,lod(28,14,8),lod(7,3,2),window,True)
    for v in (0,1):
        g.line("Optical bezel",piano,lod(28,14,8),lambda t:window(t,v),.88,lod(8,5,3))
    for k in (-1,1):
        g.line("Optical bezel",piano,4,lambda t:window(.5+.5*k,t),1,lod(7,4,3))
    if not g.MOBILE:
        shield = material("Lidar aperture","0D1726",.14,.167)
        bsdf(shield).inputs["Specular IOR Level"].default_value = .055
        bsdf(shield).inputs["Coat Weight"].default_value = .021
        for j in [-1,0,1]:
            grid("Receiver",shield,lod(8,3,2),2,
                lambda t,v:window(.5+j*.16+.085*(t-.5),.37+.32*v)+Vector((0,.0024,0)),True)
