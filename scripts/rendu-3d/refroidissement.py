# Refroidissement du processeur. Repère de la carte mère, centré sur le processeur :
# y = 0 sur le circuit, x : arrière -> avant du boîtier, z : haut -> bas.
from commun import *
from shapely.ops import unary_union

Y_CPU = 8.45                      # dessus du capot du processeur


def fixation(m, dx=0):
    for s in (-1, 1):
        m.boite(dx, 13.4, s * 33, 50, 2.2, 9, 'acier', b=.5)
        for sx in (-1, 1):
            m.cyl(dx + sx * 20, 8, s * 33, 2.6, 12, 'y', 'acier', n=12); vis(m, dx + sx * 20, 14.5, s * 33, 'y', 4, h=3)


def ventirad(m, couches=('cool', 'coolFan'), nom='cool', web=None):
    web = m.fin < 1 if web is None else web
    m.piece(nom, couches[0]); fixation(m)
    # Semelle en cuivre, bloc et caloducs
    m.boite(0, Y_CPU + 3.4, 0, 42, 6.6, 42, 'cuivre', b=.6); m.boite(0, 21.6, 0, 40, 13, 48, 'argent', b=.8)
    for i in range(7): m.boite(-17 + i * 5.7, 32, 0, 1.4, 9, 44, 'alu', b=.3)
    H0, H1 = 45, 149
    for i, x in enumerate((-17, -8.5, 0, 8.5, 17)):
        zl = 47 if i % 2 else 35
        for s in (-1, 1): m.cable([(x * .86, 17.4, 0), (x * .86, 17.4, s * 13), (x, 21, s * 26), (x, 33, s * (zl - 3)), (x, 47, s * zl), (x, H1 + 1.6, s * zl)], 3, 'nickel', n=10 if web else 16)
    # Ailettes découpées, bord avant en dents pour un passage d'air plus doux
    dents = [(24, -58), (24, -40), (20, -31), (24, -22), (20, -11), (24, 0), (20, 11), (24, 22), (20, 31), (24, 40), (24, 58)]
    c = Polygon(chanfrein([(-24, -58)] + dents[:1] + dents[1:-1] + dents[-1:] + [(-24, 58)], [5, 3] + [0] * 9 + [3, 5]))
    n = 24 if web else 44
    m.pousse(FACES['y'])
    for i in range(n): forme(m, c, .5, 'ailette', z=H0 + (H1 - H0) * i / (n - 1), b=.1, pas=17 if m.pas else 0)
    m.retire()
    # Tranches repliées : les ailettes tiennent ensemble
    for s in (-1, 1): m.boite(-20, (H0 + H1) / 2, s * 58, 5, H1 - H0, .7, 'ailette', b=.1)
    # Capot
    m.pousse(FACES['y'])
    cap = Polygon(chanfrein(rect(52, 122, 0), [8, 3, 8, 3]))
    forme(m, cap, 4.6, 'graphite', z=H1 + 7.4, b=1.1)
    d = cap.buffer(-2.6, join_style='mitre')
    forme(m, bande(-60, -26, 60, 46, 27).intersection(d), 1.6, 'argent', z=H1 + 8.7, b=.5); forme(m, bande(-60, -50, 60, 22, 5).intersection(d), 1.6, 'argent', z=H1 + 8.7, b=.5)
    planche(m, 'cool-nom', 50, 9, lambda e: e.texte(25, 4.5, 'HELPCONFIG', 4.1, (22, 27, 36, 255), 'ExtraBold', 'mm', .7), 12)
    m.image('cool-nom', 0, 10, H1 + 8.76, 50, 9, angle=math.atan2(72, 120), mat='imgt', pas=None)
    m.pousse(tr(0, -33, H1 + 7.6), rot('z', math.atan2(72, 120))); m.boite(0, 0, 0, 30, 2, 1, 'led', b=.3); m.halo_barre(0, 0, .9, 30, 12, k=.8); m.retire()
    m.retire()
    # Ventilateur, côté avant
    m.couche(couches[1]); ventilateur(m, 'cool', 38, (H0 + H1) / 2, 0, 120, 25, 'x', 9, 1, vitesse=5.0)
    for s in (-1, 1): m.cable([(-20, 80, s * 58.6), (20, 80, s * 61.4), (50.6, 80, s * 61.4), (51.4, 80, s * 56)], .8, 'acier', n=6, lisse=False); m.cable([(-20, 116, s * 58.6), (20, 116, s * 61.4), (50.6, 116, s * 61.4), (51.4, 116, s * 56)], .8, 'acier', n=6, lisse=False)


def radiateur(m, x, y, z, L=277, l=120, h=27, web=None):
    """Radiateur à plat (long selon z), dessous à y."""
    web = m.fin < 1 if web is None else web
    for s in (-1, 1):
        m.boite(x + s * (l / 2 - 3), y + h / 2, z, 6, h, L, 'graphite', b=1)
        m.boite(x, y + h / 2, z + s * (L / 2 - 11), l - 8, h, 22, 'graphite', b=2)
    n = 9 if web else 13
    for i in range(n): m.boite(x - l / 2 + 10 + i * (l - 20) / (n - 1), y + h / 2, z, 1.8, h - 4, L - 42, 'graphite2', b=.3)
    k = 34 if web else 120
    for i in range(n - 1):
        for j in range(k) if not web else range(k): m.boite(x - l / 2 + 10 + (i + .5) * (l - 20) / (n - 1), y + h / 2, z - (L - 48) / 2 + j * (L - 48) / (k - 1), (l - 20) / (n - 1) - 2, h - 7, .6, 'alu', b=0, pas=None if web else 0)


def raccord(m, x, y, z, face, r=8, L=13, mat='argent'):
    m.pousse(tr(x, y, z), FACES[face]); m.cyl(0, 0, L * .22, r * 1.1, L * .44, 'z', 'graphite', b=.6, n=20); m.tourne([(0, L * .4), (r, L * .4), (r, L), (0, L)], mat, b=.7, n=20)
    for k in range(12): m.pousse(rot('z', k * math.pi / 6)); m.boite(r, 0, L * .7, .8, 1.4, L * .42, mat, b=.2); m.retire()
    m.retire()


def pompe_aio(m):
    """Bloc-pompe rond : semelle en cuivre, corps en deux étages, anneau lumineux et écran."""
    fixation(m); m.cyl(0, Y_CPU + 1.8, 0, 27, 3.4, 'y', 'cuivre', b=.4)
    m.tourne([(0, 12), (35, 12), (37.5, 15), (37.5, 28), (0, 28)], 'graphite', 0, 0, 0, 'y', b=1.2)
    m.anneau(0, 29.2, 0, 37, 30, 2.4, 'y', 'led', b=.4)
    m.tourne([(0, 30), (37.5, 30), (37.5, 45), (34.5, 49), (0, 49)], 'graphite2', 0, 0, 0, 'y', b=1.4)
    m.anneau(0, 49.6, 0, 34.4, 31.2, 2.4, 'y', 'argent', b=.7); m.anneau(0, 49.6, 0, 30.8, 28, 2.2, 'y', 'led', b=.5); m.halo_anneau(0, 52, 0, 'y', 29.4, 13, 15, .9)
    m.cyl(0, 49.2, 0, 27.8, 2.4, 'y', 'noir_sat', b=.6)
    # Écran rond, fond noir : il couvre toute la face du bloc
    planche(m, 'aio-ecran', 56, 56, lambda e: (e.g.ellipse([4, 4, 56 * e.px - 5, 56 * e.px - 5], fill=(9, 13, 21, 255)), e.texte(28, 31, '42°', 17, (232, 240, 252, 255), 'Bold', 'mm'), e.texte(28, 17.6, 'PROCESSEUR', 3.9, (125, 176, 255, 255), 'Bold', 'mm', .2)), 9, fond=(9, 13, 21, 0))
    # L'écran se lit à l'endroit dans le boîtier : le haut de l'image va vers -z.
    m.image('aio-ecran', 0, 51.2, 0, 56, 56, 'y', mat='imgt', pas=None)
    # Sorties des tubes, sur le côté du corps
    m.boite(0, 28, 34, 46, 24, 14, 'graphite', b=2.4)


def bloc_eau(m):
    """Bloc à eau : semelle nickelée et chambre transparente. Le liquide arrive froid (bleu) et repart chaud (rouge)."""
    fixation(m); m.boite(0, Y_CPU + 3, 0, 62, 5.6, 62, 'nickel', b=.8)
    m.prisme(chanfrein(rect(68, 68, 0), 9), [chanfrein(rect(54, 54, 0), 7)], 17, 'graphite', face='y', y=32, b=1.2)
    for s, mat in ((1, 'liquide'), (-1, 'liquide_chaud')): m.pousse(tr(0, 0, s * 13.6)); m.prisme(chanfrein(rect(53, 26.4, 0), 5), [], 13, mat, face='y', y=29, b=.6); m.retire()
    m.prisme(chanfrein(rect(54, 54, 0), 7), [], 3, 'verre', face='y', y=33, b=.5)
    for i in range(13): m.boite(-18 + i * 3, 29.4, 0, 1.2, 1.4, 30, 'nickel', b=.2)
    for s in (-1, 1): m.boite(s * 30.6, 33, 0, 2.2, 1.6, 46, 'led', b=.4); m.halo_barre(s * 30.6, 34.4, 0, 46, 12, 'y', math.pi / 2, .7)
    for sx in (-1, 1):
        for sz in (-1, 1): vis(m, sx * 28.4, 32, sz * 28.4, 'y', 3, h=1.8)
