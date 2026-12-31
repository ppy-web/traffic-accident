"""Seamless product studio and a second, fully procedural daylight setup."""
from math import sin, cos, pi
from mathutils import Vector
import bpy
from . import geometry as g
from .geometry import sc, bsdf, colour, material, sequence, link


def node(tree, kind, x, y):
    n = tree.nodes.new(kind)
    n.location = (x,y)
    return n


def gradient(tree, source, stops, x, y):
    ramp = node(tree,"ShaderNodeValToRGB",x,y)
    col = ramp.color_ramp
    col.interpolation = "EASE"
    col.elements.remove(col.elements[1])
    for i,(pos,c) in enumerate(stops):
        e = col.elements[0] if not i else col.elements.new(pos)
        e.color, e.position = colour(c), pos
    tree.links.new(source,ramp.inputs[0])
    return ramp.outputs[0]


def enamel(mat):
    """Dark face tint, blue flop and microscopic changes in coat roughness."""
    tree=mat.node_tree
    shade=bsdf(mat)
    fres = node(tree,"ShaderNodeLayerWeight",-860,440)
    fres.inputs[0].default_value=.61
    tint = gradient(tree,fres.outputs["Facing"],
                    [(0.,"0557B9"),(.42,"066ED7"),(.78,"018FE6"),(1,"36AAEF")],-530,455)
    tree.links.new(tint,shade.inputs["Base Color"])
    coords=node(tree,"ShaderNodeNewGeometry",-1080,100)
    grain=node(tree,"ShaderNodeTexNoise",-820,100)
    grain.inputs["Scale"].default_value=1240
    grain.inputs["Detail"].default_value=2
    grain.inputs["Roughness"].default_value=.43
    tree.links.new(coords.outputs["Position"],grain.inputs["Vector"])
    rough=node(tree,"ShaderNodeMapRange",-442,55)
    rough.inputs[3].default_value=.211
    rough.inputs[4].default_value=.304
    tree.links.new(grain.outputs[0],rough.inputs[0])
    tree.links.new(rough.outputs[0],shade.inputs["Roughness"])
    shade.inputs["Coat Weight"].default_value=.52
    shade.inputs["Specular IOR Level"].default_value=.36
    shade.inputs["Coat Roughness"].default_value=.098


def cyclorama():
    g.group = "09  /  Lighting studio"
    scene_floor=material("Seamless  /  dove grey","B3C0CB",.05,.51)
    rings = []
    profile = [(.001,-.0012),(5,-.0012),(12,-.0012)]
    profile += [(13+4*sin(a),4-4*cos(a)-.0012) for a in sequence(0,pi/2,22)]
    profile += [(17,8),(17,22)]
    for r,z in profile:
        rings.append([(r*cos(t),r*sin(t),z) for t in sequence(0,pi*2,144)[:-1]])
    floor = g.join_rings("Studio cyclorama",scene_floor,rings,True)
    g.parts[g.roles[scene_floor]].remove(floor)
    floor.hide_select = True
    floor.hide_set(True)
    # A gentle grey gradient keeps the silhouette legible above the horizon.
    tree = scene_floor.node_tree
    coord=node(tree,"ShaderNodeNewGeometry",-1010,460)
    sep=node(tree,"ShaderNodeSeparateXYZ",-810,460)
    tree.links.new(coord.outputs["Position"],sep.inputs[0])
    z=node(tree,"ShaderNodeMapRange",-645,450)
    z.inputs[1].default_value=.06
    z.inputs[2].default_value=8.5
    tree.links.new(sep.outputs[2],z.inputs[0])
    color=gradient(tree,z.outputs[0],[(0.,"C5CDD5"),(.33,"8995A3"),(1.,"37475B")],-417,440)
    shader=bsdf(scene_floor)
    tree.links.new(color,shader.inputs["Base Color"])
    tree.links.new(color,shader.inputs["Emission Color"])
    shader.inputs["Emission Strength"].default_value=.083
    return floor


def panel(name,pos,target,width,height,energy,tint):
    """A graduated reflection, hidden from camera, diffuse and shadow rays."""
    geo=bpy.data.meshes.new(name)
    obj=link(name,geo,'09  /  Lighting studio')
    obj.location=pos
    obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('Z','Y').to_euler()
    geo.from_pydata([(-width/2,-height/2,0),(width/2,-height/2,0),(width/2,height/2,0),(-width/2,height/2,0)],[],[(0,1,2,3)])
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    mat.cycles.emission_sampling='NONE'
    tr=mat.node_tree
    tr.nodes.clear()
    u=node(tr,'ShaderNodeTexCoord',-900,0)
    d=node(tr,'ShaderNodeVectorMath',-650,0)
    d.operation='DISTANCE'
    d.inputs[1].default_value=(.5,.5,0)
    tr.links.new(u.outputs['Generated'],d.inputs[0])
    r=node(tr,'ShaderNodeValToRGB',-455,0)
    ramp=r.color_ramp
    ramp.interpolation='EASE'
    ramp.elements[0].position=.043
    ramp.elements[0].color=(*tint,1)
    ramp.elements[1].position=.495
    ramp.elements[1].color=(.023,.029,.037,1)
    tr.links.new(d.outputs['Value'],r.inputs[0])
    em=node(tr,'ShaderNodeEmission',-140,0)
    em.inputs[1].default_value=energy
    tr.links.new(r.outputs[0],em.inputs[0])
    out=node(tr,'ShaderNodeOutputMaterial',65,0)
    tr.links.new(em.outputs[0],out.inputs[0])
    geo.materials.append(mat)
    obj.visible_camera=obj.visible_shadow=obj.visible_diffuse=obj.visible_transmission=False
    obj.hide_set(True)
    return obj


def stage(aim):
    sc.world=bpy.data.worlds.new("Studio dome")
    sc.world.use_nodes=True
    bg=next(n for n in sc.world.node_tree.nodes if n.type=="BACKGROUND")
    bg.inputs[0].default_value=(.60,.66,.77,1)
    bg.inputs[1].default_value=.28
    for name,pos,target,power,width,height,tint in [
            ("Key",(-2.8,1.5,5.5),(0,0,.65),366,4.8,2.5,"ECF5FF"),
            ("Softbox  /  right rim",(3.8,-2.4,3.66),(0,0,.87),530,6.5,1.52,"E6F0FF"),
            ("Strip  /  edge",(-.3,-5.44,2.95),(0,-1.28,1.02),165,4.8,1.4,"FFF4EA"),
            ("Grazing  /  front",(2.5,5.32,2.67),(0,1.92,.7),223,4.3,1.25,"FFFAF1"),
            ("Side wash",(-5,-.82,2.3),(0,-.1,1.01),113,5.2,1.64,"E9F6FF"),
            ("Long rim",(1.27,1.12,4.13),(0,.82,.58),178,4.8,.48,"FAFDFF")]:
        lamp=link(name,bpy.data.lights.new(name,"AREA"))
        lamp.data.energy=power
        lamp.data.shape="RECTANGLE"
        lamp.data.color=colour(tint)[:3]
        lamp.data.size,lamp.data.size_y=width,height
        lamp.visible_glossy=name in ("Grazing  /  front","Side wash","Strip  /  edge")
        aim(lamp,pos,target)
    panel("Scrim  /  right shoulder",(3.83,-2.63,3.17),(0,1.35,.94),8.9,4.71,5.2,(.85,.925,1.))
    panel("Scrim  /  high diffused",(-3.91,2.33,4.41),(0,-1.15,.94),7.85,4.46,3.72,(.91,.954,1.))
    panel("Scrim  /  crown",(3.5,.75,5.18),(0,1.1,.91),7.55,2.4,4.31,(1.,.956,.897))
    return cyclorama()


def material_noise(mat,scale,strength,distance,stretch,contrast,stops=(.25,.77)):
    tree=mat.node_tree
    shade=bsdf(mat)
    geo=node(tree,"ShaderNodeTexCoord",-1180,150)
    mul=node(tree,"ShaderNodeVectorMath",-958,150)
    mul.operation="MULTIPLY"
    mul.inputs[1].default_value=stretch
    tree.links.new(geo.outputs["Object"],mul.inputs[0])
    noise=node(tree,"ShaderNodeTexNoise",-762,150)
    noise.inputs["Scale"].default_value=scale
    noise.inputs["Detail"].default_value=4.8
    noise.inputs["Roughness"].default_value=.59
    tree.links.new(mul.outputs[0],noise.inputs["Vector"])
    bump=node(tree,"ShaderNodeBump",-289,24)
    bump.inputs["Strength"].default_value=strength
    bump.inputs["Distance"].default_value=distance
    tree.links.new(noise.outputs[0],bump.inputs["Height"])
    tree.links.new(bump.outputs["Normal"],shade.inputs["Normal"])
    a,b=contrast
    c=gradient(tree,noise.outputs[0],[(stops[0],a),(stops[1],b)],-475,400)
    tree.links.new(c,shade.inputs["Base Color"])
    return geo.outputs["Object"],c


def coast(aim):
    """The same objects and animation lit from a blue sky over a stone quay."""
    from .waterfront import headlands
    out=bpy.data.scenes.new("SU7 Max  /  Daylight")
    for group in g.groups.values():
        if not group.name.startswith(("09 ","10 ")):
            out.collection.children.link(group)
    out.world=bpy.data.worlds.new("Coastal sky")
    out.world.use_nodes=True
    tree=out.world.node_tree
    bg=next(n for n in tree.nodes if n.type=="BACKGROUND")
    coord=node(tree,"ShaderNodeTexCoord",-1000,140)
    xyz=node(tree,"ShaderNodeSeparateXYZ",-770,140)
    tree.links.new(coord.outputs["Generated"],xyz.inputs[0])
    factor=node(tree,"ShaderNodeMapRange",-599,140)
    factor.inputs[1].default_value=.16
    factor.inputs[2].default_value=.008
    tree.links.new(xyz.outputs[2],factor.inputs[0])
    col=gradient(tree,factor.outputs[0],[(0,"2A6FBC"),(.335,"529BEB"),(.835,"B3E3FB"),(1,"FEFFFF")],-354,140)
    ramp=col.node.color_ramp
    ramp.interpolation="B_SPLINE"
    for e,rgb in zip(ramp.elements,[(.023,.159,.47),(.081,.401,1.1),(.472,.89,1.35),(1.5,1.6,1.64)]):
        e.color=(*rgb,1)
    tree.links.new(col,bg.inputs[0])
    bg.inputs[1].default_value=1.23
    env=bpy.data.collections.new("11  /  Waterfront")
    out.collection.children.link(env)

    def add(name,data):
        ob=bpy.data.objects.new(name,data)
        env.objects.link(ob)
        return ob

    def rectangle(name,a,b,r,z,m):
        geo=bpy.data.meshes.new(name)
        ob=add(name,geo)
        geo.from_pydata([(a,-r,z),(b,-r,z),(b,r,z),(a,r,z)],[],[(0,1,2,3)])
        geo.materials.append(m)
        ob.rotation_euler.z=-.697
        ob.hide_select=True
        return ob

    stone=material("Sunlit limestone","DDD9D3",.0,.83)
    material_noise(stone,8.24,.39,.017,(1,1,1),("9D968D","F6F2E5"))
    water=material("Sea  /  wind ripples","1460A0",.01,.586)
    shade=bsdf(water)
    shade.inputs["Specular IOR Level"].default_value=.012
    shade.inputs["Coat Weight"].default_value=0
    shade.inputs["IOR"].default_value=1.06
    source,base=material_noise(water,1.36,.47,.061,(3.87,1.5,1),("082454","2C629D"),(.373,.636))
    tree=water.node_tree
    sep=node(tree,"ShaderNodeSeparateXYZ",-865,-295)
    tree.links.new(source,sep.inputs[0])
    distance=node(tree,"ShaderNodeMapRange",-578,-264)
    distance.inputs[1].default_value=20
    distance.inputs[2].default_value=212
    distance.inputs[4].default_value=.79
    tree.links.new(sep.outputs[0],distance.inputs[0])
    sea=node(tree,"ShaderNodeMixRGB",-161,473)
    tree.links.new(distance.outputs[0],sea.inputs[0])
    tree.links.new(base,sea.inputs[1])
    sea.inputs[2].default_value=(.034,.099,.213,1)
    tree.links.new(sea.outputs[0],shade.inputs["Base Color"])
    rectangle("Blue water",-2000,2000,2000,-1.6,water)
    rectangle("Promenade",-33,8.35,48,-.001,stone)
    headlands(env)

    sun=add("Afternoon sun",bpy.data.lights.new("Directional","SUN"))
    sun.data.energy=8.95
    sun.data.angle=.028
    sun.data.color=colour("FFF1DA")[:3]
    aim(sun,(4.87,5.69,5.62),(0,0,0))
    for key,power,pos,target,a,b,color,glossy in [
            ("bounce",246,(-4.4,2.3,3.8),(0,0,.73),7.9,4.3,(.97,.982,1),False),
            ("haze",330,(3,-3.89,3.83),(0,.62,.95),5.5,.69,(.83,.94,1),False),
            ("port",48,(-5.4,-2.3,1.95),(0,0,.93),6.35,1.65,(1,.98,.95),True),
            ("cliff",242,(2.82,-.58,6.11),(0,.1,.85),8.35,5.13,(.94,.96,1),False),
            ("glint",201,(4.25,-4.83,2.12),(0,.45,.78),5.56,.5,(.876,.94,1.),True),
            ("left horizon",96,(-2.54,-5.85,2.37),(0,-.88,.637),5.26,.62,(.98,.97,.94),True)]:
        ob=add("Quay  /  "+key,bpy.data.lights.new(key,"AREA"))
        aim(ob,pos,target)
        ob.data.energy,ob.data.color=power,color
        ob.data.shape="RECTANGLE"
        ob.data.size,ob.data.size_y=a,b
        ob.visible_glossy=glossy
    cam=add("Shoreline",bpy.data.cameras.new("Shoreline"))
    cam.data.lens=67.2
    cam.data.clip_end=1900
    cam.data.dof.use_dof=True
    cam.data.dof.focus_distance=10.615
    cam.data.dof.aperture_fstop=7.2
    aim(cam,(-8.32,7.84,1.265),(0,.19,.831))
    out.camera=cam
    out.frame_start, out.frame_end=1,94
    out.frame_set(32)
    return out
