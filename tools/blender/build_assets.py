"""Build the twin's detail models in Blender and export them as glTF (.glb).

Run headless with Blender's Python module (pip install bpy) or Blender itself:

    python tools/blender/build_assets.py            # writes app/models/*.glb
    blender -b -P tools/blender/build_assets.py

Units are metres. Blender is Z-up; the glTF exporter writes +Y up, so in the app each model has
+X toward the nose / front, +Y up and its origin on the deck under its centre, matching the
placeholders it replaces in app/index.html (jet(), tug(), the blast deflectors and the mast).

Everything here is generic and illustrative: a carrier strike fighter shape (not any specific
aircraft's lines), an aircraft tow tractor, a jet blast deflector panel set and a lattice mast
with platforms, ladders and plain whip antennas. No sensors or weapons are modelled.

Each model gets a baked ambient-occlusion map multiplied into a procedurally weathered base
colour (streaks, panel grime, edge wear) and an ORM texture, so it carries its own contact
shading and imperfections into three.js.
"""
import math
import os
import random
import sys

import bpy  # must come before bmesh/mathutils when bpy is used as a module
import bmesh
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "app", "models")
TEX = int(os.environ.get("TEX", "1024"))
BAKE_SAMPLES = int(os.environ.get("BAKE_SAMPLES", "48"))
ONLY = set(a for a in sys.argv[1:] if not a.startswith("-") and not a.endswith(".py"))
random.seed(78)


# --------------------------------------------------------------------------- scene helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.samples = BAKE_SAMPLES
    s.unit_settings.system = "METRIC"


def link(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return link(bpy.data.objects.new(name, me))


def select_only(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def apply_mods(o):
    select_only([o])
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def smooth(o, angle=40):
    for p in o.data.polygons:
        p.use_smooth = True
    try:  # Blender 4.1+: auto smooth by angle as a modifier
        select_only([o])
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle))
    except Exception:
        pass


def bevel(o, w=0.02, seg=2, limit=35):
    m = o.modifiers.new("bevel", "BEVEL")
    m.width = w
    m.segments = seg
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(limit)
    m.harden_normals = False
    return m


def box(name, size, loc, rot=(0, 0, 0), bev=0.02):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    o = mesh_obj(name, bm)
    o.location = loc
    o.rotation_euler = rot
    if bev:
        bevel(o, bev)
    return o


def cyl(name, r1, r2, depth, loc, rot=(0, 0, 0), seg=24, bev=0.0, cap=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=depth)
    o = mesh_obj(name, bm)
    o.location = loc
    o.rotation_euler = rot
    if bev:
        bevel(o, bev)
    return o


def tube_between(name, a, b, r, seg=10):
    a, b = Vector(a), Vector(b)
    d = b - a
    o = cyl(name, r, r, d.length, (a + b) / 2, seg=seg)
    o.rotation_mode = "QUATERNION"
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return o


def torus(name, R, r, loc, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=32, minor_segments=12, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    return o


def join(objs, name):
    for o in objs:
        if o.modifiers:
            apply_mods(o)
    select_only(objs)
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    select_only([o])
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return o


# --------------------------------------------------------------------------- loft
def superellipse(w, h, n=24, e=2.6, zc=0.0, flat_bottom=0.0):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        c, s = math.cos(t), math.sin(t)
        y = w * math.copysign(abs(c) ** (2 / e), c)
        z = h * math.copysign(abs(s) ** (2 / e), s)
        if z < 0:
            z *= 1 - flat_bottom
        pts.append((y, z + zc))
    return pts


def loft(name, stations, n=24, close=True):
    """stations: list of (x, width/2, height/2, z-centre, exponent, flat_bottom)."""
    bm = bmesh.new()
    rings = []
    for (x, w, h, zc, e, fb) in stations:
        ring = [bm.verts.new((x, y, z)) for (y, z) in superellipse(max(w, 1e-3), max(h, 1e-3), n, e, zc, fb)]
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if close:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mesh_obj(name, bm)


def plate(name, outline, thick, loc=(0, 0, 0), rot=(0, 0, 0), taper=0.35):
    """A thin aerofoil-ish plate from a planform outline (x, y), thickness tapering to the edges."""
    bm = bmesh.new()
    top = [bm.verts.new((x, y, thick / 2)) for x, y in outline]
    bot = [bm.verts.new((x, y, -thick / 2)) for x, y in outline]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    n = len(outline)
    for i in range(n):
        bm.faces.new((top[i], bot[i], bot[(i + 1) % n], top[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj(name, bm)
    o.location = loc
    o.rotation_euler = rot
    bevel(o, thick * taper, 3, 30)
    return o


# --------------------------------------------------------------------------- materials, UVs, bake
def principled(name, color, rough, metal=0.0, emit=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit[0], 1)
        b.inputs["Emission Strength"].default_value = emit[1]
    return m


def srgb(hexs):
    h = hexs.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def uv_unwrap(o, margin=0.004):
    select_only([o])
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=margin, area_weight=0.0, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode="OBJECT")


def bake_ao(o, size):
    """Bake ambient occlusion for object o into a float image and return its pixels (list)."""
    img = bpy.data.images.new(o.name + "_ao", size, size, float_buffer=True)
    for m in o.data.materials:
        nt = m.node_tree
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        nt.nodes.active = n
    s = bpy.context.scene
    s.cycles.bake_type = "AO"
    s.render.bake.margin = 8
    select_only([o])
    bpy.ops.object.bake(type="AO")
    px = list(img.pixels)
    for m in o.data.materials:
        nt = m.node_tree
        for n in [n for n in nt.nodes if n.type == "TEX_IMAGE" and n.image == img]:
            nt.nodes.remove(n)
    return px


def weather(o, base_px_rgb, ao_px, size, grime=0.35, streak=0.25, wear=0.15, seed=1):
    """Combine per-material base colour (RGB per pixel), baked AO and procedural grime into
    baseColor and ORM images; assigns them to a single glTF-friendly material on o."""
    import numpy as np
    rs = np.random.RandomState(seed)
    ao = np.array(ao_px, dtype=np.float32).reshape(size, size, 4)[..., 0]
    base = base_px_rgb
    # value noise layers
    def vnoise(cells, sx=1, sy=1):
        g = rs.rand(cells * sy + 1, cells * sx + 1).astype(np.float32)
        yy = np.linspace(0, cells * sy, size, endpoint=False)
        xx = np.linspace(0, cells * sx, size, endpoint=False)
        y0, x0 = yy.astype(int), xx.astype(int)
        ty, tx = (yy - y0)[:, None], (xx - x0)[None, :]
        ty, tx = ty * ty * (3 - 2 * ty), tx * tx * (3 - 2 * tx)
        a = g[y0][:, x0]; b = g[y0][:, x0 + 1]; c = g[y0 + 1][:, x0]; d = g[y0 + 1][:, x0 + 1]
        return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty
    fbm = sum(vnoise(c) * w for c, w in ((4, .5), (12, .3), (40, .2)))
    streaks = vnoise(60, 1, 0) if False else vnoise(4, 16, 1)  # vertical-ish smears in UV space
    cav = np.clip((1 - ao) * 1.6, 0, 1)
    dirt = np.clip(cav * grime + (fbm - .5) * .25 + (streaks - .5) * streak, 0, 1)
    col = base * (0.55 + 0.45 * ao[..., None])            # baked contact shading
    col = col * (1 - dirt[..., None] * .45) + np.array([.05, .045, .04]) * dirt[..., None] * .45
    # edge wear: exposed convex areas (high AO and high noise) get lighter, scuffed paint
    edge = np.clip((ao - .92) * 8, 0, 1) * np.clip((fbm - .55) * 4, 0, 1) * wear
    col = col * (1 - edge[..., None]) + np.minimum(col * 1.6 + .05, 1) * edge[..., None]
    rough = np.clip(.5 + dirt * .35 - edge * .2 + (fbm - .5) * .1, .05, 1)
    return np.clip(col, 0, 1), ao, rough


def bake_textures(o, mats, size, seed=1, **kw):
    """Bake a weathered base colour + ORM for o. `mats` maps material name -> (rgb, rough, metal)."""
    import numpy as np
    uv_unwrap(o)
    ao_px = bake_ao(o, size)
    # Bake an index map of materials via emission so each pixel knows its base colour.
    s = bpy.context.scene
    lut = {}
    for i, m in enumerate(o.data.materials):
        rgb, rough, metal = mats[m.name]
        lut[i] = (np.array(rgb, dtype=np.float32), rough, metal)
        nt = m.node_tree
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (i / 255.0, 0, 0, 1)
        out = nt.nodes["Material Output"]
        m["_keep"] = out.inputs["Surface"].links[0].from_socket.name if out.inputs["Surface"].links else ""
        nt.links.new(em.outputs[0], out.inputs["Surface"])
    idx_img = bpy.data.images.new(o.name + "_idx", size, size, float_buffer=True)
    for m in o.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = idx_img; m.node_tree.nodes.active = n
    s.cycles.bake_type = "EMIT"
    s.cycles.samples = 1
    select_only([o])
    bpy.ops.object.bake(type="EMIT")
    s.cycles.samples = BAKE_SAMPLES
    idx = np.rint(np.array(idx_img.pixels, dtype=np.float32).reshape(size, size, 4)[..., 0] * 255).astype(int)
    idx = np.clip(idx, 0, len(lut) - 1)
    base = np.zeros((size, size, 3), np.float32); rgh = np.zeros((size, size), np.float32); met = np.zeros((size, size), np.float32)
    for i, (rgb, rough, metal) in lut.items():
        k = idx == i
        base[k] = rgb; rgh[k] = rough; met[k] = metal
    col, ao, dirt_rough = weather(o, base, ao_px, size, seed=seed, **kw)
    rough_final = np.clip(rgh * .7 + dirt_rough * .3, .04, 1)
    # write images (sRGB-encoded base colour PNG/JPEG, linear ORM)
    lin2s = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.power(np.clip(c, 0, 1), 1 / 2.4) - .055)
    bc = bpy.data.images.new(o.name + "_baseColor", size, size)
    bc.pixels = np.concatenate([lin2s(col), np.ones((size, size, 1), np.float32)], -1).ravel().tolist()
    orm = bpy.data.images.new(o.name + "_orm", size, size)
    orm.colorspace_settings.name = "Non-Color"
    orm.pixels = np.stack([np.clip(.35 + .65 * ao, 0, 1), rough_final, met, np.ones_like(ao)], -1).ravel().tolist()
    for im in (bc, orm):
        im.file_format = "JPEG" if im is bc else "PNG"
        im.pack()
    # one material for the object, the way glTF wants it
    emits = {i: mats[m.name][3] if len(mats[m.name]) > 3 else None for i, m in enumerate(o.data.materials)}
    m = bpy.data.materials.new(o.name + "_pbr")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    t1 = nt.nodes.new("ShaderNodeTexImage"); t1.image = bc
    t2 = nt.nodes.new("ShaderNodeTexImage"); t2.image = orm
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(t1.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(t2.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    # glTF occlusion: the exporter picks up a glTF Material Output / Settings group "Occlusion" input
    try:
        grp = bpy.data.node_groups.get("glTF Material Output") or bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
        if "Occlusion" not in [i.name for i in grp.interface.items_tree]:
            grp.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
        g = nt.nodes.new("ShaderNodeGroup"); g.node_tree = grp
        nt.links.new(sep.outputs["Red"], g.inputs["Occlusion"])
    except Exception as e:  # occlusion is optional; colour already carries the baked AO
        print("occlusion socket skipped:", e)
    o.data.materials.clear()
    o.data.materials.append(m)
    return o


# --------------------------------------------------------------------------- export
def export(objs, name):
    os.makedirs(OUT, exist_ok=True)
    select_only(objs)
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_image_format="JPEG", export_jpeg_quality=88, export_yup=True, export_extras=True,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True)
    tris = sum(len(p.vertices) - 2 for o in objs if o.type == "MESH" for p in o.data.polygons)
    print(f"[asset] {name}.glb  {os.path.getsize(path) / 1024:.0f} KB  ~{tris} tris")


# =========================================================================== assets
def strike_fighter(folded):
    """Generic single-seat carrier strike fighter, ~15.7 m long, 13.1 m span (9.6 m folded)."""
    reset()
    M = {
        "skin": (srgb("#7d868c"), .55, .25), "skin_dark": (srgb("#5d666c"), .5, .3), "glass": (srgb("#1a2a33"), .06, .1),
        "metal": (srgb("#8a8f93"), .3, .9), "nozzle": (srgb("#3c3a37"), .45, .85), "tyre": (srgb("#151515"), .85, 0),
        "gear": (srgb("#d9d9d4"), .4, .3), "warn": (srgb("#b8321f"), .5, .1),
    }
    mats = {k: principled(k, *v) for k, v in M.items()}
    parts = []
    def use(o, m):
        o.data.materials.append(mats[m]); parts.append(o); return o
    gz = 2.05  # fuselage centre height above deck
    # fuselage: nose at +x 7.85, tail at -7.85
    st = [(7.85, .02, .02, gz - .05, 2, 0), (7.2, .28, .26, gz - .02, 2, 0), (6.2, .55, .48, gz + .02, 2.2, 0), (5, .78, .62, gz + .06, 2.4, .1),
          (3.8, 1.0, .7, gz + .05, 2.8, .25), (2.4, 1.25, .66, gz, 3.2, .35), (0.5, 1.35, .62, gz, 3.4, .4), (-1.8, 1.3, .6, gz, 3.4, .4),
          (-4.2, 1.15, .55, gz + .02, 3.2, .35), (-6.2, .9, .48, gz + .04, 2.8, .2), (-7.3, .62, .5, gz + .04, 2.2, .1), (-7.85, .55, .5, gz + .04, 2, 0)]
    f = use(loft("fuselage", st, 32), "skin")
    sub = f.modifiers.new("sub", "SUBSURF"); sub.levels = 1; sub.render_levels = 1
    # intakes (caret-style boxes either side, aft of the canopy)
    for s in (1, -1):
        ik = use(loft("intake", [(3.6, .32, .42, gz - .05, 3, 0), (2.4, .42, .5, gz - .05, 3.4, 0), (0.2, .38, .48, gz - .05, 3.2, 0), (-1.5, .1, .3, gz, 3, 0)], 16), "skin_dark")
        ik.location.y = s * 1.18
        lip = use(box("intake_lip", (.08, .5, .78), (3.62, s * 1.2, gz - .05), bev=.02), "metal")
    # canopy
    can = use(loft("canopy", [(5.2, .02, .02, gz + .62, 2, 0), (4.6, .36, .3, gz + .66, 2, .9), (3.2, .5, .42, gz + .72, 2, .9), (1.8, .42, .34, gz + .66, 2, .9), (1.0, .05, .05, gz + .6, 2, 0)], 24), "glass")
    frame = use(box("canopy_frame", (.06, .95, .06), (3.5, 0, gz + 1.12), bev=0), "skin_dark")
    # wings (planform in x,y; thickness z)
    span_root, span_tip = 1.2, 6.55
    def wing_outline(tip):
        return [(1.6, span_root), (-2.4, tip), (-3.6, tip), (-4.6, span_root)]
    for s in (1, -1):
        if folded:
            inner = use(plate("wing_in", [(1.6, 1.2), (-0.4, 4.4), (-4.4, 4.4), (-4.6, 1.2)], .22, (0, 0, 0)), "skin")
            inner.scale.y = s; inner.location = (0, 0, gz - .05)
            outer = use(plate("wing_out", [(0, 0), (-1.9, 2.15), (-3.2, 2.15), (-4.0, 0)], .16), "skin")
            outer.location = (-0.4, s * 4.45, gz + .05); outer.rotation_euler = (s * math.radians(-95), 0, 0)
            use(cyl("fold_hinge", .1, .1, 3.8, (-2.4, s * 4.42, gz), (0, math.pi / 2, 0), 12), "metal")
        else:
            w = use(plate("wing", wing_outline(span_tip), .22), "skin")
            w.scale.y = s; w.location = (0, 0, gz - .05)
        # stabilators
        hs = use(plate("stab", [(-5.6, .9), (-7.3, 3.2), (-8.2, 3.2), (-8.0, .9)], .12), "skin")
        hs.scale.y = s; hs.location = (0, 0, gz - .02)
        # canted fins
        vf = use(plate("fin", [(-4.6, 0), (-6.6, 2.5), (-7.6, 2.5), (-7.8, 0)], .12), "skin_dark")
        vf.location = (0, s * .95, gz + .45); vf.rotation_euler = (math.radians(90 - s * 22), 0, 0)  # canted 22 deg outboard
    # exhaust nozzle with petals
    use(cyl("nozzle", .55, .48, 1.0, (-8.2, 0, gz + .04), (0, math.pi / 2, 0), 32, bev=.02), "nozzle")
    use(torus("nozzle_ring", .52, .05, (-8.7, 0, gz + .04), (0, math.pi / 2, 0)), "metal")
    # landing gear: nose (twin), mains, with doors
    def wheel(x, y, r=.36, w=.25):
        use(cyl("tyre", r, r, w, (x, y, r), (math.pi / 2, 0, 0), 28, bev=.04), "tyre")
        use(cyl("hub", r * .55, r * .55, w + .02, (x, y, r), (math.pi / 2, 0, 0), 20), "gear")
    for y in (.17, -.17):
        wheel(5.6, y, .26, .18)
    use(tube_between("nose_strut", (5.6, 0, .3), (5.4, 0, gz - .3), .07), "gear")
    use(tube_between("nose_drag", (5.6, 0, .9), (4.8, 0, gz - .3), .04), "gear")
    use(tube_between("launch_bar", (5.6, 0, .32), (6.5, 0, .12), .035), "gear")
    for s in (1, -1):
        wheel(-1.2, s * 1.95, .42, .3)
        use(tube_between("main_strut", (-1.2, s * 1.95, .42), (-1.0, s * 1.5, gz - .35), .09), "gear")
        use(tube_between("main_brace", (-1.2, s * 1.9, .9), (-0.2, s * 1.2, gz - .35), .045), "gear")
        use(box("main_door", (1.5, .04, .7), (-1.0, s * 1.62, gz - .75), (s * .2, 0, 0), bev=.01), "skin")
    use(box("nose_door", (1.2, .04, .5), (5.2, .3, gz - .65), bev=.01), "skin")
    # tailhook, raised
    use(tube_between("hook", (-5.5, 0, gz - .5), (-7.6, 0, gz - .7), .05), "metal")
    # panel accents: warning chevrons near intake, probe, pitot
    for s in (1, -1):
        use(box("warn", (.35, .02, .2), (3.0, s * 1.62, gz + .2), bev=0), "warn")
    use(tube_between("probe", (5.4, .7, gz + .55), (6.7, .7, gz + .55), .03), "metal")
    use(tube_between("pitot", (7.85, 0, gz - .05), (8.3, 0, gz - .05), .015), "metal")
    body = join(parts, "strike_fighter_folded" if folded else "strike_fighter")
    smooth(body, 35)
    bake_textures(body, {m: v for m, v in M.items()}, TEX, seed=7 if folded else 3, grime=.4, streak=.3, wear=.2)
    body["confidence"] = "generic"; body["note"] = "Generic carrier strike fighter; not a specific aircraft"
    export([body], body.name)


def tow_tractor():
    """Aircraft tow tractor: low body, offset cab, four wheels, tow hitch. ~3.4 m x 2 m."""
    reset()
    M = {"paint": (srgb("#c9a227"), .55, .1), "dark": (srgb("#2b2f31"), .55, .4), "tyre": (srgb("#141414"), .9, 0),
         "metal": (srgb("#8d9296"), .35, .85), "glass": (srgb("#1a2a33"), .08, .1), "lamp": (srgb("#f2efe6"), .2, 0)}
    mats = {k: principled(k, *v) for k, v in M.items()}
    parts = []
    def use(o, m):
        o.data.materials.append(mats[m]); parts.append(o); return o
    use(box("body", (3.4, 1.9, .55), (0, 0, .62), bev=.08), "paint")
    use(box("deck_plate", (1.5, 1.6, .08), (.7, 0, .93), bev=.02), "dark")
    use(box("cab_base", (1.1, .9, .5), (-.8, -.35, 1.15), bev=.06), "paint")
    use(box("seat", (.5, .5, .5), (-.9, -.35, 1.55), bev=.05), "dark")
    use(box("dash", (.3, .8, .35), (-.25, -.35, 1.55), bev=.03), "dark")
    use(cyl("wheel_steer", .18, .18, .04, (-.45, -.35, 1.85), (0, math.radians(-60), 0), 20), "dark")
    for x in (1.15, -1.15):
        for s in (1, -1):
            use(cyl("tyre", .34, .34, .28, (x, s * .98, .34), (math.pi / 2, 0, 0), 28, bev=.05), "tyre")
            use(cyl("hub", .18, .18, .3, (x, s * .98, .34), (math.pi / 2, 0, 0), 16), "metal")
    use(box("bumper_f", (.12, 1.95, .25), (1.75, 0, .45), bev=.03), "dark")
    use(box("bumper_r", (.12, 1.95, .25), (-1.75, 0, .45), bev=.03), "dark")
    use(tube_between("hitch", (1.75, 0, .5), (2.15, 0, .5), .06), "metal")
    use(torus("hitch_eye", .1, .03, (2.22, 0, .5), (math.pi / 2, 0, 0)), "metal")
    for s in (1, -1):
        use(box("lamp", (.04, .22, .12), (1.72, s * .7, .74), bev=.01), "lamp")
        use(tube_between("rail", (.0, s * .92, .95), (1.4, s * .92, .95), .025), "metal")
    use(tube_between("exhaust", (-1.4, .75, .9), (-1.4, .75, 1.6), .05), "metal")
    body = join(parts, "tow_tractor")
    smooth(body, 35)
    bake_textures(body, M, TEX // 2, seed=11, grime=.5, streak=.25, wear=.35)
    body["confidence"] = "generic"
    export([body], "tow_tractor")


def blast_deflector():
    """Jet blast deflector: hinged panel set, water-cooled modules, actuators. 8 m x 4.6 m raised panel."""
    reset()
    M = {"panel": (srgb("#6e767b"), .6, .45), "module": (srgb("#585f63"), .5, .55), "metal": (srgb("#8d9296"), .35, .85),
         "soot": (srgb("#2a2a29"), .8, .2), "warn": (srgb("#c9a227"), .55, .1)}
    mats = {k: principled(k, *v) for k, v in M.items()}
    parts = []
    def use(o, m):
        o.data.materials.append(mats[m]); parts.append(o); return o
    # raised panel, local frame: panel plane in YZ leaning back at 50 degrees around Y (hinge at x=0, z=0)
    piv = bpy.data.objects.new("pivot", None); link(piv)
    rows, cols = 4, 3
    for i in range(cols):
        for j in range(rows):
            o = use(box("module", (.12, 8 / cols - .06, 4.6 / rows - .06), (0, -4 + (i + .5) * 8 / cols, (j + .5) * 4.6 / rows), bev=.02), "module")
            o.parent = piv
            for k in range(5):  # cooling ribs
                r = use(box("rib", (.05, 8 / cols - .2, .05), (.08, -4 + (i + .5) * 8 / cols, j * 4.6 / rows + .15 + k * .2), bev=0), "panel")
                r.parent = piv
    back = use(box("backing", (.08, 8.1, 4.7), (-.1, 0, 2.35), bev=.02), "panel"); back.parent = piv
    piv.rotation_euler = (0, math.radians(-40), 0)
    bpy.context.view_layer.update()
    for o in list(parts):
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
    for s in (-3, 0, 3):
        use(tube_between("actuator", (-2.4, s, .15), (-1.2, s, 1.45), .12), "metal")
        use(box("act_base", (.6, .5, .3), (-2.4, s, .15), bev=.04), "module")
    use(box("sill", (.6, 8.2, .1), (.1, 0, .05), bev=.02), "warn")
    body = join(parts, "blast_deflector")
    bpy.data.objects.remove(piv)
    smooth(body, 30)
    bake_textures(body, M, TEX // 2, seed=13, grime=.6, streak=.4, wear=.2)
    export([body], "blast_deflector")


def lattice_mast():
    """Plain lattice mast for the island top: four legs, bracing, platforms with rails, yardarm,
    ladder, whip antennas and lights. 22 m tall, footprint 2.8 m. Generic; no sensors."""
    reset()
    M = {"steel": (srgb("#8c959b"), .5, .45), "dark": (srgb("#3a4146"), .55, .4), "white": (srgb("#d8dbd7"), .5, .05),
         "lamp": (srgb("#f6efe0"), .2, 0)}
    mats = {k: principled(k, *v) for k, v in M.items()}
    parts = []
    def use(o, m):
        o.data.materials.append(mats[m]); parts.append(o); return o
    H, b0, b1 = 22.0, 1.4, .45
    leg = lambda sx, sy, z: (sx * (b0 + (b1 - b0) * z / H), sy * (b0 + (b1 - b0) * z / H), z)
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        use(tube_between("leg", leg(sx, sy, 0), leg(sx, sy, H), .09, 12), "steel")
    levels = [0, 2.4, 4.8, 7.2, 9.6, 12, 14.4, 16.8, 19.2, 22]
    faces = [((1, 1), (1, -1)), ((1, -1), (-1, -1)), ((-1, -1), (-1, 1)), ((-1, 1), (1, 1))]
    for a, b in zip(levels, levels[1:]):
        for (p, q) in faces:
            use(tube_between("brace", leg(*p, a), leg(*q, b), .035, 8), "steel")
            use(tube_between("brace", leg(*q, a), leg(*p, b), .035, 8), "steel")
            use(tube_between("ring", leg(*p, b), leg(*q, b), .04, 8), "steel")
    def platform(z, r):
        use(box("platform", (2 * r, 2 * r, .08), (0, 0, z), bev=.01), "dark")
        for (p, q) in faces:
            a = (p[0] * r, p[1] * r, z + 1.0); bq = (q[0] * r, q[1] * r, z + 1.0)
            use(tube_between("rail", a, bq, .025, 8), "white")
            use(tube_between("post", (p[0] * r, p[1] * r, z), a, .025, 8), "white")
    platform(7.2, 1.35)
    platform(14.4, 1.05)
    # yardarm and lights
    use(tube_between("yard", (0, -3.8, 17.6), (0, 3.8, 17.6), .07, 10), "steel")
    for y in (-3.6, 3.6):
        use(cyl("yard_lamp", .09, .09, .16, (0, y, 17.75), seg=12), "lamp")
        use(tube_between("whip", (0, y * .8, 17.6), (0, y * .8, 21.5), .018, 6), "white")
    use(tube_between("topmast", (0, 0, H), (0, 0, H + 4.2), .07, 10), "steel")
    use(cyl("masthead_lamp", .12, .12, .2, (0, 0, H + 4.3), seg=12), "lamp")
    # ladder up one face
    for z in [i * .3 for i in range(1, 70)]:
        p = leg(1, 1, z)
        use(tube_between("rung", (p[0] + .08, p[1] - .25, z), (p[0] + .08, p[1] - .65, z), .014, 6), "steel")
    body = join(parts, "lattice_mast")
    smooth(body, 30)
    bake_textures(body, M, TEX // 2, seed=17, grime=.35, streak=.35, wear=.15)
    export([body], "lattice_mast")


BUILD = {"fighter": lambda: strike_fighter(False), "fighter_folded": lambda: strike_fighter(True), "tug": tow_tractor,
         "jbd": blast_deflector, "mast": lattice_mast}
if __name__ == "__main__":
    for k, f in BUILD.items():
        if not ONLY or k in ONLY:
            f()
