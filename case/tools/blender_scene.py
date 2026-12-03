"""Blender side of render_blender.py: import the part STLs, give them materials, light and render.

    blender -b --factory-startup -P blender_scene.py -- parts.json out.png <exploded 0|1>
"""
import json
import math
import sys

import bpy
from mathutils import Vector

manifest_path, out_path, exploded = sys.argv[sys.argv.index("--") + 1:][:3]
exploded = exploded == "1"
SCALE = 0.01                      # mm -> scene units (1 unit = 10 cm keeps the light sizes sensible)

MATERIALS = {  # base colour, roughness, metallic
    "case": ((0.10, 0.105, 0.12), 0.55, 0.0),
    "pcb": ((0.02, 0.16, 0.07), 0.45, 0.0),
    "esp32": ((0.05, 0.10, 0.25), 0.4, 0.0),
    "display": ((0.01, 0.03, 0.09), 0.12, 0.0),
    "metal": ((0.65, 0.66, 0.70), 0.3, 1.0),
    "switch": ((0.05, 0.05, 0.06), 0.5, 0.0),
    "keycap": ((0.80, 0.78, 0.92), 0.45, 0.0),
    "knob": ((0.06, 0.06, 0.07), 0.35, 0.3),
}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    colour, rough, metal = MATERIALS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*colour, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    return m


objects = []
for part in json.load(open(manifest_path)):
    bpy.ops.wm.stl_import(filepath=part["file"])
    ob = bpy.context.selected_objects[0]
    ob.name = part["name"]
    ob.scale = (SCALE, SCALE, SCALE)
    ob.location.z = (part["lift"] if exploded else 0) * SCALE
    mesh = ob.data
    mesh.materials.append(material(part["material"]))
    mesh.set_sharp_from_angle(angle=math.radians(35))
    for poly in mesh.polygons:
        poly.use_smooth = True
    objects.append(ob)

bpy.context.view_layer.update()
lo = Vector((min((ob.matrix_world @ Vector(c))[i] for ob in objects for c in ob.bound_box) for i in range(3)))
hi = Vector((max((ob.matrix_world @ Vector(c))[i] for ob in objects for c in ob.bound_box) for i in range(3)))
centre, size = (lo + hi) / 2, (hi - lo).length

target = bpy.data.objects.new("target", None)
target.location = centre - Vector((0, 0.04 * size, 0))  # aim a little towards the front so the near corner stays in frame
scene.collection.objects.link(target)

cam = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
cam.data.lens = 70
direction = Vector((-0.62, -1.0, 0.95 if not exploded else 0.7)).normalized()
cam.location = centre + direction * size * (2.6 if not exploded else 3.0)
track = cam.constraints.new("TRACK_TO")
track.target, track.track_axis, track.up_axis = target, "TRACK_NEGATIVE_Z", "UP_Y"
scene.collection.objects.link(cam)
scene.camera = cam


def area_light(name, loc, energy, size_):
    light = bpy.data.objects.new(name, bpy.data.lights.new(name, "AREA"))
    light.data.energy, light.data.size = energy, size_
    light.location = centre + Vector(loc)
    c = light.constraints.new("TRACK_TO")
    c.target, c.track_axis, c.up_axis = target, "TRACK_NEGATIVE_Z", "UP_Y"
    scene.collection.objects.link(light)


area_light("key", (-1.2, -1.0, 1.6), 60, 1.2)
area_light("fill", (1.4, -0.6, 0.6), 15, 1.5)
area_light("rim", (0.4, 1.4, 1.2), 35, 1.0)

world = bpy.data.worlds.new("world")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.9, 0.9, 0.92, 1)
world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.25
scene.world = world

# floor that only catches shadows, so the picture keeps a transparent background
bpy.ops.mesh.primitive_plane_add(size=20, location=(centre.x, centre.y, lo.z))
bpy.context.object.is_shadow_catcher = True

scene.render.engine = "CYCLES"
scene.cycles.samples = 96
scene.cycles.use_denoising = True
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 1600, 1100
scene.view_settings.view_transform = "AgX"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.filepath = out_path
bpy.ops.render.render(write_still=True)
