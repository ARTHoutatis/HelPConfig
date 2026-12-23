/* ============================================================
   Moteur 3D des schémas de la documentation (Three.js)
   Builder de primitives, bakeFigure(), makeFigureState(), boucle de rendu,
   selection/surbrillance, pastilles, flux d'air, controles camera.
   ============================================================ */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { P } from './palette.js';
import { makeMaterial, makeLabelMaterial, makeStudio, familyOf } from './materials.js';
import { sampleTrack, captionAt } from './motion.js';
import { startLevel, currentLevel, setLevel, onLevel } from './quality.js';
import { bare, sides, cylinderParts, cableGeo, plateGeo, bladesGeo, ringGeo, hubGeo } from './shapes.js';

// Registre des scenes, rempli par src/pages/doc-figures.js
export const SCENES = {};

/* ---------- Collecte des primitives ---------- */
// Les scènes ci-dessous gardent leurs données d'origine (positions, dimensions, couleurs,
// noms, descriptions, ancres). Le Builder stocke des primitives simples ; bakeFigure()
// les convertit en géométries Three.js (BoxGeometry, CylinderGeometry, RingGeometry…).
export class Builder {
    constructor() {
        this.prims = [];
        this.parts = [];
        this.cur = null;
        this.group = null;
        this.paths = [];
    }
    part(id, label, desc, anchor) {
        if (!this.parts.some(p => p.id === id)) {
            this.parts.push({ id, label, desc, anchor: anchor || null, num: this.parts.length + 1 });
        }
        this.cur = id;
        return this;
    }
    // Groupe mobile (ex. levier du socket) : ce qui suit bouge avec cette couche,
    // tout en restant rattaché à sa pièce. b.layer(null) revient à la couche normale.
    layer(id) {
        this.group = id || null;
        return this;
    }
    _add(prim) {
        prim.part = this.cur;
        prim.layer = this.group;
        this.prims.push(prim);
        return prim;
    }
    box(x, y, z, w, h, d, color, o) {
        this._add({ kind: 'box', x, y, z, w, h, d, color, o: o || {} });
    }
    cyl(x, y, z, r, len, axis, color, o) {
        this._add({ kind: 'cyl', x, y, z, r, len, axis: axis || 'z', color, o: o || {} });
    }
    tube(x, y, z, rOut, rIn, len, axis, color, o) {
        this._add({ kind: 'tube', x, y, z, rOut, rIn, len, axis: axis || 'z', color, o: o || {} });
    }
    fan(x, y, z, r, axis, o) {
        this._add({ kind: 'fan', x, y, z, r, axis: axis || 'z', o: o || {} });
    }
    fanDecal(x, y, z, r, axis, dir, o) {
        this._add({ kind: 'fanDecal', x, y, z, r, axis: axis || 'z', dir: dir || 1, o: o || {} });
    }
    plate(x, y, z, w, h, d, axis, color, o) {
        this._add({ kind: 'plate', x, y, z, w, h, d, axis: axis || 'z', color, o: o || {} });
    }
    seg(p1, p2, r, color, n) {
        this._add({ kind: 'seg', p1, p2, r, color, n: n || 8 });
    }
    poly(pts, color, extra) {
        this._add({ kind: 'poly', pts, color, decal: !!(extra && extra.decal) });
    }
    label(o) {
        this._add({ kind: 'label', o: o || {} });
    }
    path(points, color, opts) {
        // La piste appartient à la pièce en cours (ex. « intake ») : elle peut être
        // mise en avant ou atténuée avec sa pièce lors d'une sélection.
        this.paths.push({ points, color, opts: opts || {}, part: this.cur || null });
    }
}

export function addBox(b, x, y, z, w, h, d, color, o) {
    b.box(x, y, z, w, h, d, color, o);
}

export function addCyl(b, x, y, z, r, len, axis, color, o) {
    b.cyl(x, y, z, r, len, axis, color, o);
}

// Anneau (cadre de ventilateur, grille, joint…)
export function addTube(b, x, y, z, rOut, rIn, len, axis, color, o) {
    b.tube(x, y, z, rOut, rIn, len, axis, color, o);
}

// Plaque percée (coque de carte graphique, capot, façade…), épaisseur d le long de l'axe.
// o = { radius, bevel, holes: [{ x, y, r } ou { x, y, w, h }] }, trous dans le repère de la plaque.
export function addPlate(b, x, y, z, w, h, d, axis, color, o) {
    b.plate(x, y, z, w, h, d, axis, color, o);
}

// Ventilateur en volume : cadre rond ou carré, moyeu et pales inclinées.
export function addFan(b, x, y, z, r, axis, o) {
    b.fan(x, y, z, r, axis, o);
}

// Ventilateur peu épais posé sur une face (toit d'alimentation, radiateur, panneau
// arrière) : fond sombre, cadre et pales en volume. o.depth règle son épaisseur.
export function addFanDecal(b, x, y, z, r, axis, dir, o) {
    b.fanDecal(x, y, z, r, axis, dir, o);
}

// Tuyau / câble cylindrique entre deux points
export function addSeg(b, p1, p2, r, color, n) {
    b.seg(p1, p2, r, color, n);
}

// Étiquette texte réaliste : un canvas 2D est dessiné par la scène puis posé à plat
// sur une face (même principe qu'un décalque, sans z-fighting).
// o = { x, y, z, w, h, axis: 'x' | 'y' | 'z', dir: 1 | -1, rot, px, bg, draw(ctx, W, H), transparent }
// - w, h : largeur et hauteur de l'étiquette dans le repère de la scène ;
// - axis / dir : face portée (ex. axis 'x', dir 1 = face tournée vers +x) ;
// - rot : rotation dans le plan de l'étiquette (radians) ;
// - px : largeur du canvas en pixels (1024 par défaut) pour un texte net ;
// - draw(ctx, W, H) : dessine l'étiquette (fond, texte, tableaux, logos…).
export function addLabel(b, o) {
    b.label(o);
}

// Découpe un texte en lignes qui tiennent dans maxWidth (utile dans draw()).
export function wrapText(ctx, text, maxWidth) {
    const words = String(text == null ? '' : text).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
        const test = line ? line + ' ' + word : word;
        if (line && ctx.measureText(test).width > maxWidth) {
            lines.push(line);
            line = word;
        } else {
            line = test;
        }
    }
    if (line) lines.push(line);
    return lines;
}

// Rectangle décoratif posé sur une face tournée vers +z (étiquette, piste, voyant…)
export function decalZ(b, x, y, z, w, h, color) {
    b.poly([
        [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z],
        [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]
    ], color, { decal: true });
}

// Grille de petits plots (contacts, broches) sur une face tournée vers +z
export function pinGridZ(b, cx, cy, z, cols, rows, pitch, size, color) {
    const x0 = cx - (cols - 1) * pitch / 2, y0 = cy - (rows - 1) * pitch / 2;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        decalZ(b, x0 + i * pitch, y0 + j * pitch, z, size, size, color);
    }
}

// Grille de fentes / trous sur une face tournée vers -x (ventilation, I/O)
export function pinGridXNeg(b, x, cy, cz, rows, cols, pitchY, pitchZ, sizeY, sizeZ, color) {
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
        const y = cy + (i - (rows - 1) / 2) * pitchY;
        const z = cz + (j - (cols - 1) / 2) * pitchZ;
        b.poly([
            [x, y - sizeY / 2, z - sizeZ / 2], [x, y - sizeY / 2, z + sizeZ / 2],
            [x, y + sizeY / 2, z + sizeZ / 2], [x, y + sizeY / 2, z - sizeZ / 2]
        ], color);
    }
}

export function roundRect(ctx, x, y, w, h, r) {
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

export function mixColor(a, b, t) {
    const pa = parseInt(a.replace('#', ''), 16), pb = parseInt(b.replace('#', ''), 16);
    const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
    const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
    const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
}

export function pointAlong(points, lengths, total, u) {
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

/* ---------- Géométries Three.js ---------- */
export function basis(axis) {
    if (axis === 'x') return [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
    if (axis === 'y') return [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
    return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
}

// Cylindre construit sur Y : on le tourne sur son axe puis on le place.
export function axisRotated(geo, axis, x, y, z) {
    if (axis === 'x') geo.rotateZ(-Math.PI / 2);
    else if (axis === 'z') geo.rotateX(Math.PI / 2);
    geo.translate(x, y, z);
    return geo;
}

export function boxGeo(p) {
    // Arêtes adoucies (biseau) pour accrocher la lumière, plus simples sur les petites pièces.
    // Les feuilles très fines restent des cubes simples.
    const minDim = Math.min(p.w, p.h, p.d);
    const light = currentLevel() === 'leger';
    const g = light
        ? (minDim >= 0.05 && Math.max(p.w, p.h, p.d) >= 0.3
            ? new RoundedBoxGeometry(p.w, p.h, p.d, 1, Math.min(0.03, minDim * 0.18))
            : new THREE.BoxGeometry(p.w, p.h, p.d))
        : minDim >= 0.05
        ? new RoundedBoxGeometry(p.w, p.h, p.d, 2, Math.min(0.035, minDim * 0.22))
        : minDim >= 0.018
            ? new RoundedBoxGeometry(p.w, p.h, p.d, 1, minDim * 0.20)
            : new THREE.BoxGeometry(p.w, p.h, p.d);
    const o = p.o || {};
    if (o.rx || o.ry || o.rz) {
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rx || 0, o.ry || 0, o.rz || 0, 'XYZ'));
        m.setPosition(p.x, p.y, p.z);
        g.applyMatrix4(m);
    } else {
        g.translate(p.x, p.y, p.z);
    }
    return g;
}

// Polygone plan (décalque) découpé en triangles en éventail.
export function polyGeo(pts) {
    const pos = [];
    for (let i = 1; i < pts.length - 1; i++) {
        pos.push(pts[0][0], pts[0][1], pts[0][2], pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2]);
    }
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        nx += (a[1] - b[1]) * (a[2] + b[2]);
        ny += (a[2] - b[2]) * (a[0] + b[0]);
        nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const nrm = [];
    for (let i = 0; i < pos.length / 3; i++) nrm.push(nx, ny, nz);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    return g;
}

// Coordonnées de texture à plat (selon la face dominante) : sert au motif des circuits imprimés.
function planarUv(geo) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
        const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        uv[i * 2] = ax > ay && ax > az ? z : x;
        uv[i * 2 + 1] = ay >= ax && ay >= az ? z : y;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

// Regroupe les segments bout à bout d'un même câble : ils deviennent une courbe souple.
function mergeCables(prims) {
    const out = [];
    let run = null;
    for (const p of prims) {
        if (p.kind !== 'seg') { run = null; out.push(p); continue; }
        const last = run && run.pts[run.pts.length - 1];
        if (run && run.part === p.part && run.layer === p.layer && run.color === p.color && run.r === p.r && last.every((v, i) => Math.abs(v - p.p1[i]) < 1e-6)) {
            run.pts.push(p.p2);
        } else {
            run = { kind: 'cable', part: p.part, layer: p.layer, color: p.color, r: p.r, n: p.n, pts: [p.p1, p.p2] };
            out.push(run);
        }
    }
    return out;
}

// Transforme les primitives d'une scène en maillages Three.js fusionnés par pièce et
// par couleur (moins d'appels de dessin). Les coordonnées des géométries sont déjà
// dans le repère du monde : les maillages restent à l'origine.
export function bakeFigure(built, layerSpec) {
    const b = built.b;
    const buckets = new Map();
    let curPrim = null;
    // Teinte écrite dans la géométrie : toutes les faces d'une même famille se dessinent ensemble.
    const tmpColor = new THREE.Color();
    const paint = (geo, color) => {
        tmpColor.set(color);
        const n = geo.attributes.position.count, arr = new Uint16Array(n * 3);
        const r = tmpColor.r * 65535, g = tmpColor.g * 65535, bl = tmpColor.b * 65535;
        for (let i = 0; i < n * 3; i += 3) { arr[i] = r; arr[i + 1] = g; arr[i + 2] = bl; }
        geo.setAttribute('color', new THREE.BufferAttribute(arr, 3, true));
        return geo;
    };
    const add = (geo, color, part, decal, side) => {
        // Mêmes attributs partout (position, normale, sans index) pour que la fusion réussisse.
        geo = paint(bare(geo), color);
        const layer = (curPrim && curPrim.layer) || layerOf(part);
        const family = familyOf(color, decal);
        if (family === 'pcb') planarUv(geo);
        const key = (part || '') + '|' + layer + '|' + family + '|' + (decal ? '' : (side || 'front'));
        let bk = buckets.get(key);
        if (!bk) {
            bk = { part: part || null, layer, family, side: side || 'front', geos: [] };
            buckets.set(key, bk);
        }
        bk.geos.push(geo);
    };

    const meshes = [];
    const materials = [];
    const spinners = [];
    const layerGroups = new Map();
    const partLayer = new Map();
    const map = layerSpec && layerSpec.map ? layerSpec.map : null;
    const layerOf = part => {
        if (!part) return '';
        return (map && map[part]) || (layerSpec ? part : '');
    };
    for (const p of b.parts) partLayer.set(p.id, layerOf(p.id));
    const getLayer = id => {
        let g = layerGroups.get(id);
        if (!g) {
            g = new THREE.Group();
            g.name = 'layer:' + id;
            layerGroups.set(id, g);
        }
        return g;
    };
    const track = (mesh, part) => {
        mesh.userData.part = part || null;
        meshes.push(mesh);
        materials.push({ part: part || null, u: mesh.material.userData.u, own: mesh.material.userData.own, glow: 0, dim: 0, sel: 0, glowT: 0, dimT: 0, selT: 0 });
    };
    const fuse = geos => {
        if (geos.length === 1) return geos;
        const merged = mergeGeometries(geos, false);
        if (!merged) return geos;
        for (const g of geos) g.dispose();
        return [merged];
    };
    // Boîtes simples pour savoir quelle pièce est sous le curseur : des centaines de fois
    // plus rapide que de tester chaque triangle.
    const picks = [];
    const pickBox = (part, layer, min, max, holes) => { if (part && curPrim.color !== P.glass) picks.push({ part, layer, min, max, holes }); };
    // Groupe tournant autour de l'axe du ventilateur (axe local Z).
    // Les géométries du rotor sont d'abord accumulées par couleur, puis fusionnées.
    const makeRotor = (part, x, y, z, axis, speed) => {
        const [u, v, w] = basis(axis);
        const rotor = new THREE.Group();
        rotor.position.set(x, y, z);
        rotor.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(
            new THREE.Vector3(u[0], u[1], u[2]),
            new THREE.Vector3(v[0], v[1], v[2]),
            new THREE.Vector3(w[0], w[1], w[2])
        ));
        const pending = new Map();
        rotor.addGeo = (geo, color) => {
            const family = familyOf(color, false);
            if (!pending.has(family)) pending.set(family, []);
            pending.get(family).push(paint(geo, color));
        };
        rotor.build = () => {
            for (const [family, geos] of pending) for (const g of fuse(geos)) {
                const mesh = new THREE.Mesh(g, makeMaterial(family, 'front'));
                // Les pales reçoivent les ombres mais n'en projettent pas : la carte d'ombre
                // reste fixe et n'est pas recalculée à chaque image pendant la rotation.
                mesh.receiveShadow = true;
                rotor.add(mesh);
                track(mesh, part);
            }
            pending.clear();
        };
        getLayer((curPrim && curPrim.layer) || layerOf(part)).add(rotor);
        spinners.push({ group: rotor, speed, k: 0 });
        return rotor;
    };

    for (const p of mergeCables(b.prims)) {
        curPrim = p;
        const layer = p.layer || layerOf(p.part);
        if (p.kind === 'cable') {
            for (let i = 0; i < p.pts.length - 1; i++) {
                const a = p.pts[i], c = p.pts[i + 1];
                pickBox(p.part, layer, a.map((v, k) => Math.min(v, c[k]) - p.r), a.map((v, k) => Math.max(v, c[k]) + p.r));
            }
        } else if (p.kind === 'poly') {
            pickBox(p.part, layer, [0, 1, 2].map(k => Math.min(...p.pts.map(q => q[k]))), [0, 1, 2].map(k => Math.max(...p.pts.map(q => q[k]))));
        } else if (p.kind === 'box') {
            // Boîte tournée : on garde sa plus grande étendue.
            const o = p.o, turned = o.rx || o.ry || o.rz, half = turned ? Array(3).fill(Math.min(p.w, p.h, p.d)) : [p.w / 2, p.h / 2, p.d / 2];
            pickBox(p.part, layer, [p.x - half[0], p.y - half[1], p.z - half[2]], [p.x + half[0], p.y + half[1], p.z + half[2]]);
        } else if (p.kind === 'label') {
            const o = p.o, c = [+o.x || 0, +o.y || 0, +o.z || 0], turn = o.rot && Math.abs(Math.sin(o.rot)) > 0.5;
            const w = (turn ? o.h : o.w) / 2, h = (turn ? o.w : o.h) / 2;
            const half = o.axis === 'x' ? [0, h, w] : o.axis === 'y' ? [w, 0, h] : [w, h, 0];
            pickBox(p.part, layer, c.map((q, k) => q - half[k]), c.map((q, k) => q + half[k]));
        } else {
            const [u, v, w] = basis(p.axis), flat = p.kind === 'fanDecal';
            const R = p.kind === 'plate' ? null : (p.r || p.rOut) * (p.o.square ? 1.22 : 1);
            const T = p.kind === 'plate' ? p.d : p.len || (flat ? (p.o.depth || p.r * 0.16) : (p.o.thick || p.r * 0.34));
            const off = flat ? (p.dir || 1) * T / 2 : 0;
            const c = [p.x, p.y, p.z], half = [0, 1, 2].map(k => Math.abs(u[k]) * (R || p.w / 2) + Math.abs(v[k]) * (R || p.h / 2) + Math.abs(w[k]) * T / 2);
            pickBox(p.part, layer, c.map((q, k) => q + w[k] * off - half[k]), c.map((q, k) => q + w[k] * off + half[k]),
                p.kind === 'plate' && p.o.holes ? { c, u, v, list: p.o.holes } : (p.kind === 'tube' && p.rIn > 0.05 ? { c, u, v, list: [{ x: 0, y: 0, r: p.rIn }] } : null));
        }
        if (p.kind === 'box') {
            add(boxGeo(p), p.color, p.part, false, 'front');
        } else if (p.kind === 'cyl') {
            const parts = cylinderParts(p.r, p.len, sides(p.o.n, p.r));
            add(axisRotated(parts.side, p.axis, p.x, p.y, p.z), p.color, p.part, false, 'front');
            add(axisRotated(parts.caps, p.axis, p.x, p.y, p.z), p.o.capColor || p.color, p.part, false, 'front');
        } else if (p.kind === 'plate') {
            const g = plateGeo(p.w, p.h, p.d, p.o);
            const [u, v, w] = basis(p.axis);
            g.applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(...u), new THREE.Vector3(...v), new THREE.Vector3(...w)).setPosition(p.x, p.y, p.z));
            add(g, p.color, p.part, false, 'front');
        } else if (p.kind === 'tube') {
            const n = sides(p.o.n, p.rOut);
            const outer = p.o.outerColor || p.color;
            const inner = p.o.innerColor || p.o.outerColor || p.color;
            add(axisRotated(new THREE.CylinderGeometry(p.rOut, p.rOut, p.len, n, 1, true), p.axis, p.x, p.y, p.z), outer, p.part, false, 'front');
            if (p.rIn > 0.001) {
                add(axisRotated(new THREE.CylinderGeometry(p.rIn, p.rIn, p.len, n, 1, true), p.axis, p.x, p.y, p.z), inner, p.part, false, 'back');
            }
            const rIn = Math.max(0, Math.min(p.rIn, p.rOut - 0.0001));
            const capTop = new THREE.RingGeometry(rIn, p.rOut, n);
            capTop.rotateX(-Math.PI / 2); capTop.translate(0, p.len / 2, 0);
            const capBot = new THREE.RingGeometry(rIn, p.rOut, n);
            capBot.rotateX(Math.PI / 2); capBot.translate(0, -p.len / 2, 0);
            add(axisRotated(capTop, p.axis, p.x, p.y, p.z), p.color, p.part, false, 'front');
            add(axisRotated(capBot, p.axis, p.x, p.y, p.z), p.color, p.part, false, 'front');
        } else if (p.kind === 'fan' || p.kind === 'fanDecal') {
            // Repère local du ventilateur : X et Y dans le plan des pales, Z = axe.
            const o = p.o, r = p.r, flat = p.kind === 'fanDecal';
            const dir = flat ? (p.dir || 1) : (o.flip ? -1 : 1);
            const frame = o.frame || P.dark, hub = o.hub || P.dark;
            const thick = flat ? (o.depth || r * 0.16) : (o.thick || r * 0.34);
            const [u, v, w] = basis(p.axis);
            // Un ventilateur posé sur une face dépasse de toute son épaisseur du côté visible.
            const lift = flat ? dir * thick / 2 : 0;
            const cx = p.x + w[0] * lift, cy = p.y + w[1] * lift, cz = p.z + w[2] * lift;
            const place = new THREE.Matrix4().makeBasis(new THREE.Vector3(...u), new THREE.Vector3(...v), new THREE.Vector3(...w)).setPosition(cx, cy, cz);
            const put = (g, color, x = 0, y = 0, z = 0) => {
                g.translate(x, y, z);
                g.applyMatrix4(place);
                add(g, color, p.part, false, 'front');
            };
            const disc = (rad, len, n) => {
                const c = cylinderParts(rad, len, n), g = mergeGeometries([c.side, c.caps], false);
                g.rotateX(Math.PI / 2);
                return g;
            };
            // Cadre carré (ventilateur de boîtier) ou simple bague (ventilateur intégré).
            const half = r * 1.22;
            const open = o.square ? r * 1.13 : r * (o.bare ? 1 : 0.95);
            if (o.square) {
                put(plateGeo(half * 2, half * 2, thick, { radius: r * 0.16, holes: [{ x: 0, y: 0, r: open }], segments: 24, bevel: Math.min(0.012, thick * 0.1) }), frame);
                const s = half * 0.86;
                for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
                    put(disc(r * 0.075, thick * 0.12, 16), o.screw || P.steel, sa * s, sb * s, dir * thick * 0.5);
                }
            } else if (!o.bare) {
                put(ringGeo(r * 1.03, open, thick, 56), o.ring || frame);
            }
            if (o.led) put(ringGeo(open * 0.995, open * 0.955, thick * 0.16, 56), P.glow, 0, 0, dir * thick * 0.36);
            if (flat && o.well !== false) {
                put(disc(open * 1.005, thick * 0.08, 48), o.well || P.black, 0, 0, -dir * thick * 0.45);
            } else {
                // Bras du moteur, à l'arrière des pales.
                const len = open - r * 0.26;
                for (let i = 0; i < 4; i++) {
                    const g = new RoundedBoxGeometry(len, r * 0.07, thick * 0.16, 1, r * 0.012);
                    g.translate(r * 0.26 + len / 2, 0, 0);
                    g.rotateZ(Math.PI / 4 + i * Math.PI / 2);
                    put(g, frame, 0, 0, -dir * thick * 0.40);
                }
                put(disc(r * 0.33, thick * 0.16, 36), frame, 0, 0, -dir * thick * 0.40);
            }
            // Rotor : pales, moyeu et pastille tournent autour de l'axe du ventilateur.
            const rotor = makeRotor(p.part, cx, cy, cz, p.axis, dir * 5.2);
            const hubR = r * 0.32, depth = thick * 0.62;
            rotor.addGeo(bladesGeo(hubR * 0.94, open * 0.965, depth, o.blades || 9, dir), o.blade || P.blade);
            const drum = hubGeo(hubR, thick * 0.78, dir);
            drum.translate(0, 0, dir * thick * 0.07);
            rotor.addGeo(drum, hub);
            const badge = disc(r * 0.21, thick * 0.05, 32);
            badge.translate(0, 0, dir * thick * 0.475);
            rotor.addGeo(badge, o.cap || P.blue);
            rotor.build();
        } else if (p.kind === 'cable') {
            add(cableGeo(p.pts, p.r, p.n), p.color, p.part, false, 'front');
        } else if (p.kind === 'poly') {
            add(polyGeo(p.pts), p.color, p.part, p.decal, '');
        }
    }

    curPrim = null;
    for (const bk of buckets.values()) for (const geo of fuse(bk.geos)) {
        const mesh = new THREE.Mesh(geo, makeMaterial(bk.family, bk.side));
        mesh.matrixAutoUpdate = false;
        // Décalques dessinés après les volumes pleins (test de profondeur conservé).
        if (bk.family === 'decal') mesh.renderOrder = 2;
        // Ombres portées : les volumes pleins projettent et reçoivent une ombre douce ;
        // les décalques (fines surfaces posées sur une face) n'en projettent pas.
        else if (bk.family === 'verre') mesh.renderOrder = 4;
        else { mesh.castShadow = true; mesh.receiveShadow = true; }
        getLayer(bk.layer).add(mesh);
        track(mesh, bk.part);
    }
    bakeLabels(b.prims.filter(p => p.kind === 'label'), p => p.layer || layerOf(p.part), (mesh, p, layer) => {
        mesh.renderOrder = 2.5;
        getLayer(layer).add(mesh);
        track(mesh, p.part);
    });
    return { meshes, materials, layerGroups, partLayer, spinners, picks };
}

// Étiquettes texte : les petites sont rangées dans une seule grande image commune
// (une image et un dessin au lieu de dizaines), les grandes gardent la leur.
function bakeLabels(prims, layerOf, emit) {
    const light = currentLevel() === 'leger', k = light ? 0.75 : 1;
    const SIZE = 2048;
    let sheet = null;
    const sheets = [], groups = new Map();
    const newSheet = (w, h) => {
        const cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        const s = { cv, ctx: cv.getContext('2d'), w, h, x: 0, y: 0, row: 0, tex: null };
        sheets.push(s);
        return s;
    };
    for (const p of prims) {
        const o = p.o || {}, w = Number(o.w) || 1, h = Number(o.h) || 0.5;
        // Les petites légendes sont peu grandes à l'écran : moitié moins de points suffit.
        const small = (Number(o.px) || 1024) <= 768;
        const cw = Math.max(48, Math.round((Number(o.px) || 1024) * (small ? 0.7 : k)));
        const ch = Math.max(16, Math.round(cw * h / w));
        let s, x = 0, y = 0;
        if (small && cw < SIZE && ch < SIZE / 2) {
            if (sheet && sheet.x + cw + 2 > SIZE) { sheet.x = 0; sheet.y += sheet.row + 2; sheet.row = 0; }
            if (!sheet || sheet.y + ch + 2 > SIZE / 2) sheet = newSheet(SIZE, SIZE / 2);
            s = sheet; x = s.x; y = s.y;
            s.x += cw + 2; s.row = Math.max(s.row, ch);
        } else s = newSheet(cw, ch);
        const ctx = s.ctx;
        ctx.save();
        ctx.beginPath(); ctx.rect(x, y, cw, ch); ctx.clip();
        ctx.translate(x, y);
        ctx.textBaseline = 'middle';
        if (o.bg) { ctx.fillStyle = o.bg; ctx.fillRect(0, 0, cw, ch); }
        try { if (typeof o.draw === 'function') o.draw(ctx, cw, ch); } catch { /* étiquette illisible : on garde le fond */ }
        ctx.restore();
        const geo = new THREE.PlaneGeometry(w, h), uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + uv.getX(i) * cw) / s.w, 1 - (y + (1 - uv.getY(i)) * ch) / s.h);
        if (o.rot) geo.rotateZ(o.rot);
        const axis = o.axis || 'z', dir = o.dir === -1 ? -1 : 1;
        if (axis === 'x') geo.rotateY(dir * Math.PI / 2);
        else if (axis === 'y') geo.rotateX(-dir * Math.PI / 2);
        else if (dir === -1) geo.rotateY(Math.PI);
        geo.translate(Number(o.x) || 0, Number(o.y) || 0, Number(o.z) || 0);
        const layer = layerOf(p), key = sheets.indexOf(s) + '|' + (p.part || '') + '|' + layer + '|' + !!o.transparent;
        if (!groups.has(key)) groups.set(key, { s, p, layer, transparent: !!o.transparent, geos: [] });
        groups.get(key).geos.push(geo);
    }
    for (const g of groups.values()) {
        if (!g.s.tex) {
            g.s.tex = new THREE.CanvasTexture(g.s.cv);
            g.s.tex.colorSpace = THREE.SRGBColorSpace;
            g.s.tex.anisotropy = 8;
        }
        const geo = g.geos.length > 1 ? mergeGeometries(g.geos, false) : g.geos[0];
        emit(new THREE.Mesh(geo, makeLabelMaterial(g.s.tex, g.transparent)), g.p, g.layer);
    }
}

/* ---------- Figure interactive (Three.js) ---------- */
export const BG_COLOR = new THREE.Color('#F8FAFC');
export const COLD_COLOR = new THREE.Color('#2563EB');
export const HOT_COLOR = new THREE.Color('#DC2626');
export const motionQuery = typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
let REDUCED_MOTION = !!(motionQuery && motionQuery.matches);
// Figures 3D actives : le changement de réglage « moins d'animations » les réveille.
export const FIG_STATES = new Set();
if (motionQuery) {
    // Suit le réglage système en direct (sans recharger la page).
    const onMotionChange = e => {
        REDUCED_MOTION = e.matches;
        for (const st of FIG_STATES) { st.dirty = true; if (st.schedule) st.schedule(st); }
    };
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionChange);
}
// Choix gardé : la personne a déjà lancé une animation elle-même (voir still()).
const MOTION_KEY = 'helpconfig-3d-anim';
let MOTION_ASKED = false;
try { MOTION_ASKED = localStorage.getItem(MOTION_KEY) === 'oui'; } catch { /* stockage bloqué */ }

// Fond dégradé (blanc en haut, bleu très clair en bas), partagé par toutes les scènes.
let BACKDROP = null;
export function getBackdrop() {
    if (BACKDROP) return BACKDROP;
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const g = c.getContext('2d');
    if (!g) return BG_COLOR;
    // Bandes horizontales interpolées (blanc en haut, bleu très clair en bas).
    const stops = [[0, [255, 255, 255]], [0.45, [248, 250, 252]], [1, [230, 237, 247]]];
    for (let y = 0; y < 256; y++) {
        const t = y / 255;
        let a = stops[0], b = stops[stops.length - 1];
        for (let i = 0; i < stops.length - 1; i++) {
            if (t >= stops[i][0] && t <= stops[i + 1][0]) { a = stops[i]; b = stops[i + 1]; break; }
        }
        const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
        const rgb = a[1].map((v, i) => Math.round(v + (b[1][i] - v) * k));
        g.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
        g.fillRect(0, y, 4, 1);
    }
    BACKDROP = new THREE.CanvasTexture(c);
    BACKDROP.colorSpace = THREE.SRGBColorSpace;
    return BACKDROP;
}

export function disposeObject(obj) {
    obj.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
            const arr = Array.isArray(o.material) ? o.material : [o.material];
            for (const m of arr) {
                if (m.map) m.map.dispose();
                if (m.matcap) m.matcap.dispose();
                m.dispose();
            }
        }
    });
}

// Essai unique, avant le premier schéma : l'affichage passe-t-il par une carte graphique ?
let PROBED = false, SOFTWARE = false;
function probeOnce() {
    if (PROBED) return;
    PROBED = true;
    try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return;
        startLevel();
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        SOFTWARE = /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
    } catch { /* on garde les réglages prudents */ }
}

// Nom court pour les étiquettes : sans parenthèses, et sans la fin s'il est trop long.
function shortName(label) {
    const name = label.replace(/\s*\(.*\)/, '');
    return name.length > 24 ? name.split(' et ')[0] : name;
}

export function makeFigureState(el, sceneName) {
    const scene = SCENES[sceneName];
    if (!scene) return null;
    const stage = document.createElement('div');
    stage.className = 'fig3d-stage';
    const canvas = document.createElement('canvas');
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', scene.aria || ('Schéma 3D interactif : ' + sceneName));
    canvas.setAttribute('aria-roledescription', 'schéma 3D interactif');
    canvas.title = 'Glisse : tourner · Maj + glisser (ou clic droit) : déplacer · Flèches : tourner · + / − : zoomer · Molette : zoomer · Double-clic ou touche 0 : réinitialiser · F : plein écran';
    stage.appendChild(canvas);
    const pinsBox = document.createElement('div');
    pinsBox.className = 'fig3d-pins';
    // Traits fins entre les étiquettes et les pièces (grands écrans).
    const SVG = 'http://www.w3.org/2000/svg';
    const leads = document.createElementNS(SVG, 'svg');
    leads.setAttribute('class', 'fig3d-leads');
    leads.setAttribute('aria-hidden', 'true');
    stage.appendChild(leads);
    stage.appendChild(pinsBox);
    const tools = document.createElement('div');
    tools.className = 'fig3d-tools';
    stage.appendChild(tools);
    // Les réglages moins utiles sont rangés dans un menu, fermé au départ.
    const menu = document.createElement('div');
    menu.className = 'fig3d-menu';
    menu.hidden = true;
    stage.appendChild(menu);
    const side = document.createElement('aside');
    side.className = 'fig3d-side';
    const chips = document.createElement('div');
    chips.className = 'fig3d-chips';
    side.appendChild(chips);
    const info = document.createElement('div');
    info.className = 'fig3d-info';
    side.appendChild(info);
    if (scene.extra) {
        // Conseils repliés : le titre du bloc devient la ligne à toucher pour les lire.
        const extra = document.createElement('details');
        extra.className = 'fig3d-extra';
        extra.innerHTML = '<summary></summary>' + scene.extra;
        const heading = extra.querySelector('.mini-title');
        extra.firstChild.textContent = heading ? heading.textContent : 'En savoir plus';
        if (heading) heading.remove();
        side.appendChild(extra);
    }
    // Boutons d'action (allumer, monter…) et phrase qui explique l'étape en cours.
    const actionsBox = document.createElement('div');
    actionsBox.className = 'fig3d-actions';
    stage.appendChild(actionsBox);
    const say = document.createElement('p');
    say.className = 'fig3d-say';
    say.setAttribute('role', 'status');
    say.hidden = true;
    stage.appendChild(say);
    el.appendChild(stage);
    el.appendChild(side);

    const state = {
        el, scene, stage, canvas, tools, side, chips, info,
        mode: scene.defaultMode || (scene.toggle ? scene.toggle.a : null),
        parts: [], paths: [],
        layers: [], spinners: [], partLayer: new Map(),
        auto: !!scene.autoRotate,
        selected: null, hover: null, explode: false, userMoved: false,
        dirty: true, visible: false, raf: 0, w: 0, h: 0,
        dragging: false, panning: false,
        time: 0, disposed: false,
        // Marche / arrêt (ventilateurs, voyants, courant), séquence en cours, dernière utilisation.
        power: 0, powerT: 0, seq: null, seqT: 0, lit: [], motionOk: false, lastUse: 0, rest: 1, focused: false
    };
    // Vrai si les animations doivent rester coupées : réglage « moins d'animations » du système,
    // sauf si la personne a elle-même lancé une action sur ce schéma.
    // Les couches peuvent dépendre du mode (DIMM / SODIMM…).
    const layersOf = () => (typeof scene.layers === 'function' ? scene.layers(state.mode) : scene.layers) || null;
    const still = () => REDUCED_MOTION && !state.motionOk && !MOTION_ASKED;
    // Un clic sur une animation est une demande claire : on la joue, et on s'en souvient.
    const askMotion = () => {
        state.motionOk = true;
        if (MOTION_ASKED || !REDUCED_MOTION) return;
        MOTION_ASKED = true;
        try { localStorage.setItem(MOTION_KEY, 'oui'); } catch { /* stockage bloqué */ }
    };
    const wake = () => { state.lastUse = performance.now(); };
    probeOnce();
    const isLight = () => currentLevel() === 'leger';
    FIG_STATES.add(state);

    let contextLost = false;   // contexte WebGL perdu (onglet en veille, pilote…) : rendu suspendu
    let renderer = null;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: !SOFTWARE, alpha: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        renderer.setClearColor(0xF8FAFC, 1);
        if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
        // Ombres portées douces entre les volumes (la pièce qui dépasse en projette sur celle du dessous).
        // PCFShadowMap : la variante douce PCFSoftShadowMap a été retirée de three.js r187.
        // Le rayon d'ombre (keyLight.shadow.radius) adoucit les bords.
        renderer.shadowMap.enabled = !isLight();
        renderer.shadowMap.type = THREE.PCFShadowMap;
        // La lumière est fixe : l'ombre n'est recalculée que si une couche bouge (voir render()).
        renderer.shadowMap.autoUpdate = false;
        // Rendu des fortes lumières sans brûler les blancs, en gardant les couleurs justes.
        renderer.toneMapping = isLight() ? THREE.NoToneMapping : THREE.NeutralToneMapping;
    } catch (err) {
        renderer = null;
    }
    if (!renderer) {
        const msg = document.createElement('p');
        msg.className = 'fig3d-nogl';
        msg.textContent = "Le schéma 3D ne peut pas s'afficher sur ce navigateur (WebGL indisponible).";
        stage.appendChild(msg);
        FIG_STATES.delete(state);
        state.dispose = () => { };
        return state;
    }

    // Perte de contexte WebGL : on suspend la boucle, puis on reconstruit la scène au retour.
    canvas.addEventListener('webglcontextlost', e => {
        e.preventDefault();
        contextLost = true;
        if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
    }, false);
    canvas.addEventListener('webglcontextrestored', () => {
        if (state.disposed) return;
        contextLost = false;
        lightStudio();
        // On reconstruit la scène sans perdre l'angle de vue choisi par l'utilisateur.
        const savedPos = camera.position.clone();
        const savedTarget = controls.target.clone();
        const savedMoved = state.userMoved;
        buildScene(false);
        camera.position.copy(savedPos);
        controls.target.copy(savedTarget);
        state.userMoved = savedMoved;
        controls.update();
        refreshChips();
        refreshInfo();
        resize();
        state.dirty = true;
        schedule(state);
    }, false);

    /* --- Scène, caméra, lumières --- */
    const world = new THREE.Scene();
    world.background = getBackdrop();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 400);
    // Éclairage : reflets d'un studio photo (voir materials.js), une lumière principale fixe
    // qui porte l'ombre et une petite lumière d'appoint qui suit la caméra.
    let studio = null;
    const lightStudio = () => {
        if (studio) { studio.dispose(); studio = null; }
        world.environment = null;
        if (isLight()) return;
        studio = makeStudio(renderer);
        world.environment = studio.texture;
        world.environmentIntensity = 0.78;
    };
    lightStudio();
    const keyLight = new THREE.DirectionalLight(0xFFF8EE, 1.65);
    world.add(keyLight);
    // Cible et ombre de la lumière principale : elle vise le centre du modèle et
    // son cadrage d'ombre est recalculé pour chaque scène (voir buildScene).
    const shadowTarget = new THREE.Object3D();
    world.add(shadowTarget);
    keyLight.target = shadowTarget;
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.radius = 3;
    const fillLight = new THREE.DirectionalLight(0xE6EEFA, 0.85);
    fillLight.position.set(1.5, 0.5, 3);
    camera.add(fillLight);
    world.add(camera);

    /* --- Contrôles : rotation, molette, déplacement (Maj + glisser ou clic droit) --- */
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.14;
    controls.rotateSpeed = 0.95;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.85;
    controls.screenSpacePanning = true;
    controls.autoRotate = state.auto;
    controls.autoRotateSpeed = (scene.speed || 0.12) * 9.55;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };

    const model = new THREE.Group();
    world.add(model);

    let matEntries = [];      // { mesh, mat, base, glow, dim, glowT, dimT }
    let picks = [];           // boîtes simples des pièces (survol et clic)
    let pinEls = [];          // { part, el, x, y, ax, ay, on }
    let flow = null;          // animation de l'air (scène flux)
    let flowSphere = null;
    let radius = 1;
    let fitRadius = 1;        // rayon de cadrage (la boîte englobante, sans les très petits détails)
    let shadow = null;        // ombre de contact douce sous le modèle
    let shadowDirty = true;   // l'ombre portée doit être recalculée
    let pinsDirty = true;
    const pinCam = new THREE.Matrix4();
    let camFly = null;        // transition douce de la caméra (réinitialisation de la vue)
    const center = new THREE.Vector3();
    const openCenter = new THREE.Vector3();   // centre et rayon de la vue décomposée
    let openRadius = 1;
    const layerById = new Map();
    let explodeBtn = null;
    const syncExplodeBtn = () => {
        if (!explodeBtn) return;
        explodeBtn.classList.toggle('on', state.explode);
        explodeBtn.textContent = state.explode ? 'Assembler' : 'Décomposer';
        const t = state.explode ? 'Tout assembler' : 'Écarter toutes les pièces pour voir de quoi elles sont faites';
        explodeBtn.title = t;
        explodeBtn.setAttribute('aria-label', t);
    };

    const COLD = COLD_COLOR;

    /* --- Construction des maillages de la scène courante --- */
    const clearFlow = () => {
        if (!flow) return;
        for (const item of flow) {
            model.remove(item.line);
            item.line.geometry.dispose();
            item.line.material.dispose();
            model.remove(item.inst);
            item.inst.dispose();
            item.instMat.dispose();
        }
        flow = null;
        if (flowSphere) { flowSphere.dispose(); flowSphere = null; }
    };

    const buildFlow = () => {
        flow = [];
        flowSphere = new THREE.SphereGeometry(1, isLight() ? 7 : 10, isLight() ? 5 : 8);
        for (const path of state.paths) {
            const pts = path.points.map(q => [q[0], q[1], q[2]]);
            const lengths = [0];
            for (let i = 1; i < pts.length; i++) {
                lengths.push(lengths[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
            }
            const total = lengths[lengths.length - 1] || 1;
            // Tracé pointillé discret du trajet
            const lg = new THREE.BufferGeometry().setFromPoints(pts.map(q => new THREE.Vector3(q[0], q[1], q[2])));
            const lm = new THREE.LineDashedMaterial({
                color: 0x94A3B8, transparent: true, opacity: 0.5,
                dashSize: Math.max(0.04, radius * 0.045), gapSize: Math.max(0.04, radius * 0.045)
            });
            const line = new THREE.Line(lg, lm);
            line.computeLineDistances();
            model.add(line);
            // Particules : une sphère instanciée par point d'air (et deux pour la traînée)
            const count = path.opts.count || 5;
            const instMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
            const inst = new THREE.InstancedMesh(flowSphere, instMat, count * 3);
            inst.frustumCulled = false;
            inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            model.add(inst);
            flow.push({ path, pts, lengths, total, count, line, inst, instMat, part: path.part || null, tone: path.opts.tone ? new THREE.Color(path.opts.tone) : null });
        }
    };

    const flowMatrix = new THREE.Matrix4();
    const flowColor = new THREE.Color();
    const flowBase = new THREE.Color();
    const flowFinal = new THREE.Color();
    const updateFlow = time => {
        if (!flow) return;
        const pr = scene.pulse ? radius * scene.pulse : Math.max(0.03, radius * 0.022);
        for (const item of flow) {
            const { pts, lengths, total, count, inst, path } = item;
            // « on » : visible quand le schéma est allumé ; « seq » : pendant une étape de la séquence.
            const when = path.opts.when;
            const show = when === 'on' ? state.power > (path.opts.min || 0.05)
                : when === 'seq' ? !!state.seq && state.seqT >= path.opts.from && state.seqT <= path.opts.to : true;
            item.line.visible = inst.visible = show;
            if (!show) continue;
            const speed = path.opts.speed || 0.16;
            // Sélection : le flux de la pièce choisie reste vif et grossit un peu,
            // les autres flux s'estompent (même règle que les pièces 3D).
            const sel = state.selected;
            const dim = !!sel && item.part !== sel;
            const boost = !!sel && item.part === sel;
            const sizeK = dim ? 0.55 : (boost ? 1.25 : 1);
            const fadeK = dim ? 0.62 : 0;
            if (item.line && item.line.material) item.line.material.opacity = dim ? 0.20 : (boost ? 0.72 : 0.5);
            let idx = 0;
            for (let i = 0; i < count; i++) {
                const u = ((time * speed + i / count) % 1 + 1) % 1;
                const fade = Math.min(1, Math.sin(Math.PI * u) * 2.2);
                if (item.tone) flowBase.copy(item.tone);
                else if (u < 0.45) flowBase.copy(COLD);
                else if (u < 0.6) flowBase.copy(COLD).lerp(HOT_COLOR, (u - 0.45) / 0.15);
                else flowBase.copy(HOT_COLOR);
                flowFinal.copy(flowBase);
                if (fadeK) flowFinal.lerp(BG_COLOR, fadeK);
                for (let tr = 2; tr >= 0; tr--) {
                    const pu = ((u - tr * 0.024) % 1 + 1) % 1;
                    const p = pointAlong(pts, lengths, total, pu);
                    const s = (tr === 0 ? pr : pr * (1 - tr * 0.22)) * (0.4 + 0.6 * fade) * sizeK;
                    flowMatrix.makeScale(s, s, s);
                    flowMatrix.setPosition(p[0], p[1], p[2]);
                    inst.setMatrixAt(idx, flowMatrix);
                    if (tr === 0) inst.setColorAt(idx, flowFinal);
                    else inst.setColorAt(idx, flowColor.copy(flowFinal).lerp(BG_COLOR, tr === 1 ? 0.5 : 0.78));
                    idx++;
                }
            }
            inst.instanceMatrix.needsUpdate = true;
            if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        }
    };

    // Couches : quand une pièce est choisie, les couches situées au-dessus s'écartent.
    // Sans sélection, toutes les couches reviennent à leur place (composant assemblé).
    const updateLayerTargets = () => {
        const spec = layersOf() || {};
        const selLayer = state.selected ? state.partLayer.get(state.selected) : null;
        const selIdx = selLayer == null ? -1 : state.layers.findIndex(L => L.id === selLayer);
        for (const L of state.layers) {
            // Vue éclatée manuelle : toutes les couches s'écartent. Sinon, seules celles
            // situées au-dessus de la pièce choisie s'ouvrent.
            // Mode « solo » : seule la pièce choisie sort de son logement.
            const solo = !!spec.solo;
            const reveal = state.selected && spec.reveal ? spec.reveal[state.selected] || (solo ? null : []) : null;
            const opens = reveal ? reveal.includes(L.id) : selIdx >= 0 && (solo ? L.index === selIdx : L.index > selIdx);
            const idle = spec.idle && spec.idle[L.id];
            const target = idle != null ? idle : state.explode || opens ? 1 : 0;
            if (target !== L.target) {
                // Les couches s'ouvrent en cascade, de la plus proche du socle à la plus éloignée.
                L.delay = target === 1 ? (state.explode ? Math.min(0.5, L.index * 0.045) : reveal ? Math.max(0, reveal.indexOf(L.id)) * 0.10 : Math.min(0.28, Math.max(0, solo ? 0 : L.index - selIdx - 1) * 0.085)) : 0;
                L.target = target;
            }
        }
    };

    // Ombre de contact : disque flou dégradé, posé sous le modèle (une simple texture, sans carte d'ombre).
    const buildShadow = bounds => {
        shadow = null;
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d');
        if (!g) return;
        // Disque flou : alpha calculé pixel par pixel (opaque au centre, transparent au bord).
        const img = g.createImageData(128, 128);
        for (let y = 0; y < 128; y++) {
            for (let x = 0; x < 128; x++) {
                const d = Math.min(1, Math.hypot(x - 63.5, y - 63.5) / 62);
                const a = d <= 0.55 ? 0.30 - (0.16 * d / 0.55) : 0.14 * (1 - (d - 0.55) / 0.45);
                const i = (y * 128 + x) * 4;
                img.data[i] = 15; img.data[i + 1] = 23; img.data[i + 2] = 42;
                img.data[i + 3] = Math.round(Math.max(0, a) * 255);
            }
        }
        g.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const geo = new THREE.PlaneGeometry(1, 1);
        geo.rotateX(-Math.PI / 2);
        shadow = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
        const sx = bounds.max.x - bounds.min.x, sz = bounds.max.z - bounds.min.z;
        shadow.scale.set(Math.max(1, sx * 1.55), 1, Math.max(1, sz * 1.55));
        shadow.position.set((bounds.min.x + bounds.max.x) / 2, bounds.min.y - 0.02, (bounds.min.z + bounds.max.z) / 2);
        shadow.renderOrder = -1;
        model.add(shadow);
    };

    const buildScene = resetView => {
        for (const child of [...model.children]) {
            model.remove(child);
            disposeObject(child);
        }
        clearFlow();
        pinsBox.innerHTML = '';
        leads.replaceChildren();
        pinEls = [];
        matEntries = [];
        picks = [];

        const built = scene.build(state.mode);
        const layerSpec = layersOf();
        const baked = bakeFigure(built, layerSpec);
        state.parts = built.b.parts;
        state.paths = built.b.paths || [];
        state.partLayer = baked.partLayer;
        state.spinners = baked.spinners;
        state.layers = [];
        for (const g of baked.layerGroups.values()) model.add(g);
        const order = layerSpec && Array.isArray(layerSpec.order) ? layerSpec.order : [];
        const closedMap = (layerSpec && layerSpec.closed) || {};
        const openMap = (layerSpec && layerSpec.open) || {};
        const movers = (layerSpec && layerSpec.movers) || {};
        const fadeOf = (id, g) => (layerSpec.turn && layerSpec.turn[id] ? g.children.map(mesh => {
            const m = mesh.material;
            m.transparent = true;
            m.userData.full = m.opacity;
            mesh.castShadow = false;
            return m;
        }) : null);
        [...order, ...Object.keys(movers).filter(id => !order.includes(id))].forEach((id, i) => {
            const g = baked.layerGroups.get(id);
            if (!g) return;
            const closed = new THREE.Vector3().fromArray(closedMap[id] || [0, 0, 0]);
            const open = new THREE.Vector3().fromArray(openMap[id] || [0, 0, 0]);
            g.position.copy(closed);
            const mv = movers[id] || {};
            state.layers.push({
                id, index: i, group: g, closed, open, t: 0, v: 0, target: 0, delay: 0, shift: closed.clone(), turn: (layerSpec.turn && layerSpec.turn[id]) || 0, fade: fadeOf(id, g), angle: 0, seqNow: null, res: null,
                pivot: new THREE.Vector3().fromArray(mv.pivot || [0, 0, 0]),
                axis: new THREE.Vector3().fromArray(mv.axis || [1, 0, 0])
            });
        });
        layerById.clear();
        for (const L of state.layers) layerById.set(L.id, L);
        matEntries = baked.materials;
        picks = baked.picks;

        // Cadre englobant : centre et rayon de la scène, à la position assemblée
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3();
        const partBoxes = new Map();
        const boxTmp = new THREE.Box3();
        const openBox = new THREE.Box3();
        for (const mesh of baked.meshes) {
            mesh.geometry.computeBoundingBox();
            boxTmp.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
            // La vitre ouverte ne compte pas dans le cadrage.
            bounds.union(boxTmp);
            const L = state.layers.find(q => q.group === mesh.parent);
            openBox.union(L && !L.turn ? boxTmp.clone().translate(L.open.clone().sub(L.closed)) : boxTmp);
            const pid = mesh.userData.part;
            if (pid) {
                const bb = boxTmp.clone();
                const cur = partBoxes.get(pid);
                if (cur) cur.union(bb); else partBoxes.set(pid, bb);
            }
        }
        if (bounds.isEmpty()) bounds.setFromCenterAndSize(center.clone(), new THREE.Vector3(1, 1, 1));
        buildShadow(bounds);
        bounds.getCenter(center);
        const sphere = bounds.getBoundingSphere(new THREE.Sphere());
        radius = Math.max(0.5, sphere.radius);
        // Cadrage de l'ombre portée : boîte orthographique autour du modèle, avec une marge
        // pour que rien ne soit coupé pendant la rotation. Le biais suit l'échelle de la scène.
        shadowTarget.position.copy(center);
        // Lumière principale : en haut à gauche de la vue de départ de la scène.
        const lightYaw = (scene.yaw == null ? -0.55 : scene.yaw) + 0.62;
        keyLight.position.set(
            center.x - Math.sin(lightYaw) * radius * 4.6,
            center.y + radius * 4,
            center.z + Math.cos(lightYaw) * radius * 4.6
        );
        shadowDirty = true;
        const shadowCam = keyLight.shadow.camera;
        const shadowR = Math.max(0.5, radius * 1.45);
        shadowCam.left = -shadowR; shadowCam.right = shadowR;
        shadowCam.top = shadowR; shadowCam.bottom = -shadowR;
        shadowCam.near = radius * 3;
        shadowCam.far = radius * 10;
        shadowCam.updateProjectionMatrix();
        keyLight.shadow.bias = -0.0004;
        keyLight.shadow.normalBias = radius * 0.004;
        // Rayon de cadrage : la sphère englobante complète, plafonnée pour que
        // quelques longs câbles ne dézooment pas toute la figure.
        fitRadius = radius;
        openBox.getCenter(openCenter);
        openRadius = openBox.getBoundingSphere(sphere).radius;
        controls.minDistance = radius * 0.55;
        controls.maxDistance = radius * 9;
        controls.minTargetRadius = 0;
        controls.maxTargetRadius = radius * 1.6;
        camera.near = Math.max(0.01, radius * 0.015);
        camera.far = Math.max(120, radius * 40);
        camera.updateProjectionMatrix();

        // Ancres manquantes : centre de la pièce
        for (const part of state.parts) {
            if (!part.anchor) {
                const bb = partBoxes.get(part.id);
                if (bb) { const c = bb.getCenter(new THREE.Vector3()); part.anchor = [c.x, c.y, c.z]; }
                else part.anchor = [center.x, center.y, center.z];
            }
        }

        // Pastilles numérotées (DOM au-dessus du canvas)
        for (const part of state.parts) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fig3d-pin';
            const num = document.createElement('span');
            num.className = 'fig3d-pin-num';
            num.textContent = String(part.num);
            const name = document.createElement('span');
            name.className = 'fig3d-pin-name';
            name.textContent = shortName(part.label);
            btn.append(num, name);
            btn.title = part.label;
            btn.setAttribute('aria-label', part.num + ' · ' + part.label);
            btn.addEventListener('click', e => {
                e.stopPropagation();
                selectPart(state.selected === part.id ? null : part.id);
            });
            btn.addEventListener('pointerenter', () => setHover(part.id));
            btn.addEventListener('pointerleave', () => { if (state.hover === part.id) setHover(null); });
            pinsBox.appendChild(btn);
            const line = document.createElementNS(SVG, 'polyline'), dot = document.createElementNS(SVG, 'circle');
            dot.setAttribute('r', '3.5');
            leads.append(line, dot);
            pinEls.push({ part, layer: state.partLayer.get(part.id) || '', el: btn, line, dot, side: 0, ly: null, x: 0, y: 0, ax: 0, ay: 0, on: false });
        }

        if (state.paths.length) { buildFlow(); state.time = Math.max(state.time, 0.35); updateFlow(state.time); }
        if (state.selected && !state.parts.some(p => p.id === state.selected)) state.selected = null;
        updateLayerTargets();
        if (resetView) initialView();
        for (const m of matEntries) paintEntry(m);
        applyHighlight();
        state.dirty = true;
    };

    /* --- Vue initiale et cadrage --- */
    // Distance qui fait tenir toute la scène dans le cadre, à la fois en hauteur
    // et en largeur (le canvas peut être étroit sur mobile ou avec le panneau latéral).
    const fitDistance = () => {
        const vFov = THREE.MathUtils.degToRad(camera.fov);
        const aspect = Math.max(0.35, camera.aspect || 1);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
        const halfMin = Math.max(0.12, Math.min(vFov, hFov) / 2);
        const zoom = scene.zoom || 1;
        // Marge de 8 % pour que les pastilles et le contour ne touchent pas les bords.
        // Pièce large et cadre étroit : on recule un peu pour que les étiquettes restent à côté.
        const w = state.w || 0, room = scene.wide && w >= 760 ? 0.78 * state.h * scene.wide / (w / 2 - 204) : 1;
        return (fitRadius / Math.sin(halfMin)) * 1.08 * Math.max(1, Math.min(1.3, room)) / zoom;
    };
    const viewDir = ([yaw, pitch]) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const initialPose = () => {
        const yaw = scene.yaw == null ? -0.55 : scene.yaw;
        const pitch = scene.pitch == null ? 0.3 : scene.pitch;
        const dist = Math.max(controls.minDistance, Math.min(controls.maxDistance, fitDistance()));
        const cp = Math.cos(pitch);
        return {
            pos: new THREE.Vector3(
                center.x - Math.sin(yaw) * cp * dist,
                center.y + Math.sin(pitch) * dist,
                center.z + Math.cos(yaw) * cp * dist
            ),
            target: center.clone()
        };
    };
    const initialView = () => {
        camFly = null;
        const pose = initialPose();
        camera.position.copy(pose.pos);
        controls.target.copy(pose.target);
        state.userMoved = false;
        controls.update();
        state.dirty = true;
    };
    // Vol de caméra : on tourne autour du modèle (jamais à travers lui) jusqu'à la vue voulue.
    const flyTo = (pos, target, dur, home) => {
        if (still()) {
            camera.position.copy(pos);
            controls.target.copy(target);
            controls.update();
            state.userMoved = !home;
            state.dirty = true;
            schedule(state);
            return;
        }
        const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
        const to = new THREE.Spherical().setFromVector3(pos.clone().sub(target));
        let turn = to.theta - from.theta;
        turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
        camFly = { t: 0, dur, from, to, turn, fromTarget: controls.target.clone(), target: target.clone(), home };
        state.userMoved = !home;
        state.dirty = true;
        schedule(state);
    };
    const resetViewAnimated = () => {
        const pose = initialPose();
        state.focused = false;
        flyTo(pose.pos, pose.target, 0.9, true);
    };
    // Rapproche la caméra de la pièce choisie ; scene.views donne l'angle des pièces cachées
    // depuis la vue de départ (face arrière, dessous…).
    const focusPart = id => {
        const part = state.parts.find(p => p.id === id);
        if (!part) {
            if (state.focused) resetViewAnimated();
            return;
        }
        const L = layerById.get(state.partLayer.get(id) || '');
        const goal = new THREE.Vector3().fromArray(part.anchor);
        if (L) goal.addScaledVector(L.open, 0.8);
        const target = center.clone().lerp(goal, 0.45);
        const view = scene.views && scene.views[id];
        const dir = view
            ? viewDir(view)
            : camFly ? new THREE.Vector3().setFromSpherical(camFly.to).normalize() : camera.position.clone().sub(controls.target).normalize();
        const dist = Math.max(controls.minDistance, fitDistance() * Math.max(camera.aspect < 1.7 ? 1.1 : 0, (scene.focus && scene.focus[id]) || 0.80));
        state.focused = true;
        flyTo(target.clone().addScaledVector(dir, dist), target, 1.0, false);
    };

    const orbitBy = (dYaw, dPitch) => {
        state.userMoved = true;
        camFly = null;
        const off = camera.position.clone().sub(controls.target);
        const sph = new THREE.Spherical().setFromVector3(off);
        sph.theta += dYaw;
        sph.phi = Math.max(0.12, Math.min(Math.PI - 0.12, sph.phi - dPitch));
        off.setFromSpherical(sph);
        camera.position.copy(controls.target).add(off);
        controls.update();
        state.dirty = true;
        schedule(state);
    };

    const zoomBy = factor => {
        state.userMoved = true;
        camFly = null;
        const off = camera.position.clone().sub(controls.target);
        const nl = Math.max(controls.minDistance, Math.min(controls.maxDistance, off.length() / factor));
        off.setLength(nl);
        camera.position.copy(controls.target).add(off);
        controls.update();
        state.dirty = true;
        schedule(state);
    };

    /* --- Rendu et pastilles --- */
    const render = () => {
        if (state.disposed || !state.w || !state.h) return;
        if (shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
        renderer.render(world, camera);
        // Les pastilles ne bougent que si la caméra ou une couche a bougé.
        if (pinsDirty || !pinCam.equals(camera.matrixWorldInverse)) {
            pinCam.copy(camera.matrixWorldInverse);
            pinsDirty = false;
            updatePins();
        }
        state.dirty = pinsMoving;
    };

    const flySph = new THREE.Spherical();
    const pinProj = new THREE.Vector3();
    const updatePins = () => {
        const W = state.w, H = state.h;
        if (!W || !H) return;
        const raw = [];
        for (const pin of pinEls) {
            const a = pin.part.anchor;
            const L = pin.layer ? layerById.get(pin.layer) : null;
            pinProj.set(
                a[0] + (L ? L.shift.x : 0),
                a[1] + (L ? L.shift.y : 0),
                a[2] + (L ? L.shift.z : 0)
            ).project(camera);
            const behind = pinProj.z > 1 || pinProj.z < -1;
            const x = (pinProj.x * 0.5 + 0.5) * W, y = (-pinProj.y * 0.5 + 0.5) * H;
            pin.on = !behind && !(L && !L.group.visible) && x > -30 && y > -30 && x < W + 30 && y < H + 30;
            pin.ax = x; pin.ay = y; pin.x = x; pin.y = y;
            if (pin.on) raw.push(pin);
        }
        // Grand écran : étiquettes avec le nom, rangées de chaque côté du modèle.
        const named = W >= 760 && H >= 330;
        if (named !== wasNamed) {
            wasNamed = named;
            state.el.classList.toggle('fig3d-named', named);
        }
        pinsMoving = false;
        if (named) { layoutNames(raw, W, H); markPins(); return; }
        // Petit écran : simples numéros, écartés s'ils sont trop proches.
        const pinR = 12;
        const minGap = pinR * 2.5;
        for (let it = 0; it < 14; it++) {
            let moved = false;
            for (let i = 0; i < raw.length; i++) {
                for (let j = i + 1; j < raw.length; j++) {
                    const a = raw[i], b = raw[j];
                    let dx = b.x - a.x, dy = b.y - a.y;
                    let d = Math.hypot(dx, dy);
                    if (d >= minGap) continue;
                    if (d < 0.01) { dx = j - i; dy = -1; d = Math.hypot(dx, dy); }
                    const push = (minGap - d) / 2 + 1.5;
                    const ux = dx / d, uy = dy / d;
                    a.x -= ux * push; a.y -= uy * push;
                    b.x += ux * push; b.y += uy * push;
                    a.x += (a.ax - a.x) * 0.12; a.y += (a.ay - a.y) * 0.12;
                    b.x += (b.ax - b.x) * 0.12; b.y += (b.ay - b.y) * 0.12;
                    moved = true;
                }
            }
            for (const p of raw) {
                p.x = Math.max(16, Math.min(W - 16, p.x));
                p.y = Math.max(16, Math.min(H - 16, p.y));
            }
            if (!moved) break;
        }
        for (const pin of raw) pin.el.style.transform = 'translate(' + (pin.x - pinR).toFixed(1) + 'px,' + (pin.y - pinR).toFixed(1) + 'px)';
        markPins();
    };
    let wasNamed = null, pinsMoving = false;
    // État visuel d'une étiquette : on ne touche à la page que s'il a changé.
    const markPins = () => {
        for (const pin of pinEls) {
            const id = pin.part.id, sel = id === state.selected, hov = id === state.hover;
            const key = !pin.on ? 'off' : (wasNamed ? 'n' : '') + pin.side + (sel ? ' active' : '') + (hov ? ' hover' : '')
                + (state.selected && !sel && !hov ? ' dim' : '') + (state.lit.includes(id) ? ' lit' : '');
            if (key === pin.key) continue;
            pin.key = key;
            const lead = pin.on && wasNamed;
            pin.el.style.display = pin.on ? '' : 'none';
            pin.line.style.display = pin.dot.style.display = lead ? '' : 'none';
            const cls = key.replace(/^\S*/, '');
            pin.el.className = 'fig3d-pin' + cls + (wasNamed ? ' named' : '');
            pin.line.setAttribute('class', cls.trim());
            pin.dot.setAttribute('class', cls.trim());
            pin.el.setAttribute('aria-pressed', sel ? 'true' : 'false');
        }
    };
    const layoutNames = (list, W, H) => {
        const mid = W / 2, gap = 31, reach = Math.min(mid - 204, H * (scene.wide || 0.62));
        const max = Math.ceil(list.length / 2) + 1;
        // Côté le plus proche ; on ne change de côté que si la pièce a nettement traversé.
        for (const p of list) {
            const far = (p.ax - mid) / W;
            if (!p.side || Math.abs(far) > 0.05) p.side = far < 0 ? -1 : 1;
        }
        for (const side of [-1, 1]) {
            const mine = list.filter(p => p.side === side).sort((a, b) => side * (a.ax - b.ax));
            while (mine.length > max) mine.shift().side = -side;
        }
        for (const side of [-1, 1]) {
            const mine = list.filter(p => p.side === side).sort((a, b) => a.ay - b.ay);
            const top = side > 0 ? 74 : 30, end = H - (side > 0 ? 78 : 48);
            let y = top - gap;
            for (const p of mine) y = p.ty = Math.max(y + gap, Math.min(end, Math.max(top, p.ay)));
            y = end + gap;
            for (let i = mine.length - 1; i >= 0; i--) y = mine[i].ty = Math.min(mine[i].ty, y - gap);
            for (const p of mine) {
                if (p.ly == null || still()) p.ly = p.ty;
                p.ly += (p.ty - p.ly) * 0.22;
                if (Math.abs(p.ty - p.ly) > 0.4) pinsMoving = pinsDirty = true; else p.ly = p.ty;
                if (p.wasSide !== side) { p.wasSide = side; p.ly = p.ty; }
                const x = mid + side * reach, ly = p.ly.toFixed(1);
                p.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + ly + 'px) translate(' + (side < 0 ? '-100%' : '0') + ',-50%)';
                p.line.setAttribute('points', x.toFixed(1) + ',' + ly + ' ' + (x - side * 18).toFixed(1) + ',' + ly + ' ' + p.ax.toFixed(1) + ',' + p.ay.toFixed(1));
                p.dot.setAttribute('cx', p.ax.toFixed(1));
                p.dot.setAttribute('cy', p.ay.toFixed(1));
            }
        }
    };

    /* --- Surbrillance : la pièce choisie passe en bleu net, les autres s'effacent --- */
    const applyHighlight = () => {
        // Cibles seulement : le fondu est calculé dans tick().
        for (const entry of matEntries) {
            const id = entry.part;
            let glow = 0, dim = 0, sel = 0;
            if (state.selected) {
                // Pièce choisie : bleu franc (#2563EB) + émission bleue pour qu'elle ressorte
                // même dans les zones sombres. Les autres pièces s'éclaircissent et s'effacent.
                if (id === state.selected) { glow = 0.22; sel = 0.66; dim = 0; }
                else if (id === state.hover) { glow = 0.22; sel = 0.30; dim = 0.40; }
                else dim = 0.52;
            } else if (id === state.hover || state.lit.includes(id)) {
                glow = 0.24; sel = 0.42;
            }
            entry.glowT = glow;
            entry.dimT = dim;
            entry.selT = sel;
        }
        pinsDirty = true;
        schedule(state);
    };

    /* --- Survol, sélection, infos, puces --- */
    const refreshChips = () => {
        // Ne reconstruit les puces que si la liste des pièces a changé (changement de
        // mode) : la sélection met seulement à jour les classes, sans perdre le focus clavier.
        const kids = [...chips.children];
        const same = kids.length === state.parts.length && kids.every((btn, i) => btn.dataset.part === state.parts[i].id);
        if (!same) {
            chips.innerHTML = '';
            for (const part of state.parts) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'fig3d-chip';
                btn.dataset.part = part.id;
                btn.setAttribute('aria-pressed', 'false');
                btn.innerHTML = '<span class="fig3d-num">' + part.num + '</span>' + part.label;
                btn.addEventListener('click', () => selectPart(state.selected === part.id ? null : part.id));
                btn.addEventListener('pointerenter', () => setHover(part.id));
                btn.addEventListener('pointerleave', () => { if (state.hover === part.id) setHover(null); });
                chips.appendChild(btn);
            }
        }
        for (const btn of chips.children) {
            const id = btn.dataset.part;
            btn.classList.toggle('active', state.selected === id);
            btn.classList.toggle('hover', state.hover === id);
            btn.setAttribute('aria-pressed', state.selected === id ? 'true' : 'false');
        }
    };
    const refreshInfo = () => {
        const part = state.parts.find(p => p.id === (state.selected || state.hover));
        if (part) {
            const tag = !state.selected ? '<span class="fig3d-hover-tag">survol</span>' : '';
            info.innerHTML = '<p class="fig3d-info-title"><span class="fig3d-num">' + part.num + '</span>' + part.label + tag + '</p><p class="fig3d-info-desc">' + part.desc + '</p>';
            return;
        }
        // Schéma allumé : une phrase dit ce qui bouge et ce que veulent dire les couleurs.
        const on = sceneActions().flatMap(a => a.levels || []).find(l => l.info && l.v === state.powerT);
        info.innerHTML = '<p class="fig3d-info-desc">' + ((on && on.info) || scene.help || 'Fais tourner le schéma et touche une pièce pour voir son rôle.') + '</p>';
    };
    const setHover = id => {
        if (state.hover === id) return;
        state.hover = id;
        for (const btn of chips.children) btn.classList.toggle('hover', btn.dataset.part === id);
        refreshInfo();
        applyHighlight();
        state.dirty = true;
        schedule(state);
    };
    const selectPart = id => {
        wake();
        if (id && state.seq) stopSequence();
        const changed = state.selected !== id;
        state.selected = id;
        if (changed && id) askMotion();
        if (changed) focusPart(id);
        updateLayerTargets();
        state.dirty = true;
        refreshChips();
        refreshInfo();
        applyHighlight();
        schedule(state);
    };
    state.selectPart = selectPart;
    // Accès en lecture pour les tests et le diagnostic (couleur courante d'une pièce, caméra).
    state.debugInfo = () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures, level: currentLevel() });
    state.debugCamera = () => {
        const off = camera.position.clone().sub(controls.target);
        return { dist: off.length(), aspect: camera.aspect, near: camera.near, far: camera.far, minDistance: controls.minDistance, maxDistance: controls.maxDistance };
    };

    const setAuto = on => {
        state.auto = on;
        controls.autoRotate = on;
        rotBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        state.dirty = true;
        schedule(state);
    };

    /* --- Barre d'outils --- */
    // Deux boutons visibles (agrandir, options) ; le reste est écrit en clair dans le menu.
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
    const makeItem = (label, fn, keepOpen) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fig3d-item';
        btn.textContent = label;
        btn.addEventListener('click', e => { e.stopPropagation(); fn(); if (!keepOpen) openMenu(false); });
        menu.appendChild(btn);
        return btn;
    };
    const fullBtn = makeButton('⤢', 'Agrandir le schéma', btn => setFull(!state.el.classList.contains('fig3d-full')));
    fullBtn.classList.add('wide');
    const menuBtn = makeButton('⋯', 'Options du schéma', () => openMenu(menu.hidden));
    menuBtn.setAttribute('aria-expanded', 'false');
    const openMenu = on => {
        if (menu.hidden === !on) return;
        // Le focus clavier revient sur le bouton si le menu se ferme pendant qu'il y est.
        if (!on && menu.contains(document.activeElement)) menuBtn.focus({ preventScroll: true });
        menu.hidden = !on;
        menuBtn.setAttribute('aria-expanded', on ? 'true' : 'false');
        menuBtn.classList.toggle('active', on);
    };
    // Un clic ailleurs ou la touche Échap ferme le menu.
    const onOutside = e => { if (!menu.hidden && !menu.contains(e.target) && !menuBtn.contains(e.target)) openMenu(false); };
    document.addEventListener('pointerdown', onOutside, true);
    stage.addEventListener('keydown', e => {
        if (e.key !== 'Escape' || menu.hidden) return;
        openMenu(false);
        e.preventDefault();
        e.stopPropagation();
    }, true);
    makeItem('Voir l\'animation d\'ouverture', () => { askMotion(); wake(); playIntro(); });
    makeItem('Recentrer la vue', () => resetViewAnimated());
    makeItem('Zoomer', () => zoomBy(1.15), true);
    makeItem('Dézoomer', () => zoomBy(1 / 1.15), true);
    const rotBtn = makeItem('Rotation automatique', () => setAuto(!state.auto));
    rotBtn.setAttribute('aria-pressed', state.auto ? 'true' : 'false');
    if (scene.layers) {
        explodeBtn = document.createElement('button');
        explodeBtn.type = 'button';
        explodeBtn.className = 'fig3d-action soft';
        explodeBtn.addEventListener('click', ev => { ev.stopPropagation(); setExplode(!state.explode); });
        syncExplodeBtn();
    }
    // Rendu léger par défaut ; le rendu détaillé se choisit ici et reste gardé pour la suite.
    const levelBtn = makeItem('Rendu détaillé (HD)', () => setLevel(isLight() ? 'detaille' : 'leger', true));
    const syncLevelBtn = () => {
        levelBtn.setAttribute('aria-pressed', isLight() ? 'false' : 'true');
        levelBtn.title = 'Reflets et ombres : plus beau, mais demande plus au PC';
    };
    syncLevelBtn();

    // Décomposition : toutes les pièces s'écartent et la caméra recule pour tout garder à l'image.
    const setExplode = on => {
        askMotion();
        wake();
        if (state.seq) stopSequence();
        state.explode = on;
        syncExplodeBtn();
        if (state.selected) selectPart(null);
        updateLayerTargets();
        if (on) {
            const view = scene.openView || [scene.yaw == null ? -0.55 : scene.yaw, scene.pitch == null ? 0.3 : scene.pitch];
            const dist = fitDistance() * Math.max(1, openRadius / fitRadius) * 1.13;
            state.focused = false;
            flyTo(viewDir(view).multiplyScalar(dist).add(openCenter), openCenter.clone(), 1.1, false);
        } else resetViewAnimated();
        state.dirty = true;
        schedule(state);
    };

    /* --- Animation d'ouverture : la caméra arrive en tournant, les pièces se rassemblent --- */
    let introDone = false;
    const playIntro = () => {
        introDone = true;
        if (still()) return;
        if (state.seq) stopSequence();
        state.explode = false;
        syncExplodeBtn();
        if (state.selected) selectPart(null);
        updateLayerTargets();
        const idle = (layersOf() || {}).idle || {};
        let i = 0;
        for (const L of state.layers) {
            L.v = 0;
            const turned = idle[L.id] === 1;
            L.t = turned ? 0 : 1;
            // Les portes s'ouvrent en dernier, une fois les pièces en place.
            L.delay = turned ? 1.15 : 0.25 + Math.min(0.7, i++ * 0.07);
        }
        const pose = initialPose(), off = pose.pos.clone().sub(pose.target);
        const sph = new THREE.Spherical().setFromVector3(off);
        sph.theta -= 0.85; sph.phi = Math.max(0.2, sph.phi - 0.16); sph.radius *= 1.45;
        controls.target.copy(pose.target);
        camera.position.setFromSpherical(sph).add(pose.target);
        camera.lookAt(pose.target);
        flyTo(pose.pos, pose.target, 1.9, true);
        pinsDirty = shadowDirty = state.dirty = true;
        schedule(state);
    };

    /* --- Actions animées propres à chaque scène --- */
    const sceneActions = () => (typeof scene.actions === 'function' ? scene.actions(state.mode) : scene.actions) || [];
    let actionBtns = [];
    const showSay = text => {
        if (say.textContent !== text) say.textContent = text;
        say.hidden = !text;
    };
    const stopSequence = () => {
        state.seq = null;
        state.seqT = 0;
        showSay('');
        // Les pièces en mouvement finissent leur trajet en douceur (reste qui s'efface).
        for (const L of state.layers) { L.group.visible = true; L.res = L.seqNow; L.seqNow = null; }
        pinsBox.classList.remove('quiet');
        leads.classList.remove('quiet');
        state.lit = [];
        shadowDirty = pinsDirty = true;
        applyHighlight();
        if (state.seqCam) {
            state.seqCam = false;
            resetViewAnimated();
        }
        syncActions();
        state.dirty = true;
        schedule(state);
    };
    const runAction = a => {
        askMotion();
        wake();
        if (a.levels) {
            const i = a.levels.findIndex(l => l.v === state.powerT);
            state.powerT = a.levels[(i + 1) % a.levels.length].v;
        } else if (state.seq === a.seq) {
            stopSequence();
            return;
        } else {
            const wasOpen = state.explode;
            state.explode = false;
            syncExplodeBtn();
            if (state.selected) selectPart(null);
            updateLayerTargets();
            if (wasOpen && !a.seq.cam) resetViewAnimated();
            state.seq = a.seq;
            pinsBox.classList.add('quiet');
            leads.classList.add('quiet');
            state.seqT = 0;
            // On recule et on vise plus haut pour garder toutes les pièces dans l'image.
            if (a.seq.cam) {
                const [zoom, lift] = a.seq.cam;
                const pose = initialPose();
                const off = pose.pos.clone().sub(pose.target).multiplyScalar(zoom);
                const target = pose.target.clone();
                target.y += lift;
                state.focused = false;
                flyTo(target.clone().add(off), target, 0.7, false);
                state.seqCam = true;
            }
        }
        syncActions();
        state.dirty = true;
        schedule(state);
    };
    const syncActions = () => {
        for (const { a, btn } of actionBtns) {
            const running = !!a.seq && state.seq === a.seq;
            const i = a.levels ? a.levels.findIndex(l => l.v === state.powerT) : -1;
            btn.textContent = a.levels ? a.levels[Math.max(0, i)].label : (running ? '■ Arrêter' : '▶ ' + a.label);
            btn.classList.toggle('on', running || (!!a.levels && state.powerT > 0));
        }
        refreshInfo();
    };
    const buildActions = () => {
        actionsBox.innerHTML = '';
        for (const { a, btn } of actionBtns) if (a.menu) btn.remove();
        actionBtns = sceneActions().map(a => {
            // Action secondaire : rangée en haut du menu.
            if (a.menu) {
                const item = makeItem('', () => runAction(a));
                item.title = a.title || '';
                menu.prepend(item);
                return { a, btn: item };
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fig3d-action';
            btn.title = a.title || a.label || '';
            btn.addEventListener('click', ev => { ev.stopPropagation(); runAction(a); });
            actionsBox.appendChild(btn);
            return { a, btn };
        });
        if (explodeBtn) actionsBox.appendChild(explodeBtn);
        syncActions();
    };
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
        // Le changement de taille déclenchera resize() : on revient au cadrage auto.
        state.userMoved = false;
        fullBtn.textContent = on ? '⤡ Réduire' : '⤢';
        fullBtn.title = on ? 'Réduire le schéma' : 'Agrandir le schéma';
        fullBtn.setAttribute('aria-label', fullBtn.title);
        state.visible = true;
        state.dirty = true;
        state.lastTs = 0;
        requestAnimationFrame(() => {
            resize();
            if (on) canvas.focus({ preventScroll: true });
            else if (state.savedScroll !== undefined) window.scrollTo(0, state.savedScroll);
            state.dirty = true;
            schedule(state);
        });
    }
    const onDocKey = e => {
        if (e.key === 'Escape' && !e.defaultPrevented && state.el.classList.contains('fig3d-full')) setFull(false);
    };
    document.addEventListener('keydown', onDocKey);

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
            stopSequence();
            state.explode = false;
            syncExplodeBtn();
            buildScene(true);
            seat();
            buildActions();
            refreshChips();
            refreshInfo();
            schedule(state);
        });
        state.toggleBtn.classList.add('wide');
    }

    /* --- Taille du canvas et rendu à la demande --- */
    // Qualité adaptative : si le rendu devient lent (machine modeste, grand écran),
    // on baisse progressivement la résolution interne sans toucher à la taille affichée.
    const maxRatio = () => Math.min(isLight() ? 1.25 : 2, window.devicePixelRatio || 1);
    let targetPixelRatio = maxRatio();
    let currentPixelRatio = targetPixelRatio;
    let perfTime = 0, perfFrames = 0;
    let frameGap = 9;   // temps mini entre deux images en mode léger (ms)
    const applyPixelRatio = pr => {
        const next = Math.max(0.75, Math.min(targetPixelRatio, Math.round(pr * 100) / 100));
        if (Math.abs(next - currentPixelRatio) < 0.01) return;
        currentPixelRatio = next;
        renderer.setPixelRatio(next);
        if (state.w && state.h) renderer.setSize(state.w, state.h, false);
        state.dirty = true;
    };
    const trackPerf = dt => {
        if (!dt || document.visibilityState === 'hidden') return;
        perfTime += dt;
        perfFrames++;
        if (perfFrames < 40) return;
        const avg = perfTime / perfFrames;
        perfTime = 0; perfFrames = 0;
        const slow = !isLight() ? 0.034 : frameGap > 20 ? 0.045 : 0.023;
        if (avg > slow && currentPixelRatio > (isLight() ? 0.75 : 1)) applyPixelRatio(currentPixelRatio - 0.25);
        else if (avg > slow && isLight()) frameGap = 28;
        else if (avg > slow && !isLight()) setLevel('leger', false);
        else if (!isLight() && avg < 0.021 && currentPixelRatio < targetPixelRatio) applyPixelRatio(currentPixelRatio + 0.25);
    };
    const resize = () => {
        if (state.disposed) return;
        const rect = canvas.getBoundingClientRect();
        const w = Math.round(rect.width), h = Math.round(rect.height);
        if (!w || !h) return;
        if (w === state.w && h === state.h && canvas.width === Math.round(w * renderer.getPixelRatio())) return;
        state.w = w; state.h = h;
        // Écran changé (zoom du navigateur, autre moniteur) : on suit la densité de pixels courante.
        targetPixelRatio = maxRatio();
        if (currentPixelRatio > targetPixelRatio) currentPixelRatio = targetPixelRatio;
        renderer.setPixelRatio(currentPixelRatio);
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        pinsDirty = true;
        camera.updateProjectionMatrix();
        // Tant que l'utilisateur n'a pas bougé la caméra, on recadre la figure pour le
        // nouveau format (mobile, panneau latéral, plein écran).
        if (!state.userMoved && !camFly && fitRadius > 0) {
            const pose = initialPose();
            camera.position.copy(pose.pos);
            controls.target.copy(pose.target);
            controls.update();
        }
        state.dirty = true;
        schedule(state);
    };

    // Applique la surbrillance d'un matériau : teinte, lueur, et voyants allumés au repos.
    const paintEntry = e => {
        e.u.uGlow.value = e.glow;
        e.u.uDim.value = e.dim;
        e.u.uSel.value = e.sel;
        if (e.own) e.u.uOwn.value = e.own * Math.min(1, state.power);
    };

    const seqOut = [0, 0, 0, 0];

    const tick = ts => {
        state.raf = 0;
        if (!state.visible || state.disposed || contextLost) return;
        // Mode léger : 60 images par seconde au plus, 30 si le PC a du mal à suivre (voir trackPerf).
        if (isLight() && state.lastTs && ts - state.lastTs < frameGap) { schedule(state); return; }
        const real = state.lastTs ? Math.min(0.1, (ts - state.lastTs) / 1000) : 0;
        // Après un accroc, l'animation ralentit un instant au lieu de sauter.
        const dt = Math.min(0.04, real);
        state.lastTs = ts;
        const moved = camFly ? false : controls.update(dt || null);
        if (moved) state.dirty = true;
        // Retour de caméra animé vers la vue d'origine.
        if (camFly) {
            camFly.t = Math.min(1, camFly.t + dt / camFly.dur);
            const u = camFly.t, k = u * u * u * (u * (u * 6 - 15) + 10), f = camFly;
            flySph.set(f.from.radius + (f.to.radius - f.from.radius) * k, f.from.phi + (f.to.phi - f.from.phi) * k, f.from.theta + f.turn * k);
            controls.target.lerpVectors(f.fromTarget, f.target, k);
            camera.position.setFromSpherical(flySph).add(controls.target);
            camera.lookAt(controls.target);
            if (camFly.t >= 1) { if (camFly.home) state.userMoved = false; camFly = null; }
            state.dirty = true;
        }
        // Marche / arrêt : montée et descente douces des ventilateurs, voyants et flux.
        if (state.power !== state.powerT) {
            const gap = state.powerT - state.power, step = dt * 0.9;
            state.power = still() || Math.abs(gap) <= step ? state.powerT : state.power + Math.sign(gap) * step;
            for (const e of matEntries) if (e.own) paintEntry(e);
            state.dirty = true;
        }
        // Mode léger : sans aucune utilisation pendant 15 s, tout ralentit puis s'arrête (PC et
        // batterie au repos). Passer la souris sur le schéma relance l'animation.
        const resting = isLight() && !state.seq && ts - state.lastUse > 15000;
        state.rest = Math.max(0, Math.min(1, state.rest + (resting ? -dt : dt) * 0.8));
        const pace = still() ? 0 : state.power * state.rest;
        const spin = pace > 0 && state.spinners.length > 0;
        if (spin) {
            for (const sp of state.spinners) sp.group.rotateZ(sp.speed * pace * dt);
            state.dirty = true;
        }
        // Séquence (montage, copie…) : avance du temps et phrase de l'étape.
        if (state.seq) {
            state.seqT += dt;
            const sq = state.seq, t = state.seqT;
            showSay(captionAt(sq.say, t));
            for (const [from, v] of sq.power || []) if (t >= from) state.powerT = v;
            // Pièces éclairées pendant l'étape en cours.
            const lit = (sq.light || []).filter(l => t >= l[0] && t < l[1]).flatMap(l => l[2]);
            if (lit.join() !== state.lit.join()) { state.lit = lit; applyHighlight(); }
            for (const L of state.layers) if (sq.appear && sq.appear[L.id] != null) L.group.visible = t >= sq.appear[L.id];
            state.dirty = true;
            if (state.seqT >= state.seq.dur) stopSequence();
        }
        // Couches : écartement en cascade et rangement animés (courbe d'accélération douce).
        let layersMoving = false;
        for (const L of state.layers) {
            if (L.t !== L.target) {
                if (still()) { L.t = L.target; L.v = 0; }
                else if (L.delay > 0) L.delay = Math.max(0, L.delay - dt);
                else {
                    // Ressort sans rebond : départ et arrivée doux, même si on change d'avis en route.
                    const w = L.turn ? 3.6 : 5.6, x = L.t - L.target, c = L.v + w * x, k = Math.exp(-w * dt);
                    L.t = L.target + (x + c * dt) * k;
                    L.v = (L.v - w * c * dt) * k;
                    if (Math.abs(L.t - L.target) < 0.0006 && Math.abs(L.v) < 0.006) { L.t = L.target; L.v = 0; }
                }
                state.dirty = true;
                shadowDirty = pinsDirty = true;
            }
            L.shift.copy(L.closed).lerp(L.open, L.t);
            L.angle = L.turn * L.t;
            const keys = state.seq && state.seq.tracks && state.seq.tracks[L.id];
            if (keys) {
                sampleTrack(keys, state.seqT, seqOut);
                L.seqNow = [seqOut[0], seqOut[1], seqOut[2], seqOut[3]];
                L.res = null;
            } else if (L.res) {
                const k = still() ? 0 : Math.exp(-dt * 5);
                L.res = L.res.map(q => q * k);
                if (Math.max(...L.res.map(Math.abs)) < 0.0008) L.res = null;
                layersMoving = state.dirty = pinsDirty = shadowDirty = true;
            }
            const extra = keys ? L.seqNow : L.res;
            if (extra) {
                L.shift.x += extra[0]; L.shift.y += extra[1]; L.shift.z += extra[2];
                L.angle += extra[3];
                pinsDirty = shadowDirty = true;
            }
            // Porte ou panneau ouvert : il s'efface pour laisser la vue libre.
            if (L.fade) {
                const see = 1 - Math.max(0, Math.min(1, (L.angle / L.turn - 0.45) / 0.5));
                L.group.visible = see > 0.01;
                for (const m of L.fade) m.opacity = m.userData.full * see;
            }
            if (L.angle) {
                L.group.quaternion.setFromAxisAngle(L.axis, L.angle);
                // Rotation autour du pivot de la pièce (charnière du levier, bas du loquet…).
                L.group.position.copy(L.pivot).applyQuaternion(L.group.quaternion).negate().add(L.pivot).add(L.shift);
            } else {
                L.group.quaternion.identity();
                L.group.position.copy(L.shift);
            }
            if (L.t !== L.target) layersMoving = true;
        }
        // Surbrillance : fondu doux entre les états (survol, pièce sélectionnée en bleu).
        let hlMoving = false;
        const hk = still() ? 1 : 1 - Math.exp(-dt * 11);
        for (const e of matEntries) {
            const dg = e.glowT - e.glow, dd = e.dimT - e.dim, ds = e.selT - e.sel;
            if (Math.abs(dg) > 0.004 || Math.abs(dd) > 0.004 || Math.abs(ds) > 0.004) {
                e.glow += dg * hk;
                e.dim += dd * hk;
                e.sel += ds * hk;
                paintEntry(e);
                hlMoving = true;
            } else if (e.glow !== e.glowT || e.dim !== e.dimT || e.sel !== e.selT) {
                e.glow = e.glowT;
                e.dim = e.dimT;
                e.sel = e.selT;
                paintEntry(e);
                // Dernière étape du fondu : il faut redessiner pour appliquer la couleur exacte.
                state.dirty = true;
            }
        }
        if (hlMoving) state.dirty = true;
        // Les trajets réservés à une séquence ne font pas tourner la boucle au repos.
        const flowing = !!flow && !still() && (state.seq ? true : pace > 0 && state.paths.some(p => p.opts.when !== 'seq'));
        if (flow) {
            if (flowing) { state.time += dt * (state.seq ? 1 : pace); state.dirty = true; }
            if (state.dirty) updateFlow(state.time);
        }
        // La résolution change avant le dessin : après, elle effacerait l'image (éclair blanc).
        trackPerf(real);
        if (state.dirty) render();
        // La boucle s'arrête quand rien ne bouge (plus de rotation, d'air, de couche, de ventilateur ni de glissement).
        if (state.auto || flowing || spin || state.seq || state.power !== state.powerT || layersMoving || hlMoving || pinsMoving || camFly || state.dragging || moved || state.dirty) schedule(state);
        else state.lastTs = 0;
    };
    const schedule = st => {
        if (st.disposed || !st.visible) return;
        if (!st.raf) st.raf = requestAnimationFrame(tick);
    };
    state.schedule = schedule;

    controls.addEventListener('change', () => {
        state.dirty = true;
        schedule(state);
    });
    controls.addEventListener('start', () => {
        state.dragging = true;
        state.userMoved = true;
        camFly = null;
        wake();
        if (state.auto) setAuto(false);
        schedule(state);
    });
    controls.addEventListener('end', () => {
        state.dragging = false;
        schedule(state);
    });

    /* --- Raycaster : pièce sous le curseur --- */
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const NO_SHIFT = [0, 0, 0];
    const partAt = (clientX, clientY) => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
        ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(ndc, camera);
        const o = raycaster.ray.origin, d = raycaster.ray.direction;
        const O = [o.x, o.y, o.z], D = [d.x, d.y, d.z];
        let best = Infinity, found = null;
        for (const p of picks) {
            const L = layerById.get(p.layer), s = L ? [L.shift.x, L.shift.y, L.shift.z] : NO_SHIFT;
            let t0 = 0, t1 = best;
            for (let k = 0; k < 3 && t0 <= t1; k++) {
                const inv = 1 / (D[k] || 1e-9);
                let a = (p.min[k] + s[k] - O[k]) * inv, b = (p.max[k] + s[k] - O[k]) * inv;
                if (a > b) { const q = a; a = b; b = q; }
                if (a > t0) t0 = a;
                if (b < t1) t1 = b;
            }
            if (t0 > t1 || t0 >= best) continue;
            if (p.holes) {
                // Point d'entrée dans un trou de la plaque : on regarde ce qu'il y a derrière.
                const q = [0, 1, 2].map(k => O[k] + D[k] * t0 - s[k] - p.holes.c[k]);
                const x = q[0] * p.holes.u[0] + q[1] * p.holes.u[1] + q[2] * p.holes.u[2];
                const y = q[0] * p.holes.v[0] + q[1] * p.holes.v[1] + q[2] * p.holes.v[2];
                if (p.holes.list.some(h => (h.r ? Math.hypot(x - h.x, y - h.y) < h.r : Math.abs(x - h.x) < h.w / 2 && Math.abs(y - h.y) < h.h / 2))) continue;
            }
            best = t0;
            found = p.part;
        }
        return found;
    };

    /* --- Souris / tactile --- */
    let downX = 0, downY = 0, downBtn = -1, pointed = false;
    // Capture : Maj + clic gauche = déplacement (pan) au lieu de rotation.
    canvas.addEventListener('pointerdown', e => {
        if (e.button === 0) controls.mouseButtons.LEFT = e.shiftKey ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
        downX = e.clientX; downY = e.clientY; downBtn = e.button; pointed = false;
    }, { capture: true });
    let lastPickTs = 0;
    canvas.addEventListener('pointermove', e => {
        if (e.buttons) {
            if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 5) pointed = true;
            return;
        }
        // Le test de survol (lancer de rayon) est limité à ~30 fois par seconde.
        const now = performance.now();
        if (now - lastPickTs < 30) return;
        lastPickTs = now;
        wake();
        if (state.rest < 1) schedule(state);
        const id = partAt(e.clientX, e.clientY);
        canvas.style.cursor = id ? 'pointer' : 'grab';
        setHover(id);
    });
    canvas.addEventListener('pointerup', e => {
        if (e.button !== 0 || pointed) return;
        canvas.style.cursor = 'grab';
        selectPart(partAt(e.clientX, e.clientY) || null);
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerleave', () => {
        setHover(null);
        canvas.style.cursor = 'grab';
    });
    // Geste tactile ou clic interrompu (appel entrant, perte de capture) : on remet l'état à plat.
    canvas.addEventListener('pointercancel', () => {
        state.dragging = false;
        pointed = false;
        schedule(state);
    });
    canvas.addEventListener('keydown', e => {
        const k = e.key;
        if (k === 'ArrowLeft') orbitBy(-0.14, 0);
        else if (k === 'ArrowRight') orbitBy(0.14, 0);
        else if (k === 'ArrowUp') orbitBy(0, -0.1);
        else if (k === 'ArrowDown') orbitBy(0, 0.1);
        else if (k === '+' || k === '=') zoomBy(1.15);
        else if (k === '-' || k === '_') zoomBy(1 / 1.15);
        else if (k === '0' || k === 'Home') { resetViewAnimated(); e.preventDefault(); return; }
        else if (k === 'f' || k === 'F') { setFull(!state.el.classList.contains('fig3d-full')); e.preventDefault(); return; }
        else if (k === 'Escape') {
            if (state.el.classList.contains('fig3d-full')) { setFull(false); e.preventDefault(); return; }
            selectPart(null);
            return;
        } else return;
        e.preventDefault();
    });
    canvas.addEventListener('dblclick', () => {
        resetViewAnimated();
    });

    /* --- Observateurs : visibilité, taille, retrait de la page --- */
    const io = new IntersectionObserver(entries => {
        for (const entry of entries) {
            state.visible = entry.isIntersecting;
            if (state.visible) {
                wake();
                resize();
                state.dirty = true;
                state.lastTs = 0;
                schedule(state);
            } else if (state.raf) {
                cancelAnimationFrame(state.raf);
                state.raf = 0;
            }
        }
    }, { rootMargin: '120px' });
    io.observe(stage);

    // Changer la taille efface l'image : on redessine tout de suite pour éviter un éclair blanc.
    const ro = new ResizeObserver(() => {
        resize();
        if (state.dirty && state.visible && !contextLost && fitRadius > 0) { render(); state.dirty = true; }
    });
    ro.observe(stage);
    // Onglet caché puis réaffiché : on repart sur une mesure de temps propre.
    const onVisibility = () => {
        if (state.disposed) return;
        state.lastTs = 0;
        perfTime = 0; perfFrames = 0;
        if (document.visibilityState === 'visible' && state.visible) {
            state.dirty = true;
            schedule(state);
        }
    };
    document.addEventListener('visibilitychange', onVisibility);
    // Changement de densité d'écran sans redimensionnement du bloc (déplacement de fenêtre
    // vers un autre moniteur, zoom) : on réajuste la résolution interne.
    const onWindowResize = () => {
        if (state.disposed) return;
        targetPixelRatio = maxRatio();
        if (Math.abs(currentPixelRatio - targetPixelRatio) > 0.01 && currentPixelRatio > targetPixelRatio) applyPixelRatio(targetPixelRatio);
        resize();
    };
    window.addEventListener('resize', onWindowResize);

    /* --- Libération des ressources (dispose) --- */
    const dispose = () => {
        if (state.disposed) return;
        state.disposed = true;
        FIG_STATES.delete(state);
        if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
        ro.disconnect();
        io.disconnect();
        introIo.disconnect();
        removalObserver.disconnect();
        offLevel();
        document.removeEventListener('keydown', onDocKey);
        document.removeEventListener('pointerdown', onOutside, true);
        document.removeEventListener('visibilitychange', onVisibility);
        window.removeEventListener('resize', onWindowResize);
        controls.dispose();
        clearFlow();
        for (const child of [...model.children]) {
            model.remove(child);
            disposeObject(child);
        }
        matEntries = [];
        picks = [];
        pinsBox.innerHTML = '';
        if (studio) { studio.dispose(); studio = null; }
        renderer.dispose();
        if (renderer.forceContextLoss) {
            try { renderer.forceContextLoss(); } catch (err) { /* contexte déjà perdu */ }
        }
        state.el.classList.remove('fig3d-full');
        document.body.classList.remove('fig3d-lock');
        document.documentElement.classList.remove('fig3d-lock');
        state.w = 0; state.h = 0;
    };
    state.dispose = dispose;

    // Si la figure est retirée de la page (navigation, changement de contenu), on libère
    // le contexte WebGL, les géométries, les matériaux et les écouteurs.
    const removalObserver = new MutationObserver(() => {
        if (!state.el.isConnected) dispose();
    });
    removalObserver.observe(document.documentElement, { childList: true, subtree: true });

    // Changement de rendu : mêmes pièces, même vue, seuls les matériaux et les détails changent.
    const offLevel = onLevel(() => {
        if (state.disposed || contextLost) return;
        renderer.shadowMap.enabled = !isLight();
        renderer.toneMapping = isLight() ? THREE.NoToneMapping : THREE.NeutralToneMapping;
        lightStudio();
        targetPixelRatio = maxRatio();
        applyPixelRatio(targetPixelRatio);
        const opened = state.layers.map(L => L.t);
        buildScene(false);
        state.layers.forEach((L, i) => { L.t = opened[i] || 0; });
        syncLevelBtn();
        perfTime = 0; perfFrames = 0;
        state.dirty = true;
        schedule(state);
    });

    // Allumé dès l'arrivée, sauf si le système demande moins d'animations : le bouton prend le relais.
    const starter = sceneActions().find(a => a.levels);
    state.powerT = REDUCED_MOTION && starter ? 0 : 1;
    if (!starter || REDUCED_MOTION) state.power = state.powerT;
    wake();
    buildScene(true);
    buildActions();
    // Portes et panneaux ouverts au repos : déjà en place si l'animation d'ouverture ne joue pas.
    const seat = () => { for (const L of state.layers) { L.t = L.target; L.v = 0; L.delay = 0; } state.dirty = true; };
    seat();
    // L'ouverture commence quand le schéma est vraiment à l'écran.
    const introIo = new IntersectionObserver(entries => {
        if (state.disposed || introDone) { introIo.disconnect(); return; }
        if (!entries.some(en => en.isIntersecting)) return;
        introIo.disconnect();
        playIntro();
    }, { threshold: 0.35 });
    introIo.observe(stage);
    refreshChips();
    refreshInfo();
    return state;
}
