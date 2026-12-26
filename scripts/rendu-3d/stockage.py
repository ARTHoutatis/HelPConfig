# Stockage : SSD M.2 2280 sur sa carte mère, et SSD 2,5 pouces SATA. y vers le haut, connecteur vers +z.
from commun import *
from shapely.ops import unary_union
import carte_mere as cm


def scene_m2(m):
    from circuit import pistes
    m.piece('carte', 'base')
    m.pousse(FACES['y']); m.prisme(rect(52, 122, 4, x=0, y=-4), [], 1.6, 'pcb', b=.25, pas=0, z=-.02); m.retire()
    planche(m, 'm2-pcb', 52, 122, lambda e: (pistes(e, 52, 122, 9, [(26, 6, 30, 16, 8, 1.4), (6, 30, 8, 100, 4, 1.6)], densite=1.0), e.texte(44, 14, 'M.2_1', 3.2, (214, 223, 236, 255), 'Bold', 'mm'), e.texte(26, 114.6, '2280', 3.2, (150, 163, 182, 255), 'Bold', 'mm'), e.texte(43, 9.6, 'PCIe x4', 2.2, (150, 163, 182, 255), 'SemiBold', 'mm')), 10, (20, 28, 40, 255))
    m.image('m2-pcb', 0, .02, 4, 51.4, 121.4, 'y', pas=2.6 if m.pas else 0)
    # Connecteur de la carte mère et entretoise
    m.pousse(tr(0, 0, 44)); m.prisme(rect(23.6, 7.4, .7), [], 4.4, 'noir_sat', face='y', y=4.4, b=.4, dos=False); m.boite(0, 2.9, -3.8, 20.4, 1.7, .5, 'nuit', b=.1); m.retire()
    for s_ in (-1, 1): m.boite(s_ * 12.4, 1, 44, 2, 2, 5, 'etain', b=.3, sans='-y')
    m.tourne([(3.2, 0), (3.2, 2.0), (1.4, 2.0), (1.4, 0)], 'or', 0, 0, -38.6, 'y', b=.2, n=20)
    r = np.random.RandomState(4)
    for i in range(34):
        x, z = r.choice([-1, 1]) * r.uniform(15, 23), r.uniform(-48, 38); w = r.choice([1.6, 2, 3.2]); m.boite(x, .5, z, w * .5, 1, w, 'ceramique' if r.rand() < .6 else 'puce', b=.14, sans='-y', pas=None)
    Y = 2.0                                             # dessous du circuit du SSD
    m.pousse(tr(0, Y, 0))
    m.piece('pcb', 'pcb'); m.pousse(FACES['y'])
    g = Polygon([(-11, -40), (11, -40), (11, 40), (-11, 40)]).difference(unary_union([Polygon(disque(2.6, 0, 40.6, 20)), Polygon(rect(1.3, 9, .5, x=4.9, y=-40))]))
    forme(m, g, .9, 'pcb2', z=.9, b=.15)
    r = np.random.RandomState(7)
    for i in range(30):
        s_ = r.choice([-1, 1]); m.boite(s_ * r.uniform(8.6, 10.2), r.uniform(-33, 34), 1.15, .8, 1.5, .6, 'ceramique', b=.1, sans='-z', pas=None)
    m.piece('conn', 'pcb'); P, T = [], []
    for i in range(37):
        x = -9.2 + i * .5
        if 3.9 < x < 5.9: continue
        k = len(P); P += [(x - .17, -39.6, .92), (x + .17, -39.6, .92), (x + .17, -36.2, .92), (x - .17, -36.2, .92)]; T += [(k, k + 1, k + 2), (k, k + 2, k + 3)]
    m.ajoute(P, [(0, 0, 1)] * len(P), T, 'or')
    txt = lambda n, w, h, l: planche(m, n, w, h, lambda e: [e.texte(w / 2, y, t, q, col, 'SemiBold', 'mm') for y, t, q, col in l], 16)
    B, G = (176, 187, 204, 255), (128, 139, 156, 255)
    txt('m2-nand', 11, 9, [(6.2, 'NAND', 2.5, B), (2.8, '512 Go', 1.9, G)]); txt('m2-ctrl', 9, 8, [(5.2, 'NVMe', 2.0, B), (2.6, 'PCIe 4.0', 1.4, G)]); txt('m2-dram', 9, 6, [(4, 'DRAM', 1.7, B), (1.8, '1 Go', 1.3, G)])
    m.piece('nand', 'nand')
    for y in (-26, -7): m.boite(-.6, y, 1.7, 13.4, 16.4, 1.6, 'puce', b=.22, sans='-z'); m.image('m2-nand', -.6, y, 2.53, 11, 9, mat='imgt', pas=None)
    m.piece('ctrl', 'ctrl'); m.boite(-.6, 10, 1.55, 12, 12, 1.3, 'puce', b=.2, sans='-z', col='#2A3442'); m.boite(-.6, 10, 2.25, 9, 9, .3, 'argent', b=.12, sans='-z'); planche(m, 'm2-ctrl', 9, 8, lambda e: (e.texte(4.5, 5.2, 'NVMe', 2.1, (30, 38, 52, 255), 'Bold', 'mm'), e.texte(4.5, 2.6, 'PCIe 4.0', 1.4, (60, 70, 88, 255), 'SemiBold', 'mm')), 16); m.image('m2-ctrl', -.6, 10, 2.42, 9, 8, mat='imgt', pas=None)
    m.piece('dram', 'dram'); m.boite(-.6, 24.4, 1.4, 11, 8, 1.0, 'puce', b=.18, sans='-z'); m.image('m2-dram', -.6, 24.4, 1.92, 9, 6, mat='imgt', pas=None)
    m.piece('pwr', 'pwr'); m.boite(7.2, 3.4, 1.3, 3.6, 4.4, .8, 'puce', b=.15, sans='-z'); m.boite(7.4, 9.4, 1.6, 3.4, 3.4, 1.4, 'gris', b=.4, sans='-z', col='#555E6B'); m.boite(7.4, 14.2, 1.6, 3.4, 3.4, 1.4, 'gris', b=.4, sans='-z', col='#555E6B')
    for i in range(3): m.boite(-9 + .6, 4 + i * 4.4, 1.5, 1.6, 3, 1.2, 'gris', b=.25, sans='-z', col='#C49A56')
    m.retire()
    m.piece('screw', 'screw'); vis(m, 0, .9, -38.6, 'y', 2.9, h=1.5)
    m.piece('pad', 'pad'); m.boite(-.4, 3.05, -.4, 20, .9, 66, 'pad', b=.25)
    m.piece('heat', 'heat')
    y0 = 3.6; m.pousse(tr(0, y0, 0), FACES['y'])
    c = Polygon(chanfrein(rect(23.6, 72, 0, y=1), [3, 6, 3, 6]))
    forme(m, c, 2.4, 'graphite', z=2.4, b=.5)
    for i in range(8): forme(m, bande(-20, -36 + i * 5.2, 20, -36 + i * 5.2 + 20, 2.0).intersection(c.buffer(-1.4)).difference(Polygon(rect(30, 26, 0, y=20))), 3.0, 'graphite2', z=5.2, b=.4)
    forme(m, Polygon(chanfrein(rect(20.6, 24, 0, y=20), [2, 4, 2, 4])), 3.4, 'argent', z=5.6, b=.5)
    planche(m, 'm2-nom', 20, 23, lambda e: (e.texte(2, 19.2, 'SSD NVMe', 2.0, (40, 48, 62, 255), 'Bold'), e.texte(2, 13, '1 To', 5.8, (22, 27, 36, 255), 'ExtraBold'), e.texte(2, 6.6, 'M.2 2280', 2.0, (60, 70, 88, 255), 'SemiBold'), e.texte(2, 3.4, 'PCIe 4.0 x4', 2.0, (60, 70, 88, 255), 'SemiBold')), 16)
    m.image('m2-nom', 0, 20, 5.66, 20, 23, mat='imgt', pas=None)
    m.retire(); m.retire()
    return m


def scene_sata(m):
    W, Lg, H = 69.85, 100, 7.0
    fen = rect(43, 4.6, .4, x=-4, y=3.6)
    m.piece('shell', 'base')
    m.pousse(FACES['y']); m.prisme(rect(W, Lg, 2.2), [], 1.0, 'graphite', z=1.0, b=.4); m.retire()
    for s_ in (-1, 1):
        m.pousse(tr(s_ * W / 2, 0, 0), FACES['x' if s_ > 0 else '-x']); m.prisme(rect(Lg - 3, 5.4, .3, y=3.6), [disque(1.5, x, 3.2, 14) for x in (-36, 0, 36)], 1.6, 'graphite', b=.3); m.retire()
    m.boite(0, 3.6, -Lg / 2 + .8, W - 2.4, 5.4, 1.6, 'graphite', b=.3)
    m.boite(-W / 2 + 7.2, 3.6, Lg / 2 - .8, 12, 5.4, 1.6, 'graphite', b=.3); m.boite(W / 2 - 9.4, 3.6, Lg / 2 - .8, 16.4, 5.4, 1.6, 'graphite', b=.3)
    for sx in (-1, 1):
        for sz in (-1, 1): m.cyl(sx * 31, 3.4, sz * 45.6, 2.2, 5, 'y', 'graphite', n=16)
    from circuit import pistes
    m.piece('pcb', 'pcb'); D = 74; zc = 11
    planche(m, 'sa-pcb', 58, D, lambda e: pistes(e, 58, D, 8, [(28, 6, 30, 26, 8, 1.4), (10, 30, 14, 66, 5, 1.5), (46, 30, 50, 60, 4, 1.6)], densite=1.1), 10, (22, 34, 50, 255))
    m.pousse(tr(0, 2.6, zc), FACES['y']); m.prisme(rect(58, D, 1.5), [], 1.2, 'pcb2', z=0, b=.2, pas=0); m.image('sa-pcb', 0, 0, .03, 57.4, D - .6, pas=3 if m.pas else 0, mat='img')
    r = np.random.RandomState(4)
    for i in range(44):
        x, y = r.uniform(-27, 27), r.uniform(-34, 34)
        if abs(x) < 21 and y > -26: x = r.choice([-1, 1]) * r.uniform(22.6, 27)
        m.boite(x, y, .4, .8, 1.5, .7, 'ceramique', b=.1, sans='-z', pas=None)
    B, G = (176, 187, 204, 255), (128, 139, 156, 255)
    m.piece('nand', 'nand'); planche(m, 'sa-nand', 14, 9, lambda e: (e.texte(7, 6.2, 'NAND', 2.7, B, 'SemiBold', 'mm'), e.texte(7, 2.8, '256 Go', 1.9, G, 'SemiBold', 'mm')), 16)
    for x in (-10.6, 10.6):
        for y in (-1, 22): m.boite(x, y, .8, 18, 14, 1.4, 'puce', b=.22, sans='-z'); m.image('sa-nand', x, y, 1.53, 14, 9, mat='imgt', pas=None)
    m.piece('ctrl', 'ctrl'); m.boite(-8, -19, .75, 13, 13, 1.3, 'puce', b=.2, sans='-z', col='#2A3442'); m.boite(-8, -19, 1.45, 10, 10, .3, 'argent', b=.12, sans='-z')
    planche(m, 'sa-ctrl', 10, 8, lambda e: (e.texte(5, 5.2, 'SATA', 2.3, (30, 38, 52, 255), 'Bold', 'mm'), e.texte(5, 2.5, '6 Gb/s', 1.6, (60, 70, 88, 255), 'SemiBold', 'mm')), 16); m.image('sa-ctrl', -8, -19, 1.62, 10, 8, mat='imgt', pas=None)
    m.piece('dram', 'dram'); m.boite(12, -19, .6, 12, 8.4, 1.0, 'puce', b=.18, sans='-z'); planche(m, 'sa-dram', 9, 6, lambda e: (e.texte(4.5, 4, 'DRAM', 1.8, B, 'SemiBold', 'mm'), e.texte(4.5, 1.8, '1 Go', 1.4, G, 'SemiBold', 'mm')), 16); m.image('sa-dram', 12, -19, 1.12, 9, 6, mat='imgt', pas=None)
    m.piece('pwr', 'pwr'); m.boite(24.4, -14, .5, 4, 5, .8, 'puce', b=.15, sans='-z')
    for i in range(3): m.boite(24.4, -7 + i * 5.4, .9, 4, 4, 1.6, 'gris', b=.4, sans='-z', col='#555E6B')
    for i in range(4): m.boite(-24.6, -20 + i * 5, .8, 3, 4, 1.4, 'gris', b=.3, sans='-z', col='#C49A56')
    m.retire()
    m.piece('conn', 'conn')                              # prise SATA : données (7) et courant (15)
    m.pousse(tr(-3.6, 3.7, Lg / 2 - 6))
    m.boite(0, 0, -.6, 42, 5.0, 6.4, 'noir_sat', b=.4)
    for cx, w, n in ((-14.6, 10.6, 7), (6.4, 25, 15)):
        m.boite(cx, -.5, 5.2, w, 1.3, 7, 'noir_sat', b=.2); m.boite(cx + w / 2 - .6, .5, 5.2, 1.2, 2.6, 7, 'noir_sat', b=.2)
        for i in range(n): m.boite(cx - w / 2 + 1.2 + i * 1.27, .2, 5.0, .8, .16, 6.4, 'or', b=0, pas=None)
    m.retire()
    m.piece('cover', 'heat'); m.pousse(tr(0, H, 0), FACES['y'])
    m.prisme(rect(W, Lg, 2.2), [], .9, 'graphite', b=.4)
    d = Polygon(rect(W - 3, Lg - 3, 1.6))
    forme(m, bande(-58, -60, 30, 60, 17).intersection(d), .5, 'argent', z=.4, b=.2); forme(m, bande(-41, -60, 47, 60, 3.4).intersection(d), .5, 'argent', z=.4, b=.2)
    for sx in (-1, 1):
        for sy in (-1, 1): vis(m, sx * 31, sy * 45.6, 0, 'z', 1.9, h=.6)
    m.piece('label', 'heat')
    planche(m, 'sa-nom', 40, 34, lambda e: (e.texte(38, 27.6, 'SSD 2,5 pouces', 2.9, (190, 200, 216, 255), 'Bold', 'rm'), e.texte(38, 18.8, '1 To', 10, (238, 243, 250, 255), 'ExtraBold', 'rm'), e.texte(38, 9.4, 'SATA III  ·  6 Gb/s', 2.7, (160, 172, 190, 255), 'SemiBold', 'rm'), e.texte(38, 4.8, '100 × 70 × 7 mm', 2.7, (160, 172, 190, 255), 'SemiBold', 'rm')), 14)
    m.image('sa-nom', 11, -27, .06, 40, 34, mat='imgt', pas=None)
    m.retire()
    return m
