# Passe un Modele dans Blender : objets, matières, studio, rendu Cycles.
import bpy, math, os, sys
import numpy as np
from mathutils import Matrix, Vector
from outils import MATIERES, srgb

C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # y vers le haut -> z vers le haut
C3 = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)
FOND = (0.0015, 0.0024, 0.0048)    # #05080F en linéaire
CLAIR = os.environ.get('HC_CLAIR') == '1'   # mode clair : studio blanc, fond transparent (posé ensuite par sortie.py)


def v(x, y, z): return Vector((x, -z, y))


def scene(w=1200, h=750, spp=32, transparent=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; c = s.cycles
    c.device = 'CPU'; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = .02
    c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'
    c.max_bounces = 8; c.diffuse_bounces = 3; c.glossy_bounces = 4; c.transparent_max_bounces = 12; c.transmission_bounces = 4
    c.caustics_reflective = False; c.caustics_refractive = False; c.sample_clamp_indirect = 6
    transparent = transparent or CLAIR
    r = s.render; r.resolution_x = w; r.resolution_y = h; r.resolution_percentage = 100; r.use_persistent_data = True
    r.film_transparent = transparent
    s.view_settings.view_transform = 'AgX'; s.view_settings.look = 'AgX - Medium High Contrast'
    r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    m = bpy.data.worlds.new('monde'); s.world = m; m.use_nodes = True
    m.node_tree.nodes['Background'].inputs[0].default_value = (*FOND, 1)
    if CLAIR:
        # Plafond blanc, murs gris-bleu clair : le métal sombre garde des reflets variés.
        s.view_settings.look = 'None'; s.view_settings.view_transform = 'Khronos PBR Neutral'
        nt = m.node_tree; n = nt.nodes; t = n.new('ShaderNodeTexCoord'); x = n.new('ShaderNodeSeparateXYZ'); q = n.new('ShaderNodeValToRGB')
        nt.links.new(t.outputs['Generated'], x.inputs[0]); nt.links.new(x.outputs['Z'], q.inputs[0])
        e = q.color_ramp.elements; e[0].position = .0; e[0].color = (.30, .36, .47, 1); e[1].position = .75; e[1].color = (.92, .96, 1, 1)
        nt.links.new(q.outputs[0], n['Background'].inputs[0]); n['Background'].inputs[1].default_value = .85
        c.max_bounces = 6; c.diffuse_bounces = 2; c.glossy_bounces = 3
        if spp <= 14: c.adaptive_threshold = .05     # film : l'image bouge, un calcul plus rapide suffit
    MATS.clear()
    return s


MATS = {}
IMAGES = {}


def matiere(nom):
    if nom in MATS: return MATS[nom]
    m = bpy.data.materials.new(nom); m.use_nodes = True; nt = m.node_tree; nd = nt.nodes; L = nt.links; b = nd['Principled BSDF']
    if nom.startswith('img'):
        genre, im = nom.split(':'); d = dict(col='#FFFFFF', m=0, r=.5)
        i = nd.new('ShaderNodeTexImage'); i.image = bpy.data.images.load(IMAGES[im]); i.interpolation = 'Cubic'
        L.new(i.outputs[0], b.inputs['Base Color'])
        if 't' in genre[3:]: L.new(i.outputs[1], b.inputs['Alpha'])
        if 'e' in genre[3:]:
            L.new(i.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1.6
        b.inputs['Roughness'].default_value = .42; MATS[nom] = m; return m
    d = MATIERES[nom]; col = srgb(d['col'])
    a = nd.new('ShaderNodeAttribute'); a.attribute_name = 'Col'
    if d.get('verre'):
        nd.remove(b); t = nd.new('ShaderNodeBsdfTransparent'); t.inputs[0].default_value = (.80, .86, .92, 1)
        g = nd.new('ShaderNodeBsdfGlossy'); g.inputs[1].default_value = .02
        # Vitre fine : reflet sur la face d'entrée seulement (sinon tout devient noir en vue rasante).
        f = nd.new('ShaderNodeFresnel'); f.inputs[0].default_value = 1.38; x = nd.new('ShaderNodeMixShader')
        q = nd.new('ShaderNodeNewGeometry'); k = nd.new('ShaderNodeMath'); k.operation = 'MULTIPLY_ADD'; k.inputs[1].default_value = -1; k.inputs[2].default_value = 1
        j = nd.new('ShaderNodeMath'); j.operation = 'MULTIPLY'; L.new(q.outputs['Backfacing'], k.inputs[0]); L.new(k.outputs[0], j.inputs[0]); L.new(f.outputs[0], j.inputs[1])
        L.new(j.outputs[0], x.inputs[0]); L.new(t.outputs[0], x.inputs[1]); L.new(g.outputs[0], x.inputs[2]); L.new(x.outputs[0], nd['Material Output'].inputs[0])
        MATS[nom] = m; return m
    L.new(a.outputs[0], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = d['r']; b.inputs['Metallic'].default_value = d['m']
    if d.get('e'):
        L.new(a.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 0; m['led'] = d['e']
    if nom in ('graphite', 'graphite2', 'alu', 'alu_sable', 'argent', 'noir', 'gris'):
        # Grain très fin du métal sablé ou du plastique moulé.
        n = nd.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 900; n.inputs['Detail'].default_value = 2
        t = nd.new('ShaderNodeTexCoord'); L.new(t.outputs['Object'], n.inputs['Vector'])
        u = nd.new('ShaderNodeBump'); u.inputs['Strength'].default_value = .05; u.inputs['Distance'].default_value = .001
        L.new(n.outputs[0], u.inputs['Height']); L.new(u.outputs[0], b.inputs['Normal'])
    if nom in ('pcb', 'pcb2', 'puce'): b.inputs['Coat Weight'].default_value = .3; b.inputs['Coat Roughness'].default_value = .25
    MATS[nom] = m; return m


def leds(k):
    for m in MATS.values():
        if m.get('led'): m.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = k * m['led']


def objets(mod, echelle=1.0):
    """Crée les objets. Renvoie { couche: vide parent }, { rotor: vide }."""
    IMAGES.update(mod.images)
    couches, rotors = {}, {}
    col = bpy.context.scene.collection

    def vide(nom, parent=None):
        e = bpy.data.objects.new(nom, None); col.objects.link(e)
        if parent: e.parent = parent
        return e
    for (couche, piece, rotor, mat), L in mod.lots.items():
        if mat == 'halo': continue
        P = np.concatenate(L['P']) * echelle; N = np.concatenate(L['N']); T = np.concatenate(L['T']); Cc = np.concatenate(L['C'])
        if couche not in couches: couches[couche] = vide('C_' + couche)
        parent = couches[couche]; dec = np.zeros(3)
        if rotor:
            r = mod.rotors[rotor]
            if rotor not in rotors:
                e = vide('R_' + rotor, parent); dec = r['c'] * echelle
                e.location = v(*dec); rotors[rotor] = e; e['axe'] = [float(q) for q in C3 @ r['a']]; e['v'] = float(r['v'])
            parent = rotors[rotor]; dec = r['c'] * echelle
        P = (P - dec) @ C3.T; N = N @ C3.T
        me = bpy.data.meshes.new('m'); n = len(P); t = len(T)
        me.vertices.add(n); me.vertices.foreach_set('co', P.astype(np.float32).ravel())
        me.loops.add(t * 3); me.loops.foreach_set('vertex_index', T.astype(np.int32).ravel())
        me.polygons.add(t); me.polygons.foreach_set('loop_start', np.arange(0, t * 3, 3, dtype=np.int32))
        me.polygons.foreach_set('use_smooth', np.ones(t, bool)); me.update()
        me.normals_split_custom_set_from_vertices(N.tolist())
        if ':' in mat:
            U = np.concatenate(L['U']); u = me.uv_layers.new(name='UV'); u.data.foreach_set('uv', U[T.ravel()].astype(np.float32).ravel())
        else:
            base = srgb(MATIERES[mat]['col']); c = np.where(Cc[:, :1] < 0, base[None], Cc)
            a = me.attributes.new('Col', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.c_[c, np.ones(n)].astype(np.float32).ravel())
        me.materials.append(matiere(mat))
        o = bpy.data.objects.new('%s|%s|%s' % (couche, piece, mat), me); col.objects.link(o); o.parent = parent
        o['piece'] = piece or ''; o['couche'] = couche; o['mat'] = mat
        if MATIERES.get(mat, {}).get('verre'): o.visible_shadow = False
    return couches, rotors


def tourner(rotors, a):
    for e in rotors.values():
        e.rotation_mode = 'AXIS_ANGLE'; x = e['axe']; e.rotation_axis_angle = (a * e['v'], x[0], x[1], x[2])


def zone(nom, pos, vers, taille, force, couleur=(1, 1, 1), haut=None, reflet=True, cam=False):
    l = bpy.data.lights.new(nom, 'AREA'); l.energy = force; l.color = couleur; l.size = taille
    if haut: l.shape = 'RECTANGLE'; l.size_y = haut
    o = bpy.data.objects.new(nom, l); bpy.context.scene.collection.objects.link(o); o.location = v(*pos)
    o.rotation_euler = (v(*vers) - v(*pos)).to_track_quat('-Z', 'Y').to_euler(); o.visible_camera = cam; o.visible_glossy = reflet
    return o


def sol_clair(y):
    """Sol du mode clair : il ne garde que l'ombre et un léger reflet, le reste est transparent."""
    def plan(nom, h):
        me = bpy.data.meshes.new(nom); me.from_pydata([(-100, -100, 0), (100, -100, 0), (100, 100, 0), (-100, 100, 0)], [], [(0, 1, 2, 3)])
        o = bpy.data.objects.new(nom, me); bpy.context.scene.collection.objects.link(o); o.location = (0, 0, h)
        m = bpy.data.materials.new(nom); m.use_nodes = True; me.materials.append(m); return o, m.node_tree
    o, nt = plan('sol', y); o.is_shadow_catcher = True; nt.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.8, .83, .9, 1); nt.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0
    return o


def sol(y, rug=.28, col=(.0035, .0055, .011)):
    if CLAIR: return sol_clair(y)
    me = bpy.data.meshes.new('sol'); me.from_pydata([(-100, -100, 0), (100, -100, 0), (100, 100, 0), (-100, 100, 0)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new('sol', me); bpy.context.scene.collection.objects.link(o); o.location = (0, 0, y)
    m = bpy.data.materials.new('sol'); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*col, 1); b.inputs['Roughness'].default_value = rug; b.inputs['Specular IOR Level'].default_value = .5
    me.materials.append(m); return o


def camera(yaw, pitch, dist, vers=(0, 0, 0), fov=30, dx=0, dy=0):
    s = bpy.context.scene
    if not s.camera:
        o = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(o); s.camera = o
    o = s.camera; o.data.angle = math.radians(fov); o.data.shift_x = dx; o.data.shift_y = dy; o.data.clip_end = 1000
    p = np.array(vers) + dist * np.array([-math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)])
    o.location = v(*p); o.rotation_euler = (v(*vers) - v(*p)).to_track_quat('-Z', 'Y').to_euler(); return o


def rendre(chemin, expo=0):
    s = bpy.context.scene; s.view_settings.exposure = expo; s.render.filepath = chemin; bpy.ops.render.render(write_still=True)


def studio_produit(R=1.6, cible=(0, 0, 0), k=1.0):
    """Éclairage d'une pièce seule : grandes boîtes à lumière, contre-jours froids, face bien lisible."""
    k = k * R * R
    zone('haut', (-1.0 * R, 3.6 * R, 1.4 * R), cible, 3.0 * R, 150 * k, (.95, .97, 1), 3.6 * R)
    zone('face', (-1.8 * R, 1.0 * R, 5.0 * R), cible, 3.4 * R, 120 * k, (.95, .97, 1), 2.2 * R)
    zone('face2', (3.2 * R, 2.2 * R, 3.8 * R), cible, 1.0 * R, 46 * k, (.80, .89, 1), 3.0 * R)
    zone('gauche', (-3.8 * R, .6 * R, .4 * R), cible, 1.0 * R, 46 * k, (.72, .84, 1), 3.6 * R)
    zone('droite', (3.6 * R, 1.2 * R, -1.4 * R), cible, .8 * R, 95 * k, (.38, .60, 1), 3.6 * R)
    zone('arriere', (-1.4 * R, 2.0 * R, -3.6 * R), cible, 1.0 * R, 90 * k, (.40, .62, 1), 3.6 * R)
