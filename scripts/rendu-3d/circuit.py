# Dessin d'un circuit imprimé : pistes groupées, serpentins, trous métallisés, textes blancs.
import math, random
from outils import *


def pistes(e, W, H, graine, faisceaux, zones=(), densite=1.0, clair=(38, 52, 72, 255), clair2=(30, 41, 58, 255)):
    """e : encre (mm). faisceaux : [(x0, y0, x1, y1, n, pas)] reliés avec un coude à 45 degrés."""
    r = random.Random(graine)
    for x0, y0, x1, y1, n, p in faisceaux:
        dx, dy = x1 - x0, y1 - y0; h = abs(dx) > abs(dy); k = min(abs(dx), abs(dy)); q = (max(abs(dx), abs(dy)) - k) * r.uniform(.25, .75)
        for i in range(n):
            o = (i - (n - 1) / 2) * p
            if h:
                s = 1 if dx > 0 else -1; pts = [(x0, y0 + o), (x0 + s * q, y0 + o), (x0 + s * (q + k), y1 + o), (x1, y1 + o)]
            else:
                s = 1 if dy > 0 else -1; pts = [(x0 + o, y0), (x0 + o, y0 + s * q), (x1 + o, y0 + s * (q + k)), (x1 + o, y1)]
            e.ligne(pts, clair, p * .46)
            for x, y in (pts[0], pts[-1]): e.rond(x, y, p * .52, clair)
    for _ in range(int(W * H / 260 * densite)):         # petites liaisons et trous métallisés
        x, y = r.uniform(3, W - 3), r.uniform(3, H - 3); a = r.choice([0, 90, 45, 135]); L = r.uniform(4, 16); n = r.randint(1, 4)
        ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
        for i in range(n):
            ox, oy = -sa * i * 1.1, ca * i * 1.1; b = r.uniform(2, 6)
            e.ligne([(x + ox, y + oy), (x + ox + ca * L, y + oy + sa * L), (x + ox + ca * L + (ca - sa) * b * .7, y + oy + sa * L + (sa + ca) * b * .7)], clair2, .42)
            e.rond(x + ox, y + oy, .62, clair); e.rond(x + ox, y + oy, .26, (12, 17, 25, 255))
    for _ in range(int(W * H / 90 * densite)):
        x, y = r.uniform(2, W - 2), r.uniform(2, H - 2); e.rond(x, y, .42, clair); e.rond(x, y, .18, (10, 14, 21, 255))


def serpentin(e, x, y, L, n, p, amp, col=(38, 52, 72, 255), vertical=False):
    """Pistes de même longueur (vers la mémoire) : la petite vague typique des cartes mères."""
    for i in range(n):
        pts = []; k = 0
        while k * 1.6 < L:
            u = k * 1.6; w = amp if (k // 2) % 2 else 0
            pts.append((x + (i * p + w if vertical else u), y + (u if vertical else i * p + w))); k += 1
        e.ligne(pts, col, .5)
