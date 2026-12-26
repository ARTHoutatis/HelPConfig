# Images fixes : bandeaux des pages, fin de l'accueil, bureau de la documentation, couches du configurateur, aperçus des schémas.
# Lancer :  python images.py quoi [échelle] [finesse]   quoi : hero config news infos fin panne bureau pieces
import sys, os, json
import numpy as np
from film import *
K = float(sys.argv[2]) if len(sys.argv) > 2 else 1
SPP = int(sys.argv[3]) if len(sys.argv) > 3 else 64
AUTRES = (TRAVAIL + '/autres/') if K >= 1 else TRAVAIL + '/essai-'
os.makedirs(TRAVAIL + '/autres', exist_ok=True)


def taille(w, h): r = bpy.context.scene.render; r.resolution_x, r.resolution_y = int(w * K), int(h * K)
def flou(dist, f): d = bpy.context.scene.camera.data.dof; d.use_dof = f > 0; d.focus_distance = dist; d.aperture_fstop = f or 1


VUES = dict(
    # taille, écart, allumé, porte, yaw, pitch, dist, vers, fov, dx, flou (distance, ouverture), lumières
    hero=((1920, 960), lambda n: 0, 1, 0, None),
    config=((1920, 620), None, .9, 1, .72, .15, 14.6, (-.35, .30, .55), 42, -.225, (13.0, 0)),
    news=((1920, 620), None, 1.05, 0, .34, .10, 5.6, (.05, .95, 2.4), 42, -.20, (4.4, .5)),
    infos=((1920, 620), None, 1.0, 1, 1.05, .16, 7.2, (.30, .55, -.35), 42, -.27, (6.8, .7)),
    fin=((1920, 760), None, 1.1, 1, .98, .10, 8.2, (-.25, .15, .2), 42, -.265, (7.6, .8)),
    panne=((1920, 960), None, .22, 0, .80, .12, 18.5, (0, -.10, 0), 42, -.16, (18, 0)),
)


def ecart_config(n): return dict(gpu=.62, gpuShroud=.62, gpuBack=.62, cool=.55, coolFan=.55, ram=.6, psu=.62, shroud=.62, front=.42, frontFans=.42, roof=.5, ssdHeat=.5, ssd=.3, cpu=.4).get(n, 0)
def ecart_infos(n): return dict(cool=2.2, coolFan=2.2, ram=0).get(n, 0)


def contour(objs, bas=-9):
    """Contour des objets dans l'image, en parts de 0 à 1. bas : hauteur sous laquelle on ne garde rien."""
    s = bpy.context.scene; bpy.context.view_layer.update(); cam = s.camera; I = np.array(cam.matrix_world.inverted()); L = []
    fr = [Vector(c) for c in cam.data.view_frame(scene=s)]; x0, x1 = min(c.x for c in fr), max(c.x for c in fr); y0, y1 = min(c.y for c in fr), max(c.y for c in fr); D = -fr[0].z
    for o in objs:
        if o.type != 'MESH': continue
        n = len(o.data.vertices); a = np.empty(n * 3, np.float32); o.data.vertices.foreach_get('co', a); q = np.c_[a.reshape(-1, 3), np.ones(n)] @ np.array(o.matrix_world).T
        q = q[q[:, 2] > bas] @ I.T
        if not len(q): continue
        L.append(np.c_[(q[:, 0] / -q[:, 2] * D - x0) / (x1 - x0), 1 - (q[:, 1] / -q[:, 2] * D - y0) / (y1 - y0)])
    p = np.unique(np.round(np.concatenate(L), 4), axis=0)

    def demi(p):
        h = []
        for q in p:
            while len(h) > 1 and (h[-1][0] - h[-2][0]) * (q[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (q[0] - h[-2][0]) <= 0: h.pop()
            h.append(q)
        return h
    a, b = demi(p), demi(p[::-1]); from shapely.geometry import Polygon
    g = Polygon(a[:-1] + b[:-1]).simplify(.0016); return [[round(float(x), 4), round(float(y), 4)] for x, y in list(g.exterior.coords)[:-1]]


def rectangle(objs):
    """Les quatre coins d'une plaque posée debout (carte mère) : sélection bien droite."""
    s = bpy.context.scene; bpy.context.view_layer.update(); from bpy_extras.object_utils import world_to_camera_view as vue
    P = np.array([o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]); a, b = P.min(0), P.max(0); L = []
    for y, z in ((b[1], b[2]), (a[1], b[2]), (a[1], a[2]), (b[1], a[2])): q = vue(s, s.camera, Vector((a[0], y, z))); L.append([round(q.x, 4), round(1 - q.y, 4)])
    return L


def arbre(*noms): return [o for n in noms if n in F.c for o in F.c[n].children_recursive]


if __name__ == '__main__':
    quoi = sys.argv[1].split(',')
    if set(quoi) & set(VUES):
        F = Film(100, 100, SPP)
        for n in quoi:
            v0 = VUES[n]; taille(*v0[0])
            if n == 'hero': pose(F, 0); taille(*v0[0]); blend.rendre(AUTRES + 'hero.png', EXPO); continue
            _, e, a, p, yaw, pitch, dist, vers, fov, dx, (fd, fo) = v0
            F.pose({'config': ecart_config, 'infos': ecart_infos}.get(n, 0), a, p, yaw, pitch, dist, vers, fov, tour_=.4, dx=dx); flou(fd, fo)
            if n == 'panne':
                for o in arbre('gpu', 'gpuShroud', 'gpuBack', 'cool', 'coolFan', 'ram', 'psu', 'cables', 'ssd', 'ssdHeat', 'cpu', 'mb'): o.hide_render = True
            if n == 'infos':
                for o in arbre('cool', 'coolFan', 'cables', 'roof'): o.hide_render = True
            blend.rendre((AUTRES + ('bandeau-%s.png' if n in ('config', 'news', 'infos') else '%s.png')) % n, EXPO); print(n, 'fait', flush=True)
    if 'hero-tel' in quoi: F = Film(int(1000 * K), int(1250 * K), SPP); pose(F, 0, camera_tel); blend.rendre(AUTRES + 'hero-tel.png', EXPO)

    if 'bureau' in quoi:
        from bureau import bureau, lieu
        YAW = .92; F = Film(int(1600 * K), int(860 * K), SPP, construire=bureau)
        zone('ecran-lueur', lieu(6.2, 1.4, 1.6), lieu(6.0, -2.4, 3.6), 2.0, 70, (.40, .60, 1), reflet=False); zone('table', lieu(5.0, 6.0, 8.5), lieu(6.4, -1.0, 1.5), 3.0, 420, (.80, .89, 1), reflet=False)
        F.pose(0, 1, 0, YAW, .20, 20.4, (0, -.26, 0), 42, tour_=.4, dx=.150)
        for o in arbre('door'): o.hide_render = True
        # Pas de reflet blanc sur l'écran, et une image moins forte que les vraies lumières.
        dalle = [o for o in arbre('ecran') if 'fond-ecran' in o.get('mat', '')]
        for l in [o for o in bpy.context.scene.objects if o.type == 'LIGHT' and not o.light_linking.receiver_collection]: sauf(l, dalle)
        for n in ('haut', 'face', 'avant', 'bord', 'bord2'):
            q = F.lum[n].light_linking.receiver_collection
            for o in dalle:
                if q and o.name not in q.objects: q.objects.link(o)
            for e in q.collection_objects: e.light_linking.link_state = 'EXCLUDE'
        for o in dalle: o.active_material.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .62
        if K >= 1: blend.rendre(AUTRES + 'bureau.png', EXPO)
        c = {'ecrans': ['ecran'], 'souris-clavier': ['clavier', 'souris'], 'boitiers': ['case', 'roof', 'front'], 'alimentation': ['psu'], 'carte-mere': ['mb'], 'refroidissement': ['cool', 'coolFan'], 'cpu': ['cpu'], 'ram': ['ram'], 'stockage': ['ssd', 'ssdHeat'], 'gpu': ['gpu', 'gpuShroud', 'gpuBack']}
        Z = {k: contour(arbre(*L), -1.27 if k == 'ecrans' else -9) for k, L in c.items()}
        Z['carte-mere'] = rectangle([o for o in arbre('mb') if o.get('mat') == 'pcb'])
        Z['alimentation'] = rectangle(arbre('psu'))
        json.dump(Z, open(AUTRES + 'zones.json', 'w'))

    if 'pieces' in quoi:
        # Couches du PC qui se monte dans le configurateur. Le boîtier cache ce qui est derrière lui.
        F = Film(int(900 * K), int(900 * K), SPP, sol=False, transparent=True)
        F.pose(0, 1, 0, .92, .16, 8.7, (0, .06, 0), 42, tour_=.4)
        G = dict(boitier=['case', 'roof', 'front', 'frontFans', 'exhaust', 'shroud'], carte=['mb'], cpu=['cpu'], ssd=['ssd', 'ssdHeat'], ram=['ram'], ventirad=['cool', 'coolFan'], alim=['psu', 'cables'], gpu=['gpu', 'gpuShroud', 'gpuBack', 'cableGpu'])
        for g, L in G.items():
            for n in F.c:
                for o in arbre(n):
                    devant = g != 'boitier' and n in G['boitier'] and not (g == 'alim' and n == 'shroud')
                    o.hide_render = not (n in L or devant); o.is_holdout = devant
            blend.rendre(AUTRES + 'c-%s.png' % g, EXPO); print(g, 'fait', flush=True)
