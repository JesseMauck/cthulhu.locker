"""Cycles illustrations for the pitch deck, rendered headless with Blender's Python module.

    python tools/blender/render_deck.py pier /path/to/twin.glb out.png     # carrier alongside a pier

The pier scene uses the ship exported from the app's twin (Export 3D (.glb)), so hull lines, deck
and island are the twin's. Hull numbers are removed. Everything else is generic and illustrative.
Environment: RES_X, RES_Y, SAMPLES, PCT (resolution percentage for quick previews), SUNROT.
Blender is Z-up; the twin's glTF (+Y up, +X bow, +Z starboard) imports as +X bow, -Y starboard.
"""
import math
import os
import random
import sys

import bpy  # must come before mathutils when bpy is used as a module
from mathutils import Vector

ARGS = [a for a in sys.argv[1:] if not a.endswith(".py")]
SCENE, SRC, OUT = (ARGS + ["pier", "-", "/tmp/out.png"])[:3]
RX, RY = int(os.environ.get("RES_X", 2580)), int(os.environ.get("RES_Y", 1710))
SAMPLES, PCT = int(os.environ.get("SAMPLES", 96)), int(os.environ.get("PCT", 100))
random.seed(78)


def srgb(h):
    h = h.lstrip("#")
    return tuple((v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for v in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"; s.cycles.device = "CPU"; s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True; s.cycles.max_bounces = 6; s.cycles.transparent_max_bounces = 8
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = RX, RY, PCT
    s.view_settings.view_transform = "AgX"; s.view_settings.look = "AgX - Medium High Contrast"
    return s


def mat(name, col, rough=.5, metal=0., emit=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(col), 1)
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if emit: b.inputs["Emission Color"].default_value = (*srgb(emit[0]), 1); b.inputs["Emission Strength"].default_value = emit[1]
    return m


def noisy(m, scale=6., amt=.25, bump=.15, rough_var=.2):
    """Grime: modulate base colour and roughness with noise, add a fine bump, so nothing reads as plastic."""
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord"); n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = 8
    nt.links.new(tc.outputs["Object"], n.inputs["Vector"])
    base = b.inputs["Base Color"].default_value[:]
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = amt
    mix.inputs["A"].default_value = base; nt.links.new(n.outputs["Color"], mix.inputs["B"]); nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    r = nt.nodes.new("ShaderNodeMapRange"); rv = b.inputs["Roughness"].default_value
    r.inputs["To Min"].default_value = max(0, rv - rough_var); r.inputs["To Max"].default_value = min(1, rv + rough_var)
    nt.links.new(n.outputs["Fac"], r.inputs["Value"]); nt.links.new(r.outputs["Result"], b.inputs["Roughness"])
    if bump:
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; n2 = nt.nodes.new("ShaderNodeTexNoise"); n2.inputs["Scale"].default_value = scale * 12
        nt.links.new(tc.outputs["Object"], n2.inputs["Vector"]); nt.links.new(n2.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def obj(name, mesh_op, m=None, **kw):
    mesh_op(**kw); o = bpy.context.active_object; o.name = name
    if m: o.data.materials.append(m)
    return o


def box(name, size, loc, m, rot=(0, 0, 0), bev=0.):
    o = obj(name, bpy.ops.mesh.primitive_cube_add, m, size=1, location=loc, rotation=rot); o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bev: b = o.modifiers.new("b", "BEVEL"); b.width = bev; b.segments = 2
    return o


def cyl(name, r, depth, loc, m, rot=(0, 0, 0), v=32, bev=0.):
    o = obj(name, bpy.ops.mesh.primitive_cylinder_add, m, radius=r, depth=depth, location=loc, rotation=rot, vertices=v)
    if bev: b = o.modifiers.new("b", "BEVEL"); b.width = bev; b.segments = 2; b.limit_method = "ANGLE"
    for p in o.data.polygons: p.use_smooth = True
    return o


def pipe(name, pts, r, m):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = r; cu.bevel_resolution = 6; cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p; bp.handle_left_type = bp.handle_right_type = "AUTO"
    o = bpy.data.objects.new(name, cu); bpy.context.scene.collection.objects.link(o); o.data.materials.append(m)
    return o


def camera(loc, target, lens=35, shift_x=0., shift_y=0.):
    c = bpy.data.cameras.new("cam"); c.lens = lens; c.shift_x = shift_x; c.shift_y = shift_y; c.clip_end = 6000
    o = bpy.data.objects.new("cam", c); bpy.context.scene.collection.objects.link(o)
    o.location = loc; o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = o; return o


def sky(sun_elev=10., sun_rot=200., strength=.35, dust=1.):
    s = bpy.context.scene; w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; nt = w.node_tree
    t = nt.nodes.new("ShaderNodeTexSky")
    for v in ("NISHITA", "MULTIPLE_SCATTERING"):
        try: t.sky_type = v
        except Exception: pass
    t.sun_elevation = math.radians(sun_elev); t.sun_rotation = math.radians(sun_rot)
    for k in ("dust_density", "aerosol_density"):
        if hasattr(t, k): setattr(t, k, dust)
    bg = nt.nodes["Background"]; nt.links.new(t.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = strength
    return t


def water(size=6000, z=0., col="#0d2a33"):
    m = mat("sea", col, .06); nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    b.inputs["IOR"].default_value = 1.33
    tc = nt.nodes.new("ShaderNodeTexCoord"); bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .35
    w1 = nt.nodes.new("ShaderNodeTexWave"); w1.inputs["Scale"].default_value = .02; w1.inputs["Distortion"].default_value = 6; w1.inputs["Detail"].default_value = 6
    n1 = nt.nodes.new("ShaderNodeTexNoise"); n1.inputs["Scale"].default_value = .25; n1.inputs["Detail"].default_value = 10
    add = nt.nodes.new("ShaderNodeMath"); add.operation = "ADD"
    nt.links.new(tc.outputs["Object"], w1.inputs["Vector"]); nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
    nt.links.new(w1.outputs["Fac"], add.inputs[0]); nt.links.new(n1.outputs["Fac"], add.inputs[1]); nt.links.new(add.outputs[0], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    return obj("sea", bpy.ops.mesh.primitive_plane_add, m, size=size, location=(0, 0, z))


# =========================================================================== carrier at a pier
def pier():
    s = reset()
    bpy.ops.import_scene.gltf(filepath=SRC)
    ship = [o for o in s.objects if o.type == "MESH"]
    for o in list(ship):  # hull numbers off: the deck decal and the island's number boards
        names = [m.name for m in o.data.materials if m]
        imgs = [n.image for m in o.data.materials if m and m.node_tree for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image]
        if "marking_hull_number" in names or any(i.size[0] == 256 and i.size[1] == 128 for i in imgs):
            bpy.data.objects.remove(o); ship.remove(o)
    for o in ship:  # the hull's boot-topping and anti-fouling live in vertex colours
        if o.data.color_attributes:
            for m in o.data.materials:
                nt = m.node_tree; b = nt.nodes.get("Principled BSDF")
                if not b: continue
                ca = nt.nodes.new("ShaderNodeVertexColor"); ca.layer_name = o.data.color_attributes[0].name
                src = b.inputs["Base Color"].links[0].from_socket if b.inputs["Base Color"].links else None
                mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs["Factor"].default_value = 1
                if src: nt.links.new(src, mx.inputs["A"])
                else: mx.inputs["A"].default_value = b.inputs["Base Color"].default_value[:]
                nt.links.new(ca.outputs["Color"], mx.inputs["B"]); nt.links.new(mx.outputs["Result"], b.inputs["Base Color"])
    sky(sun_elev=11, sun_rot=float(os.environ.get("SUNROT", 120)), strength=.3, dust=1.6)
    water()
    # pier along the starboard (island) side, top 3.2 m above water
    conc = noisy(mat("pier_concrete", "#8d8a84", .85), scale=.35, amt=.35, bump=.08)
    stain = noisy(mat("pier_stain", "#4d4b47", .7), scale=.6, amt=.4, bump=0)
    E = -47.0  # pier face, y
    box("pier", (520, 70, 9), (40, E - 35, -1.3), conc, bev=.15)
    fender = mat("fender", "#151617", .85)
    for x in range(-200, 280, 7): box("fender", (.5, .9, 5.5), (x, E + .45, .2), fender)
    box("curb", (520, .5, .35), (40, E - .5, 3.35), noisy(mat("curb", "#c9a227", .6), 1, .3, .05))
    for x in range(-150, 200, 6): box("tyre_track", (5.4, .22, .01), (x + random.random(), E - 9 - random.random() * 4, 3.21), stain)
    bol = noisy(mat("bollard", "#2a2d2f", .45, .6), 3, .3, .1)
    for x in (-130, -90, -50, -10, 30, 70, 110, 150):
        cyl("bollard", .35, .7, (x, E - 1.6, 3.55), bol, v=24, bev=.04); cyl("bollard_cap", .5, .12, (x, E - 1.6, 3.95), bol, v=24)
    rope = noisy(mat("rope", "#cdb991", .8), 40, .3, .2)
    for x, dx in ((-130, -12), (-90, 8), (110, -10), (150, 14)):
        a, b = Vector((x, E - 1.6, 3.9)), Vector((x + dx, E + 12, 17))
        mid = (a + b) / 2; mid.z -= 2.2
        pipe("mooring_line", [a, mid, b], .09, rope)
    lamp = mat("lamp", "#ffe2b0", .3, emit=("#ffd9a0", 30)); pole = mat("pole", "#5c6266", .5, .6)
    for x in (-160, -60, 40, 140):
        cyl("lamp_pole", .18, 14, (x, E - 58, 10), pole, v=12); box("lamp_head", (1.6, .7, .35), (x, E - 57.4, 17), lamp)
    crane_y = mat("crane", "#c9a227", .55, .3)
    for x in (-110, -40):
        for dx in (-5, 5):
            box("crane_leg", (1.2, 1.2, 34), (x + dx, E - 6, 19), crane_y); box("crane_leg", (1.2, 1.2, 34), (x + dx, E - 22, 19), crane_y)
        box("crane_beam", (12, 18, 2.4), (x, E - 14, 36), crane_y); box("crane_boom", (2, 46, 1.6), (x, E + 6, 38), crane_y, rot=(math.radians(-6), 0, 0))
    ld = bpy.data.lights.new("fill", "AREA"); ld.energy = 2.5e6; ld.size = 200; lo = bpy.data.objects.new("fill", ld); s.collection.objects.link(lo)
    lo.location = (300, -300, 160); lo.rotation_euler = (Vector((0, 0, 10)) - lo.location).to_track_quat("-Z", "Y").to_euler()
    camera((205, -98, 16), (10, -22, 20), lens=26, shift_x=.06, shift_y=.1)
    s.view_settings.exposure = -.6
    s.render.filepath = OUT; bpy.ops.render.render(write_still=True)


BUILD = {"pier": pier}
if __name__ == "__main__":
    BUILD[SCENE]()
