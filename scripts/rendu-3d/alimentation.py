# Alimentation ATX 150 x 86 x 160 mm. Ventilateur vers +y, prises modulaires vers +z, étiquette vers +x, secteur vers -z.
from commun import *
from shapely.ops import unary_union
import carte_mere as cm

W, H, D = 150, 86, 160
FACE_Z = base((1, 0, 0), (0, 0, 1), (0, -1, 0))         # une prise « debout sur la carte » se pose sur la face avant


def hexa(x, y, r): return Polygon(disque(r, x, y, 6, math.pi / 6))


def nid(x0, x1, y0, y1, r, mur):
    """Grille en nid d'abeille dans un rectangle."""
    p = math.sqrt(3) * r + mur; out = []; j = 0; y = y0 + r
    while y + r <= y1 + .01:
        x = x0 + p / 2 + (p / 2 if j % 2 else 0)
        while x + p / 2 <= x1 + .01: out.append(hexa(x, y, r)); x += p
        y += p * math.sqrt(3) / 2; j += 1
    return out


def alimentation(m, c=lambda n: n, seule=True, a_l_envers=False):
    """seule : tout l'intérieur est présent. a_l_envers : textes retournés (montage ventilateur vers le bas)."""
    web = m.fin < 1; P = lambda p, k=None: m.piece(p if seule else 'psu', c(k or p))
    # ---------- Bac : fond, façade, arrière ----------
    P('case')
    m.pousse(FACES['-y']); m.prisme(rect(W, D, 2), [], 1.2, 'graphite', z=H / 2, b=.4); m.retire()
    for sx in (-1, 1): m.boite(sx * (W / 2 - 1.6), -H / 2 + 6, 0, 1, 11, D - 4, 'graphite', b=.2)
    if seule:
        for sx in (-1, 1):
            for sz in (-1, 1): m.cyl(sx * 58, -H / 2 - 1.7, sz * 64, 6, 3.4, 'y', 'caoutchouc', b=.8)
    fz = Polygon(rect(W, H, 2)).difference(Polygon(rect(136, 72, 3)))
    forme(m, fz, 1.4, 'graphite', z=D / 2, b=.4)
    # Arrière : prise secteur, interrupteur, nid d'abeille
    m.pousse(FACES['-z'])                             # x de la face = -x du monde
    grille = nid(-64, 12, -35, 35, *((6.2, 2.4) if m.fin < .5 else (4.3, 1.9) if web else (3.5, 1.5)))
    ar = Polygon(rect(W, H, 2)).difference(unary_union(grille + [Polygon(chanfrein(rect(28, 22, 0, x=46, y=12), [0, 5, 5, 0])), Polygon(rect(13.4, 19.4, 1, x=46, y=-18))]))
    forme(m, ar, 1.4, 'graphite', z=D / 2, b=.35)
    for x, y in ((-69, 37), (69, 37), (-69, -37), (69, -37)): vis(m, x, y, D / 2, 'z', 2.8, h=1.4)
    m.retire()
    # ---------- Entrée secteur ----------
    P('ac')
    m.pousse(FACES['-z'])
    ctr = chanfrein(rect(34, 28, 0, x=46, y=12), [2, 7, 7, 2])
    m.prisme(ctr, [chanfrein(rect(24.6, 18.6, 0, x=46, y=12), [.5, 4.6, 4.6, .5])], 17, 'noir_sat', z=D / 2 + 2.4, b=.7)
    m.boite(46, 12, D / 2 - 14, 25, 19, 1, 'nuit', b=.1)
    for x, y in ((46, 16.4), (39, 9.6), (53, 9.6)): m.boite(x, y, D / 2 - 6, 1.9, 4.6, 14, 'nickel', b=.4)
    m.prisme(rect(18, 24, 1.6, x=46, y=-18), [rect(13, 19, .8, x=46, y=-18)], 15, 'noir_sat', z=D / 2 + 2.2, b=.6)
    m.pousse(tr(46, -18, D / 2 + .6), rot('x', .16)); m.boite(0, 0, 0, 12.4, 18.4, 6, 'gris', b=1.0, col='#2A3039')
    planche(m, 'psu-bascule', 8, 16, lambda e: (e.rect(3.5, 10.4, 1, 4, (235, 240, 248, 255)), e.rond(4, 4, 2, (235, 240, 248, 255), .55)), 14); m.image('psu-bascule', 0, 0, 3.06, 8, 16, mat='imgt', pas=None); m.retire()
    planche(m, 'psu-secteur', 40, 6, lambda e: e.texte(20, 3, '200-240 V  ~  10 A', 2.9, (206, 215, 228, 255), 'SemiBold', 'mm'), 12); m.image('psu-secteur', 46, 34, D / 2 + .04, 40, 6, mat='imgt', pas=None)
    m.retire()
    # ---------- Panneau des prises modulaires ----------
    P('mod')
    pan = Polygon(rect(138, 74, 3)); prises = []
    X = lambda i, n, p, x: x + (i - (n - 1) / 2) * p
    lig = [(-28, 20.5, 12, 2, 'CARTE MÈRE  24 BROCHES', None), (38, 20.5, 6, 2, '12V-2x6', '16')]
    lig += [(-50 + i * 25.4, 1, 4, 2, t, None) for i, t in enumerate(('CPU', 'CPU', 'PCIe', 'PCIe', 'PCIe'))]
    lig += [(-46 + i * 31, -18.5, 6, 1, 'SATA / PÉRIPH.', None) for i in range(4)]
    m.prisme(rect(138, 74, 3), [], 1.4, 'noir', z=D / 2 + .3, b=.4)
    for x, y, nx, ny, t, k in lig:
        p = 4.2 if k is None else 3.0; m.pousse(tr(x, y, D / 2 + .3), FACE_Z)
        cm.connecteur(m, 0, 0, nx, ny, p, 7.4, 'noir_sat', ergot='y' if ny == 2 else None); m.retire()
    planche(m, 'psu-prises', 138, 74, lambda e: [e.texte(69 + x, 37 + y + (9.6 if ny == 2 else 5.6) - (1.6 if k else 0), t, 2.1, (182, 193, 210, 255), 'SemiBold', 'mm') for x, y, nx, ny, t, k in lig] + [e.texte(69 + 58, 37 + 20.5, '600 W', 2.6, (125, 176, 255, 255), 'Bold', 'mm')], 9)
    m.image('psu-prises', 0, 0, D / 2 + .36, 138, 74, mat='imgt', pas=0 if m.pas else None)
    for x, y in ((-65, 33), (65, 33), (-65, -33), (65, -33)): vis(m, x, y, D / 2 + .3, 'z', 2.2, h=1)
    # ---------- Capot : dessus percé et deux côtés ----------
    P('case', 'cover')
    R = 66
    m.pousse(FACES['y']); m.prisme(rect(W, D, 2), [disque(R, 0, 0, m.cote(R, 48, 72))], 1.4, 'graphite', z=H / 2 + .2, b=.5)
    dsus = Polygon(rect(W - 5, D - 5, 1.5)).difference(Polygon(disque(R + 3, 0, 0, 72)))
    for s_ in (1, -1): forme(m, bande(s_ * -20, s_ * 118, s_ * 118, s_ * -20, 19).intersection(dsus), 1.2, 'argent', z=H / 2 + 1.2, b=.4, mini=60)
    for sx in (-1, 1):
        for sy in (-1, 1): vis(m, sx * 69, sy * 74, H / 2 + .2, 'z', 2.6, h=1.2)
    m.retire()
    m.pousse(FACES['x']); m.prisme(rect(D, H, 2), [], 1.2, 'graphite', z=W / 2, b=.5); m.retire()
    m.pousse(FACES['-x'])
    ou = [bande(-52 + i * 12.6 - 9, -25, -52 + i * 12.6 + 9, 25, 5) for i in range(9)]
    forme(m, Polygon(rect(D, H, 2)).difference(unary_union([q.buffer(1.4).buffer(-1.0) for q in ou])), 1.2, 'graphite', z=W / 2, b=.4)
    m.retire()
    # ---------- Étiquette ----------
    P('label')
    etiquette(m, a_l_envers)
    # ---------- Ventilateur et grille ----------
    P('fan')
    ventilateur(m, 'alim', 0, H / 2 - 13.6, 0, 133, 24, 'y', 9, 1, carre=False, led=False, jante='noir', vitesse=3.4)
    yg = H / 2 + 1.4
    for k, r in enumerate((62.5, 53, 43.5, 34, 24.5, 15)): tore(m, 0, yg, 0, r, .95, 'y', 'acier', cotes=6 if web else 8)
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2; ca, sa = math.cos(a), math.sin(a)
        m.cable([(ca * 6, yg - 1.3, sa * 6), (ca * 60, yg - 1.3, sa * 60), (ca * 69, yg - 1.1, sa * 69)], 1.05, 'acier', n=6 if web else 8, lisse=False)
        vis(m, ca * 71.4, H / 2 + .2, sa * 71.4, 'y', 3.2, h=1.8)
    m.cyl(0, yg, 0, 11.6, 1.8, 'y', 'graphite', b=.6); m.cyl(0, yg + 1, 0, 8.6, .8, 'y', 'argent', b=.25)
    # ---------- Intérieur ----------
    if seule: interieur(m, P)
    return m


def etiquette(m, envers=False):
    m.pousse(tr(W / 2 + .1, 0, 0), FACES['x'], rot('z', math.pi if envers else 0))
    m.prisme(rect(150, 76, 2), [], .7, 'noir', z=.6, b=.25, dos=False)
    B, G, L = (236, 241, 248, 255), (150, 163, 182, 255), (46, 56, 72, 255)

    def d(e):
        e.texte(6, 67, 'HELPCONFIG', 3.4, G, 'Bold', espace=.5); e.texte(6, 48, '750 W', 17, B, 'ExtraBold')
        e.texte(6, 31.5, 'ALIMENTATION ATX', 3.4, G, 'SemiBold', espace=.2); e.texte(6, 26, 'Entièrement modulaire', 3.2, G, 'Medium')
        e.rect(6, 7, 30, 10.4, (196, 160, 84, 255), 1.4); e.texte(21, 12.2, '80 PLUS GOLD', 2.9, (30, 24, 10, 255), 'ExtraBold', 'mm')
        e.rect(39, 7, 24, 10.4, L, 1.4); e.texte(51, 12.2, 'ATX 3.1', 2.9, B, 'Bold', 'mm')
        for i, (a, b2) in enumerate((('+12 V', '62,5 A'), ('+5 V', '20 A'), ('+3,3 V', '20 A'), ('+5 VSB', '3 A'))):
            y = 62 - i * 9.6; e.texte(84, y, a, 3.5, G, 'SemiBold'); e.texte(143, y, b2, 3.9, B, 'Bold', 'rm'); e.ligne([(84, y - 4.8), (143, y - 4.8)], L, .35)
        e.texte(84, 22.4, 'Entrée 200-240 V', 3.0, G, 'Medium'); e.texte(84, 16.6, 'Protections : OVP, OCP, OPP, SCP', 2.6, G, 'Medium'); e.texte(84, 9.6, 'Ne jamais ouvrir', 3.2, (240, 178, 84, 255), 'Bold')
    planche(m, 'psu-nom', 150, 76, d, 9 if m.fin >= 1 else 7.4); m.image('psu-nom', 0, 0, .66, 150, 76, mat='imgt', pas=0 if m.pas else None)
    m.retire()


def interieur(m, P):
    web = m.fin < 1; P('inside'); y0 = -34
    from circuit import pistes
    m.pousse(FACES['y']); m.prisme(rect(140, 148, 2), [], 1.6, 'pcb2', z=y0, b=.2, pas=0); m.retire()
    r = np.random.RandomState(3)
    # Transformateur principal
    m.pousse(tr(8, y0, 4))
    for sz in (-1, 1): m.boite(0, 17, sz * 15.4, 40, 34, 9.6, 'gris', b=.7, col='#3B424D')
    for sx in (-1, 1): m.boite(sx * 15.6, 17, 0, 8.4, 34, 24, 'gris', b=.7, col='#3B424D')
    m.prisme(rect(26, 40, 8), [], 25, 'gaine', face='y', y=30, b=1.4); m.prisme(rect(27, 41, 8.4), [], 8, 'bleu', face='y', y=21, b=.5)
    for i in range(5): m.prisme(rect(24.6, 38.6, 7.6), [], .8, 'cuivre', face='y', y=10 + i * 1.6, b=.2)
    m.retire()
    # Deux gros condensateurs d'entrée
    for z in (-26, 10):
        m.tourne([(0, 0), (14.6, 0), (14.6, 46), (12.6, 47.4), (0, 47.0)], 'noir_sat', -48, y0, z, 'y', b=.8); m.tourne([(0, 46.4), (12.2, 46.4)], 'argent', -48, y0 + .9, z, 'y', b=0)
        for a in (0, math.pi / 2): m.pousse(tr(-48, y0 + 47.36, z), rot('y', a)); m.boite(0, 0, 0, 19, .18, .8, 'gris', b=0, pas=None); m.retire()
        m.prisme(rect(6.4, 36, .4), [], .2, 'gris', face='x', x=-48 + 14.72, y=y0 + 23, z=z, b=.05, dos=False, col='#8E98A8', pas=None)
    # Bobines
    bobinage(m, -44, y0 + 10, 46, 13, 5.6, 'y', n=18 if web else 30, ef=1.6 if web else 1.15)
    bobinage(m, -46, y0 + 16, -58, 11, 5.0, 'x', n=16 if web else 26, ef=1.5 if web else 1.1)
    # Radiateurs des transistors, avec ailettes
    for x, z, L, s_ in ((-22, 2, 104, 1), (40, -14, 84, -1)):
        m.boite(x, y0 + 27, z, 3, 54, L, 'alu', b=.5)
        for i in range(int(L / (9 if web else 6))): m.boite(x + s_ * 5.4, y0 + 34, z - L / 2 + 4 + i * (9 if web else 6), 8, 38, 1.4, 'alu', b=.3)
        for i in range(4): m.boite(x - s_ * 3.6, y0 + 14, z - L * .36 + i * L * .24, 4.6, 15, 10.4, 'puce', b=.5); vis(m, x - s_ * 5.9, y0 + 18.6, z - L * .36 + i * L * .24, '-x' if s_ > 0 else 'x', 2.2, h=1)
    # Condensateurs de sortie, petite bobine, carte de contrôle
    for i in range(8): x, z = 8 + (i % 4) * 13, 44 + (i // 4) * 13; m.tourne([(0, 0), (5, 0), (5, 21), (0, 21)], 'noir_sat', x, y0, z, 'y', b=.6, n=m.cote(5, 14, 24)); m.tourne([(0, 21.05), (4.1, 21.05)], 'argent', x, y0, z, 'y', b=0, n=16)
    bobinage(m, -16, y0 + 7, 62, 7.6, 3.6, 'y', n=14 if web else 20, ef=1.2 if web else .9)
    m.boite(63, y0 + 17, 14, 1.4, 34, 58, 'pcb', b=.2)
    for i in range(3): puce(m, 62.3, y0 + 22 - (i % 2) * 6, -4 + i * 17, 9, 9, 1.2, '-x')
    for i in range(12): m.boite(61.8, r.uniform(y0 + 5, y0 + 31), r.uniform(-12, 40), .8, 1.4, 2.2, 'ceramique', b=.1, pas=None)
    for i in range(7): m.boite(63, y0 + 2.6, -10 + i * 8, 3, 5, 5, 'noir', b=.3)
    # Filtre du secteur
    m.boite(16, y0 + 10, -58, 26, 20, 13, 'gris', b=1, col='#C6A24A'); m.boite(-14, y0 + 8, -62, 20, 16, 10, 'gris', b=1, col='#C6A24A')
    planche(m, 'psu-x2', 22, 12, lambda e: (e.texte(11, 7.6, 'X2  0,47 µF', 2.4, (60, 46, 12, 255), 'Bold', 'mm'), e.texte(11, 3.6, '310 V~', 2.2, (60, 46, 12, 255), 'SemiBold', 'mm')), 12); m.image('psu-x2', 16, y0 + 10, -51.44, 22, 12, mat='imgt', pas=None)
    for i in range(3): m.cyl(44 + i * 8, y0 + 7, -62, 4, 3, 'z', 'bleu', b=.8, n=16)
    m.tourne([(0, 0), (7, 0), (7, 2.4), (0, 2.4)], 'gris', 34, y0 + 3, -64, 'z', b=.6, n=20, col='#1F7A55')
    for i, (mat, dx) in enumerate((('bleu', -7), ('gaine_noire', 0), ('caoutchouc', 7))):
        m.cable([(-46 + dx, 8 if i != 1 else 14, -66), (-46 + dx, -2, -58), (-20 + dx, y0 + 26, -44), (6 + dx, y0 + 16, -46), (14 + dx, y0 + 3, -50)], 1.7, mat, n=8)
    # Fils vers les prises
    for i in range(10 if web else 16):
        x = -44 + i * (88 / (9 if web else 15)); m.cable([(x * .7, y0 + 2, 66), (x * .8, y0 + 14, 70), (x, 4 + 12 * (i % 2), 72), (x, 6 + 12 * (i % 2), 79)], 1.35, 'gaine_noire' if i % 3 else 'gaine', n=6)
    for i in range(34):
        x, z = r.uniform(-66, 66), r.uniform(-70, 72); m.boite(x, y0 + .6, z, 2, 1.2, 1.1, 'ceramique' if i % 2 else 'puce', b=.12, sans='-y', pas=None)


def scene(m): return alimentation(m)
