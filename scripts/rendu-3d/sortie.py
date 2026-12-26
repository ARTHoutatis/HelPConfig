# Finitions des images : halo des lumières, bords fondus dans la couleur de la page, WebP.
# Lancer :  python sortie.py film tel hero bandeaux bureau visite pieces apercu
#           HC_CLAIR=1 devant la commande : images du mode clair (HC_RENDU = dossier des images transparentes)
import sys, os, glob
import numpy as np
from PIL import Image, ImageFilter
from concurrent.futures import ProcessPoolExecutor
ICI = os.path.dirname(os.path.abspath(__file__))
S = os.environ.get('HC_RENDU', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'travail')) + '/'            # images brutes
D = os.environ.get('HC_PUBLIC', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public')) + '/'     # dossier public du site
CLAIR = os.environ.get('HC_CLAIR') == '1'
if CLAIR: D += 'rendu/clair/'
FOND = np.array([242, 246, 252] if CLAIR else [5, 8, 15], np.float32)     # --secondary dans style.css


def doux(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)


def masque(w, h, g, d, ht, b):
    """Parts de l'image qui se fondent dans la page : gauche, droite, haut, bas."""
    X, Y = (np.arange(w) + .5) / w, (np.arange(h) + .5) / h
    f = lambda t, a: doux(t / a) if a else np.ones_like(t)
    return (f(X, g) * f(1 - X, d))[None, :] * (f(Y, ht) * f(1 - Y, b))[:, None]


def finir_clair(p, m, taille=None, fond=FOND, lueur=(205, 222, 250)):
    """Pose l'image transparente sur un fond clair : lueur bleue derrière la pièce, ombre douce au sol."""
    im = Image.open(p).convert('RGBA'); w, h = im.size; a = np.asarray(im, np.float32); al = a[..., 3:] / 255
    # L'ombre est noire et peu opaque : on enlève ses points isolés, loin de la pièce, et on la teinte en bleu.
    objet = np.clip(a[..., :3].max(2) / 26, 0, 1) * np.clip(a[..., 3] / 60, 0, 1); objet = np.maximum(objet, np.clip((a[..., 3] - 232) / 14, 0, 1))
    masse = Image.fromarray((objet * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)); pres = np.asarray(masse.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3)), np.float32)[..., None] / 255
    o = Image.fromarray(a[..., 3].astype(np.uint8)).filter(ImageFilter.MedianFilter(7)); o = np.asarray(o.filter(ImageFilter.GaussianBlur(w / 400)), np.float32)[..., None] / 255
    o = np.maximum(0, np.where(pres > .02, pres * al + (1 - pres) * o, o)); objet = (objet * np.minimum(1, pres[..., 0] * 3))[..., None]
    M = masque(w, h, *m)[..., None]
    # Centre de la lueur : milieu de la pièce.
    P = np.asarray(masse) > 128; xs, ys = np.nonzero(P.any(0))[0], np.nonzero(P.any(1))[0]
    cx, cy = ((xs[0] + xs[-1]) / 2, (ys[0] + ys[-1]) / 2) if len(xs) else (w * .7, h * .5); r = h * .62
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32); d = np.sqrt(((X - cx) / (r * 1.7)) ** 2 + ((Y - cy) / r) ** 2)
    fond = np.array(fond, np.float32); f = fond + (np.array(lueur, np.float32) - fond) * (doux(1 - d) * .9)[..., None]
    x = f * (1 - o) + o * (a[..., :3] * objet + (np.array([26, 50, 104], np.float32) * .75 + f * .25) * (1 - objet))
    x = fond + (x - fond) * M
    x += np.random.default_rng(3).random((h, w, 1), np.float32) - .5
    im = Image.fromarray(np.clip(x + .5, 0, 255).astype(np.uint8))
    return im.resize(taille, Image.LANCZOS) if taille else im


def finir(p, m, halo=.5, taille=None):
    if CLAIR: return finir_clair(p, m, taille)
    im = Image.open(p).convert('RGB') if isinstance(p, str) else p; w, h = im.size
    # Halo doux autour des lumières, calculé en petit.
    s = im.resize((w // 4, h // 4), Image.BILINEAR); a = np.clip(np.asarray(s, np.float32) - 150, 0, 255) * 1.6
    g = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    g = np.asarray(g.filter(ImageFilter.GaussianBlur(w / 160)), np.float32) * .6 + np.asarray(g.filter(ImageFilter.GaussianBlur(w / 45)), np.float32) * .7
    g = np.asarray(Image.fromarray(np.clip(g, 0, 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) * halo
    x = np.asarray(im, np.float32); x = 255 - (255 - x) * (255 - g) / 255
    x = FOND + np.maximum(x - FOND, 0) * masque(w, h, *m)[..., None]
    # Grain d'un demi-niveau : évite les marches dans les dégradés sombres.
    r = np.random.default_rng(3).random((h, w, 1), np.float32); k = np.clip((x - FOND).max(2, keepdims=True), 0, 1)
    im = Image.fromarray(np.clip(x + r * k + .5 * (1 - k), 0, 255).astype(np.uint8))
    return im.resize(taille, Image.LANCZOS) if taille else im


def ecrire(im, nom, q):
    if CLAIR: nom = nom.replace('rendu/', '', 1)
    os.makedirs(os.path.dirname(D + nom), exist_ok=True); im.save(D + nom, quality=q, method=6)


LARGE = (.16, 0, .07, .13)      # film et images d'accueil : PC à droite
TEL = (.10, .10, .04, .16) if CLAIR else (.05, .05, .04, .16)


def proche(dossier, f):
    p = S + dossier + '/%03d.png' % f
    if os.path.exists(p): return p
    L = [int(os.path.basename(q)[:3]) for q in glob.glob(S + dossier + '/*.png')]; return S + dossier + '/%03d.png' % min(L, key=lambda k: abs(k - f))


VISITE = (.13, .10, .08, .14)   # visite au doigt : la nuit, l'image se fond de tous les côtés ; le jour, c'est une photo nette dans un cadre


def visite(f):
    arret = f % 8 == 0; p = S + 'visite/%03d.png' % f; t = (960, 960) if arret else None
    ecrire(finir_clair(p, (0, 0, 0, 0), t, (210, 223, 246), (240, 246, 255)) if CLAIR else finir(p, VISITE, .4, taille=t), 'rendu/visite/%03d.webp' % f, 72 if arret else 58)


def film(f): ecrire(finir(proche('film', f), LARGE), 'rendu/film/h/%03d.webp' % f, 62)
def film_l(k): ecrire(finir(proche('film', round(k * 83 / 41)), LARGE, taille=(1120, 560)), 'rendu/film/l/%03d.webp' % k, 60)
def film_t(k): ecrire(finir(proche('film-tel', round(k * 83 / 41)), TEL), 'rendu/film/t/%03d.webp' % k, 60)


if __name__ == '__main__':
    quoi = sys.argv[1:]
    with ProcessPoolExecutor(4) as e:
        if 'film' in quoi: list(e.map(film, range(84))); list(e.map(film_l, range(42)))
        if 'tel' in quoi: list(e.map(film_t, range(42)))
        if 'visite' in quoi: list(e.map(visite, [f for f in range(81) if os.path.exists(S + 'visite/%03d.png' % f)]))
    A = S + 'autres/'
    if 'hero' in quoi:
        ecrire(finir(A + 'hero.png' if os.path.exists(A + 'hero.png') else proche('film', 0), LARGE, taille=(1600, 800)), 'rendu/pc-allume.webp', 74)
        t = A + 'hero-tel.png'
        if os.path.exists(t) or glob.glob(S + 'film-tel/*.png'): ecrire(finir(t if os.path.exists(t) else proche('film-tel', 0), TEL, taille=(800, 1000)), 'rendu/pc-allume-petit.webp', 70)
    if 'bandeaux' in quoi:
        for n in ('config', 'news', 'infos', 'donnees', 'avant'):
            if os.path.exists(A + 'bandeau-%s.png' % n): ecrire(finir(A + 'bandeau-%s.png' % n, (.20, 0, .06, .16), .4), 'rendu/bandeau-%s.webp' % n, 68)
        if os.path.exists(A + 'bandeau-fin.png'): ecrire(finir(A + 'bandeau-fin.png', (.42, 0, .14, .16), .4), 'rendu/fin.webp', 68)
        if os.path.exists(A + 'panne.png'): ecrire(finir(A + 'panne.png', (.14, 0, .10, .12), .4, taille=(1600, 800)), 'rendu/panne.webp', 72)
    if 'bureau' in quoi: ecrire(finir(A + 'bureau.png', (.10, .05, .05, .08), .35), 'rendu/bureau.webp', 74)
    if 'pieces' in quoi:
        for p in glob.glob(A + 'c-*.png'): ecrire(Image.open(p).resize((760, 760), Image.LANCZOS), 'rendu/pieces/' + os.path.basename(p)[2:-4] + '.webp', 76)
    if 'apercu' in quoi:
        for p in glob.glob(S + 'apercu/*.png'): ecrire(finir(p, (.02, .02, .03, .04), .25), '3d/apercu/' + os.path.basename(p)[:-4] + '.webp', 66)
