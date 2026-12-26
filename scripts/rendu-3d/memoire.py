# Mémoire : barrettes DIMM (PC fixe) et SODIMM (portable), avec leurs emplacements.
from commun import *
from shapely.ops import unary_union
import carte_mere as cm

L = 133.35


def pcb_dimm(m, sticker=True):
    """Circuit nu, contacts et puces. x : épaisseur, z : longueur, y = 0 : bas du circuit."""
    enc = -4.4                                    # encoche du détrompeur (DDR5, presque au milieu)
    g = Polygon([(-L / 2, 0), (L / 2, 0), (L / 2, 31.2), (-L / 2, 31.2)]).difference(unary_union([Polygon(rect(1.9, 8, .8, x=enc, y=0)), Polygon(disque(1.6, -L / 2, 18, 14)), Polygon(disque(1.6, L / 2, 18, 14))]))
    m.pousse(FACES['x'])                          # face +x : x de la face = -z
    forme(m, g, 1.27, 'pcb', z=.635, b=.2)
    m.retire()
    pp = m.p
    for s_ in (1, -1):
        P, T = [], []
        for i in range(144):
            z = (i - 71.5) * .85
            if abs(-z - enc) < 1.7: continue
            k = len(P); x = s_ * .66; P += [(x, .7, z - .28), (x, 5.2, z - .28), (x, 5.2, z + .28), (x, .7, z + .28)]; T += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
        m.p = 'conn' if pp == 'chips' else pp; m.ajoute(P, [(s_, 0, 0)] * len(P), np.array(T)[:, ::1 if s_ > 0 else -1], 'or'); m.p = pp
        for i in range(8):
            z = -56.5 + i * 14.6 + (10.8 if i > 3 else 0)
            m.pousse(tr(s_ * .635, 15.4, z), FACES['x' if s_ > 0 else '-x']); m.boite(0, 0, .5, 11, 13.4, 1, 'puce', b=.2, sans='-z')
            if s_ > 0: m.image('ram-puce', 0, 0, 1.02, 9, 6, mat='imgt', pas=None)
            m.retire()
        m.pousse(tr(s_ * .635, 0, 0), FACES['x' if s_ > 0 else '-x']); m.boite(0, 18, .45, 6.4, 6.4, .9, 'puce', b=.15, sans='-z'); m.boite(0, 10, .4, 3, 3.6, .8, 'puce', b=.12, sans='-z')
        for i in range(16): m.boite((i - 7.5) * 7.4 + (2.6 if i % 2 else 0), 7.6, .35, 1.0, 1.7, .7, 'ceramique', b=.1, sans='-z')
        for i in range(6): m.boite(-6 + i * 2.4, 25.4, .35, 1.7, 1.0, .7, 'ceramique', b=.1, sans='-z')
        m.retire()


def coque(m, s_, nom, etiquette):
    """Une des deux coques du dissipateur, côté s_ (+1 : +x)."""
    m.pousse(tr(s_ * 1.7, 0, 0), FACES['x' if s_ > 0 else '-x'])
    c = Polygon(chanfrein([(-67, 7.4), (67, 7.4), (67, 34.5), (58, 41), (22, 41), (15, 36.6), (-15, 36.6), (-22, 41), (-58, 41), (-67, 34.5)], [2, 2, 2, 1, 1, 1, 1, 1, 1, 2]))
    forme(m, c, 1.5, 'graphite', z=1.5, b=.5)
    d = c.buffer(-1.6, join_style='mitre')
    forme(m, bande(-60, -4, -20, 46, 15).intersection(d), 1.0, 'argent', z=2.3, b=.35)
    forme(m, bande(-43, -4, -3, 46, 3).intersection(d), 1.0, 'argent', z=2.3, b=.35)
    for i in range(4): forme(m, bande(38 + i * 7, -4, 78 + i * 7, 46, 1.6).intersection(d), .7, 'graphite2', z=2.1, b=.2)
    if etiquette: pp = m.p; m.p = 'label' if pp == 'heat' else pp; m.image(nom, 20, 19.5, 1.54, 56, 18, mat='imgt', pas=None); m.p = pp
    m.retire()


def barre(m):
    """Barre lumineuse et embouts, au sommet."""
    m.boite(0, 41.4, 0, 6.6, 2.0, 132, 'graphite2', b=.5)
    m.prisme([(-2.9, 0), (2.9, 0), (2.4, 2.6), (1.3, 3.4), (-1.3, 3.4), (-2.4, 2.6)], [], 128, 'led_blanc', face='z', z=64, y=42.2, b=.5)
    for s_ in (-1, 1): m.boite(0, 43.2, s_ * 65.6, 6.6, 5.2, 2.6, 'argent', b=.7)
    for f in ('x', '-x'): m.halo_barre(3.6 if f == 'x' else -3.6, 43.6, 0, 128, 13, f, 0, .62)


def etiquettes(m):
    planche(m, 'ram-puce', 9, 6, lambda e: (e.texte(4.5, 4, 'DDR5', 1.7, col=(150, 160, 176, 255), ancre='mm'), e.texte(4.5, 1.7, '16 Gb', 1.3, col=(120, 130, 146, 255), ancre='mm')), 14)
    G = (168, 179, 196, 255)
    planche(m, 'ram-nom', 56, 18, lambda e: (e.texte(0, 14.8, 'HELPCONFIG', 2.5, G, 'Bold', espace=.5), e.texte(0, 7.4, '16 Go', 6.4, gras='Bold'),
        e.texte(28, 9.4, 'DDR5-6000', 2.9, gras='SemiBold'), e.texte(28, 5.2, 'CL30  ·  1,35 V', 2.4, G, 'Medium')), 16)


def scene_dimm(m):
    etiquettes(m)
    m.piece('dual', 'base')
    Lp = 168; m.pousse(FACES['y']); m.prisme(rect(64, Lp, 4, x=0, y=0), [], 1.6, 'pcb', b=.25, pas=0, z=-.02); m.retire()
    from circuit import pistes
    planche(m, 'ram-pcb', 64, Lp, lambda e: (pistes(e, 64, Lp, 3, [(6, 30, 8, 96, 5, 1.5), (56, 40, 58, 120, 4, 1.5), (18, 6, 34, 9, 5, 1.4)], densite=.8),
        [e.texte(32 + x, 9.4, n, 3.3, (214, 223, 236, 255), 'Bold', 'mm') for x, n in ((-14.25, 'A1'), (-4.75, 'A2'), (4.75, 'B1'), (14.25, 'B2'))], e.texte(32, 4.4, 'DDR5', 3.2, (150, 163, 182, 255), 'Bold', 'mm')), 9, (20, 28, 40, 255))
    m.image('ram-pcb', 0, .02, 0, 63.4, Lp - .6, 'y', pas=3.6 if m.pas else 0)
    X = (-14.25, -4.75, 4.75, 14.25)
    for i, x in enumerate(X):
        cm.port_dimm(m, x, 0, leviers=i in (0, 2), gris=i in (1, 3))
    for n, x in ((1, X[1]), (2, X[3])):
        for s_, nom in ((-1, 'clipA'), (1, 'clipB')):
            if n == 2: m.piece('dual', nom)
            m.pousse(tr(x, 0, 0)); cm.levier_dimm(m, s_); m.retire(); m.piece('dual', 'base')
    for n, x in ((1, X[1]), (2, X[3])):
        m.pousse(tr(x, 2.6, 0))
        m.piece('chips', 'mod%d' % n); pcb_dimm(m)
        m.piece('heat', 'c%dL' % n); coque(m, -1, 'ram-nom', True)
        m.piece('heat', 'c%dR' % n); coque(m, 1, 'ram-nom', True)
        m.piece('heat', 'c%dT' % n); barre(m); m.retire()
    r = np.random.RandomState(2); m.piece('dual', 'base')
    for i in range(26):
        x, z = r.choice([-1, 1]) * r.uniform(21.5, 29), r.uniform(-74, 74); w = r.choice([1.6, 2, 3.2]); m.boite(x, .5, z, w * .5, 1, w, 'ceramique' if r.rand() < .6 else 'puce', b=.14, sans='-y', pas=None)
    return m


# ---------- SODIMM ----------
W = 69.6


def sodimm(m, etiquette=True):
    """Couchée : x = longueur, z = profondeur (contacts vers -z), y = 0 : dessous du circuit."""
    m.pousse(FACES['y'])
    enc = 3.4
    g = Polygon([(-W / 2, -15), (W / 2, -15), (W / 2, 15), (-W / 2, 15)]).difference(unary_union([Polygon(rect(1.6, 8, .7, x=enc, y=15)), Polygon(disque(1.7, -W / 2, -6.5, 14)), Polygon(disque(1.7, W / 2, -6.5, 14))]))
    m.piece('heat'); m.c = m.cs; forme(m, g, 1.2, 'pcb2', z=1.2, b=.2)
    m.piece('conn', m.cs)
    for z, s_ in ((1.22, 1), (-.02, -1)):
        P, T = [], []
        for i in range(130):
            x = (i - 64.5) * .5
            if abs(x - enc) < 1.2: continue
            k = len(P); P += [(x - .17, 11.4, z), (x + .17, 11.4, z), (x + .17, 14.6, z), (x - .17, 14.6, z)]; T += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
        m.ajoute(P, [(0, 0, s_)] * len(P), np.array(T)[:, ::s_], 'or')
    m.piece('chips', m.cs)
    for i in range(4):
        x = -25.5 + i * 17
        m.boite(x, -3.4, 1.7, 9.6, 12.4, 1.0, 'puce', b=.2, sans='-z'); m.boite(x, -3.4, -.5, 9.6, 12.4, 1.0, 'puce', b=.2, sans='+z')
        if not etiquette: m.image('so-puce', x, -3.4, 2.22, 8, 6, mat='imgt', pas=None)
    m.piece('spd', m.cs); m.boite(-8.5, 7.4, 1.6, 5, 4, .8, 'puce', b=.15, sans='-z'); m.boite(12, 7.4, 1.6, 5.4, 5.4, .8, 'puce', b=.15, sans='-z'); m.boite(20, 7.2, 1.9, 4, 4, 1.4, 'gris', b=.4, sans='-z', col='#454D59')
    r = np.random.RandomState(8)
    for i in range(26): m.boite(r.uniform(-32, 32) if i % 2 else -30 + i * 2.3, 9.8 if i % 2 else 5.0 if i % 4 else 9.8, 1.5, .8, 1.5, .6, 'ceramique', b=.1, sans='-z', pas=None)
    if etiquette:
        m.piece('label', m.cs)
        m.prisme(rect(50, 13.6, .6, x=0, y=-3.4), [], .12, 'blanc', z=2.36, b=.03, dos=False); m.image('so-nom', 0, -3.4, 2.4, 50, 13.6, mat='imgt', pas=None)
    m.retire()


def port_sodimm(m, z, clips=None):
    """Connecteur de portable : bloc noir au fond, deux bras métalliques sur les côtés."""
    m.piece('dual', 'base')
    m.prisme(rect(W + 6, 7.4, .8), [], 6.4, 'noir_sat', face='y', y=6.4, z=z - 14.6, b=.5, dos=False)
    m.boite(0, 4.6, z - 10.8, W + 1, 1.5, .5, 'or', b=.1)
    for i, s_ in enumerate((-1, 1)):
        m.piece('dual', clips[i] if clips else 'base')
        m.boite(s_ * (W / 2 + 2.6), 3.4, z + 3, 1.4, 4.8, 28, 'acier', b=.3); m.boite(s_ * (W / 2 + 1.6), 6.2, z + 8.5, 2.6, .8, 5, 'acier', b=.25); m.boite(s_ * (W / 2 + 3.4), 4.4, z + 14.6, 3.6, 4.4, 4.2, 'gaine', b=.7)
    m.piece('dual', 'base')


def scene_sodimm(m):
    planche(m, 'so-puce', 8, 6, lambda e: (e.texte(4, 4, 'DDR5', 1.5, col=(150, 160, 176, 255), ancre='mm'), e.texte(4, 1.8, '16 Gb', 1.2, col=(120, 130, 146, 255), ancre='mm')), 14)
    N, F = (22, 28, 40, 255), (60, 70, 88, 255)
    planche(m, 'so-nom', 50, 13.6, lambda e: (e.texte(2, 10.6, 'SODIMM DDR5', 2.1, F, 'Bold'), e.texte(2, 5, '16 Go', 5, N, 'ExtraBold'), e.texte(27, 10.6, '5600 MT/s', 2.1, N, 'Bold'),
        e.texte(27, 7, 'CL46  ·  1,1 V', 1.8, F, 'SemiBold'), e.texte(27, 3.8, '262 broches', 1.8, F, 'SemiBold')), 16)
    from circuit import pistes
    D = 92; m.piece('dual', 'base'); m.pousse(FACES['y']); m.prisme(rect(104, D, 4), [], 1.4, 'pcb', b=.25, pas=0, z=-.02); m.retire()
    planche(m, 'so-pcb', 104, D, lambda e: pistes(e, 104, D, 5, [(12, 6, 90, 14, 6, 1.5), (30, 78, 60, 88, 8, 1.4)], densite=.9), 9, (20, 28, 40, 255)); m.image('so-pcb', 0, .02, 0, 103.4, D - .6, 'y', pas=3.6 if m.pas else 0)
    port_sodimm(m, -20); port_sodimm(m, 20, ('clipA', 'clipB'))
    for n, z in ((1, -20), (2, 20)):
        m.cs = 'mod1' if n == 1 else 'mod2'; m.piece('heat', m.cs); m.pousse(tr(0, 4.2, z)); sodimm(m, n == 2); m.retire()
    r = np.random.RandomState(9); m.piece('dual', 'base')
    for i in range(24):
        s_ = r.choice([-1, 1]); x, z = s_ * r.uniform(43, 49), r.uniform(-42, 42); w = r.choice([1.6, 2, 3.2]); m.boite(x, .5, z, w * .5, 1, w, 'ceramique' if r.rand() < .6 else 'puce', b=.14, sans='-y', pas=None)
    return m
