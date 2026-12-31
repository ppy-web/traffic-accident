"""Coastal backdrop for the optional daylight camera. Dimensions are metres."""
from math import exp
import bpy
from mathutils import Vector
from mathutils.noise import fractal


def headlands(env):
    """Two layers in aerial perspective, outside the quay camera's focal plane."""
    forward = Vector((8.61,-7.11,0)).normalized()
    right = Vector((forward.y,-forward.x,0))
    origin = Vector((-8.61,7.28,0))
    # Heights and lateral positions are fractions of distance to the camera.
    for name, distance, tint, haze, peaks in [
            ("Headland  /  west", 610, (.125,.194,.24,1), (.167,.326,.491,1),
             [(-.344,.023,.117),(-.217,.009,.053),(-.133,.002,.019)]),
            ("Headland  /  east", 405, (.097,.149,.216,1), (.092,.222,.358,1),
             [(.329,.032,.107),(.228,.019,.051),(.171,.007,.031),(.122,.003,.021)])]:
        data = bpy.data.meshes.new(name)
        ob = bpy.data.objects.new(name,data)
        env.objects.link(ob)
        ob.hide_select = True
        ob.scale.z = .42
        ob.location.z = -1.34
        ob.location.x = -71 if 'east' in name else 54
        cols,rows = 274,20
        vs, faces = [], []
        for i in range(cols+1):
            x = (i/cols-.5)*.78
            y = sum(k*exp(-((x-x0)/radius)**2) for x0,k,radius in peaks)
            for j in range(rows+1):
                t = j/rows
                h = y*t**.74
                # Smaller foothills undercut the ridge along the waterline.
                p = Vector((x*21, 1.1*t, distance*.125))
                n = fractal(p, .81,2.1,6)
                h = h*(1+.156*n)+min(1,y*118)*.0021*fractal(p*5,.72,1.9,4)
                depth = distance*(.935+.065*t+.012*n)
                point = origin+depth*forward+x*distance*right
                point.z = distance*h-2.26-.54*(j==0)
                vs.append(point)
                if i and j:
                    a = i*(rows+1)+j
                    faces.append((a-rows-2,a-1,a,a-rows-1))
        data.from_pydata(vs,[],faces)
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        shader = next(n for n in mat.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
        shader.inputs['Base Color'].default_value = tint
        shader.inputs['Roughness'].default_value = .94
        shader.inputs['Emission Color'].default_value = haze
        shader.inputs['Emission Strength'].default_value = 1.
        data.materials.append(mat)
        ob.visible_shadow = False
