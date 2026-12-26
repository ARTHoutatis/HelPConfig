# Écran, clavier et souris : pour l'image « Visite ton futur PC » de la documentation.
import os
from tour import *
from PIL import Image, ImageDraw, ImageFilter
SITE = os.environ.get('HC_PUBLIC', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public'))


def fond_ecran():
    """Fond d'écran de HelPConfig : bandes en biais comme sur le boîtier, et le logo du site."""
    W, H = 1920, 1080; im = Image.new('RGB', (W, H), (4, 9, 24)); d = ImageDraw.Draw(im)
    for x0, l, c in ((980, 420, (10, 34, 88)), (1430, 150, (24, 84, 214)), (1610, 44, (96, 160, 255)), (560, 260, (7, 20, 54)), (1700, 520, (8, 26, 70))): d.polygon([(x0 + 620, 0), (x0 + 620 + l, 0), (x0 - 460 + l, H), (x0 - 460, H)], fill=c)
    im = im.filter(ImageFilter.GaussianBlur(1.2))
    from outils import Encre; Encre(ImageDraw.Draw(im), 1, H, im).logo(210, (H - 400) / 2, 400, (47, 111, 255, 255), (255, 255, 255, 255))
    p = '/tmp/hc-ecran.png'; im.save(p); return p


def ecran(m, w=598, h=337, y=292):
    """Écran 27 pouces 16:9, bords fins, pied central. Origine : sous le pied."""
    m.piece('ecran', 'ecran')
    m.prisme(rect(w + 12, h + 16, 7, 0, y - 2), [rect(w + 3, h + 3, 2, 0, y)], 5, 'noir_sat', z=9, b=1)
    m.boite(0, y - 1, -6, w + 8, h + 11, 20, 'graphite', b=6); m.boite(0, y - 14, -26, w * .52, h * .5, 26, 'graphite', b=9)
    m.images['fond-ecran'] = fond_ecran(); m.image('fond-ecran', 0, y, 5.4, w, h, mat='imge')
    m.boite(0, y - h / 2 - 6.4, 9.2, 60, 2.2, .8, 'argent', b=.2)
    # Pied : colonne et socle
    m.boite(0, 128, -44, 46, 236, 20, 'graphite2', b=6); m.boite(0, 128, -32.6, 5, 200, 2, 'led', b=.6)
    m.prisme(chanfrein([(-130, -92), (130, -92), (130, 92), (-130, 92)], [34, 34, 34, 34]), [], 9, 'graphite', face='y', y=9, z=-30, b=2)


def clavier(m):
    """Clavier compact 75 % : 84 touches, lumière bleue sous les touches."""
    m.piece('clavier', 'clavier'); W, D, U = 318, 126, 19.05
    m.pousse(rot('x', math.radians(4)))
    m.prisme(chanfrein([(-W / 2, -D / 2), (W / 2, -D / 2), (W / 2, D / 2), (-W / 2, D / 2)], [9, 9, 9, 9]), [], 18, 'graphite', face='y', y=20, b=2.4)
    m.boite(0, 20.3, 0, W - 13, .8, D - 11, 'led', b=.2)
    R = [[1] * 16, [1] * 13 + [2, 1], [1.5] + [1] * 12 + [1.5, 1], [1.75] + [1] * 11 + [2.25, 1], [2.25] + [1] * 10 + [1.75, 1, 1], [1.25, 1.25, 1.25, 6.25, 1, 1, 1, 1, 1, 1]]
    for r, L in enumerate(R):
        x = -8 * U; z = -D / 2 + 13.5 + r * U + (2 if r else 0)
        for i, k in enumerate(L):
            w = k * U; col = 'bleu' if (r == 0 and i == 0) or (r == 2 and i == 13) else 'argent' if r in (0,) or k > 1.2 and k < 6 else 'noir_sat'
            col = 'graphite2' if col == 'argent' else col
            # Touche : base large, dessus plus petit
            m.prisme(rect(w - 1.4, U - 1.4, 1.6), [], 5, col, face='y', x=x + w / 2, y=26.4, z=z, b=.5); m.prisme(rect(w - 4.6, U - 5, 2.4, 0, .6), [], 4, col, face='y', x=x + w / 2, y=30, z=z, b=1.1)
            x += w
    m.cyl(W / 2 - 24, 24, -D / 2 + 13, 8, 12, 'y', 'argent', b=1, n=32)
    m.retire()


def souris(m):
    m.piece('souris', 'souris'); L, W, H = 122, 62, 38; n, k = 44, 40; G = np.zeros((n, k, 3))
    for i in range(n):
        t = i / (n - 1); z = (t - .5) * L; e = max(1e-3, 1 - abs(2 * t - 1) ** 3.4) ** .42; w = W / 2 * e * (1 - .13 * math.sin(math.pi * t) ** 3 + .05 * t); h = H * (max(1e-3, 1 - abs(2 * (t - .06) / 1.06 - 1) ** 2.6)) ** .55 * (.62 + .42 * math.sin(math.pi * min(1, .12 + .72 * t)))
        for j in range(k): a = math.pi * j / (k - 1); G[i, j] = (-w * math.copysign(abs(math.cos(a)) ** .72, math.cos(a)), 3 + h * math.sin(a) ** .62, z)
    m.nappe(G, 'noir_sat')
    m.boite(0, 2, 0, W * .8, 3, L * .86, 'nuit', b=1)
    for x in (-3.4, 3.4): m.boite(x, H * .80, -L * .27, .9, 8, L * .42, 'nuit', b=.3)
    m.cyl(0, H * .80, -L * .27, 8.4, 5.4, 'x', 'led', b=1, n=28)


def tapis(m, w=760, d=300):
    m.piece('tapis', 'tapis'); m.prisme(rect(w, d, 14), [], 3, 'caoutchouc', face='y', y=3, b=.8)
    m.prisme(rect(w, d, 14), [rect(w - 5, d - 5, 12)], 1, 'bleu', face='y', y=3.4, b=.2)


def lieu(x, y, z, yaw=.92):
    """Place vue par la personne assise au bureau : x à droite, y en haut, z vers elle (unité : 100 mm)."""
    return (x * math.cos(yaw) - z * math.sin(yaw), y, x * math.sin(yaw) + z * math.cos(yaw))


def bureau(m, yaw=.92):
    """Le PC à gauche, l'écran, le clavier et la souris à droite, face à la personne."""
    tour(m, mode='air', porte=True, cables=True)
    m.piece('sol', 'sol'); T = rot('y', -yaw)
    pose = lambda x, z: m.pousse(T, tr(x, -242, z))       # x : vers la droite de la personne, z : vers elle
    pose(612, 10); m.pousse(rot('y', -.10)); ecran(m); m.retire(); m.retire()
    pose(585, 325); tapis(m); m.retire()
    pose(490, 330); m.pousse(tr(0, 3, 0)); clavier(m); m.retire(); m.retire()
    pose(745, 335); m.pousse(tr(0, 3, 0), rot('y', .08)); souris(m); m.retire(); m.retire()
    return m
