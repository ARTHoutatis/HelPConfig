# Modèles des schémas de la documentation : python docs.py gpu ram ...  (HC_BILAN=1 : compter seulement)
import os, sys, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from outils import Modele
Q = float(os.environ.get('HC_SPP', 1)); BILAN = os.environ.get('HC_BILAN')


def cuire(m, nom, echelle, **o):
    if BILAN: print(nom, m.bilan(), flush=True); return
    from cuire import cuire as c
    o['spp'] = int(o.get('spp', 200) * Q); c(m, nom, echelle, **o)


def gpu():
    from carte_graphique import carte_graphique
    m = Modele(pas=9, fin=.62); carte_graphique(m); cuire(m, 'gpu', .01)


def carte():
    from carte_mere import carte_mere
    m = Modele(pas=11, fin=.55); carte_mere(m); cuire(m, 'carte', .01, spp=170)


def cpu():
    from processeur import scene
    m = Modele(pas=3.4, fin=.8); scene(m); cuire(m, 'cpu', 1 / 37.7, sans_ombre=('paste',))


def ram():
    from memoire import scene_dimm
    m = Modele(pas=5, fin=.8); scene_dimm(m); cuire(m, 'ram', 1 / 43.72)


def sodimm():
    from memoire import scene_sodimm
    m = Modele(pas=4, fin=.8); scene_sodimm(m); cuire(m, 'sodimm', 1 / 43.72)


def m2():
    from stockage import scene_m2
    m = Modele(pas=2.6, fin=.8); scene_m2(m); cuire(m, 'm2', 1 / 25)


def sata():
    from stockage import scene_sata
    m = Modele(pas=3.6, fin=.8); scene_sata(m); cuire(m, 'sata', 1 / 26.9)


def psu():
    from alimentation import scene
    m = Modele(pas=8, fin=.6); scene(m); cuire(m, 'psu', .01)


def tour():
    from tour import tour as t
    m = Modele(pas=19, fin=.42); t(m); cuire(m, 'tour', .01, spp=150)


def _eau(mode):
    from tour import tour as t
    m = Modele(pas=16, fin=.5); t(m, mode=mode, cables=False, porte=False); cuire(m, mode, .01, spp=170, garder=('eau',))


def aio(): _eau('aio')
def aqua(): _eau('aqua')


if __name__ == '__main__':
    for n in sys.argv[1:]: globals()[n]()
