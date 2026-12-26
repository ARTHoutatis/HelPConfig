# PC complet : boîtier et composants montés. Sert au film, aux images, et aux schémas « rig » et « airflow ».
from boitier import *
import carte_mere as cm, carte_graphique as cg, memoire, processeur, alimentation as al, refroidissement as rf

RAD = (-36, 204, -44)             # radiateur du toit : centre x, dessous y, centre z
SORTIES = (-18, -54, 88)          # raccords du radiateur : x du tube qui arrive, x du tube qui repart, z


def carte(m, *plus): m.pousse(tr(*CARTE), VERS_TOUR, *plus)


def tour(m, c=lambda n: n, mode='air', porte=True, cables=True, p=None, cache=True):
    """c(nom) : couche dans la scène. p(nom) : pièce dans la scène."""
    p = p or (lambda n: n); web = m.fin < 1
    boitier(m, c, p('case'), porte, cache); ventilo_avant(m, c('frontFans'), p('front'))
    # Carte mère
    pc = m.piece; carte(m)
    m.piece = lambda q, k=None: pc(p('mb') if q == 'mb' else q, k)
    cm.carte_mere(m, lambda k: c('mb'), seule=False, m2=False); m.piece = pc
    # SSD M.2 et son radiateur
    m.piece(p('ssd'), c('ssd')); m.boite(-18, 3.1, 2, 80, .9, 22, 'pcb2', b=.15)
    for x in (-38, -18, 4): m.boite(x, 4.1, 2, 14, 1.2, 14, 'puce', b=.2)
    m.piece(p('ssd'), c('ssdHeat')); planche(m, 'mb-m2', 40, 8, lambda e: e.texte(20, 4, 'M.2 NVMe', 4.6, col=(196, 206, 220, 255), gras='Bold', ancre='mm'), 9); cm.radiateur_m2(m, -60, 2, nom='mb-m2')
    # Processeur
    X0, Z0 = cm.SOCLE; m.pousse(tr(X0, 0, Z0)); m.piece(p('cpu'), c('cpu')); processeur.support(m); processeur.capot(m, detail=True); m.retire()
    # Mémoire
    m.piece(p('ram'), c('ram')); memoire.etiquettes(m); m.images.pop('ram-puce', None) if web else None
    for x in (cm.DIMM_X[1], cm.DIMM_X[3]):
        m.pousse(tr(x, 2.6, cm.DIMM_Z))
        if web: m.boite(0, 15.6, 0, 1.27, 31, 133, 'pcb', b=.2); m.boite(0, 3, 0, 1.4, 4.6, 124, 'or', b=.1)
        else: memoire.pcb_dimm(m)
        memoire.coque(m, -1, 'ram-nom', True); memoire.coque(m, 1, 'ram-nom', True); memoire.barre(m); m.retire()
    # Refroidissement du processeur
    m.pousse(tr(X0, 0, Z0))
    if mode == 'air': rf.ventirad(m, (c('cool'), c('coolFan')), p('cool'))
    else: m.piece('bloc', 'eau'); (rf.pompe_aio if mode == 'aio' else rf.bloc_eau)(m)
    m.retire(); m.retire()
    if mode != 'air': circuit_eau(m, mode)
    # Carte graphique
    m.pousse(tr(8, 26, -61), VERS_TOUR)
    k = dict(back='gpuBack', core='gpu', out='gpu', heat='gpu', fan='gpuShroud', fans='gpuShroud')
    m.piece = lambda q, kk=None: pc(p('gpu'), kk); cg.carte_graphique(m, detail=False, c=lambda n: c(k[n])); m.piece = pc; m.retire()
    # Alimentation, ventilateur vers le bas
    m.pousse(tr(-8, -167, ZA + 81.6), rot('z', math.pi)); m.piece = lambda q, kk=None: pc(p('psu'), c('psu')); al.alimentation(m, seule=False, a_l_envers=True); m.piece = pc; m.retire()
    ventilo_arriere(m, c('exhaust'), p('exhaust'))
    if cables: cablage(m, c, p)
    return m


def fiche(m, x, y, z, w, h, d, mat='noir_sat'): m.boite(x, y, z, w, h, d, mat, b=.6)


def cablage(m, c, p):
    """Câbles gainés visibles devant, faisceaux rangés derrière le plateau."""
    web = m.fin < 1; m.piece(p('cables'), c('cables')); pc = max(9, 14 if web else 6)
    # Carte mère 24 broches : de la prise vers le passe-câble du milieu
    y0, z0 = 50 + 46, -90 + 113.4
    fiche(m, XC - 19, y0, z0, 14, 53, 10)
    for i in range(12):
        for j in range(2):
            y = y0 - 23.1 + i * 4.2; z = z0 - 2.1 + j * 4.2; t = i / 11 - .5
            m.cable([(XC - 25, y, z), (XC - 37 - (1 - j) * 5, y, z + 2 + j * 2), (XC - 38 - (1 - j) * 5, y + t * 3, z + 15 + j), (XC - 22 - (1 - j) * 5, y + t * 6, z + 25 - j * 2), (XC + 2, y + t * 8, z + 24 - j * 4), (XP + 10, y + t * 8, z + 24 - j * 4)], 1.75, 'gaine' if (i + j) % 3 else 'gaine_noire', n=6 if web else 9, pas_c=pc)
    for dz, xx in ((9, XC - 41.5),): m.boite(xx, y0, z0 + dz, 3, 53, 4, 'gaine_noire', b=.5)
    # Processeur : deux prises 8 broches, depuis le passage du haut
    for q, bx in enumerate((-98, -78)):
        y1, z1 = 50 + 145, -90 + bx; fiche(m, XC - 18, y1, z1, 12, 10.6, 19)
        for i in range(4):
            for j in range(2):
                z = z1 - 6.3 + i * 4.2; y = y1 - 2.1 + j * 4.2; m.cable([(XC - 23, y, z), (XC - 31 - j * 3, y + 3, z), (XC - 30 - j * 3, y + 14, z + 1), (XC - 14, y + 17 + j, z + 2), (XP + 8, y + 17 + j, z + 2)], 1.75, 'gaine' if (i + j + q) % 3 else 'gaine_noire', n=6 if web else 9, pas_c=pc)
    # Carte graphique : 12V-2x6, du haut de la carte vers le passe-câble du bas
    if not web: m.piece(p('cables'), c('cableGpu'))
    xg, yg, zg = 8 - 61, 26 - 4, 22 - 61; fiche(m, xg - 13, yg, zg, 14, 11, 22)
    for i in range(6):
        for j in range(2):
            z = zg + (i - 2.5) * 3.0; y = yg + (j - .5) * 3.4
            m.cable([(xg - 19, y, z), (xg - 27 - j * 2, y - 1, z + 1), (xg - 29 - j * 2, y - 20, z + 6 + i * 2), (xg - 26 - j * 2, y - 70, 24 + i * 3.4), (xg - 14, y - 112, 34 + i * 3.4), (xg - 10, -121, 36 + i * 3.4), (xg - 10, -150, 36 + i * 3.4)], 1.5, 'gaine' if (i + j) % 3 else 'gaine_noire', n=6 if web else 9, pas_c=pc + 3)
    m.boite(xg - 29, yg - 38, 24, 7, 3.4, 24, 'gaine_noire', b=.6)
    if not web: m.piece(p('cables'), c('cables'))
    # Derrière le plateau
    x = XP + 11; g = 'gaine_noire'
    for i in range(6): m.cable([(XP + 4, 96 + (i - 2.5) * 6, 48), (x + 4, 90 + (i - 2.5) * 4, 62), (x, 40 + i * 1, 74 + i * 3.6), (x, -90, 72 + i * 3.6), (x, -150, 50 + i * 4), (x - 6, -168, -20), (x - 10, -168, -46)], 2.4, 'gaine' if i % 3 == 0 else g, n=6 if web else 9, pas_c=16)
    for i in range(4): m.cable([(XP + 4, 214, -170 + i * 9), (x + 2, 208, -172 + i * 5), (x, 120, -186 + i * 5), (x, -60, -186 + i * 5), (x, -150, -160 + i * 5), (x - 6, -166, -60)], 2.4, g if i % 2 else 'gaine', n=6 if web else 9, pas_c=16)
    for i in range(3): m.cable([(x, 180 - i * 6, 160), (x, 60, 150 - i * 5), (x, -60, 128 - i * 5), (x, -140, 100), (x - 4, -160, 30)], 1.9, g, n=6, pas_c=16)
    for y, z, w in ((0, 83, 26), (-60, 83, 26), (60, 83, 26), (20, -178, 24), (-40, -178, 24), (120, -178, 24)): m.boite(x + 1, y, z, 7.4, 6, w + 3, 'gris', b=1)
    m.boite(x - 2, -30, -40, 9, 100, 72, 'graphite', b=1.2); m.boite(x + 2.6, -30, -40, .6, 60, 40, 'argent', b=.2)      # boîtier de disque 2,5"


def circuit_eau(m, mode):
    """Watercooling : radiateur du toit, tubes, et réservoir avec sa pompe pour un montage sur mesure.
    Tout est dans la couche « eau » : le circuit sort du boîtier d'un seul bloc."""
    X, Y, Z = RAD; xa, xr, zr = SORTIES; web = m.fin < 1; n = 12 if web else 20
    m.piece('radiateur', 'eau'); rf.radiateur(m, X, Y, Z, L=285)
    for i, z in enumerate((-64, 60)): ventilateur(m, 'rad%d' % i, X, Y - 12.6, Z + z, 120, 25, 'y', 9, 1, vitesse=4.8)
    for x in (xa, xr): rf.raccord(m, x, Y, zr, '-y', 8.6, 14)
    x0, y0, z0 = XC, 50 - cm.SOCLE[1], -90 + cm.SOCLE[0]
    m.piece('tubes', 'eau')
    if mode == 'aio':
        # Deux gros tubes tressés, tenus ensemble par des peignes
        T = [[(x0 - 28, y0 + 12, z0 + 52), (x0 - 40, y0 + 12, z0 + 68), (x0 - 72, y0 + 14, -14), (x0 - 86, y0 + 22, 34), (xa, y0 + 46, 76), (xa, Y - 28, zr), (xa, Y - 12, zr)],
             [(x0 - 28, y0 - 12, z0 + 52), (x0 - 40, y0 - 12, z0 + 68), (x0 - 80, y0 - 12, -14), (x0 - 108, y0 - 6, 44), (xr - 1, y0 + 34, 86), (xr, Y - 28, zr), (xr, Y - 12, zr)]]
        for pts, dy in zip(T, (12, -12)):
            m.cyl(x0 - 28, y0 + dy, z0 + 43, 9, 12, 'z', 'argent', b=.7, n=20); m.cyl(x0 - 28, y0 + dy, z0 + 52, 8.4, 8, 'z', 'graphite2', b=.7, n=20)
            m.cable(pts, 7, 'tresse', n=n, pas_c=9)
            m.cyl(pts[-1][0], Y - 15, zr, 8.4, 10, 'y', 'graphite2', b=.7, n=20)
    else:
        # Tubes rigides transparents : le liquide se voit, bleu quand il est froid, rouge quand il est chaud
        def tube(pts, mat):
            q = coude(pts, 17); q = np.vstack([q[:1]] + [np.linspace(a, b, max(2, int(np.linalg.norm(b - a) // 22) + 1))[1:] for a, b in zip(q, q[1:])])
            m.cable(q, 6, mat, n=n, lisse=False); m.cable(q, 7.6, 'verre', n=n, lisse=False)
        rx, rz, yb = -42, 125, -118; xb = x0 - 33; ya, yc = y0 - 13, y0 + 13; zp = 95.5; haut = yb + 190
        for y in (ya, yc): rf.raccord(m, xb, y, z0, '-x', 9, 14)
        tube([(xa, yb + 34, zp), (xa, ya, zp), (xa, ya, z0), (xb - 10, ya, z0)], 'liquide')                    # pompe -> processeur
        tube([(xb - 10, yc, z0), (xa, yc, z0), (xa, yc, zr), (xa, Y - 10, zr)], 'liquide_chaud')               # processeur -> radiateur
        tube([(xr, Y - 10, zr), (xr, Y - 52, zr), (xr, Y - 52, rz), (xr, haut + 8, rz)], 'liquide')             # radiateur -> réservoir
        m.piece('reservoir', 'eau')
        m.boite(rx, yb + 17, rz, 62, 34, 42, 'graphite', b=2.4); m.boite(rx, yb + 6, rz, 62.8, 1.6, 42.8, 'led', b=.3)
        m.cyl(xa, yb + 17, zp, 9.6, 20, 'y', 'argent', b=1, n=20); rf.raccord(m, xa, yb + 26, zp, 'y', 8.8, 13)      # sortie de la pompe
        m.cyl(rx, yb + 38, rz, 24.5, 9, 'y', 'graphite2', b=1); m.cyl(rx, yb + 38 + 61, rz, 19.6, 116, 'y', 'liquide', b=.8, n=28); m.cyl(rx, yb + 38 + 70, rz, 22.6, 134, 'y', 'verre', b=.4, n=28)
        m.cyl(rx, haut - 6, rz, 24.5, 13, 'y', 'graphite', b=1.4); m.anneau(rx, haut - 13.6, rz, 24, 21, 2.4, 'y', 'argent', b=.5); m.cyl(rx + 9, haut + 2, rz, 6, 4, 'y', 'argent', b=.7, n=18)
        rf.raccord(m, xr, haut, rz, 'y', 8.8, 13)


def coude(pts, r, n=6):
    """Tube rigide : lignes droites et coudes arrondis."""
    P = [np.array(p, float) for p in pts]; out = [P[0]]
    for a, b, d in zip(P, P[1:], P[2:]):
        u, w = a - b, d - b; lu, lw = np.linalg.norm(u), np.linalg.norm(w); k = min(r, lu * .48, lw * .48); A, C_ = b + u / lu * k, b + w / lw * k
        for t in np.linspace(0, 1, n + 1): out.append((1 - t) ** 2 * A + 2 * t * (1 - t) * b + t * t * C_)
    out.append(P[-1]); return np.array(out)


def scene(m, mode='air', porte=True): return tour(m, mode=mode, porte=porte)
