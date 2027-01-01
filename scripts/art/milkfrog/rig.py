"""Hand-keyed local poses. All rest axes match Blender world axes."""
from math import radians
import bpy
from mathutils import Vector
from .shape import point, UNIT


def skeleton():
    armature = bpy.data.armatures.new("Milk frog")
    rig = bpy.data.objects.new("MilkFrogRig", armature)
    bpy.context.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    rig.select_set(True)
    rig.show_in_front = True
    armature.display_type = 'STICK'
    bpy.ops.object.mode_set(mode='EDIT')

    def bone(name, parent, center, length=35):
        b = armature.edit_bones.new(name)
        b.head = point(center)
        b.tail = b.head + Vector((0, length*UNIT, 0))
        if parent:
            b.parent = armature.edit_bones[parent]

    bone("Pelvis", None, (0, 0, 500), 80)
    bone("Chest", "Pelvis", (0, 0, 374), 80)
    bone("Head", "Chest", (0, 0, 189), 50)
    bone("Smile", "Head", (0, 70, 87), 12)
    bone("Jaw", "Head", (0, 80, 123), 12)
    for s, suffix in [(-1, "_R"), (1, "_L")]:
        bone("Eye"+suffix, "Head", (37*s, 76, 87), 12)
        bone("Arm"+suffix, "Chest", (98*s, 4, 242), 58)
        bone("Forearm"+suffix, "Arm"+suffix, (142*s, 89, 337), 50)
        bone("Palm"+suffix, "Forearm"+suffix, (86*s, 164, 390), 32)
        bone("Fingers"+suffix, "Palm"+suffix, (68*s, 178, 396), 12)
        bone("Thumb"+suffix, "Palm"+suffix, (74*s, 170, 371), 12)
        bone("Leg"+suffix, "Pelvis", (74*s, -3, 521), 48)
        bone("Foot"+suffix, "Leg"+suffix, (72*s, -17, 703))
    bpy.ops.object.mode_set(mode='OBJECT')
    return rig


def animations(rig):
    rig.animation_data_create()
    bones = rig.pose.bones

    def key(name, frame, x=0, y=0, z=0, shift=(0, 0, 0), scale=(1, 1, 1)):
        b = bones[name]
        b.rotation_mode = 'XYZ'
        b.rotation_euler = [radians(a) for a in (x, y, z)]
        b.location = Vector(shift)*UNIT
        b.scale = scale
        for path in ('rotation_euler', 'location', 'scale'):
            b.keyframe_insert(data_path=path, frame=frame, group=name)

    def start(name):
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        rig.animation_data.action = action
        for b in bones:
            # Scrubbing from Laugh to Board must also restore the eyelids,
            # cheeks and jaw when the editor keeps unkeyed properties.
            key(b.name, 0)

    start("Idle")
    for frame, breath, glance in [(0, 0, 0), (25, 1, -1), (46, 0, -.7), (69, .84, 1), (96, 0, 0)]:
        key("Chest", frame, -1.4*breath, .7*glance, 1.5*glance, scale=(1, 1, 1+.016*breath))
        key("Head", frame, -3*breath, 3*glance, 10*glance)
        for side in ("_L", "_R"):
            key("Arm"+side, frame, 2*breath)
    for frame, blink in [(0, 1), (39, 1), (41, .06), (43, 1), (96, 1)]:
        for side in ("_L", "_R"):
            key("Eye"+side, frame, scale=(1, 1, blink))

    # Two short steps, settle on the heels and lift the chin.
    start("Step")
    for frame, stride, lift, lean in [(0, 0, 0, 0), (4, -1, 12, 1), (8, 0, 0, .6),
                                      (12, 1, 13, -1), (16, 0, 0, -.5), (21, 0, 0, 0)]:
        key("Pelvis", frame, 0, 2*lean, -4*stride, shift=(8*lean, 0, lift))
        key("Head", frame, 6*abs(stride), -3*lean, -8*stride)
        for s, side in [(-1, "_R"), (1, "_L")]:
            key("Leg"+side, frame, s*stride*18, shift=(0, 0, max(0, s*stride)*26-lift))
            key("Foot"+side, frame, -s*stride*16)
            key("Arm"+side, frame, -s*stride*11, 0, s*abs(stride)*6)

    # Exit the seat, tuck both feet over the sill and absorb the landing.
    # The viewer moves the root from the seat to the floor for each chassis.
    start("Exit")
    for frame, crouch, tuck, reach, spread, look in [
        (0, 0, 1, 0, 0, 0), (4, .12, 1, 1, 0, 1), (9, .66, .6, .86, 0, .5),
        (12, 1, .24, .23, .08, .22), (15, -.42, .18, 0, .52, -.2),
        (18, -.24, .26, 0, 1, -.42), (22, 0, 0, 0, .66, -.25),
        (24, 1.14, 0, 0, .34, -.12), (29, -.14, 0, 0, .07, .56),
        (33, .04, 0, 0, 0, .32), (36, 0, 0, 0, 0, 0),
    ]:
        key("Pelvis", frame, shift=(0, 0, -36*crouch))
        key("Chest", frame, 11*crouch, 3*reach, 7*reach, scale=(1, 1, 1-.04*crouch))
        key("Head", frame, -6*crouch+6*spread, 5*look, 22*look)
        for s, side in [(-1, "_R"), (1, "_L")]:
            push = reach if s == 1 else 0
            key("Arm"+side, frame, -24*push-10*tuck-7*spread,
                -s*(20*spread+9*push), s*(26*spread+31*push))
            key("Forearm"+side, frame, -12*push, 0, s*(8*spread+12*push))
            key("Palm"+side, frame, 21*push, s*7*spread, -s*13*push)
            key("Leg"+side, frame, -48*tuck+s*12*spread,
                -s*6*spread, 0, shift=(0, 0, 36*crouch))
            key("Foot"+side, frame, 34*tuck-s*8*spread)

    # Turn to the door, dip, push off, then lead with the inside leg and
    # pull the second leg off the sill. The garage drives the root trajectory.
    start("Board")
    for frame, dip, turn, reach, inside, outside in [
        (0, 0, 0, 0, 0, 0), (5, .2, .85, .32, 0, 0), (9, 1, 1, .82, .1, 0),
        (12, -.23, 1, 1, .53, -.12), (16, .08, .98, 1, .94, .25),
        (20, .53, .64, .96, 1, .66), (24, .91, .34, .9, 1, .92),
        (29, .16, .1, .7, 1, 1), (33, -.08, 0, .4, 1, 1), (36, 0, 0, 0, 1, 1),
    ]:
        key("Pelvis", frame, shift=(0, 0, -35*dip))
        key("Chest", frame, 15*dip, 4*turn, -6*reach, scale=(1, 1, 1-.05*dip))
        key("Head", frame, -10*dip-6*reach, -3*turn, -19*turn)
        for s, side in [(-1, "_R"), (1, "_L")]:
            tuck = inside if s == 1 else outside
            grip = reach if s == 1 else .4*reach
            key("Arm"+side, frame, -34*grip-10*tuck, -s*12*turn, s*18*turn)
            key("Forearm"+side, frame, -12*grip, 0, s*8*turn)
            key("Palm"+side, frame, 15*grip, 0, -s*9*turn)
            key("Leg"+side, frame, -48*tuck, -s*7*turn, shift=(0, 0, 35*dip))
            key("Foot"+side, frame, 34*tuck)

    # Pose ramp sampled in sync with the two, four and full laugh recordings.
    # The feet stay planted while the hips sit back and both palms hug the bib.
    start("Laugh")
    for frame, smile, bend, dip, hug, jaw in [
        (0, 0, 0, 0, 0, 1), (3, 1, -3, .05, .22, .56), (7, 1, -7, -.11, .38, .72),
        (12, 1, -10, -.22, .65, .88), (16, 1, 10, .21, .87, .72),
        (20, 1, 30, .65, 1, .88), (24, 1, 42, 1, 1.12, 1),
    ]:
        key("Pelvis", frame, shift=(0, 29*dip, -36*dip))
        key("Chest", frame, bend, scale=(1+.054*dip, 1+.035*dip, 1-.079*dip))
        key("Head", frame, -6*smile-.44*bend)
        key("Smile", frame, shift=(0, -32*smile, 0))
        key("Jaw", frame, shift=(0, -32*smile, 0), scale=(1, 1, jaw))
        for s, side in [(-1, "_R"), (1, "_L")]:
            key("Eye"+side, frame, shift=(0, 23*smile, 0), scale=(1, 1, 1-.92*smile))
            key("Leg"+side, frame, shift=(0, -29*dip, 36*dip))
            key("Arm"+side, frame, -6*hug, -s*4*hug, s*4*hug)
            key("Forearm"+side, frame, -4*hug-49*dip, 0, -s*7*hug)
            key("Palm"+side, frame, 7*dip, 0, -s*10*hug)
            key("Fingers"+side, frame, 0, 0, 12*s*hug)

    # Reach past the belly, close the three fingers and oppose the thumb.
    for name, strokes in [
        ("Spray", [(0, 0, 0), (8, 1, -.5), (16, 1, 1), (25, 1, -1), (35, 1, .8), (42, 1, 0), (51, 0, 0)]),
        ("Wrench", [(0, 0, 0), (9, 1, -1), (14, 1, 1), (22, 1, -1), (27, 1, 1),
                    (35, 1, -1), (40, 1, 1), (48, 1, -1), (53, 1, 1), (62, 0, 0)]),
        ("Wash", [(0, 0, 0), (10, 1, 0), (22, 1, 1), (37, 1, -1), (51, 1, 1),
                  (64, 1, -.85), (74, 0, 0)]),
    ]:
        start(name)
        for frame, reach, swing in strokes:
            wrench = name == "Wrench"
            wash = name == "Wash"
            key("Chest", frame, (9 if wrench else 3)*reach+3*swing, -2*swing, -6*reach)
            key("Head", frame, 5*reach+4*swing, 5*swing, -5*reach)
            key("Arm_L", frame, -30*reach+(10 if wrench else 6)*swing, 5*reach, 4*reach+7*swing)
            key("Forearm_L", frame, -11*reach+6*swing, 0, 18*reach+7*swing)
            key("Palm_L", frame, 36*reach-9*swing, -6*reach, -13*reach)
            key("Fingers_L", frame, 0, 0, 54*reach)
            key("Thumb_L", frame, 0, -12*reach, -31*reach)
            key("Arm_R", frame, (-21 if wash else 6)*reach+3*swing, 0, -8*reach)
            key("Forearm_R", frame, (-10 if wash else 5)*reach, 0, (22 if wash else -8)*reach)
    rig.animation_data.action = None
    for b in bones:
        b.location = b.rotation_euler = (0, 0, 0)
        b.scale = (1, 1, 1)
    bpy.context.view_layer.update()
