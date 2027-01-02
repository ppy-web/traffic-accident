"""Build the three-door MINI EV, +Y forward. All dimensions below are metres."""
import sys
from pathlib import Path
from math import pi, sin, cos, tau
import bpy
from mathutils import Vector as V, Matrix

if not bpy.app.background:
    raise RuntimeError("Use an isolated background process.")
bpy.ops.wm.read_factory_settings(use_empty=True)
sys.path.insert(0, str(Path(__file__).resolve().parent))
from su7 import geometry as g
from su7.game import batch
from cockpits.common import SIDES, box, slab, rect, trim, arc, tube
from cockpits.macaron import emblem, HUB, PITCH

g.sc.name = "Macaron  /  Avocado"
g.sc.unit_settings.system = 'METRIC'
paint = g.material("Avocado","90D2B2",.16,.31,"Coachwork")
cream = g.material("Vanilla","FFF6DF",.17,.29,"Accent")
glass = g.material("Twilight","233744",.06,.13,"Glass")
g.bsdf(glass).inputs["Alpha"].default_value = .53
black = g.material("Piano","10151C",.26,.21)
rubber = g.material("Graphite","21262C",.03,.69,"Rubber")
seam = g.material("Shut line","0C1517",0,.67,"Rubber")
chrome = g.material("Silver","DFE6EC",.87,.21,"Chrome")
ruby = g.material("Ruby","AD0921",.29,.18)
led = g.material("Projector","E5F6FF",.16,.2,"Led",1.3)
tail = g.material("Stop","FC0B22",.07,.21,"Tail",.48)
backup = g.material("Reverse","C3D3DB",.42,.24,"Backup")
indicator = g.material("Amber","FF9D35",.2,.3)
plate = g.material("Number","FFFFFF",.08,.35,"Plate")
seat = g.material("Parchment","E5DBBE",.03,.73,"Interior")
dark = g.material("Upholstery","38444C",.01,.72,"Interior")
AXLES = (.93,-1.01)
R = .254
N = 12 if g.MOBILE else 24
FRONT = Matrix.Rotation(pi,3,'Z')
REAR = Matrix.Identity(3)


def width(z):
    # Crown, rocker return, and a shallow lower door crease.
    return .744 - .13*(z-.653)**2 - .012*max(0,1-abs(z-.4)/.035)


def shoulder(y):
    return .974 - max(0,y-.845)*.218 + .012*max(0,-y)


def lower():
    # Dent-free, continuous fenders. Each wheel arch is open to the well.
    spans = []
    for axle in reversed(AXLES):
        arch = [(axle-.303*cos(pi*j/N),R+.323*sin(pi*j/N)) for j in range(N+1)]
        if axle < 0:
            spans = [(-1.329,.195)]
        else:
            spans.extend([(i*.1,.195) for i in range(-6,6)])
        spans += [(axle-.308,.195),*arch,(axle+.308,.195)]
        for s in SIDES:
            tube("Rolled wheel lip",paint,[(s*(width(z)+.001),y,z) for y,z in arch],.009,6)
            tube("Arch seal",rubber,[(s*(width(z)-.01),y,z-.007) for y,z in arch],.012,6)
            g.grid("Wheelhouse",rubber,N,1,lambda u,v:
                   (s*(.74-v*.26),axle-.307*cos(pi*u),R+.324*sin(pi*u)),s>0)
    spans.extend([(1.28,.195),(1.328,.21)])
    # Stations start and end just inside the bumper corners.
    for s in SIDES:
        def panel(u,v):
            y,bottom = spans[round(u*(len(spans)-1))]
            z = bottom+(shoulder(y)-bottom)*v
            return (s*width(z),y,z)
        g.grid("Outer wing",paint,len(spans)-1,13,panel,s<0)
        box("Deep sill",rubber,(s*.683,-.04,.186),(.086,1.32,.056),.017)
        box("Rocker blade",paint,(s*.723,-.04,.226),(.025,1.309,.055),.009)
        coords = [(.58,.965),(.575,.34),(.55,.28),(.51,.25),(-.494,.25),(-.562,.3),(-.572,.982)]
        line = []
        for (y,z),(yy,zz) in zip(coords,coords[1:]):
            for j in range(8):
                h = z+(zz-z)*j/8
                line.append((s*(width(h)+.001),y+(yy-y)*j/8,h))
        line.append((s*width(.982),-.572,.982))
        tube("Door outline",seam,line,.0031,5)
        tube("Sill inlay",chrome,[(s*.736,y,.234) for y in (-.66,.543)],.0032)
        for y in [-.601,.546]:
            tube("Sill cap",rubber,[(s*.73,y,.21),(s*.73,y,.241)],.004)
        # The handle floats over a small recessed pocket.
        side = Matrix.Rotation(s*pi/2,3,'Z')
        slab("Handle inset",black,(s*.744,-.402,.878),.155,.045,.02,.014,side)
        slab("Pull",paint,(s*.759,-.4,.884),.164,.026,.011,.02,side)
        tube("Handle glint",chrome,[(s*.759,y,.893) for y in (-.463,-.339)],.0024)
        slab("Marker",chrome,(s*.742,.763,.793),.062,.027,.013,.014,side)
        slab("Turn",indicator,(s*.746,.763,.793),.043,.015,.007,.01,side)
    for end in SIDES:
        # Wrap rounded bumper corners continuously into the two side panels.
        def bumper(u,v):
            t = (2*u-1)*pi/2
            a = max(0,abs(t)-.80)*pi/(pi-1.60)
            y = end*(1.328+.104*cos(a))
            lo = .21 if end>0 else .195
            z = lo+(shoulder(min(y,1.328))-lo)*v
            w = width(z)
            x = (w-.116)*min(1,abs(t)/.80)+.116*sin(a)
            return (x if t>0 else -x,y,z)
        g.grid("Apron",paint,N*2,13,bumper,end>0)
    box("Battery tray",rubber,(0,0,.268),(1.095,2.775,.184),.052)
    for y in AXLES:
        box("Axle",seam,(0,y,.31),(1.184,.322,.219),.055)
    # The separate bonnet mesh is pivoted directly in the garage.
    def bonnet(u,v):
        y = .861+.565*v
        x = (2*u-1)*(.729-.103*v**6)
        return (x,y,.981-.112*v+.016*sin(v*pi)-.018*(x/.73)**4)
    g.grid("Bonnet",paint,N,10,bonnet)
    for s in SIDES:
        tube("Bonnet seam",seam,[bonnet(.5+s*.408,j/14) for j in range(15)],.0026)
        tube("Wing return",paint,[(s*.713,.844,.951),(s*.708,1.327,.855),(s*.606,1.413,.844)],.025,10)


def canopy():
    g.group = "02  /  Floating roof"
    # Shared taper for glass, seals, and pillars.
    def side(s,y,z):
        return V((s*(.723-.165*(z-.975)),y,z))
    for s in SIDES:
        windows = [[(.555,.99),(.207,1.478),(-.523,1.478),(-.523,.99)],
                   [(-.617,.99),(-.617,1.478),(-1.18,1.478),(-1.252,1.056),(-1.196,1.009)]]
        for points in windows:
            ring = [side(s,y,z) for y,z in g.rounded(points,.096,4)]
            g.mesh("Quarterlight",glass,ring,[list(range(len(ring)))[::s]],False)
            tube("Window surround",black,ring,.021,7,True)
            if not g.MOBILE:
                tube("Outer reveal",rubber,[p+V((s*.018,0,0)) for p in ring],.005,5,True)
        for y,mat,w in [(-.57,black,.111),(-1.274,cream,.125)]:
            pillar = box("Pillar",mat,(0,0,0),(.054,w,.536),.014)
            pillar.rotation_euler.y = -s*.164
            pillar.location = (s*.68,y,1.232)
        tube("Belt rail",paint,[side(s,y,shoulder(y)-.012) for y in (-1.31,-.6,0,.8)],.024,9)
        tube("Upper rail",cream,[side(s,y,1.511) for y in (-1.302,.234)],.044,10)
        tube("Belt",black,[side(s,y,.985) for y in (-1.315,.65)],.014)
        tube("A pillar",cream,[side(s,.80,.964),side(s,.411,1.505)],.052,12)
        # Painted triangular sail around the leading edge of the door.
        sail = [side(s,y,z) for y,z in [( .562,.975),(.819,.975),(.414,1.516),(.176,1.516)]]
        g.mesh("Sail",cream,sail,[list(range(4))[::s]],False)
        tube("Jamb",seam,[side(s,.577,.968),side(s,.189,1.495)],.004)
        tube("Mirror support",black,[(s*.704,.537,1.012),(s*.827,.539,1.073)],.023,9)
        side_rot = Matrix.Rotation(-s*.33,3,'Z')
        slab("Mirror shell",cream,(s*.857,.485,1.078),.213,.137,.046,.084,side_rot)
        slab("Mirror seal",black,(s*.857,.478,1.078),.208,.131,.04,.025,side_rot)
        slab("Mirror",chrome,(s*.857,.474,1.078),.189,.112,.036,.013,side_rot)
        side_rot = Matrix.Rotation(-s*.164,3,'Y')@Matrix.Rotation(s*pi/2,3,'Z')
        slab("C pillar inset",black,(s*.705,-1.206,1.304),.197,.059,.025,.026,side_rot)
        lettering("MACARON",(s*.708,-1.206,1.304),.163,.021,side_rot,cream)
    for front in (True,False):
        def shield(u,t):
            x = 2*u-1
            y = (.877-.433*t-.068*x*x) if front else (-1.407+.123*t+.069*x*x)
            return V((x*(.692-.082*t),y,.97+.54*t+.014*(1-x*x)))
        g.grid("Windshield",glass,N,8,shield,front)
        for u in (0,1):
            tube("Glass seal",black,[shield(u,t/8) for t in range(9)],.021,8)
        for t in (0,1):
            tube("Windshield trim",black,[shield(j/N,t) for j in range(N+1)],.021,7)
        if not front and not g.MOBILE:
            for t in range(1,9):
                tube("Demister",rubber,[shield(j/16,.07+t*.093) for j in range(1,16)],.00095,4)
    tube("Single wiper",rubber,[(.32,.894,.984),(.02,.872,1.01),(-.43,.841,1.025)],.009)
    tube("Wiper blade",seam,[(.18,.852,1.028),(-.515,.812,1.049)],.007)
    tube("Rear wiper",black,[(-.13,-1.42,1.001),(.18,-1.408,1.051),(.524,-1.38,1.074)],.01)
    box("Porcelain roof",cream,(0,-.427,1.524),(1.327,1.843,.09),.044)
    g.grid("Roof crown",cream,N,N,lambda u,v:
           ((u-.5)*1.246,-1.29+1.704*v,1.566+.038*(sin(pi*u)*sin(pi*v))**.77))
    for s in SIDES:
        tube("Roof ditch",black,[(s*.6,y,1.568) for y in (-1.25,.406)],.0044)
    box("Visor",cream,(0,-1.329,1.516),(1.312,.14,.076),.033)
    slab("Centre stop",tail,(0,-1.401,1.514),.294,.021,.01,.009)
    tube("Aerial",rubber,[(0,-1.066,1.589),(0,-1.17,1.701)],.005)


# Small stroke alphabet, shared between the quarter badges and the rear garnish.
STROKES = {
    'W': [(0,1),(.21,0),(.5,.64),(.79,0),(1,1)],
    'U': [(0,1),(0,.18),(.2,0),(.8,0),(1,.18),(1,1)],
    'L': [(0,1),(0,0),(1,0)], 'I':[(.5,0),(.5,1)],
    'N': [(0,0),(0,1),(1,0),(1,1)],
    'G': [(1,.82),(.8,1),(.19,1),(0,.8),(0,.2),(.19,0),(.94,0),(1,.45),(.55,.45)],
    'M':[(0,0),(0,1),(.5,.4),(1,1),(1,0)], 'A':[(0,0),(.5,1),(1,0),(.86,.31),(.14,.31)],
    'C':[(1,.9),(.77,1),(.18,1),(0,.8),(0,.2),(.17,0),(.8,0),(1,.1)],
    'R':[(0,0),(0,1),(.8,1),(1,.77),(.8,.51),(0,.51),(.45,.51),(1,0)],
    'O':[(.2,0),(0,.22),(0,.78),(.2,1),(.8,1),(1,.8),(1,.2),(.8,0),(.2,0)],
    'E':[(1,1),(0,1),(0,.53),(.8,.53),(.01,.52),(0,0),(1,0)], 'V':[(0,1),(.5,0),(1,1)]
}


def lettering(word,pos,w,h,rotation,material):
    for i,c in enumerate(word):
        x = (i+.5-len(word)*.5)*w/len(word)
        tube("Letter "+c,material,[V(pos)+rotation@V((x+(u-.5)*w/len(word)*.66,0,(v-.5)*h))
                                  for u,v in STROKES[c]],h*.075,5)


def nose_and_tail():
    g.group = "03  /  Lights and brightwork"
    for end,rot in [(1,FRONT),(-1,REAR)]:
        front = end>0
        h = .739 if front else .821
        face = lambda x,d,z: (x,end*d,z)
        slab("Gloss bridge",black,face(0,1.438,h),.94,.205,.048,.025,rot)
        if front:
            slab("Charging port",rubber,face(0,1.441,h),.25,.152,.036,.01,rot)
            slab("Charging cover",black,face(0,1.444,h),.242,.145,.035,.01,rot)
            emblem(face(0,1.447,h),.204,ruby,rot)
        else:
            lettering("WULING",face(0,1.449,h),.583,.052,rot,chrome)
            lettering("MINIEV",face(.414,1.437,.593),.225,.029,rot,chrome)
            box("Tailgate latch",black,(0,-1.44,.593),(.154,.022,.025),.01)
            for s in SIDES:
                tube("Hatch gap",seam,[(s*.614,-1.429,.976),(s*.614,-1.429,.584),
                     (s*.592,-1.434,.541),(0,-1.434,.541)],.0034)
        for s in SIDES:
            x = s*.514
            slab("Lamp surround",black,face(x,1.442,h),.357,.221,.065,.078,rot)
            trim("Lens trim",chrome if front else ruby,face(x,1.445,h),.316,.195,.057,.004,rot)
            if front:
                slab("Lens",rubber,face(x,1.446,h),.264,.172,.061,.014,rot)
                arc("Projector rim",chrome,face(s*.555,1.449,h),.066,.008,rot)
                arc("Optical ring",led,face(s*.555,1.452,h),.057,.006,rot)
                slab("Lens glass",black,face(s*.555,1.452,h),.096,.096,.047,.012,rot)
                slab("Hotspot",led,face(s*.555,1.454,h),.058,.058,.028,.005,rot)
                for i in range(3):
                    slab("Indicator",indicator,face(s*(.402+i*.017),1.45,h),.009,.046,.004,.01,rot)
                trim("Running lamp",led,face(x,1.455,h),.302,.177,.051,.007,rot)
            else:
                slab("Red lens",ruby,face(x,1.446,h),.294,.168,.049,.022)
                trim("Light pipe",tail,face(x,1.453,h),.249,.133,.045,.013)
                slab("Smoke insert",black,face(x,1.45,h),.192,.081,.026,.008)
                slab("Backup lamp",backup,face(x,1.454,h),.114,.024,.011,.008)
            slab("Bumper recess",black,face(s*.537,1.434,.342),.201,.105,.03,.046,rot)
            slab("Reflector",chrome if front else ruby,face(s*.537,1.441,.346),.162,.041,.019,.013,rot)
            if not front:
                slab("Red insert",tail,face(s*.537,1.444,.346),.122,.018,.008,.01)
        slab("Lower lip",rubber,face(0,1.442,.233),1.27,.076,.032,.073,rot)
        slab("Bright lower bar",chrome,face(0,1.449,.234),.871,.012,.005,.012,rot)
        if front:
            slab("Intake",black,face(0,1.441,.326),.782,.143,.041,.022,rot)
            for j in range(17):
                slab("Grille",rubber,face((j-8)*.043,1.448,.326),.018,.085,.008,.013,rot)
        z = .473 if front else .386
        slab("Plate frame",rubber,face(0,1.453,z),.504,.159,.015,.033,rot)
        obj = g.mesh("Plate face",plate,[face(-end*x,1.457,z+dz) for x,dz in
                    [(-.24,-.07),(.24,-.07),(.24,.07),(-.24,.07)]],[(0,1,2,3)],False)
        uv = obj.data.uv_layers.new(name="UVMap")
        for item,co in zip(uv.data,[(0,0),(1,0),(1,1),(0,1)]):
            item.uv = co


def cabin():
    g.group = "04  /  Interior"
    for s in SIDES:
        for y in [-.196,-1.055]:
            x = s*.32
            box("Seat base",dark,(x,y+.176,.483),(.522,.444,.112),.048)
            box("Seat back",dark,(x,y,.835),(.497,.144,.652),.064,.115)
            box("Insert",seat,(x,y+.06,.881),(.367,.063,.491),.031,.115)
            box("Head restraint",seat,(x,y-.041,1.241),(.283,.129,.216),.055)
            box("Buckle",ruby,(s*.082,y+.128,.575),(.052,.055,.038),.012)
        box("Door cap",dark,(s*.677,-.046,.944),(.112,1.245,.064),.022)
        box("Door card",dark,(s*.68,0,.635),(.076,1.122,.615),.034)
        box("Door fascia",seat,(s*.641,0,.855),(.024,1.019,.112),.012)
        box("Quarter trim",dark,(s*.665,-.972,.929),(.144,.691,.121),.034)
        box("Armrest",dark,(s*.607,-.03,.686),(.105,.61,.079),.03)
    box("Parcel shelf",dark,(0,-1.277,.958),(1.346,.246,.048),.018)
    box("Shelf",dark,(0,.697,.864),(1.333,.373,.18),.052)
    box("Fascia",seat,(0,.528,.843),(1.303,.062,.111),.025)
    box("Speedometer",black,(-.32,.614,1.043),(.305,.056,.142),.025)
    g.wheel_label = 'SteeringWheel'
    rot = Matrix.Rotation(PITCH,3,'X')
    arc("Rim",dark,HUB,.17,.018,rot,n=32)
    box("Spoke",dark,HUB,(.328,.035,.043),.015,PITCH)
    box("Horn",dark,HUB,(.155,.082,.132),.033,PITCH)
    g.wheel_label = None


def wheels():
    g.group = "05  /  Wheels"
    g.wheel_label = "Wheel"
    n = 28 if g.MOBILE else 56
    def section(m,profile):
        def point(u,v):
            x,r = profile[round(v*(len(profile)-1))]
            return (x,r*cos(u*tau),r*sin(u*tau))
        g.grid("Lathe",m,n,len(profile)-1,point,wrap=True)
    section(rubber,[(-.07,.151),(-.076,.224),(-.065,.248),(-.054,R),
                    (-.023,R),(-.02,.25),(-.017,R),(.017,R),(.02,.25),(.023,R),
                    (.054,R),(.065,.248),(.076,.222),(.078,.186),(.073,.16)])
    section(black,[(-.067,.001),(-.067,.153),(.071,.163),(.074,.093),(.077,.001)])
    section(cream,[(.07,.154),(.076,.162),(.079,.161),(.079,.147),(.076,.145)])
    section(cream,[(.074,.099),(.08,.098),(.082,.049),(.079,.043)])
    axis = Matrix.Rotation(pi/2,3,'Z')
    for i in range(8):
        a = tau*i/8
        rot = Matrix.Rotation(a,3,'X')@axis
        slab("Petal",cream,(.08,-.122*sin(a),.122*cos(a)),.055,.068,.018,.014,rot)
        if not g.MOBILE:
            slab("Lug",chrome,(.083,-.061*sin(a),.061*cos(a)),.013,.013,.006,.007,rot)
    emblem((.084,0,0),.062,ruby,axis)
    g.wheel_label = "Caliper"
    box("Brake",dark,(.012,-.096,.012),(.044,.055,.106),.013)
    g.wheel_label = None


def bake():
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    bpy.ops.object.select_all(action="DESELECT")
    total = 0
    for name, objects in g.parts.items():
        center = HUB if name == 'SteeringWheel' else V()
        data = batch(name,objects,center,graph)
        role = 'Coachwork' if name=='HoodPanel' else name
        mat = bpy.data.materials.get(role) or g.material(role,'FFFFFF',.13,.33,role)
        g.bsdf(mat).inputs["Coat Weight"].default_value = 0
        if name == 'Glass':
            g.bsdf(mat).inputs["Alpha"].default_value = .53
            mat.surface_render_method = "BLENDED"
        data.materials.append(mat)
        if name in ['Wheel','Caliper']:
            nodes = [(name+'_'+a+b, (s*.645,y,R)) for a,y in zip('FR',AXLES) for s,b in zip(SIDES,'LR')]
        else:
            nodes = [(name,center)]
        for label,pos in nodes:
            obj = g.link(label,data,"06  /  Game")
            obj.location = pos
            if len(nodes)>1 and pos[0]<0:
                obj.scale.x = -1
            obj.select_set(True)
            total += len(data.polygons)
    if total > (40000 if g.MOBILE else 110000):
        raise ValueError(f"Too many triangles: {total}")
    target = g.ROOT/'public/assets/models'/('player-macaron-mobile.glb' if g.MOBILE else 'player-macaron.glb')
    bpy.ops.export_scene.gltf(
        filepath=str(target), use_selection=True, export_format="GLB", export_yup=True,
        export_vertex_color="ACTIVE", export_texcoords=True, export_animations=False,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15, export_draco_normal_quantization=11,
        export_draco_color_quantization=8)
    print(f"Exported {target.name}, {total:,} triangles, {target.stat().st_size:,} bytes",flush=True)


lower()
canopy()
nose_and_tail()
cabin()
wheels()
if g.GAME:
    bake()
else:
    for role in ("Wheel","Caliper"):
        for obj in g.parts[role]:
            for s,y in [(-1,AXLES[0]),(-1,AXLES[1]),(1,AXLES[1])]:
                copy = obj.copy()
                obj.users_collection[0].objects.link(copy)
                copy.location = (s*.645,y,R)
                copy.scale.x = s
            obj.location = (.645,AXLES[0],R)
    out = g.ROOT/'output/Macaron'
    out.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'Macaron.blend'),compress=True)
