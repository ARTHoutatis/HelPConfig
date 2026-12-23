/* ============================================================
   Formes 3D détaillées des schémas : cylindres chanfreinés, câbles souples,
   plaques percées et ventilateurs (pales vrillées, cadre, moyeu).
   Toutes les fonctions rendent des géométries centrées sur l'origine, axe Z,
   sauf cableGeo() qui suit directement les points donnés.
   ============================================================ */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { currentLevel } from './quality.js';

const light = () => currentLevel() === 'leger';

// Prépare une géométrie pour la fusion : pas d'index, seulement position et normale.
export function bare(geo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    return g;
}

export function join(list) {
    const flat = list.map(bare);
    const g = mergeGeometries(flat, false);
    for (const f of flat) f.dispose();
    return g;
}

// Nombre de côtés d'un cylindre : au moins « n », plus pour les grands rayons.
export function sides(n, r) {
    if (light()) return r >= 0.3 ? 32 : r >= 0.1 ? 20 : r >= 0.04 ? 12 : 8;
    return Math.max(n || 0, r >= 0.3 ? 56 : r >= 0.1 ? 36 : r >= 0.04 ? 22 : 14);
}

// Cylindre (axe Y) à bords cassés : le chanfrein accroche la lumière comme une vraie pièce usinée.
export function cylinderParts(r, len, n) {
    if (light() && r < 0.12) {
        const caps = [1, -1].map(k => {
            const g = new THREE.CircleGeometry(r, n);
            g.rotateX(-k * Math.PI / 2); g.translate(0, k * len / 2, 0);
            return g;
        });
        return { side: join([new THREE.CylinderGeometry(r, r, len, n, 1, true)]), caps: join(caps) };
    }
    const c = Math.min(r * 0.14, len * 0.22, 0.02);
    const side = [new THREE.CylinderGeometry(r, r, len - 2 * c, n, 1, true)];
    const top = new THREE.CylinderGeometry(r - c, r, c, n, 1, true);
    top.translate(0, len / 2 - c / 2, 0);
    const bot = new THREE.CylinderGeometry(r, r - c, c, n, 1, true);
    bot.translate(0, -len / 2 + c / 2, 0);
    side.push(top, bot);
    const capA = new THREE.CircleGeometry(r - c, n);
    capA.rotateX(-Math.PI / 2); capA.translate(0, len / 2, 0);
    const capB = new THREE.CircleGeometry(r - c, n);
    capB.rotateX(Math.PI / 2); capB.translate(0, -len / 2, 0);
    return { side: join(side), caps: join([capA, capB]) };
}

// Câble ou tuyau souple passant par tous les points (courbe continue, bouts fermés).
export function cableGeo(points, r, n) {
    const pts = points.map(p => new THREE.Vector3(p[0], p[1], p[2]));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const radial = light() ? 6 : Math.max(8, n || 0);
    const parts = [new THREE.TubeGeometry(curve, (pts.length - 1) * (light() ? 4 : 8), r, radial, false)];
    for (const t of [0, 1]) {
        const cap = new THREE.CircleGeometry(r, radial);
        const dir = curve.getTangentAt(t).multiplyScalar(t ? 1 : -1);
        cap.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
        const p = curve.getPointAt(t);
        cap.translate(p.x, p.y, p.z);
        parts.push(cap);
    }
    return join(parts);
}

function roundedOutline(w, h, r) {
    const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4);
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
    s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
    s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
    return s;
}

// Plaque (plan XY, épaisseur d sur Z) à coins arrondis, percée de trous ronds { x, y, r }
// ou rectangulaires { x, y, w, h }.
export function plateGeo(w, h, d, o = {}) {
    const bevel = Math.min(o.bevel == null ? 0.012 : o.bevel, d * 0.3);
    const s = roundedOutline(w - 2 * bevel, h - 2 * bevel, Math.max(0.002, (o.radius || 0.03) - bevel));
    for (const q of o.holes || []) {
        const path = new THREE.Path();
        if (q.r) path.absarc(q.x, q.y, q.r + bevel, 0, Math.PI * 2, true);
        else {
            const a = q.w / 2 + bevel, c = q.h / 2 + bevel;
            path.moveTo(q.x - a, q.y - c); path.lineTo(q.x - a, q.y + c);
            path.lineTo(q.x + a, q.y + c); path.lineTo(q.x + a, q.y - c); path.closePath();
        }
        s.holes.push(path);
    }
    const g = new THREE.ExtrudeGeometry(s, {
        depth: d - 2 * bevel, bevelEnabled: bevel > 0.0005, bevelThickness: bevel, bevelSize: bevel,
        bevelSegments: light() ? 1 : 2, curveSegments: light() ? Math.min(16, o.segments || 8) : (o.segments || 14)
    });
    g.translate(0, 0, -(d - 2 * bevel) / 2);
    return bare(g);
}

// Pale de ventilateur : surface vrillée et courbée, avec une vraie épaisseur.
// Le pas est fort près du moyeu et plus doux au bord, comme sur une hélice réelle.
export function bladeGeo(hubR, tipR, depth, count, dir) {
    const nr = light() ? 4 : 7, nc = light() ? 3 : 5, thick = Math.max(0.004, tipR * 0.016);
    const width = Math.PI * 2 / count;
    const point = (i, j, face) => {
        const u = i / nr, v = j / nc - 0.5;
        const r = hubR + (tipR - hubR) * u;
        // Largeur angulaire et flèche : la pale s'élargit puis s'arrondit vers l'extrémité.
        const ang = width * (0.98 - 0.16 * u) * v + 0.62 * Math.pow(u, 1.35);
        const rr = r - (tipR - hubR) * 0.10 * u * 4 * v * v;
        const pitch = depth * (1 - 0.30 * u);
        const camber = depth * 0.16 * (1 - 4 * v * v);
        const t = thick * (1 - 0.75 * Math.pow(Math.abs(2 * v), 3)) * face / 2;
        return [Math.cos(ang) * rr, Math.sin(ang) * rr, dir * (-v * pitch + camber) + t];
    };
    const surface = face => {
        const pos = [], idx = [];
        for (let i = 0; i <= nr; i++) for (let j = 0; j <= nc; j++) pos.push(...point(i, j, face));
        const row = nc + 1;
        for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) {
            const a = i * row + j, b = a + row, c = b + 1, d = a + 1;
            if (face > 0) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        return g;
    };
    // Tranche de la pale (bord d'attaque, extrémité, bord de fuite).
    const rim = [];
    for (let i = 0; i < nr; i++) rim.push([i, 0]);
    for (let j = 0; j < nc; j++) rim.push([nr, j]);
    for (let i = nr; i >= 0; i--) rim.push([i, nc]);
    const pos = [];
    for (let k = 0; k < rim.length - 1; k++) {
        const a = point(...rim[k], 1), b = point(...rim[k + 1], 1), c = point(...rim[k + 1], -1), d = point(...rim[k], -1);
        pos.push(...a, ...d, ...c, ...a, ...c, ...b);
    }
    const edge = new THREE.BufferGeometry();
    edge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    edge.computeVertexNormals();
    return join([surface(1), surface(-1), edge]);
}

export function bladesGeo(hubR, tipR, depth, count, dir) {
    const one = bladeGeo(hubR, tipR, depth, count, dir), all = [];
    for (let i = 0; i < count; i++) {
        const g = one.clone();
        g.rotateZ(i / count * Math.PI * 2 + 0.22);
        all.push(g);
    }
    one.dispose();
    return join(all);
}

// Bague (axe Z) : paroi extérieure, paroi intérieure tournée vers l'axe et deux bords plats.
export function ringGeo(rOut, rIn, len, n) {
    if (light()) n = Math.min(n, 32);
    const out = new THREE.CylinderGeometry(rOut, rOut, len, n, 1, true);
    out.rotateX(Math.PI / 2);
    const inn = bare(new THREE.CylinderGeometry(rIn, rIn, len, n, 1, true));
    inn.rotateX(Math.PI / 2);
    // Retourne la paroi intérieure : ordre des sommets et normales inversés.
    const p = inn.attributes.position, m = inn.attributes.normal;
    for (let i = 0; i < p.count; i += 3) for (const at of [p, m]) {
        const x = at.getX(i + 1), y = at.getY(i + 1), z = at.getZ(i + 1);
        at.setXYZ(i + 1, at.getX(i + 2), at.getY(i + 2), at.getZ(i + 2));
        at.setXYZ(i + 2, x, y, z);
    }
    for (let i = 0; i < m.count; i++) m.setXYZ(i, -m.getX(i), -m.getY(i), -m.getZ(i));
    const a = new THREE.RingGeometry(rIn, rOut, n); a.translate(0, 0, len / 2);
    const b = new THREE.RingGeometry(rIn, rOut, n); b.rotateY(Math.PI); b.translate(0, 0, -len / 2);
    return join([out, inn, a, b]);
}

// Moyeu (axe Z) : tambour à bord arrondi, fermé des deux côtés.
export function hubGeo(r, len, dir) {
    const c = Math.min(r * 0.22, len * 0.35);
    const pts = [[r, -len / 2], [r, len / 2 - c], [r - c * 0.08, len / 2 - c * 0.62], [r - c * 0.30, len / 2 - c * 0.30], [r - c * 0.62, len / 2 - c * 0.08], [r - c, len / 2], [0, len / 2]]
        .map(([x, y]) => new THREE.Vector2(x, y));
    const shell = new THREE.LatheGeometry(pts, light() ? 20 : 36);
    const back = new THREE.CircleGeometry(r, light() ? 20 : 36);
    back.rotateX(Math.PI / 2); back.translate(0, -len / 2, 0);
    const g = join([shell, back]);
    g.rotateX(dir * Math.PI / 2);
    return g;
}
