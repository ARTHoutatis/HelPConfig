# Boîtier ATX : 214 x 450 x 450 mm. Vue de face (z vers soi) : vitre à gauche (x < 0), carte mère à droite (x > 0).
from commun import *
from shapely.ops import unary_union

XV, XD = -107, 107                 # vitre, panneau arrière du passage de câbles
YB, YT = -216, 232                 # plancher, toit
ZA, ZF = -214, 190                 # panneau arrière, cadre avant
XP = 82                            # plateau de la carte mère
XC = 74                            # dessus du circuit de la carte mère
CARTE = (XC, 50, -90)              # centre de la carte mère
VENT_Y = (144, 14, -116)           # ventilateurs avant
EXH = (-34, 146)                   # ventilateur arrière (x, y)
RV = 57.5
VERS_TOUR = base((0, 0, 1), (-1, 0, 0), (0, -1, 0))      # carte mère ou carte graphique -> tour
PASSE = [(96, 47, 78, 22), (-4, 47, 78, 22), (-76, 40, 30, 60), (214, -150, 20, 60)]   # passe-câbles : y, z, hauteur, largeur


def P2(*q): return Polygon(rect(*q))


def boitier(m, c=lambda n: n, piece='case', porte=True, cache=True):
    web = m.fin < 1; P = lambda k: m.piece(piece, c(k))
    P('case')
    xm, L = (XV + XD) / 2, XD - XV
    # ---------- Plancher, montants, pieds ----------
    m.pousse(FACES['y'])
    pl = P2(L - 3, 436, 2, xm, -4).difference(unary_union([bande(-70 + i * 15 - 14, 88, -70 + i * 15 + 14, 176, 5) for i in range(9)]))
    forme(m, pl, 2, 'graphite', z=YB + 2, b=.4); m.retire()
    for x in (XV + 5, XD - 5):
        for z in (ZA + 5, ZF - 4): m.boite(x, (YB + YT) / 2, z, 8, YT - YB - 6, 8, 'graphite', b=.8)
    for x in (XV + 5, XD - 5):
        for y in (YB + 5, YT - 8): m.boite(x, y, (ZA + ZF) / 2, 8, 8, ZF - ZA - 8, 'graphite', b=.8)
    for x in (XV + 22, XD - 22):       # deux patins longs, filet clair
        m.pousse(FACES['x' if x > 0 else '-x']); s = -1 if x > 0 else 1
        m.prisme(chanfrein([(-198, 0), (210, 0), (196, -17), (-184, -17)] if s > 0 else [(-210, 0), (198, 0), (184, -17), (-196, -17)], [0, 0, 6, 6]), [], 30, 'graphite', y=YB, z=abs(x) + 15, b=1.4)
        m.retire(); m.boite(x + (-15.4 if x < 0 else 15.4), YB - 6, 6, 1.6, 2.6, 330, 'argent', b=.4); m.boite(x, YB - 17.6, 6, 22, 2.4, 350, 'caoutchouc', b=.6)
    # ---------- Plateau de la carte mère ----------
    m.pousse(FACES['-x'])                               # x de la face = z du monde
    trous = [P2(w, h, 9, z, y) for y, z, h, w in PASSE] + [P2(96, 96, 8, -118, 112)] + [P2(5, 16, 2.4, z, y) for y in (-160, 40, 170) for z in (90, 110, 130)]
    forme(m, P2(378, 442, 3, -26, 8).difference(unary_union(trous)), 1.4, 'graphite2', z=-XP + 1.4, b=.3)
    for y, z, h, w in PASSE: m.prisme(rect(w + 6, h + 6, 11, z, y), [rect(w - 5, h - 5, 7, z, y)], 3.4, 'caoutchouc', z=-XP + 3, b=1)
    m.retire()
    from carte_mere import TROUS
    for x, z in TROUS: m.pousse(tr(*CARTE), VERS_TOUR); m.cyl(x, -4.6, z, 3, 6, 'y', 'or', n=6, b=.4); vis(m, x, .1, z, 'y', 3.4, h=2); m.retire()
    # ---------- Panneau arrière ----------
    m.pousse(FACES['-z'])                               # x de la face = -x du monde
    hexa = [Polygon(disque(4.9 if web else 3.5, -EXH[0] + i * p + (p / 2 if j % 2 else 0), EXH[1] + j * p * .866, 6, math.pi / 6)) for p in ((11.4 if web else 7.9),) for i in range(-9, 10) for j in range(-9, 10) if math.hypot(i * p + (p / 2 if j % 2 else 0), j * p * .866) < 51]
    slots = [P2(108, 13, 2, -8, 26 + 20.3 * k) for k in (1, -2, -3, -4, -5)] + [P2(112, 52, 2, -8, 6)]
    autres = [P2(48, 152, 2, -51, 124), P2(151, 87, 2, 8, -167)] + [P2(5, 40, 2.4, 82 + i * 9, y) for i in range(2) for y in (-60, 0)]
    forme(m, P2(L - 2, YT - YB - 2, 3, -xm, (YT + YB) / 2).difference(unary_union(hexa + slots + autres)), 1.6, 'graphite', z=-ZA, b=.35)
    for k in (1, -2, -3, -4, -5):                       # équerres libres, ajourées
        m.pousse(tr(-8, 26 + 20.3 * k, -ZA)); m.prisme(rect(112, 17.6, 1.2), [rect(4, 11, 1.8, x) for x in range(-44, 45, 11 if web else 9)], 1.2, 'graphite2', z=-1.6, b=.25); m.retire()
    for k in (1, 0, -1, -2, -3, -4, -5): vis(m, 53, 26 + 20.3 * k, -ZA, 'z', 3.4, h=2)
    for x, y in ((-98, 222), (98, 222), (-98, -206), (98, -206)): vis(m, x, y, -ZA, 'z', 3.6, h=2)
    m.retire()
    # ---------- Cadre avant percé ----------
    forme(m, P2(L - 2, YT - YB - 4, 3, xm, (YT + YB) / 2 - 1).difference(unary_union([Polygon(disque(58, 0, y, 56)) for y in VENT_Y])), 1.6, 'graphite', z=ZF, b=.4)
    # Filet lumineux intérieur, le long du montant avant et sous le toit
    m.boite(XV + 11.4, 40, ZF - 9, 2.4, 300, 3, 'led', b=.6); m.boite(-14, YT - 7, ZF - 9, 150, 2.4, 3, 'led', b=.6)
    m.halo_barre(XV + 11.4, 40, ZF - 10.6, 300, 30, '-z', math.pi / 2, .5)
    # ---------- Cache de l'alimentation ----------
    if cache:
        P('shroud'); yc = -118
        m.pousse(FACES['y'])
        fc = P2(183, 356, 2, -11, 36).difference(unary_union([bande(-84 + i * 12 - 9, -120, -84 + i * 12 + 9, -72, 4.4) for i in range(12)] + [P2(60, 24, 6, 30, -110)]))
        forme(m, fc, 1.4, 'graphite2', z=yc, b=.4); m.retire()
        m.pousse(FACES['-x'])                            # côté vitre : x de la face = z
        fen = Polygon(chanfrein([(-204, -204), (-66, -204), (-46, -184), (-46, -136), (-66, -136 + 0), (-204, -136)], [4, 0, 6, 4, 0, 4]))
        mur = P2(356, 96, 2, -36, -167).difference(fen)
        forme(m, mur, 1.4, 'graphite2', z=-XV - 5, b=.4)
        d = P2(180, 88, 2, 48, -167)
        for x, l in ((36, 20), (62, 5)): forme(m, bande(x - 36, -230, x + 36, -104, l).intersection(d), 1.6, 'argent', z=-XV - 3.6, b=.5)
        planche(m, 'case-nom', 74, 12, lambda e: (e.logo(0, 0, 12, (206, 215, 228, 255)), e.texte(15.5, 6, 'HELPCONFIG', 5.3, (206, 215, 228, 255), 'Bold', espace=.8)), 12); m.image('case-nom', 100, -190, -XV - 4.94, 74, 12, mat='imgt', pas=None)
        m.retire()
    # ---------- Façade ----------
    P('front'); zf = ZF + 46
    ext = Polygon(chanfrein([(XV, YB), (XD, YB), (XD, YT), (XV, YT)], [10, 26, 10, 26]))
    ouv = unary_union([Polygon(disque(RV, 0, y, m.cote(RV, 48, 72))) for y in VENT_Y])
    forme(m, ext.difference(ouv), 13, 'graphite', z=zf, b=2)
    large = unary_union([Polygon(disque(RV + 5, 0, y, 72)) for y in VENT_Y]); dd = ext.buffer(-4, join_style='mitre')
    for y in (79, -51): forme(m, bande(-150, y - 88, 150, y + 88, 34).intersection(dd).difference(large), 2.4, 'argent', z=zf + 2, b=.7, mini=40)
    forme(m, bande(-150, 209 - 88, 150, 209 + 88, 34).intersection(dd).difference(large), 2.4, 'argent', z=zf + 2, b=.7, mini=40)
    forme(m, bande(-150, -181 - 88, 150, -181 + 88, 34).intersection(dd).difference(large), 2.4, 'argent', z=zf + 2, b=.7, mini=40)
    for y in VENT_Y: m.anneau(0, y, zf - .6, RV + 3.2, RV - .3, 4.6, 'z', 'graphite2', b=1, n=m.cote(RV, 48, 72))
    a = math.atan2(176, 300)
    for y in (79, -51):
        for s in (-1, 1): m.pousse(tr(s * 77, y + s * 45 - s * 26, zf + 1.6), rot('z', a)); m.boite(0, 0, 0, 30, 2.4, 1.2, 'led', b=.3); m.halo_barre(0, 0, .9, 30, 11, k=.7); m.retire()
    planche(m, 'case-avant', 70, 10, lambda e: (e.logo(2, 0, 10, (206, 215, 228, 255)), e.texte(15, 5, 'HELPCONFIG', 4.9, (206, 215, 228, 255), 'Bold', espace=.8)), 14); m.image('case-avant', 58, -202, zf + .06, 70, 10, mat='imgt', pas=None)
    for x in (XV + 9, XD - 9):
        for y in (YT - 40, 10, YB + 40): m.boite(x, y, ZF + 17, 9, 24, 32, 'graphite', b=1)
    # ---------- Toit ----------
    P('roof')
    m.pousse(FACES['y'])
    toit = Polygon(chanfrein([(XV, -ZF - 32), (XD, -ZF - 32), (XD, -ZA), (XV, -ZA)], [3, 3, 3, 3]))
    grille = unary_union([bande(-80 + i * 11.6 - 60, -148, -80 + i * 11.6 + 60, 172, 5) for i in range(-8, 24)]).intersection(P2(150, 268, 10, -14, 56))
    forme(m, toit.difference(grille), 3, 'graphite', z=YT + 3, b=.8)
    for g in (bande(-190, -262, 60, -130, 24), ): forme(m, g.intersection(toit.buffer(-4, join_style='mitre')).intersection(P2(214, 130, 0, 0, -160)), 1.6, 'argent', z=YT + 4.2, b=.5, mini=40)
    m.retire()
    # Bouton, prises USB et audio
    yt = YT + 3
    m.anneau(70, yt + .6, ZF + 4, 9.4, 7.6, 2.4, 'y', 'argent', b=.5); m.cyl(70, yt + .8, ZF + 4, 7.4, 2.4, 'y', 'graphite2', b=.6); m.cyl(70, yt + 2.05, ZF + 4, 2.2, .5, 'y', 'led_blanc', b=.1)
    for z, w in ((ZF - 26, 14), (ZF - 46, 14), (ZF - 64, 9.6)): m.prisme(rect(6.6, w, 2.8 if w < 10 else .6), [rect(5, w - 1.8, 2.2 if w < 10 else .4)], 2, 'argent', face='y', x=70, y=yt + .8, z=z, b=.3); m.boite(70, yt - 2, z, 5, 1, w - 2, 'bleu' if w > 10 else 'nuit', b=.1)
    m.anneau(70, yt + .3, ZF - 82, 3.6, 1.9, 1.4, 'y', 'argent', b=.3, n=18)
    # ---------- Panneau du passage de câbles ----------
    P('backPanel'); m.boite(XD + .8, (YT + YB) / 2, (ZA + ZF) / 2, 1.6, YT - YB, ZF - ZA + 2, 'graphite', b=.5)
    for y in (YT - 30, YB + 30): m.cyl(XD + 3, y, ZA + 14, 5.4, 4, 'x', 'argent', b=.6, n=20)
    m.pousse(FACES['x']); forme(m, bande(-150, -150, 190, 190, 34).intersection(P2(390, 430, 0, 12, 8)), 1, 'graphite2', z=XD + 2.2, b=.3); m.retire()
    # ---------- Vitre ----------
    if porte:
        P('door'); y0, z0 = (YT + YB) / 2, (ZA + ZF) / 2
        m.boite(XV - 2, y0, z0, 4, YT - YB, ZF - ZA + 2, 'verre', b=.4, pas=None)
        m.pousse(FACES['-x']); w, h = ZF - ZA + 2, YT - YB
        m.prisme(rect(w, h, 2, z0, y0), [rect(w - 18, h - 18, 6, z0, y0)], .5, 'noir', z=-XV - .1, b=.1, dos=True); m.retire()
        for y in (YT - 40, YB + 40): m.cyl(XV - 5, y, ZA + 12, 7, 3, 'x', 'argent', b=.6, n=24)
        m.boite(XV - 6, y0, ZF - 12, 4, 60, 6, 'argent', b=1.2)
    m.c = c('case')


def ventilo_avant(m, c='frontFans', piece='case'):
    m.piece(piece, c)
    for i, y in enumerate(VENT_Y): ventilateur(m, 'av%d' % i, 0, y, ZF + 14, 120, 25, 'z', 9, 1, cadre='noir', vitesse=5.2 - i * .12)


def ventilo_arriere(m, c='exhaust', piece='exhaust'):
    m.piece(piece, c); ventilateur(m, 'ar', EXH[0], EXH[1], ZA + 15, 120, 25, '-z' if False else 'z', 9, -1, vitesse=5.0)
    m.cable([(EXH[0] + 52, EXH[1] + 40, ZA + 12), (42, 199, ZA + 24), (62, 203, -150), (64, 204, -120)], 1.6, 'gaine_noire', n=6)
