# Place des noms de pièces sur le film (PC démonté) : points suivis image par image.
# Lancer :  python noms.py [essai 40]
import sys, json
from film import *
from bpy_extras.object_utils import world_to_camera_view as vue
import numpy as np
DEBUT, FIN = 30, 50
PIECES = dict(ventirad=['cool', 'coolFan'], processeur=['cpu'], memoire=['ram'], mere=['mb'], graphique=['gpuShroud'], alim=['psu'], ventilos=['frontFans'], facade=['front'], toit=['roof'], ventilo=['exhaust'], boitier=['case'])


def centre(F, noms):
    """Boîte des objets en coordonnées du monde : milieu et coins utiles."""
    P = []
    for n in noms:
        for o in F.c[n].children_recursive:
            if o.type == 'MESH' and o.get('mat') != 'verre': P += [o.matrix_world @ Vector(c) for c in o.bound_box]
    P = np.array(P); return P.min(0), P.max(0)


def boite(F, noms):
    bpy.context.view_layer.update(); a, b = centre(F, noms); s = bpy.context.scene; L = []
    for i in range(8):
        q = vue(s, s.camera, Vector([(a, b)[i >> k & 1][k] for k in range(3)])); L.append((q.x, 1 - q.y))
    L = np.array(L); return [round(float(x), 4) for x in (*L.min(0), *L.max(0))]


# Noms affichés, avec la place du texte (tx, ty) et la pièce visée (ax, ay), d'après les boîtes b (en points d'image).
def places(b, tel):
    c = lambda k: (b[k][0] + b[k][2]) / 2
    haut = (b['toit'][3] + b['boitier'][1]) / 2 + 7; bas = b['boitier'][3]
    if tel:
        return [('Ventirad', c('ventirad') - 8, b['ventirad'][3] + 28, 0, 0), ('Alimentation', c('alim') - 14, b['alim'][3] + 28, 0, 0),
                ('RAM', c('memoire') - 14, haut, c('memoire'), b['memoire'][1] + 14), ('Carte mère', b['mere'][2] + 20, haut, b['mere'][2] - 22, b['mere'][1] + 30),
                ('Carte graphique', c('graphique') + 16, bas + 40, c('graphique') + 16, b['graphique'][3] - 22), ('Ventilateurs', c('ventilos') + 6, bas + 40, c('ventilos'), b['ventilos'][3] - 10)]
    return [('Ventirad', c('ventirad') - 22, b['ventirad'][3] + 28, 0, 0), ('Alimentation', c('alim') - 24, b['alim'][3] + 28, 0, 0),
            ('Processeur', c('processeur') - 34, haut, c('processeur'), b['processeur'][1] + 14), ('RAM', c('memoire') + 10, haut, c('memoire') + 8, b['memoire'][1] + 12),
            ('Carte mère', b['mere'][2] + 4, haut, b['mere'][2] - 34, b['mere'][1] + 36), ('Carte graphique', c('graphique') - 10, bas + 44, c('graphique') - 10, b['graphique'][3] - 26),
            ('Boîtier', b['boitier'][2] - 60, bas + 44, b['boitier'][2] - 60, bas - 40), ('Ventilateurs', c('ventilos') - 10, b['facade'][1] - 16, 0, 0), ('Façade', c('facade') + 20, b['facade'][1] - 16, 0, 0)]


if __name__ == '__main__':
    R = {}
    for serie, cam, t in (('h', camera, (1600, 800)), ('t', camera_tel, (640, 800))):
        F = Film(*t, 4); L = []; noms = []
        for f in range(DEBUT, FIN + 1, 2):
            pose(F, f, cam); b = {k: [q * t[i % 2] for i, q in enumerate(boite(F, n))] for k, n in PIECES.items()}; q = places(b, serie == 't'); noms = [x[0] for x in q]; L.append([round(v_) for x in q for v_ in x[1:]])
        R[serie] = dict(noms=noms, w=t[0], h=t[1], points=L)
    js = '/* Noms des pièces sur le film de l\'accueil : place du texte, puis pièce visée (0 0 : pas de trait).\n   Fichier écrit par scripts/rendu-3d/noms.py : une ligne toutes les deux images du film. */\n'
    js += 'export const DEBUT = %d, FIN = %d;\nexport const NOMS = {\n' % (DEBUT, FIN)
    for k, q in R.items(): js += "    %s: {\n        noms: %s,\n        w: %d, h: %d,\n        points: [\n%s\n        ]\n    },\n" % (k, str(q['noms']), q['w'], q['h'], ',\n'.join('            ' + str(x) for x in q['points']))
    open(os.environ.get('HC_SITE', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')) + '/src/pages/film-noms.js', 'w', encoding='utf-8').write(js.rstrip(',\n') + '\n};\n')
