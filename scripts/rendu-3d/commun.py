# Petites pièces communes : vis, ventilateurs, connecteurs, puces.
from outils import *


def vis(m, x, y, z, face='z', r=3.0, mat='acier', h=1.6):
    """Vis cruciforme à tête bombée, posée sur une face."""
    m.pousse(tr(x, y, z), FACES[face])
    m.tourne([(r, 0), (r * .96, h * .55), (r * .62, h * .95), (0, h)], mat, b=0, lisse=(1, 2), n=m.cote(r, 10, 24))
    e = r * .16; L = r * .62
    for a in (0, math.pi / 2):
        m.pousse(rot('z', a)); m.ajoute([(-L, -e, h * 1.02), (L, -e, h * 1.02), (L, e, h * 1.02), (-L, e, h * 1.02)], [(0, 0, 1)] * 4, [(0, 1, 2), (0, 2, 3)], 'nuit'); m.retire()
    m.retire()


def pales(m, R0, R1, ep, n, sens=1, mat='noir_sat', creux=.16, avance=.38, corde0=.92, corde1=.86, e=1.1):
    """n pales profilées, vrillées et avancées, autour de z."""
    nr, nc = (9, 7) if m.fin >= 1 else (6, 5)
    for k in range(n):
        a0 = 2 * math.pi * k / n
        G, H = [], []
        for i in range(nr):
            t = i / (nr - 1); r = R0 + (R1 - R0) * t
            larg = (2 * math.pi / n) * (corde0 + (corde1 - corde0) * t) * (1 if t < .97 else .97)
            dec = avance * t ** 1.5
            inc = 1 - .34 * t
            L, Q = [], []
            for j in range(nc):
                u = j / (nc - 1) - .5
                an = a0 + sens * (dec + u * larg)
                hh = -u * ep * inc + math.cos(u * math.pi) * ep * creux
                ee = e * (1 - (2 * abs(u)) ** 3 * .72)
                ca, sa = math.cos(an), math.sin(an)
                L.append((ca * r, sa * r, hh + ee / 2)); Q.append((ca * r, sa * r, hh - ee / 2))
            G.append(L); H.append(Q)
        G, H = np.array(G), np.array(H)
        for S, up in ((G, 1), (H, -1)):
            N = norme(np.cross(np.gradient(S, axis=0), np.gradient(S, axis=1)))
            if N[:, :, 2].mean() * up < 0: N = -N
            m.nappe(S, mat, N=N)
        # Tranches : bout, bord d'attaque, bord de fuite
        for A, B, d in ((G[-1], H[-1], norme(G[-1] * (1, 1, 0))), (G[:, 0], H[:, 0], None), (G[:, -1], H[:, -1], None)):
            S = np.stack([A, B], 1)
            if d is None:
                q = norme(np.gradient(A, axis=0)); d = np.cross(q, (0, 0, 1.)); c = G.mean((0, 1)); d = np.where(((A - c) * d).sum(1, keepdims=True) < 0, -d, d)
            m.nappe(S, mat, N=np.stack([d, d], 1))


def ventilateur(m, nom, x, y, z, taille=120, ep=25, axe='z', n=9, sens=1, cadre='noir', pale='noir_sat', led=True, trous=True, moyeu='noir', carre=True, vitesse=5.2, jante=None):
    """Ventilateur de boîtier. axe : côté d'où l'on voit le moyeu."""
    m.pousse(tr(x, y, z), FACES[axe])
    H = taille / 2; R = H * .945; d = 105 / 120 * H if taille <= 125 else H * .893
    if carre:
        tr_ = [disque(R, n=m.cote(R, 40, 72))] + ([disque(H * .042, sx * d, sy * d, 10) for sx in (-1, 1) for sy in (-1, 1)] if trous else [])
        cad = rect(taille, taille, H * .13, n=4)
        m.prisme(cad, tr_, ep * .17, cadre, z=ep / 2, b=.7)
        m.prisme(cad, tr_, ep * .17, cadre, z=-ep / 2 + ep * .17, b=.7)
        m.anneau(0, 0, 0, R + 1.6, R, ep * .70, 'z', cadre, b=0, n=m.cote(R, 40, 72))
        for sx in (-1, 1):
            for sy in (-1, 1): m.cyl(sx * d, sy * d, 0, H * .085, ep * .66, 'z', cadre, b=0, n=10)
    elif jante: m.anneau(0, 0, 0, R + 2.4, R, ep * .92, 'z', jante, b=.6, n=m.cote(R, 40, 72))
    if led:
        m.anneau(0, 0, ep * .30, R - .1, R - 3.0, ep * .16, 'z', 'led', b=.5, n=m.cote(R, 40, 72))
        m.halo_anneau(0, 0, ep * .5 + .8, 'z', R - 1.5, taille * .17, taille * .11, .9)
    # Bras du moteur, derrière les pales
    r0 = H * .33
    for k in range(4):
        m.pousse(rot('z', math.pi / 4 + k * math.pi / 2 + .16)); m.boite((r0 + R) / 2 - 1, 0, -ep * .42, R - r0 + 3, H * .065, ep * .13, cadre, pas=0); m.retire()
    m.cyl(0, 0, -ep * .40, r0 * 1.04, ep * .16, 'z', cadre, n=m.cote(r0, 20, 40))
    m.rotor(nom, 0, 0, 0, 'z', vitesse * sens)
    pales(m, r0 * .96, R - (4.4 if led else 1.6), ep * .60, n, sens, pale)
    m.tourne([(r0, -ep * .30), (r0, ep * .24), (r0 * .82, ep * .36), (0, ep * .39)], moyeu, b=1.2, n=m.cote(r0, 24, 48))
    m.cyl(0, 0, ep * .392, r0 * .60, .9, 'z', 'argent', b=.3, n=m.cote(r0 * .6, 20, 40))
    m.cyl(0, 0, ep * .392 + .5, r0 * .50, .5, 'z', 'graphite', b=.2, n=m.cote(r0 * .5, 20, 40))
    m.fin_rotor()
    m.retire()


def tore(m, x, y, z, R, r, axe, mat, n=None, cotes=8):
    """Anneau de fil rond."""
    n = n or m.cote(R, 24, 72); A = np.linspace(0, 2 * math.pi, n + 1); B = np.linspace(0, 2 * math.pi, cotes + 1)
    e = np.stack([np.cos(A), np.sin(A), np.zeros(n + 1)], -1); d = np.cos(B)[None, :, None] * e[:, None] + np.sin(B)[None, :, None] * np.array([0, 0, 1.])
    m.pousse(tr(x, y, z), FACES[axe]); m.nappe(e[:, None] * R + d * r, mat, N=d); m.retire()


def bobinage(m, x, y, z, R, r, axe, fil='cuivre', noyau='gris', n=26, vide=.12, ef=1.5):
    """Bobine en anneau : noyau et fil de cuivre enroulé."""
    m.pousse(tr(x, y, z), FACES[axe]); tore(m, 0, 0, 0, R, r, 'z', noyau, cotes=10)
    for k in range(n):
        a = 2 * math.pi * (vide + (1 - vide) * k / (n - 1)) if vide else 2 * math.pi * k / n
        m.pousse(rot('z', a), tr(R, 0, 0), rot('x', -math.pi / 2)); tore(m, 0, 0, 0, r + ef * .8, ef, 'z', fil, n=10 if m.fin < 1 else 14, cotes=5 if m.fin < 1 else 6); m.retire()
    m.retire()


def puce(m, x, y, z, w, h, e=1.0, face='z', mat='puce', repere=True, marque=None):
    """Circuit intégré posé sur une face (z = surface de la carte)."""
    m.pousse(tr(x, y, z), FACES[face])
    m.boite(0, 0, e / 2, w, h, e, mat, b=min(.22, e * .22), sans='-z')
    if repere:
        r = min(w, h) * .045; m.ajoute([(math.cos(a) * r - w / 2 + r * 3, math.sin(a) * r + h / 2 - r * 3, e + .02) for a in np.linspace(0, 2 * math.pi, 9)[:-1]], [(0, 0, 1)] * 8, [(0, i, i + 1) for i in range(1, 7)], 'gris')
    m.retire()


def grille_broches(m, x, y, z, nx, ny, pas, t, mat='or', face='z', h=.05):
    """Petits plots plats (contacts dorés)."""
    m.pousse(tr(x, y, z), FACES[face]); P, T = [], []
    for i in range(nx):
        for j in range(ny):
            cx, cy = (i - (nx - 1) / 2) * pas, (j - (ny - 1) / 2) * pas; k = len(P)
            P += [(cx - t / 2, cy - t / 2, h), (cx + t / 2, cy - t / 2, h), (cx + t / 2, cy + t / 2, h), (cx - t / 2, cy + t / 2, h)]; T += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
    m.ajoute(P, [(0, 0, 1)] * len(P), T, mat); m.retire()
