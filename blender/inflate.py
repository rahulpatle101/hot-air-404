# Generates inflated foil-balloon digits from Geist Black using a cloth pressure sim.
# Run: "/Applications/Blender 2.app/Contents/MacOS/Blender" -b -P blender/inflate.py -- <root>
import bpy, sys, os, math
root = sys.argv[sys.argv.index("--") + 1]
font_path = os.path.join(root, "node_modules/geist/dist/fonts/geist-sans/Geist-Black.ttf")
out_dir = os.path.join(root, "public/models")
preview_dir = os.path.join(root, "blender")
FRAMES = int(os.environ.get("FRAMES", 22))
PRESSURE = float(os.environ.get("PRESSURE", 6.0))

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def make_digit(ch):
    reset()
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, FRAMES
    font = bpy.data.fonts.load(font_path)
    cu = bpy.data.curves.new(ch, "FONT"); cu.body = ch; cu.font = font
    cu.size = 1.0; cu.extrude = 0.03; cu.resolution_u = 8
    cu.align_x = "CENTER"; cu.align_y = "CENTER"
    ob = bpy.data.objects.new(ch, cu); sc.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.convert(target="MESH")
    rm = ob.modifiers.new("remesh", "REMESH"); rm.mode = "VOXEL"; rm.voxel_size = float(os.environ.get("VOXEL", 0.009))
    bpy.ops.object.modifier_apply(modifier="remesh")
    cl = ob.modifiers.new("cloth", "CLOTH"); s = cl.settings
    s.quality = 8; s.mass = 0.2
    s.tension_stiffness = s.compression_stiffness = 12
    s.shear_stiffness = 6; s.bending_stiffness = 0.2
    s.use_pressure = True; s.uniform_pressure_force = PRESSURE
    s.effector_weights.gravity = 0.0
    cl.collision_settings.use_self_collision = False
    cl.point_cache.frame_start, cl.point_cache.frame_end = 1, FRAMES
    for f in range(1, FRAMES + 1): sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    res = bpy.data.objects.new("digit_" + ch, me); sc.collection.objects.link(res)
    bpy.data.objects.remove(ob)
    bpy.context.view_layer.objects.active = res; res.select_set(True)
    dec = res.modifiers.new("dec", "DECIMATE"); dec.ratio = float(os.environ.get("DEC", 0.4))
    bpy.ops.object.modifier_apply(modifier="dec")
    bpy.ops.object.origin_set(type="ORIGIN_GEOMETRY", center="BOUNDS")
    res.location = (0, 0, 0)
    bpy.ops.object.shade_smooth()
    # stand upright: text lies in XY, glTF is Y-up so XY plane stays facing +Z after export
    bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, f"digit_{ch}.glb"),
        use_selection=True, export_apply=True, export_normals=True, export_materials="NONE")
    print("EXPORTED", ch, len(me.polygons), "faces", tuple(round(d, 3) for d in res.dimensions))
    res.rotation_euler = (math.radians(90), 0, 0)  # stand up for preview only (export already done)
    # preview render
    cam = bpy.data.cameras.new("cam"); co = bpy.data.objects.new("cam", cam); sc.collection.objects.link(co)
    co.location = (0.9, -2.4, 0.5); sc.camera = co
    tc = co.constraints.new("TRACK_TO"); tc.target = res; tc.track_axis = "TRACK_NEGATIVE_Z"; tc.up_axis = "UP_Y"
    cam.lens = 70
    sc.render.engine = "BLENDER_WORKBENCH"; sc.display.shading.light = "MATCAP"
    sc.render.resolution_x = sc.render.resolution_y = 400
    sc.render.filepath = os.path.join(preview_dir, f"preview_{ch}.png")
    bpy.ops.render.render(write_still=True)

for ch in ["4", "0"]:
    make_digit(ch)
