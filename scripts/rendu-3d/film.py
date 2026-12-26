# Le film de l'accueil : le PC s'ouvre, se démonte, se remonte et s'allume (84 images de 1600 x 800).
# Lancer :  python film.py            toutes les images (reprend où il s'était arrêté)
#           python film.py tel         série du téléphone (640 x 800)
#           python film.py essai 0 34  quelques images en petit
import sys, os, math, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import blend
from blend import bpy, v, zone, Matrix, Vector
from outils import Modele
from tour import tour

TRAVAIL = os.environ.get('HC_RENDU', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'travail'))   # images brutes, à ne pas publier
N = 84
EXPO = .28 if blend.CLAIR else .95
# Écart de chaque couche quand le PC est démonté (1 = 100 mm). Vitre côté x < 0.
OUVERT = dict(cpu=(-1.30, 0, 0), ram=(-1.70, .10, .40), ssd=(-1.05, -.06, 0), ssdHeat=(-1.65, -.06, 0), psu=(0, .02, -2.45),
              gpu=(-2.70, .12, 1.75), gpuShroud=(-3.30, .12, 1.75), gpuBack=(-2.10, .12, 1.75), cool=(-2.60, .30, -.75), coolFan=(-2.60, .30, .02),
              exhaust=(0, .62, -1.75), frontFans=(0, 0, 1.10), front=(0, 0, 2.10), roof=(0, 1.0, 0), shroud=(0, 0, 0))
# La carte graphique se tourne pour montrer ses ventilateurs : axe avant-arrière qui passe par son centre.
CENTRE_GPU, TOURNE = (-.54, .10, 0), math.radians(-66)
SORT = ['front', 'frontFans', 'roof', 'gpuBack', 'gpu', 'gpuShroud', 'coolFan', 'cool', 'shroud', 'psu', 'ram', 'exhaust', 'ssdHeat', 'ssd', 'cpu']
ENTRE = ['cpu', 'ram', 'ssd', 'ssdHeat', 'cool', 'coolFan', 'psu', 'shroud', 'gpu', 'gpuShroud', 'gpuBack', 'exhaust', 'frontFans', 'front', 'roof']


def doux(x): x = max(0, min(1, x)); return x * x * x * (x * (6 * x - 15) + 10)
def mixe(a, b, t): return a + (b - a) * t
def seg(f, a, b): return doux((f - a) / (b - a))


class Film:
    def __init__(s, w, h, spp, mode='air', sol=True, transparent=False, construire=None):
        blend.scene(w, h, spp, transparent)
        m = Modele(fin=1); construire(m) if construire else tour(m, mode=mode, cables=True, cache=True)
        s.c, s.r = blend.objets(m, .01)
        if sol: s.sol = blend.sol(-2.42, .30)
        k = s.lum = {}
        vitre = [o for o in s.c['door'].children_recursive if o.get('mat') == 'verre'] if 'door' in s.c else []
        # Grande boîte à lumière au-dessus, face douce, deux contre-jours bleus.
        k['haut'] = zone('haut', (-3.2, 7.4, 2.6), (0, 0, 0), 5.2, 1150, (.90, .95, 1), 3.4)
        k['face'] = zone('face', (-8.5, 2.4, 6.5), (0, 0, 0), 3.4, 1350, (.84, .91, 1), 5.0, reflet=False)
        k['avant'] = zone('avant', (1.6, 3.0, 9.5), (0, .2, 0), 2.2, 900, (.74, .85, 1), 5.0)
        k['bord'] = zone('bord', (5.6, 3.6, -3.6), (0, .3, 0), 1.4, 1300, (.22, .44, 1), 6.0)
        k['bord2'] = zone('bord2', (-5.4, 2.8, -5.6), (0, .3, 0), 1.2, 1100, (.18, .40, 1), 5.0)
        # Les boîtes ne se voient pas en rectangle dans la vitre, ni en tache sur le sol.
        for n in ('haut', 'face', 'avant'): sauf(k[n], vitre)
        for n in ('bord', 'bord2'): sauf(k[n], vitre + ([s.sol] if sol else []))
        # Reflet long et doux, réservé à la vitre.
        k['reflet'] = reflet('reflet', (-7.5, 3.4, -4.6), (-1.0, .3, 0), 3.4, 9.0, 60); seulement(k['reflet'], vitre)
        if blend.CLAIR:
            studio_clair(s, vitre)
        elif sol:
            # Lueur au fond du studio : elle se reflète sur le sol et détache la silhouette du PC.
            k['fond'] = reflet('fond', (4.5, 1.6, -9), (0, 0, 0), 17, 4.4, 620, (.10, .30, 1)); seulement(k['fond'], [s.sol])
            s.lueur = lueur()
        # Lumière des bandes LED à l'intérieur du boîtier.
        k['dedans'] = zone('dedans', (-.30, 2.16, -.1), (.55, -1, -.5), .35, 0, (.62, .80, 1) if blend.CLAIR else (.34, .58, 1), 3.4, reflet=False)
        k['dedans2'] = zone('dedans2', (-.86, -1.20, .3), (.9, .8, -.6), .14, 0, (.55, .75, 1), 3.0, reflet=False)

    def pose(s, ecart, allume, porte, yaw, pitch, dist, vers, fov=42, tour_=0, dx=0, dy=0):
        """ecart : valeur 0..1 ou fonction couche -> 0..1."""
        for nom, d in OUVERT.items():
            if nom not in s.c: continue
            e = ecart(nom) if callable(ecart) else ecart
            D = Matrix.Translation(v(*(q * e for q in d)))
            if nom.startswith('gpu'):
                P = Matrix.Translation(v(*CENTRE_GPU)); D = D @ P @ Matrix.Rotation(TOURNE * min(1, e * 1.15), 4, v(0, 0, 1)) @ P.inverted()
            s.c[nom].matrix_basis = D
        # La vitre se décolle, puis monte hors de l'image.
        if 'door' in s.c: s.c['door'].location = v(-.42 * min(1, porte * 4), 10.5 * max(0, porte * 1.12 - .12) ** 1.6, 0)
        blend.tourner(s.r, tour_); blend.leds(allume * 2.1)
        s.lum['dedans'].data.energy = allume * 240; s.lum['dedans2'].data.energy = allume * 70
        cam = blend.camera(yaw, pitch, dist, vers, fov, dx, dy)
        if hasattr(s, 'lueur'):
            a = Vector((-math.sin(yaw), 0, math.cos(yaw))); s.lueur.location = v(vers[0] - a.x * 9, .9, vers[2] - a.z * 9); s.lueur.rotation_euler = cam.rotation_euler
            q = s.lum['fond']; q.location = v(-a.x * 9.6 + a.z * 1.2, 1.7, -a.z * 9.6 + a.x * -1.2); q.rotation_euler = (v(0, 0, 0) - q.location).to_track_quat('-Z', 'Y').to_euler()


def studio_clair(s, vitre):
    """Mode clair : lumières de studio blanches, un seul contre-jour bleu pour garder la couleur du site."""
    k = s.lum
    for n, (force, col) in dict(haut=(900, (1, 1, 1)), face=(700, (.97, .98, 1)), avant=(520, (.96, .98, 1)), bord=(900, (.34, .55, 1)), bord2=(500, (.45, .64, 1))).items():
        k[n].data.energy = force; k[n].data.color = col
    k['reflet'].data.energy = 24; k['fond'] = zone('fond', (0, -50, 0), (0, 0, 0), .01, 0)


def lien(lumiere, objets, etat):
    c = bpy.data.collections.new('lien_' + lumiere.name)
    for o in objets: c.objects.link(o)
    lumiere.light_linking.receiver_collection = c
    for q in c.collection_objects: q.light_linking.link_state = etat


def sauf(lumiere, objets): lien(lumiere, objets, 'EXCLUDE')
def seulement(lumiere, objets): lien(lumiere, objets, 'INCLUDE')


def lueur(r=11, taille=34):
    """Grand disque derrière le PC : bleu très sombre au centre, couleur de la page au bord."""
    bpy.ops.mesh.primitive_plane_add(size=2 * taille); o = bpy.context.object; o.name = 'lueur'
    m = bpy.data.materials.new('lueur'); m.use_nodes = True; nt = m.node_tree; n = nt.nodes; n.remove(n['Principled BSDF'])
    t = n.new('ShaderNodeTexCoord'); g = n.new('ShaderNodeTexGradient'); g.gradient_type = 'QUADRATIC_SPHERE'; q = n.new('ShaderNodeMapping'); q.inputs['Scale'].default_value = (1 / r, 1 / r / .62, 1)
    nt.links.new(t.outputs['Object'], q.inputs[0]); nt.links.new(q.outputs[0], g.inputs[0])
    x = n.new('ShaderNodeMix'); x.data_type = 'RGBA'; x.inputs['A'].default_value = (*blend.FOND, 1); x.inputs['B'].default_value = (.010, .030, .092, 1); nt.links.new(g.outputs[0], x.inputs['Factor'])
    e = n.new('ShaderNodeEmission'); nt.links.new(x.outputs['Result'], e.inputs[0]); nt.links.new(e.outputs[0], n['Material Output'].inputs[0])
    o.data.materials.append(m); o.visible_diffuse = o.visible_shadow = o.visible_glossy = False; return o


def reflet(nom, pos, vers, larg, haut, force, couleur=(.62, .78, 1)):
    """Boîte à lumière dont les bords s'effacent : donne un reflet doux sur la vitre."""
    o = zone(nom, pos, vers, larg, force, couleur, haut); l = o.data; l.use_nodes = True; nt = l.node_tree; n = nt.nodes
    e = n.get('Emission') or n.new('ShaderNodeEmission'); g = n.new('ShaderNodeNewGeometry'); x = n.new('ShaderNodeSeparateXYZ'); nt.links.new(g.outputs['Parametric'], x.inputs[0])
    def bord(sortie):
        a = n.new('ShaderNodeMath'); a.operation = 'PINGPONG'; a.inputs[1].default_value = .5; nt.links.new(sortie, a.inputs[0])
        b = n.new('ShaderNodeMath'); b.operation = 'SMOOTH_MIN'; b.inputs[1].default_value = .42; b.inputs[2].default_value = .2; nt.links.new(a.outputs[0], b.inputs[0]); return b
    m = n.new('ShaderNodeMath'); m.operation = 'MULTIPLY'; nt.links.new(bord(x.outputs[0]).outputs[0], m.inputs[0]); nt.links.new(bord(x.outputs[1]).outputs[0], m.inputs[1])
    k = n.new('ShaderNodeMath'); k.operation = 'MULTIPLY'; k.inputs[1].default_value = 5; nt.links.new(m.outputs[0], k.inputs[0]); nt.links.new(k.outputs[0], e.inputs[1]); return o


def ecarts(f):
    def e(nom):
        i, j = SORT.index(nom), ENTRE.index(nom)
        a = 7 + i * .62; b = 50 + j * .98
        return seg(f, a, a + 13) * (1 - seg(f, b, b + 9))
    return e


def camera(f):
    ex = seg(f, 5, 29) * (1 - seg(f, 53, 74)); fin = seg(f, 67, 83)
    yaw = mixe(mixe(.84, 1.00, seg(f, 0, 30)), 1.08, seg(f, 30, 62)); yaw = mixe(yaw, .72, fin)
    pitch = mixe(mixe(.11, .20, ex), .045, fin)
    dist = mixe(mixe(17.4, 24.0, ex), 16.2, fin)
    vers = (mixe(0, -.55, ex), mixe(-.06, .16, ex), mixe(0, .35, ex))
    return dict(yaw=yaw, pitch=pitch, dist=dist, vers=vers, dx=mixe(-.150, -.135, ex))


def camera_tel(f):
    """Téléphone : image en hauteur (640 x 800), PC au milieu."""
    c = camera(f); ex = seg(f, 5, 29) * (1 - seg(f, 53, 74)); fin = seg(f, 67, 83)
    c.update(dist=mixe(mixe(11.2, 17.6, ex), 10.8, fin), vers=(mixe(0, -.75, ex), mixe(-.10, .10, ex), mixe(0, .85, ex)), dx=0); return c


def puissance(f):
    if f < 44: return 1 - seg(f, 2, 16) * .62
    return mixe(.38, 0, seg(f, 44, 56)) if f < 72 else seg(f, 73, 80) * 1.12


def porte(f): return seg(f, 3, 19) * (1 - seg(f, 62, 76))


def pose(F, f, cam=camera): F.pose(ecarts(f), puissance(f), porte(f), tour_=f * .33, **cam(f))


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == 'essai':
        F = Film(1600, 800, 20); L = [int(x) for x in sys.argv[2:]] or [0, 16, 34, 50, 66, 83]
        for f in L:
            t = time.time(); pose(F, f); blend.rendre(TRAVAIL + '/essai-%03d.png' % f, EXPO); print('image', f, round(time.time() - t, 1), 's', flush=True)
    else:
        tel = 'tel' in sys.argv; dossier = TRAVAIL + ('/film-tel' if tel else '/film')
        spp = int(os.environ.get('HC_SPP', 20)); F = Film(*((640, 800) if tel else (1600, 800)), spp); os.makedirs(dossier, exist_ok=True)
        part = [int(x) for x in os.environ.get('HC_PART', '0,1').split(',')]
        ordre = list(dict.fromkeys([f for p in (12, 6, 3, 1) for f in range(0, N, p)] + [N - 1]))
        if tel: ordre = [round(k * 83 / 41) for k in dict.fromkeys([k for q in (8, 4, 2, 1) for k in range(0, 42, q)] + [41])]
        for f in ordre[part[0]::part[1]]:
            p = dossier + '/%03d.png' % f
            if os.path.exists(p): continue
            t = time.time(); pose(F, f, camera_tel if tel else camera); blend.rendre(p, EXPO); print('image', f, round(time.time() - t, 1), 's', flush=True)
