/* ============================================================
   HelPConfig - Schémas interactifs de la documentation
   Moteur 3D léger (canvas 2D, sans bibliothèque) + modules
   interactifs : rotation à la souris, pièces cliquables.
   ============================================================ */

import './assets/doc-figures.css';

/* ---------- Géométrie ---------- */
// Chaque face est orientée : sa normale sortante est (p1 - p0) x (p2 - p0).
// Le moteur élimine les faces cachées (backface culling) et les éclaire côté extérieur.
class Builder {
    constructor() {
        this.faces = [];
        this.parts = [];
        this.cur = null;
        this.paths = [];
    }
    part(id, label, desc, anchor) {
        if (!this.parts.some(p => p.id === id)) {
            this.parts.push({ id, label, desc, anchor: anchor || null, num: this.parts.length + 1 });
        }
        this.cur = id;
        return this;
    }
    poly(pts, color, extra) {
        const face = { pts, color, part: this.cur };
        if (extra) Object.assign(face, extra);
        this.faces.push(face);
    }
    path(points, color, opts) {
        this.paths.push({ points, color, opts: opts || {} });
    }
}

function euler(rx, ry, rz) {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
    return p => {
        let x = p[0], y = p[1], z = p[2];
        let y1 = y * cx - z * sx, z1 = y * sx + z * cx; y = y1; z = z1;
        let x2 = x * cy + z * sy, z2 = -x * sy + z * cy; x = x2; z = z2;
        return [x * cz - y * sz, x * sz + y * cz, z];
    };
}

// Hexaèdre à partir de 8 sommets : bas (- -), (+ -), (+ +), (- +) puis haut.
function hexa(b, c, color, o) {
    const faces = [
        [0, 3, 2, 1], // arrière  (-z)
        [4, 5, 6, 7], // avant    (+z)
        [0, 1, 5, 4], // dessous  (-y)
        [3, 7, 6, 2], // dessus   (+y)
        [1, 2, 6, 5], // droite   (+x)
        [0, 4, 7, 3]  // gauche   (-x)
    ];
    const mod = o && o.faceColors;
    for (let i = 0; i < faces.length; i++) {
        b.poly(faces[i].map(k => c[k]), (mod && mod[i]) || color);
    }
}

function addBox(b, x, y, z, w, h, d, color, o) {
    o = o || {};
    const rot = euler(o.rx || 0, o.ry || 0, o.rz || 0);
    const hx = w / 2, hy = h / 2, hz = d / 2;
    const c = [
        [-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz],
        [-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]
    ].map(p => { const r = rot(p); return [r[0] + x, r[1] + y, r[2] + z]; });
    hexa(b, c, color, o);
}

function basis(axis) {
    if (axis === 'x') return [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
    if (axis === 'y') return [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
    return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
}

// Point du repère local (u, v, w) autour de (x, y, z)
function localPoint(x, y, z, u, v, w, a, bb, cc) {
    return [
        x + u[0] * a + v[0] * bb + w[0] * cc,
        y + u[1] * a + v[1] * bb + w[1] * cc,
        z + u[2] * a + v[2] * bb + w[2] * cc
    ];
}

// Boîte orientée dans un repère local (u, v, w, orthonormé direct)
function addLocalBox(b, x, y, z, u, v, w, a0, a1, b0, b1, c0, c1, color, o) {
    const p = (a, bb, cc) => localPoint(x, y, z, u, v, w, a, bb, cc);
    hexa(b, [
        p(a0, b0, c0), p(a1, b0, c0), p(a1, b1, c0), p(a0, b1, c0),
        p(a0, b0, c1), p(a1, b0, c1), p(a1, b1, c1), p(a0, b1, c1)
    ], color, o);
}

function alongAxis(x, y, z, axis, d) {
    if (axis === 'x') return [x + d, y, z];
    if (axis === 'y') return [x, y + d, z];
    return [x, y, z + d];
}

function addCyl(b, x, y, z, r, len, axis, color, o) {
    o = o || {};
    const n = o.n || 18;
    const [u, v, w] = basis(axis || 'z');
    const pt = (a, s) => [
        x + u[0] * Math.cos(a) * r + v[0] * Math.sin(a) * r + w[0] * s * len / 2,
        y + u[1] * Math.cos(a) * r + v[1] * Math.sin(a) * r + w[1] * s * len / 2,
        z + u[2] * Math.cos(a) * r + v[2] * Math.sin(a) * r + w[2] * s * len / 2
    ];
    const ringA = [], ringB = [];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; ringA.push(pt(a, -1)); ringB.push(pt(a, 1)); }
    b.poly(ringA.slice().reverse(), o.capColor || color);
    b.poly(ringB, o.capColor || color);
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        b.poly([ringA[i], ringA[j], ringB[j], ringB[i]], color);
    }
}

// Anneau (cadre de ventilateur, grille, joint…)
function addTube(b, x, y, z, rOut, rIn, len, axis, color, o) {
    o = o || {};
    const n = o.n || 22;
    const [u, v, w] = basis(axis || 'z');
    const pt = (a, r, s) => [
        x + u[0] * Math.cos(a) * r + v[0] * Math.sin(a) * r + w[0] * s * len / 2,
        y + u[1] * Math.cos(a) * r + v[1] * Math.sin(a) * r + w[1] * s * len / 2,
        z + u[2] * Math.cos(a) * r + v[2] * Math.sin(a) * r + w[2] * s * len / 2
    ];
    const oA = [], oB = [], iA = [], iB = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        oA.push(pt(a, rOut, -1)); oB.push(pt(a, rOut, 1));
        iA.push(pt(a, rIn, -1)); iB.push(pt(a, rIn, 1));
    }
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        b.poly([oA[i], iA[i], iA[j], oA[j]], color);
        b.poly([oB[i], oB[j], iB[j], iB[i]], color);
        b.poly([oA[i], oA[j], oB[j], oB[i]], o.outerColor || color);
        if (rIn > 0.001) b.poly([iA[i], iB[i], iB[j], iA[j]], o.innerColor || o.outerColor || color);
    }
}

// Ventilateur : cadre rond ou carré, moyeu et pales courbes inclinées.
function addFan(b, x, y, z, r, axis, o) {
    o = o || {};
    axis = axis || 'z';
    const frame = o.frame || '#1E293B';
    const blade = o.blade || '#3B82F6';
    const hub = o.hub || '#CBD5E1';
    const thick = o.thick || r * 0.34;
    const depth = o.depth == null ? r * 0.30 : o.depth;
    const nb = o.blades || 7;
    const dir = o.flip ? -1 : 1;
    const [u, v, w] = basis(axis);
    const pt = (a, rad, off) => localPoint(x, y, z, u, v, w, Math.cos(a) * rad, Math.sin(a) * rad, off * dir);
    if (o.square) {
        // Cadre carré (ventilateur de boîtier) : 4 barres, coins renforcés et vis
        const h = r * 1.06, bar = r * 0.16, t = thick / 2;
        addLocalBox(b, x, y, z, u, v, w, -h - bar, h + bar, h - bar, h + bar, -t, t, frame);
        addLocalBox(b, x, y, z, u, v, w, -h - bar, h + bar, -h - bar, -h + bar, -t, t, frame);
        addLocalBox(b, x, y, z, u, v, w, -h - bar, -h + bar, -h + bar, h - bar, -t, t, frame);
        addLocalBox(b, x, y, z, u, v, w, h - bar, h + bar, -h + bar, h - bar, -t, t, frame);
        for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
            const c = localPoint(x, y, z, u, v, w, sa * h, sb * h, dir * (t + 0.015));
            addCyl(b, c[0], c[1], c[2], bar * 0.46, 0.024, axis, o.screw || '#475569', { n: 8 });
        }
    } else {
        addTube(b, x, y, z, r, r * 0.84, thick, axis, frame, { n: 24, outerColor: o.ring || frame });
    }
    // Pales : 3 tronçons du moyeu au bord, inclinés (hélice).
    // Elles restent à l'intérieur du cadre (rayon et épaisseur) pour ne pas le traverser
    // ni provoquer de faces qui se croisent pendant la rotation.
    const hubR = r * 0.30, tipR = r * 0.82, sweep = 0.62, segs = 3;
    const bladeDepth = Math.min(depth, thick * 0.78);
    for (let i = 0; i < nb; i++) {
        const a0 = i / nb * Math.PI * 2 + 0.22;
        for (let k = 0; k < segs; k++) {
            const k0 = k / segs, k1 = (k + 1) / segs;
            const r0 = hubR + (tipR - hubR) * k0, r1 = hubR + (tipR - hubR) * k1;
            const c0 = a0 + sweep * Math.pow(k0, 1.15), c1 = a0 + sweep * Math.pow(k1, 1.15);
            const hw0 = 0.30 - 0.10 * k0, hw1 = 0.30 - 0.10 * k1;
            const o0 = -bladeDepth * 0.5 + bladeDepth * k0, o1 = -bladeDepth * 0.5 + bladeDepth * k1;
            b.poly([
                pt(c0 - hw0, r0, o0), pt(c0 + hw0, r0, o0),
                pt(c1 + hw1, r1, o1), pt(c1 - hw1, r1, o1)
            ], blade, { twoSided: true });
        }
    }
    // Moyeu et pastille centrale
    addCyl(b, x, y, z, hubR, thick * 1.10, axis, hub, { n: 16 });
    const capP = alongAxis(x, y, z, axis, dir * (thick * 0.56 + 0.006));
    addCyl(b, capP[0], capP[1], capP[2], r * 0.18, 0.018, axis, o.cap || '#3B82F6', { n: 14 });
    const capP2 = alongAxis(x, y, z, axis, dir * (thick * 0.56 + 0.02));
    addCyl(b, capP2[0], capP2[1], capP2[2], r * 0.08, 0.012, axis, o.cap2 || '#DBEAFE', { n: 10 });
}

// Ventilateur plat dessiné en décalques sur une face (coque de carte graphique, toit d'alimentation,
// radiateur, panneau arrière…). Toutes ses couches sont posées sur la même face hôte et découpées
// avec ses tuiles : aucun tri de profondeur ne peut masquer une pale ou un anneau.
function addFanDecal(b, x, y, z, r, axis, dir, o) {
    o = o || {};
    axis = axis || 'z';
    dir = dir || 1;
    const [u, v, w] = basis(axis);
    const lift0 = 0.0005, step = 0.00035;
    const emit = (localPts, color, layer) => {
        let a = 0;
        for (let i = 0; i < localPts.length; i++) {
            const p = localPts[i], q = localPts[(i + 1) % localPts.length];
            a += p[0] * q[1] - q[0] * p[1];
        }
        let pts = localPts;
        if ((dir > 0 && a < 0) || (dir < 0 && a > 0)) pts = localPts.slice().reverse();
        const off = dir * (lift0 + layer * step);
        b.poly(pts.map(p => [
            x + u[0] * p[0] + v[0] * p[1] + w[0] * off,
            y + u[1] * p[0] + v[1] * p[1] + w[1] * off,
            z + u[2] * p[0] + v[2] * p[1] + w[2] * off
        ]), color, { decal: true });
    };
    const circle = (rad, n, layer, color) => {
        const pts = [];
        for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push([Math.cos(a) * rad, Math.sin(a) * rad]); }
        emit(pts, color, layer);
    };
    const frame = o.frame || '#1E293B';
    const blade = o.blade || '#3B82F6';
    const hub = o.hub || '#CBD5E1';
    const nb = o.blades || 7;
    // Fond sombre du puits, puis pales, cadre, moyeu et capuchons (ordre des couches croissant).
    circle(r * 1.04, 24, 0, o.well || '#0B1220');
    const hubR = r * 0.30, tipR = r * 0.82, sweep = 0.62, segs = 3;
    for (let i = 0; i < nb; i++) {
        const a0 = i / nb * Math.PI * 2 + 0.22;
        for (let k = 0; k < segs; k++) {
            const k0 = k / segs, k1 = (k + 1) / segs;
            const r0 = hubR + (tipR - hubR) * k0, r1 = hubR + (tipR - hubR) * k1;
            const c0 = a0 + sweep * Math.pow(k0, 1.15), c1 = a0 + sweep * Math.pow(k1, 1.15);
            const hw0 = 0.30 - 0.10 * k0, hw1 = 0.30 - 0.10 * k1;
            emit([
                [Math.cos(c0 - hw0) * r0, Math.sin(c0 - hw0) * r0], [Math.cos(c0 + hw0) * r0, Math.sin(c0 + hw0) * r0],
                [Math.cos(c1 + hw1) * r1, Math.sin(c1 + hw1) * r1], [Math.cos(c1 - hw1) * r1, Math.sin(c1 - hw1) * r1]
            ], blade, 1);
        }
    }
    const h = r * 1.06, bar = r * 0.16;
    if (o.square) {
        const rect = (a0, a1, b0, b1) => emit([[a0, b0], [a1, b0], [a1, b1], [a0, b1]], frame, 2);
        rect(-h - bar, h + bar, h - bar, h + bar);
        rect(-h - bar, h + bar, -h - bar, -h + bar);
        rect(-h - bar, -h + bar, -h + bar, h - bar);
        rect(h - bar, h + bar, -h + bar, h - bar);
    } else {
        const ringColor = o.ring || frame, n = 24;
        for (let i = 0; i < n; i++) {
            const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
            emit([
                [Math.cos(a0) * r, Math.sin(a0) * r], [Math.cos(a0) * r * 0.84, Math.sin(a0) * r * 0.84],
                [Math.cos(a1) * r * 0.84, Math.sin(a1) * r * 0.84], [Math.cos(a1) * r, Math.sin(a1) * r]
            ], ringColor, 2);
        }
    }
    circle(r * 0.30, 18, 3, hub);
    circle(r * 0.18, 14, 4, o.cap || '#3B82F6');
    circle(r * 0.08, 10, 5, o.cap2 || '#DBEAFE');
    if (o.square) {
        for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
            const cx = sa * h, cy = sb * h, rad = bar * 0.46, pts = [];
            for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; pts.push([cx + Math.cos(a) * rad, cy + Math.sin(a) * rad]); }
            emit(pts, o.screw || '#475569', 2.5);
        }
    }
}

// Tuyau / câble cylindrique entre deux points
function addSeg(b, p1, p2, r, color, n) {
    n = n || 8;
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1], dz = p2[2] - p1[2];
    const len = Math.hypot(dx, dy, dz) || 0.0001;
    const w = [dx / len, dy / len, dz / len];
    const ref = Math.abs(w[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    let u = [ref[1] * w[2] - ref[2] * w[1], ref[2] * w[0] - ref[0] * w[2], ref[0] * w[1] - ref[1] * w[0]];
    const ul = Math.hypot(u[0], u[1], u[2]) || 1;
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    const ring = p => {
        const arr = [];
        for (let i = 0; i < n; i++) {
            const a = i / n * Math.PI * 2;
            const c = Math.cos(a) * r, si = Math.sin(a) * r;
            arr.push([p[0] + u[0] * c + v[0] * si, p[1] + u[1] * c + v[1] * si, p[2] + u[2] * c + v[2] * si]);
        }
        return arr;
    };
    const ra = ring(p1), rb = ring(p2);
    b.poly(ra.slice().reverse(), color);
    b.poly(rb, color);
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        b.poly([ra[i], ra[j], rb[j], rb[i]], color);
    }
}

// Rectangle décoratif posé sur une face tournée vers +z (étiquette, piste, voyant…)
function decalZ(b, x, y, z, w, h, color) {
    b.poly([
        [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z],
        [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]
    ], color, { decal: true });
}

// Grille de petits plots (contacts, broches) sur une face tournée vers +z
function pinGridZ(b, cx, cy, z, cols, rows, pitch, size, color) {
    const x0 = cx - (cols - 1) * pitch / 2, y0 = cy - (rows - 1) * pitch / 2;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        decalZ(b, x0 + i * pitch, y0 + j * pitch, z, size, size, color);
    }
}

// Grille de fentes / trous sur une face tournée vers -x (ventilation, I/O)
function pinGridXNeg(b, x, cy, cz, rows, cols, pitchY, pitchZ, sizeY, sizeZ, color) {
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
        const y = cy + (i - (rows - 1) / 2) * pitchY;
        const z = cz + (j - (cols - 1) / 2) * pitchZ;
        b.poly([
            [x, y - sizeY / 2, z - sizeZ / 2], [x, y - sizeY / 2, z + sizeZ / 2],
            [x, y + sizeY / 2, z + sizeZ / 2], [x, y + sizeY / 2, z - sizeZ / 2]
        ], color);
    }
}


/* ---------- Couleurs et rendu ---------- */
const LIGHT = (() => {
    const l = [-0.42, 0.62, 0.66];
    const n = Math.hypot(l[0], l[1], l[2]);
    return [l[0] / n, l[1] / n, l[2] / n];
})();

const BG_RGB = [248, 250, 252];
const DIM_RGB = [203, 213, 225];
const LIGHT2 = (() => {
    const l = [0.68, -0.18, 0.71];
    const n = Math.hypot(l[0], l[1], l[2]);
    return [l[0] / n, l[1] / n, l[2] / n];
})();
const colorCache = new Map();
function baseRgb(hex) {
    let c = colorCache.get(hex);
    if (c) return c;
    const v = hex.replace('#', '');
    const n = parseInt(v.length === 3 ? v.replace(/(.)/g, '$1$1') : v, 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    colorCache.set(hex, c);
    return c;
}
// f : facteur de lumiere ; fog : brume de profondeur (0..1) ; dim : attenuation hors selection (0..1)
function shade(hex, f, fog, dim) {
    fog = fog || 0; dim = dim || 0;
    const key = hex + '|' + f.toFixed(2) + '|' + fog.toFixed(2) + '|' + dim.toFixed(2);
    let c = colorCache.get(key);
    if (c) return c;
    const b = baseRgb(hex);
    const out = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
        let v = Math.min(255, b[i] * f);
        v += (DIM_RGB[i] - v) * dim;
        v += (BG_RGB[i] - v) * fog;
        out[i] = Math.round(v);
    }
    c = 'rgb(' + out[0] + ',' + out[1] + ',' + out[2] + ')';
    if (colorCache.size < 8000) colorCache.set(key, c);
    return c;
}

function computeBounds(faces) {
    let minX = 1e9, minY = 1e9, minZ = 1e9, maxX = -1e9, maxY = -1e9, maxZ = -1e9;
    for (const f of faces) for (const p of f.pts) {
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
        if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
    }
    const c = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
    let r = 0;
    for (const f of faces) for (const p of f.pts) {
        r = Math.max(r, Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]));
    }
    return { center: c, radius: r || 1, min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

// Prépare les faces : normale sortante (p1 - p0) x (p2 - p0), subdivision des grandes faces
// (pour un tri du peintre fiable) et rattachement des décalques aux tuiles qui les portent :
// chaque décalque (étiquette, port, broche, piste) est dessiné juste après sa tuile hôte.
const FIG_TILE = 0.55;
// Chevauchement de deux polygones coplanaires (projection 2D + test des axes séparateurs).
// Fonctionne aussi pour les faces non rectangulaires (disques des capuchons, par exemple).
function polyOverlap2D(aPts, bPts, n) {
    const up = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    let ux = n[1] * up[2] - n[2] * up[1], uy = n[2] * up[0] - n[0] * up[2], uz = n[0] * up[1] - n[1] * up[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const vx = n[1] * uz - n[2] * uy, vy = n[2] * ux - n[0] * uz, vz = n[0] * uy - n[1] * ux;
    const a = aPts.map(p => [p[0] * ux + p[1] * uy + p[2] * uz, p[0] * vx + p[1] * vy + p[2] * vz]);
    const b = bPts.map(p => [p[0] * ux + p[1] * uy + p[2] * uz, p[0] * vx + p[1] * vy + p[2] * vz]);
    const tol = 0.004;
    for (const poly of [a, b]) {
        for (let i = 0; i < poly.length; i++) {
            const p0 = poly[i], p1 = poly[(i + 1) % poly.length];
            let ax = -(p1[1] - p0[1]), ay = p1[0] - p0[0];
            const l = Math.hypot(ax, ay);
            if (l < 1e-9) continue;
            ax /= l; ay /= l;
            let amin = 1e9, amax = -1e9, bmin = 1e9, bmax = -1e9;
            for (const p of a) { const d = p[0] * ax + p[1] * ay; if (d < amin) amin = d; if (d > amax) amax = d; }
            for (const p of b) { const d = p[0] * ax + p[1] * ay; if (d < bmin) bmin = d; if (d > bmax) bmax = d; }
            if (amax < bmin - tol || bmax < amin - tol) return false;
        }
    }
    return true;
}
// Découpe un polygone coplanaire par une face convexe (quadrillage des grandes faces) :
// chaque morceau de décalque reste ainsi posé sur sa tuile et ne déborde pas sur les autres.
function clipPolyToConvex(subject, host, n) {
    let out = subject;
    for (let i = 0; i < host.length && out.length; i++) {
        const a = host[i], b = host[(i + 1) % host.length];
        const ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2];
        const side = p => {
            const rx = p[0] - a[0], ry = p[1] - a[1], rz = p[2] - a[2];
            const cx = ey * rz - ez * ry, cy = ez * rx - ex * rz, cz = ex * ry - ey * rx;
            return cx * n[0] + cy * n[1] + cz * n[2];
        };
        const inp = out;
        out = [];
        for (let j = 0; j < inp.length; j++) {
            const p = inp[j], q = inp[(j + 1) % inp.length];
            const sp = side(p), sq = side(q);
            const inP = sp >= -1e-7, inQ = sq >= -1e-7;
            if (inP) out.push(p);
            if (inP !== inQ && Math.abs(sp - sq) > 1e-12) {
                const t = sp / (sp - sq);
                out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
            }
        }
    }
    return out;
}
function prepareFaces(b) {
    const decals = [];
    const faces = [];
    for (const f of b.faces) {
        const a = f.pts[0], p = f.pts[1], c = f.pts[2];
        const ux = p[0] - a[0], uy = p[1] - a[1], uz = p[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const nl = Math.hypot(nx, ny, nz) || 1;
        f.normal = [nx / nl, ny / nl, nz / nl];
        if (f.decal) { decals.push(f); continue; }
        let done = false;
        if (f.pts.length === 4) {
            const e1 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
            const q = f.pts[3];
            const e2 = [q[0] - a[0], q[1] - a[1], q[2] - a[2]];
            const l1 = Math.hypot(e1[0], e1[1], e1[2]), l2 = Math.hypot(e2[0], e2[1], e2[2]);
            const dot = e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2];
            if (l1 > 0.001 && l2 > 0.001 && Math.abs(dot) < 0.005 * l1 * l2 && (l1 > FIG_TILE || l2 > FIG_TILE)) {
                const n1 = Math.max(1, Math.ceil(l1 / FIG_TILE)), n2 = Math.max(1, Math.ceil(l2 / FIG_TILE));
                for (let i = 0; i < n1; i++) for (let j = 0; j < n2; j++) {
                    const pt = (ii, jj) => {
                        const u = ii / n1, v = jj / n2;
                        return [a[0] + e1[0] * u + e2[0] * v, a[1] + e1[1] * u + e2[1] * v, a[2] + e1[2] * u + e2[2] * v];
                    };
                    const tf = { pts: [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)], color: f.color, part: f.part, normal: f.normal, tiles: true };
                    if (f.twoSided) tf.twoSided = true;
                    faces.push(tf);
                }
                done = true;
            }
        }
        if (!done) faces.push(f);
    }
    for (const f of decals) {
        const n = f.normal;
        let cx = 0, cy = 0, cz = 0;
        for (const p of f.pts) { cx += p[0]; cy += p[1]; cz += p[2]; }
        cx /= f.pts.length; cy /= f.pts.length; cz /= f.pts.length;
        let minD = 0.041;
        const cand = [];
        // On examine d'abord les faces réellement recouvertes par le décalque : une face
        // proche mais située ailleurs (autre bord de la pièce) ne doit pas bloquer le support.
        for (const h of faces) {
            const hn = h.normal;
            if (hn[0] * n[0] + hn[1] * n[1] + hn[2] * n[2] < 0.985) continue;
            const o = h.pts[0];
            const d = (cx - o[0]) * hn[0] + (cy - o[1]) * hn[1] + (cz - o[2]) * hn[2];
            if (d < -0.0002 || d > 0.04) continue;
            if (!polyOverlap2D(f.pts, h.pts, n)) continue;
            const lift = Math.max(0, d);
            if (lift < minD) { minD = lift; cand.length = 0; cand.push({ h, lift }); }
            else if (lift <= minD + 0.0012) cand.push({ h, lift });
        }
        if (cand.length) {
            let attached = false;
            for (const c of cand) {
                const h = c.h;
                const poly = h.pts.length === 4 ? clipPolyToConvex(f.pts, h.pts, f.normal) : f.pts;
                if (poly.length < 3) continue;
                if (!h.decals) h.decals = [];
                h.decals.push({ pts: poly, color: f.color, part: f.part, normal: f.normal, decal: true, _lift: c.lift });
                attached = true;
            }
            if (!attached) faces.push(f);
        } else faces.push(f);
    }
    // Ordre de dessin des décalques d'une même face : du plus près du support au plus éloigné
    // (les détails posés sur une bande se dessinent après elle, sans clignoter).
    for (const h of faces) if (h.decals && h.decals.length > 1) h.decals.sort((p, q) => (p._lift || 0) - (q._lift || 0));
    b.faces = faces;
}

function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
        if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
}

function makeFigureState(el, sceneName) {
    const scene = SCENES[sceneName];
    if (!scene) return null;
    const stage = document.createElement('div');
    stage.className = 'fig3d-stage';
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', scene.aria || ('Schéma 3D interactif : ' + sceneName));
    canvas.title = 'Glisse : tourner · Maj + glisser (ou clic droit) : déplacer · Flèches : tourner · + / − : zoomer · Molette : zoomer · Double-clic : réinitialiser';
    stage.appendChild(canvas);
    const tools = document.createElement('div');
    tools.className = 'fig3d-tools';
    stage.appendChild(tools);
    const hint = document.createElement('div');
    hint.className = 'fig3d-hint';
    hint.textContent = 'Glisse pour tourner · clique une pièce · Maj + glisser : déplacer';
    stage.appendChild(hint);
    const side = document.createElement('aside');
    side.className = 'fig3d-side';
    const chips = document.createElement('div');
    chips.className = 'fig3d-chips';
    side.appendChild(chips);
    const info = document.createElement('div');
    info.className = 'fig3d-info';
    side.appendChild(info);
    if (scene.extra) {
        const extra = document.createElement('div');
        extra.className = 'fig3d-extra';
        extra.innerHTML = scene.extra;
        side.appendChild(extra);
    }
    el.appendChild(stage);
    el.appendChild(side);

    const state = {
        el, scene, stage, canvas, tools, side, chips, info, hint,
        mode: scene.defaultMode || (scene.toggle ? scene.toggle.a : null),
        b: null, bounds: null, parts: [],
        yaw: scene.yaw || -0.55, pitch: scene.pitch || 0.3, zoom: scene.zoom || 1,
        auto: !!scene.autoRotate, speed: scene.speed || 0.12,
        selected: null, hover: null,
        dragging: false, moved: false, lastX: 0, lastY: 0,
        spinYaw: 0, spinPitch: 0, lastMoveT: 0,
        panX: 0, panY: 0, panning: false,
        dirty: true, visible: false, raf: 0, w: 0, h: 0, dpr: 1,
        renderList: [],
        pins: [],
        toggleBtn: null,
        hintDismissed: false
    };

    const buildScene = () => {
        const built = scene.build(state.mode);
        prepareFaces(built.b);
        state.b = built.b;
        state.parts = built.b.parts;
        state.paths = built.b.paths || [];
        state.bounds = computeBounds(built.b.faces);
        if (state.selected && !state.parts.some(p => p.id === state.selected)) state.selected = null;
        // centres auto des pièces
        for (const part of state.parts) {
            if (!part.anchor) {
                let sx = 0, sy = 0, sz = 0, n = 0;
                for (const f of built.b.faces) if (f.part === part.id) for (const p of f.pts) { sx += p[0]; sy += p[1]; sz += p[2]; n++; }
                part.anchor = n ? [sx / n, sy / n, sz / n] : state.bounds.center.slice();
            }
        }
    };
    buildScene();

    const refreshChips = () => {
        chips.innerHTML = '';
        for (const part of state.parts) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fig3d-chip' + (state.selected === part.id ? ' active' : '');
            btn.dataset.part = part.id;
            btn.innerHTML = '<span class="fig3d-num">' + part.num + '</span>' + part.label;
            btn.addEventListener('click', () => selectPart(state.selected === part.id ? null : part.id));
            btn.addEventListener('pointerenter', () => setHover(part.id));
            btn.addEventListener('pointerleave', () => { if (state.hover === part.id) setHover(null); });
            chips.appendChild(btn);
        }
        if (state.hover) {
            const hb = [...chips.children].find(x => x.dataset.part === state.hover);
            if (hb) hb.classList.add('hover');
        }
    };
    const refreshInfo = () => {
        // la pièce survolée s'affiche aussi, avec une étiquette "survol", tant que rien n'est sélectionné
        const part = state.parts.find(p => p.id === (state.selected || state.hover));
        if (part) {
            const tag = !state.selected ? '<span class="fig3d-hover-tag">survol</span>' : '';
            info.innerHTML = '<p class="fig3d-info-title"><span class="fig3d-num">' + part.num + '</span>' + part.label + tag + '</p><p class="fig3d-info-desc">' + part.desc + '</p>';
            return;
        }
        info.innerHTML = '<p class="fig3d-info-title">' + scene.title + '</p><p class="fig3d-info-desc">' + scene.help + '</p>';
    };
    const setHover = id => {
        if (state.hover === id) return;
        state.hover = id;
        for (const btn of chips.children) btn.classList.toggle('hover', btn.dataset.part === id);
        refreshInfo();
        state.dirty = true;
        schedule(state);
    };
    const dismissHint = () => {
        if (state.hintDismissed) return;
        state.hintDismissed = true;
        hint.classList.add('hide');
    };
    const selectPart = id => {
        dismissHint();
        state.selected = id;
        state.dirty = true;
        refreshChips();
        refreshInfo();
    };
    state.selectPart = selectPart;

    const clampPan = () => {
        const mx = state.w * 0.45, my = state.h * 0.45;
        state.panX = Math.max(-mx, Math.min(mx, state.panX));
        state.panY = Math.max(-my, Math.min(my, state.panY));
    };
    const setZoom = z => {
        const nz = Math.max(0.62, Math.min(1.8, z));
        const f = nz / state.zoom;
        state.zoom = nz;
        state.panX *= f; state.panY *= f;
        clampPan();
        state.dirty = true;
        schedule(state);
    };

    const makeButton = (label, title, fn) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fig3d-btn';
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.textContent = label;
        btn.addEventListener('pointerdown', e => e.stopPropagation());
        btn.addEventListener('click', e => { e.stopPropagation(); fn(btn); });
        tools.appendChild(btn);
        return btn;
    };
    const rotBtn = makeButton('⟳', 'Rotation automatique', btn => {
        state.auto = !state.auto;
        btn.classList.toggle('active', state.auto);
        state.dirty = true;
        state.lastTs = 0;
        schedule(state);
    });
    rotBtn.classList.toggle('active', state.auto);
    makeButton('⟲', 'Réinitialiser la vue', () => {
        state.yaw = scene.yaw || -0.55; state.pitch = scene.pitch || 0.3; state.zoom = scene.zoom || 1;
        state.panX = 0; state.panY = 0;
        state.spinYaw = 0; state.spinPitch = 0;
        state.dirty = true;
        schedule(state);
    });
    makeButton('+', 'Zoom avant', () => setZoom(state.zoom * 1.15));
    makeButton('−', 'Zoom arrière', () => setZoom(state.zoom / 1.15));
    const fullBtn = makeButton('⤢', 'Agrandir le schéma', btn => setFull(!state.el.classList.contains('fig3d-full')));
    fullBtn.classList.add('wide');
    function setFull(on) {
        if (on === state.el.classList.contains('fig3d-full')) return;
        // Un autre schéma peut déjà être ouvert : on le referme d'abord.
        const other = document.querySelector('.fig3d-full');
        if (on && other && other !== state.el) {
            const otherBtn = other.querySelector('.fig3d-btn[aria-label="Réduire le schéma"]');
            if (otherBtn) otherBtn.click();
        }
        if (on) {
            // Déplacer le schéma dans <body> : un ancêtre transformé (animation de section,
            // apparition au défilement) piège sinon position: fixed dans son cadre.
            state.savedScroll = window.scrollY || document.documentElement.scrollTop || 0;
            state.placeholder = document.createComment('fig3d');
            if (state.el.parentNode) state.el.parentNode.insertBefore(state.placeholder, state.el);
            document.body.appendChild(state.el);
        } else {
            const ph = state.placeholder;
            if (ph && ph.parentNode) ph.parentNode.insertBefore(state.el, ph);
            if (ph && ph.parentNode) ph.parentNode.removeChild(ph);
            state.placeholder = null;
        }
        state.el.classList.toggle('fig3d-full', on);
        document.body.classList.toggle('fig3d-lock', on);
        document.documentElement.classList.toggle('fig3d-lock', on);
        fullBtn.textContent = on ? '⤡ Réduire' : '⤢';
        fullBtn.title = on ? 'Réduire le schéma' : 'Agrandir le schéma';
        fullBtn.setAttribute('aria-label', fullBtn.title);
        if (on) { state.panX = 0; state.panY = 0; }
        state.visible = true;
        state.dirty = true;
        state.lastTs = 0;
        requestAnimationFrame(() => {
            resize();
            if (on) frameFocus();
            else if (state.savedScroll !== undefined) window.scrollTo(0, state.savedScroll);
            state.dirty = true;
            schedule(state);
        });
    }
    const frameFocus = () => {
        // Garder le clavier utile dans le plein écran (flèches, +/-, Échap).
        canvas.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !e.defaultPrevented && state.el.classList.contains('fig3d-full')) setFull(false);
    });
    if (scene.toggle) {
        const t = scene.toggle;
        const states = Array.isArray(t.states) ? t.states : [
            { mode: t.a, label: t.initial },
            { mode: t.b, label: t.alt }
        ];
        const initialLabel = (states.find(s => s.mode === state.mode) || states[0]).label;
        state.toggleBtn = makeButton(initialLabel, t.title, btn => {
            const idx = states.findIndex(s => s.mode === state.mode);
            const next = states[(idx + 1) % states.length];
            state.mode = next.mode;
            btn.textContent = next.label;
            buildScene();
            state.dirty = true;
            refreshChips();
            refreshInfo();
            schedule(state);
        });
        state.toggleBtn.classList.add('wide');
    }

    const resize = () => {
        // mesurer le canvas lui-même : sur mobile la barre d'outils est sous le canvas, dans le même cadre
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        state.dpr = Math.min(2, window.devicePixelRatio || 1);
        state.w = rect.width; state.h = rect.height;
        state.canvas.width = Math.round(rect.width * state.dpr);
        state.canvas.height = Math.round(rect.height * state.dpr);
        state.dirty = true;
        // un redimensionnement efface le canvas : redessiner tout de suite (pas de cadre blanc)
        if (state.draw && state.visible) {
            state.draw();
            state.dirty = false;
        }
        if (state.schedule) state.schedule(state);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    resize();

    const project = (p, view) => {
        const x = p[0] - state.bounds.center[0], y = p[1] - state.bounds.center[1], z = p[2] - state.bounds.center[2];
        const cy = view.cy, sy = view.sy, cp = view.cp, sp = view.sp;
        const x1 = x * cy + z * sy;
        const z1 = -x * sy + z * cy;
        const y2 = y * cp - z1 * sp;
        const z2 = y * sp + z1 * cp;
        const depth = view.dist - z2;
        if (depth < 0.15) return null;
        return [view.cx + (x1 / depth) * view.F, view.cy2 - (y2 / depth) * view.F, depth, x1, y2, z2];
    };

    const draw = () => {
        const ctx = state.canvas.getContext('2d');
        if (!ctx || !state.w || !state.h) return;
        const W = state.w, H = state.h, dpr = state.dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        // fond
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, W, H);

        const view = {
            cy: Math.cos(state.yaw), sy: Math.sin(state.yaw),
            cp: Math.cos(state.pitch), sp: Math.sin(state.pitch),
            dist: state.bounds.radius * 2.05 / state.zoom,
            F: Math.min(W, H) * 1.12 * state.zoom,
            cx: W / 2 + state.panX, cy2: H / 2 + state.panY
        };

        // sol quadrille + ombre portee : donnent le volume et la profondeur
        {
            const bd = state.bounds;
            const gy = bd.min[1];
            const cx0 = bd.center[0], cz0 = bd.center[2];
            const half = bd.radius * 1.18;
            const steps = 10, step = (half * 2) / steps;
            ctx.strokeStyle = '#E2E8F0';
            ctx.lineWidth = 1;
            for (let i = 0; i <= steps; i++) {
                const u = cx0 - half + i * step, w = cz0 - half + i * step;
                const segs = [
                    [[u, gy, cz0 - half], [u, gy, cz0 + half]],
                    [[cx0 - half, gy, w], [cx0 + half, gy, w]]
                ];
                for (const sg of segs) {
                    const q1 = project(sg[0], view), q2 = project(sg[1], view);
                    if (!q1 || !q2) continue;
                    ctx.beginPath();
                    ctx.moveTo(q1[0], q1[1]);
                    ctx.lineTo(q2[0], q2[1]);
                    ctx.stroke();
                }
            }
            if (view.sp > 0.04) {
                const rx = Math.max(0.2, (bd.max[0] - bd.min[0]) / 2 * 0.88);
                const rz = Math.max(0.2, (bd.max[2] - bd.min[2]) / 2 * 0.88);
                ctx.beginPath();
                let started = false, valid = true;
                for (let i = 0; i < 28; i++) {
                    const a = i / 28 * Math.PI * 2;
                    const q = project([cx0 + Math.cos(a) * rx, gy, cz0 + Math.sin(a) * rz], view);
                    if (!q) { valid = false; break; }
                    if (!started) { ctx.moveTo(q[0], q[1]); started = true; } else ctx.lineTo(q[0], q[1]);
                }
                if (valid && started) {
                    ctx.closePath();
                    ctx.fillStyle = 'rgba(15,23,42,0.07)';
                    ctx.fill();
                }
            }
        }
        // normales en espace vue : rotation caméra appliquée aux points monde
        const normView = n => {
            const cy = view.cy, sy = view.sy, cp = view.cp, sp = view.sp;
            const x1 = n[0] * cy + n[2] * sy;
            const z1 = -n[0] * sy + n[2] * cy;
            return [x1, n[1] * cp - z1 * sp, n[1] * sp + z1 * cp];
        };

        const list = [];
        const rr = state.bounds.radius;
        // Espace vue + découpe contre le plan proche : une face qui passe derrière la caméra
        // (zoom fort, rotation) est coupée proprement au lieu de disparaître d'un coup.
        const bc = state.bounds.center;
        const NEAR = 0.2;
        const toView = p => {
            const x = p[0] - bc[0], y = p[1] - bc[1], z = p[2] - bc[2];
            const x1 = x * view.cy + z * view.sy;
            const z1 = -x * view.sy + z * view.cy;
            return [x1, y * view.cp - z1 * view.sp, y * view.sp + z1 * view.cp];
        };
        // tri du peintre : profondeur moyenne (les grandes faces sont subdivisées en tuiles)
        const addFace = (face, key) => {
            // faces cachées : la normale doit pointer vers la caméra (sauf faces double face)
            const n0 = face.normal;
            if (!n0) return undefined;
            let nv = normView(n0);
            if (nv[2] <= 0.0005) {
                if (!face.twoSided) return undefined;
                nv = [-nv[0], -nv[1], -nv[2]];
            }
            // Découpe du polygone contre le plan proche, en espace vue (z2 <= dist - NEAR).
            const vp = face.pts.map(toView);
            const lim = view.dist - NEAR;
            const clipped = [];
            for (let i = 0; i < vp.length; i++) {
                const a = vp[i], b = vp[(i + 1) % vp.length];
                const da = lim - a[2], db = lim - b[2];
                if (da >= 0) clipped.push(a);
                if ((da >= 0) !== (db >= 0) && Math.abs(da - db) > 1e-9) {
                    const t = da / (da - db);
                    clipped.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
                }
            }
            if (clipped.length < 3) return undefined;
            const proj = [];
            let avg = 0;
            for (const v of clipped) {
                const depth = view.dist - v[2];
                if (depth < NEAR * 0.98) continue;
                proj.push([view.cx + (v[0] / depth) * view.F, view.cy2 - (v[1] / depth) * view.F, depth]);
                avg += depth;
            }
            if (proj.length < 3) return undefined;
            avg /= proj.length;
            const d1 = Math.max(0, nv[0] * LIGHT[0] + nv[1] * LIGHT[1] + nv[2] * LIGHT[2]);
            const d2 = Math.max(0, nv[0] * LIGHT2[0] + nv[1] * LIGHT2[1] + nv[2] * LIGHT2[2]);
            const lit = 0.52 + 0.36 * d1 + 0.14 * d2 + 0.07 * Math.max(0, nv[2]);
            // brume de profondeur : les faces lointaines se rapprochent du fond
            const fog = Math.max(0, Math.min(1, (avg - (view.dist - rr)) / (2 * rr) - 0.3)) * 0.34;
            const depth = key === undefined ? avg : key;
            list.push({ face, proj: proj.map(q => [q[0], q[1]]), depth, lit, fog });
            return avg;
        };
        for (const face of state.b.faces) {
            if (face.attached) continue;
            const hd = addFace(face, undefined);
            if (hd === undefined || !face.decals) continue;
            for (let k = 0; k < face.decals.length; k++) addFace(face.decals[k], hd - 0.0006 - k * 0.00012);
        }
        list.sort((p, q) => q.depth - p.depth);
        state.renderList = list;

        const sel = state.selected, hov = state.hover;
        for (const item of list) {
            const f = item.face;
            ctx.beginPath();
            ctx.moveTo(item.proj[0][0], item.proj[0][1]);
            for (let i = 1; i < item.proj.length; i++) ctx.lineTo(item.proj[i][0], item.proj[i][1]);
            ctx.closePath();
            let factor = item.lit;
            let dim = 0;
            if (sel) {
                // mode focus : la piece choisie reste nette, le reste s'efface
                if (f.part === sel) factor = Math.min(1.22, factor + 0.14);
                else if (f.part === hov) { dim = 0.28; factor = Math.min(1.15, factor + 0.06); }
                else dim = 0.62;
            } else if (f.part === hov) {
                factor = Math.min(1.2, factor + 0.1);
            }
            const fillCol = shade(f.color, factor, item.fog, dim);
            ctx.fillStyle = fillCol;
            ctx.fill();
            if (f.tiles || f.decal) {
                // tuiles et décalques : contour de la couleur du fond (surface nette, sans quadrillage)
                ctx.lineWidth = 0.8;
                ctx.strokeStyle = fillCol;
            } else {
                ctx.strokeStyle = f.part === sel ? 'rgba(37,99,235,0.9)'
                    : (f.part === hov ? 'rgba(255,255,255,0.8)' : shade(f.color, factor * 0.66, item.fog, dim));
                ctx.lineWidth = f.part === sel ? 1.3 : (f.part === hov ? 1 : 0.7);
            }
            ctx.stroke();
        }

        // Particules d'air (scène flux)
        if (scene.animate && state.paths.length) {
            const t = state.time || 0;
            drawFlow(ctx, state, view, project, t);
        }

        // Pastilles numérotées : écartées les unes des autres pour rester lisibles
        state.pins = [];
        const rawPins = [];
        for (const part of state.parts) {
            const q = project(part.anchor, view);
            if (!q) continue;
            if (q[0] < 10 || q[1] < 10 || q[0] > W - 10 || q[1] > H - 10) continue;
            rawPins.push({ part, ax: q[0], ay: q[1], x: q[0], y: q[1] });
        }
        const pinR = Math.max(10, Math.min(14, Math.min(W, H) * 0.014));
        const minGap = pinR * 2.5;
        for (let it = 0; it < 14; it++) {
            let movedPin = false;
            for (let i = 0; i < rawPins.length; i++) {
                for (let j = i + 1; j < rawPins.length; j++) {
                    const a = rawPins[i], b = rawPins[j];
                    let dx = b.x - a.x, dy = b.y - a.y;
                    let d = Math.hypot(dx, dy);
                    if (d >= minGap) continue;
                    if (d < 0.01) { dx = j - i; dy = -1; d = Math.hypot(dx, dy); }
                    const push = (minGap - d) / 2 + 1.5;
                    const ux = dx / d, uy = dy / d;
                    a.x -= ux * push; a.y -= uy * push;
                    b.x += ux * push; b.y += uy * push;
                    // rappel léger vers le point d'ancrage
                    a.x += (a.ax - a.x) * 0.12; a.y += (a.ay - a.y) * 0.12;
                    b.x += (b.ax - b.x) * 0.12; b.y += (b.ay - b.y) * 0.12;
                    movedPin = true;
                }
            }
            for (const p of rawPins) {
                p.x = Math.max(14, Math.min(W - 14, p.x));
                p.y = Math.max(14, Math.min(H - 14, p.y));
            }
            if (!movedPin) break;
        }
        // La pièce survolée ou choisie passe au-dessus des autres pastilles.
        rawPins.sort((a, b) => {
            const sa = a.part.id === state.selected ? 2 : (a.part.id === state.hover ? 1 : 0);
            const sb = b.part.id === state.selected ? 2 : (b.part.id === state.hover ? 1 : 0);
            return sa - sb;
        });
        for (const p of rawPins) {
            const part = p.part;
            state.pins.push({ part, x: p.x, y: p.y });
            const active = part.id === state.selected || part.id === state.hover;
            ctx.globalAlpha = sel && !active ? 0.38 : 1;
            // trait de rappel quand la pastille a été décalée de sa pièce
            if (Math.hypot(p.x - p.ax, p.y - p.ay) > 4) {
                ctx.beginPath();
                ctx.moveTo(p.ax, p.ay);
                ctx.lineTo(p.x, p.y);
                ctx.strokeStyle = 'rgba(37,99,235,0.55)';
                ctx.lineWidth = 1.4;
                ctx.stroke();
                ctx.beginPath();
                ctx.arc(p.ax, p.ay, 2.4, 0, Math.PI * 2);
                ctx.fillStyle = '#2563EB';
                ctx.fill();
            }
            ctx.beginPath();
            ctx.arc(p.x, p.y, pinR + (active ? 1 : 0), 0, Math.PI * 2);
            ctx.fillStyle = part.id === state.selected ? '#2563EB' : (active ? '#1D4ED8' : 'rgba(255,255,255,0.96)');
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = part.id === state.selected ? '#1E3A8A' : '#2563EB';
            ctx.stroke();
            ctx.fillStyle = active ? '#FFFFFF' : '#1D4ED8';
            ctx.font = '700 ' + (pinR > 11 ? 12 : 11) + 'px \"Segoe UI\", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(part.num), p.x, p.y + 0.5);
            ctx.globalAlpha = 1;
        }
        // badge nom au survol
        if (state.hover) {
            const pin = state.pins.find(p => p.part.id === state.hover);
            if (pin) {
                const part = pin.part;
                const label = part.label;
                ctx.font = '600 12px \"Segoe UI\", system-ui, sans-serif';
                const tw = ctx.measureText(label).width + 16;
                let bx = pin.x + 14, by = pin.y - 30;
                if (bx + tw > W - 6) bx = pin.x - tw - 14;
                if (by < 6) by = pin.y + 14;
                ctx.fillStyle = 'rgba(15,23,42,0.92)';
                roundRect(ctx, bx, by, tw, 24, 6);
                ctx.fill();
                ctx.fillStyle = '#FFFFFF';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(label, bx + 8, by + 12.5);
                ctx.textAlign = 'center';
            }
        }
    };
    state.draw = draw;

    const hitTest = (mx, my) => {
        for (let i = state.renderList.length - 1; i >= 0; i--) {
            const item = state.renderList[i];
            if (item.face.part && pointInPoly(mx, my, item.proj)) return item.face.part;
        }
        return null;
    };
    const pinAt = (mx, my) => {
        for (const pin of state.pins) {
            if (Math.hypot(pin.x - mx, pin.y - my) <= 16) return pin.part.id;
        }
        return null;
    };

    const pointers = new Map();
    let pinch = null;
    canvas.addEventListener('pointerdown', e => {
        try { canvas.setPointerCapture(e.pointerId); } catch { /* pointeur synthétique */ }
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2) {
            // pincement tactile : deux doigts pour zoomer et déplacer
            const ab = [...pointers.values()];
            pinch = {
                d: Math.hypot(ab[0].x - ab[1].x, ab[0].y - ab[1].y) || 1,
                zoom: state.zoom,
                mx: (ab[0].x + ab[1].x) / 2,
                my: (ab[0].y + ab[1].y) / 2
            };
            state.dragging = false;
            state.panning = false;
            state.moved = true;
            canvas.classList.remove('grabbing');
            return;
        }
        state.dragging = true;
        state.moved = false;
        state.panning = e.button === 2 || e.shiftKey;
        state.lastX = e.clientX;
        state.lastY = e.clientY;
        state.lastMoveT = performance.now();
        state.spinYaw = 0; state.spinPitch = 0;
        dismissHint();
        if (state.auto) { state.auto = false; rotBtn.classList.remove('active'); }
        canvas.classList.add('grabbing');
        state.lastTs = 0;
        schedule(state);
    });
    canvas.addEventListener('pointermove', e => {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left, my = e.clientY - rect.top;
        if (pointers.has(e.pointerId)) {
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pinch && pointers.size === 2) {
                const ab = [...pointers.values()];
                const d = Math.hypot(ab[0].x - ab[1].x, ab[0].y - ab[1].y);
                const mxp = (ab[0].x + ab[1].x) / 2, myp = (ab[0].y + ab[1].y) / 2;
                if (pinch.mx !== undefined) {
                    state.panX += mxp - pinch.mx;
                    state.panY += myp - pinch.my;
                    clampPan();
                }
                pinch.mx = mxp; pinch.my = myp;
                state.zoom = Math.max(0.62, Math.min(1.8, pinch.zoom * d / pinch.d));
                state.dirty = true;
                schedule(state);
                return;
            }
        }
        if (state.dragging) {
            const dx = e.clientX - state.lastX, dy = e.clientY - state.lastY;
            state.lastX = e.clientX; state.lastY = e.clientY;
            if (Math.abs(dx) + Math.abs(dy) > 2) state.moved = true;
            if (state.panning) {
                state.panX += dx; state.panY += dy;
                clampPan();
                state.dirty = true;
                schedule(state);
                return;
            }
            const now = performance.now();
            const dtM = Math.max(8, now - (state.lastMoveT || now - 16)) / 1000;
            state.lastMoveT = now;
            state.yaw += dx * 0.009;
            state.pitch = Math.max(-1.25, Math.min(1.35, state.pitch + dy * 0.007));
            // vitesse lissée pour l'élan après relâchement
            state.spinYaw = state.spinYaw * 0.55 + (dx * 0.009 / dtM) * 0.45;
            state.spinPitch = state.spinPitch * 0.55 + (dy * 0.007 / dtM) * 0.45;
            state.dirty = true;
            schedule(state);
            return;
        }
        const id = pinAt(mx, my) || hitTest(mx, my);
        canvas.style.cursor = id ? 'pointer' : 'grab';
        setHover(id);
    });
    const endDrag = e => {
        if (e && e.pointerId !== undefined) {
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinch = null;
        }
        if (!state.dragging) return;
        state.dragging = false;
        const wasPan = state.panning;
        state.panning = false;
        canvas.classList.remove('grabbing');
        if (!state.moved) {
            state.spinYaw = 0; state.spinPitch = 0;
            const rect = canvas.getBoundingClientRect();
            const mx = e.clientX - rect.left, my = e.clientY - rect.top;
            const id = pinAt(mx, my) || hitTest(mx, my);
            selectPart(id || null);
        } else {
            // élan : la vue continue de tourner puis ralentit (pas après un déplacement)
            const idle = performance.now() - (state.lastMoveT || 0);
            if (wasPan || idle > 90) { state.spinYaw = 0; state.spinPitch = 0; }
            else {
                state.spinYaw = Math.max(-5, Math.min(5, state.spinYaw));
                state.spinPitch = Math.max(-3, Math.min(3, state.spinPitch));
                if (Math.abs(state.spinYaw) < 0.25) state.spinYaw = 0;
                if (Math.abs(state.spinPitch) < 0.25) state.spinPitch = 0;
            }
        }
        state.dirty = true;
        schedule(state);
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', e => {
        if (e && e.pointerId !== undefined) {
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinch = null;
        }
        state.dragging = false;
        state.panning = false;
        canvas.classList.remove('grabbing');
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerleave', () => {
        setHover(null);
        canvas.style.cursor = 'grab';
    });
    canvas.addEventListener('keydown', e => {
        const k = e.key;
        if (k === 'ArrowLeft') { state.yaw -= 0.12; state.dirty = true; }
        else if (k === 'ArrowRight') { state.yaw += 0.12; state.dirty = true; }
        else if (k === 'ArrowUp') { state.pitch = Math.max(-1.25, state.pitch - 0.08); state.dirty = true; }
        else if (k === 'ArrowDown') { state.pitch = Math.min(1.35, state.pitch + 0.08); state.dirty = true; }
        else if (k === '+' || k === '=') { setZoom(state.zoom * 1.12); }
        else if (k === '-' || k === '_') { setZoom(state.zoom / 1.12); }
        else if (k === 'Escape') {
            if (state.el.classList.contains('fig3d-full')) { setFull(false); e.preventDefault(); return; }
            selectPart(null); return;
        }
        else return;
        dismissHint();
        e.preventDefault();
        schedule(state);
    });
    canvas.addEventListener('wheel', e => {
        if (!(e.ctrlKey || document.activeElement === canvas)) return;
        e.preventDefault();
        const k = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        dismissHint();
        setZoom(state.zoom * k);
    }, { passive: false });
    canvas.addEventListener('dblclick', () => {
        state.yaw = scene.yaw || -0.55; state.pitch = scene.pitch || 0.3; state.zoom = scene.zoom || 1;
        state.panX = 0; state.panY = 0;
        state.spinYaw = 0; state.spinPitch = 0;
        state.dirty = true;
        schedule(state);
    });

    const tick = ts => {
        state.raf = 0;
        if (!state.visible) return;
        const dt = state.lastTs ? Math.min(0.05, (ts - state.lastTs) / 1000) : 0;
        state.lastTs = ts;
        let changed = state.dirty;
        if (state.auto && !state.dragging) {
            state.yaw += state.speed * dt;
            changed = true;
        } else if (!state.dragging && (state.spinYaw || state.spinPitch)) {
            state.yaw += state.spinYaw * dt;
            state.pitch = Math.max(-1.25, Math.min(1.35, state.pitch + state.spinPitch * dt));
            const decay = Math.exp(-dt * 4.2);
            state.spinYaw *= decay; state.spinPitch *= decay;
            if (Math.abs(state.spinYaw) < 0.05 && Math.abs(state.spinPitch) < 0.05) { state.spinYaw = 0; state.spinPitch = 0; }
            changed = true;
        }
        if (state.scene.animate) {
            state.time = (state.time || 0) + dt;
            changed = true;
        }
        if (changed) { state.dirty = false; draw(); }
        if (state.visible && (state.auto || state.scene.animate || state.dragging || state.spinYaw || state.spinPitch)) state.raf = requestAnimationFrame(tick);
        else state.lastTs = 0;
    };
    const schedule = st => {
        if (!st.visible) return;
        if (!st.raf) st.raf = requestAnimationFrame(tick);
    };
    state.schedule = schedule;

    const io = new IntersectionObserver(entries => {
        for (const entry of entries) {
            state.visible = entry.isIntersecting;
            if (state.visible) {
                resize();
                state.dirty = true;
                state.lastTs = 0;
                schedule(state);
            }
        }
    }, { rootMargin: '120px' });
    io.observe(stage);

    refreshChips();
    refreshInfo();
    window.addEventListener('resize', resize);
    return state;
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

function mixColor(a, b, t) {
    const pa = parseInt(a.replace('#', ''), 16), pb = parseInt(b.replace('#', ''), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
}

function pointAlong(points, lengths, total, u) {
    const d = Math.max(0, Math.min(1, u)) * total;
    for (let i = 0; i < points.length - 1; i++) {
        if (d <= lengths[i + 1] || i === points.length - 2) {
            const seg = lengths[i + 1] - lengths[i] || 1;
            const k = Math.max(0, Math.min(1, (d - lengths[i]) / seg));
            const a = points[i], b = points[i + 1];
            return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
        }
    }
    return points[points.length - 1];
}

function drawFlow(ctx, state, view, project, time) {
    const cold = '#2563EB', hot = '#DC2626';
    for (const path of state.paths) {
        const pts = path.points;
        if (!path._lengths) {
            const lengths = [0];
            for (let i = 1; i < pts.length; i++) {
                lengths.push(lengths[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
            }
            path._lengths = lengths;
            path._total = lengths[lengths.length - 1] || 1;
        }
        const total = path._total, lengths = path._lengths;
        // tracé discret
        const screen = [];
        for (const p of pts) {
            const q = project(p, view);
            if (q) screen.push([q[0], q[1]]);
        }
        if (screen.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(screen[0][0], screen[0][1]);
        for (let i = 1; i < screen.length; i++) ctx.lineTo(screen[i][0], screen[i][1]);
        ctx.strokeStyle = 'rgba(148,163,184,0.35)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        // particules
        const count = path.count || 5;
        const speed = path.speed || 0.16;
        for (let i = 0; i < count; i++) {
            const u = ((time * speed + i / count) % 1);
            const p = pointAlong(pts, lengths, total, u);
            const q = project(p, view);
            if (!q) continue;
            const fade = Math.min(1, Math.sin(Math.PI * Math.min(1, Math.max(0, u))) * 2.2);
            const c = u < 0.45 ? cold : (u < 0.6 ? mixColor(cold, hot, (u - 0.45) / 0.15) : hot);
            // traînée : deux points plus petits et plus transparents derrière la particule
            for (let tr = 2; tr >= 1; tr--) {
                const pu = ((u - tr * 0.024) % 1 + 1) % 1;
                const pq = project(pointAlong(pts, lengths, total, pu), view);
                if (!pq) continue;
                ctx.beginPath();
                ctx.arc(pq[0], pq[1], 3.4 - tr * 0.7, 0, Math.PI * 2);
                ctx.fillStyle = c;
                ctx.globalAlpha = (0.34 / tr) * Math.min(1, fade);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
            // halo clair pour rester lisible sur les pièces sombres
            ctx.beginPath();
            ctx.arc(q[0], q[1], 6.2, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.globalAlpha = 0.8 * Math.min(1, fade);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(q[0], q[1], 4.0, 0, Math.PI * 2);
            ctx.fillStyle = c;
            ctx.globalAlpha = 0.95 * Math.min(1, fade);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(q[0], q[1], 6.8, 0, Math.PI * 2);
            ctx.strokeStyle = c;
            ctx.globalAlpha = 0.25;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.globalAlpha = 1;
        }
    }
}

/* ---------- Palettes et scènes 3D ---------- */
const P = {
    navy: '#0F2557', board: '#234272', board2: '#315B94', pcb: '#183666', pcb2: '#122650',
    blue: '#2563EB', blue2: '#3B82F6', sky: '#60A5FA', pale: '#DBEAFE', ice: '#BFDBFE',
    steel: '#94A3B8', light: '#CBD5E1', silver: '#E2E8F0',
    dark: '#28384D', slate: '#42536A', slate2: '#586A82', red: '#DC2626', white: '#F8FAFC',
    gold: '#D6B36A', gold2: '#B8934A', chip: '#223348', black: '#131E31'
};

// Rectangle décoratif posé sur une face tournée vers +x (étiquette, port, voyant…)
function decalX(b, x, y, z, h, d, color) {
    b.poly([
        [x, y - h / 2, z + d / 2], [x, y - h / 2, z - d / 2],
        [x, y + h / 2, z - d / 2], [x, y + h / 2, z + d / 2]
    ], color, { decal: true });
}

function sceneGpu() {
    const b = new Builder();

    /* --- Carte : PCB horizontal, longueur sur X, hauteur sur Y, épaisseur sur Z --- */
    b.part('back', 'Backplate', "La plaque arrière protège le circuit imprimé et rigidifie la carte. Certains modèles y ajoutent des caloducs.", [0.75, -0.32, -0.13]);
    addBox(b, 0, 0, -0.132, 3.12, 1.18, 0.035, P.slate);                 // plaque arrière
    addBox(b, 0, 0.50, -0.110, 2.94, 0.07, 0.02, P.slate2);              // arête haute
    addBox(b, -1.25, -0.02, -0.110, 0.46, 0.62, 0.02, P.slate2);         // zone ajourée
    addBox(b, 0.20, 0.565, -0.109, 2.2, 0.032, 0.016, P.blue);           // filet bleu
    addBox(b, -1.22, 0.36, -0.109, 0.30, 0.05, 0.016, P.silver);
    addBox(b, 1.28, -0.36, -0.109, 0.34, 0.18, 0.016, P.slate2);
    for (const sx of [-1.32, -0.3, 0.72, 1.34]) for (const sy of [-0.46, 0.46]) {
        addCyl(b, sx, sy, -0.152, 0.038, 0.022, 'z', P.silver, { n: 8 });
    }

    /* --- PCB + étage d'alimentation et mémoire visibles sur la tranche haute --- */
    b.part('core', 'GPU et VRAM', "Le processeur graphique et la mémoire vidéo (8, 12, 16 ou 32 Go) sont soudés sur le PCB, sous le dissipateur. La tranche laisse voir la puce et les modules VRAM.", [-0.2, 0.45, 0.04]);
    addBox(b, 0, 0, 0, 3.06, 1.10, 0.045, P.pcb);                         // PCB
    addBox(b, -0.98, 0.44, 0.036, 0.34, 0.26, 0.05, P.steel);             // chape du GPU
    addBox(b, -0.98, 0.44, 0.065, 0.24, 0.17, 0.02, P.sky);               // die
    for (let i = 0; i < 5; i++) {                                          // puces VRAM
        const x = -0.52 + i * 0.33;
        addBox(b, x, 0.44, 0.036, 0.25, 0.17, 0.04, P.chip);
        decalZ(b, x, 0.44, 0.060, 0.15, 0.045, P.light);
    }
    for (let i = 0; i < 4; i++) {                                          // condensateurs
        addCyl(b, 1.16 + i * 0.11, 0.44, 0.045, 0.045, 0.075, 'z', P.slate, { n: 8, capColor: P.steel });
    }
    addBox(b, 0.9, 0.44, 0.0355, 0.42, 0.15, 0.022, P.slate2);
    decalZ(b, 1.36, 0.36, 0.024, 0.22, 0.03, P.ice);

    /* --- Shroud et ventilateurs --- */
    b.part('fan', 'Shroud et ventilateurs', "Les trois ventilateurs aspirent l'air à travers les ailettes du dissipateur pour évacuer la chaleur. 2 ou 3 ventilateurs selon la longueur de la carte.", [-1.03, -0.17, 0.24]);
    addBox(b, 0, -0.17, 0.117, 3.24, 0.94, 0.155, P.dark);                // coque
    addBox(b, 0, 0.288, 0.176, 3.26, 0.075, 0.05, P.slate);              // lèvre haute
    addBox(b, 0, -0.628, 0.176, 3.26, 0.075, 0.05, P.slate);             // lèvre basse
    addBox(b, 1.61, -0.17, 0.135, 0.08, 0.97, 0.17, P.slate2);            // flanc droit (plus large que la coque)
    addBox(b, -1.61, -0.17, 0.135, 0.08, 0.97, 0.17, P.slate2);           // flanc gauche
    addBox(b, -1.08, 0.288, 0.2095, 0.62, 0.034, 0.026, P.blue);          // accents bleus
    addBox(b, 1.08, 0.288, 0.2095, 0.62, 0.034, 0.026, P.blue);
    addBox(b, -1.02, -0.628, 0.203, 0.5, 0.03, 0.018, P.silver);
    addBox(b, -1.35, -0.17, 0.135, 0.05, 0.90, 0.16, P.slate2);           // flanc de séparation (en relief devant la coque)
    addBox(b, 1.35, -0.17, 0.135, 0.05, 0.90, 0.16, P.slate2);
    for (const fx of [-1.04, 0, 1.04]) {
        // Ventilateurs posés à plat sur la face avant de la coque (z = 0,1945) : rendu sans artefact de tri.
        addFanDecal(b, fx, -0.17, 0.1945, 0.43, 'z', 1, {
            well: P.black, ring: P.slate2, blade: P.blue2, hub: P.silver, cap: P.blue, cap2: P.pale, blades: 9
        });
    }

    /* --- Connecteur PCIe --- */
    b.part('pcie', 'PCIe x16', "Le connecteur qui relie la carte à la carte mère. Vérifie la longueur de la carte face au boîtier.", [-0.55, -0.60, 0]);
    addBox(b, -0.47, -0.60, 0, 1.10, 0.095, 0.05, P.gold);
    addBox(b, 0.24, -0.60, 0, 0.20, 0.095, 0.05, P.gold);
    for (let i = 0; i < 14; i++) decalZ(b, -0.97 + i * 0.075, -0.60, 0.0265, 0.014, 0.095, P.gold2);

    /* --- Connecteur d'alimentation 12V-2x6 --- */
    b.part('power', "Connecteur d'alimentation", "8 broches ou 12V-2x6 selon la carte. Vérifie que l'alimentation fournit le bon connecteur et assez de watts pour le TDP.", [0.95, 0.585, 0.03]);
    addBox(b, 0.95, 0.585, 0.02, 0.46, 0.135, 0.17, P.dark);
    pinGridZ(b, 0.95, 0.615, 0.108, 6, 2, 0.065, 0.032, P.gold);
    pinGridZ(b, 0.95, 0.532, 0.108, 4, 1, 0.055, 0.03, P.light);
    addBox(b, 0.95, 0.6625, 0.02, 0.12, 0.02, 0.17, P.slate2);

    /* --- Équerre et sorties vidéo --- */
    b.part('out', 'Sorties vidéo', "HDMI et DisplayPort à l'arrière. Vérifie les versions (HDMI 2.1, DisplayPort 2.1) selon ton écran.", [-1.68, 0.1, 0.05]);
    addBox(b, -1.66, -0.06, 0.05, 0.045, 1.30, 0.50, P.silver);
    addBox(b, -1.66, 0.69, -0.08, 0.045, 0.20, 0.18, P.silver);          // patte de vis
    addBox(b, -1.70, 0.66, -0.08, 0.05, 0.045, 0.05, P.dark);
    const ports = [[0.32, 0.24, P.dark], [0.06, 0.13, P.dark], [-0.18, 0.13, P.dark], [-0.42, 0.13, P.dark]];
    for (const [py, pw, pc] of ports) {
        addBox(b, -1.688, py, 0.05, 0.016, 0.075, pw, pc);
        addBox(b, -1.699, py, 0.05, 0.006, 0.018, pw * 0.82, P.blue2);
    }
    for (let i = 0; i < 3; i++) addBox(b, -1.686, -0.60, -0.02 + i * 0.06, 0.016, 0.06, 0.035, P.black);

    return { b };
}

function sceneCpu() {
    const b = new Builder();

    /* --- Fragment de carte mère avec socket --- */
    b.part('socket', 'Socket (carte mère)', "Le socket accueille le processeur : AM4, AM5, LGA1700 ou LGA1851. Il doit correspondre à la carte mère.", [-1.18, 1.12, 0.14]);
    addBox(b, 0, 0, 0.00, 3.0, 3.0, 0.10, P.board);                        // PCB
    addBox(b, 0, 1.51, 0, 3.04, 0.02, 0.10, P.pcb);                        // bord (cadre autour du PCB, sans recouvrement)
    addBox(b, 0, -1.51, 0, 3.04, 0.02, 0.10, P.pcb);
    addBox(b, -1.51, 0, 0, 0.02, 3.0, 0.10, P.pcb);
    addBox(b, 1.51, 0, 0, 0.02, 3.0, 0.10, P.pcb);
    decalZ(b, -1.22, 1.22, 0.054, 0.14, 0.14, P.navy);                     // trous de fixation
    decalZ(b, 1.22, 1.22, 0.054, 0.14, 0.14, P.navy);
    decalZ(b, -1.22, -1.22, 0.054, 0.14, 0.14, P.navy);
    decalZ(b, 1.22, -1.22, 0.054, 0.14, 0.14, P.navy);
    for (const sx of [-1, 1]) {                                            // pistes décoratives
        decalZ(b, sx * 0.55, 1.42, 0.053, 0.5, 0.028, P.board2 || '#27497D');
        decalZ(b, sx * 0.55, -1.42, 0.053, 0.5, 0.028, P.board2 || '#27497D');
    }
    addBox(b, 0, 0, 0.115, 1.72, 1.72, 0.13, P.dark);                      // plastique du socket
    decalZ(b, 0, 0, 0.182, 1.14, 1.14, P.slate);                           // zone des contacts
    pinGridZ(b, 0, 0, 0.186, 10, 10, 0.105, 0.06, P.gold);                 // matrice de contacts
    // Cadre de maintien métallique + levier
    addBox(b, 0, 0.80, 0.21, 1.86, 0.10, 0.08, P.silver);
    addBox(b, 0, -0.80, 0.21, 1.86, 0.10, 0.08, P.silver);
    addBox(b, -0.88, 0, 0.21, 0.10, 1.50, 0.08, P.silver);
    addBox(b, 0.88, 0, 0.21, 0.10, 1.50, 0.08, P.silver);
    addBox(b, 0.99, 0.05, 0.235, 0.06, 1.42, 0.06, P.steel);               // tige du levier
    addCyl(b, 0.99, 0.76, 0.235, 0.07, 0.12, 'z', P.steel, { n: 10 });
    addBox(b, 1.07, 0.70, 0.30, 0.20, 0.075, 0.04, P.slate2);              // poignée
    for (const sx of [-0.72, 0.72]) addCyl(b, sx, -0.9, 0.21, 0.055, 0.05, 'z', P.steel, { n: 8 });

    /* --- Substrat du processeur (vue éclatée) --- */
    b.part('sub', 'Substrat et contacts', "Le circuit imprimé du processeur : des milliers de contacts dessous (pads ou broches) relient le CPU au socket.", [0.86, -0.86, 0.60]);
    addBox(b, 0, 0, 0.60, 1.06, 1.06, 0.09, P.pcb);                        // substrat
    addBox(b, 0, 0, 0.648, 0.94, 0.94, 0.012, P.pcb2);
    // triangle doré repère d'orientation
    b.poly([[-0.47, 0.30, 0.655], [-0.30, 0.42, 0.655], [-0.30, 0.30, 0.655]], P.gold, { decal: true });
    for (let i = 0; i < 6; i++) {                                          // condensateurs du substrat
        addBox(b, -0.40 + i * 0.16, -0.445, 0.60, 0.075, 0.09, 0.05, P.slate2);
        decalZ(b, -0.40 + i * 0.16, -0.445, 0.626, 0.05, 0.055, P.steel);
    }

    /* --- Die : cœurs et cache --- */
    b.part('die', 'Die : cœurs et cache', "Sous le capot : les cœurs de calcul, le cache (L2/L3, jusqu'à 3D V-Cache) et le contrôleur mémoire.", [0.52, 0.62, 0.74]);
    addBox(b, -0.12, 0.30, 0.70, 0.46, 0.36, 0.055, P.blue);
    addBox(b, -0.12, 0.30, 0.729, 0.38, 0.28, 0.012, P.sky);
    addBox(b, 0.28, 0.30, 0.70, 0.22, 0.30, 0.05, P.blue2);
    addBox(b, 0.28, 0.30, 0.727, 0.15, 0.22, 0.01, P.ice);
    decalZ(b, -0.12, 0.30, 0.737, 0.30, 0.02, P.pale);
    decalZ(b, -0.12, 0.23, 0.737, 0.30, 0.02, P.pale);

    /* --- Capot IHS --- */
    b.part('ihs', 'Capot (IHS)', "Le capot métallique protège la puce et répartit la chaleur vers le refroidisseur.", [0.22, 0.40, 1.13]);
    addBox(b, 0, 0.62, 1.035, 0.98, 0.98, 0.13, P.silver);
    addBox(b, 0, 0.62, 1.12, 0.84, 0.84, 0.04, P.light);
    addBox(b, 0, 0.62, 1.144, 0.80, 0.80, 0.008, P.silver);
    // rainure et marquages
    decalZ(b, 0, 0.82, 1.1495, 0.46, 0.055, P.slate2);
    decalZ(b, -0.08, 0.72, 1.1495, 0.32, 0.024, P.slate2);
    decalZ(b, -0.13, 0.66, 1.1495, 0.22, 0.018, P.slate);
    decalZ(b, 0.22, 0.38, 1.1495, 0.16, 0.16, P.blue);
    b.poly([[-0.42, 0.22, 1.1495], [-0.42, 0.20, 1.1495], [-0.40, 0.22, 1.1495]], P.steel, { decal: true });

    /* --- Pâte thermique --- */
    b.part('paste', 'Pâte thermique', "Appliquée entre le processeur et le refroidisseur, elle comble les micro-espaces et améliore le transfert de chaleur.", [0.0, 1.02, 1.31]);
    addCyl(b, 0, 1.02, 1.29, 0.20, 0.035, 'z', P.ice, { n: 20, capColor: P.pale });
    addCyl(b, 0, 1.02, 1.315, 0.115, 0.02, 'z', P.sky, { n: 16 });
    for (const [dx, dz] of [[0.30, 0.18], [-0.32, 0.14], [0.24, -0.26], [-0.22, -0.28]]) {
        addCyl(b, dx, 1.02 + dz, 1.29, 0.065, 0.03, 'z', P.ice, { n: 12, capColor: P.pale });
    }
    return { b };
}


/* ---------- Barrettes DIMM (PC fixe) et SODIMM (portable) ---------- */
// Rectangle décoratif sur une face tournée vers -x (étiquette, contact…)
function decalXN(b, x, y, z, h, d, color) {
    b.poly([
        [x, y - h / 2, z - d / 2], [x, y - h / 2, z + d / 2],
        [x, y + h / 2, z + d / 2], [x, y + h / 2, z - d / 2]
    ], color, { decal: true });
}

// Barrette DIMM de bureau : PCB 133 × 31 mm, dissipateur bas, contacts dorés et détrompeur.
function addDimm(b, cx, withLabel) {
    addBox(b, cx, -0.005, 0, 0.04, 0.71, 3.05, P.pcb);                 // PCB (longueur 133 mm)
    for (const side of [-1, 1]) {
        addBox(b, cx + side * 0.05, 0.105, 0, 0.052, 0.83, 2.98, P.slate);   // plaque du dissipateur
        for (let i = 0; i < 9; i++) {                                  // ailettes du dissipateur
            const rz = -1.32 + i * 0.33;
            if (withLabel && side === 1 && rz > 0.05 && rz < 1.05) continue;
            addBox(b, cx + side * 0.085, 0.105, rz, 0.02, 0.78, 0.075, P.slate2);
        }
    }
    addBox(b, cx, 0.53, 0, 0.18, 0.035, 2.98, P.slate2);               // chapeau du dissipateur
    addBox(b, cx, 0.573, 0, 0.13, 0.05, 2.86, P.ice);                  // diffuseur lumineux
    for (let i = 0; i < 5; i++) addBox(b, cx, 0.602, -1.0 + i * 0.5, 0.10, 0.012, 0.36, P.blue2);
    for (let i = 0; i < 34; i++) {                                     // contacts dorés, avec détrompeur
        const fz = -1.40 + i * 0.085;
        if (i === 12 || i === 13) continue;
        decalX(b, cx + 0.0205, -0.285, fz, 0.15, 0.058, P.gold);
        decalXN(b, cx - 0.0205, -0.285, fz, 0.15, 0.058, P.gold);
    }
    if (withLabel) {                                                   // étiquette collée sur le dissipateur
        addBox(b, cx + 0.082, 0.12, 0.55, 0.012, 0.36, 0.92, P.white);
        decalX(b, cx + 0.0892, 0.22, 0.47, 0.055, 0.62, P.slate);
        decalX(b, cx + 0.0892, 0.135, 0.55, 0.04, 0.42, P.blue);
        decalX(b, cx + 0.0892, 0.045, 0.50, 0.026, 0.56, P.slate2);
        decalX(b, cx + 0.0892, -0.01, 0.56, 0.02, 0.40, P.slate2);
        decalX(b, cx + 0.0892, -0.055, 0.52, 0.02, 0.48, P.light);
    }
}

// Barrette SODIMM : PCB 70 × 30 mm, puces visibles sur les deux faces, contacts dorés.
function addSodimm(b, cx, withLabel) {
    addBox(b, cx, 0, 0, 0.036, 0.86, 2.0, P.board2);
    for (const side of [-1, 1]) {
        for (const cz of [-0.66, -0.22, 0.22, 0.66]) {                 // puces DRAM des deux côtés
            addBox(b, cx + side * 0.032, 0.0, cz, 0.028, 0.44, 0.36, P.black);
            if (side === 1) decalX(b, cx + 0.0465, 0.17, cz - 0.12, 0.04, 0.04, P.light);
            else decalXN(b, cx - 0.0465, 0.17, cz - 0.12, 0.04, 0.04, P.light);
        }
    }
    for (let i = 0; i < 25; i++) {                                     // contacts dorés et détrompeur
        const fz = -0.90 + i * 0.075;
        if (i === 10 || i === 11) continue;
        decalX(b, cx + 0.0185, -0.36, fz, 0.14, 0.05, P.gold);
        decalXN(b, cx - 0.0185, -0.36, fz, 0.14, 0.05, P.gold);
    }
    if (withLabel) {                                                   // petite étiquette blanche
        addBox(b, cx + 0.022, 0.335, 0.42, 0.006, 0.15, 0.66, P.white);
        decalX(b, cx + 0.0262, 0.36, 0.32, 0.035, 0.44, P.slate);
        decalX(b, cx + 0.0262, 0.32, 0.40, 0.022, 0.30, P.blue);
        decalX(b, cx + 0.0262, 0.35, 0.66, 0.016, 0.16, P.slate2);
    }
}

function sceneRam(mode) {
    const b = new Builder();
    if (mode === 'sodimm') {
        addSodimm(b, -0.25, false);
        addSodimm(b, 0.25, true);
        b.part('chips', 'Puces mémoire (DRAM)', "Chaque puce noire est un circuit de mémoire. Sur une SODIMM, elles sont visibles sur les deux faces du PCB (8 Go, 16 Go, 24 Go… par barrette).", [-0.25, 0.05, -0.22]);
        b.part('heat', 'PCB sans dissipateur', "Une SODIMM est nue : ni dissipateur ni RGB. Sa taille réduite (70 × 30 mm) lui permet d'entrer dans un ordinateur portable ou un mini-PC.", [-0.25, 0.12, 0.62]);
        b.part('label', 'Étiquette technique', "Elle indique la capacité, la génération (DDR4 ou DDR5), la fréquence et la latence. Vérifie le format avant d'acheter : SODIMM pour un portable, DIMM pour un PC fixe.", [0.25, 0.36, 0.45]);
        b.part('conn', 'Doigts dorés et détrompeur', "Les contacts s'enfilent dans le slot SODIMM, incliné puis abaissé. L'encoche du détrompeur empêche de l'enfoncer à l'envers.", [0.25, -0.37, 0.9]);
        b.part('dual', 'Deux barrettes SODIMM', "Deux barrettes identiques (même capacité, même fréquence) activent le dual channel sur les portables qui ont deux slots accessibles.", [-0.02, -0.15, -1.08]);
        return { b };
    }
    addDimm(b, -0.30, false);
    addDimm(b, 0.30, true);
    b.part('chips', 'Puces mémoire (DRAM)', "Les puces sont soudées sur le PCB, sous le dissipateur. Plus de puces = plus de capacité (16, 32, 48 Go…).", [-0.30, -0.30, -1.2]);
    b.part('heat', 'Dissipateur et RGB', "Le dissipateur en aluminium évite la surchauffe. La barre lumineuse RGB se pilote par logiciel.", [-0.30, 0.62, 0.86]);
    b.part('label', 'Étiquette technique', "La référence, la capacité, la fréquence (ex. DDR5-6000) et les latences (CL30…) y sont inscrites.", [0.30, 0.14, 0.55]);
    b.part('conn', 'Doigts dorés et détrompeur', "Le connecteur s'enfiche dans le slot DIMM : encoche et détrompeur évitent de le monter à l'envers.", [0.30, -0.30, 1.32]);
    b.part('dual', 'Installation en dual channel', "Monte les barrettes par paires sur les bons slots (souvent A2 et B2) pour activer le dual channel : jusqu'à +10 % de débit.", [0.0, -0.10, -1.49]);
    // Rails des slots DIMM (repère visuel pour le dual channel)
    for (const cx of [-0.30, 0.30]) {
        addBox(b, cx, -0.44, 0, 0.16, 0.07, 3.12, P.slate);
        addBox(b, cx, -0.42, 1.585, 0.14, 0.14, 0.05, P.blue);
        addBox(b, cx, -0.42, -1.585, 0.14, 0.14, 0.05, P.blue);
    }
    return { b };
}

// Rectangle décoratif sur une face tournée vers +y (dessus d'une carte)
function decalY(b, x, y, z, w, d, color) {
    b.poly([
        [x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2],
        [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2]
    ], color, { decal: true });
}

// Pastille ronde posée à plat sur une face tournée vers +y (trous de fixation, vis…)
function decalDiscY(b, x, y, z, r, n, color) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r]);
    }
    b.poly(pts.reverse(), color, { decal: true });
}

/* ---------- Anatomie d'une carte mère ---------- */
// Carte mère ATX en paysage : 305 mm de large (x) × 244 mm de profondeur (z).
// 1 unité = 100 mm. L'arrière (blindage E/S, PCIe) est à gauche, l'avant à droite.
function sceneMotherboard() {
    const b = new Builder();

    b.part('atx', 'Format ATX et fixations', "La carte mère ATX mesure 305 × 244 mm. Elle se fixe au boîtier par 9 points (vis sur entretoises). Le format doit correspondre au boîtier (ATX, mATX, ITX).", [-1.40, 0.12, 1.08]);
    addBox(b, 0, 0, 0, 3.05, 0.10, 2.44, P.board);                          // PCB
    decalY(b, 0, 0.0505, 0, 2.94, 2.33, P.board2);                         // sérigraphie (décalque posé sur le PCB)
    for (const [hx, hz] of [[-1.40, -0.30], [-1.40, 0.78], [-0.20, -1.08], [0.66, -1.08], [1.40, -1.08], [1.40, 0.22], [1.40, 1.08], [0.22, 1.08], [-0.62, 1.08]]) {
        decalDiscY(b, hx, 0.0512, hz, 0.072, 12, P.silver);  // pastille de fixation (à plat, sans relief qui traverse la carte)
        decalDiscY(b, hx, 0.0522, hz, 0.038, 10, P.black);   // trou de vis
    }

    b.part('io', 'Blindage E/S', "Les ports arrière (USB, Ethernet, audio, vidéo) sont regroupés dans le blindage E/S, côté arrière du boîtier. Ils sont directement reliés au processeur ou au chipset.", [-1.04, 0.52, -1.03]);
    addBox(b, -1.04, 0.265, -1.06, 0.84, 0.42, 0.30, P.dark);              // boîtier du blindage
    addBox(b, -1.04, 0.48, -1.06, 0.88, 0.035, 0.26, P.slate2);           // dessus
    addBox(b, -1.04, 0.499, -1.06, 0.60, 0.012, 0.15, P.blue);            // accent bleu
    for (let i = 0; i < 4; i++) {                                          // deux rangées de ports
        const px = -1.34 + i * 0.18;
        decalZ(b, px, 0.375, -0.9085, 0.13, 0.075, P.black);
        decalZ(b, px, 0.375, -0.9065, 0.095, 0.035, P.gold);
        decalZ(b, px, 0.225, -0.9085, 0.13, 0.085, P.black);
        decalZ(b, px, 0.225, -0.9065, 0.085, 0.045, i === 0 ? P.blue2 : P.gold);
    }
    decalZ(b, -0.675, 0.30, -0.9085, 0.07, 0.12, P.silver);                // bloc audio
    decalZ(b, -0.675, 0.30, -0.9065, 0.03, 0.05, P.black);

    b.part('vrm', 'Étages d\'alimentation (VRM)', "Les radiateurs VRM refroidissent les étages qui transforment le 12 V en tension stable pour le processeur. Plus il y en a, mieux c'est pour un CPU puissant.", [-1.32, 0.46, -0.15]);
    addBox(b, -1.32, 0.215, -0.12, 0.20, 0.33, 1.02, P.slate);             // radiateur gauche (le long du socket)
    for (let i = 0; i < 6; i++) addBox(b, -1.32, 0.395, -0.52 + i * 0.16, 0.22, 0.04, 0.07, P.slate2);
    addBox(b, -1.32, 0.43, 0.14, 0.10, 0.016, 0.24, P.blue);
    addBox(b, -0.07, 0.21, -0.84, 1.00, 0.32, 0.26, P.slate);              // radiateur haut (au-dessus du socket)
    for (let i = 0; i < 7; i++) addBox(b, -0.50 + i * 0.143, 0.385, -0.84, 0.07, 0.036, 0.28, P.slate2);
    addBox(b, -0.07, 0.41, -0.84, 0.46, 0.014, 0.10, P.blue);

    b.part('socket', 'Socket processeur', "Le socket reçoit le CPU. Son nom (AM5, LGA1851…) doit correspondre à celui du processeur choisi. Le levier métallique verrouille le processeur.", [-0.52, 0.30, -0.04]);
    addBox(b, -0.52, 0.115, -0.04, 0.72, 0.13, 0.72, P.dark);              // support
    addBox(b, -0.52, 0.19, -0.04, 0.82, 0.03, 0.82, P.steel);              // cadre de rétention
    addBox(b, -0.52, 0.20, -0.04, 0.58, 0.025, 0.58, P.silver);            // plaque à contacts
    decalY(b, -0.52, 0.2165, -0.04, 0.42, 0.42, P.pale);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
        decalY(b, -0.52 + (i - 2) * 0.075, 0.2175, -0.04 + (j - 2) * 0.075, 0.036, 0.036, P.gold);
    }
    addBox(b, -0.965, 0.17, -0.04, 0.045, 0.04, 0.66, P.steel);            // levier de verrouillage
    addBox(b, -0.965, 0.17, 0.34, 0.075, 0.045, 0.06, P.slate2);

    b.part('ram', 'Slots mémoire (DIMM)', "Quatre slots DIMM pour la RAM fixe du PC de bureau : deux barrettes suffisent pour le jeu. Les languettes bleues et grises guident le montage en dual channel. Les barrettes SODIMM des portables ne rentrent pas ici.", [0.56, 0.32, 0.0]);
    const slotX = [0.34, 0.48, 0.62, 0.76];
    for (let i = 0; i < 4; i++) {
        const sx = slotX[i];
        addBox(b, sx, 0.10, 0.02, 0.075, 0.07, 1.24, P.dark);
        decalY(b, sx, 0.1395, 0.02, 0.045, 1.12, i % 2 ? P.slate2 : P.blue);
        addBox(b, sx, 0.145, -0.645, 0.06, 0.17, 0.07, i % 2 ? P.light : P.sky);  // languettes de verrouillage
        addBox(b, sx, 0.145, 0.685, 0.06, 0.17, 0.07, i % 2 ? P.light : P.sky);
    }

    b.part('pcie', 'Slots PCIe', "Le slot PCIe x16 (renforcé en métal) accueille la carte graphique. Les petits slots x1 servent aux cartes d'extension (Wi-Fi, son…).", [-0.44, 0.20, 0.62]);
    addBox(b, -0.44, 0.085, 0.62, 1.80, 0.07, 0.11, P.silver);             // slot x16
    addBox(b, -1.16, 0.095, 0.62, 0.40, 0.075, 0.125, P.steel);             // renfort métallique
    decalY(b, -0.44, 0.1215, 0.62, 1.62, 0.04, P.slate2);                 // contacts
    decalY(b, -0.80, 0.123, 0.62, 0.07, 0.035, P.gold);                   // détrompeur
    for (const zx of [0.92, 1.06]) {                                       // deux slots x1
        addBox(b, -0.52, 0.075, zx, 0.60, 0.05, 0.085, P.dark);
        decalY(b, -0.52, 0.102, zx, 0.52, 0.032, P.slate2);
    }

    b.part('m2', 'Emplacement M.2', "Le slot M.2 (clé M) reçoit un SSD NVMe au format 2280, posé à plat sur la carte mère : jusqu'à 14 Go/s et aucun câble. La vis maintient le SSD côté opposé au connecteur.", [-0.60, 0.12, 0.42]);
    addBox(b, -1.02, 0.075, 0.42, 0.09, 0.07, 0.24, P.silver);             // connecteur M.2
    decalY(b, -1.02, 0.113, 0.42, 0.08, 0.05, P.gold);                    // détrompeur
    addCyl(b, -0.20, 0.075, 0.42, 0.055, 0.045, 'y', P.steel, { n: 10 });  // entretoise
    addCyl(b, -0.20, 0.10, 0.42, 0.035, 0.016, 'y', P.slate2, { n: 8 });   // vis
    decalY(b, -0.60, 0.0585, 0.42, 0.78, 0.24, P.pcb);                    // zone de pose du SSD
    decalY(b, -0.60, 0.060, 0.305, 0.76, 0.02, P.blue);                   // filets de sérigraphie
    decalY(b, -0.60, 0.060, 0.535, 0.76, 0.02, P.blue);

    b.part('chipset', 'Chipset (PCH)', "Le chipset gère les périphériques lents : SATA, USB, réseau. Son radiateur est souvent passif, sans ventilateur.", [1.02, 0.30, 0.82]);
    addBox(b, 1.02, 0.14, 0.82, 0.40, 0.18, 0.40, P.slate);
    addBox(b, 1.02, 0.245, 0.82, 0.46, 0.035, 0.46, P.slate2);
    decalY(b, 1.02, 0.2645, 0.82, 0.24, 0.24, P.blue);
    decalY(b, 1.02, 0.2655, 0.82, 0.11, 0.11, P.pale);

    b.part('atx24', 'Connecteurs d\'alimentation', "Le 24 broches alimente la carte mère, le 8 broches (EPS) alimente le processeur. Les deux viennent de l'alimentation.", [1.40, 0.30, 0.32]);
    addBox(b, 1.40, 0.125, 0.32, 0.10, 0.24, 0.74, P.dark);                // 24 broches, bord droit
    decalY(b, 1.40, 0.2465, 0.32, 0.075, 0.66, P.slate2);
    for (let i = 0; i < 12; i++) {
        const pz = 0.02 + i * 0.0545;
        decalY(b, 1.378, 0.2475, pz, 0.028, 0.032, P.gold);
        decalY(b, 1.422, 0.2475, pz, 0.028, 0.032, i === 9 ? P.red : P.gold);
    }
    addBox(b, 0.68, 0.115, -1.04, 0.24, 0.21, 0.17, P.dark);               // 8 broches EPS, en haut
    decalY(b, 0.68, 0.2215, -1.04, 0.18, 0.11, P.slate2);
    for (let i = 0; i < 4; i++) for (const hx of [-0.045, 0.045]) {
        decalY(b, 0.68 + hx, 0.2225, -1.0835 + i * 0.029, 0.03, 0.02, P.gold);
    }
    for (const hz of [-1.02, -0.84]) {                                     // connecteurs de ventilateurs
        addBox(b, 1.22, 0.07, hz, 0.16, 0.04, 0.075, P.pcb2);
        for (let i = 0; i < 4; i++) decalY(b, 1.16 + i * 0.038, 0.0915, hz, 0.022, 0.045, P.gold);
    }
    addCyl(b, 0.22, 0.075, 0.88, 0.105, 0.04, 'y', P.silver, { n: 18, capColor: P.light });   // pile CMOS
    decalY(b, 0.22, 0.096, 0.88, 0.10, 0.03, P.slate2);
    return { b };
}


// Rectangle décoratif sur une face tournée vers -z
function decalZN(b, x, y, z, w, h, color) {
    b.poly([
        [x + w / 2, y - h / 2, z], [x - w / 2, y - h / 2, z],
        [x - w / 2, y + h / 2, z], [x + w / 2, y + h / 2, z]
    ], color, { decal: true });
}

function scenePsu() {
    const b = new Builder();

    /* --- Boîtier --- */
    b.part('fan', 'Ventilateur', "Il aspire l'air par le dessous du boîtier (ou par une grille) pour refroidir les composants internes.", [0.0, 0.80, 0.42]);
    addBox(b, 0, 0, 0, 3.10, 1.50, 1.56, P.dark);                          // caisson
    addBox(b, 0, 0.752, 0, 3.06, 0.02, 1.52, P.slate);                     // arête supérieure
    addBox(b, -1.553, 0, 0, 0.014, 1.10, 1.10, P.slate2);                  // flanc gauche
    addBox(b, 0, -0.752, 0, 3.0, 0.014, 1.44, P.slate2);                   // semelle
    // Ventilateur à plat sur le dessus du caisson (y = 0,762), sous la grille ajourée.
    addFanDecal(b, 0.0, 0.762, -0.12, 0.50, 'y', 1, {
        well: P.black, ring: P.slate2, blade: P.blue2, hub: P.silver, cap: P.blue, cap2: P.pale, blades: 9
    });
    for (let i = 0; i < 5; i++) addBox(b, -0.50 + i * 0.25, 0.790, -0.12, 0.035, 0.014, 1.06, P.slate);
    addBox(b, 0.0, 0.802, -0.12, 1.16, 0.014, 0.035, P.slate);

    /* --- Étiquette --- */
    b.part('label', 'Étiquette technique', "Puissance (ex. 750 W), certification 80 PLUS (Bronze, Gold…), rails 12 V et protections : c'est la fiche d'identité de l'alimentation.", [1.57, 0.22, -0.45]);
    addBox(b, 1.557, 0.02, -0.05, 0.014, 0.86, 0.96, P.pale);
    decalX(b, 1.566, 0.34, -0.05, 0.13, 0.76, P.slate);
    decalX(b, 1.566, 0.235, -0.24, 0.05, 0.36, P.blue);
    decalX(b, 1.566, 0.165, -0.30, 0.03, 0.22, P.slate2);
    decalX(b, 1.566, 0.10, -0.32, 0.028, 0.18, P.slate2);
    decalX(b, 1.566, 0.05, 0.30, 0.05, 0.20, P.red);
    for (let i = 0; i < 3; i++) {
        const y = -0.03 - i * 0.10;
        decalX(b, 1.566, y, -0.10, 0.055, 0.42, P.ice);
        decalX(b, 1.566, y, 0.24, 0.055, 0.14, P.blue2);
        decalX(b, 1.566, y, 0.40, 0.055, 0.10, P.slate);
    }
    decalX(b, 1.568, -0.32, 0.28, 0.115, 0.18, P.blue);
    decalX(b, 1.569, -0.32, 0.28, 0.055, 0.09, P.pale);

    /* --- Côté modulaire --- */
    b.part('mod', 'Connecteurs modulaires', "Les câbles se branchent à la demande : carte mère, CPU, carte graphique, disques. Cela simplifie le câblage et le remplacement d'un câble.", [0.26, 0.10, 0.86]);
    addBox(b, 0.05, 0.02, 0.795, 2.70, 0.98, 0.03, P.black);
    const socketsA = [[-1.05, 0.50], [-0.42, 0.32], [0.02, 0.32], [0.46, 0.32], [0.88, 0.26]];
    const socketsB = [[-1.05, 0.28], [-0.66, 0.28], [-0.22, 0.32], [0.26, 0.32], [0.74, 0.32], [1.16, 0.28]];
    for (const [cx, cw] of socketsA) {
        decalZ(b, cx, 0.28, 0.8115, cw, 0.19, P.slate);
        decalZ(b, cx, 0.28, 0.8125, cw - 0.06, 0.13, P.dark);
        decalZ(b, cx, 0.28, 0.8135, cw - 0.12, 0.055, P.gold);
        decalZ(b, cx, 0.145, 0.8115, cw * 0.5, 0.025, P.steel);
    }
    for (const [cx, cw] of socketsB) {
        decalZ(b, cx, -0.16, 0.8115, cw, 0.19, P.slate);
        decalZ(b, cx, -0.16, 0.8125, cw - 0.06, 0.13, P.dark);
        decalZ(b, cx, -0.16, 0.8135, cw - 0.12, 0.055, P.gold);
        decalZ(b, cx, -0.295, 0.8115, cw * 0.5, 0.025, P.steel);
    }

    /* --- Côté secteur --- */
    b.part('ac', "Entrée secteur et interrupteur", "La prise IEC reçoit le câble secteur (220-240 V). L'interrupteur coupe l'alimentation. Ne jamais ouvrir une alimentation : risque d'électrocution.", [-1.40, 0.12, -0.84]);
    addBox(b, -0.15, 0.12, -0.795, 0.78, 0.58, 0.05, P.black);
    decalZN(b, -0.15, 0.12, -0.822, 0.50, 0.34, P.slate2);
    decalZN(b, -0.29, 0.06, -0.823, 0.055, 0.055, P.gold);
    decalZN(b, -0.01, 0.06, -0.823, 0.055, 0.055, P.gold);
    decalZN(b, -0.15, 0.19, -0.823, 0.055, 0.055, P.gold);
    addBox(b, -0.86, 0.12, -0.805, 0.26, 0.36, 0.07, P.dark);
    decalZN(b, -0.86, 0.185, -0.842, 0.15, 0.12, P.red);
    decalZN(b, -0.86, 0.055, -0.842, 0.15, 0.09, P.slate2);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
        decalZN(b, 0.22 + i * 0.14, 0.42 - j * 0.15, -0.7815, 0.075, 0.05, P.black);
    }
    decalZN(b, 0.85, 0.12, -0.7815, 0.30, 0.16, P.slate);
    decalZN(b, 0.85, 0.12, -0.782, 0.24, 0.09, P.black);
    return { b };
}

/* ---------- Anatomie d'un SSD NVMe M.2 ---------- */
function sceneSsd() {
    const b = new Builder();

    b.part('pcb', 'PCB et condensateurs', "Le circuit imprimé relie les composants. Les petits condensateurs lissent l'alimentation du contrôleur.", [-0.33, 0.10, -1.12]);
    addBox(b, 0, 0, 0, 0.92, 0.05, 3.10, P.pcb);                            // PCB
    decalY(b, -0.35, 0.026, 0.15, 0.025, 1.9, P.board2);                   // pistes
    decalY(b, 0.37, 0.026, 0.15, 0.025, 1.9, P.board2);
    for (let i = 0; i < 4; i++) {
        addBox(b, -0.33, 0.055, -1.04 - i * 0.10, 0.13, 0.06, 0.055, P.gold2);
        decalY(b, -0.33, 0.086, -1.04 - i * 0.10, 0.09, 0.02, P.pale);
    }
    addTube(b, 0, 0, -1.53, 0.15, 0.085, 0.080, 'y', P.gold, { n: 18 });   // pastille de vis (plus épaisse que le PCB)
    decalY(b, 0, 0.0415, -1.53, 0.15, 0.15, P.navy);

    b.part('nand', 'Puces NAND (stockage)', "Ce sont les puces qui stockent réellement les données. Leur type (TLC, QLC) influence la vitesse et la durée de vie.", [0.0, 0.19, 0.80]);
    for (const cz of [1.10, 0.48]) {
        addBox(b, 0, 0.085, cz, 0.56, 0.085, 0.50, P.chip);
        decalY(b, 0.03, 0.129, cz + 0.10, 0.34, 0.10, P.light);
        decalY(b, -0.04, 0.129, cz - 0.03, 0.24, 0.035, P.slate2);
        decalY(b, -0.09, 0.129, cz - 0.10, 0.14, 0.028, P.blue2);
        decalY(b, -0.24, 0.129, cz, 0.025, 0.025, P.slate2);
    }

    b.part('ctrl', 'Contrôleur NVMe', "Le cerveau du SSD : il gère le protocole NVMe, l'usure des cellules et la vitesse. C'est lui qui limite souvent les performances.", [0.0, 0.16, -0.27]);
    addBox(b, 0, 0.08, -0.27, 0.42, 0.075, 0.42, P.slate2);
    decalY(b, 0, 0.119, -0.27, 0.27, 0.25, P.blue);
    decalY(b, 0, 0.1195, -0.27, 0.16, 0.07, P.pale);
    decalY(b, 0, 0.1195, -0.36, 0.20, 0.025, P.sky);

    b.part('dram', 'Cache DRAM', "Un petit cache mémoire qui accélère l'accès à la table d'allocation. Les SSD sans DRAM empruntent un peu de RAM au PC (HMB).", [0.0, 0.15, -0.66]);
    addBox(b, 0, 0.075, -0.66, 0.28, 0.065, 0.36, P.dark);
    decalY(b, 0, 0.109, -0.62, 0.17, 0.08, P.light);
    decalY(b, 0, 0.109, -0.72, 0.12, 0.03, P.slate2);

    b.part('pwr', 'Régulateurs et condensateurs', "Le régulateur (PMIC) et les condensateurs fournissent des tensions stables au contrôleur et aux puces NAND.", [0.33, 0.11, -0.14]);
    addBox(b, 0.31, 0.065, -0.10, 0.15, 0.045, 0.24, P.chip);
    decalY(b, 0.31, 0.089, -0.10, 0.09, 0.12, P.gold);
    for (const cz of [-0.10, -0.28, -0.46]) {
        addCyl(b, -0.34, 0.065, cz, 0.045, 0.07, 'y', P.slate, { n: 10, capColor: P.steel });
    }

    b.part('conn', 'Connecteur M.2 clé M', "Les doigts dorés s'enfichent dans le slot M.2. L'encoche (clé M) garantit le bon sens de montage.", [-0.15, 0.06, 1.66]);
    addBox(b, -0.165, 0, 1.60, 0.55, 0.080, 0.16, P.gold);
    addBox(b, 0.25, 0, 1.60, 0.16, 0.080, 0.16, P.gold);
    for (let i = 0; i < 18; i++) decalY(b, -0.43 + i * 0.031, 0.0415, 1.60, 0.014, 0.13, P.gold2);
    for (let i = 0; i < 4; i++) decalY(b, 0.19 + i * 0.04, 0.0415, 1.60, 0.014, 0.13, P.gold2);
    decalY(b, 0, 0.0255, 1.52, 0.90, 0.04, P.board2);

    b.part('heat', 'Dissipateur (optionnel)', "Un dissipateur en aluminium colle au SSD pour limiter la baisse de débit (throttling). Sur les cartes mères récentes, il est souvent intégré.", [0.0, 0.72, 0.82]);
    addBox(b, 0, 0.62, 0.0, 0.64, 0.035, 2.30, P.dark);
    addBox(b, 0, 0.606, 1.175, 0.68, 0.065, 0.05, P.blue);
    addBox(b, 0, 0.606, -1.175, 0.68, 0.065, 0.05, P.blue);
    decalY(b, 0.0, 0.6385, 0.20, 0.46, 1.20, P.slate2);
    decalY(b, 0.0, 0.6395, 0.62, 0.30, 0.07, P.blue);
    decalY(b, 0.0, 0.6395, 0.49, 0.36, 0.05, P.pale);
    decalY(b, 0.0, 0.6395, 0.38, 0.26, 0.03, P.steel);
    decalY(b, 0.0, 0.6395, 0.30, 0.32, 0.03, P.steel);
    decalY(b, 0.0, 0.6395, 0.22, 0.20, 0.03, P.steel);
    decalY(b, 0.0, 0.6395, -0.52, 0.22, 0.22, P.blue);
    decalY(b, 0.0, 0.6395, -0.52, 0.11, 0.11, P.pale);
    decalY(b, 0.0, 0.6395, -0.86, 0.40, 0.04, P.slate);
    for (const cz of [-1.02, 0.98]) decalY(b, 0.0, 0.6385, cz, 0.50, 0.03, P.slate);
    return { b };
}


// ---------- Éléments communs aux scènes boîtier ----------
// Boîtier tour ATX vu de trois quarts : paroi avant ouverte, panneau latéral droit retiré.
function addTowerCase(b) {
    for (const sx of [-1.16, 1.16]) for (const sz of [-2.2, 2.2]) {
        addBox(b, sx, 0, sz, 0.06, 4.4, 0.06, P.slate);                    // montants
    }
    addBox(b, 0, 2.245, 0, 2.44, 0.09, 4.53, P.slate);                     // toit
    addBox(b, 0, 2.30, 0, 2.10, 0.028, 4.0, P.slate2);                     // plaque de toit
    addBox(b, 0, -2.245, 0, 2.44, 0.09, 4.53, P.slate);                    // plancher
    addBox(b, 0, 0, -2.245, 2.30, 4.30, 0.045, P.slate2);                  // panneau arrière
    addBox(b, -1.215, 0, 0, 0.035, 4.30, 4.40, P.slate);                   // panneau latéral fermé
    addBox(b, 0, 2.08, 2.21, 2.32, 0.17, 0.06, P.slate);                   // traverse avant haute
    addBox(b, 0, -2.08, 2.21, 2.32, 0.17, 0.06, P.slate);                  // traverse avant basse
    for (const sx of [-0.85, 0.85]) for (const sz of [-1.75, 1.75]) {
        addBox(b, sx, -2.33, sz, 0.36, 0.09, 0.36, P.black);               // pieds
    }
    // bouton power, USB et audio sur le toit
    addCyl(b, 0.84, 2.33, 1.80, 0.085, 0.04, 'y', P.blue2, { n: 16, capColor: P.blue });
    for (const ux of [0.52, 0.36]) {
        addBox(b, ux, 2.322, 1.80, 0.11, 0.03, 0.06, P.black);
        decalY(b, ux, 2.338, 1.80, 0.08, 0.03, P.steel);
    }
    addCyl(b, 0.16, 2.325, 1.80, 0.05, 0.03, 'y', P.black, { n: 12, capColor: P.chip });
}

function addFrontFan(b, y) {
    addFan(b, 0, y, 2.13, 0.47, 'z', {
        square: true, thick: 0.14, depth: 0.10, blades: 9,
        frame: P.dark, blade: P.blue2, hub: P.silver, cap: P.blue, cap2: P.pale, screw: P.slate2
    });
}

function addBoard(b) {
    addBox(b, -1.08, 0.50, -0.90, 0.07, 3.00, 2.40, P.board);              // PCB
    // blindage E/S
    addBox(b, -0.98, 1.74, -1.93, 0.20, 0.48, 0.32, P.dark);
    addBox(b, -0.98, 2.005, -1.93, 0.20, 0.05, 0.32, P.blue);
    addBox(b, -0.877, 1.74, -1.93, 0.02, 0.36, 0.26, P.slate2);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) {
        decalX(b, -0.8655, 1.84 - r * 0.13, -2.01 + i * 0.08, 0.075, 0.055, P.black);
        decalX(b, -0.864, 1.84 - r * 0.13, -2.01 + i * 0.08, 0.04, 0.03, P.gold);
    }
    // radiateur VRM
    addBox(b, -1.00, 1.36, -1.87, 0.11, 0.56, 0.18, P.slate);
    decalX(b, -0.944, 1.36, -1.86, 0.42, 0.035, P.blue);
    // socket + processeur
    addBox(b, -1.01, 1.05, -1.45, 0.09, 0.64, 0.64, P.dark);
    addBox(b, -0.955, 1.05, -1.45, 0.035, 0.72, 0.72, P.steel);
    addBox(b, -0.935, 1.05, -1.45, 0.05, 0.46, 0.46, P.silver);
    // 4 slots RAM, 2 barrettes installées
    for (let i = 0; i < 4; i++) {
        const sz = -0.62 + i * 0.18;
        addBox(b, -1.00, 0.72, sz, 0.10, 1.58, 0.12, P.dark);
        addBox(b, -1.00, 1.56, sz, 0.11, 0.10, 0.09, i % 2 ? P.light : P.blue);
    }
    for (const sz of [-0.44, -0.08]) {
        addBox(b, -0.59, 0.72, sz, 0.86, 1.52, 0.05, P.pcb);
        addBox(b, -0.58, 0.72, sz, 0.80, 1.44, 0.085, P.ice);
        addBox(b, -0.56, 1.45, sz, 0.74, 0.09, 0.13, P.blue);
        addBox(b, -0.56, 1.505, sz, 0.76, 0.035, 0.155, P.pale);
    }
    // chipset
    addBox(b, -0.99, -0.50, -1.40, 0.10, 0.50, 0.50, P.slate);
    decalX(b, -0.938, -0.50, -1.40, 0.32, 0.32, P.blue);
    decalX(b, -0.937, -0.50, -1.40, 0.16, 0.16, P.pale);
    // SSD M.2
    addBox(b, -0.99, -0.08, -1.40, 0.09, 0.24, 0.95, P.slate2);
    decalX(b, -0.944, -0.08, -1.30, 0.16, 0.48, P.blue);
    decalX(b, -0.943, -0.08, -1.44, 0.09, 0.16, P.pale);
    // slot PCIe x16
    addBox(b, -1.00, -0.84, -1.42, 0.10, 0.12, 1.30, P.silver);
    decalX(b, -0.949, -0.84, -1.22, 0.05, 0.40, P.gold);
    // connecteur 24 broches
    addBox(b, -0.99, 0.55, 0.20, 0.15, 0.85, 0.14, P.dark);
    decalX(b, -0.914, 0.55, 0.20, 0.72, 0.055, P.slate2);
    decalX(b, -0.9125, 0.55, 0.20, 0.72, 0.03, P.gold);
}

function addTowerCooler(b, cy, cz) {
    addBox(b, -0.905, cy, cz, 0.15, 0.44, 0.50, P.silver);                 // base
    for (const dy of [-0.13, 0.13]) for (const dz of [-0.19, 0.19]) {
        addCyl(b, -0.22, cy + dy, cz + dz, 0.04, 1.42, 'x', P.steel, { n: 8 });
    }
    for (let i = 0; i < 10; i++) {                                          // ailettes
        addBox(b, -0.70 + i * 0.115, cy, cz, 0.035, 1.12, 1.00, i % 2 ? P.light : P.silver);
    }
    addBox(b, -0.18, cy + 0.57, cz, 1.10, 0.028, 0.07, P.blue);            // filet bleu sur les ailettes
    addFan(b, -0.16, cy, cz + 0.61, 0.44, 'z', {
        square: true, thick: 0.20, depth: 0.11, blades: 9,
        frame: P.dark, blade: P.blue2, hub: P.silver, cap: P.blue, cap2: P.pale, screw: P.slate2
    });
}

function addInstalledGpu(b) {
    addBox(b, -0.32, -0.86, -0.72, 1.26, 0.05, 2.50, P.pcb);               // PCB
    addBox(b, -0.32, -0.825, -0.72, 1.30, 0.035, 2.56, P.slate);           // backplate
    addBox(b, -0.32, -0.975, -0.72, 1.32, 0.20, 2.60, P.dark);             // shroud
    addBox(b, 0.343, -0.975, -0.72, 0.016, 0.045, 2.16, P.blue);           // filet bleu
    addBox(b, -0.32, -0.975, 0.586, 1.08, 0.045, 0.016, P.blue);
    addBox(b, 0.33, -0.82, 0.22, 0.14, 0.11, 0.26, P.dark);                // connecteur d'alim
    decalX(b, 0.401, -0.82, 0.22, 0.075, 0.17, P.gold);
    addBox(b, -0.32, -0.74, -2.075, 1.30, 0.64, 0.035, P.silver);          // équerre
    for (const fz of [-1.46, -0.72, 0.02]) {
        // Ventilateurs à plat sous la coque (y = -1,075), comme des ouvertures de la carte.
        addFanDecal(b, -0.32, -1.075, fz, 0.36, 'y', -1, {
            well: P.black, ring: P.slate2, blade: P.blue2, hub: P.silver, cap: P.blue, cap2: P.pale, blades: 9
        });
    }
}

function addInstalledPsu(b) {
    addBox(b, -0.30, -1.82, -1.25, 1.50, 0.78, 1.60, P.dark);              // caisson
    addBox(b, 0.457, -1.82, -1.25, 0.014, 0.46, 0.84, P.pale);             // étiquette
    decalX(b, 0.466, -1.66, -1.20, 0.07, 0.62, P.slate);
    decalX(b, 0.466, -1.74, -1.32, 0.03, 0.28, P.blue);
    decalX(b, 0.466, -1.80, -1.36, 0.025, 0.20, P.slate2);
    for (let i = 0; i < 3; i++) {
        decalX(b, 0.466, -1.89 - i * 0.045, -1.32, 0.025, 0.30, P.ice);
        decalX(b, 0.466, -1.89 - i * 0.045, -1.08, 0.025, 0.10, P.blue2);
    }
    addBox(b, -0.28, -1.82, -0.445, 1.40, 0.60, 0.02, P.black);            // panneau modulaire
    for (const [cx, cw] of [[-0.85, 0.24], [-0.55, 0.24], [-0.22, 0.26], [0.10, 0.26], [0.36, 0.22]]) {
        for (const cy of [-1.68, -1.86]) {
            decalZ(b, cx, cy, -0.434, cw, 0.11, P.slate);
            decalZ(b, cx, cy, -0.433, cw - 0.05, 0.07, P.dark);
            decalZ(b, cx, cy, -0.432, cw - 0.09, 0.03, P.gold);
        }
    }
    addBox(b, -0.30, -1.42, -1.25, 1.40, 0.02, 0.9, P.slate2);            // arête
}

function addAio(b) {
    addBox(b, -0.92, 1.05, -1.45, 0.27, 0.60, 0.60, P.dark);               // bloc pompe
    addBox(b, -0.77, 1.05, -1.45, 0.03, 0.46, 0.46, P.slate2);
    addCyl(b, -0.75, 1.05, -1.45, 0.17, 0.035, 'x', P.blue2, { n: 18, capColor: P.blue });
    addCyl(b, -0.73, 1.05, -1.45, 0.08, 0.02, 'x', P.pale, { n: 12 });
    // tubes
    for (const zs of [[-1.56, -1.52, -1.46, -1.44], [-1.39, -1.36, -1.32, -1.28]]) {
        const t = [
            [-0.78, 1.22, zs[0]],
            [-0.70, 1.45, zs[1]],
            [-0.54, 1.68, zs[2]],
            [-0.40, 1.89, zs[3]]
        ];
        for (let i = 0; i < t.length - 1; i++) addSeg(b, t[i], t[i + 1], 0.055, P.slate2, 8);
        addCyl(b, -0.78, 1.20, zs[0], 0.065, 0.10, 'y', P.steel, { n: 10 });
    }
    // radiateur sur le toit
    addBox(b, -0.25, 2.03, -0.40, 1.20, 0.28, 2.05, P.slate2);
    addBox(b, -0.25, 2.03, -1.48, 1.24, 0.32, 0.10, P.dark);
    addBox(b, -0.25, 2.03, 0.68, 1.24, 0.32, 0.10, P.dark);
    addBox(b, 0.37, 2.03, -0.40, 0.03, 0.08, 1.80, P.blue);
    for (let i = 0; i < 7; i++) decalX(b, 0.352, 2.03, -1.15 + i * 0.25, 0.24, 0.03, P.slate);
    for (const fz of [-0.95, 0.15]) {
        // Ventilateurs à plat sous le radiateur (y = 1,89).
        addFanDecal(b, -0.25, 1.89, fz, 0.42, 'y', -1, {
            well: P.black, ring: P.dark, blade: P.blue2, hub: P.silver, cap: P.blue, cap2: P.pale, blades: 9
        });
    }
}

/* ---------- PC complet ---------- */
function sceneRig() {
    const b = new Builder();

    b.part('case', 'Boîtier et ventilation', "Le boîtier loge les pièces et organise l'air : trois ventilateurs à l'avant font entrer l'air frais, celui de l'arrière l'évacue. Vérifie la taille (ATX, mATX, ITX) et la longueur maxi de la carte graphique.", [-0.55, 2.33, 1.55]);
    addTowerCase(b);
    addFrontFan(b, 1.44);
    addFrontFan(b, 0.16);
    addFrontFan(b, -1.12);

    b.part('mb', 'Carte mère', "Elle relie tous les composants : socket du processeur, slots mémoire, PCIe, M.2, alimentation. Son format et son chipset doivent être compatibles avec le CPU et le boîtier.", [-0.92, -0.15, -1.95]);
    addBoard(b);

    b.part('cpu', 'Processeur (sous le ventirad)', "Le processeur exécute les calculs. Il est fixé sur le socket de la carte mère et refroidi par le ventirad posé dessus.", [-0.95, 1.42, -1.80]);
    b.part('cool', 'Ventirad processeur', "Un dissipateur à ailettes et son ventilateur évacuent la chaleur du processeur vers l'arrière du boîtier.", [-0.16, 1.05, -0.66]);
    addTowerCooler(b, 1.05, -1.45);

    b.part('ram', 'Mémoire RAM', "Deux barrettes DDR5 en dual channel : 16 ou 32 Go suffisent pour jouer, 32 Go et plus pour la création.", [-0.20, 1.50, -0.26]);
    b.part('ssd', 'SSD NVMe M.2', "Un SSD au format M.2 fixé directement sur la carte mère : démarrage et chargements rapides, sans câble.", [-0.935, -0.08, -1.22]);
    b.part('gpu', 'Carte graphique', "Elle calcule les images du jeu. Elle se branche sur le slot PCIe x16 et demande un connecteur d'alimentation dédié.", [0.30, -0.82, 0.42]);
    addInstalledGpu(b);

    b.part('psu', "Alimentation", "Elle transforme le 220 V en courant continu pour tous les composants. Sa puissance (en watts) dépend surtout du processeur et de la carte graphique.", [0.47, -1.82, -1.0]);
    addInstalledPsu(b);

    b.part('exhaust', "Ventilateur arrière", "Il extrait l'air chaud rejeté par le ventirad et la carte graphique.", [0.05, 1.62, -2.18]);
    // Ventilateur d'extraction à plat sur la face intérieure du panneau arrière (z = -2,2225).
    addFanDecal(b, 0.05, 1.30, -2.2225, 0.44, 'z', 1, {
        square: true, blades: 9,
        frame: P.dark, blade: P.sky, hub: P.silver, cap: P.blue, cap2: P.pale, screw: P.slate2
    });
    return { b };
}

function addCustomLoop(b) {
    // Bloc processeur (watercooling custom / aqua)
    addBox(b, -0.86, 1.05, -1.45, 0.22, 0.54, 0.54, P.dark);
    addBox(b, -0.735, 1.05, -1.45, 0.03, 0.42, 0.42, P.ice);
    addCyl(b, -0.71, 1.05, -1.45, 0.13, 0.03, 'x', P.blue2, { n: 18, capColor: P.blue });
    addCyl(b, -0.69, 1.05, -1.45, 0.06, 0.02, 'x', P.pale, { n: 12 });
    for (const fz of [-1.33, -1.57]) addCyl(b, -0.86, 1.36, fz, 0.055, 0.12, 'y', P.steel, { n: 10 });
    // Réservoir-pompe vertical
    addBox(b, 0.74, -0.50, 0.35, 0.38, 0.22, 0.38, P.dark);
    addCyl(b, 0.74, -0.43, 0.35, 0.11, 0.03, 'y', P.blue2, { n: 14, capColor: P.blue });
    addCyl(b, 0.74, 0.28, 0.35, 0.20, 1.18, 'y', P.ice, { n: 18, capColor: P.steel });
    addCyl(b, 0.74, 0.10, 0.35, 0.13, 0.86, 'y', P.blue2, { n: 16, capColor: P.blue });
    for (const ry of [-0.31, 0.87]) addCyl(b, 0.74, ry, 0.35, 0.22, 0.05, 'y', P.steel, { n: 18 });
    addCyl(b, 0.74, 0.92, 0.35, 0.05, 0.10, 'y', P.steel, { n: 10 });
    addCyl(b, 0.74, -0.36, 0.62, 0.05, 0.10, 'z', P.steel, { n: 10 });
    // Radiateur sur le toit
    addBox(b, -0.25, 2.03, -0.40, 1.20, 0.28, 2.05, P.slate2);
    addBox(b, -0.25, 2.03, -1.48, 1.24, 0.32, 0.10, P.dark);
    addBox(b, -0.25, 2.03, 0.68, 1.24, 0.32, 0.10, P.dark);
    addBox(b, 0.37, 2.03, -0.40, 0.03, 0.08, 1.80, P.blue);
    for (let i = 0; i < 7; i++) decalX(b, 0.352, 2.03, -1.15 + i * 0.25, 0.24, 0.03, P.slate);
    for (const fz of [-0.95, 0.15]) {
        addFanDecal(b, -0.25, 1.89, fz, 0.42, 'y', -1, {
            well: P.black, ring: P.dark, blade: P.blue2, hub: P.silver, cap: P.blue, cap2: P.pale, blades: 9
        });
    }
    // Tubes : bloc CPU -> radiateur
    const tubeA = [[-0.86, 1.42, -1.33], [-0.86, 1.66, -1.30], [-0.58, 1.86, -1.22], [-0.25, 1.90, -1.15]];
    for (let i = 0; i < tubeA.length - 1; i++) addSeg(b, tubeA[i], tubeA[i + 1], 0.05, P.slate2, 8);
    // Tubes : bloc CPU -> réservoir
    const tubeB = [[-0.86, 1.42, -1.57], [-0.86, 1.58, -1.62], [-0.30, 1.72, -0.55], [0.30, 1.22, 0.10], [0.74, 0.98, 0.35]];
    for (let i = 0; i < tubeB.length - 1; i++) addSeg(b, tubeB[i], tubeB[i + 1], 0.05, P.slate2, 8);
    // Tubes : pompe -> radiateur
    const tubeC = [[0.74, -0.34, 0.68], [0.62, -0.10, 0.86], [0.34, 0.85, 0.78], [0.05, 1.70, 0.60], [-0.25, 1.90, 0.42]];
    for (let i = 0; i < tubeC.length - 1; i++) addSeg(b, tubeC[i], tubeC[i + 1], 0.05, P.slate2, 8);
}

/* ---------- Flux d'air ---------- */
function sceneAirflow(m) {
    const b = new Builder();

    b.part('intake', 'Ventilateurs d\'entrée', "Trois ventilateurs à l'avant aspirent l'air frais (en bleu) et le poussent dans le boîtier. Le débit (en m³/h) et le bruit (en dB) varient selon les modèles.", [0.0, 2.0, 2.2]);
    addTowerCase(b);
    addFrontFan(b, 1.44);
    addFrontFan(b, 0.16);
    addFrontFan(b, -1.12);

    b.part('mobo', 'Carte mère', "Support de tous les composants, elle reçoit aussi le SSD M.2, la RAM et les cartes d'extension.", [-0.94, 1.36, -1.86]);
    addBox(b, -1.08, 0.50, -0.90, 0.07, 3.00, 2.40, P.board);
    addBox(b, -1.02, 1.74, -1.93, 0.16, 0.48, 0.32, P.dark);
    addBox(b, -1.03, 1.05, -1.45, 0.12, 0.72, 0.72, P.steel);
    addBox(b, -1.025, 1.36, -1.86, 0.09, 0.56, 0.20, P.slate);
    for (const sz of [-0.44, -0.08]) {
        addBox(b, -0.59, 0.72, sz, 0.86, 1.52, 0.05, P.pcb);
        addBox(b, -0.58, 0.72, sz, 0.80, 1.44, 0.085, P.ice);
        addBox(b, -0.58, 1.46, sz, 0.82, 0.09, 0.105, P.blue);
    }
    addBox(b, -0.99, -0.50, -1.40, 0.10, 0.50, 0.50, P.slate);

    b.part('gpu', 'Carte graphique', "Elle chauffe beaucoup : ses ventilateurs prennent l'air frais par le bas et le rejettent sur les côtés et vers l'arrière.", [0.30, -0.82, 0.42]);
    addInstalledGpu(b);

    b.part('psu', "Alimentation", "Son ventilateur prend l'air frais sous le boîtier et l'évacue derrière : elle ne participe pas au refroidissement du reste du PC.", [0.47, -1.82, -1.0]);
    addInstalledPsu(b);

    const coolDesc = m === 'aqua'
        ? "Le watercooling custom (aqua) fait circuler le liquide entre le bloc du processeur, le radiateur du toit et le réservoir-pompe : la chaleur s'évacue par le haut."
        : m === 'aio'
            ? "Le watercooling AIO transporte la chaleur du processeur par deux tubes jusqu'à un radiateur monté sur le toit, ventilé vers l'extérieur."
            : "Le ventirad aspire l'air frais, le fait passer entre ses ailettes pour refroidir le processeur, puis l'air chaud part vers l'arrière.";
    b.part('cpu', "Refroidissement du processeur", coolDesc,
        m === 'aqua' ? [0.60, 0.75, 0.35] : m === 'aio' ? [-0.25, 2.0, 0.5] : [-0.16, 1.63, -0.74]);
    if (m === 'aqua') addCustomLoop(b); else if (m === 'aio') addAio(b); else addTowerCooler(b, 1.05, -1.45);

    b.part('exhaust', 'Extraction de l\'air chaud', "Le ventilateur arrière (et le radiateur sur le toit en AIO ou en watercooling custom) évacue l'air chaud. L'air entre par l'avant ou le bas, il sort par l'arrière et le haut.", [0.05, 1.62, -2.18]);
    // Ventilateur d'extraction à plat sur la face intérieure du panneau arrière (z = -2,2225).
    addFanDecal(b, 0.05, 1.30, -2.2225, 0.44, 'z', 1, {
        square: true, blades: 9,
        frame: P.dark, blade: P.red, hub: P.silver, cap: P.red, cap2: P.pale, screw: P.slate2
    });

    // Trajets de l'air : bleu à l'entrée, rouge à la sortie
    if (m === 'air') {
        b.path([[0, -1.12, 2.62], [0, -1.12, 1.9], [-0.1, -1.16, 1.0], [-0.25, -1.16, 0.1], [0.0, -0.75, -1.05], [0.2, 0.15, -1.55], [0.1, 0.95, -1.85], [0.05, 1.25, -2.55]], P.blue, { count: 5, speed: 0.13 });
        b.path([[0, 0.16, 2.62], [0, 0.16, 1.9], [-0.15, 0.32, 1.0], [-0.42, 0.7, 0.15], [-0.4, 0.98, -0.65], [-0.16, 1.05, -1.05], [-0.12, 1.18, -1.75], [0.02, 1.28, -2.55]], P.blue, { count: 5, speed: 0.15 });
        b.path([[0, 1.44, 2.62], [0, 1.44, 1.9], [-0.05, 1.62, 1.05], [-0.1, 1.78, 0.2], [0.0, 2.0, -0.45], [0.1, 2.32, -0.9], [0.15, 2.55, -1.4]], P.blue, { count: 5, speed: 0.14 });
    } else {
        b.path([[0, -1.12, 2.62], [0, -1.12, 1.9], [-0.1, -1.16, 1.0], [-0.25, -1.16, 0.1], [0.0, -0.75, -1.05], [0.2, 0.15, -1.55], [0.1, 0.95, -1.85], [0.05, 1.25, -2.55]], P.blue, { count: 5, speed: 0.13 });
        b.path([[0, 0.16, 2.62], [0, 0.16, 1.9], [-0.2, 0.34, 1.0], [-0.48, 0.72, 0.15], [-0.44, 0.98, -0.8], [-0.35, 1.35, -1.3], [-0.28, 1.7, -1.25], [-0.25, 2.05, -1.1], [-0.25, 2.62, -1.0]], P.blue, { count: 5, speed: 0.15 });
        b.path([[0, 1.44, 2.62], [0, 1.44, 1.9], [-0.08, 1.6, 1.05], [-0.2, 1.78, 0.35], [-0.25, 1.95, 0.25], [-0.25, 2.6, 0.25]], P.blue, { count: 5, speed: 0.14 });
    }
    return { b };
}

const SCENES = {
    rig: {
        build: () => sceneRig(), aria: 'PC gaming en 3D : boîtier, carte mère, CPU, RAM, carte graphique, SSD, alimentation et refroidissement.',
        yaw: -0.60, pitch: 0.22, zoom: 0.9, autoRotate: false, speed: 0.11,
        title: 'Anatomie d\'un PC gaming',
        help: 'Fais tourner le PC avec le doigt ou la souris, puis touche une pièce ou un numéro pour voir son rôle.'
    },
    cpu: {
        build: () => sceneCpu(), aria: 'Vue éclatée d\'un processeur : socket, substrat, die, capot IHS et pâte thermique.',
        yaw: -0.68, pitch: 0.38, zoom: 1.02, autoRotate: false, speed: 0.13,
        title: 'Vue éclatée d\'un processeur',
        help: 'Le capot est soulevé pour montrer la puce dessous. Touche une pièce ou fais tourner la vue avec le doigt ou la souris.',
        extra: '<div class="mini-rows"><p class="mini-title">Selon l\'usage</p><p><b>Gaming :</b> cache et cœurs rapides (Ryzen 5/7 X3D, Core i5/i7).</p><p><b>Création, 3D :</b> plus de cœurs utiles (Ryzen 7/9, Core i7/i9).</p><p><b>Bureautique :</b> un modèle récent d\'entrée de gamme suffit.</p></div>'
    },
    ram: {
        build: m => sceneRam(m), defaultMode: 'dimm',
        toggle: { a: 'dimm', b: 'sodimm', initial: 'Voir une SODIMM (portable)', alt: 'Voir une DIMM (PC fixe)', title: 'Basculer entre RAM DIMM (PC fixe) et SODIMM (portable)' },
        aria: 'Deux barrettes de mémoire RAM en 3D, au format DIMM pour PC fixe ou SODIMM pour ordinateur portable : dissipateur, puces DRAM, contacts et étiquette.',
        yaw: -0.42, pitch: 0.3, zoom: 1.14, autoRotate: false, speed: 0.12,
        title: 'Lire une barrette de RAM : DIMM (PC fixe) ou SODIMM (portable)',
        help: 'Deux barrettes DIMM de PC fixe ; le bouton en haut à droite montre une SODIMM de portable. Touche une pièce ou un numéro.',
        extra: '<div class="mini-rows"><p class="mini-title">Latence réelle = CL × 2000 ÷ fréquence</p><div class="mini-bar"><span>DDR5-6000 CL30</span><i style="width:80%"></i><b>10,0 ns</b></div><div class="mini-bar"><span>DDR5-6000 CL36</span><i class="soft" style="width:96%"></i><b>12,0 ns</b></div><div class="mini-bar"><span>DDR4-3200 CL16</span><i style="width:80%"></i><b>10,0 ns</b></div><p class="mini-foot">Plus le chiffre est bas, plus la RAM répond vite.</p></div>'
    },
    motherboard: {
        build: () => sceneMotherboard(), aria: 'Carte mère en 3D : socket, VRM, slots RAM, PCIe x16, M.2, chipset, alimentation et ports arrière.',
        yaw: -0.4, pitch: 0.48, zoom: 1.2, autoRotate: false, speed: 0.1,
        title: 'Les zones de la carte mère',
        help: 'Fais tourner la carte avec le doigt ou la souris, puis touche une zone ou un numéro pour savoir à quoi elle sert.'
    },
    gpu: {
        build: () => sceneGpu(), aria: 'Carte graphique en 3D : ventilateurs, GPU et VRAM, PCIe x16, connecteur d\'alimentation, sorties vidéo et backplate.',
        yaw: -0.52, pitch: 0.26, zoom: 1.06, autoRotate: false, speed: 0.14,
        title: 'Anatomie d\'une carte graphique',
        help: 'Fais tourner la carte avec le doigt ou la souris, puis touche une pièce ou un numéro.'
    },
    psu: {
        build: () => scenePsu(), aria: 'Alimentation PC en 3D : ventilateur, prise secteur, connecteurs modulaires et étiquette.',
        yaw: -0.82, pitch: 0.46, zoom: 1.06, autoRotate: false, speed: 0.13,
        title: 'Anatomie d\'une alimentation',
        help: 'Fais tourner l\'alimentation avec le doigt ou la souris, puis touche une pièce pour voir son rôle.'
    },
    airflow: {
        build: m => sceneAirflow(m), defaultMode: 'air', animate: true,
        toggle: {
            a: 'air', b: 'aio', initial: 'Watercooling AIO', alt: 'Ventirad',
            states: [
                { mode: 'air', label: 'Watercooling AIO' },
                { mode: 'aio', label: 'Watercooling custom (aqua)' },
                { mode: 'aqua', label: 'Ventirad' }
            ],
            title: 'Basculer entre ventirad, watercooling AIO et watercooling custom (aqua)'
        },
        aria: 'Circulation de l\'air dans un boîtier de PC en 3D, avec un ventirad, un watercooling AIO ou un watercooling custom (aqua).',
        yaw: -0.6, pitch: 0.26, zoom: 0.9, autoRotate: false, speed: 0.09,
        title: 'Flux d\'air dans le boîtier',
        help: 'Bleu = air frais, rouge = air chaud. Fais tourner la vue avec le doigt ou la souris et essaie le bouton Ventirad / AIO / Aqua.'
    },
    ssd: {
        build: () => sceneSsd(), aria: 'Vue éclatée d\'un SSD NVMe M.2 : puces NAND, contrôleur, cache DRAM, connecteur clé M et dissipateur.',
        yaw: -0.58, pitch: 0.52, zoom: 0.9, autoRotate: false, speed: 0.13,
        title: 'Anatomie d\'un SSD NVMe M.2',
        help: 'Le dissipateur est soulevé pour montrer les composants. Touche une pièce ou fais tourner la vue.',
        extra: '<div class="mini-rows"><p class="mini-title">Format M.2 2280</p><p><b>22 mm de large, 80 mm de long.</b> Se fixe sur la carte mère, sans câble.</p><p><b>PCIe 4.0 :</b> jusqu\'à 7 Go/s · <b>PCIe 5.0 :</b> jusqu\'à 14 Go/s.</p></div>'
    }
};


/* ---------- Modules interactifs (sans 3D) ---------- */
function renderPrebuilt(el) {
    el.className = 'figw figw-compare';
    el.innerHTML = `
        <div class="cmp-card cmp-old">
            <div class="cmp-head"><span class="cmp-title">PC pré-monté</span><span class="cmp-price">1 500 €</span></div>
            <div class="cmp-bar">
                <span class="cmp-seg cmp-seg-parts" style="width:84%">Pièces ≈ 1 250 €</span>
                <span class="cmp-seg cmp-seg-margin" style="width:16%">Marge</span>
            </div>
            <ul class="cmp-list">
                <li class="bad"><b>Marge de 100 à 300 €</b> incluse dans le prix.</li>
                <li class="bad"><b>Alimentation, carte mère, SSD</b> souvent non détaillés.</li>
                <li class="bad"><b>Ventirad d'origine</b> souvent bruyant.</li>
                <li class="bad"><b>Modèle exact des pièces</b> difficile à vérifier.</li>
                <li class="bad"><b>Garantie du PC entier</b> souvent limitée à 2 ans.</li>
            </ul>
        </div>
        <div class="cmp-card cmp-new">
            <div class="cmp-head"><span class="cmp-title">PC monté soi-même</span><span class="cmp-price">1 500 €</span></div>
            <div class="cmp-bar">
                <span class="cmp-seg cmp-seg-blue" style="width:100%">100 % du budget dans les pièces choisies</span>
            </div>
            <ul class="cmp-list">
                <li class="good"><b>Chaque pièce</b> est choisie et vérifiée.</li>
                <li class="good"><b>Compatibilité contrôlée</b> avant l'achat par le configurateur.</li>
                <li class="good"><b>Prix comparés</b> chez les boutiques suivies.</li>
                <li class="good"><b>Chaque pièce garde</b> sa garantie et sa facture, jusqu'à 10 ans sur certaines alimentations.</li>
            </ul>
        </div>`;
}

function renderUltra(el) {
    el.className = 'figw figw-ultra';
    el.innerHTML = `
        <div class="ultra-card">
            <div class="ultra-head"><span class="ultra-kicker">Bureau</span><h3>Core Ultra 200S</h3><span class="ultra-pill">DDR5 uniquement</span></div>
            <p class="ultra-sub">Socket LGA1851 · 200S et 200S Plus</p>
            <div class="ultra-opt good">
                <div class="ultra-sticks"><i></i><i></i></div>
                <div><strong>2 barrettes (1 par canal) : conseillé</strong><span>UDIMM 5600 MT/s · CUDIMM 6400 MT/s · XMP au-delà</span></div>
            </div>
            <div class="ultra-opt bad">
                <div class="ultra-sticks four"><i></i><i></i><i></i><i></i></div>
                <div><strong>4 barrettes : la vitesse retombe</strong><span>Environ 4400 à 4800 MT/s selon Intel, même en XMP</span></div>
            </div>
            <p class="ultra-note">Aucune carte LGA1851 n'accepte de DDR4. UDIMM = DDR5 classique, CUDIMM = DDR5 avec puce d'horloge (CKD).</p>
        </div>
        <div class="ultra-card">
            <div class="ultra-head"><span class="ultra-kicker">Portables</span><h3>Core Ultra</h3></div>
            <p class="ultra-sub">La mémoire dépend de la famille de processeur</p>
            <div class="ultra-row"><span class="ultra-tag">200V</span><div><strong>Lunar Lake : LPDDR5X soudée</strong><span>Aucun slot : la capacité se choisit à l'achat</span></div></div>
            <div class="ultra-row"><span class="ultra-tag">200H / U</span><div><strong>SO-DIMM DDR5, LPDDR5X ou LPCAMM2</strong><span>Selon le modèle, jusqu'à 96 Go en DDR5</span></div></div>
            <div class="ultra-row"><span class="ultra-tag">200HX</span><div><strong>SO-DIMM DDR5-5600, CSODIMM 6400</strong><span>Portables gamers : souvent 2 slots, jusqu'à 96 Go</span></div></div>
            <p class="ultra-note">Vérifie la liste QVL de la carte mère pour la fréquence XMP et les kits CUDIMM compatibles.</p>
        </div>`;
}

function renderSsd(el) {
    el.className = 'figw figw-ssd';
    const rows = [
        ['HDD mécanique', 'SATA · 3,5 pouces · archivage, sauvegardes', 150, '100 à 200 Mo/s', 8, 'grey', 'hdd'],
        ['SSD SATA', 'SATA · 2,5 pouces · PC secondaire, jeux', 550, '≈ 550 Mo/s maximum', 14, 'sky', 'sata'],
        ['SSD NVMe PCIe 3.0', 'M.2 · système, jeux', 3500, '≈ 3 500 Mo/s', 38, 'blue', 'm2'],
        ['SSD NVMe PCIe 4.0', 'M.2 · le meilleur rapport prix/vitesse', 7000, '≈ 7 000 Mo/s', 58, 'blue', 'm2'],
        ['SSD NVMe PCIe 5.0', 'M.2 · gros fichiers, création', 14000, 'jusqu\'à 14 000 Mo/s et plus', 100, 'navy', 'm2']
    ];
    el.innerHTML = '<div class="ssd-chart">' + rows.map(r => `
        <div class="ssd-row">
            <span class="ssd-icon icon-${r[6]} tone-${r[5]}"><i></i></span>
            <div class="ssd-main">
                <div class="ssd-line"><strong>${r[0]}</strong><b>${r[3]}</b></div>
                <span class="ssd-sub">${r[1]}</span>
                <div class="ssd-track"><i class="ssd-bar tone-${r[5]}" style="--w:${r[4]}%"></i></div>
            </div>
        </div>`).join('') + '</div><p class="figw-note">Débits séquentiels, ordres de grandeur. En jeu, le saut le plus visible est entre le HDD et le SSD.</p>';
    const chart = el.querySelector('.ssd-chart');
    const io = new IntersectionObserver(entries => {
        for (const entry of entries) if (entry.isIntersecting) { chart.classList.add('in'); io.disconnect(); }
    }, { threshold: 0.25 });
    io.observe(chart);
}

function renderPsuCalc(el) {
    el.className = 'figw figw-psu';
    const cpus = [
        ['Ryzen 5 5600 / Core i5 (65 W)', 65, 125],
        ['Ryzen 7 / Core i7 (100 W en jeu)', 100, 190],
        ['Ryzen 9 / Core i9 (130 W en jeu)', 130, 250]
    ];
    const gpus = [
        ['RTX 5060 / RX 9060 XT (150 W)', 150],
        ['RTX 5070 (250 W)', 250],
        ['RTX 5070 Ti / RTX 5080 (330 W)', 330],
        ['RTX 5090 (575 W)', 575]
    ];
    const steps = [450, 550, 650, 750, 850, 1000, 1200, 1500];
    el.innerHTML = `
        <div class="psu-grid">
            <div class="psu-form">
                <label class="psu-field"><span>Processeur</span><select id="psu-cpu">${cpus.map((c, i) => `<option value="${i}">${c[0]}</option>`).join('')}</select></label>
                <label class="psu-field"><span>Carte graphique</span><select id="psu-gpu">${gpus.map((g, i) => `<option value="${i}"${i === 1 ? ' selected' : ''}>${g[0]}</option>`).join('')}</select></label>
                <label class="psu-field"><span>Autres composants <b id="psu-rest-val">60 W</b></span><input id="psu-rest" type="range" min="40" max="120" step="5" value="60"></label>
                <p class="psu-hint">Carte mère, RAM, SSD, ventilateurs et périphériques.</p>
            </div>
            <div class="psu-result">
                <div class="psu-big"><span>Alimentation conseillée</span><strong id="psu-rec">750 W</strong></div>
                <div class="psu-stats">
                    <div><span>En jeu</span><b id="psu-game">—</b></div>
                    <div><span>Au pic</span><b id="psu-peak">—</b></div>
                    <div><span>12 V au pic</span><b id="psu-amps">—</b></div>
                </div>
                <div class="psu-cap">
                    <div class="psu-track" id="psu-track"><i class="seg-cpu" id="seg-cpu"></i><i class="seg-gpu" id="seg-gpu"></i><i class="seg-rest" id="seg-rest"></i><span class="psu-marker" id="psu-marker"></span></div>
                    <div class="psu-legend"><span><i class="dot-cpu"></i>CPU</span><span><i class="dot-gpu"></i>GPU</span><span><i class="dot-rest"></i>Reste</span><span><i class="dot-marker"></i>Pic</span></div>
                </div>
            </div>
        </div>
        <div class="psu-extra">
            <div class="psu-box"><p class="mini-title">Connecteurs à vérifier</p><div class="psu-conn"><span><b>24 broches</b>carte mère</span><span><b>8 broches</b>CPU</span><span><b>PCIe / 12V-2x6</b>carte graphique</span></div></div>
            <div class="psu-box"><p class="mini-title">80 Plus = rendement, pas qualité</p><div class="psu-eff"><span>White</span><span>Bronze</span><span class="on">Gold</span><span>Platinum</span><span>Titanium</span></div><p class="psu-eff-note">Bronze ≈ 82–85 % · Gold 87–90 % · Platinum 90–92 % · Titanium ≈ 94 %</p></div>
        </div>`;
    const selCpu = el.querySelector('#psu-cpu'), selGpu = el.querySelector('#psu-gpu'), rest = el.querySelector('#psu-rest');
    const recEl = el.querySelector('#psu-rec'), gameEl = el.querySelector('#psu-game'), peakEl = el.querySelector('#psu-peak'), ampsEl = el.querySelector('#psu-amps');
    const restVal = el.querySelector('#psu-rest-val'), marker = el.querySelector('#psu-marker');
    const segCpu = el.querySelector('#seg-cpu'), segGpu = el.querySelector('#seg-gpu'), segRest = el.querySelector('#seg-rest');
    const update = () => {
        const cpu = cpus[Number(selCpu.value)], gpu = gpus[Number(selGpu.value)], r = Number(rest.value);
        const game = cpu[1] + gpu[1] + r;
        const peak = cpu[2] + gpu[1] + r;
        const rec = steps.find(s => s >= Math.max(game * 2, peak * 1.6)) || 1500;
        restVal.textContent = r + ' W';
        recEl.textContent = rec + ' W';
        gameEl.textContent = game + ' W';
        peakEl.textContent = peak + ' W';
        ampsEl.textContent = Math.round(peak / 12) + ' A';
        segCpu.style.width = (cpu[1] / rec * 100).toFixed(1) + '%';
        segGpu.style.width = (gpu[1] / rec * 100).toFixed(1) + '%';
        segRest.style.width = (r / rec * 100).toFixed(1) + '%';
        marker.style.left = Math.min(100, peak / rec * 100).toFixed(1) + '%';
    };
    selCpu.addEventListener('change', update);
    selGpu.addEventListener('change', update);
    rest.addEventListener('input', update);
    update();
}

function renderScreens(el) {
    el.className = 'figw figw-screens';
    const items = [
        { size: 24, res: '1080p', full: '1920 × 1080', ppp: 92, hz: '144 Hz', use: 'Jeux compétitifs, petit budget', px: 148, pp: 80, tone: 'grey' },
        { size: 27, res: '1440p', full: '2560 × 1440', ppp: 109, hz: '165–240 Hz', use: 'Le meilleur équilibre en 2026', px: 176, pp: 95, tone: 'blue', best: true },
        { size: 32, res: '4K', full: '3840 × 2160', ppp: 138, hz: '144–240 Hz', use: 'Jeu haut de gamme, création', px: 204, pp: 100, tone: 'navy' }
    ];
    el.innerHTML = '<div class="scr-grid">' + items.map(it => `
        <button type="button" class="scr-card${it.best ? ' best' : ''}" aria-pressed="false">
            <span class="scr-stage"><span class="scr-monitor" style="width:${it.px}px"><i></i></span></span>
            <span class="scr-name">${it.size} pouces · ${it.res}</span>
            <span class="scr-res">${it.full}</span>
            <span class="scr-ppp"><span><b>${it.ppp} ppp</b><i class="scr-bar tone-${it.tone}" style="width:${it.pp}%"></i></span></span>
            <span class="scr-hz"><b>${it.hz}</b> conseillé</span>
            <span class="scr-use">${it.use}</span>
        </button>`).join('') + `</div>
        <div class="scr-notes">
            <p><b>ppp (pixels par pouce) :</b> plus le chiffre est haut, plus l'image est fine. Moins de 90 ppp : pixels visibles sur le texte · 90 à 110 ppp : correct · 135 ppp et plus : très net.</p>
            <p><b>Fréquence :</b> 60 Hz bureautique → 120–144 Hz confort → 165–240 Hz compétitif → 280 Hz et plus : esport. Elle n'a d'intérêt que si la carte graphique produit assez d'images par seconde.</p>
        </div>`;
    const cards = [...el.querySelectorAll('.scr-card')];
    cards.forEach(card => card.addEventListener('click', () => {
        const on = card.classList.contains('selected');
        cards.forEach(c => { c.classList.remove('selected'); c.setAttribute('aria-pressed', 'false'); });
        if (!on) { card.classList.add('selected'); card.setAttribute('aria-pressed', 'true'); }
    }));
}

function initDocFigures() {
    const widgets = { prebuilt: renderPrebuilt, ultra: renderUltra, ssd: renderSsd, psu: renderPsuCalc, screens: renderScreens };
    for (const el of document.querySelectorAll('[data-widget]')) {
        const fn = widgets[el.dataset.widget];
        if (fn) fn(el);
    }
    for (const el of document.querySelectorAll('.fig3d[data-scene]')) {
        const state = makeFigureState(el, el.dataset.scene);
        const fig = el.closest('.doc-figure');
        const hint = fig && fig.querySelector('.doc-figure-hint');
        if (hint) hint.textContent = state && state.scene.animate ? 'Glisse pour tourner · essaie le bouton AIO · molette : zoom · Maj + glisser : déplacer' : 'Glisse pour tourner · clique une pièce · molette : zoom · Maj + glisser : déplacer';
    }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initDocFigures);
else initDocFigures();
