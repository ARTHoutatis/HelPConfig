# Carte mère ATX : 244 x 305 mm. x : arrière -> avant, z : haut -> bas, y : sortie des composants.
# Le dessus du circuit est à y = 0.
from commun import *
from circuit import pistes, serpentin
from shapely.ops import unary_union

SOCLE = (-26, -62)                      # centre du processeur
DIMM_X = (34, 43.5, 53, 62.5); DIMM_Z = -62
PCIE_Z = 24.0                           # premier port PCIe x16
TROUS = [(-105, -142), (22, -142), (112, -142), (-105, 13), (22, 9.5), (112, 13), (-105, 140), (22, 140), (112, 140)]


def dessus(m, y=0): return m.pousse(tr(0, y, 0), FACES['y'])       # dans la face : x, y = -z


def port_dimm(m, x, z=DIMM_Z, L=142, ouvert=False, leviers=True, gris=False):
    """Emplacement de mémoire, posé sur la carte (long selon z)."""
    m.pousse(tr(x, 0, z))
    m.prisme(rect(6.6, L - 10, 1), [rect(1.5, 58, .2, y=-32.6), rect(1.5, 66, .2, y=31.6)], 8.8, 'noir_sat' if not gris else 'gris', face='y', y=8.8, b=.5, dos=False)
    m.boite(0, 1.2, 0, .9, 1.6, L - 12, 'or', b=.1)
    for s in (-1, 1):
        m.boite(0, 6, s * (L / 2 - 3.4), 7.4, 12, 7.2, 'noir_sat', b=.8, sans='-y')
        if leviers: levier_dimm(m, s, L)
    m.retire()


def levier_dimm(m, s, L=142):
    m.pousse(tr(0, 0, s * (L / 2 - 2.4)))
    m.prisme([(-2, 0), (2, 0), (2.6, 12), (5, 17), (4.4, 19.4), (-1.6, 19.4), (-2, 14)] if s > 0 else [(2, 0), (-2, 0), (-2.6, 12), (-5, 17), (-4.4, 19.4), (1.6, 19.4), (2, 14)], [], 5.4, 'gaine', face='-x', x=-2.7, y=0, b=.6)
    m.retire()


def port_pcie(m, x0, z, L=89, renfort=True, levier=True):
    """Port PCIe : x0 = bord côté arrière, long selon x."""
    n = Polygon(rect(L, 7.4, .8, x=L / 2)); fente = [rect(11, 1.7, .2, x=7.4), rect(L - 17.4, 1.7, .2, x=(L + 11.4) / 2 + 1.6)] if L > 40 else [rect(11, 1.7, .2, x=7.4), rect(L - 17.8, 1.7, .2, x=(L + 11.4) / 2 + 1.4)]
    m.pousse(tr(x0, 0, z), FACES['y'])
    m.prisme(list(n.exterior.coords), fente, 11, 'noir_sat', z=11, b=.5, dos=False)
    m.boite(L / 2, 0, 1.4, L - 4, 1.1, 2, 'or', b=.1)
    if renfort:
        for s in (-1, 1): m.boite(L / 2, s * 4.0, 5.6, L + 1.6, .5, 11.2, 'argent', b=.12)
        m.prisme(rect(L + 1.6, 8.5, .8, x=L / 2), [rect(L - 1.6, 5.2, .5, x=L / 2)], .5, 'argent', z=11.4, b=.15)
        for s in (-1, 1): m.boite(L / 2 + s * (L / 2 + .7), 0, 5.6, .5, 8.4, 11.2, 'argent', b=.12)
    if levier:
        m.boite(L + 5.4, 0, 4.4, 9.6, 6.4, 8.8, 'noir_sat', b=.6, sans='-z'); m.prisme([(0, 0), (4, 0), (6.4, 9), (4.4, 15), (0, 12)], [], 5.6, 'gaine', face='-y', x=L + 5.8, y=-2.8, b=.6)
    m.retire()


def connecteur(m, x, z, nx, nz, p, h, mat='noir_sat', mur=1.5, sens='y', ergot=None):
    """Prise blanche ou noire à broches, debout sur la carte."""
    w, d = nx * p + mur * 1.4, nz * p + mur * 1.4
    m.pousse(tr(x, 0, z), FACES['y'])
    m.prisme(rect(w, d, .6), [rect(p * .74, p * .74, .25 if m.fin >= 1 else 0, x=(i - (nx - 1) / 2) * p, y=(j - (nz - 1) / 2) * p) for i in range(nx) for j in range(nz)], h, mat, z=h, b=.4, dos=False)
    if m.fin >= .5:
        for i in range(nx):
            for j in range(nz): m.boite((i - (nx - 1) / 2) * p, (j - (nz - 1) / 2) * p, h * .42, .9, .9, h * .7, 'or', b=.15, sans='-z', pas=None)
    if ergot == 'x': m.boite(w / 2 + 1, 0, h * .62, 2, 7, h * .5, mat, b=.4)
    if ergot == 'y': m.boite(0, d / 2 + 1, h * .62, 7, 2, h * .5, mat, b=.4)
    m.retire()


def broches(m, x, z, nx, nz, p=2.54, h=8.4, base='noir', manque=()):
    """En-tête à broches dorées."""
    m.pousse(tr(x, 0, z)); m.boite(0, 1.2, 0, nx * p, 2.4, nz * p, base, b=.3, sans='-y')
    for i in range(nx):
        for j in range(nz):
            if (i, j) in manque: continue
            m.boite((i - (nx - 1) / 2) * p, h / 2, (j - (nz - 1) / 2) * p, .64, h, .64, 'or', b=.12 if m.fin >= .5 else 0, sans='-y', pas=None)
    m.retire()


def bobine(m, x, z, c=9.6, h=7.4):
    m.boite(x, h / 2, z, c, h, c, 'gris', b=1.0, sans='-y', col='#454D59', pas=0); m.boite(x, h + .06, z, c * .62, .3, c * .62, 'gris', b=.1, sans='-y', col='#5E6773')


def condo(m, x, z, r=3.2, h=7, bande=True):
    m.tourne([(r * 1.08, 0), (r * 1.08, .8), (r, 1.2), (r, h), (0, h)], 'argent', x, 0, z, 'y', b=.3, n=m.cote(r, 12, 24))
    if bande: m.tourne([(r + .04, 1.6), (r + .04, h - .5)], 'noir', x, 0, z, 'y', b=0, n=m.cote(r, 12, 24))


def port_m2(m, x0, z, L=80, ecrou=True):
    """Emplacement M.2 : connecteur à x0 (arrière), le SSD part vers +x."""
    m.boite(x0 - 2.6, 2.1, z, 6.4, 4.2, 22, 'noir_sat', b=.4, sans='-y'); m.boite(x0 + .7, 2.2, z, .4, 1.2, 19, 'or', b=.1)
    if ecrou: m.tourne([(3, 0), (3, 1.7), (1.3, 1.7), (1.3, 0)], 'or', x0 + L, 0, z, 'y', b=.2, n=16)


def radiateur_m2(m, x0, z, L=92, l=25, h=4.6, y=3.6, nom=None):
    m.pousse(tr(x0 + L / 2 - 4, y, z), FACES['y'])
    g = Polygon(chanfrein(rect(L, l), [3, 6, 3, 6]))
    forme(m, g, h, 'graphite', z=h, b=.7)
    for i in range(5): forme(m, bande(-L * .40 + i * 5.2, -l * .7, -L * .40 + 9 + i * 5.2, l * .7, 1.5).intersection(g.buffer(-2.2)), .7, 'argent', z=h + .6, b=.2)
    for s in (-1, 1): vis(m, s * (L / 2 - 4.4), 0, h, 'z', 2.5, h=1.2)
    if nom: m.image(nom, L * .17, 0, h + .06, 40, 8, mat='imgt')
    m.retire()


def dissipateur_vrm(m, x, z, w, d, h, sens='x', n=7):
    """Bloc d'aluminium rainuré."""
    m.boite(x, 3 + 2, z, w, 4, d, 'argent', b=.5)
    for i in range(n):
        if sens == 'x': m.boite(x - w / 2 + (i + .5) * w / n, 5 + h / 2, z, w / n * .58, h, d, 'argent', b=.4)
        else: m.boite(x, 5 + h / 2, z - d / 2 + (i + .5) * d / n, w, h, d / n * .58, 'argent', b=.4)


def silkscreen(e):
    """Pistes et textes, repère : x = x + 122, y = 152.5 - z (haut de la carte en haut)."""
    X = lambda x: x + 122; Y = lambda z: 152.5 - z
    F = [(X(-4), Y(-70), X(30), Y(-90), 14, 1.5), (X(-4), Y(-52), X(30), Y(-36), 14, 1.5), (X(-26), Y(-36), X(-40), Y(16), 16, 1.35), (X(-14), Y(-36), X(6), Y(14), 10, 1.35),
         (X(-50), Y(-60), X(-84), Y(-70), 8, 1.5), (X(-30), Y(-88), X(-20), Y(-118), 9, 1.8), (X(66), Y(-40), X(104), Y(-52), 7, 1.9), (X(66), Y(0), X(104), Y(24), 8, 1.7),
         (X(40), Y(92), X(-10), Y(70), 12, 1.4), (X(76), Y(60), X(70), Y(16), 10, 1.5), (X(104), Y(92), X(112), Y(80), 6, 1.6), (X(74), Y(128), X(70), Y(144), 9, 1.6), (X(44), Y(104), X(-50), Y(104), 8, 1.5),
         (X(-88), Y(60), X(-112), Y(100), 7, 1.8), (X(-60), Y(86), X(-88), Y(130), 7, 1.8), (X(-20), Y(120), X(8), Y(146), 8, 1.6), (X(-70), Y(40), X(-104), Y(34), 6, 1.6)]
    pistes(e, 244, 305, 7, F)
    for k in (-118, -100, -30, -12): serpentin(e, X(8), Y(k), 20, 6, 1.5, .8)
    b = (212, 221, 234, 255); g = (150, 163, 182, 255)
    for i, n in enumerate(('A1', 'A2', 'B1', 'B2')): e.texte(X(DIMM_X[i]), Y(14), n, 3.1, b, ancre='mm')
    e.texte(X(48), Y(19.4), 'DDR5', 4.4, b, 'Bold', 'mm'); e.texte(X(-26), Y(-94), 'SOCKET AM5', 3.4, b, 'Bold', 'mm')
    e.texte(X(-79), Y(PCIE_Z - 7.4), 'PCIE_1   x16', 3.1, b); e.texte(X(-79), Y(56.5), 'PCIE_2   x1', 2.8, g); e.texte(X(-79), Y(77), 'PCIE_3   x4', 2.8, g)
    e.texte(X(-79), Y(-9.5), 'M.2_1', 2.9, b); e.texte(X(103), Y(-76), 'ATX_24P', 2.8, b, ancre='rm'); e.texte(X(-104), Y(-130.6), 'CPU_12V', 2.6, b)
    e.texte(X(98), Y(50), 'SATA', 2.8, b, ancre='rm'); e.texte(X(-117), Y(66), 'AUDIO', 2.8, b); e.texte(X(95), Y(2), 'USB 3', 2.6, b, ancre='rm'); e.texte(X(66), Y(-147), 'CPU_FAN', 2.4, b)
    e.texte(X(74), Y(138), 'F_PANEL', 2.5, b); e.texte(X(-2), Y(138), 'USB 2', 2.5, b); e.texte(X(-84), Y(138), 'F_AUDIO', 2.5, b); e.texte(X(-46), Y(138), 'RGB', 2.5, b)
    for i in range(11): e.rect(X(-90), Y(74 + i * 6.4), .5, 3.4, (184, 150, 82, 255))
    for x, z in TROUS: e.rond(X(x), Y(z), 4.6, (184, 150, 82, 255)); e.rond(X(x), Y(z), 2, (8, 11, 17, 255))
    e.texte(X(-4), Y(131), 'HELPCONFIG  ·  ATX', 3.6, g, 'Bold', espace=.6)


def carte_mere(m, c=lambda n: n, seule=True, m2=True, ports=True, chip_c=None):
    """seule : carte de la documentation (tous les détails). c(nom) : couche de chaque zone."""
    web = m.fin < 1
    P = lambda p, k=None: m.piece(p if seule else 'mb', c(k or p))
    # ---------- Circuit ----------
    P('atx')
    g = Polygon(rect(244, 305, 3)).difference(unary_union([Polygon(disque(2, x, -z, 14)) for x, z in TROUS]))
    planche(m, 'mb-pcb', 244, 305, silkscreen, 5.6 if web else 9, (20, 28, 40, 255))
    dessus(m); forme(m, g, 1.6, 'pcb', b=.25, pas=0, z=-.02)
    m.retire()
    m.image('mb-pcb', 0, .02, 0, 243.4, 304.4, 'y', pas=4.6 if m.pas else 0)
    for x, z in TROUS: m.tourne([(1.9, 0), (3.6, 0), (3.6, .25), (1.9, .25)], 'or', x, .05, z, 'y', b=0, n=18)

    # ---------- Arrière : cache et ports ----------
    P('io')
    m.pousse(tr(-122, 0, 0), FACES['-x'])           # face arrière : x = z, y = y
    plaque = Polygon(rect(150, 44, 1.5, x=-72.5, y=21))
    trous = []
    usb = [(-138, 6.5), (-138, 13.5), (-138, 26.5), (-138, 33.5), (-118, 6.5), (-118, 13.5), (-118, 26.5), (-118, 33.5)]
    trous += [Polygon(rect(14.6, 6.6, .4, x=x, y=y + 1)) for x, y in usb]
    trous += [Polygon(rect(9.4, 3.6, 1.7, x=-99, y=8)), Polygon(rect(16, 6, 1, x=-99, y=22)), Polygon(rect(17, 6.4, 1, x=-99, y=34)), Polygon(rect(16.4, 13.6, .6, x=-77, y=10)), Polygon(rect(14.6, 6.6, .4, x=-77, y=26.5)), Polygon(rect(14.6, 6.6, .4, x=-77, y=33.5))]
    trous += [Polygon(disque(3.9, x, y, 20)) for x, y in ((-55, 11), (-55, 25))] + [Polygon(disque(3.6, x, y, 18)) for x in (-36, -23, -10) for y in (9, 23)]
    forme(m, plaque.difference(unary_union(trous)), 1.2, 'argent', z=2.2, b=.25)
    for x, y in usb + [(-77, 25.5), (-77, 32.5)]:
        m.prisme(rect(14.4, 6.4, .4, x=x, y=y + 1), [rect(13.4, 5.4, .3, x=x, y=y + 1)], 13, 'acier', z=1.8, b=.15); m.boite(x, y + 2, -5, 12.4, 1.8, 11, 'bleu', b=.2); m.boite(x, y + 1, -11, 13.4, 5.6, 1, 'nuit', b=.1)
    for x, y, w, h, r in ((-99, 8, 9.2, 3.4, 1.6), (-99, 22, 15.8, 5.8, .9), (-99, 34, 16.8, 6.2, .9), (-77, 10, 16.2, 13.4, .5)):
        m.prisme(rect(w, h, r, x=x, y=y), [rect(w - 1, h - 1, max(.2, r - .4), x=x, y=y)], 13, 'acier', z=1.8, b=.15); m.boite(x, y, -6, w * .7, 1.2 if h < 8 else 2.4, 9, 'noir', b=.2); m.boite(x, y, -11, w - 1, h - 1, 1, 'nuit', b=.1)
    for x, y in ((-55, 11), (-55, 25)): m.anneau(x, y, 4, 3.8, 1.6, 8, 'z', 'or', n=18)
    for k, (x, y) in enumerate((x, y) for x in (-36, -23, -10) for y in (9, 23)): m.anneau(x, y, 2, 3.5, 1.9, 2.2, 'z', ('noir', 'bleu', 'gris')[k % 3], n=18); m.cyl(x, y, -4, 2, 1, 'z', 'nuit', n=12)
    m.retire()
    # Cache en aluminium au-dessus des ports, même dessin en biais que la carte graphique
    dessus(m)
    cache = Polygon(chanfrein([(-121, -2), (-88, -2), (-72, 14), (-72, 128), (-84, 140), (-84, 149), (-121, 149)], [2, 3, 6, 4, 3, 2, 2]))
    forme(m, cache, 38, 'graphite', z=43, b=1.6)
    forme(m, bande(-134, 10, -60, 84, 26).intersection(cache.buffer(-3.4)), 1.6, 'argent', z=44.4, b=.6)
    forme(m, bande(-134, 46, -60, 120, 7).intersection(cache.buffer(-3.4)), 1.6, 'argent', z=44.4, b=.6)
    m.pousse(tr(-104, 116, 43.6), rot('z', math.pi / 4)); m.boite(0, 0, 0, 34, 2.2, .9, 'led', b=.3); m.boite(-6, -7, 0, 22, 2.2, .9, 'led', b=.3); m.halo_barre(-2, -3.4, .8, 32, 16, k=.8); m.retire()
    planche(m, 'mb-io', 52, 9, lambda e: e.texte(26, 4.5, 'HELPCONFIG', 4.3, col=(22, 27, 36, 255), gras='ExtraBold', espace=.8, ancre='mm'), 10)
    m.image('mb-io', -96, 48, 44.46, 52, 9, angle=math.pi / 4, mat='imgt')
    m.retire()

    # ---------- Étages d'alimentation ----------
    P('vrm', 'atx')
    for i in range(8): bobine(m, -62, -106 + i * 12.2)
    for i in range(6): bobine(m, -47 + i * 12.2, -112)
    for i in range(7): puce(m, -71, 0, -100 + i * 12.2, 5, 5, .9, 'y')
    for i in range(9): condo(m, -50.6, -96 + i * 8.2, 2.9, 6.4)
    for i in range(5): condo(m, -41 + i * 8.2, -101, 2.9, 6.4)
    P('vrm', 'vrmHeat')
    dissipateur_vrm(m, -72, -62, 14, 102, 20, 'z', 17)
    dissipateur_vrm(m, -13, -124, 84, 17, 19, 'x', 15)
    dessus(m)
    forme(m, Polygon(chanfrein([(-55, 114), (30, 114), (30, 134), (-47, 134), (-55, 126)], [2, 4, 2, 2, 2])), 2, 'graphite', z=26, b=.6)
    forme(m, bande(-14, 100, 6, 150, 12).intersection(Polygon(rect(80, 16, x=-12, y=124))), 1, 'argent', z=26.8, b=.4)
    m.retire()
    m.cable([(-70, 14, -100), (-70, 14, -114), (-64, 14, -122), (-52, 14, -124)], 3, 'nickel', n=14)

    # ---------- Processeur : socle ----------
    P('socket')
    socle(m, *SOCLE)

    # ---------- Mémoire ----------
    if seule: P('ram')
    else: m.piece('mb', c('ram-ports'))
    for i, x in enumerate(DIMM_X): port_dimm(m, x)

    # ---------- M.2, ports PCIe ----------
    P('m2', 'atx')
    port_m2(m, -58, 2)
    if m2:
        m.boite(-18, 3.1, 2, 80, .9, 22, 'pcb2', b=.15)
        for x in (-38, -18, 2): m.boite(x + 2, 4.1, 2, 14, 1.2, 13, 'puce', b=.2)
        P('m2', 'm2Heat'); planche(m, 'mb-m2', 40, 8, lambda e: e.texte(20, 4, 'M.2 NVMe', 4.6, col=(196, 206, 220, 255), gras='Bold', ancre='mm'), 9); radiateur_m2(m, -60, 2, nom='mb-m2')
    port_m2(m, -58, 86); port_m2(m, -58, 109)
    P('pcie')
    port_pcie(m, -80, PCIE_Z); port_pcie(m, -80, PCIE_Z + 40.6, 25, False, False); port_pcie(m, -80, PCIE_Z + 102, 89, False, True)

    # ---------- Chipset ----------
    P('chipset', 'atx'); puce(m, 76, 0, 86, 26, 26, 1.8, 'y')
    P('chipset', 'chipHeat')
    dessus(m); q = Polygon(chanfrein([(40, -124), (100, -124), (108, -116), (108, -62), (96, -50), (40, -50)], [2, 2, 2, 2, 2, 10]))
    forme(m, q, 9, 'graphite', z=12, b=1)
    forme(m, bande(30, -132, 118, -44, 24).intersection(q.buffer(-3)), 1.5, 'argent', z=13.3, b=.5)
    forme(m, bande(52, -138, 128, -62, 5).intersection(q.buffer(-3)), 1.5, 'argent', z=13.3, b=.5)
    m.pousse(tr(88, -66, 12.5), rot('z', math.pi / 4)); m.boite(-22, 0, 0, 24, 2, .9, 'led', b=.3); m.halo_barre(-22, 0, .8, 24, 12, k=.8); m.retire()
    planche(m, 'mb-puce', 40, 8, lambda e: e.texte(20, 4, 'CHIPSET', 5, col=(22, 27, 36, 255), gras='ExtraBold', espace=1.0, ancre='mm'), 10); m.image('mb-puce', 74, -88, 13.36, 40, 8, angle=math.pi / 4, mat='imgt')
    m.retire()

    # ---------- Alimentation ----------
    P('power')
    connecteur(m, 113.4, -46, 2, 12, 4.2, 13, ergot='x')
    for x in (-98, -78): connecteur(m, x, -145, 4, 2, 4.2, 13, ergot='y')

    # ---------- Audio ----------
    P('audio')
    # Puce audio sous son petit capot, puis huit condensateurs dorés.
    m.boite(-107, .9, 83, 15, 1.8, 13, 'graphite', b=.5); m.boite(-107, 1.85, 83, 12.6, .2, 10.6, 'noir_sat', b=.05)
    planche(m, 'mb-hd', 12, 6, lambda e: (e.texte(6, 4.2, 'HD', 2.3, gras='ExtraBold', ancre='mm'), e.texte(6, 1.7, 'AUDIO', 2.0, gras='ExtraBold', ancre='mm')), 12); m.image('mb-hd', -107, 1.98, 83, 12, 6, 'y', mat='imgt')
    for i in range(4):
        for j in range(2): x, z = -112 + j * 9, 98 + i * 9; m.tourne([(3, 0), (3, 7), (0, 7)], 'or', x, 0, z, 'y', b=.4, n=18); m.cyl(x, 7.05, z, 2.1, .3, 'y', 'argent', n=18, b=.1)

    # ---------- Connecteurs internes ----------
    P('headers')
    for k in range(2):                         # SATA couchés, deux par deux
        m.pousse(tr(121, 0, 66 + k * 18), FACES['x'])
        m.prisme(rect(15.6, 16, .8, y=8), [rect(12.4, 5, .4, y=4.2), rect(12.4, 5, .4, y=11.8)], 15, 'noir_sat', b=.5)
        for y in (4.2, 11.8): m.boite(0, y - .6, -6, 9.6, 1.1, 10, 'or', b=.15); m.boite(0, y, -11.5, 12.4, 5, .6, 'nuit', b=.05)
        m.retire()
    m.pousse(tr(119.6, 0, 8), FACES['x']); m.prisme(rect(28, 9, .8, y=5), [rect(25.4, 6.4, .4, y=5)], 12, 'noir_sat', b=.5); m.boite(0, 5, -9, 25.4, 6.2, .8, 'nuit', b=.05)
    for i in range(10):
        for y in (3.6, 6.4): m.boite((i - 4.5) * 2.2, y, -4.6, .6, .6, 8, 'or', b=.1)
    m.retire()
    for x, z in ((40, -147), (54, -147), (112, -96), (112, -112), (-60, 146)): connecteur(m, x, z, 4, 1, 2.54, 5.6, 'gaine', 1.2) if abs(x) < 80 else connecteur(m, x, z, 1, 4, 2.54, 5.6, 'gaine', 1.2)
    broches(m, -76, 146, 5, 2, manque={(3, 1)}); broches(m, -40, 146, 4, 1); broches(m, 4, 146, 5, 2, manque={(4, 0)}); broches(m, 34, 146, 5, 2, manque={(4, 0)}); broches(m, 84, 146, 8, 2, manque={(7, 1)})
    m.anneau(15, 2.2, 122 - 8, 11.4, 9.6, 4.4, 'y', 'noir_sat', n=32); m.cyl(15, 2.6, 114, 10, 3.2, 'y', 'argent', n=32, b=.5)
    planche(m, 'mb-pile', 14, 14, lambda e: (e.texte(7, 8.6, 'CR2032', 2.4, col=(70, 78, 92, 255), ancre='mm'), e.texte(7, 5, '3 V', 2.2, col=(70, 78, 92, 255), ancre='mm')), 14); m.image('mb-pile', 15, 4.26, 114, 14, 14, 'y', mat='imgt')

    # ---------- Petits composants soudés ----------
    P('components')
    r = np.random.RandomState(12); occupe = [(-122, -70, -152, 4), (-72, 36, -132, -26), (28, 70, -140, 12), (104, 122, -80, 30), (-84, 40, -12, 16), (-84, 26, 16, 34), (-84, -50, 58, 72), (-84, 26, 118, 134), (-64, 28, 74, 98), (-64, 28, 98, 120), (38, 110, 46, 126), (102, 122, 54, 96), (-122, 122, 138, 152), (-118, -94, 76, 130), (2, 28, 100, 128)]
    occupe += [(x - 7, x + 7, z - 7, z + 7) for x, z in TROUS]; n = 0
    # Rien sur les textes imprimés
    occupe += [(28, 70, 10, 24), (80, 104, -82, -70), (-106, -88, -136, -126), (80, 100, 45, 55), (-120, -98, 60, 72), (74, 97, -3, 7), (62, 84, -151, -143), (-82, -40, 51, 61), (-82, -44, 72, 82), (-6, 62, 126, 136), (-104, 104, 130, 152), (-92, -88, 70, 136)]
    while n < (90 if m.fin < .5 else 150 if web else 260):
        x, z = r.uniform(-118, 118), r.uniform(-148, 148)
        if any(a < x < b and q < z < d for a, b, q, d in occupe): continue
        k = r.rand(); n += 1
        if k < .72:
            w = r.choice([1.6, 2, 2, 3.2]); o = r.rand() < .5
            for j in range(r.randint(1, 4)): m.boite(x + (0 if o else j * 2.6), .5, z + (j * 2.6 if o else 0), w if o else w * .5, 1, w * .5 if o else w, 'ceramique' if r.rand() < .6 else 'puce', b=.14, sans='-y', pas=None)
        elif k < .92: puce(m, x, 0, z, *(r.choice([4, 5, 7]),) * 2, .9, 'y')
        else: condo(m, x, z, 2.6, 5.6)
    return m


def socle(m, x, z, couches=None, broches_=True):
    """Socle AM5 : base et contacts, cadre de maintien, levier. couches : (cadre, levier) si elles bougent."""
    web = m.fin < 1; c0 = m.c
    m.pousse(tr(x, 0, z))
    m.prisme(rect(56, 56, 2), [rect(41.4, 41.4, .6)], 4.6, 'noir_sat', face='y', y=4.6, b=.5, dos=False)
    m.boite(0, 1.6, 0, 42, 2.4, 42, 'noir', b=.2, sans='-y')
    if broches_:
        k = 26 if web else 38; grille_broches(m, 0, 2.86, 0, k, k, 38 / k, 38 / k * .52, 'or', 'y')
        m.boite(0, 2.95, 0, 12.6, .5, 12.6, 'noir', b=.1)
    for sx in (-1, 1):
        for sz in (-1, 1): m.cyl(sx * 24, 3, sz * 29, 3.6, 6, 'y', 'acier', n=16)
    if couches: m.couche(couches[0])
    cadre = Polygon(chanfrein(rect(60, 68, 0), 7)).difference(Polygon(chanfrein(rect(33.6, 33.6, 0), 3)))
    m.pousse(FACES['y']); forme(m, cadre, 1.3, 'argent', z=7.3, b=.4)
    for sx in (-1, 1):
        for sy in (-1, 1): vis(m, sx * 24, sy * 29, 7.3, 'z', 3, h=1.6)
    m.retire()
    if couches: m.couche(couches[1])
    m.cable([(33.5, 6.8, -30), (33.5, 6.8, 26), (33.5, 7.6, 31), (38, 8.6, 33), (43, 8.6, 33)], 1.15, 'acier', n=10, bouts=True)
    m.cable([(33.5, 6.8, -29), (26, 6.8, -31.5), (10, 6.8, -31.5)], 1.15, 'acier', n=10, bouts=True)
    m.couche(c0); m.boite(35.4, 3, 24, 4.6, 6, 5, 'acier', b=.5, sans='-y')
    m.retire()
