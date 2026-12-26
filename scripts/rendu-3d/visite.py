# Visite du PC au téléphone : la caméra va d'une pièce à l'autre, et la pièce utile se dégage.
# Lancer :  python visite.py            toutes les images (reprend où il s'était arrêté)
#           python visite.py essai 0 3  les arrêts 0 et 3 en petit (sans numéro : tous)
# Puis :    python sortie.py visite
import sys, os, re, time
ARGS, sys.argv = sys.argv, sys.argv[:1]      # images.py lit aussi la ligne de commande
from images import *
from bureau import bureau, lieu
from tour import *
import stockage

PAS = 8                                   # images entre deux arrêts (l'arrêt compris)
COTE, COTE_ARRET = 640, 960              # images de passage, images d'arrêt
YAW = .92

# Pièces écartées : (d'abord, ensuite) en 100 mm. La pièce sort côté vitre, puis s'éloigne : elle ne traverse rien.
HORS = dict(
    ventirad=(('cool', 'coolFan'), (-1.7, .10, 0), (-.5, .2, -3.4)),
    carte=(('gpu', 'gpuShroud', 'gpuBack'), (-1.5, 0, 0), (-.9, -.2, 3.9)),
    fils=(('cableGpu',), (0, 0, 0), (0, 0, 0)),                                  # le câble de la carte disparaît quand elle sort
    dissipateur=(('ssdHeat',), (-.34, 0, 0), (-.10, .50, 0)),
    barrettes=(('ram',), (-.52, 0, 0), (0, 0, 0)),
    montre=(('gpu', 'gpuShroud', 'gpuBack'), (-2.15, .10, .35), (0, 0, 0)),      # la carte graphique sort et montre ses ventilateurs
)

# id, caméra (yaw, pitch, distance, visée), ouverture (0 : tout est net), pièces écartées (0 à 1), lumière en plus
ARRETS = [
    ('ensemble', (YAW, .15, 8.7, (0, .02, 0)), 0, {}, 0),
    ('boitiers', (.38, .07, 7.5, (-.02, .05, 1.2)), 1.6, {}, .5),
    ('gpu', (1.16, .13, 5.0, (-2.45, .12, -.30)), 1.6, dict(montre=1, fils=1), 1.3),
    ('ram', (.66, .24, 2.7, (.10, 1.14, -.40)), 1.1, dict(barrettes=1), .5),
    ('cpu', (1.30, .22, 2.0, (.66, 1.12, -1.15)), 1.2, dict(ventirad=1), 1),
    ('refroidissement', (1.02, .16, 3.5, (-.20, 1.12, -1.05)), .9, {}, .9),
    ('carte-mere', (1.36, .12, 4.7, (.55, .52, -.92)), 0, dict(ventirad=1, carte=1, fils=1), .9),
    ('stockage', (1.22, .30, 1.7, (.55, .60, -1.08)), 1.6, dict(ventirad=1, carte=1, fils=1, dissipateur=1), 1.7),
    ('alimentation', (1.10, .10, 3.6, (-.70, -1.68, -1.42)), 1.0, {}, .9),
    ('ecrans', (YAW, .07, 9.0, (3.55, -.16, 5.0)), 0, {}, 0),
    ('souris-clavier', (YAW, .60, 7.2, (.61, -2.2, 6.58)), 0, {}, .2),
]


def glisse(t): return t * t * (3 - 2 * t)


def entre(a, b, t, saut):
    """Caméra entre deux arrêts : elle recule un peu au milieu pour garder le PC en vue."""
    e = glisse(t); (ya, pa, da, va), (yb, pb, db, vb) = a, b
    d = math.exp(mixe(math.log(da), math.log(db), e)) + saut * math.sin(math.pi * t) ** 2
    return mixe(ya, yb, e), mixe(pa, pb, e), d, tuple(mixe(p, q, e) for p, q in zip(va, vb))


def poste(m):
    """Le bureau, avec un SSD M.2 détaillé à la place du SSD simple de la tour."""
    bureau(m); carte(m); m.pousse(tr(-18, 1.2, 2), rot('y', math.pi / 2)); pc = Modele.piece.__get__(m)
    m.piece = lambda q, k=None: pc('m2-' + q, 'jeter' if q in ('carte', 'heat', 'pad') else 'ssdFin'); stockage.scene_m2(m); m.piece = pc; m.retire(); m.retire(); return m


class Visite(Film):
    def __init__(s, cote, spp):
        super().__init__(cote, cote, spp, construire=poste)
        for n in ('jeter', 'ssd'):
            for o in arbre_de(s, n): o.hide_render = True
        zone('ecran-lueur', lieu(6.2, 1.4, 1.6), lieu(6.0, -2.4, 3.6), 2.0, 70, (.40, .60, 1), reflet=False)
        zone('table', lieu(5.0, 6.0, 8.5), lieu(6.4, -1.0, 1.5), 3.0, 420, (.80, .89, 1), reflet=False)
        s.lum['projecteur'] = zone('projecteur', (-4, 3, 3), (0, 0, 0), .8, 0, (1, .98, .95), reflet=False)
        for o in arbre_de(s, 'door'): o.hide_render = True
        dalle = [o for o in arbre_de(s, 'ecran') if 'fond-ecran' in o.get('mat', '')]
        for l in [o for o in bpy.context.scene.objects if o.type == 'LIGHT' and not o.light_linking.receiver_collection]: sauf(l, dalle)
        for n in ('haut', 'face', 'avant', 'bord', 'bord2'):
            q = s.lum[n].light_linking.receiver_collection
            for o in dalle:
                if q and o.name not in q.objects: q.objects.link(o)
            for e in q.collection_objects: e.light_linking.link_state = 'EXCLUDE'
        for o in dalle: o.active_material.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .62

    def image(s, i, t=0):
        """Image à l'arrêt i, ou à la part t du chemin vers l'arrêt suivant."""
        a = ARRETS[i]; b = ARRETS[min(i + 1, len(ARRETS) - 1)]; e = glisse(t)
        loin = math.dist(a[1][3], b[1][3]); cam = entre(a[1], b[1], t, (min(3.4, max(0, loin - .8) * .62) + (1.7 if a[3].get('carte') and not b[3].get('carte') else 0)) if t else 0)
        yaw, pitch, dist, vers = cam; f = mixe(a[2] or 9, b[2] or 9, e)
        s.pose(0, 1, 0, yaw, pitch, dist, vers, 42, tour_=.4 + (i + t) * .9)
        flou(dist, 0 if f > 5 else f)
        D = {}
        for k, (couches, p, q) in HORS.items():
            # Départ dans la première moitié du passage, retour dans la seconde moitié.
            x, y = a[3].get(k, 0), b[3].get(k, 0); w = mixe(x, y, max(0, min(1, t * 1.35)) if y > x else max(0, min(1, t * 1.35 - .35)))
            u, z = min(1, w * 2), max(0, w * 2 - 1); T = Matrix.Translation(v(*(m * doux(u) + n * doux(z) for m, n in zip(p, q))))
            if k == 'montre': C0 = Matrix.Translation(v(*CENTRE_GPU)); T = T @ C0 @ Matrix.Rotation(TOURNE * doux(z), 4, v(0, 0, 1)) @ C0.inverted()
            for n in couches: D[n] = D.get(n, Matrix()) @ T
            if k == 'fils':
                for o in arbre_de(s, 'cableGpu'): o.hide_render = w > .02
        for n, T in D.items(): s.c[n].matrix_basis = T
        P = s.lum['projecteur']; c = np.array(vers); cote = np.array([-math.sin(yaw - .75), .75, math.cos(yaw - .75)]); g = max(2.2, dist * .8)
        P.location = v(*(c + cote * g)); P.rotation_euler = (v(*vers) - P.location).to_track_quat('-Z', 'Y').to_euler()
        P.data.energy = mixe(a[4], b[4], e) * g * g * (9 if blend.CLAIR else 26); P.data.size = .3 * g


def arbre_de(F, nom): return [o for o in F.c[nom].children_recursive]


# Quelle pièce est sous le doigt ? Une grille par arrêt, une lettre par case (un point : rien à ouvrir).
CASES = 32
LETTRE = dict(gpu='g', gpuShroud='g', gpuBack='g', cool='v', coolFan='v', ram='r', cpu='p', mb='m', ssd='s', ssdHeat='s', ssdFin='s', psu='a', ecran='e', clavier='c', souris='c')
LETTRE.update({n: 'b' for n in ('case', 'shroud', 'roof', 'front', 'frontFans', 'exhaust', 'backPanel')})


def grille(F, i):
    F.image(i); s = bpy.context.scene
    for n in F.c:
        for o in arbre_de(F, n): o.hide_viewport = o.hide_render
    bpy.context.view_layer.update(); d = bpy.context.evaluated_depsgraph_get(); cam = s.camera; M = cam.matrix_world; t = math.tan(cam.data.angle / 2); L = []
    for y in range(CASES):
        for x in range(CASES):
            u = M.to_3x3() @ Vector((((x + .5) / CASES * 2 - 1) * t, (1 - (y + .5) / CASES * 2) * t, -1)); ok, _, _, _, o, _ = s.ray_cast(d, M.translation, u.normalized())
            L.append(LETTRE.get(o.get('couche'), '.') if ok and o else '.')
    return ''.join(L)


def ecrire_zones(G):
    """src/pages/visite-zones.js : « b12 » veut dire douze fois b."""
    G = [re.sub(r'(.)\1{2,}', lambda m: m[1] + str(len(m[0])), g) for g in G]
    open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/pages/visite-zones.js'), 'w', encoding='utf-8').write("""/* Pièce visible à chaque endroit des images d'arrêt de la visite (visite-pc.js).
   Fichier écrit par scripts/rendu-3d/visite.py : %d x %d cases par arrêt, une lettre par case, « b12 » = douze fois b. */
export const CASES = %d, PAS = %d;
export const GRILLES = [
%s
].map(g => g.replace(/(\\D)(\\d+)/g, (_, l, n) => l.repeat(n)));
""" % (CASES, CASES, CASES, PAS, ',\n'.join("    '%s'" % g for g in G)))


def cote(n): r = bpy.context.scene.render; r.resolution_x = r.resolution_y = n


if __name__ == '__main__':
    if len(ARGS) > 1 and ARGS[1] == 'essai':
        F = Visite(400, 12)
        for q in ARGS[2:] or [str(k) for k in range(len(ARRETS))]:
            t0 = time.time(); i = int(float(q)); F.image(i, float(q) - i); blend.rendre(TRAVAIL + '/essai-%s.png' % q, EXPO); print(q, ARRETS[i][0], round(time.time() - t0, 1), 's', flush=True)
        sys.exit()
    S = TRAVAIL + '/visite'; os.makedirs(S, exist_ok=True); n = len(ARRETS); F = Visite(COTE_ARRET, 40)
    if not blend.CLAIR: ecrire_zones([grille(F, i) for i in range(n)])
    for k in list(range(0, n * PAS, PAS)) + [k for p in (4, 2, 1) for k in range(0, (n - 1) * PAS, p) if k % PAS]:
        p = S + '/%03d.png' % k; i, r = divmod(k, PAS)
        if os.path.exists(p): continue
        t0 = time.time(); cote(COTE if r else COTE_ARRET); bpy.context.scene.cycles.samples = 14 if r else 32
        F.image(i, r / PAS); blend.rendre(p, EXPO); print(k, ARRETS[i][0], round(time.time() - t0, 1), 's', flush=True)
