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


def water(size=6000, z=0., col="#0a2028"):
    m = mat("sea", col, .06); nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    b.inputs["IOR"].default_value = 1.33
    tc = nt.nodes.new("ShaderNodeTexCoord"); bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .6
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
    sky(sun_elev=float(os.environ.get("SUNEL", 6)), sun_rot=float(os.environ.get("SUNROT", 60)), strength=.25, dust=3)
    water()
    # pier along the starboard (island) side, top 3.2 m above water
    conc = noisy(mat("pier_concrete", "#8d8a84", .85), scale=.35, amt=.35, bump=.08)
    stain = noisy(mat("pier_stain", "#4d4b47", .7), scale=.6, amt=.4, bump=0)
    E = -47.0  # pier face, y
    nt = conc.node_tree; br = nt.nodes.new("ShaderNodeTexBrick"); br.offset = 0; br.inputs["Scale"].default_value = .12; br.inputs["Mortar Size"].default_value = .012
    br.inputs["Color1"].default_value = (1, 1, 1, 1); br.inputs["Color2"].default_value = (.93, .93, .92, 1); br.inputs["Mortar"].default_value = (.35, .35, .35, 1)
    tcn = nt.nodes.new("ShaderNodeTexCoord"); nt.links.new(tcn.outputs["Object"], br.inputs["Vector"])
    mul = nt.nodes.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs["Factor"].default_value = 1
    bsdf = nt.nodes["Principled BSDF"]; prev = bsdf.inputs["Base Color"].links[0].from_socket
    nt.links.new(prev, mul.inputs["A"]); nt.links.new(br.outputs["Color"], mul.inputs["B"]); nt.links.new(mul.outputs["Result"], bsdf.inputs["Base Color"])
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
    cx, cy, cz, lens = (float(v) for v in os.environ.get("CAM", "300,-135,28,32").split(","))
    tx, ty, tz = (float(v) for v in os.environ.get("TGT", "-10,-15,30").split(","))
    camera((cx, cy, cz), (tx, ty, tz), lens=lens, shift_x=float(os.environ.get("SX", -.08)), shift_y=float(os.environ.get("SY", 0)))
    s.view_settings.exposure = float(os.environ.get("EXPO", -.3))
    s.render.filepath = OUT; bpy.ops.render.render(write_still=True)


# =========================================================================== uncrewed vessel cooling cutaway
def usv_hull(L=26., B=6.2, D=4.2):
    """Generic planing/semi-displacement hull: lofted sections, fine entry, transom stern. Origin at the keel aft."""
    import bmesh
    bm = bmesh.new(); rings = []; n = 14
    for i in range(29):
        t = i / 28; x = t * L
        bow = max(0., (t - .62) / .38)                       # 0 aft of 62 %, 1 at the stem
        hb = B / 2 * (1 - bow ** 1.6 * .97)                  # half-beam at deck
        keel = .0 + bow ** 2 * 1.9                           # keel rises toward the bow
        sheer = D + bow * .9
        pts = []
        for j in range(n + 1):  # from keel centre, up the port side to the deck edge
            a = j / n
            y = hb * (math.sin(a * math.pi / 2) ** (.55 + bow * .8))
            z = keel + (sheer - keel) * a ** 1.35
            pts.append((x, y, z))
        ring = [bm.verts.new(p) for p in pts] + [bm.verts.new((p[0], -p[1], p[2])) for p in reversed(pts[1:-1])]
        rings.append(ring)
    m = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(m - 1): bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    bm.faces.new(list(reversed(rings[0][:]))) if False else None
    # transom and deck caps
    bmesh.ops.contextual_create(bm, geom=rings[0]); 
    deck = [r[n] for r in rings] + [r[m - 1] for r in reversed(rings)]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("usv_hull"); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("usv_hull", me); bpy.context.scene.collection.objects.link(o)
    sol = o.modifiers.new("shell", "SOLIDIFY"); sol.thickness = .06; sol.offset = -1
    for f in o.data.polygons: f.use_smooth = True
    return o


def usv():
    s = reset()
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True
    wn = w.node_tree; bg = wn.nodes["Background"]; bg.inputs[1].default_value = .7
    gtc = wn.nodes.new("ShaderNodeTexCoord"); gsp = wn.nodes.new("ShaderNodeSeparateXYZ"); wn.links.new(gtc.outputs["Window"], gsp.inputs[0])
    gr = wn.nodes.new("ShaderNodeValToRGB"); gr.color_ramp.elements[0].color = (*srgb("#02070b"), 1); gr.color_ramp.elements[1].color = (*srgb("#0b2a40"), 1)
    wn.links.new(gsp.outputs["Y"], gr.inputs["Fac"]); wn.links.new(gr.outputs["Color"], bg.inputs[0])
    lp = wn.nodes.new("ShaderNodeLightPath"); mx = wn.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.inputs["A"].default_value = (*srgb("#1a2a36"), 1)
    wn.links.new(lp.outputs["Is Camera Ray"], mx.inputs["Factor"]); wn.links.new(gr.outputs["Color"], mx.inputs["B"]); wn.links.new(mx.outputs["Result"], bg.inputs[0])
    hullm = noisy(mat("usv_hull_paint", "#7d888c", .55, .15), 2.5, .3, .08)
    nt = hullm.node_tree; bsdf = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sep.inputs[0])
    band = nt.nodes.new("ShaderNodeMapRange"); band.inputs["From Min"].default_value = 1.05; band.inputs["From Max"].default_value = 1.1
    nt.links.new(sep.outputs["Z"], band.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.inputs["A"].default_value = (*srgb("#2a2e30"), 1)
    prev = bsdf.inputs["Base Color"].links[0].from_socket; nt.links.new(prev, mix.inputs["B"]); nt.links.new(band.outputs["Result"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    br = nt.nodes.new("ShaderNodeTexBrick"); br.offset = 0; br.inputs["Scale"].default_value = .9; br.inputs["Mortar Size"].default_value = .006
    nt.links.new(tc.outputs["Object"], br.inputs["Vector"])
    bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .25; bp.invert = True
    nt.links.new(br.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])
    inner = noisy(mat("usv_inner", "#5d686d", .6, .2), 3, .3, .05)
    floorm = noisy(mat("usv_floor", "#3a4246", .7, .4), 4, .3, .1)
    L, B, D = 26., 6.2, 4.2
    hull = usv_hull(L, B, D); hull.data.materials.append(hullm)
    # cut the engine room open on the port side (camera side): a box removed from x 3..13
    cut = box("cut", (10.4, 4, 3.6), (8.2, 2.2, 2.45), None); cut.display_type = "WIRE"
    bo = hull.modifiers.new("cutaway", "BOOLEAN"); bo.object = cut; bo.operation = "DIFFERENCE"; bo.solver = "EXACT"
    cut.hide_render = True
    # engine room: floor plates, frames, bulkheads with the cut edges painted safety red
    box("er_floor", (10.2, 5.2, .08), (8.2, 0, .55), floorm)
    for x in (3.1, 13.3): box("bulkhead", (.08, 5.6, 3.9), (x, -.2, 2.4), inner)
    for x in [3.1 + k * 1.02 for k in range(1, 10)]: box("frame", (.12, .1, 3.2), (x, -2.85, 2.1), inner)
    cutedge = mat("cut_edge", "#b8321f", .5)
    box("cut_edge_top", (10.4, .12, .12), (8.2, 2.9, 4.22), cutedge); box("cut_edge_bot", (10.4, .12, .12), (8.2, 2.6, .7), cutedge)
    # superstructure and mast, generic
    box("deckhouse", (6, 4.2, 2.2), (17.5, 0, 5.3), hullm, bev=.12); box("wheelhouse", (3.4, 3.6, 1.5), (18, 0, 7.1), hullm, bev=.1)
    cyl("mast", .09, 4, (18.6, 0, 9.8), hullm, v=12); box("yard", (.12, 2.4, .12), (18.6, 0, 10.8), hullm)
    for x in (4, 9): box("deck_box", (3.6, 2.6, 1.0), (x, -.6, 4.75), hullm, bev=.08)
    # machinery: engine, gearbox, shaft
    engm = noisy(mat("engine", "#3f8f6d", .45, .3), 6, .25, .08); dark = noisy(mat("gearbox", "#1d2225", .5, .5), 5, .2, .05)
    steel = noisy(mat("steel", "#a9b1b5", .3, .9), 8, .15, .03)
    box("engine_block", (3.6, 1.5, 1.4), (8.6, 0, 1.6), engm, bev=.06); box("engine_sump", (3.2, 1.2, .5), (8.6, 0, .85), dark, bev=.04)
    for k in range(6): box("cyl_head", (.5, 1.1, .32), (7.2 + k * .56, 0, 2.48), engm, bev=.04); cyl("injector", .05, .3, (7.2 + k * .56, .3, 2.75), steel, v=8)
    box("gearbox", (1.1, 1.2, 1.2), (5.9, 0, 1.4), dark, bev=.05); cyl("shaft", .1, 6, (2.4, 0, 1.0), steel, rot=(0, math.pi / 2, 0), v=16)
    cyl("flywheel", .62, .25, (6.6, 0, 1.55), steel, rot=(0, math.pi / 2, 0), v=40, bev=.02)
    # cooling: sea chest -> strainer (yellow) -> raw-water pump -> heat exchanger -> overboard
    yel = noisy(mat("strainer", "#e3b21c", .35, .1), 5, .15, .03)
    bowl = mat("strainer_bowl", "#e9f4ff", .05); bowl.node_tree.nodes["Principled BSDF"].inputs["Transmission Weight"].default_value = .9
    cyl("strainer_body", .4, 1.0, (11.8, .9, 1.15), yel, v=40, bev=.02); cyl("strainer_lid", .46, .1, (11.8, .9, 1.66), steel, v=40); cyl("strainer_bowl", .36, .55, (11.8, .9, 1.15), bowl, v=40)
    cyl("strainer_handle", .2, .05, (11.8, .9, 1.78), steel, rot=(math.pi / 2, 0, 0), v=24)
    pump = noisy(mat("pump", "#6f7a80", .35, .8), 6, .2, .04)
    cyl("pump_volute", .32, .3, (10.7, 1.0, 1.05), pump, rot=(0, math.pi / 2, 0), v=40, bev=.03); cyl("pump_motor", .2, .5, (10.3, 1.0, 1.05), dark, rot=(0, math.pi / 2, 0), v=24)
    copper = noisy(mat("heat_exchanger", "#b87333", .28, .95), 6, .2, .03)
    cyl("hx_shell", .32, 2.6, (8.6, .25, 2.95), copper, rot=(0, math.pi / 2, 0), v=40); [cyl("hx_cap", .38, .16, (8.6 + d * 1.36, .25, 2.95), steel, rot=(0, math.pi / 2, 0), v=40, bev=.02) for d in (-1, 1)]
    cold = mat("cold_water", "#3aa0e0", .25, emit=("#3aa0e0", .6)); hot = mat("hot_water", "#ff8a2a", .25, emit=("#ff8a2a", .8))
    pipe("seawater_inlet", [Vector((11.8, .9, .15)), Vector((11.8, .9, .7))], .09, cold)                          # sea chest through the bottom
    pipe("strainer_to_pump", [Vector((11.5, .9, 1.25)), Vector((11.15, 1.0, 1.1)), Vector((10.9, 1.0, 1.05))], .08, cold)
    pipe("pump_to_hx", [Vector((10.7, 1.0, 1.35)), Vector((10.5, .9, 2.4)), Vector((10.0, .5, 2.95)), Vector((9.96, .25, 2.95))], .08, cold)
    pipe("hx_overboard", [Vector((7.24, .25, 2.95)), Vector((6.7, .7, 2.7)), Vector((5.4, 1.6, 2.4)), Vector((3.6, 2.6, 2.2))], .08, hot)
    pipe("engine_to_hx", [Vector((7.6, .5, 2.2)), Vector((7.7, .4, 2.7)), Vector((8.0, .25, 2.95))], .07, hot)
    pipe("hx_to_engine", [Vector((9.3, .25, 2.95)), Vector((9.6, .6, 2.5)), Vector((9.9, .7, 1.9))], .07, cold)
    # lighting: key from the camera side, rim from behind, and a warm practical inside the engine room
    def area(name, e, size, loc, tgt, col="#ffffff"):
        ld = bpy.data.lights.new(name, "AREA"); ld.energy = e; ld.size = size; ld.color = srgb(col); lo = bpy.data.objects.new(name, ld); s.collection.objects.link(lo)
        lo.location = loc; lo.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    area("key", 9000, 8, (18, 20, 14), (9, 0, 2), "#dfeeff"); area("rim", 7000, 10, (0, -18, 12), (12, 0, 3), "#7fb8ff"); area("er_lamp", 420, 2.5, (9.5, 1.6, 3.9), (9.5, 0, 0), "#fff0d8"); area("strainer_fill", 120, 1, (13, 3.5, 1.6), (11.8, .9, 1.2), "#ffffff")
    cam = camera(tuple(float(v) for v in os.environ.get("UCAM", "1.5,16.5,8.5").split(",")), (11.5, 0, 2.6), lens=float(os.environ.get("LENS", 34)), shift_x=float(os.environ.get("SX", 0)), shift_y=float(os.environ.get("SY", 0)))
    s.view_settings.exposure = float(os.environ.get("EXPO", 0))
    s.render.film_transparent = False
    cam.scale.x = -1  # mirror: bow to the right
    s.render.filepath = OUT; bpy.ops.render.render(write_still=True)
    # pixel positions for the deck's labels
    from bpy_extras.object_utils import world_to_camera_view
    W, H = s.render.resolution_x * s.render.resolution_percentage // 100, s.render.resolution_y * s.render.resolution_percentage // 100
    for name, p in (("sea strainer", (11.8, .9, 1.3)), ("raw-water pump", (10.7, 1.0, 1.05)), ("heat exchanger", (8.6, .25, 2.95)), ("engine", (8.6, 0, 1.8))):
        v = world_to_camera_view(s, cam, Vector(p)); print(f"[label] {name}: x={round(v.x * W)} y={round((1 - v.y) * H)}")


# =========================================================================== generic submarine cutaway (cover)
def sub():
    """Generic submarine cutaway, bow to the right, transparent background. Not any real class: proportions and
    layout follow the deck's existing three.js drawing (deck-source/submarine-scene.html), units are its units."""
    import bmesh
    s = reset(); s.render.film_transparent = True
    w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (*srgb("#22313a"), 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = .5
    T = lambda x, y, z: (x, -z, y)                       # three.js (y up, z to camera) -> Blender (z up, -y to camera)
    PI = math.pi

    def rad(x):
        if x > 5.6: return 1.12 * math.sqrt(max(0, 1 - ((x - 5.6) / 2.4) ** 2.3))
        if x < -3.6: return 1.12 * max(0, 1 - ((-3.6 - x) / 4.6) ** 1.75) ** .9 * .94 + .067
        return 1.12
    X0, X1, UP, DN = -3.1, 5.0, math.radians(66), math.radians(34)

    # hull: revolved, smooth, with a red-oxide lower hull and a tile grid (bump only) on the dark upper hull
    bm = bmesh.new(); rings = []; n = 96
    xs = [-8.1 + 16.1 * i / 220 for i in range(221)]
    for x in xs:
        r = max(rad(x), .004); rings.append([bm.verts.new((x, r * math.cos(2 * PI * k / n), r * math.sin(2 * PI * k / n))) for k in range(n)])
    for a, b in zip(rings, rings[1:]):
        for k in range(n): bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("sub_hull"); bm.to_mesh(me); bm.free()
    hull = bpy.data.objects.new("sub_hull", me); s.collection.objects.link(hull)
    for f in me.polygons: f.use_smooth = True
    hm = noisy(mat("sub_hull", "#3a4a54", .5, .35), 1.5, .3, .05)
    nt = hm.node_tree; bsdf = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Object"], sep.inputs[0])
    wl = nt.nodes.new("ShaderNodeMapRange"); wl.inputs["From Min"].default_value = -.36; wl.inputs["From Max"].default_value = -.33
    nt.links.new(sep.outputs["Z"], wl.inputs["Value"])
    mx = nt.nodes.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.inputs["A"].default_value = (*srgb("#6b3a34"), 1)
    nt.links.new(bsdf.inputs["Base Color"].links[0].from_socket, mx.inputs["B"]); nt.links.new(wl.outputs["Result"], mx.inputs["Factor"]); nt.links.new(mx.outputs["Result"], bsdf.inputs["Base Color"])
    br = nt.nodes.new("ShaderNodeTexBrick"); br.offset = .5; br.inputs["Scale"].default_value = 3.2; br.inputs["Mortar Size"].default_value = .006
    nt.links.new(tc.outputs["Object"], br.inputs["Vector"]); bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = .2; bp.invert = True
    nt.links.new(br.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], bsdf.inputs["Normal"])
    hull.data.materials.append(hm)
    inner = noisy(mat("sub_inner", "#2c4650", .6, .2), 4, .25, .04); hull.data.materials.append(inner)
    sol = hull.modifiers.new("shell", "SOLIDIFY"); sol.thickness = .045; sol.offset = -1; sol.material_offset = 1; sol.material_offset_rim = 1

    # cutaway wedge: the camera-facing side, from 34 degrees below the axis to 66 degrees above, between two bulkheads
    bm = bmesh.new(); prof = [(0., 0.)] + [(-3 * math.cos(u), 3 * math.sin(u)) for u in [-DN + (UP + DN) * i / 8 for i in range(9)]]
    a = [bm.verts.new((X0, y, z)) for y, z in prof]; b = [bm.verts.new((X1, y, z)) for y, z in prof]
    bm.faces.new(list(reversed(a))); bm.faces.new(b)
    for i in range(len(a)): j = (i + 1) % len(a); bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); wme = bpy.data.meshes.new("wedge"); bm.to_mesh(wme); bm.free()
    wedge = bpy.data.objects.new("wedge", wme); s.collection.objects.link(wedge); wedge.hide_render = True; wedge.display_type = "WIRE"
    def cutaway(o):
        bo = o.modifiers.new("cutaway", "BOOLEAN"); bo.object = wedge; bo.operation = "DIFFERENCE"; bo.solver = "EXACT"
    cutaway(hull)
    edge = mat("cut_edge", "#9fb4bc", .35, .8)

    # sail, masts, stern planes, shrouded propulsor
    bm = bmesh.new(); pts = []
    for i in range(48):
        t = i / 48 * 2 * PI; x = -.05 + 1.0 * math.cos(t); y = .3 * math.sin(t) * (1 - .25 * math.cos(t))
        pts.append(bm.verts.new((3.0 + x, y, 0.95)))
    f = bm.faces.new(pts); ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, vec=(0, 0, 1.08), verts=[v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); sme = bpy.data.meshes.new("sail"); bm.to_mesh(sme); bm.free()
    sail = bpy.data.objects.new("sail", sme); s.collection.objects.link(sail); sail.data.materials.append(hm)
    bv = sail.modifiers.new("b", "BEVEL"); bv.width = .04; bv.segments = 3; bv.limit_method = "ANGLE"
    for f in sme.polygons: f.use_smooth = True
    mastm = mat("mast", "#8fa1a9", .35, .6)
    for x, r, h in ((3.3, .05, .9), (3.0, .035, 1.25), (2.75, .045, .7)): cyl("mast", r, h, (x, 0, 2.05 + h / 2), mastm, v=16)
    for k in range(4):
        a = k * PI / 2; bm = bmesh.new()
        q = [(-7.35, .18), (-6.35, .18), (-6.73, 1.33), (-7.27, 1.33)]
        v0 = [bm.verts.new((x, -.035, r)) for x, r in q]; v1 = [bm.verts.new((x, .035, r)) for x, r in q]
        bm.faces.new(v0); bm.faces.new(list(reversed(v1)))
        for i in range(4): j = (i + 1) % 4; bm.faces.new((v0[i], v1[i], v1[j], v0[j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); fm = bpy.data.meshes.new("fin"); bm.to_mesh(fm); bm.free()
        fo = bpy.data.objects.new("fin", fm); s.collection.objects.link(fo); fo.rotation_euler = (a + PI / 4 * 0, 0, 0); fo.data.materials.append(hm)
        fo.rotation_euler = (a, 0, 0); bv = fo.modifiers.new("b", "BEVEL"); bv.width = .02; bv.segments = 2
    shroud = cyl("shroud", .56, .72, (-8.05, 0, 0), mat("shroud", "#33424a", .4, .4), rot=(0, PI / 2, 0), v=64)
    bpy.context.view_layer.objects.active = shroud; sh = shroud.modifiers.new("s", "SOLIDIFY"); sh.thickness = .04
    bronze = mat("blades", "#b58a4a", .3, .85)
    for i in range(9):
        a = i * 2 * PI / 9; box("blade", (.16, .05, .42), (-8.1, .27 * math.sin(a) * -1, .27 * math.cos(a)), bronze, rot=(a, 0, .5), bev=.01)
    cyl("hub", .1, .6, (-8.1, 0, 0), bronze, rot=(0, PI / 2, 0), v=32)

    # interior: decks and bulkheads (cut with the hull), machinery aft, consoles amidships, berths forward
    deck = noisy(mat("deck", "#4a626c", .55, .25), 6, .25, .06)
    L, cx = X1 - X0, (X0 + X1) / 2
    for y in (-.42, .12, .62):
        z = math.sqrt(1.05 ** 2 - y ** 2); cutaway(box("deck", (L, 2 * z, .03), T(cx, y, 0), deck))
    bh = noisy(mat("bulkhead", "#3d5862", .5, .3), 5, .25, .04)
    for x in (X0 + .02, -1.0, 1.35, 3.4, X1 - .02):
        o = cyl("bulkhead", 1.06, .035, (x, 0, 0), bh, rot=(0, PI / 2, 0), v=64); cutaway(o)
    st, grn, gy, dkm = mat("steel", "#c4cfd4", .25, .9), noisy(mat("machine", "#2f8f6c", .38, .35), 8, .2, .04), noisy(mat("grey", "#7d929b", .42, .4), 8, .2, .03), mat("dark", "#1a2a30", .35, .6)
    scr = mat("screen", "#0a2a33", .2, emit=("#2fd0a0", 2.0)); lamp = mat("lamp", "#fff0cc", .5, emit=("#fff0cc", 6))
    B = lambda name, sz, p, m, bev=.02: box(name, (sz[0], sz[2], sz[1]), T(*p), m, bev=bev)
    B("engine", (1.35, .42, .6), (-2.1, -.12, -.1), grn, .04)
    for i in range(6): B("head", (.16, .13, .46), (-2.62 + i * .21, 0, -.1), noisy(mat("head", "#3fae84", .3, .35), 8, .2, .03))
    cyl("gen", .2, .5, T(-1.32, -.14, -.1), st, rot=(0, PI / 2, 0)); cyl("aux", .17, 1.2, T(-2.1, .36, -.45), gy, rot=(0, PI / 2, 0))
    for i in range(5): B("cab", (.3, .34, .3), (-2.85 + i * .4, .82, -.35), gy)
    for i in range(5): B("rack", (.3, .42, .3), (-.65 + i * .4, .35, -.45), dkm); B("scr", (.22, .12, .02), (-.65 + i * .4, .42, -.29), scr, 0)
    for i in range(4): B("console", (.36, .22, .3), (1.75 + i * .44, .25, -.1), gy); B("scr", (.3, .2, .03), (1.75 + i * .44, .44, -.2), scr, 0)
    for i in range(4): B("cab", (.34, .3, .3), (-.6 + i * .46, .8, -.4), gy); B("cab", (.34, .28, .3), (1.7 + i * .44, .79, -.4), dkm)
    bed = mat("berth", "#d9e4e6", .7)
    for k in range(2):
        for i in range(3): B("berth", (.42, .05, .3), (3.72 + i * .48, .2 + k * .2, -.3), bed, .01)
    for i in range(3): cyl("tank", .14, .36, T(3.75 + i * .45, -.22, -.3), st)
    for i in range(5): B("cab", (.3, .36, .34), (-.65 + i * .42, -.22, -.45), gy if i % 2 else dkm)
    for i in range(4): cyl("tank", .13, .42, T(1.7 + i * .42, -.2, -.5), gy)
    for i in range(9): B("lamp", (.3, .02, .05), (X0 + .55 + i * .88, .595, -.1), lamp, 0); B("lamp", (.3, .02, .05), (X0 + .55 + i * .88, .095, .05), lamp, 0)

    # bilge: trim line (cold blue) and the amber trim pump the slide calls out
    cold = mat("trim_line", "#35b4ff", .25, .3, emit=("#0b6fd0", 1.2)); amber = noisy(mat("trim_pump", "#ff9a1a", .3, .3, emit=("#ff6a00", 1.6)), 8, .15, .03)
    pipe("trim_aft", [Vector(T(*p)) for p in ((-2.9, -.68, .3), (.2, -.68, .3), (.45, -.68, .42))], .05, cold)
    pipe("trim_fwd", [Vector(T(*p)) for p in ((1.05, -.55, .42), (1.25, -.62, .34), (4.8, -.68, .3))], .05, cold)
    red = mat("valve", "#d04a3a", .4, .3)
    for x in (-2.2, -.9, 2.4, 3.9):
        cyl("valve", .085, .12, T(x, -.68, .3), st, rot=(0, PI / 2, 0)); cyl("stem", .02, .2, T(x, -.55, .3), st)
        bpy.ops.mesh.primitive_torus_add(major_radius=.07, minor_radius=.016, location=T(x, -.45, .3)); bpy.context.object.data.materials.append(red)
    cyl("pump_volute", .2, .2, T(.62, -.64, .42), amber, rot=(0, PI / 2, 0), bev=.02); cyl("pump_flange", .235, .05, T(.74, -.64, .42), st, rot=(0, PI / 2, 0))
    cyl("pump_motor", .15, .42, T(1.0, -.64, .42), amber, rot=(0, PI / 2, 0), bev=.02); B("pump_skid", (.8, .05, .34), (.85, -.85, .42), dkm)
    for i in range(5):
        bpy.ops.mesh.primitive_torus_add(major_radius=.152, minor_radius=.01, location=T(.88 + i * .07, -.64, .42), rotation=(0, PI / 2, 0)); bpy.context.object.data.materials.append(dkm)
    for x in (-2.3, -1.3, 2.2, 3.3): cyl("ballast", .22, .75, T(x, -.72, -.3), mat("ballast", "#4a7f95", .35, .4), rot=(0, PI / 2, 0))

    # light: key from above the camera, teal rim from behind, warm practicals inside, an amber glow on the pump
    def area(name, e, size, loc, tgt, col="#ffffff"):
        ld = bpy.data.lights.new(name, "AREA"); ld.energy = e; ld.size = size; ld.color = srgb(col); lo = bpy.data.objects.new(name, ld); s.collection.objects.link(lo)
        lo.location = loc; lo.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    area("key", 1800, 6, T(5, 8, 9), (0, 0, 0), "#f4f8ff"); area("rim", 700, 8, T(-6, 4, -8), (0, 0, 0), "#3fd0a0"); area("fill", 500, 6, T(8, -3, 6), (0, 0, 0), "#3a9ee6"); area("inside", 900, 5, T(1, 2.5, 9), T(.8, -.1, 0), "#fff4e6")
    for x, y in ((-2, .4), (.4, .45), (2.5, .45), (4.2, .45)):
        pl = bpy.data.lights.new("lamp", "POINT"); pl.energy = 30; pl.color = srgb("#ffe2b0"); pl.shadow_soft_size = .2; po = bpy.data.objects.new("lamp", pl); s.collection.objects.link(po); po.location = T(x, y, .55)
    pl = bpy.data.lights.new("pumpglow", "POINT"); pl.energy = 25; pl.color = srgb("#ff9a20"); po = bpy.data.objects.new("pumpglow", pl); s.collection.objects.link(po); po.location = T(.85, -.45, .85)

    cam = camera(T(9.5, 4.6, 18.5), T(.25, .3, 0), lens=35)
    cam.data.sensor_fit = "VERTICAL"; cam.data.angle_y = math.radians(float(os.environ.get("FOVY", 16.5)))
    s.view_settings.exposure = float(os.environ.get("EXPO", 0))
    s.render.filepath = OUT; s.render.image_settings.file_format = "PNG"; s.render.image_settings.color_mode = "RGBA"
    bpy.ops.render.render(write_still=True)
    from bpy_extras.object_utils import world_to_camera_view
    W, H = s.render.resolution_x * s.render.resolution_percentage // 100, s.render.resolution_y * s.render.resolution_percentage // 100
    v = world_to_camera_view(s, cam, Vector(T(.8, -.64, .42))); print(f"[label] trim pump: x={round(v.x * W)} y={round((1 - v.y) * H)}")


BUILD = {"pier": pier, "usv": usv, "sub": sub}
if __name__ == "__main__":
    BUILD[SCENE]()
