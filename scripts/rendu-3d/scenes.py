# Images des pages : pièces sorties du boîtier, une composition différente par page.
# Lancer :  python scenes.py quoi [échelle] [finesse]   quoi : config news infos fin donnees avant
import sys, os, math
from film import *
from tour import *
import film, stockage
SOL = -242
K = float(sys.argv[2]) if len(sys.argv) > 2 else 1
SPP = int(sys.argv[3]) if len(sys.argv) > 3 else 64
AUTRES = (TRAVAIL + '/autres/bandeau-') if K >= 1 else TRAVAIL + '/essai-'
Y = lambda a: rot('y', a)


def pose(m, x, y, z, lacet, *plus): m.pousse(tr(x, SOL + y, z), Y(lacet), *plus)
def couche(m, n):
    """Tout ce qui suit va dans la couche n, quel que soit le nom demandé par la pièce."""
    pc = Modele.piece.__get__(m); m.piece = lambda q, k=None: pc(n + '-' + (k or q or ''), n)
    c = Modele.couche.__get__(m); m.couche = lambda k: None if True else c(k); pc(n, n)


def ram(m):
    memoire.etiquettes(m); memoire.pcb_dimm(m); memoire.coque(m, -1, 'ram-nom', True); memoire.coque(m, 1, 'ram-nom', True); memoire.barre(m)


def pieces(m):
    """Les huit pièces d'un PC posées côte à côte."""
    couche(m, 'mb'); pose(m, 30, 160, -120, .10, rot('x', math.pi / 2 - .16)); cm.carte_mere(m, seule=True); m.retire()
    couche(m, 'cool'); pose(m, 268, -6, -80, -math.pi / 2 - .30); rf.ventirad(m, ('cool', 'cool')); m.retire()
    couche(m, 'gpu'); pose(m, -200, 63, 40, .34); cg.carte_graphique(m, detail=False); m.retire()
    couche(m, 'psu'); pose(m, 330, 43, 95, -math.pi / 2 - .34); al.alimentation(m, seule=False); m.retire()
    couche(m, 'ram')
    for i, (x, z, a) in enumerate(((58, 78, .12), (92, 138, .02))): pose(m, x, 3, z, -math.pi / 2 + a); ram(m); m.retire()
    couche(m, 'cpu'); pose(m, 178, 2, 178, .5); processeur.support(m); processeur.capot(m, detail=True); m.retire()


def carte_seule(m): couche(m, 'gpu'); pose(m, 0, 64, 0, 0); cg.carte_graphique(m, detail=True); m.retire()


def processeur_pose(m):
    """Le processeur descend vers son support, sur la carte mère."""
    couche(m, 'mb'); m.pousse(tr(26, SOL + 1, 62)); cm.carte_mere(m, seule=True); m.retire()
    couche(m, 'cpu'); m.pousse(tr(0, SOL + 27, 0)); processeur.support(m); processeur.capot(m, detail=True); m.retire()


def disque_ssd(m):
    """Un SSD M.2 et son radiateur soulevé."""
    pc = Modele.piece.__get__(m)
    m.piece = lambda q, k=None: pc(q, 'base' if q in ('carte', 'screw') else 'heat' if q in ('heat', 'pad') else 'ssd')
    m.pousse(tr(0, SOL + 4, 0)); stockage.scene_m2(m); m.retire()


def poste(m):
    """L'écran allumé avec le logo du site, le clavier et la souris."""
    from bureau import ecran, tapis, clavier, souris
    couche(m, 'ecran'); pose(m, 0, 0, -120, 0); ecran(m); m.retire()
    couche(m, 'tapis'); pose(m, 40, 0, 190, 0); tapis(m); m.retire()
    couche(m, 'clavier'); pose(m, -60, 3, 190, 0); clavier(m); m.retire()
    couche(m, 'souris'); pose(m, 210, 3, 195, .08); souris(m); m.retire()


def refroidir(m):
    """Le ventirad et deux barrettes de mémoire."""
    couche(m, 'cool'); pose(m, 0, -6, 0, -math.pi / 2 - .50); rf.ventirad(m, ('cool', 'cool')); m.retire()
    couche(m, 'ram')
    for x, z, a in ((-134, 34, .20), (-112, 78, .06)): pose(m, x, 3, z, -math.pi / 2 + a); ram(m); m.retire()


SCENES = dict(
    # taille, construction, caméra (yaw, pitch, dist, vers, fov, dx), flou (distance, ouverture), allumé
    config=((1920, 620), pieces, (-.02, .15, 17.6, (.42, -1.0, 0), 42, -.195), (0, 0), 1, .8),
    news=((1920, 620), carte_seule, (-.58, .15, 7.0, (0, -1.74, 0), 42, -.20), (6.2, .8), 1, 1.35),
    fin=((1920, 760), processeur_pose, (-.62, .50, 4.3, (.1, -2.26, .1), 42, -.30), (4.2, .8), 1, .75),
    donnees=((1920, 620), disque_ssd, (.95, .40, 2.35, (0, -2.31, 0), 42, -.20), (2.25, .9), 1, .34),
    avant=((1920, 620), refroidir, (-.10, .15, 9.3, (.05, -1.74, 0), 42, -.20), (0, 0), 1, 1),
    infos=((1920, 620), poste, (-.42, .15, 23.5, (.35, -.34, .6), 42, -.20), (0, 0), 1, .8),
)
CACHE = dict(donnees=['base'])
LEVE = dict(donnees=dict(heat=(0, .13, 0)))


def ecran_propre(F):
    """Pas de reflet blanc sur l'écran, et une image moins forte que les vraies lumières."""
    dalle = [o for o in bpy.context.scene.objects if 'fond-ecran' in str(o.get('mat', ''))]
    if not dalle: return
    for n in ('haut', 'face', 'avant', 'bord', 'bord2'): sauf(F.lum[n], dalle)
    for o in dalle: o.active_material.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .62


def rendre(n):
    (w, h), construire, cam, (fd, fo), allume, force = SCENES[n]
    F = Film(int(w * K), int(h * K), SPP, construire=construire)
    blend.leds(allume * 2.1); blend.tourner(F.r, .4)
    for k in ('dedans', 'dedans2'): F.lum[k].data.energy = 0
    yaw, pitch, dist, vers, fov, dx = cam; F.pose(0, allume, 0, yaw, pitch, dist, vers, fov, tour_=.4, dx=dx)
    for k in ('dedans', 'dedans2'): F.lum[k].data.energy = 0
    for k in ('haut', 'face', 'avant') + (('bord', 'bord2', 'fond') if force < .5 else ()): F.lum[k].data.energy *= force
    if n == 'infos': F.lum['fond'].data.energy *= .35
    ecran_propre(F)
    for c in CACHE.get(n, []):
        for o in F.c[c].children_recursive: o.hide_render = True
    for c, q in LEVE.get(n, {}).items(): F.c[c].matrix_basis = Matrix.Translation(v(*q))
    d = bpy.context.scene.camera.data.dof; d.use_dof = fo > 0; d.focus_distance = fd or 1; d.aperture_fstop = fo or 1
    blend.rendre(AUTRES + n + '.png', EXPO); print(n, 'fait', flush=True)


if __name__ == '__main__':
    for n in sys.argv[1].split(','): rendre(n)
