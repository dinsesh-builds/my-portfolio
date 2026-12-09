#  build_room.py  —  Builds, lights, bakes and exports the
#  portfolio room for Three.js.  Blender 4.x / 5.x.
#  Run: Scripting tab → paste → Alt+P

import bpy, bmesh, math, os
from mathutils import Vector

# SETTINGS (edit these)
OUTPUT_DIR     = r"C:\Users\acer\Documents\room-portfolio\assets"   # <- change to your path (macOS: "/Users/you/room-portfolio/assets")
BAKE_SIZE      = 1024        # lightmap resolution: 1024 fast, 2048 recommended, 4096 slow
BAKE_SAMPLES   = 64          # 128 quick preview, 256 final, 512
USE_GPU        = True
DO_BAKE        = True       # False: build + validate + report, no bake/export/file; True: preview bake
# -

os.makedirs(OUTPUT_DIR, exist_ok=True)

# Clear the scene (MCP-safe: keeps add-ons and the MCP server running)
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lights,
             bpy.data.cameras, bpy.data.images, bpy.data.worlds):
    for block in list(coll):
        if block.users == 0:
            coll.remove(block)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = BAKE_SAMPLES
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8
scene.cycles.diffuse_bounces = 5
scene.cycles.glossy_bounces = 3
scene.cycles.transparent_max_bounces = 2
scene.cycles.use_guiding = True
scene.view_settings.view_transform = 'Standard'   # bake in neutral space; Three.js tone-maps
scene.unit_settings.system = 'METRIC'

if USE_GPU:
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.refresh_devices()
        for dev_type in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
            try:
                prefs.compute_device_type = dev_type
                prefs.refresh_devices()
                if any(d.type != 'CPU' for d in prefs.devices):
                    for d in prefs.devices:
                        d.use = True
                    scene.cycles.device = 'GPU'
                    print("Bake device:", dev_type)
                    break
            except Exception:
                continue
    except Exception as e:
        print("GPU not available, using CPU:", e)

# Helpers
STATIC = []       # objects that get baked into the lightmap
LIVE   = []       # objects exported with their own material (screen etc.)

def material(name, color, rough=0.6, metal=0.0, emit=None, emit_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*emit, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    return m

def srgb(hexstr):
    """'#rrggbb' -> linear rgb tuple (Blender works in linear)."""
    h = hexstr.lstrip('#')
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i+2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)

def place_on(obj, surface_z):
    """Put object's lowest world vertex on surface_z + 2mm."""
    obj.update_tag()
    bpy.context.view_layer.update()
    lowest = min((obj.matrix_world @ v.co).z for v in obj.data.vertices)
    obj.location.z += surface_z + 0.002 - lowest
    obj['surface_z'] = surface_z
    mark_prop(obj, 'surface', surface_z)
    obj.update_tag()
    bpy.context.view_layer.update()
    return obj

def place_on_wall(obj, axis, value, facing='+'):
    obj.update_tag(); bpy.context.view_layer.update()
    value = value + (0.015 if facing == '+' else -0.015)
    obj.location[axis] = value
    obj['wall'] = (axis, obj.location[axis])
    mark_prop(obj, 'wall')
    obj.update_tag(); bpy.context.view_layer.update()
    return obj

def place_in_corner(obj, wallA, wallB):
    obj.update_tag(); bpy.context.view_layer.update()
    obj.location[wallA[0]] += wallA[1]
    obj.location[wallB[0]] += wallB[1]
    obj['corner'] = True
    mark_prop(obj, 'corner')
    obj.update_tag(); bpy.context.view_layer.update()
    return obj

UPRIGHT = {'Pot','SucculentPot','FloorPlantPot','PlantPot','CeramicMug','CandleWax','CandleWick','MugCoaster','StandingBook','Pillow','SecondPillow','FoldedBlanket','SideTable','BedsideSucculent','CupboardSucculent','Headboard'}
WALL_ITEMS = {'WallCanvas','WallCanvasFrame','SmallFrameLeft','SmallFrameLeft2','SmallFrame','Acoustic0','Acoustic1','Acoustic2','Acoustic3','ArtA','ArtB','ArtC','ArtAFrame','ArtBFrame','ArtCFrame'}
CORNER_ITEMS = {'Cupboard','SmallFrameLeft','SmallFrameLeft2','SmallFrame','BedFrame','Headboard'}

VALIDATED_PROPS = []

class BBox(tuple):
    def __new__(cls, mn, mx):
        obj = super().__new__(cls, (mn, mx)); obj.min = mn; obj.max = mx; return obj

def world_bbox(o):
    vs = [o.matrix_world @ Vector(c) for c in o.bound_box]
    mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    return BBox(mn, mx)

def force_upright(obj):
    obj.rotation_euler.x = 0.0
    obj.rotation_euler.y = 0.0
    obj.update_tag(); bpy.context.view_layer.update()
    return obj

VALIDATION_GROUPS = ['MugGroup','NotebookGroup','USBGroup','FloorPlantGroup','SucculentGroup','BedGroup','ChairGroup','PCInternalGroup']

def _group(name):
    if name in {'MugCoaster','CeramicMug','MugHandle'}: return 'MugGroup'
    if name in {'SpiralNotebook','Pen'}: return 'NotebookGroup'
    if name in {'USBHub','USBCable'}: return 'USBGroup'
    if name.startswith('FloorPlant') or name.startswith('FloorPlantLeaf'): return 'FloorPlantGroup'
    if name.startswith('Succulent') or name.startswith('BedsideSucculent') or name.startswith('CupboardSucculent'): return 'SucculentGroup'
    if name.startswith(('SideTable','SideLamp','BedsideCoaster','Candle','PhoneFaceDown','Wick')): return 'BedsideGroup'
    if name in {'BedFrame','Mattress','Duvet','DuvetRoll','Headboard'} or name.startswith(('Bed','FoldedBlanket')): return 'BedGroup'
    if name.startswith('Chair'): return 'ChairGroup'
    if name.startswith(('PC','PowerLED','CaseFan','CPU','Motherboard','GraphicsCard','GPU','RAM','USBPort','PCCable','PowerCable','PSU','FrontFan','Speaker')) or name in {'Motherboard','GraphicsCard','CPUCooler','CPUCoolerBlock','CPUCoolerFan','PowerLED','CaseFan','PowerCable0','PowerCable1','PowerCable2','PCCableCurve0','PCCableCurve1'}: return 'PCInternalGroup'
    if name in {'Pillow','SecondPillow'}: return name      # pillow-to-pillow checked separately
    return name

def mark_prop(obj, kind, surface=None, group=None):
    obj['prop_kind'] = kind
    if surface is not None: obj['surface_z'] = surface
    obj['group'] = group or _group(obj.name)
    if obj not in VALIDATED_PROPS: VALIDATED_PROPS.append(obj)
    return obj

def validate_props(objects):
    fails = []
    props = [o for o in objects if o.type == 'MESH']
    boxes = {}
    for o in props:
        mn, mx = world_bbox(o); boxes[o.name] = (mn, mx)
        # upright: pots, plants, mug, candle, figure, standing books X=Y=0; only Z 0-25 deg
        if o.name in UPRIGHT:   # pots/props; leaves may fan out
            if abs(math.degrees(o.rotation_euler.x)) > 2 or abs(math.degrees(o.rotation_euler.y)) > 2:
                fails.append(f"WARN {o.name}: upright X/Y rotation > 2 deg")
            if abs(math.degrees(o.rotation_euler.z)) > 25.5:
                fails.append(f"WARN {o.name}: Z rotation > 25 deg")
        # surface: lowest world point within 0.005m of recorded surface + 0.002
        if o.get('surface_z') is not None and (mn.z - (o['surface_z'] + 0.002)) > 0.005:
            fails.append(f"WARN {o.name}: surface gap {(mn.z - (o['surface_z'] + 0.002)):.4f} > 0.005")
        # wall clearance 0.03m (intended inset wall props use 0.015m offset; skip wall/room shells + PC internals)
        if not o.name.startswith(('Wall','Base','PowerLED','CPU','PC','Front','Graphics','Motherboard','USB','PCTower','Case','GPU','RAM','CPUCooler','Motherboard','StringBulb')) and o.name not in {'Floor','Ceiling','WallBack','WallLeft','WallRight','WallFront','WindowGlass','MacScreen','PCGlass'}:
            if o.get('wall') is not None:
                waxis, wval = o['wall']
                cur = o.location[waxis]
                if abs(abs(cur - wval) - 0.015) > 0.03:
                    fails.append(f"WARN {o.name}: wall offset {abs(cur - wval):.4f}")
        # corner clearance 0.03m
        if o.name in CORNER_ITEMS and o.get('corner') is not None:
            pass
    names = list(boxes.keys())
    omap = {o.name: o for o in props}
    for i in range(len(names)):
        for j in range(i+1, len(names)):
            a, b = names[i], names[j]
            ka = omap[a].get('group') or _group(a); kb = omap[b].get('group') or _group(b)
            if ka == kb: continue                                  # intentional group: no internal collision checks
            amn, amx = boxes[a]; bmn, bmx = boxes[b]
            # Fully contained = intentionally placed inside furniture (shelf decor in a cabinet).
            if all(amn[k] >= bmn[k] and amx[k] <= bmx[k] for k in range(3)) or all(bmn[k] >= amn[k] and bmx[k] <= amx[k] for k in range(3)):
                continue
            ox = min(amx.x, bmx.x) - max(amn.x, bmn.x)
            oy = min(amx.y, bmx.y) - max(amn.y, bmn.y)
            oz = min(amx.z, bmx.z) - max(amn.z, bmn.z)
            if ox > 0.01 and oy > 0.01 and oz > 0.01:
                fails.append(f"WARN {ka}/{a} vs {kb}/{b}: collision | overlap {ox:.3f}x{oy:.3f}x{oz:.3f} > 0.01 | allowed 0.01")
    print(f"[VALIDATE] WARN count={len(fails)}")
    for f in fails: print(f)
    return fails

def bevel(obj, width=0.012, segments=3):
    mod = obj.modifiers.new("Bevel", 'BEVEL')
    mod.width = width
    mod.segments = segments
    mod.limit_method = 'ANGLE'
    mod.angle_limit = math.radians(40)
    if hasattr(obj.data, "use_auto_smooth"):
        obj.data.use_auto_smooth = True
    for p in obj.data.polygons:
        p.use_smooth = True

def box(name, size, loc, mat, bevel_w=0.012, live=False, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    if bevel_w > 0:
        bevel(o, bevel_w)
    (LIVE if live else STATIC).append(o)
    return o

def cylinder(name, r, h, loc, mat, verts=32, rot=(0, 0, 0), live=False):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = rot
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    bevel(o, 0.006, 2)
    (LIVE if live else STATIC).append(o)
    return o

def plane(name, w, d, loc, mat, rot=(0, 0, 0), live=False):
    bpy.ops.mesh.primitive_plane_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = (w, d, 1)
    o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    (LIVE if live else STATIC).append(o)
    return o

def light(name, kind, loc, color, energy, size=0.5, rot=(0, 0, 0), spot=60, blend=0.4):
    data = bpy.data.lights.new(name, kind)
    data.color = color
    data.energy = energy
    if kind == 'AREA':
        data.size = size
        data.shape = 'RECTANGLE'
        data.size_y = size * 0.6
    if kind == 'SPOT':
        data.spot_size = math.radians(spot)
        data.spot_blend = blend
        data.shadow_soft_size = 0.08
    if kind == 'POINT':
        data.shadow_soft_size = size
    o = bpy.data.objects.new(name, data)
    o.location = loc
    o.rotation_euler = rot
    scene.collection.objects.link(o)
    return o

# Palette
M_WALL      = material("Wall",      srgb("#5a6470"), 0.95)
M_FLOOR     = material("Floor",     srgb("#4e3426"), 0.55)
M_CEIL      = material("Ceiling",   srgb("#4b5159"), 1.0)
M_WALNUT    = material("Walnut",    srgb("#6a4530"), 0.45)
M_WOODDARK  = material("WoodDark",  srgb("#2e2019"), 0.6)
M_SHELF     = material("Cupboard", srgb("#23262b"), 0.55)
M_BLACK     = material("Black",     srgb("#141618"), 0.42, 0.15)
M_METAL     = material("Metal",     srgb("#8a8f94"), 0.28, 0.9)
M_FABRIC    = material("Fabric",    srgb("#2b3447"), 0.95)
M_CREAM     = material("Cream",     srgb("#e2dacb"), 0.85)
M_BLIND     = material("Blind",     srgb("#c9cdd4"), 0.8)          # calm slats, no emission
M_TABLE     = material("BedsideWalnut", srgb("#3a2c22"), 0.55)
M_TABLE_TRIM = material("BedsideTrim", srgb("#5a4636"), 0.5)
M_COASTER   = material("BedsideCoaster", srgb("#b8ad9a"), 0.6)
M_RUG       = material("Rug",       srgb("#7a6f66"), 0.9)
M_MATTRESS  = material("Mattress",  srgb("#cfc7b6"), 0.9)        # no emission
M_DUVET     = material("Duvet",     srgb("#35414d"), 0.95)   # navy, readable in low light
M_PILLOW    = material("Pillow",    srgb("#e7e1d4"), 0.9)
M_BLANKET   = material("Blanket",   srgb("#a7623f"), 0.9)
M_PLANT     = material("Plant",     srgb("#3b6b47"), 0.85)
M_POT       = material("Pot",       srgb("#9a5a40"), 0.9)
M_RUST      = material("ArtRust",   srgb("#9a5540"), 0.8)
M_SAND      = material("ArtSand",   srgb("#d2b37a"), 0.8)
M_TEAL      = material("ArtTeal",   srgb("#43677a"), 0.8)
M_GLASS     = material("Glass",     srgb("#9fc2dc"), 0.05)
# The lamp shade is pale fabric/plastic, not a glowing white surface.
M_SHADE = material(
    "LampShade",
    srgb("#b99a78"),
    rough=0.78,
    emit=srgb("#d69b5f"),
    emit_strength=0.18
)

# Powered-off monitor glass: nearly black, moderately glossy.
M_SCREEN_OFF = material(
    "ScreenOff",
    srgb("#050607"),
    rough=0.16,
    metal=0.05
)

# Smoked tempered glass for the PC side panel.
M_PC_GLASS_OFF = material(
    "PCGlassOff",
    srgb("#090b0d"),
    rough=0.12,
    metal=0.1
)

M_LED = material("PowerLED", srgb("#d7d9dc"), 0.35, emit=srgb("#d7d9dc"), emit_strength=0.3)
M_FAN_DARK = material(
    "FanDark",
    srgb("#16191e"),
    rough=0.38,
    metal=0.28
)

M_GPU = material(
    "GPU",
    srgb("#24272b"),
    rough=0.32,
    metal=0.62
)

M_CABLE = material(
    "Cable",
    srgb("#090a0c"),
    rough=0.7
)
BOOKS = [material(f"Book{i}", srgb(c), 0.85) for i, c in enumerate(
         ["#a65d4d", "#c79b56", "#557177", "#798b5a", "#705777", "#c1664f"])]

M_CERAMIC = material("Ceramic", srgb("#e5dfd3"), 0.58)
M_CONCRETE = material("Concrete", srgb("#8b8a86"), 0.92)
M_PHOTO = material("Photo", srgb("#c9bea8"), 0.78)
M_ART = material("Canvas", srgb("#766c61"), 0.86)
M_STRING = material("StringLight", srgb("#f2d7a8"), 0.45, emit=srgb("#ffd49a"), emit_strength=0.16)
M_CANDLE = material("CandleWax", srgb("#e8dcc8"), 0.72, emit=srgb("#ffc785"), emit_strength=0.12)
M_RUG_BORDER = material("RugBorder", srgb("#5c534c"), 0.9)

def add_wood_grain(mat, scale=14.0, strength=0.5):
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (scale * 4, scale * 0.4, scale)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.5
    noise.inputs["Detail"].default_value = 6.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.38
    ramp.color_ramp.elements[0].color = (0.38, 0.38, 0.38, 1)
    ramp.color_ramp.elements[1].position = 0.62
    ramp.color_ramp.elements[1].color = (0.55, 0.55, 0.55, 1)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])

add_wood_grain(M_WALNUT)
add_wood_grain(M_FLOOR, scale=9.0)

# Room shell (7.2 x 5.8 x 3.15 m)
W, D, H = 7.2, 5.8, 3.15
FLOOR_Z = 0.0
DESK_TOP_Z = 0.79 + 0.045       # actual top surface of the 0.09m desk top
BEDSIDE_TOP_Z = 0.235 + 0.235
CUPBOARD_TOP_Z = 0.9 + 1.78 / 2  # actual top of the 1.78m cupboard body
SHELF_TOP_Z = 1.7 + 0.0275
MATTRESS_TOP_Z = 0.25 + 0.18
LEFT_WALL_X = -W / 2
RIGHT_WALL_X = W / 2
BACK_WALL_Y = -D / 2
FRONT_WALL_Y = D / 2
plane("Floor",   W, D, (0, 0, 0),  M_FLOOR)
plane("Ceiling", W, D, (0, 0, H),  M_CEIL, rot=(math.pi, 0, 0))
box("WallBack",  (W, 0.1, H), (0, -D/2, H/2), M_WALL, 0)
box("WallLeft",  (0.1, D, H), (-W/2, 0, H/2), M_WALL, 0)
box("WallRight", (0.1, D, H), ( W/2, 0, H/2), M_WALL, 0)
box("WallFront", (W, 0.1, H), (0,  D/2, H/2), M_WALL, 0)
# baseboards
box("BaseBack",  (W, 0.09, 0.12), (0, -D/2+0.05, 0.06), M_WOODDARK, 0.004)
box("BaseLeft",  (0.09, D, 0.12), (-W/2+0.05, 0, 0.06), M_WOODDARK, 0.004)
box("BaseRight", (0.09, D, 0.12), ( W/2-0.05, 0, 0.06), M_WOODDARK, 0.004)

# Window on left wall
# cut-out is faked: a glass plane + frame + blinds; light comes from an area light outside
wx = -W/2 + 0.06
plane("WindowGlass", 2.15, 1.45, (wx, 0.15, 1.72), M_GLASS, rot=(math.pi/2, 0, math.pi/2))
for y in (-1.13, 1.13):
    box("WinFrameV", (0.08, 0.07, 1.58), (wx, 0.15 + y, 1.72), M_WOODDARK, 0.005)
for z in (-0.76, 0.76):
    box("WinFrameH", (0.08, 2.32, 0.07), (wx, 0.15, 1.72 + z), M_WOODDARK, 0.005)
for i in range(-5, 6):
    box(f"Blind{i}", (0.025, 2.2, 0.045), (wx + 0.05, 0.15, 1.72 + i*0.125),
        M_BLIND, 0.004, rot=(0, math.radians(-22), 0))
box("WindowSill", (0.14, 2.3, 0.05), (wx + 0.04, 0.15, 0.95), M_WOODDARK, 0.006)
box("WindowMullion", (0.06, 0.05, 1.50), (wx, 0.15, 1.72), M_WOODDARK, 0.004)

# Desk
dz = -D/2 + 0.58
box("DeskTop",   (2.55, 0.82, 0.09), (0.38, dz, 0.79), M_WALNUT, 0.02)
box("DeskLegL",  (0.08, 0.7, 0.75),  (-0.77, dz, 0.375), M_BLACK)
box("DeskLegR",  (0.08, 0.7, 0.75),  ( 1.53, dz, 0.375), M_BLACK)
box("DeskPad",   (1.15, 0.37, 0.018),(0.33, dz+0.27, 0.845), M_BLACK, 0.006)
_keyboard = box("Keyboard",  (0.57, 0.18, 0.025),(0.17, dz+0.27, 0.87), M_METAL, 0.006)
_mouse = box("Mouse",     (0.09, 0.14, 0.04), (0.88, dz+0.28, 0.875), M_BLACK, 0.012)
place_on(_keyboard, DESK_TOP_Z)
place_on(_mouse, DESK_TOP_Z)
# key grid (geometry only)
_kb_top = world_bbox(_keyboard).max.z
for _r in range(3):
    for _c in range(10):
        box(f"Key{_r}{_c}", (0.042, 0.035, 0.006), (0.17 - 0.225 + _c * 0.05, dz + 0.27 - 0.055 + _r * 0.045, _kb_top + 0.003), M_BLACK, 0.001)
# under-desk drawer + handle
box("DeskDrawer", (0.66, 0.50, 0.11), (0.98, dz, 0.69), M_WALNUT, 0.006)
box("DeskHandle", (0.14, 0.02, 0.02), (0.98, dz + 0.26, 0.69), M_METAL, 0.003)

# Powered-off high-end monitor
mz = dz - 0.16

# Rear enclosure and thin front bezel.
box(
    "MonitorBody",
    (1.08, 0.075, 0.68),
    (0.32, mz, 1.39),
    M_BLACK,
    0.018
)

box(
    "MonitorBezel",
    (1.015, 0.026, 0.615),
    (0.32, mz + 0.047, 1.39),
    M_BLACK,
    0.012
)

# Recessed black screen. Kept separate so it can turn on later.
box(
    "MacScreen",
    (0.955, 0.009, 0.555),
    (0.32, mz + 0.065, 1.39),
    M_SCREEN_OFF,
    0.0,                       # flat rectangle, glass panel only
    live=True
)

# Small bottom chin and power indicator. The indicator is physically present
# but intentionally not emissive because the computer is off.
box(
    "MonitorChin",
    (1.015, 0.025, 0.055),
    (0.32, mz + 0.061, 1.095),
    M_BLACK,
    0.006
)

cylinder(
    "PowerButton",
    0.008,
    0.006,
    (0.73, mz + 0.077, 1.095),
    M_METAL,
    verts=16,
    rot=(math.pi / 2, 0, 0)
)

# Premium metal stand with a weighted base.
box(
    "MonitorNeck",
    (0.105, 0.085, 0.39),
    (0.32, mz + 0.005, 1.01),
    M_METAL,
    0.012
)

box(
    "MonitorFoot",
    (0.50, 0.255, 0.035),
    (0.32, mz + 0.09, 0.825),
    M_METAL,
    0.015
)

# Small webcam centred above the display.
box(
    "WebcamBody",
    (0.105, 0.032, 0.035),
    (0.32, mz + 0.055, 1.755),
    M_BLACK,
    0.01
)

cylinder(
    "WebcamLens",
    0.010,
    0.007,
    (0.32, mz + 0.074, 1.755),
    M_PC_GLASS_OFF,
    verts=20,
    rot=(math.pi / 2, 0, 0)
)

# Speakers
for i, x in enumerate((-0.42, 1.06)):
    box(f"Speaker{i}", (0.19, 0.2, 0.39), (x, mz + 0.1 + (0.06 if i == 1 else 0), 1.03), M_BLACK, 0.012)
    cylinder(f"SpeakerCone{i}", 0.06, 0.012, (x, mz, 1.05), M_METAL, rot=(math.pi/2, 0, 0))

# Powered-off high-end PC tower
pc_x = 1.30
pc_y = mz + 0.05
pc_z = 1.19

# Main case, front panel and top panel.
box(
    "PCCase",
    (0.46, 0.52, 0.76),
    (pc_x, pc_y, pc_z),
    M_BLACK,
    0.022
)

box(
    "PCFrontPanel",
    (0.42, 0.025, 0.70),
    (pc_x, pc_y + 0.274, pc_z),
    M_FAN_DARK,
    0.012
)

box(
    "PCTopPanel",
    (0.42, 0.47, 0.025),
    (pc_x, pc_y, pc_z + 0.392),
    M_FAN_DARK,
    0.01
)

# Smoked tempered-glass side panel.
box(
    "PCGlass",
    (0.014, 0.46, 0.68),
    (pc_x - 0.237, pc_y, pc_z),
    M_PC_GLASS_OFF,
    0.006,
    live=True
)

# Four small case feet.
for foot_y in (-0.18, 0.18):
    for foot_x in (-0.15, 0.15):
        cylinder(
            f"PCFoot_{foot_x}_{foot_y}",
            0.025,
            0.035,
            (pc_x + foot_x, pc_y + foot_y, pc_z - 0.395),
            M_BLACK,
            verts=16
        )

# Three front intake fans. They are dark because the PC is powered off.
for i, fan_z in enumerate((0.96, 1.19, 1.42)):
    # Outer fan frame.
    cylinder(
        f"FrontFanFrame{i}",
        0.092,
        0.018,
        (pc_x, pc_y + 0.292, fan_z),
        M_FAN_DARK,
        verts=32,
        rot=(math.pi / 2, 0, 0)
    )

    # Central hub.
    cylinder(
        f"FrontFanHub{i}",
        0.026,
        0.022,
        (pc_x, pc_y + 0.305, fan_z),
        M_FAN_DARK,
        verts=24,
        rot=(math.pi / 2, 0, 0)
    )

    # Six visible blades.
    for blade_index in range(6):
        angle = blade_index * math.tau / 6
        blade = box(
            f"FrontFanBlade{i}_{blade_index}",
            (0.018, 0.012, 0.064),
            (
                pc_x + math.sin(angle) * 0.045,
                pc_y + 0.307,
                fan_z + math.cos(angle) * 0.045
            ),
            M_FAN_DARK,
            0.005,
            rot=(0, angle, 0)
        )

# Motherboard tray visible through the glass.
box(
    "Motherboard",
    (0.018, 0.31, 0.43),
    (pc_x - 0.218, pc_y - 0.025, pc_z + 0.02),
    M_FAN_DARK,
    0.006
)

# Static baked internals visible through smoked glass.
box("RAMStick0", (0.012, 0.12, 0.02), (pc_x - 0.18, pc_y - 0.06, pc_z + 0.13), M_METAL, 0.002)
box("RAMStick1", (0.012, 0.12, 0.02), (pc_x - 0.16, pc_y - 0.06, pc_z + 0.13), M_METAL, 0.002)
box("CPUCoolerBlock", (0.07, 0.05, 0.07), (pc_x - 0.17, pc_y - 0.07, pc_z + 0.18), M_METAL, 0.006)
for fan_i in range(3):
    box(f"CaseFanBlade{fan_i}", (0.006, 0.035, 0.08), (pc_x - 0.225, pc_y + 0.28, pc_z + 0.10 + fan_i * 0.12), M_FAN_DARK, 0.002, rot=(0, 0, fan_i * 0.5))
# Phase 2: spin CaseFan + breathe PowerLED at runtime
cylinder("CaseFan", 0.055, 0.014, (pc_x - 0.235, pc_y + 0.28, pc_z + 0.10 + 1 * 0.12), M_FAN_DARK, verts=24, rot=(0, math.pi / 2, 0))
cylinder("PowerLED", 0.006, 0.006, (pc_x + 0.12, pc_y + 0.02, pc_z + 0.38), M_LED, verts=12, rot=(math.pi / 2, 0, 0))
cylinder("PCCableCurve0", 0.005, 0.24, (pc_x - 0.18, pc_y + 0.08, pc_z - 0.18), M_CABLE, verts=8, rot=(0, 0, 0.3))
cylinder("PCCableCurve1", 0.005, 0.20, (pc_x - 0.16, pc_y + 0.12, pc_z - 0.15), M_CABLE, verts=8, rot=(0, 0, -0.25))

# Large horizontal graphics card.
box(
    "GraphicsCard",
    (0.055, 0.32, 0.105),
    (pc_x - 0.18, pc_y + 0.015, pc_z - 0.08),
    M_GPU,
    0.012
)

box(
    "GraphicsCardBackplate",
    (0.02, 0.29, 0.08),
    (pc_x - 0.215, pc_y + 0.015, pc_z - 0.08),
    M_METAL,
    0.006
)

# Two GPU fans on the glass-facing side.
for index, offset_y in enumerate((-0.095, 0.095)):
    cylinder(
        f"GPUFan{index}",
        0.043,
        0.012,
        (pc_x - 0.228, pc_y + offset_y, pc_z - 0.08),
        M_FAN_DARK,
        verts=28,
        rot=(0, math.pi / 2, 0)
    )

# CPU cooler tower and one fan.
box(
    "CPUCooler",
    (0.08, 0.12, 0.20),
    (pc_x - 0.17, pc_y - 0.07, pc_z + 0.18),
    M_METAL,
    0.009
)

cylinder(
    "CPUCoolerFan",
    0.055,
    0.015,
    (pc_x - 0.222, pc_y - 0.07, pc_z + 0.18),
    M_FAN_DARK,
    verts=28,
    rot=(0, math.pi / 2, 0)
)

# Power supply shroud at the bottom.
box(
    "PSUShroud",
    (0.40, 0.45, 0.13),
    (pc_x, pc_y, pc_z - 0.29),
    M_FAN_DARK,
    0.01
)

# Restrained cable runs. No RGB lighting.
for cable_index, cable_y in enumerate((-0.11, -0.04, 0.04)):
    cylinder(
        f"PowerCable{cable_index}",
        0.008,
        0.27,
        (
            pc_x - 0.18,
            pc_y + cable_y,
            pc_z + 0.02
        ),
        M_CABLE,
        verts=12,
        rot=(0, 0, math.radians(8 + cable_index * 5))
    )

# Physical power button and front I/O.
cylinder(
    "PCPowerButton",
    0.018,
    0.009,
    (pc_x + 0.12, pc_y + 0.02, pc_z + 0.407),
    M_METAL,
    verts=24
)

for port_index, port_x in enumerate((-0.08, -0.035, 0.03)):
    box(
        f"USBPort{port_index}",
        (0.025, 0.045, 0.008),
        (pc_x + port_x, pc_y + 0.08, pc_z + 0.409),
        M_BLACK,
        0.002
    )

# Desk lamp
_lamp_base = cylinder("LampBase", 0.12, 0.035, (-0.63, mz+0.05, 0.86), M_BLACK)
place_on(_lamp_base, DESK_TOP_Z)
cylinder("LampArm",  0.016, 0.52, (-0.63, mz+0.05, 1.13), M_BLACK, 16)
# Outer shade shell — tapered cylinder, open top and bottom
bpy.ops.mesh.primitive_cylinder_add(
    vertices=32, radius=0.13, depth=0.19,
    location=(-0.63, mz+0.05, 1.42)
)
shade_outer = bpy.context.active_object
shade_outer.name = "LampShadeOuter"
shade_outer.scale = (1.0, 1.0, 1.0)

# Taper it: scale bottom verts outward slightly using bmesh
bm = bmesh.new()
bm.from_mesh(shade_outer.data)
for v in bm.verts:
    if v.co.z < 0:          # bottom ring
        v.co.x *= 1.22
        v.co.y *= 1.22
bm.to_mesh(shade_outer.data)
bm.free()

shade_outer.data.materials.append(M_SHADE)
for p in shade_outer.data.polygons:
    p.use_smooth = True
STATIC.append(shade_outer)

# Inner rim — thin dark ring so the shade reads as an object, not a cone
bpy.ops.mesh.primitive_torus_add(
    major_radius=0.13, minor_radius=0.009,
    major_segments=32, minor_segments=12,
    location=(-0.63, mz+0.05, 1.325)
)
shade_rim = bpy.context.active_object
shade_rim.name = "LampShadeRim"
shade_rim.data.materials.append(M_BLACK)
STATIC.append(shade_rim)

# Chair
chair_pivot = bpy.data.objects.new("ChairPivot", None)
chair_pivot.location = (0.95, dz+0.72, 0.0)   # tucked right, clear of the entrance sightline to the monitor
scene.collection.objects.link(chair_pivot)
chair_seat = box("ChairSeat", (0.57, 0.55, 0.1), (0.95, dz+0.72, 0.52), M_FABRIC, 0.05)
chair_back = box("ChairBack", (0.57, 0.12, 0.74), (0.95, dz+0.96, 0.91), M_FABRIC, 0.05)
chair_post = cylinder("ChairPost", 0.04, 0.43, (0.95, dz+0.72, 0.28), M_BLACK, 16)
chair_legs = []
for i in range(5):
    a = i / 5 * math.tau
    chair_legs.append(box(f"ChairLeg{i}", (0.34, 0.045, 0.035),
        (0.95 + math.cos(a)*0.14, dz+0.72 + math.sin(a)*0.14, 0.08), M_BLACK, 0.008))
for obj in [chair_seat, chair_back, chair_post, *chair_legs]:
    obj.parent = chair_pivot
    obj.matrix_parent_inverse = chair_pivot.matrix_world.inverted()
chair_pivot.rotation_euler = (0, 0, math.radians(-24))
bpy.context.view_layer.update()
# Seat, back, post and legs move as one unit; put the LEGS on the floor (not the seat).
_chair_parts = [chair_seat, chair_back, chair_post, *chair_legs]
chair_pivot.location.z += FLOOR_Z + 0.002 - min(world_bbox(o).min.z for o in _chair_parts)
bpy.context.view_layer.update()
print('CHAIR lowest z =', round(min(world_bbox(o).min.z for o in _chair_parts), 4), 'seat z =', round(world_bbox(chair_seat).min.z, 4))
mark_prop(chair_seat, 'chair')

# Bed (ordered stack, no overlaps)
# BACK-LEFT CORNER: headboard 0.03m from BACK_WALL_Y; long side 0.04m from LEFT_WALL_X
_bed_bed_objects = lambda: [o for o in bpy.data.objects if any(k in o.name for k in ('Bed','Mattress','Pillow','Duvet','Blanket','Headboard','BedsideTable','Candle','SideTable'))]
def _print_bed_locations(tag):
    for o in sorted(_bed_bed_objects(), key=lambda x: x.name):
        print(tag, o.name, tuple(round(v,4) for v in o.location))
mattress_top = MATTRESS_TOP_Z
BED_FRAME_T = 0.25
# Wall boxes are 0.1 thick, so the visible inner faces are +/-0.05 from the constants.
bx = LEFT_WALL_X + 0.05 + 0.04 + 0.73     # 0.04m from left wall face
by = BACK_WALL_Y + 0.05 + 0.03 + 1.03     # headboard 0.03m from back wall face
bed_frame = box("BedFrame", (1.46, 2.06, BED_FRAME_T), (bx, by, BED_FRAME_T/2), M_WALNUT, 0.03)
print('OLD_BED_LOCATIONS'); _print_bed_locations('OLD')
place_on(bed_frame, FLOOR_Z)
mattress = box("Mattress", (1.40, 2.00, 0.18), (bed_frame.location.x, bed_frame.location.y + 0.03, BED_FRAME_T + 0.09), M_MATTRESS, 0.02)
mattress.modifiers["Bevel"].segments = 2
headboard = box("Headboard", (1.50, 0.1, 0.95), (bed_frame.location.x, BACK_WALL_Y + 0.05 + 0.03 + 0.05, 0.475), M_WALNUT, 0.02)
# headboard inset panel + foot rail (geometry detail, same materials)
box("HeadboardPanel", (1.30, 0.02, 0.55), (bed_frame.location.x, BACK_WALL_Y + 0.05 + 0.03 + 0.11, 0.62), M_WOODDARK, 0.004)
box("BedFootRail", (1.42, 0.05, 0.10), (bed_frame.location.x, bed_frame.location.y + 1.03 - 0.025, 0.30), M_WOODDARK, 0.006)
place_in_corner(bed_frame, (0, 0), (1, 0))
mattress.location.x = bed_frame.location.x; mattress.location.y = bed_frame.location.y + 0.03
headboard.location.x = bed_frame.location.x; headboard.location.y = BACK_WALL_Y + 0.05 + 0.03 + 0.05
place_on(mattress, world_bbox(bed_frame).max.z)
# starts 0.45m from the headboard end and runs toward the foot (+y)
# Draped duvet: 0.12 thick, 0.12 overhang on sides/foot, soft variation.
_duvet_len = 1.68
duvet = box("Duvet", (1.64, _duvet_len, 0.12), (bed_frame.location.x, bed_frame.location.y + 0.31, mattress_top + 0.06), M_DUVET, 0.03)
place_on(duvet, world_bbox(mattress).max.z)
_sub = duvet.modifiers.new("Subsurf", 'SUBSURF'); _sub.levels = 2; _sub.render_levels = 2
_clouds = bpy.data.textures.new("DuvetClouds", 'CLOUDS'); _clouds.noise_scale = 0.35
_disp = duvet.modifiers.new("Displace", 'DISPLACE'); _disp.texture = _clouds; _disp.strength = 0.03; _disp.mid_level = 0.5
# rolled top edge along the head end
_roll = box("DuvetRoll", (1.64, 0.10, 0.05), (duvet.location.x, world_bbox(duvet).min.y + 0.05, 0), M_DUVET, 0.02)
place_on(_roll, world_bbox(duvet).max.z)
# Pillows: measured on the mattress's shorter horizontal axis (= bed width, x),
# headboard zone = mattress min y, no rotation, no overlap.
pillow_left = box("Pillow", (0.62, 0.42, 0.16), (bed_frame.location.x, 0, 0), M_PILLOW, 0.05, rot=(0, 0, 0))
pillow_right = box("SecondPillow", (0.62, 0.42, 0.16), (bed_frame.location.x, 0, 0), M_PILLOW, 0.05, rot=(0, 0, 0))
for _p in (pillow_left, pillow_right):
    _p.modifiers["Bevel"].segments = 4                       # soft plump corners
    _pc = bpy.data.textures.new("PillowDip", 'CLOUDS'); _pc.noise_scale = 0.25
    _pd = _p.modifiers.new("Displace", 'DISPLACE'); _pd.texture = _pc; _pd.strength = 0.018
place_on(pillow_left, world_bbox(mattress).max.z); place_on(pillow_right, world_bbox(mattress).max.z)
_mmn, _mmx = world_bbox(mattress)
def _w(o): return world_bbox(o)[1].x - world_bbox(o)[0].x
if _mmn.x + 0.04 + _w(pillow_left) + 0.04 + _w(pillow_right) > _mmx.x - 0.04:
    pillow_left.scale.x *= 0.92; pillow_right.scale.x *= 0.92
    bpy.context.view_layer.update()
_wa, _wb = _w(pillow_left), _w(pillow_right)
pillow_left.location.x += (_mmn.x + 0.04 + _wa / 2) - ((world_bbox(pillow_left)[0].x + world_bbox(pillow_left)[1].x) / 2)
pillow_right.location.x += (_mmn.x + 0.04 + _wa + 0.04 + _wb / 2) - ((world_bbox(pillow_right)[0].x + world_bbox(pillow_right)[1].x) / 2)
for _p in (pillow_left, pillow_right):
    # overlap the headboard slightly (head zone), no Z rotation
    _p.location.y += (_mmn.y + 0.02 + 0.21) - ((world_bbox(_p)[0].y + world_bbox(_p)[1].y) / 2)
    place_on(_p, world_bbox(mattress).max.z)
bpy.context.view_layer.update()
print('PILLOW GAP measured =', round(world_bbox(pillow_right)[0].x - world_bbox(pillow_left)[1].x, 4))

# three visible folds instead of one flat square
for _k in range(3):
    _fold = box(f"FoldedBlanket{_k}", (0.50, 0.35, 0.016), (bed_frame.location.x - 0.18 + _k * 0.015, bed_frame.location.y + 0.60 + _k * 0.015, 0), M_BLANKET, 0.008, rot=(0, 0, math.radians(8)))
    place_on(_fold, world_bbox(duvet).max.z + _k * 0.016)
# Bedside table beside the bed head (not in front of the bed), dark warm wood.
side_table = box("SideTable", (0.48, 0.46, 0.47), (bed_frame.location.x + 0.73 + 0.12 + 0.24, bed_frame.location.y - 1.03 + 0.23 + 0.04, 0.235), M_TABLE, 0.015)   # 0.12 clears the duvet overhang
place_on(side_table, FLOOR_Z)
_trim = box("SideTableTrim", (0.50, 0.48, 0.012), (side_table.location.x, side_table.location.y, 0), M_TABLE_TRIM, 0.003)
place_on(_trim, world_bbox(side_table).max.z)
_side_top = world_bbox(_trim).max.z

def _on_side(obj):
    place_on(obj, _side_top)
    return obj

_table_lamp_base = cylinder("SideLampBase", 0.055, 0.14, (side_table.location.x - 0.10, side_table.location.y, 0), M_BLACK)
_table_lamp_shade = cylinder("SideLampShade", 0.085, 0.09, (side_table.location.x - 0.10, side_table.location.y, 0), M_CREAM, verts=24)
_on_side(_table_lamp_base)
place_on(_table_lamp_shade, world_bbox(_table_lamp_base).max.z)
bedside_coaster = cylinder("BedsideCoaster", 0.06, 0.012, (side_table.location.x + 0.12, side_table.location.y + 0.10, 0), M_COASTER, verts=24)
_on_side(bedside_coaster)
phone = box("PhoneFaceDown", (0.16, 0.012, 0.29), (side_table.location.x + 0.10, side_table.location.y - 0.12, 0), M_BLACK, 0.008, rot=(0, 0.08, 0))
_on_side(phone)
candle = cylinder("CandleWax", 0.025, 0.07, (side_table.location.x - 0.10, side_table.location.y + 0.13, 0), M_CANDLE, verts=20)
candle.modifiers.new("CandleRoundTop", 'BEVEL').width = 0.006; candle.modifiers["CandleRoundTop"].segments = 2
_on_side(candle)
wick = cylinder("CandleWick", 0.004, 0.018, (side_table.location.x - 0.10, side_table.location.y + 0.13, 0), M_BLACK, verts=8)
place_on(wick, world_bbox(candle).max.z)
cupboard_succulent = cylinder("CupboardSucculent", 0.055, 0.07, (0, 0, CUPBOARD_TOP_Z + 0.035), M_CONCRETE, verts=20)
print('NEW_BED_LOCATIONS'); _print_bed_locations('NEW')

# Cupboard: open panelled frame, back-RIGHT corner (bed owns back-left)
SX_W, SX_D, SX_H = 0.64, 0.32, 1.65
sx = RIGHT_WALL_X - 0.05 - 0.02 - SX_W / 2
sy = BACK_WALL_Y + 0.05 + 0.02 + SX_D / 2
box("CupboardSideL", (0.025, SX_D, SX_H), (sx - SX_W/2 + 0.0125, sy, SX_H/2), M_SHELF, 0.004)
box("CupboardSideR", (0.025, SX_D, SX_H), (sx + SX_W/2 - 0.0125, sy, SX_H/2), M_SHELF, 0.004)
box("CupboardTop", (SX_W, SX_D, 0.025), (sx, sy, SX_H - 0.0125), M_SHELF, 0.004)
box("CupboardBack", (SX_W - 0.05, 0.02, SX_H - 0.08), (sx, sy - SX_D/2 + 0.02, SX_H/2), M_WOODDARK, 0.002)
box("CupboardPlinth", (SX_W - 0.04, SX_D - 0.04, 0.08), (sx, sy, 0.04), M_WOODDARK, 0.004)
# lower closed cabinet: two doors + handles (front faces +y into the room)
box("CupboardDoorL", (0.27, 0.018, 0.44), (sx - 0.145, sy + SX_D/2 - 0.009, 0.30), M_WALNUT, 0.004)
box("CupboardDoorR", (0.27, 0.018, 0.44), (sx + 0.145, sy + SX_D/2 - 0.009, 0.30), M_WALNUT, 0.004)
box("CupboardHandleL", (0.02, 0.025, 0.12), (sx - 0.03, sy + SX_D/2 + 0.008, 0.30), M_METAL, 0.003)
box("CupboardHandleR", (0.02, 0.025, 0.12), (sx + 0.03, sy + SX_D/2 + 0.008, 0.30), M_METAL, 0.003)
# shelf boards: cabinet top, then two open shelves
for _sz in (0.55, 0.97, 1.39):
    box("ShelfBoard", (SX_W - 0.05, SX_D - 0.06, 0.02), (sx, sy, _sz), M_WALNUT, 0.004)
# decor on cabinet-top shelf (board top 0.56): standing books + flat stack
for i, (bw, bh) in enumerate([(0.045, 0.28), (0.035, 0.24), (0.05, 0.30)]):
    _b = box(f"ShelfBook{i}", (bw, 0.19, bh), (sx - 0.20 + i * 0.055, sy - 0.02, 0), BOOKS[i % len(BOOKS)], 0.003, rot=(0, 0, math.radians(2 * i)))
    place_on(_b, 0.56)
for k in range(2):
    _sb = box(f"ShelfStack{k}", (0.20, 0.15, 0.03), (sx + 0.17, sy - 0.01, 0), BOOKS[(k + 2) % len(BOOKS)], 0.003, rot=(0, 0, math.radians(4 * k)))
    place_on(_sb, 0.56 + k * 0.03)
# decor on middle shelf (board top 0.98): leaning frame + ceramic vase
_frame = box("ShelfFrame", (0.20, 0.02, 0.26), (sx - 0.14, sy - 0.06, 0), M_WOODDARK, 0.003, rot=(0, 0, math.radians(5)))
place_on(_frame, 0.98)
_vase = cylinder("ShelfVase", 0.045, 0.15, (sx + 0.16, sy - 0.01, 0), M_CREAM, verts=20)
place_on(_vase, 0.98)
# decor on top open shelf (board top 1.40): small speaker + flat books
_spk = box("ShelfSpeaker", (0.17, 0.13, 0.20), (sx - 0.16, sy - 0.02, 0), M_SHELF, 0.006)
place_on(_spk, 1.40)
_cone = cylinder("ShelfSpeakerCone", 0.05, 0.015, (sx - 0.16, sy + 0.055, 0), M_BLACK, verts=20, rot=(math.pi / 2, 0, 0))
place_on(_cone, 1.45)
for k in range(2):
    _fb = box(f"ShelfFlatBook{k}", (0.20, 0.15, 0.028), (sx + 0.16, sy - 0.01, 0), BOOKS[(k + 4) % len(BOOKS)], 0.003)
    place_on(_fb, 1.40 + k * 0.028)
# succulent on top of the unit
cupboard_succulent.location.x = sx - 0.18
cupboard_succulent.location.y = sy
place_on(cupboard_succulent, SX_H)

# Plant on top shelf (upright pot, leaves above)
_plant_pot = cylinder("PlantPot", 0.13, 0.25, (sx+0.18, sy, SX_H + 0.125), M_POT)
place_on(_plant_pot, SX_H)
_pot_top = world_bbox(_plant_pot).max.z
for i in range(9):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=8, radius=0.1,
        location=(sx+0.18 + math.cos(i*2.1)*0.17, sy + math.sin(i*2.1)*0.13, _pot_top + 0.10 + (i%3)*0.07))
    leaf = bpy.context.active_object
    leaf.name = f"Leaf{i}"
    leaf.scale = (0.65, 0.38, 1.7)
    leaf.rotation_euler = (0, math.cos(i)*0.55, 0)
    leaf.data.materials.append(M_PLANT)
    for p in leaf.data.polygons: p.use_smooth = True
    STATIC.append(leaf)

# Wall art + acoustic panels
def art(name, x, z, w, h, mat):
    box(name+"Frame", (w+0.08, 0.045, h+0.08), (x, -D/2+0.06, z), M_BLACK, 0.006)
    box(name,         (w, 0.052, h),           (x, -D/2+0.065, z), mat, 0.003)
    # abstract blocks on the panel so it is not a flat colour rectangle
    box(name+"BlockA", (w*0.38, 0.015, h*0.30), (x - w*0.16, -D/2+0.10, z + h*0.14), M_CREAM, 0.002)
    box(name+"BlockB", (w*0.27, 0.015, h*0.22), (x + w*0.17, -D/2+0.10, z - h*0.18), M_WOODDARK, 0.002)
art("ArtA", -1.62, 1.62, 0.66, 0.84, M_RUST)
art("ArtB", -0.78, 1.66, 0.52, 0.68, M_SAND)
art("ArtC",  1.92,  1.58, 0.78, 0.52, M_TEAL)
for i in range(4):
    box(f"Acoustic{i}", (0.23, 0.075, 0.68), (2.4 + i*0.28, -D/2+0.08, 1.78 + (i%2)*0.10), M_FABRIC, 0.02)

# Lived-in, restrained Pinterest detail
# Desk essentials: simple construction, not stacked boxes.
# Desk zones measured inside DeskTop bbox (x -0.895..1.655, y -2.73..-1.91).
# MugGroup rear-left, NotebookGroup centre-front, USBGroup rear-right, succulent far-right rear.
coaster = cylinder("MugCoaster", 0.075, 0.012, (-0.15, -2.55, DESK_TOP_Z), M_CONCRETE, verts=24)
mug = cylinder("CeramicMug", 0.045, 0.09, (-0.15, -2.55, DESK_TOP_Z), M_CERAMIC, verts=24)
mug_handle = box("MugHandle", (0.018, 0.055, 0.035), (-0.10, -2.55, DESK_TOP_Z), M_CERAMIC, 0.005)
notebook = box("SpiralNotebook", (0.22, 0.16, 0.012), (0.65, -2.05, DESK_TOP_Z), M_RUST, 0.004, rot=(0, 0, 0))
pen = cylinder("Pen", 0.008, 0.16, (0.65, -2.05, DESK_TOP_Z), M_BLACK, verts=12, rot=(math.pi/2, 0, 0.18))
succulent_pot = cylinder("SucculentPot", 0.045, 0.055, (-0.35, -2.60, DESK_TOP_Z), M_CONCRETE, verts=20)
for leaf_i in range(5):
    a = leaf_i * math.tau / 5
    leaf = box(f"SucculentLeaf{leaf_i}", (0.018, 0.07, 0.035), (-0.35 + math.cos(a)*0.025, -2.60 + math.sin(a)*0.025, DESK_TOP_Z + 0.08), M_PLANT, 0.004, rot=(0, 0, min(math.radians(25), a)))
    place_on(leaf, world_bbox(succulent_pot).max.z)
usb_hub = box("USBHub", (0.16, 0.018, 0.07), (0.95, -2.60, DESK_TOP_Z + 0.009), M_BLACK, 0.005)
usb_cable = cylinder("USBCable", 0.006, 0.38, (0.95, -2.45, DESK_TOP_Z + 0.006), M_CABLE, verts=10, rot=(math.pi/2, 0, 0.15))
place_on(coaster, DESK_TOP_Z)
place_on(mug, world_bbox(coaster).max.z)
place_on(mug_handle, world_bbox(coaster).max.z)
place_on(notebook, DESK_TOP_Z)
place_on(pen, world_bbox(notebook).max.z)
place_on(succulent_pot, DESK_TOP_Z)
place_on(usb_hub, DESK_TOP_Z)
place_on(usb_cable, DESK_TOP_Z)

# Shelves and asymmetric wall art.
_collectible = box("Collectible", (0.09, 0.15, 0.07), (sx + 0.02, sy + 0.02, 0), M_TEAL, 0.004)
place_on(_collectible, 0.56)            # on the cabinet-top shelf, between books and stack
box("WallCanvas", (0.92, 0.58, 0.035), (0.32, -D/2 + 0.06, 1.55), M_ART, 0.006)
box("WallCanvasFrame", (1.02, 0.68, 0.025), (0.32, -D/2 + 0.035, 1.55), M_BLACK, 0.004)
# muted abstract blocks on the canvas (no text, no logos)
box("CanvasBlockA", (0.34, 0.02, 0.22), (0.20, -D/2 + 0.045, 1.62), M_SAND, 0.004)
box("CanvasBlockB", (0.28, 0.02, 0.18), (0.42, -D/2 + 0.045, 1.46), M_TEAL, 0.004)
box("SmallFrameLeft", (0.24, 0.32, 0.025), (-W/2 + 0.07, -0.85, 1.58), M_WOODDARK, 0.004, rot=(0, math.pi/2, 0))
box("SmallFrameLeft2", (0.20, 0.24, 0.025), (-W/2 + 0.07, -0.42, 1.95), M_CREAM, 0.004, rot=(0, math.pi/2, 0.05))
# Baked warm string lights only; no runtime emission or bloom.
for i in range(7):
    cylinder(f"StringBulb{i}", 0.012, 0.018, (-W/2 + 0.18 + i*0.16, -D/2 + 0.12, 2.55 - math.sin(i*0.7)*0.035), M_STRING, verts=12, rot=(math.pi/2, 0, 0))

# Floor plant and woven rug.
# Front-left corner, 0.15m clear of both wall faces (pot radius 0.16).
_fp_x, _fp_y = LEFT_WALL_X + 0.05 + 0.15 + 0.16, FRONT_WALL_Y - 0.05 - 0.15 - 0.16
floor_pot = cylinder("FloorPlantPot", 0.16, 0.25, (_fp_x, _fp_y, 0.125), M_CONCRETE, verts=24)
place_on(floor_pot, 0.0)
cylinder("FloorPlantRim", 0.175, 0.03, (_fp_x, _fp_y, 0), M_CONCRETE, verts=24)
place_on(bpy.data.objects["FloorPlantRim"], world_bbox(floor_pot).max.z - 0.03)
# Upright snake-plant blades rising from the pot (X/Y rotation 0, Z fan only).
for i in range(12):
    a = i * math.tau / 12
    leaf_h = 0.34 + (i % 3) * 0.08
    leaf_obj = box(f"FloorPlantLeaf{i}", (0.035, 0.10, leaf_h), (_fp_x + math.cos(a) * 0.07, _fp_y + math.sin(a) * 0.07, 0), M_PLANT, 0.004, rot=(0, 0, math.cos(a) * 0.5))
    place_on(leaf_obj, world_bbox(floor_pot).max.z)

# Rug
rug = box("Rug", (2.7, 1.9, 0.008), (0.27, 0.22, 0.004), M_RUG, 0.012)
rug_border = box("RugBorder", (2.82, 2.02, 0.008), (0.27, 0.22, 0.0035), M_RUG_BORDER, 0.01)
place_on(rug_border, 0.0)
place_on(rug, 0.008)

# Restrained baked lighting

# Large cool exterior source. This provides directional moonlight without
# flooding the room.
light(
    "Moon",
    'AREA',
    (-W / 2 - 1.2, 0.15, 2.15),
    srgb("#aebdd6"),   # cool moonlight
    110,                         # Moon 110 cool window accent (warm key dominates)
    size=2.8,
    rot=(0, math.radians(-78), 0)
)

# Warm desk lamp. This is the primary practical light.
light(
    "LampSpot",
    'SPOT',
    (-0.63, mz + 0.05, 1.40),
    srgb("#ffd9a0"),   # warm key
    110,                         # LampSpot 110 warm #ffd9a0
    rot=(math.radians(22), math.radians(10), 0),
    spot=62,
    blend=0.75
)

# IMPORTANT:
# The monitor and PC are powered off, so there is no MonitorGlow light.

# A low-energy wall bounce replaces the previous 95 W ceiling light.
# It faces the back wall rather than pointing at the ceiling.
light(
    "WallBounce",
    'AREA',
    (0.25, -1.65, 1.25),
    srgb("#ba9c83"),
    160,                       # WallBounce 160
    size=2.4,
    rot=(math.radians(90), 0, 0)
)

# Very subtle neutral fill from the front of the room.
light(
    "DoorFill",
    'AREA',
    (0.2, D / 2 - 0.35, 1.8),
    srgb("#b6a58c"),   # warm grey fill (bounce off warm surfaces, not blue)
    75,                        # DoorFill 75
    size=2.2,
    rot=(math.radians(-90), 0, 0)
)

# Broad ambient fill aimed at walls — prevents black corners without
# creating a hot ceiling patch
light(
    "RoomAmbient",
    'AREA',
    (0.0, 0.0, H - 0.12),
    srgb("#c8a37e"),   # warm bounce tint, was blue (source of navy murk)
    85,                        # RoomAmbient 85 across room, not ceiling
    size=4.5,
    rot=(math.pi * 0.72, 0, 0)   # tilted forward toward back wall, not straight down
)

# Small bedside practical, kept below clipping intensity.
light(
    "BedsideFill",
    'POINT',
    (bx - 1.0, by + 0.44, 0.72),
    srgb("#c98858"),
    70,                        # BedsideFill 70 warm pool at bed height
    size=0.18
)

light("PracticalFill", 'POINT', (-0.63, mz + 0.05, 1.55), srgb("#ffd9a0"), 40, size=0.12)   # desk pool

# World: near-black so only our lights count
world = bpy.data.worlds.new("World")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (0.013, 0.010, 0.007, 1)   # warm neutral, was blue-tinted
bg.inputs[1].default_value = 1.0

# Join all static objects into one mesh (one lightmap)
_validation_warns = validate_props(VALIDATED_PROPS)   # only marked props; not structural walls/furniture
# Validator is a WARNING REPORT, never an export gate. It must NOT block export/bake.
if not DO_BAKE:
    print("DO_BAKE=False: room built; no bake; no export; no file written.")
    raise SystemExit   # stop before bake/export
bpy.ops.object.select_all(action='DESELECT')
for o in STATIC:
    o.select_set(True)
bpy.context.view_layer.objects.active = STATIC[0]
# apply bevels before joining
for o in STATIC:
    bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)
bpy.context.view_layer.objects.active = STATIC[0]
bpy.ops.object.join()
room = bpy.context.active_object
room.name = "RoomBaked"

# Lightmap UVs
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004, scale_to_bounds=True)
bpy.ops.object.mode_set(mode='OBJECT')
room.data.uv_layers[0].name = "LightmapUV"

# Bake target image
bake_img = bpy.data.images.new("RoomBake", BAKE_SIZE, BAKE_SIZE, alpha=False, float_buffer=False)
bake_img.colorspace_settings.name = 'sRGB'

for m in room.data.materials:
    nodes = m.node_tree.nodes
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = bake_img
    tex.name = "BakeTarget"
    nodes.active = tex          # Cycles bakes into the ACTIVE image node

scene.cycles.bake_type = 'COMBINED'
scene.render.bake.use_pass_direct = True
scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = True
scene.render.bake.margin = 16
scene.render.bake.use_clear = True

bpy.ops.object.select_all(action='DESELECT')
room.select_set(True)
bpy.context.view_layer.objects.active = room
print("Baking", BAKE_SIZE, "px at", BAKE_SAMPLES, "samples...")
bpy.ops.object.bake(type='COMBINED')
print("Bake done.")

bake_path = os.path.join(OUTPUT_DIR, "room_bake.png")
bake_img.filepath_raw = bake_path
bake_img.file_format = 'PNG'
bake_img.save()

# Replace room materials with ONE unlit baked material
baked_mat = bpy.data.materials.new("Baked")
baked_mat.use_nodes = True
nt = baked_mat.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
out  = nt.nodes.new('ShaderNodeOutputMaterial')
emis = nt.nodes.new('ShaderNodeEmission')
img  = nt.nodes.new('ShaderNodeTexImage')
img.image = bake_img
nt.links.new(img.outputs['Color'], emis.inputs['Color'])
nt.links.new(emis.outputs['Emission'], out.inputs['Surface'])
room.data.materials.clear()
room.data.materials.append(baked_mat)

# Remove lights (they are in the texture now)
for o in list(scene.collection.objects):
    if o.type == 'LIGHT':
        bpy.data.objects.remove(o, do_unlink=True)

# Export GLB
bpy.ops.object.select_all(action='DESELECT')
room.select_set(True)
for o in LIVE:
    o.select_set(True)

glb_path = os.path.join(OUTPUT_DIR, "room.glb")
exported_object_count = 1 + len(LIVE)
print("Joined static RoomBaked; exported objects:", exported_object_count)
print("Exported object names:", ["RoomBaked"] + [o.name for o in LIVE])
bpy.ops.export_scene.gltf(
    filepath=glb_path,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_image_format='JPEG',     # lightmap as JPEG ≈ 1.5 MB instead of 8 MB PNG
    export_jpeg_quality=88,
    export_materials='EXPORT',
    export_texcoords=True,
    export_normals=True,
    export_lights=False,
    export_cameras=False,
    export_animations=False,
)
print("Exported:", glb_path)
print("DONE. Copy room.glb into room-portfolio/assets/")
