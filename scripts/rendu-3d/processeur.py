# Processeur AM5 (40 x 40 mm) et morceau de carte mère autour du socle. y : vers le haut, dessus du circuit à y = 0.
from commun import *
from shapely.ops import unary_union
import carte_mere as cm

Y_SUB = 3.0            # dessous du support, posé sur les contacts


def capot_contour():
    """Capot en « pieuvre » : huit pattes, avec les petits composants visibles entre elles."""
    g = Polygon(chanfrein(rect(38.4, 38.4, 0), 3.2))
    creux = [rect(7.4, 6.4, 1.2, x=sx * 9.2, y=sy * 18.6) for sx in (-1, 1) for sy in (-1, 1)] + [rect(6.4, 7.4, 1.2, x=sx * 18.6, y=sy * 9.2) for sx in (-1, 1) for sy in (-1, 1)]
    return g.difference(unary_union([Polygon(q) for q in creux]))


def support(m):
    m.pousse(FACES['y'])
    m.prisme(chanfrein(rect(40, 40, 0), [.6, .6, .6, .6]), [], 1.0, 'pcb2', z=Y_SUB + 1.0, b=.18)
    m.ajoute([(-19, -19, Y_SUB + 1.03), (-16.4, -19, Y_SUB + 1.03), (-19, -16.4, Y_SUB + 1.03)], [(0, 0, 1)] * 3, [(0, 1, 2)], 'or')
    # Petits composants logés dans les creux du capot
    for sx in (-1, 1):
        for sy in (-1, 1):
            for i in range(4):
                for j in range(2):
                    m.boite(sx * 9.2 + (i - 1.5) * 1.6, sy * (17.0 + j * 1.5), Y_SUB + 1.35, .8, 1.1, .7, 'ceramique', b=.1, sans='-z')
                    m.boite(sx * (17.0 + j * 1.5), sy * 9.2 + (i - 1.5) * 1.6, Y_SUB + 1.35, 1.1, .8, .7, 'ceramique', b=.1, sans='-z')
    k = 24 if m.fin < 1 else 36
    m.retire(); m.pousse(tr(0, Y_SUB - .02, 0), FACES['-y']); grille_broches(m, 0, 0, 0, k, k, 38 / k, 38 / k * .6, 'or', 'z', h=0); m.retire()


def puces(m):
    """Sous le capot : deux blocs de cœurs et la puce d'entrées / sorties."""
    m.pousse(tr(0, Y_SUB + 1.0, 0), FACES['y'])
    m.boite(0, -5.4, .45, 13.4, 9.6, .9, 'argent', b=.12, sans='-z', col='#8FA3C4')
    for sx in (-1, 1): m.boite(sx * 6.6, 8.2, .45, 7.4, 10.4, .9, 'argent', b=.12, sans='-z', col='#5F86D8')
    planche(m, 'cpu-puces', 26, 26, lambda e: puces_dessin(e), 30); m.image('cpu-puces', 0, 1.3, .93, 26, 26, mat='imgt', pas=None)
    m.retire()


def puces_dessin(e):
    a, b = (18, 30, 60, 200), (24, 34, 52, 190)
    for sx in (-1, 1):                 # quatre paires de cœurs autour du cache
        cx = 13 + sx * 6.6
        for i in range(4):
            for s in (-1, 1): e.rect(cx + s * 2.15 - 1.15, 7.9 + 7.4 + i * 2.35 - .2 - 4.4 + 4.4, 2.3, 1.9, a, .15)
        e.rect(cx - .75, 15.3, 1.5, 8.9, a, .15)
    for i in range(5):
        for j in range(3): e.rect(7.2 + i * 2.4, 3.9 + j * 2.6, 2.0, 2.1, b, .15)


def capot(m, detail=True):
    m.pousse(FACES['y'])
    g = capot_contour(); y0 = Y_SUB + 1.0
    # Semelle fine (pattes), puis plateau épais
    forme(m, g.difference(Polygon(rect(27, 27, 2))), 2.0, 'nickel', z=y0 + 2.0, b=.35)
    forme(m, Polygon(arrondi(chanfrein(rect(32.4, 32.4, 0), 3.4), 1, 3)), 3.4, 'nickel', z=y0 + 4.4, b=.55)
    if detail:
        g = (58, 66, 80, 235)
        planche(m, 'cpu-capot', 30, 30, lambda e: (
            e.texte(15, 23.4, 'PROCESSEUR', 3.1, g, 'Bold', 'mm', .35), e.texte(15, 17.4, '8 CŒURS  ·  16 THREADS', 1.75, g, 'SemiBold', 'mm'), e.texte(15, 13.8, 'SOCKET AM5', 1.75, g, 'SemiBold', 'mm'),
            e.texte(4, 5.4, 'HELPCONFIG', 1.5, g, 'SemiBold', 'lm', .2), matrice(e, 21.8, 3.4, 4.4, g)), 26)
        m.image('cpu-capot', 0, 0, y0 + 4.43, 30, 30, mat='imgt', pas=None)
    m.retire()


def matrice(e, x, y, c, col):
    r = np.random.RandomState(5); n = 11; q = c / n
    for i in range(n):
        for j in range(n):
            if i == 0 or j == 0 or r.rand() < .48: e.rect(x + i * q, y + j * q, q * .98, q * .98, col)


def pate(m):
    """Pâte thermique : un trait en croix, légèrement étalé."""
    y = Y_SUB + 5.42; m.pousse(tr(0, y, 0), FACES['y'])
    r = np.random.RandomState(3); n = 72
    for k, (R, h) in enumerate(((6.6, .5),)):
        A = np.linspace(0, 2 * math.pi, n + 1); q = R * (1 + .05 * np.sin(A * 3 + 1) + .035 * np.sin(A * 5) + .02 * np.sin(A * 9 + 2)); q[-1] = q[0]
        T = np.linspace(0, 1, 9); G = np.stack([np.outer(T, q * np.cos(A)), np.outer(T, q * np.sin(A)), np.outer(h * np.sqrt(np.clip(1 - T ** 4, 0, 1)) + .05 * np.sin(T * 9), np.ones(n + 1))], -1)
        m.nappe(G, 'pate', N=np.broadcast_to((0, 0, 1.), G.shape) * .8 + .2 * norme(np.dstack([G[..., 0], G[..., 1], np.ones_like(G[..., 0])])))
    m.retire()


def morceau(m):
    """Morceau de carte mère autour du socle."""
    web = m.fin < 1; L = 132; X0, Z0 = cm.SOCLE
    from PIL import Image
    planche(m, 'mb-pcb', 244, 305, cm.silkscreen, 9, (20, 28, 40, 255))
    im = Image.open(m.images['mb-pcb']); x0, z0 = X0 + 122 - 60, Z0 + 152.5 - 66
    im = im.crop([int(v_ * 9) for v_ in (x0, z0, x0 + L, z0 + L)]); ch = m.images['mb-pcb'].replace('mb-pcb', 'cpu-pcb'); im.save(ch); m.images['cpu-pcb'] = ch; del m.images['mb-pcb']
    dx, dz = L / 2 - 60, L / 2 - 66
    m.pousse(FACES['y']); m.prisme(rect(L, L, 4, x=dx, y=-dz), [], 1.6, 'pcb', b=.25, pas=0, z=-.02); m.retire()
    m.image('cpu-pcb', dx, .02, dz, L - .8, L - .8, 'y', pas=3.2 if m.pas else 0)
    for i in range(8): cm.bobine(m, -36, -44 + i * 12.2)
    for i in range(6): cm.bobine(m, -21 + i * 12.2, -50)
    for i in range(5): cm.condo(m, -15 + i * 8.2, -39.4, 2.7, 6.2)
    for i in range(7): puce(m, -47, 0, -38 + i * 12.2, 5, 5, .9, 'y')
    cm.dissipateur_vrm(m, -52.6, 0, 10, 104, 16, 'z', 15)
    cm.dissipateur_vrm(m, 12, -60.4, 82, 9, 16, 'x', 13)
    cm.port_dimm(m, 60, 0, 124, leviers=False)
    r = np.random.RandomState(6); n = 0
    while n < 46:
        x, z = r.uniform(-40, 52), r.uniform(38, 62)
        if abs(x) < 34 and z < 42: continue
        w = r.choice([1.6, 2, 3.2]); n += 1; m.boite(x, .5, z, w, 1, w * .5, 'ceramique' if r.rand() < .6 else 'puce', b=.14, sans='-y', pas=None)
    for x, z in ((44, 48), (-24, 50), (-10, 56), (28, 58)): puce(m, x, 0, z, 6, 6, .9, 'y')


def scene(m):
    m.piece('socket', 'socket'); morceau(m); cm.socle(m, 0, 0, ('frame', 'lever'))
    m.piece('sub', 'sub'); support(m)
    m.piece('die', 'die'); puces(m)
    m.piece('ihs', 'ihs'); capot(m)
    m.piece('paste', 'paste'); pate(m)
    return m
