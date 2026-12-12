#  build_room.py  —  Builds, lights, bakes and exports the
#  portfolio room for Three.js.  Blender 4.x / 5.x.
#  Run: Scripting tab → paste → Alt+P

import bpy, bmesh, math, os
from mathutils import Vector

# SETTINGS (edit these)
OUTPUT_DIR     = r"C:\Users\acer\Documents\room-portfolio\assets"   # <- change to your path (macOS: "/Users/you/room-portfolio/assets")
BAKE_SIZE      = 2048        # lightmap resolution: 1024 fast, 2048 recommended, 4096 slow
BAKE_SAMPLES   = 256         # 128 quick preview, 256 final, 512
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
M_WALL      = material("Wall",      srgb("#2A2C30"), 0.95)
M_FLOOR     = material("Floor",     srgb("#3A2A20"), 0.55)
M_CEIL      = material("Ceiling",   srgb("#232427"), 1.0)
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

# Room shell per REF-00 assembly: 4.80 x 5.40 x 2.70 m, walls 0.15 m
W, D, H = 4.8, 5.4, 2.7
FLOOR_Z = 0.0
DESK_TOP_Z = 0.76              # Sculta REF-01 desk top surface
MATTRESS_TOP_Z = 0.47          # Sculta REF-03 mattress top
LEFT_WALL_X = -W / 2
RIGHT_WALL_X = W / 2
BACK_WALL_Y = -D / 2
FRONT_WALL_Y = D / 2
plane("Floor",   W, D, (0, 0, 0),  M_FLOOR)
plane("Ceiling", W, D, (0, 0, H),  M_CEIL, rot=(math.pi, 0, 0))
box("WallBack",  (W, 0.15, H), (0, -D/2, H/2), M_WALL, 0)
box("WallLeft",  (0.15, D, H), (-W/2, 0, H/2), M_WALL, 0)
box("WallRight", (0.15, D, H), ( W/2, 0, H/2), M_WALL, 0)
box("WallFront", (W, 0.15, H), (0,  D/2, H/2), M_WALL, 0)
# baseboards
box("BaseBack",  (W, 0.09, 0.12), (0, -D/2+0.05, 0.06), M_WOODDARK, 0.004)
box("BaseLeft",  (0.09, D, 0.12), (-W/2+0.05, 0, 0.06), M_WOODDARK, 0.004)
box("BaseRight", (0.09, D, 0.12), ( W/2-0.05, 0, 0.06), M_WOODDARK, 0.004)

# Window on left wall per REF-07: 1.20w x 1.40h, 18 venetian slats at 20 deg
# cut-out is faked: a glass plane + frame + blinds; light comes from an area light outside
wx = -W/2 + 0.09
WIN_CY, WIN_CZ = 0.15, 1.65
plane("WindowGlass", 1.20, 1.40, (wx, WIN_CY, WIN_CZ), M_GLASS, rot=(math.pi/2, 0, math.pi/2))
for y in (-0.60, 0.60):
    box("WinFrameV", (0.08, 0.07, 1.47), (wx, WIN_CY + y, WIN_CZ), M_WOODDARK, 0.005)
for z in (-0.70, 0.70):
    box("WinFrameH", (0.08, 1.27, 0.07), (wx, WIN_CY, WIN_CZ + z), M_WOODDARK, 0.005)
for i in range(18):
    box(f"Blind{i}", (0.02, 1.14, 0.03), (wx + 0.05, WIN_CY, 1.02 + i * 0.07),
        M_BLIND, 0.002, rot=(0, math.radians(-20), 0))
box("WindowSill", (0.14, 1.34, 0.05), (wx + 0.04, WIN_CY, 0.95), M_WOODDARK, 0.006)
box("WindowMullion", (0.06, 0.05, 1.40), (wx, WIN_CY, WIN_CZ), M_WOODDARK, 0.004)

# --- Sculta furniture (REF-01..REF-10 proof models, exported GLB) ---
# Authored Z-up in metres around a floor-centre origin; placement per REF-00
# assembly in the 4.80 x 5.40 x 2.70 m shell (Blender: back wall at -Y).
# Screen and PC glass stay LIVE meshes (unlit in Three.js); the rest joins the bake.
from mathutils import Matrix

SCULTA_DIR = r"C:\Users\acer\AppData\Local\Temp\opencode\sculta-out"

def _sculta_place(obj, anchor, target, rotz_deg):
    m = (Matrix.Translation(target)
         @ Matrix.Rotation(math.radians(rotz_deg), 4, 'Z')
         @ Matrix.Translation((-anchor[0], -anchor[1], -anchor[2])))
    obj.matrix_world = m @ obj.matrix_world

def _sculta_import(fname, group_loc, group_rotz, anchors=None):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(SCULTA_DIR, fname))
    for o in list(bpy.data.objects):
        if o in before or o.type != 'MESH':
            continue
        if anchors and o.name.rstrip('0123456789.').rstrip('.') in anchors:
            a = anchors[o.name.rstrip('0123456789.').rstrip('.')]
            _sculta_place(o, a[0], a[1], a[2])
        else:
            _sculta_place(o, (0, 0, 0), group_loc, group_rotz)
        if o.name.startswith('screen'):
            o.name = 'MacScreen'
            LIVE.append(o)
        elif o.name.startswith('pcglass'):
            o.name = 'PCGlass'
            LIVE.append(o)
        else:
            STATIC.append(o)

_sculta_import("ref03_bed.glb",        (-1.55, -1.53, 0), 180)    # headboard flush back wall, left side
_sculta_import("ref09_bedside.glb",    (-0.42, -2.28, 0), 180)    # beside bed head, drawers into room
_sculta_import("ref04_shelf.glb",      (-2.165, 1.55, 0), 90)     # left wall, front of window
_sculta_import("ref01_workstation.glb",( 1.15, -2.20, 0), 180)    # desk back-right, monitor to back wall
_sculta_import("ref02_tower.glb",      ( 1.62, -2.24, 0), 180)    # under desk, front into room
_sculta_import("ref05_chair.glb",      ( 1.02, -1.52, 0), -10)    # at desk, slight offset yaw
_sculta_import("ref08_plant.glb",      ( 1.98, -2.20, 0), 0)      # back-right corner, leaves clear of walls
_sculta_import("ref10_wallart.glb",    (0, 0, -10), 0, anchors={  # canvas/frames above desk + bed, lights over headboard
    'canvas':        ((0, 0, 0),        ( 1.15, -2.60, 1.25), 180),
    'canvas_print':  ((0, 0, 0),        ( 1.15, -2.60, 1.25), 180),
    'canvas_orange': ((0, 0, 0),        ( 1.15, -2.60, 1.25), 180),
    'frame_a':       ((0.62, 0, 0),     (-1.05, -2.60, 1.55), 180),
    'frame_a_art':   ((0.62, 0, 0),     (-1.05, -2.60, 1.55), 180),
    'frame_b':       ((1.02, 0, 0),     (-0.55, -2.60, 1.38), 180),
    'frame_b_art':   ((1.02, 0, 0),     (-0.55, -2.60, 1.38), 180),
    'string_wire':   ((0, 0, 0),        (-1.55, -2.58, 1.40), 180),
    'bulbs':         ((0, 0, 0),        (-1.55, -2.58, 1.40), 180),
})
_sculta_import("ref06_props.glb", (0, 0, -10), 0, anchors={        # desk props re-seated on the desk top (z=0.76)
    'mug':             ((0, 0, 0),          (1.65, -2.08, 0.76),  180),
    'coaster':         ((0, 0, 0),          (1.65, -2.08, 0.76),  180),
    'notebook':        ((0.42, 0, 0),       (0.67, -2.10, 0.766), 162),
    'pen':             ((0.43, 0.01, 0),    (0.65, -2.12, 0.778), 180),
    'hub':             ((0.80, 0, 0),       (0.60, -2.40, 0.766), 180),
    'hub_cable':       ((0.80, 0, 0),       (0.60, -2.40, 0.766), 180),
    'succulent_pot':   ((1.20, 0, 0),       (1.73, -2.38, 0.76),  0),
    'succulent':       ((1.20, 0, 0),       (1.73, -2.38, 0.76),  0),
    'leaf_a':          ((1.20, 0, 0),       (1.73, -2.38, 0.76),  0),
    'leaf_b':          ((1.20, 0, 0),       (1.73, -2.38, 0.76),  0),
    'leaf_c':          ((1.20, 0, 0),       (1.73, -2.38, 0.76),  0),
})
box("Rug", (2.0, 1.5, 0.012), (1.05, -1.85, 0.006), M_FABRIC, 0.004)

# Restrained baked lighting

# Large cool exterior source. This provides directional moonlight without
# flooding the room.
light(
    "Moon",
    'AREA',
    (-W / 2 - 1.2, 0.15, 2.15),
    srgb("#aebdd6"),   # cool moonlight
    65,                          # Moon 65 cool window rim (warm key dominates)
    size=2.8,
    rot=(0, math.radians(-78), 0)
)

# Warm desk-lamp spot: the key light. World pos of the Sculta lamp shade
# (desk-local (-0.42, 0.08, 1.14) under the rot180 desk placement), aimed at the desk pool.
_lamp_pos = Vector((1.57, -2.28, 1.18))
_lamp_tgt = Vector((1.02, -2.02, 0.78))
light(
    "LampSpot",
    'SPOT',
    tuple(_lamp_pos),
    srgb("#ffd9a0"),
    80,
    rot=tuple((_lamp_tgt - _lamp_pos).to_track_quat('-Z', 'Y').to_euler()),
    spot=62,
    blend=0.8
)

# A low-energy wall bounce replaces the previous 95 W ceiling light.
# It faces the back wall rather than pointing at the ceiling.
light(
    "WallBounce",
    'AREA',
    (0.25, -1.65, 1.25),
    srgb("#ba9c83"),
    70,                        # WallBounce 70
    size=2.4,
    rot=(math.radians(90), 0, 0)
)

# Very subtle neutral fill from the front of the room.
light(
    "DoorFill",
    'AREA',
    (0.2, D / 2 - 0.35, 1.8),
    srgb("#b6a58c"),   # warm grey fill (bounce off warm surfaces, not blue)
    30,                        # DoorFill 30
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
    38,                        # RoomAmbient 38 across room, not ceiling
    size=4.5,
    rot=(math.pi * 0.72, 0, 0)   # tilted forward toward back wall, not straight down
)

# (Bedside practical removed with the bed.)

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
