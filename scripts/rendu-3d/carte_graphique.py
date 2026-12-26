# Carte graphique : 300 x 122 x 52 mm. Ventilateurs vers +z, équerre côté -x, connecteur PCIe vers -y.
from commun import *
from shapely.ops import unary_union

XF = (-97, 0, 97)          # centres des ventilateurs
RF = 45.5                  # rayon des ouvertures
Z_AV = 39                  # face avant de la coque


def rond(x, y, r, n=64): return Polygon(disque(r, x, y, n))


def carte_graphique(m, detail=True, c=lambda n: n):
    """c : nom des couches dans la scène (la tour regroupe certaines couches)."""
    web = m.fin < 1; leger = m.fin < .5
    # ---------- Plaque arrière ----------
    m.piece('back', c('back'))
    contour = Polygon(chanfrein([(-148, -56), (148, -56), (148, 60), (-148, 60)], [4, 16, 10, 4]))
    fentes = [bande(76 + i * 9.2 - 17, -36, 76 + i * 9.2 + 17, 40, 4.4) for i in range(7)]
    trous = unary_union(fentes).intersection(Polygon(rect(76, 70, 6, x=101, y=2)))
    miroir = lambda g: __import__('shapely.affinity', fromlist=['scale']).scale(g, -1, 1, origin=(0, 0))
    forme(m, miroir(contour.difference(trous)), 2.4, 'graphite', face='-z', z=-7.6, b=.7)
    # Relief : barre claire en biais
    m.pousse(FACES['-z'])                      # repère de la face arrière : x vers la gauche
    barre = Polygon(chanfrein([(-142, -50), (40, -50), (54, -36), (-142, -36)], [3, 0, 0, 3]))
    forme(m, miroir(barre), 1.4, 'argent', z=9.0, b=.5)
    forme(m, miroir(Polygon(chanfrein([(60, -50), (128, -50), (142, -36), (74, -36)], [0, 0, 0, 0]))), 1.4, 'graphite2', z=9.0, b=.5)
    for x, y in ((-142, 54), (-60, 54), (50, 54), (142, 48), (142, -30), (-142, -28)): vis(m, -x, y, 7.6, 'z', 2.6, h=1.3)
    # Bride à ressort derrière la puce
    m.prisme(chanfrein(rect(56, 56, 0, x=46, y=4), 12), [rect(30, 30, 4, x=46, y=4)], 1.6, 'acier', z=9.2, b=.5)
    for sx in (-1, 1):
        for sy in (-1, 1): vis(m, 46 + sx * 21, 4 + sy * 21, 9.2, 'z', 2.8, h=2)
    planche(m, 'gpu-dos', 84, 34, lambda e: (
        e.texte(0, 30, 'CARTE GRAPHIQUE', 3.9, espace=.4, gras='Bold', col=(160, 172, 190, 255)), e.texte(0, 21.5, '16 Go GDDR6', 8.4, gras='Bold'),
        e.texte(0, 11, 'PCIe x16  ·  12V-2x6', 3.7, col=(160, 172, 190, 255), gras='Medium'), e.texte(0, 5, '300 mm  ·  2,5 slots', 3.7, col=(160, 172, 190, 255), gras='Medium')), 10)
    m.image('gpu-dos', -24, 34, 7.75, 84, 34, mat='imgt')
    planche(m, 'gpu-logo', 60, 9, lambda e: e.texte(0, 4.5, 'HELPCONFIG', 5.6, col=(20, 24, 31, 255), gras='ExtraBold', espace=1.2), 9)
    m.image('gpu-logo', 104, -43, 9.1, 60, 9, mat='imgt')
    m.retire()

    # ---------- Circuit imprimé, puce, mémoire, étages d'alimentation ----------
    m.piece('core', c('core'))
    pcb = Polygon([(-147, -50), (62, -50), (62, 34), (54, 42), (54, 56), (-147, 56)])
    trpcb = unary_union([rond(-46 + sx * 21, 4 + sy * 21, 2, 12) for sx in (-1, 1) for sy in (-1, 1)] + [rond(x, y, 1.8, 12) for x, y in ((-142, 50), (-142, -30), (48, 50), (56, -44))])
    forme(m, pcb.difference(trpcb), 1.6, 'pcb', z=.8, b=.2)
    m.boite(-46, 4, 1.7, 44, 44, 1.8, 'pcb2', b=.3, sans='-z')
    m.prisme(rect(44, 44, 1, x=-46, y=4), [rect(37, 37, 1, x=-46, y=4)], 1.3, 'acier', z=3.9, b=.3)
    m.boite(-46, 4, 3.3, 24, 21, 1.4, 'argent', b=.25, sans='-z', col='#7F93B5')
    for i in range(13):
        for sy in (-1, 1): m.boite(-46 - 13.8 + i * 2.3, 4 + sy * 14.6, 2.9, 1.2, .7, .6, 'ceramique', b=.1, sans='-z')
    for x, y in ((-84, 22), (-84, 4), (-84, -14), (-8, 22), (-8, 4), (-8, -14), (-60, 38), (-32, 38)):
        puce(m, x, y, .8, 14, 12, 1.2) if abs(y) < 30 else puce(m, x, y, .8, 12, 14, 1.2)
    planche(m, 'gpu-gddr', 10, 7, lambda e: (e.texte(0, 5, 'GDDR6', 2.1, col=(150, 160, 176, 255)), e.texte(0, 2, '2 Go', 1.7, col=(120, 130, 146, 255))), 14)
    for x, y in ((-84, 22), (-84, 4), (-84, -14), (-8, 22), (-8, 4), (-8, -14)): m.image('gpu-gddr', x + .4, y - .6, 2.04, 10, 7, mat='imgt')
    for i in range(7):            # bobines et étages d'alimentation
        x = 12 + (i % 2) * 13; y = 34 - (i // 2) * 15
        m.boite(x + 2, y, 4, 10.4, 10.4, 6.4, 'gris', b=.8, sans='-z', col='#3A414C'); m.boite(x + 2, y, 7.3, 6.6, 6.6, .3, 'gris', b=.1, sans='-z', col='#565F6C')
    for i in range(6): puce(m, 44, 28 - i * 11.4, .8, 6, 5, .9)
    for i in range(6): m.boite(-114, 38 - i * 13, 4, 9.6, 9.6, 6.4, 'gris', b=.8, sans='-z', col='#3A414C')
    for i in range(6): puce(m, -127, 38 - i * 13, .8, 6, 5, .9)
    for i in range(7): m.tourne([(3.1, 0), (3.1, 6.4), (2.6, 7), (0, 7)], 'argent', -138, 40 - i * 11, .8, 'z', b=.2, n=14)
    for i in range(5): m.tourne([(3.1, 0), (3.1, 6.4), (2.6, 7), (0, 7)], 'argent', 56, 24 - i * 10, .8, 'z', b=.2, n=14)
    rnd = np.random.RandomState(4)
    for i in range(0 if leger else 54 if web else 90):        # petits composants
        x, y = rnd.uniform(-140, 50), rnd.uniform(-46, 52)
        if (abs(x + 46) < 34 and abs(y - 4) < 32) or -98 < x < 3 and -24 < y < 48 or 4 < x < 60 and y > -28 or x < -106: continue
        w = rnd.choice([1.6, 2, 3.2]); q = rnd.rand() < .5
        m.boite(x, y, 1.3, w if q else w * .5, w * .5 if q else w, 1, 'ceramique' if rnd.rand() < .6 else 'puce', b=.12, sans='-z')
    puce(m, -22, -36, .8, 9, 9, 1.1); puce(m, 30, -38, .8, 8, 6, 1.1); puce(m, -120, -38, .8, 7, 7, 1.1)

    # ---------- Connecteur PCIe x16 ----------
    m.piece('pcie', c('core'))
    doigt = Polygon([(-108, -62), (-19.5, -62), (-19.5, -49.6), (-108, -49.6)]).difference(Polygon([(-96.6, -63), (-94.8, -63), (-94.8, -53.4), (-96.6, -53.4)]))
    forme(m, doigt, 1.6, 'pcb', z=.8, b=.4)
    for z in (.82, -.82):
        P, T = [], []
        for i in range(0 if leger else 82):
            x = -106.8 + i * 1.045
            if -97.6 < x < -94: continue
            k = len(P); a, b2 = (x - .34, x + .34); P += [(a, -61, z), (b2, -61, z), (b2, -53, z), (a, -53, z)]; T += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
        if P: m.ajoute(P, [(0, 0, 1 if z > 0 else -1)] * len(P), np.array(T)[:, ::1 if z > 0 else -1], 'or')
    m.prisme([(-19.5, -56), (-11, -56), (-11, -50), (-19.5, -50)], [], 1.6, 'pcb', z=.8, b=.2)

    # ---------- Prise d'alimentation 12V-2x6 ----------
    m.piece('power', c('core'))
    m.pousse(tr(22, 61, 4), FACES['y'])
    m.prisme(rect(22, 11, 1.2), [rect(2.2, 2.2, .3, x=(i - 2.5) * 3.0, y=(j - .5) * 3.4 + .4) for i in range(6) for j in range(2)] + [rect(1.3, 1, .2, x=(i - 1.5) * 1.9, y=-4.4) for i in range(4)], 13, 'noir_sat', b=.5, pas=0 if web else 0)
    m.boite(0, 6.2, -5, 8, 1.6, 8, 'noir_sat', b=.4)
    for i in range(6):
        for j in range(2): m.boite((i - 2.5) * 3.0, (j - .5) * 3.4 + .4, -6, 1.1, 1.1, 8, 'or', b=.2)
    m.retire()

    # ---------- Équerre et sorties vidéo ----------
    m.piece('out', c('out'))
    ports = [(38, 'HDMI', 15, 5.6), (17, 'DP', 16.2, 5.8), (-3, 'DP', 16.2, 5.8), (-23, 'DP', 16.2, 5.8)]
    m.pousse(tr(-151, 0, 0), FACES['-x'])        # x de la face = +z du monde
    eq = Polygon(rect(42, 118, 1.5, x=12, y=1, n=3))
    tr_p = [Polygon(rect(5.6 + 1.2, L + 1.2, 1, x=2.2, y=y)) for y, _, L, _ in ports]
    vents = [Polygon(rect(3.2, 15, 1.5, x=x, y=y, n=3)) for x in (14, 20, 26) for y in (40, 20, 0, -20)]
    forme(m, eq.difference(unary_union(tr_p + vents)), 1.2, 'argent', b=.25)
    m.retire()
    for y, nom, L, e in ports:        # coques métalliques des prises
        m.pousse(tr(-151.6, y, 2.2), FACES['-x'])
        ext = chanfrein(rect(6.6, L + .9), [1.6, .4, .4, 1.6]) if nom == 'HDMI' else chanfrein(rect(6.6, L + .9), [.4, .4, .4, 2.6])
        inn = chanfrein(rect(5.4, L - .3), [1.3, .3, .3, 1.3]) if nom == 'HDMI' else chanfrein(rect(5.4, L - .3), [.3, .3, .3, 2.2])
        m.prisme(ext, [inn], 14, 'acier', z=1.2, b=.2); m.boite(0, 0, -7, 6, L, 1, 'nuit', b=.1); m.boite(0, 0, -4, 1.4, L * .74, 8, 'noir', b=.2)
        for i in range(9): m.boite(.78, (i - 4) * L * .072, -3.8, .1, .7, 7, 'or', b=0)
        m.retire()
    m.boite(-144, 60.4, 12, 14, 1.4, 42, 'argent', b=.3); m.boite(-139, 60.4, 12, 10, 1.2, 18, 'argent', b=.3)
    vis(m, -141, 61.1, 4, 'y', 3.2)

    # ---------- Dissipateur : ailettes, caloducs, semelle ----------
    m.piece('heat', c('heat'))
    nf = 36 if leger else 46 if web else 78
    for i in range(nf):
        x = -140 + i * (282 / (nf - 1)); court = x > 62
        z0 = 9.5 if not court else 1.5
        m.boite(x, 2.5, (z0 + 30) / 2, .7, 105 if x < 132 else 92, 30 - z0, 'ailette', b=.08, pas=16 if m.pas else 0)
    m.boite(-46, 4, 7.2, 62, 60, 5.2, 'nickel', b=.7)
    m.boite(18, 12, 9.2, 26, 74, 1.6, 'alu', b=.4)
    m.boite(-118, 6, 9.2, 26, 84, 1.6, 'alu', b=.4)
    for i, y in enumerate((-30, -17, -4, 9, 22, 35)):       # caloducs qui dépassent en boucle
        L = 136 if i % 2 else 128
        m.cable([(-L, y, 21), (-60, y, 21), (-46, y * .55 + 3, 11.5), (-20, y * .7 + 2, 12), (10, y, 21), (L + 4, y, 21)], 3, 'nickel', n=8 if leger else 10 if web else 14)
        for sx, xx in ((-1, -L), (1, L + 4)): m.sphere(xx, y, 21, 3, 'nickel', 8 if web else 10)

    # ---------- Coque et ventilateurs ----------
    m.piece('fan', c('fan'))
    ext = Polygon(chanfrein([(-148, -58), (148, -58), (148, 62), (-148, 62)], [6, 22, 12, 6]))
    ouv = unary_union([rond(x, 2, RF) for x in XF])
    forme(m, ext.difference(ouv), 9, 'graphite', z=Z_AV, b=1.2)
    # Plaques claires en biais, coupées par les ouvertures : la signature de la carte.
    large = unary_union([rond(x, 2, RF + 4.2) for x in XF])
    dedans = ext.buffer(-3.2, join_style='mitre')
    for x, s_ in ((-48.5, 1), (48.5, 1)):
        forme(m, bande(x - 26, -70, x + 26, 74, 31).intersection(dedans).difference(large), 2.2, 'argent', z=Z_AV + 1.8, b=.6, mini=30)
    bouts = [bande(-172, -70, -120, 74, 26), bande(120, -70, 172, 74, 26)]
    for q in bouts: forme(m, q.intersection(dedans).difference(large), 2.2, 'argent', z=Z_AV + 1.8, b=.6, mini=30)
    for x in (-48.5, 48.5):
        for sy in (-1, 1): m.boite(x + sy * 18.6, 2 + sy * 52.5, Z_AV + 1.9, 13, 1.7, .5, 'led', b=.15); m.halo_barre(x + sy * 18.6, 2 + sy * 52.5, Z_AV + 2.5, 13, 8, k=.7)
    for x in XF: m.anneau(x, 2, Z_AV - 1, RF + 2.6, RF - .2, 3.6, 'z', 'graphite2', b=.8, n=m.cote(RF, 40, 72))
    # Flancs : tranche haute visible à travers la vitre, avec filet lumineux et nom.
    m.pousse(tr(0, 61.4, 0), FACES['y'])      # face du dessus : y de la face = -z
    flanc = Polygon(chanfrein([(-147, -34), (145, -34), (145, -20), (118, -8), (62, -8), (50, -20), (-147, -20)], [2, 2, 4, 3, 3, 4, 2]))
    forme(m, flanc, 2.4, 'graphite', z=1.2, b=.6)
    m.boite(-46, -27, 1.6, 176, 3.0, 1.2, 'led', b=.5); m.halo_barre(-46, -27, 2.6, 176, 15, k=.8)
    planche(m, 'gpu-flanc', 74, 12, lambda e: (e.logo(1, .5, 11, (225, 231, 240, 255)), e.texte(15, 6, 'HELPCONFIG', 5.4, gras='ExtraBold', espace=.9)), 12)
    m.image('gpu-flanc', 90, -17.5, 1.28, 74, 12, mat='imgt')
    m.retire()
    m.pousse(tr(0, -57.4, 0), FACES['-y']); forme(m, Polygon(chanfrein([(-30, 20), (143, 20), (143, 34), (-30, 34)], [6, 2, 2, 2])), 2.2, 'graphite', z=1.2, b=.6); m.retire()
    m.boite(146.6, 2, 27, 3, 96, 14, 'graphite', b=.8)
    m.couche(c('fans'))
    for i, x in enumerate(XF):
        ventilateur(m, 'gpu%d' % i, x, 2, Z_AV - 9, 2 * (RF - .6), 17, 'z', 11, -1 if i == 1 else 1, carre=False, led=False, pale='noir_sat', cadre='noir')
    return m
