# Cuit la lumière des modèles dans leurs sommets (Blender Cycles), puis écrit un fichier compact pour le site.
import bpy, gzip, json, math, os, struct, sys, time
import numpy as np
import blend
from blend import C3, v
from outils import MATIERES, srgb, norme

SORTIE = os.environ.get('HC_3D', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/3d'))
EMAX = 2.0


def _mat(nom, emission=0, alb=.55):
    m = bpy.data.materials.new(nom); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial')
    if emission:
        e = nt.nodes.new('ShaderNodeEmission'); e.inputs[1].default_value = emission; nt.links.new(e.outputs[0], o.inputs[0])
        d = nt.nodes.new('ShaderNodeBsdfDiffuse'); a = nt.nodes.new('ShaderNodeAddShader')
        d.inputs[0].default_value = (alb, alb, alb, 1); nt.links.new(d.outputs[0], a.inputs[0]); nt.links.new(e.outputs[0], a.inputs[1]); nt.links.new(a.outputs[0], o.inputs[0]); m['e'] = 1
    else:
        d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (alb, alb, alb, 1); nt.links.new(d.outputs[0], o.inputs[0])
    return m


def lumieres(R, c):
    """Lumière neutre et enveloppante : tout reste lisible, quel que soit l'angle."""
    c = np.array(c, float); k = R * R
    P = lambda *q: tuple(c + np.array(q) * R)
    blend.zone('h', P(-1.0, 4.0, 1.2), c, 3.4 * R, 150 * k, haut=3.4 * R)
    blend.zone('f', P(-2.4, 1.4, 4.4), c, 2.6 * R, 78 * k, haut=2.6 * R)
    blend.zone('d', P(4.2, 1.2, 1.0), c, 1.6 * R, 46 * k, haut=3.2 * R)
    blend.zone('b', P(1.2, 1.6, -4.4), c, 2.2 * R, 58 * k, haut=2.6 * R)
    blend.zone('g', P(-4.2, .6, -.8), c, 1.6 * R, 34 * k, haut=3.2 * R)


def cuire(m, nom, echelle, centre=None, spp=160, sans_ombre=(), isoler=True, ouvert_ensemble=(), decale=(0, 0, 0), ambiance=.32, lum_k=1.0, garder=None):
    """echelle : mm -> unités de la scène du site. ouvert_ensemble : groupes de couches cuites ensemble.
    garder : seules ces couches sont cuites et écrites, le reste sert de décor (ombres)."""
    t0 = time.time(); dec = np.array(decale, float)
    blend.scene(64, 64, spp); s = bpy.context.scene
    s.cycles.use_adaptive_sampling = False; s.cycles.use_denoising = False; s.cycles.max_bounces = 4; s.cycles.diffuse_bounces = 3; s.cycles.sample_clamp_indirect = 8
    fond = s.world.node_tree.nodes['Background']; fond.inputs[0].default_value = (1, 1, 1, 1)
    blanc, lampe = _mat('blanc'), _mat('lampe', 1)
    # Un maillage par couche, dans l'ordre des lots
    couches = {}
    for cle, L in m.lots.items():
        if cle[3] == 'halo' or MATIERES.get(cle[3], {}).get('verre'): continue
        couches.setdefault(cle[0] + ('*' if ':' in cle[3] else ''), []).append((cle, L))   # « * » : textes et étiquettes de la couche
    obj, tous = {}, []
    K = echelle * 100            # le studio travaille en décimètres
    for c, ll in couches.items():
        P, N, T, M, plages, n = [], [], [], [], [], 0
        for cle, L in ll:
            p = np.concatenate(L['P']) * .01; q = np.concatenate(L['N']); t = np.concatenate(L['T'])
            plages.append((cle, n, n + len(p))); P.append(p); N.append(q); T.append(t + n); n += len(p)
            M.append(np.full(len(t), 1 if MATIERES.get(cle[3], {}).get('e', 0) >= .5 else 0))      # le liquide coloré n'éclaire pas ses voisins
        P, N, T, M = map(np.concatenate, (P, N, T, M)); tous.append(P)
        me = bpy.data.meshes.new(c or 'base'); me.vertices.add(n); me.vertices.foreach_set('co', (P @ C3.T).astype(np.float32).ravel())
        me.loops.add(len(T) * 3); me.loops.foreach_set('vertex_index', T.astype(np.int32).ravel()); me.polygons.add(len(T))
        me.polygons.foreach_set('loop_start', np.arange(0, len(T) * 3, 3, dtype=np.int32)); me.polygons.foreach_set('material_index', M.astype(np.int32)); me.polygons.foreach_set('use_smooth', np.ones(len(T), bool)); me.update()
        me.normals_split_custom_set_from_vertices((N @ C3.T).tolist()); me.materials.append(blanc); me.materials.append(lampe)
        a = me.color_attributes.new('Cuit', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = a
        o = bpy.data.objects.new('B_' + c, me); s.collection.objects.link(o); obj[c] = (o, plages, P, N, T)
        if c.rstrip('*') in sans_ombre: o.visible_shadow = o.visible_diffuse = o.visible_glossy = False
        if c.endswith('*'): o.visible_shadow = o.visible_diffuse = o.visible_glossy = False      # un texte collé ne fait pas d'ombre dessous
    tout = np.concatenate(tous); mn, mx = tout.min(0), tout.max(0); c0 = (mn + mx) / 2 if centre is None else np.array(centre, float); R = max(.4, np.linalg.norm(mx - mn) / 2)
    lumieres(R, c0)
    lampes = [o for o in s.collection.objects if o.type == 'LIGHT']; force = [o.data.energy for o in lampes]

    def lire(o):
        me = o.data; a = me.color_attributes['Cuit']; n = len(me.vertices); x = np.empty(n * 4, np.float32); a.data.foreach_get('color', x); return x.reshape(-1, 4)[:, :3] @ np.array([.2126, .7152, .0722], np.float32)

    def cuisson(ids, visibles, spp_):
        s.cycles.samples = spp_
        for c, q in obj.items(): q[0].hide_render = c not in visibles; q[0].select_set(False)
        for c in ids: obj[c][0].select_set(True)
        bpy.context.view_layer.objects.active = obj[ids[0]][0]
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, target='VERTEX_COLORS')
        return {c: lire(obj[c][0]) for c in ids}
    ids = [c for c in obj if not garder or c.rstrip('*') in garder]

    def regler(studio, led):
        fond.inputs[1].default_value = ambiance if studio else 0
        for o, f in zip(lampes, force): o.data.energy = f * lum_k if studio else 0
        for n in lampe.node_tree.nodes:
            if n.type == 'EMISSION': n.inputs[1].default_value = led
    regler(1, 0); ferme = cuisson(ids, ids, spp)
    if isoler:
        ouvert = {}; vus = set()
        for g in list(ouvert_ensemble) + [[c] for c in ids]:
            g = [k for c in g for k in (c.rstrip('*'), c.rstrip('*') + '*') if k in obj and k not in vus]; vus.update(g)
            if g: ouvert.update(cuisson(g, g, spp))
    else: ouvert = ferme
    a_led = any(MATIERES.get(k[3], {}).get('e', 0) >= .5 for k in m.lots)   # le décor éclaire aussi
    if a_led: regler(0, 6); led = cuisson(ids, ids, max(64, spp // 2))
    else: led = {c: np.zeros_like(ferme[c]) for c in ids}

    def lisser(x, P, N, T):
        """Mêmes points = même lumière, puis lissage léger sur les surfaces planes."""
        cle = np.round(np.c_[P * 4000, N * 6]).astype(np.int64); _, inv = np.unique(cle, axis=0, return_inverse=True); inv = inv.ravel(); nb = np.bincount(inv)
        x = (np.bincount(inv, x) / nb)[inv]
        e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); ok = (N[e[:, 0]] * N[e[:, 1]]).sum(1) > .985; e = e[ok]
        for _ in range(2):
            som = np.bincount(e[:, 0], x[e[:, 1]], len(x)) + np.bincount(e[:, 1], x[e[:, 0]], len(x)); q = np.bincount(e[:, 0], minlength=len(x)) + np.bincount(e[:, 1], minlength=len(x))
            x = np.where(q > 0, x * .5 + som / np.maximum(q, 1) * .5, x); x = (np.bincount(inv, x) / nb)[inv]
        return x
    code = lambda x: np.clip(np.sqrt(np.maximum(x, 0) / EMAX) * 255 + .5, 0, 255).astype(np.uint8)

    # ---------- Écriture ----------
    palette, noms, mats_ = [], {}, []

    def teinte(mat, c):
        d = MATIERES.get(mat, dict(col='#FFFFFF', m=0, r=.5)); cc = tuple(round(float(q), 4) for q in (srgb(d['col']) if c is None else c))
        k = (cc, d['m'], d['r'], d.get('e', 0))
        if k not in noms: noms[k] = len(palette); palette.append([*cc, d['m'], d['r'], d.get('e', 0)]); mats_.append(mat if c is None else '')
        return noms[k]
    groupes = {}
    verres = [(k, L) for k, L in m.lots.items() if k[3] == 'halo' or MATIERES.get(k[3], {}).get('verre')]
    for c, (o, plages, P, N, T) in ((c, obj[c]) for c in ids):
        F, O, Ld = lisser(ferme[c], P, N, T), lisser(ouvert[c], P, N, T), lisser(led[c], P, N, T)
        for cle, a, b in plages:
            L = m.lots[cle]; mat = cle[3]; im = mat.split(':')[1] if ':' in mat else None; genre = 'image' if im else 'plein'
            if im and 't' in mat.split(':')[0][3:]: genre = 'imaget'
            g = groupes.setdefault((cle[0], cle[1], cle[2], genre, im), dict(P=[], N=[], T=[], U=[], M=[], L=[], n=0))
            Cc = np.concatenate(L['C']); n = b - a
            if im: ids_m = np.full(n, teinte('blanc', (1, 1, 1)))
            else:
                ids_m = np.empty(n, int); u, inv = np.unique(np.round(Cc, 5), axis=0, return_inverse=True)
                t_ = np.array([teinte(mat, None if q[0] < 0 else q) for q in u]); ids_m = t_[inv.ravel()]
            g['P'].append(P[a:b]); g['N'].append(N[a:b]); g['T'].append(np.concatenate(L['T']) + g['n']); g['U'].append(np.concatenate(L['U'])); g['M'].append(ids_m)
            g['L'].append(np.c_[code(F[a:b]), code(O[a:b]), code(Ld[a:b])]); g['n'] += n
    for cle, L in verres:
        if garder and cle[0] not in garder: continue
        P = np.concatenate(L['P']) * .01; lueur = cle[3] == 'halo'; g = groupes.setdefault((cle[0], cle[1], cle[2], 'halo' if lueur else 'verre', None), dict(P=[], N=[], T=[], U=[], M=[], L=[], n=0)); n = len(P)
        g['P'].append(P); g['N'].append(np.concatenate(L['N'])); g['T'].append(np.concatenate(L['T']) + g['n']); g['U'].append(np.zeros((n, 2))); g['M'].append(np.full(n, teinte('led' if lueur else cle[3], None)))
        F = np.concatenate(L['U'])[:, 0]; g['L'].append(np.repeat(np.clip(F * 255 + .5, 0, 255).astype(np.uint8)[:, None], 3, 1) if lueur else np.full((n, 3), 200, np.uint8)); g['n'] += n
    # Images rangées dans une planche
    from PIL import Image
    imgs = {k[4] for k in groupes if k[4]}; place, planche_ = ranger({i: Image.open(m.images[i]).convert('RGBA') for i in imgs})
    entete = dict(v=2, palette=palette, lots=[], rotors={}, emax=EMAX)
    tampon = bytearray()

    def ecrit(x):
        """Différences entre valeurs voisines, rangées par plans d'octets : bien plus petit une fois compressé."""
        d = len(tampon)
        for col in (x.T if x.ndim > 1 else [x]):
            v_ = np.diff(col.astype(np.int64), prepend=0); o = x.dtype.itemsize
            for k in range(o): tampon.extend(((v_ >> (8 * k)) & 255).astype(np.uint8).tobytes())
        return d
    # Le modèle passe dans les unités de la scène du site
    f = lambda p: (p * K + dec)
    allp = np.concatenate([f(np.concatenate(g['P'])) for g in groupes.values()]); bmin, bmax = allp.min(0), allp.max(0); ech = float((bmax - bmin).max()) / 2; mil = (bmin + bmax) / 2
    entete['noms'] = mats_; entete['ech'] = ech; entete['mil'] = [round(float(q), 5) for q in mil]
    for (c, p, r, genre, im), g in groupes.items():
        P = f(np.concatenate(g['P'])); N = np.concatenate(g['N']); T = np.concatenate(g['T']); U = np.concatenate(g['U']); M_ = np.concatenate(g['M']); Lu = np.concatenate(g['L'])
        if r: P = P - f(m.rotors[r]['c'] * .01) + mil
        # Sommets identiques réunis, triangles nuls retirés
        q = np.clip(np.round((P - mil) / ech * 32767), -32767, 32767).astype(np.int16); nq = np.clip(np.round(N * 127), -127, 127).astype(np.int8)
        if im:
            x0, y0, w, h, W, H = place[im]; uv = np.c_[(x0 + .5 + U[:, 0] * (w - 1)) / W, 1 - (y0 + .5 + (1 - U[:, 1]) * (h - 1)) / H]; uq = np.clip(np.round(uv * 65535), 0, 65535).astype(np.uint16)
        else: uq = np.zeros((len(P), 2), np.uint16)
        tab = np.c_[q.astype(int), nq.astype(int), M_.astype(int), Lu.astype(int), uq.astype(int)]
        _, prem, inv = np.unique(tab, axis=0, return_index=True, return_inverse=True); T = inv.ravel()[T]; T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
        # Ordre des sommets selon leur première utilisation : meilleure compression et meilleur cache
        ordre = np.full(len(prem), -1); suite = []; plat = T.ravel()
        _, premier = np.unique(plat, return_index=True); suite = plat[np.sort(premier)]; ordre[suite] = np.arange(len(suite)); T = ordre[T]; prem = prem[suite]
        nv = len(prem); pos = q[prem]; mat_ = M_[prem].astype(np.uint8)
        nor = nq[prem]; lum = Lu[prem].astype(np.uint8)
        gros = nv > 65535; T = T.astype(np.uint32 if gros else np.uint16)
        d = dict(c=c, p=p, g=genre, n=nv, t=int(T.size), pos=ecrit(pos), mat=ecrit(mat_), nor=ecrit(nor), lum=ecrit(lum), idx=ecrit(T.ravel()), i32=int(gros))
        if r: d['r'] = r
        if im: d['uv'] = ecrit(uq[prem])
        entete['lots'].append(d)
    vus_r = {k[2] for k in groupes if k[2]}
    for r, q in m.rotors.items():
        if r not in vus_r: continue
        entete['rotors'][r] = dict(c=[round(float(x), 5) for x in f(q['c'] * .01)], a=[round(float(x), 5) for x in q['a']], v=round(float(q['v']), 3), couche=q['couche'])
    os.makedirs(SORTIE, exist_ok=True)
    if planche_:
        planche_.save(os.path.join(SORTIE, nom + '.webp'), quality=88, method=6, alpha_quality=90); entete['img'] = nom + '.webp'
    j = json.dumps(entete, separators=(',', ':')).encode(); j += b' ' * ((4 - len(j) % 4) % 4)
    brut = struct.pack('<4sI', b'HC3D', len(j)) + j + bytes(tampon)
    chemin = os.path.join(SORTIE, nom + '.bin'); open(chemin, 'wb').write(gzip.compress(brut, 9, mtime=0))
    ns = sum(l['n'] for l in entete['lots']); nt = sum(l['t'] for l in entete['lots']) // 3
    print('%s : %d lots, %d sommets, %d triangles, %d Ko (%d Ko bruts)%s, %.0f s' % (nom, len(entete['lots']), ns, nt, os.path.getsize(chemin) // 1024, len(brut) // 1024, ', image %d Ko' % (os.path.getsize(os.path.join(SORTIE, nom + '.webp')) // 1024) if planche_ else '', time.time() - t0), flush=True)
    return dict(ferme=ferme, ouvert=ouvert, led=led)


def ranger(ims, marge=4, maxi=2048):
    """Range les images dans une seule planche (étagères)."""
    from PIL import Image
    if not ims: return {}, None
    ordre = sorted(ims, key=lambda k: -ims[k].height); aire = sum((i.width + marge) * (i.height + marge) for i in ims.values())
    W = 256
    while W < maxi and (W * W < aire * 1.15 or W < max(i.width for i in ims.values()) + marge): W *= 2
    x = y = h = 0; pl = {}
    for k in ordre:
        i = ims[k]
        if x + i.width + marge > W: x = 0; y += h; h = 0
        pl[k] = (x, y, i.width, i.height); x += i.width + marge; h = max(h, i.height + marge)
    H = 64
    while H < y + h: H = H * 2 if H < 512 else H + 256
    pi = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for k, (x, y, w, h_) in pl.items(): pi.paste(ims[k], (x, y))
    return {k: (*q, W, H) for k, q in pl.items()}, pi
