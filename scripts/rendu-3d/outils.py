# Outils de modélisation 3D de HelPConfig (géométrie calculée avec numpy).
# Repère : x vers la droite, y vers le haut, z vers soi. Cotes en millimètres réels.
import math
import numpy as np
from shapely.geometry import Polygon, box as sbox
from shapely.prepared import prep
import mapbox_earcut as earcut

# ---------- Matières ----------
# col : couleur (hex), m : métal 0..1, r : rugosité 0..1, e : lumière émise (force), img : image collée
MATIERES = {
    'graphite':  dict(col='#2B3039', m=.85, r=.40),
    'graphite2': dict(col='#3B434F', m=.85, r=.36),
    'noir':      dict(col='#171B22', m=.0,  r=.55),
    'noir_sat':  dict(col='#1D222B', m=.0,  r=.34),
    'nuit':      dict(col='#090B0F', m=.0,  r=.80),
    'caoutchouc':dict(col='#0C0E12', m=.0,  r=.88),
    'argent':    dict(col='#C3C8D0', m=.95, r=.30),
    'alu':       dict(col='#AEB5BF', m=.90, r=.42),
    'alu_sable': dict(col='#D2D6DC', m=.75, r=.50),
    'ailette':   dict(col='#B4BAC3', m=.92, r=.34),
    'acier':     dict(col='#8E959F', m=1.0, r=.28),
    'nickel':    dict(col='#D5D8DC', m=1.0, r=.13),
    'cuivre':    dict(col='#D08457', m=1.0, r=.24),
    'or':        dict(col='#E2AE4E', m=1.0, r=.26),
    'pcb':       dict(col='#1A2432', m=.0,  r=.42),
    'pcb2':      dict(col='#27344A', m=.0,  r=.42),
    'puce':      dict(col='#23272F', m=.0,  r=.46),
    'gris':      dict(col='#5B6470', m=.0,  r=.50),
    'gris_clair':dict(col='#9AA3AF', m=.0,  r=.50),
    'blanc':     dict(col='#E6E9EE', m=.0,  r=.45),
    'ceramique': dict(col='#A98C68', m=.0,  r=.55),
    'etain':     dict(col='#B7BCC4', m=.9,  r=.35),
    'bleu':      dict(col='#2563EB', m=.0,  r=.38),
    'bleu_nuit': dict(col='#17305F', m=.0,  r=.40),
    'gaine':     dict(col='#DDE2EA', m=.0,  r=.70),
    'gaine_noire':dict(col='#1A1E26', m=.0, r=.72),
    'pate':      dict(col='#B9BEC6', m=.0,  r=.60),
    'pad':       dict(col='#6F87A8', m=.0,  r=.75),
    'led':       dict(col='#3D82FF', m=.0,  r=.40, e=1.0),
    'led_blanc': dict(col='#BFD6FF', m=.0,  r=.40, e=1.0),
    'tresse':    dict(col='#39414E', m=.0, r=.62),
    'liquide':   dict(col='#2070FF', m=.0,  r=.16),
    'liquide_chaud': dict(col='#FF3A2E', m=.0, r=.16),
    'verre':     dict(col='#9FB4CC', m=.0,  r=.04, verre=1),
}


def srgb(h):
    h = h.lstrip('#')
    c = np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)]) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)


def tr(x=0, y=0, z=0):
    m = np.eye(4); m[:3, 3] = (x, y, z); return m


def rot(axe, a):
    c, s = math.cos(a), math.sin(a); m = np.eye(4)
    i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axe]
    m[i, i] = c; m[i, j] = -s; m[j, i] = s; m[j, j] = c
    return m


def ech(k):
    m = np.eye(4); m[0, 0] = m[1, 1] = m[2, 2] = k; return m


def base(u, v, w):
    """Matrice dont les colonnes sont les images de x, y, z."""
    m = np.eye(4); m[:3, 0] = u; m[:3, 1] = v; m[:3, 2] = w; return m


# Une face posée selon un axe : le repère local (x, y dans la face, z = sortie) vers le monde.
FACES = {
    'z':  base((1, 0, 0), (0, 1, 0), (0, 0, 1)),
    '-z': base((-1, 0, 0), (0, 1, 0), (0, 0, -1)),
    'x':  base((0, 0, -1), (0, 1, 0), (1, 0, 0)),
    '-x': base((0, 0, 1), (0, 1, 0), (-1, 0, 0)),
    'y':  base((1, 0, 0), (0, 0, -1), (0, 1, 0)),
    '-y': base((1, 0, 0), (0, 0, 1), (0, -1, 0)),
}


def norme(a):
    n = np.linalg.norm(a, axis=-1, keepdims=True)
    return a / np.where(n < 1e-12, 1, n)


NR = 6          # points par coin arrondi (réglé selon la finesse du modèle)


class Modele:
    """Recueille les pièces : chaque lot a une pièce (clic), une couche (mouvement), une matière."""

    def __init__(s, pas=None, fin=1.0):
        global NR
        NR = 6 if fin >= 1 else 3 if fin >= .5 else 2
        s.pas = pas          # finesse des surfaces pour la lumière cuite (mm) ; None : rendu Blender
        s.fin = fin          # finesse des arrondis
        s.lots = {}
        s.p = None; s.c = ''; s.rot = None
        s.M = [np.eye(4)]
        s.rotors = {}
        s.images = {}
        s.ancres = {}

    # --- contexte ---
    def piece(s, p, c=None):
        s.p = p; s.c = c if c is not None else p; return s

    def couche(s, c):
        s.c = c; return s

    def pousse(s, *ms):
        m = s.M[-1]
        for k in ms: m = m @ k
        s.M.append(m); return s

    def retire(s):
        s.M.pop(); return s

    def cote(s, r, mini=8, maxi=64):
        """Nombre de côtés d'un cercle de rayon r (mm)."""
        n = 2 * math.pi * math.sqrt(max(r, .1)) * 2.1 * s.fin
        return int(max(mini, min(maxi, round(n / 4) * 4)))

    def ajoute(s, P, N, T, mat, uv=None, col=None, lien=None):
        P = np.asarray(P, float); N = np.asarray(N, float); T = np.asarray(T, int).reshape(-1, 3)
        if not len(T): return
        m = s.M[-1]
        P = P @ m[:3, :3].T + m[:3, 3]
        # Les échelles sont uniformes : les normales tournent seulement.
        N = norme(N @ m[:3, :3].T)
        if np.linalg.det(m[:3, :3]) < 0: T = T[:, ::-1]
        cle = (s.c, s.p, s.rot, mat)
        L = s.lots.setdefault(cle, dict(P=[], N=[], T=[], U=[], C=[], n=0))
        L['P'].append(P); L['N'].append(N); L['T'].append(T + L['n'])
        L['U'].append(np.zeros((len(P), 2)) if uv is None else np.asarray(uv, float))
        c = srgb(col) if col else np.array([-1., -1., -1.])
        L['C'].append(np.repeat(c[None], len(P), 0))
        L['n'] += len(P)

    # --- boîte biseautée : 24 sommets, les biseaux relient les normales des faces voisines ---
    def boite(s, x, y, z, w, h, d, mat, b=None, sans='', col=None, pas=0):
        L = np.array([w, h, d], float)
        if b is None: b = min(.6, L.min() * .16)
        b = min(b, L.min() * .45)
        pas = s.pas if pas == 0 else pas
        lig = []
        for k in range(3):
            a = L[k] / 2 - b
            n = max(1, math.ceil(2 * a / pas)) if pas else 1
            lig.append(np.linspace(-a, a, n + 1))
        P, N, T, idx = [], [], [], {}
        n0 = 0
        for k in range(3):
            u, v = (k + 1) % 3, (k + 2) % 3
            U, V = lig[u], lig[v]
            for sg in (1, -1):
                g = np.zeros((len(U), len(V), 3)); g[..., k] = sg * L[k] / 2
                g[..., u] = U[:, None]; g[..., v] = V[None, :]
                nn = np.zeros(3); nn[k] = sg
                ids = np.arange(len(U) * len(V)).reshape(len(U), len(V)) + n0
                idx[(k, sg)] = ids
                P.append(g.reshape(-1, 3)); N.append(np.repeat(nn[None], len(U) * len(V), 0)); n0 += len(U) * len(V)
                if ('+' if sg > 0 else '-') + 'xyz'[k] in sans: continue
                a, bb, c, e = ids[:-1, :-1].ravel(), ids[1:, :-1].ravel(), ids[1:, 1:].ravel(), ids[:-1, 1:].ravel()
                t = np.concatenate([np.c_[a, bb, c], np.c_[a, c, e]])
                T.append(t if sg > 0 else t[:, ::-1])
        P = np.concatenate(P); N = np.concatenate(N)

        def bord(k, sg, axe_fixe, sf):
            """Sommets de la face (k, sg) le long du bord où l'axe axe_fixe vaut sf."""
            ids = idx[(k, sg)]; u = (k + 1) % 3
            e = -1 if sf > 0 else 0
            return ids[e, :] if axe_fixe == u else ids[:, e]
        nom = lambda k, sg: ('+' if sg > 0 else '-') + 'xyz'[k]
        for k1 in range(3):
            k2 = (k1 + 1) % 3
            for s1 in (1, -1):
                for s2 in (1, -1):
                    if nom(k1, s1) in sans or nom(k2, s2) in sans: continue
                    a = bord(k1, s1, k2, s2); c = bord(k2, s2, k1, s1)
                    t = np.concatenate([np.c_[a[:-1], a[1:], c[1:]], np.c_[a[:-1], c[1:], c[:-1]]])
                    e = np.cross(P[t[0, 1]] - P[t[0, 0]], P[t[0, 2]] - P[t[0, 0]])
                    v = np.zeros(3); v[k1] = s1; v[k2] = s2
                    T.append(t if e @ v > 0 else t[:, ::-1])
        for sx in (1, -1):
            for sy in (1, -1):
                for sz in (1, -1):
                    if nom(0, sx) in sans or nom(1, sy) in sans or nom(2, sz) in sans: continue
                    a = idx[(0, sx)][-1 if sy > 0 else 0, -1 if sz > 0 else 0]
                    c = idx[(1, sy)][-1 if sz > 0 else 0, -1 if sx > 0 else 0]
                    e = idx[(2, sz)][-1 if sx > 0 else 0, -1 if sy > 0 else 0]
                    t = np.array([[a, c, e]]); q = np.cross(P[c] - P[a], P[e] - P[a])
                    T.append(t if q @ np.array([sx, sy, sz]) > 0 else t[:, ::-1])
        s.pousse(tr(x, y, z)); s.ajoute(P, N, np.concatenate(T), mat, col=col); s.retire()

    # --- profil tourné autour de z : pts = [(rayon, hauteur)], biseau automatique aux angles ---
    def tourne(s, pts, mat, x=0, y=0, z=0, axe='z', b=.3, n=None, col=None, ferme=False, lisse=()):
        pts = [np.array(p, float) for p in pts]
        prof, biseau = [], []
        N0 = len(pts)
        for i, p in enumerate(pts):
            if (0 < i < N0 - 1 or ferme) and i not in lisse and b > 0:
                a = pts[i - 1] - p; c = pts[(i + 1) % N0] - p
                la, lc = np.linalg.norm(a), np.linalg.norm(c)
                k = min(b, la * .45, lc * .45)
                if p[0] > 1e-6:
                    prof += [p + a / la * k, p + c / lc * k]; biseau.append(len(prof) - 2); continue
            prof.append(p)
        if ferme: prof.append(prof[0])
        prof = np.array(prof); m = len(prof) - 1
        d = np.diff(prof, axis=0); nn = np.c_[d[:, 1], -d[:, 0]]; nn = norme(nn)
        rmax = prof[:, 0].max()
        n = n or s.cote(rmax)
        an = np.linspace(0, 2 * math.pi, n + 1)
        ca, sa = np.cos(an), np.sin(an)
        P, N, T, q = [], [], [], 0
        pas = s.pas
        for i in range(m):
            na = nn[i]; nb = nn[i]
            if i in biseau:
                na = nn[i - 1] if i > 0 or ferme else nn[i]; nb = nn[(i + 1) % m]
            elif lisse and b == 0:
                pass
            if i in lisse:      # courbe continue : normales moyennées
                na = norme(nn[i - 1] + nn[i]) if i > 0 else nn[i]
            if i + 1 in lisse:
                nb = norme(nn[i] + nn[i + 1]) if i + 1 < m else nn[i]
            L = np.linalg.norm(d[i])
            if L < 1e-9: continue
            k = max(1, math.ceil(L / pas)) if pas and i not in biseau else 1
            t = np.linspace(0, 1, k + 1)
            ring = prof[i] + d[i] * t[:, None]
            nr = norme(na + (nb - na) * t[:, None])
            pp = np.stack([ring[:, 0][:, None] * ca, ring[:, 0][:, None] * sa, np.repeat(ring[:, 1][:, None], n + 1, 1)], -1)
            nv = np.stack([nr[:, 0][:, None] * ca, nr[:, 0][:, None] * sa, np.repeat(nr[:, 1][:, None], n + 1, 1)], -1)
            ids = np.arange((k + 1) * (n + 1)).reshape(k + 1, n + 1) + q
            a, bb, c, e = ids[:-1, :-1].ravel(), ids[1:, :-1].ravel(), ids[1:, 1:].ravel(), ids[:-1, 1:].ravel()
            t1, t2 = np.c_[a, c, bb], np.c_[a, e, c]
            if ring[0, 0] < 1e-6: t2 = t2[:0]
            if ring[-1, 0] < 1e-6: t1 = t1[:0]
            P.append(pp.reshape(-1, 3)); N.append(nv.reshape(-1, 3)); T += [t1, t2]; q += len(P[-1])
        P = np.concatenate(P); N = np.concatenate(N); T = np.concatenate(T)
        s.pousse(tr(x, y, z), FACES[axe]); s.ajoute(P, N, T, mat, col=col); s.retire()

    def cyl(s, x, y, z, r, L, axe, mat, b=None, n=None, col=None, dessous=True):
        """Cylindre centré, axe 'x', 'y' ou 'z'."""
        b = min(.4, r * .2, L * .3) if b is None else b
        pts = [(0, -L / 2), (r, -L / 2), (r, L / 2), (0, L / 2)] if dessous else [(r, -L / 2), (r, L / 2), (0, L / 2)]
        s.tourne(pts, mat, x, y, z, axe, b, n, col)

    def anneau(s, x, y, z, R, r, L, axe, mat, b=None, n=None, col=None):
        b = min(.4, (R - r) * .25, L * .3) if b is None else b
        s.tourne([(r, L / 2), (r, -L / 2), (R, -L / 2), (R, L / 2)], mat, x, y, z, axe, b, n, col, ferme=True)

    def sphere(s, x, y, z, r, mat, n=16, k=(1, 1, 1), col=None):
        a = np.linspace(-math.pi / 2, math.pi / 2, n // 2 + 1); g = np.linspace(0, 2 * math.pi, n + 1)
        N = np.stack([np.cos(a)[:, None] * np.cos(g), np.sin(a)[:, None] * np.ones_like(g), -np.cos(a)[:, None] * np.sin(g)], -1)
        s.nappe(N * r * np.array(k) + np.array([x, y, z]), mat, N=norme(N / np.array(k)), col=col)

    # --- surface réglée : grille de points (a, b, 3) ---
    def nappe(s, G, mat, N=None, uv=None, col=None, envers=False, ferme_u=False):
        G = np.asarray(G, float); a, b = G.shape[:2]
        if N is None:
            du = np.gradient(G, axis=0); dv = np.gradient(G, axis=1)
            N = norme(np.cross(du, dv))
        ids = np.arange(a * b).reshape(a, b)
        i, j, k, l = ids[:-1, :-1].ravel(), ids[1:, :-1].ravel(), ids[1:, 1:].ravel(), ids[:-1, 1:].ravel()
        T = np.concatenate([np.c_[i, j, k], np.c_[i, k, l]])
        e = np.cross(G.reshape(-1, 3)[T[:, 1]] - G.reshape(-1, 3)[T[:, 0]], G.reshape(-1, 3)[T[:, 2]] - G.reshape(-1, 3)[T[:, 0]])
        if (e * N.reshape(-1, 3)[T[:, 0]]).sum() < 0: T = T[:, ::-1]
        if envers: T = T[:, ::-1]; N = -N
        s.ajoute(G.reshape(-1, 3), N.reshape(-1, 3), T, mat, uv=None if uv is None else np.asarray(uv).reshape(-1, 2), col=col)

    # --- polygone extrudé, percé, aux arêtes adoucies ---
    def prisme(s, contour, trous, ep, mat, face='z', x=0, y=0, z=0, b=.5, angle=32, dos=True, flancs=True, col=None, pas=0, mat_flanc=None):
        """contour et trous : listes de points 2D (x, y dans la face). ep : épaisseur, z = dessus de la face."""
        pas = s.pas if pas == 0 else pas
        b = min(b, ep * .45)
        anneaux = []
        for i, c in enumerate([contour] + list(trous)):
            c = np.asarray(c, float)
            if np.allclose(c[0], c[-1]): c = c[:-1]
            aire = .5 * np.sum(c[:, 0] * np.roll(c[:, 1], -1) - np.roll(c[:, 0], -1) * c[:, 1])
            if (aire > 0) == (i > 0): c = c[::-1]
            anneaux.append(c)

        def rentre(c, k):
            """Anneau décalé vers la matière de k."""
            d = np.roll(c, -1, 0) - c; L = np.linalg.norm(d, axis=1, keepdims=True); d = d / np.where(L < 1e-9, 1, L)
            n = np.c_[-d[:, 1], d[:, 0]]            # vers l'intérieur de la matière (contour direct, trous indirects)
            n0 = np.roll(n, 1, 0); m = n + n0; q = np.sum(m * n, 1, keepdims=True)
            return c + m / np.where(np.abs(q) < .3, np.sign(q) * .3 + (q == 0) * .3, q) * k
        grille = None
        if pas:
            mn = anneaux[0].min(0); mx = anneaux[0].max(0)
            nx = max(1, math.ceil((mx[0] - mn[0]) / pas)); ny = max(1, math.ceil((mx[1] - mn[1]) / pas))
            grille = (np.linspace(mn[0], mx[0], nx + 1), np.linspace(mn[1], mx[1], ny + 1))
        paires = []
        for c in anneaux:
            ci = rentre(c, b)
            if grille is not None:          # points ajoutés là où la grille coupe le bord : pas de fente
                A, B = [], []
                for i in range(len(c)):
                    p, q = ci[i], ci[(i + 1) % len(c)]; ts = [0.]
                    for ax in (0, 1):
                        if abs(q[ax] - p[ax]) > 1e-9:
                            t = (grille[ax] - p[ax]) / (q[ax] - p[ax]); ts += list(t[(t > 1e-4) & (t < 1 - 1e-4)])
                    for t in sorted(ts):
                        A.append(c[i] + (c[(i + 1) % len(c)] - c[i]) * t); B.append(p + (q - p) * t)
                c, ci = np.array(A), np.array(B)
            paires.append((c, ci))
        # Dessus : triangles par case de grille
        V, T, cle = [], [], {}

        def som(p):
            k = (round(p[0], 4), round(p[1], 4))
            if k not in cle: cle[k] = len(V); V.append(p)
            return cle[k]

        def tri(poly):
            if poly.is_empty: return
            if poly.geom_type != 'Polygon':
                for g in getattr(poly, 'geoms', []):
                    if g.geom_type == 'Polygon': tri(g)
                return
            r = [np.array(poly.exterior.coords)[:-1]] + [np.array(h.coords)[:-1] for h in poly.interiors]
            v = np.concatenate(r); fin = np.cumsum([len(q) for q in r]).astype(np.uint32)
            t = earcut.triangulate_float64(v, fin).reshape(-1, 3)
            ids = [som(p) for p in v]
            for a, bb, c in t:
                A, B, C = v[a], v[bb], v[c]
                ar = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])
                if abs(ar) < 1e-9: continue
                T.append((ids[a], ids[bb], ids[c]) if ar > 0 else (ids[a], ids[c], ids[bb]))
        dedans = Polygon(paires[0][1], [ci for _, ci in paires[1:]])
        if not dedans.is_valid: dedans = dedans.buffer(0)
        if grille is None: tri(dedans)
        else:
            pr = prep(dedans); X, Y = grille
            for i in range(len(X) - 1):
                for j in range(len(Y) - 1):
                    q = sbox(X[i], Y[j], X[i + 1], Y[j + 1])
                    if pr.contains(q):
                        a, bb, c, e = som((X[i], Y[j])), som((X[i + 1], Y[j])), som((X[i + 1], Y[j + 1])), som((X[i], Y[j + 1]))
                        T += [(a, bb, c), (a, c, e)]
                    elif pr.intersects(q): tri(dedans.intersection(q))
        V = np.array(V); T = np.array(T, int)
        s.pousse(tr(x, y, z), FACES[face])
        nv = len(V)
        s.ajoute(np.c_[V, np.zeros(nv)], np.tile((0, 0, 1.), (nv, 1)), T, mat, col=col)
        if dos: s.ajoute(np.c_[V, np.full(nv, -ep)], np.tile((0, 0, -1.), (nv, 1)), T[:, ::-1], mat, col=col)
        # Flancs et biseaux
        ca = math.cos(math.radians(angle))
        for c, ci in paires:
            if not flancs: break
            n = len(c); d = np.roll(c, -1, 0) - c; d = norme(d); ne = np.c_[d[:, 1], -d[:, 0]]
            prec = np.roll(ne, 1, 0); doux = np.sum(ne * prec, 1) > ca
            deb = np.where(doux[:, None], norme(ne + prec), ne)
            fin = np.where(np.roll(doux, -1)[:, None], norme(ne + np.roll(ne, -1, 0)), ne)
            k = max(1, math.ceil((ep - 2 * b) / pas)) if pas else 1
            hs = np.linspace(-b, -(ep - b), k + 1)
            P, N, t, o = [], [], [], 0
            c1, ci1 = np.roll(c, -1, 0), np.roll(ci, -1, 0)
            niv = [(ci, ci1, 0., True)] + [(c, c1, h, False) for h in hs] + ([(ci, ci1, -ep, True)] if dos else [])
            for q, (A, B, h, plat) in enumerate(niv):
                sg = 1. if q == 0 else -1.
                P.append(np.stack([np.c_[A, np.full(n, h)], np.c_[B, np.full(n, h)]], 1).reshape(-1, 3))
                N.append(np.tile((0, 0, sg), (2 * n, 1)) if plat else np.stack([np.c_[deb, np.zeros(n)], np.c_[fin, np.zeros(n)]], 1).reshape(-1, 3))
            for q in range(len(niv) - 1):
                a = np.arange(n) * 2 + q * 2 * n
                t += [np.c_[a, a + 2 * n, a + 2 * n + 1], np.c_[a, a + 2 * n + 1, a + 1]]
            t = np.concatenate(t); P = np.concatenate(P); N = np.concatenate(N)
            s.ajoute(P, N, t, mat_flanc or mat, col=col)
        s.retire()

    # --- câble, tuyau, caloduc ---
    def cable(s, pts, r, mat, n=None, lisse=True, col=None, bouts=False, pas_c=None):
        pts = np.asarray(pts, float)
        if lisse and len(pts) > 2:
            Q = [pts[0]]
            q = np.vstack([2 * pts[0] - pts[1], pts, 2 * pts[-1] - pts[-2]])
            for i in range(1, len(q) - 2):
                L = np.linalg.norm(q[i + 1] - q[i]); k = max(2, int(math.ceil(L / (pas_c or max(3.5, r * 1.6)))))
                for t in np.linspace(0, 1, k + 1)[1:]:
                    t2, t3 = t * t, t * t * t
                    Q.append(.5 * (2 * q[i] + (q[i + 1] - q[i - 1]) * t + (2 * q[i - 1] - 5 * q[i] + 4 * q[i + 1] - q[i + 2]) * t2 + (3 * q[i] - q[i - 1] - 3 * q[i + 1] + q[i + 2]) * t3))
            pts = np.array(Q)
            if s.pas:                 # modèle léger : on garde les points utiles (virages, et un point de temps en temps)
                g, av = [0], 0.
                for i in range(1, len(pts) - 1):
                    a, c = pts[i] - pts[i - 1], pts[i + 1] - pts[i]; av += math.acos(max(-1, min(1, a @ c / np.linalg.norm(a) / np.linalg.norm(c))))
                    if av > .24 or np.linalg.norm(pts[i] - pts[g[-1]]) > max(s.pas * 1.6, r * 5): g.append(i); av = 0.
                pts = pts[g + [len(pts) - 1]]
        n = n or max(6, min(24, s.cote(r, 6, 24)))
        T = norme(np.gradient(pts, axis=0))
        u = np.cross(T[0], (0, 1, 0) if abs(T[0][1]) < .9 else (1, 0, 0)); u = u / np.linalg.norm(u)
        A = np.linspace(0, 2 * math.pi, n + 1); G, NN = [], []
        for i in range(len(pts)):
            u = u - T[i] * (u @ T[i]); u = u / np.linalg.norm(u); v = np.cross(T[i], u)
            d = np.cos(A)[:, None] * u + np.sin(A)[:, None] * v
            G.append(pts[i] + d * r); NN.append(d)
        s.nappe(np.array(G), mat, N=np.array(NN), col=col)
        if bouts:
            for i, sg in ((0, -1), (-1, 1)):
                c = np.vstack([pts[i], G[i][:-1]]); m = n
                t = np.array([(0, 1 + j, 1 + (j + 1) % m) for j in range(m)])
                e = np.cross(c[t[0, 1]] - c[0], c[t[0, 2]] - c[0])
                if e @ (T[i] * sg) < 0: t = t[:, ::-1]
                s.ajoute(c, np.tile(T[i] * sg, (len(c), 1)), t, mat, col=col)

    # --- image collée (étiquette, circuit) ---
    def image(s, nom, x, y, z, w, h, face='z', angle=0, mat='img', pas=0):
        """Rectangle w x h portant l'image « nom » (voir s.images). Le haut de l'image est vers +y de la face."""
        pas = s.pas if pas == 0 else pas
        nu = max(1, math.ceil(w / pas)) if pas else 1; nv = max(1, math.ceil(h / pas)) if pas else 1
        U, V = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1), indexing='ij')
        G = np.stack([(U - .5) * w, (V - .5) * h, np.zeros_like(U)], -1)
        s.pousse(tr(x, y, z), FACES[face], rot('z', angle))
        s.nappe(G, mat + ':' + nom, N=np.broadcast_to((0, 0, 1.), G.shape), uv=np.stack([U, V], -1))
        s.retire()

    # --- halo : lueur dessinée autour d'une lampe (site seulement, jamais dans les rendus Blender) ---
    def halo(s, G, F):
        """G : grille de points, F : force de la lueur en chaque point (0 à 1)."""
        F = np.asarray(F, float); s.nappe(G, 'halo', N=np.broadcast_to((0, 0, 1.), np.shape(G)), uv=np.stack([F, F * 0], -1))

    def halo_anneau(s, x, y, z, axe, R, dedans, dehors, k=1.0):
        A = np.linspace(0, 2 * math.pi, 41); r = np.array([R - dedans, R - dedans * .55, R - dedans * .2, R, R + dehors * .2, R + dehors * .55, R + dehors]); f = np.array([0, .16, .52, 1, .52, .16, 0]) * k
        s.pousse(tr(x, y, z), FACES[axe]); s.halo(np.stack([np.outer(r, np.cos(A)), np.outer(r, np.sin(A)), np.zeros((7, 41))], -1), np.repeat(f[:, None], 41, 1)); s.retire()

    def halo_barre(s, x, y, z, L, l, face='z', angle=0, k=1.0):
        """Lueur le long d'un trait de longueur L (axe x de la face), étalée de l de chaque côté."""
        v = np.array([-1, -.5, -.18, 0, .18, .5, 1]) * l; f = np.array([0, .14, .5, 1, .5, .14, 0]) * k; u = np.array([-L / 2 - l * .8, -L / 2 - l * .1, -L / 2 + l * .3, L / 2 - l * .3, L / 2 + l * .1, L / 2 + l * .8]); g = np.array([0, .6, 1, 1, .6, 0])
        s.pousse(tr(x, y, z), FACES[face], rot('z', angle)); s.halo(np.stack([np.repeat(u[:, None], 7, 1), np.repeat(v[None], 6, 0), np.zeros((6, 7))], -1), g[:, None] * f[None]); s.retire()

    def rotor(s, nom, x, y, z, axe, vitesse=1):
        """Ce qui suit tourne autour de l'axe donné (jusqu'à fin_rotor)."""
        s.pousse(tr(x, y, z), FACES[axe]); m = s.M[-1]
        s.rotors[nom] = dict(c=m[:3, 3].copy(), a=norme(m[:3, 2]).copy(), v=vitesse, couche=s.c)
        s.rot = nom; return s

    def fin_rotor(s):
        s.rot = None; s.retire(); return s

    def bilan(s):
        n = sum(L['n'] for L in s.lots.values()); t = sum(sum(len(x) for x in L['T']) for L in s.lots.values())
        return dict(lots=len(s.lots), sommets=n, triangles=t)


# ---------- Contours 2D ----------
def rect(w, h, r=0, x=0, y=0, n=None):
    """Rectangle centré, coins arrondis (r peut être une liste : bas-droite, haut-droite, haut-gauche, bas-gauche)."""
    R = list(r) if hasattr(r, '__len__') else [r] * 4; n = n or NR
    pts = []
    for (sx, sy, a0), q in zip([(1, -1, -90), (1, 1, 0), (-1, 1, 90), (-1, -1, 180)], R):
        if q <= 0: pts.append((x + sx * w / 2, y + sy * h / 2)); continue
        cx, cy = x + sx * (w / 2 - q), y + sy * (h / 2 - q)
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n); pts.append((cx + math.cos(a) * q, cy + math.sin(a) * q))
    return pts


def disque(r, x=0, y=0, n=48, a0=0):
    return [(x + math.cos(a0 + 2 * math.pi * k / n) * r, y + math.sin(a0 + 2 * math.pi * k / n) * r) for k in range(n)]


def chanfrein(pts, r):
    """Coupe les angles d'un polygone (r : longueur coupée, ou liste par sommet)."""
    P = [np.array(p, float) for p in pts]; n = len(P); R = list(r) if hasattr(r, '__len__') else [r] * n; out = []
    for i in range(n):
        a, p, c = P[i - 1], P[i], P[(i + 1) % n]
        if R[i] <= 0: out.append(tuple(p)); continue
        u, v = a - p, c - p
        out += [tuple(p + u / np.linalg.norm(u) * R[i]), tuple(p + v / np.linalg.norm(v) * R[i])]
    return out


def arrondi(pts, r, n=4):
    """Arrondit les angles d'un polygone (courbe de Bézier simple)."""
    P = [np.array(p, float) for p in pts]; m = len(P); R = list(r) if hasattr(r, '__len__') else [r] * m; out = []
    for i in range(m):
        a, p, c = P[i - 1], P[i], P[(i + 1) % m]
        if R[i] <= 0: out.append(tuple(p)); continue
        u, v = a - p, c - p; lu, lv = np.linalg.norm(u), np.linalg.norm(v); k = min(R[i], lu * .48, lv * .48)
        A, C = p + u / lu * k, p + v / lv * k
        for t in np.linspace(0, 1, n + 1): out.append(tuple((1 - t) ** 2 * A + 2 * t * (1 - t) * p + t * t * C))
    return out


# ---------- Formes combinées (shapely) ----------
def anneaux_de(g):
    """Polygones d'une forme : [(contour, [trous])]."""
    if g.is_empty: return []
    if g.geom_type == 'Polygon':
        return [(list(g.exterior.coords)[:-1], [list(h.coords)[:-1] for h in g.interiors])]
    return [q for k in getattr(g, 'geoms', []) for q in anneaux_de(k)]


def forme(m, g, ep, mat, simplifie=.02, mini=4, **o):
    """Extrude une forme shapely (plusieurs morceaux possibles)."""
    for c, t in anneaux_de(g.simplify(simplifie)):
        if Polygon(c).area < mini: continue
        m.prisme(c, t, ep, mat, **o)


def bande(x0, y0, x1, y1, L):
    """Bande droite d'épaisseur L entre deux points."""
    d = np.array([x1 - x0, y1 - y0], float); d /= np.linalg.norm(d); n = np.array([-d[1], d[0]]) * L / 2
    a, b = np.array([x0, y0]), np.array([x1, y1])
    return Polygon([a - n, b - n, b + n, a + n])


# ---------- Textes imprimés (images) ----------
POLICE = '/usr/share/fonts/opentype/inter/'
_IMG = {}


def planche(m, nom, w, h, dessin, px=8, fond=None):
    """Crée une image w x h mm (px points par mm) avec dessin(ctx) et l'enregistre dans le modèle."""
    import os, tempfile
    from PIL import Image, ImageDraw
    d = os.path.join(tempfile.gettempdir(), 'hc3d'); os.makedirs(d, exist_ok=True)
    chemin = os.path.join(d, nom + '.png')
    im = Image.new('RGBA', (int(w * px), int(h * px)), fond or (255, 255, 255, 0)); g = ImageDraw.Draw(im)
    dessin(Encre(g, px, h, im)); im.save(chemin); m.images[nom] = chemin
    return nom


class Encre:
    """Dessin en millimètres, origine en bas à gauche."""
    def __init__(s, g, px, h, im): s.g, s.px, s.h, s.im = g, px, h, im

    def texte(s, x, y, t, taille, col=(225, 231, 240, 255), gras='SemiBold', ancre='lm', espace=0):
        from PIL import ImageFont
        k = (gras, int(taille * s.px * 1.38))
        if k not in _IMG: _IMG[k] = ImageFont.truetype(POLICE + 'Inter-%s.otf' % gras, k[1])
        if not espace: s.g.text((x * s.px, (s.h - y) * s.px), t, font=_IMG[k], fill=col, anchor=ancre); return
        L = sum(_IMG[k].getlength(c) + espace * s.px for c in t) - espace * s.px
        X = x * s.px - (L / 2 if ancre[0] == 'm' else L if ancre[0] == 'r' else 0)
        for c in t: s.g.text((X, (s.h - y) * s.px), c, font=_IMG[k], fill=col, anchor='l' + ancre[1]); X += _IMG[k].getlength(c) + espace * s.px

    def rect(s, x, y, w, h, col, r=0, trait=0):
        b = [x * s.px, (s.h - y - h) * s.px, (x + w) * s.px, (s.h - y) * s.px]
        if trait: s.g.rounded_rectangle(b, r * s.px, outline=col, width=max(1, int(trait * s.px)))
        else: s.g.rounded_rectangle(b, r * s.px, fill=col)

    def ligne(s, pts, col, L): s.g.line([(x * s.px, (s.h - y) * s.px) for x, y in pts], fill=col, width=max(1, int(L * s.px)), joint='curve')

    def rond(s, x, y, r, col, trait=0):
        b = [(x - r) * s.px, (s.h - y - r) * s.px, (x + r) * s.px, (s.h - y + r) * s.px]
        if trait: s.g.ellipse(b, outline=col, width=max(1, int(trait * s.px)))
        else: s.g.ellipse(b, fill=col)

    def logo(s, x, y, h, col, cles=None):
        """Logo du site : x, y en bas à gauche, h en mm. cles : couleur des deux clés (vides si absente)."""
        import json, os
        from PIL import Image, ImageDraw
        L = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'logo.json'))); q = 4; n = max(8, int(h * s.px))
        for nom, c in (('ecran', col), ('cles', cles)):
            if not c: continue
            M = Image.new('L', (n * q, n * q), 0); g = ImageDraw.Draw(M); k = n * q / 64
            for p in L[nom]:
                for i, r in enumerate(p): g.polygon([(a * k, b * k) for a, b in r], fill=0 if i else 255)
            M = M.resize((n, n), Image.LANCZOS); s.im.paste(Image.new('RGBA', (n, n), tuple(c)), (int(x * s.px), int((s.h - y - h) * s.px)), M)
