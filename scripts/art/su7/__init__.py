"""Xiaomi SU7 Blender authoring modules."""


def view_pose(name):
    """Use identical aero positions for study proofs and final renders."""
    camera, _, pose = name.rpartition("-")
    frames = {"down":1,"p1":16,"p2":32,"p3":60,"brake":60}
    if pose in frames and camera:
        return camera,frames[pose]
    return name,60 if name in ("wing","wing-back","links") else 32
