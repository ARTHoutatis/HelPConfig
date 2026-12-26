/* ============================================================
   Modèles 3D préparés dans Blender (public/3d, voir scripts/rendu-3d).
   La lumière est déjà calculée et rangée dans chaque sommet : la carte graphique
   n'a presque rien à faire, même sur un petit PC.
   - chargerModele(nom) : télécharge et décode un fichier (une seule fois) ;
   - poserModele(données, …) : crée les maillages, rangés par couche et par pièce ;
   - lumières et reflets : un petit studio photo calculé une seule fois.
   ============================================================ */
import * as THREE from 'three';

const MAX_TEINTES = 40;
// Décor de la page : uJour vaut 1 en mode clair, uPage est la couleur du fond.
export const DECOR = { uJour: { value: 0 }, uPage: { value: new THREE.Color('#05080F') } };
const cache = new Map();

export function chargerModele(nom) {
    if (!cache.has(nom)) {
        const p = lire(nom);
        p.catch(() => cache.delete(nom));   // échec réseau : on pourra réessayer
        cache.set(nom, p);
    }
    return cache.get(nom);
}

async function lire(nom) {
    const rep = await fetch(`${import.meta.env.BASE_URL}3d/${nom}.bin`);
    if (!rep.ok) throw new Error('modèle 3D introuvable');
    const data = await new Response(rep.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const vue = new DataView(data), taille = vue.getUint32(4, true);
    const tete = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, taille)));
    const debut = 8 + taille;
    let image = null;
    if (tete.img) {
        const r = await fetch(import.meta.env.BASE_URL + '3d/' + tete.img);
        if (r.ok) image = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
    }
    const octets = new Uint8Array(data, debut);
    for (const l of tete.lots) decoder(l, octets);
    return { nom, tete, image };
}

/* Les nombres sont rangés en différences successives, octet par octet : le fichier est bien plus petit.
   Ici on refait les tableaux attendus par la carte graphique. */
function decoder(l, o) {
    const n = l.n, pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), lum = new Uint8Array(n * 4);
    const seize = (debut, nb, sortie, k, pas) => {
        for (let i = 0, v = 0; i < nb; i++) { v = (v + o[debut + i] + (o[debut + nb + i] << 8)) & 65535; sortie[i * pas + k] = v; }
    };
    const huit = (debut, sortie, k) => { for (let i = 0, v = 0; i < n; i++) { v = (v + o[debut + i]) & 255; sortie[i * 4 + k] = v; } };
    for (let k = 0; k < 3; k++) { seize(l.pos + k * n * 2, n, pos, k, 4); huit(l.nor + k * n, nor, k); huit(l.lum + k * n, lum, k); }
    for (let i = 0, v = 0; i < n; i++) { v = (v + o[l.mat + i]) & 255; pos[i * 4 + 3] = v; }
    let idx;
    if (l.i32) {
        idx = new Uint32Array(l.t);
        for (let i = 0, v = 0; i < l.t; i++) { v = (v + o[l.idx + i] + (o[l.idx + l.t + i] << 8) + (o[l.idx + 2 * l.t + i] << 16) + (o[l.idx + 3 * l.t + i] << 24)) | 0; idx[i] = v; }
    } else { idx = new Uint16Array(l.t); seize(l.idx, l.t, idx, 0, 1); }
    Object.assign(l, { pos, nor, lum, idx });
    if (l.uv != null) { const uv = new Uint16Array(n * 2); for (let k = 0; k < 2; k++) seize(l.uv + k * n * 2, n, uv, k, 2); l.uv = uv; }
}

/* ---------- Studio : panneaux lumineux vus dans les reflets ---------- */
// Un panneau = direction, largeurs (angles), force, teinte. Plus la matière est mate,
// plus les bords du panneau sont flous (un niveau d'image par degré de flou).
const PANNEAUX = [
    { d: [-0.30, 1.0, 0.35], l: [0.78, 0.60], f: 2.3, c: [0.96, 0.98, 1.0] },
    { d: [-0.85, 0.30, 0.62], l: [0.15, 0.85], f: 2.6, c: [0.94, 0.97, 1.0] },
    { d: [0.98, 0.25, 0.15], l: [0.11, 0.90], f: 2.0, c: [0.62, 0.78, 1.0] },
    { d: [0.15, 0.42, -1.0], l: [0.75, 0.13], f: 2.0, c: [0.60, 0.77, 1.0] },
    { d: [0.45, 0.18, 1.0], l: [0.34, 0.22], f: 0.75, c: [0.96, 0.98, 1.0] },
    { d: [-1.0, 0.05, -0.55], l: [0.12, 0.70], f: 1.1, c: [0.60, 0.77, 1.0] }
].map(p => {
    const d = new THREE.Vector3(...p.d).normalize();
    const u = new THREE.Vector3(0, 1, 0).cross(d).normalize(), v = d.clone().cross(u);
    return { ...p, d, u, v };
});
const DUREE_FLOU = [0.05, 0.12, 0.24, 0.42, 0.68, 1.0];
let STUDIO = null;

function studio() {
    if (STUDIO) return STUDIO;
    const S = 64, niveaux = [];
    const dir = new THREE.Vector3();
    const pas = (x, l, s) => {
        const t = Math.max(0, Math.min(1, (l + s - Math.abs(x)) / (2 * s)));
        return t * t * (3 - 2 * t);
    };
    for (let k = 0, n = S; n >= 1; k++, n >>= 1) {
        const flou = DUREE_FLOU[Math.min(k, 5)], faces = [];
        for (let f = 0; f < 6; f++) {
            const px = new Uint8Array(n * n * 4);
            for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
                const a = (i + 0.5) / n * 2 - 1, b = (j + 0.5) / n * 2 - 1;
                if (f === 0) dir.set(1, -b, -a); else if (f === 1) dir.set(-1, -b, a);
                else if (f === 2) dir.set(a, 1, b); else if (f === 3) dir.set(a, -1, -b);
                else if (f === 4) dir.set(a, -b, 1); else dir.set(-a, -b, -1);
                dir.normalize();
                const y = dir.y, h = y > 0 ? 0.15 + 0.20 * y : 0.15 + 0.10 * y;
                const rgb = [h * 0.82, h * 0.95, h * 1.18];
                for (const p of PANNEAUX) {
                    const z = dir.dot(p.d);
                    if (z <= 0.02) continue;
                    const w = pas(dir.dot(p.u) / z, p.l[0], flou) * pas(dir.dot(p.v) / z, p.l[1], flou) * Math.min(1, z * 2.5);
                    // Panneau flou : même quantité de lumière, étalée.
                    const e = p.f * w * (p.l[0] / Math.hypot(p.l[0], flou * 0.42)) * (p.l[1] / Math.hypot(p.l[1], flou * 0.42));
                    for (let q = 0; q < 3; q++) rgb[q] += e * p.c[q];
                }
                const o = (j * n + i) * 4;
                for (let q = 0; q < 3; q++) px[o + q] = Math.min(255, Math.round(Math.sqrt(rgb[q] / 3) * 255));
                px[o + 3] = 255;
            }
            faces.push({ data: px, width: n, height: n });
        }
        niveaux.push(faces);
    }
    const images = niveaux[0].map((im, f) => {
        const t = new THREE.DataTexture(im.data, im.width, im.height);
        t.mipmaps = niveaux.map(n => n[f]);
        t.needsUpdate = true;
        return t;
    });
    STUDIO = new THREE.CubeTexture(images);
    STUDIO.format = THREE.RGBAFormat;
    STUDIO.minFilter = THREE.LinearMipmapLinearFilter;
    STUDIO.magFilter = THREE.LinearFilter;
    STUDIO.generateMipmaps = false;
    STUDIO.colorSpace = THREE.NoColorSpace;
    STUDIO.needsUpdate = true;
    return STUDIO;
}

/* ---------- Matière commune ---------- */
const VERTEX = `
precision highp float;
in vec4 position; in vec3 normal; in vec3 lum;
#ifdef IMAGE
in vec2 uv; out vec2 vUv;
#endif
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
uniform vec4 uTeinte[TEINTES];
uniform vec2 uMat[TEINTES];
uniform float uOuvert, uLumMax;
out vec3 vN, vV, vCol; out vec3 vMat; out vec2 vLum;
void main() {
    int i = int(position.w * 32767.0 + 0.5);
    vec4 w = modelMatrix * vec4(position.xyz, 1.0);
    vN = mat3(modelMatrix) * normal;
    vV = cameraPosition - w.xyz;
    vCol = uTeinte[i].rgb;
    vMat = vec3(uTeinte[i].a, uMat[i]);
    vec3 l = lum * lum * uLumMax;
    vLum = vec2(mix(l.x, l.y, uOuvert), l.z);
#ifdef IMAGE
    vUv = uv;
#endif
    gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAGMENT = `
precision highp float;
precision highp samplerCube;
in vec3 vN, vV, vCol; in vec3 vMat; in vec2 vLum;
#ifdef IMAGE
in vec2 vUv; uniform sampler2D uImage;
#endif
uniform samplerCube uStudio;
uniform float uDim, uSel, uGlow, uAllume, uFondu;
uniform vec3 uLed, uAccent, uPage;
uniform float uJour;
out vec4 sortie;
void main() {
#ifdef HALO
    // Lueur autour d'une lampe : elle s'ajoute à l'image (en plein jour, elle la teinte un peu).
    float force = vLum.y * 0.30 * uAllume * (1.0 - uDim * 0.85) * (1.0 - uFondu);
    float voile = min(0.6, force * 0.7);
    sortie = mix(vec4(uLed * force, 0.0), vec4(vec3(0.30, 0.52, 1.0) * voile, voile), uJour);
#else
    // Pièce qui s'efface (vitre ouverte, capot écarté) : trame de points, sans calcul de transparence.
    if (uFondu > 0.0) {
        ivec2 q = ivec2(gl_FragCoord.xy) & 3;
        float seuil = float((((q.x ^ q.y) & 1) << 3) | ((q.y & 1) << 2) | ((((q.x ^ q.y) >> 1) & 1) << 1) | ((q.y >> 1) & 1));
        if (uFondu * 16.5 > seuil) discard;
    }
    vec3 n = normalize(vN), v = normalize(vV);
    if (!gl_FrontFacing) n = -n;
    float nv = clamp(dot(n, v), 0.0, 1.0), metal = vMat.x, rug = vMat.y;
    vec3 base = vCol * 1.12 + 0.005;     // les noirs gardent du détail à l'écran
    float alpha = 1.0;
#ifdef IMAGE
    vec4 t = texture(uImage, vUv);
    base = t.rgb * t.rgb * (t.rgb * 0.305306011 + 0.682171111) + t.rgb * 0.012522878;
    alpha = t.a;
#endif
    vec3 e = textureLod(uStudio, reflect(-v, n), rug * 6.0).rgb;
    e *= e * 3.0;
    float bord = pow(1.0 - nv, 5.0);
#ifdef IMAGE
    vec3 f0 = vec3(0.018);
#else
    vec3 f0 = mix(vec3(0.04), base, metal);
#endif
    vec3 reflet = e * (f0 + (max(vec3(1.0 - rug), f0) - f0) * bord);
    float ombre = clamp(vLum.x * 1.35, 0.0, 1.0);
#ifdef VERRE
    vec3 g = e * (0.030 + 0.75 * bord);
    sortie.a = clamp(0.05 + max(max(g.r, g.g), g.b), 0.0, 1.0);
    sortie.rgb = pow(clamp((g + vec3(0.0006, 0.0010, 0.0018)) / sortie.a, 0.0, 1.0), vec3(0.4545));
    sortie.a *= 1.0 - uDim;
#else
    // Lumière du studio, plus une petite lampe qui suit le regard : le noir reste lisible.
    vec3 c = base * (1.0 - metal * 0.86) * (vLum.x * 1.75 + ombre * nv * 0.40) + reflet * ombre * (0.35 + 0.95 * ombre);
    // Lumières de la pièce : ce qu'elles éclairent autour, puis leur propre éclat.
    c += (base * 1.6 + 0.035) * uLed * vLum.y * uAllume;
    if (vMat.z > 0.0) c = mix(base * (0.10 + 0.25 * vLum.x), base * 1.75 + 0.07, uAllume * (1.0 - uDim));
    // Pièce choisie : elle garde ses couleurs, les autres s'éteignent.
    float contour = pow(1.0 - nv, 4.0);
    c *= 1.0 + 0.45 * uJour;
    c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))) * vec3(0.16, 0.20, 0.28) + vec3(0.0012, 0.0022, 0.0045), uDim * (1.0 - uJour));
    c = c * (1.0 + 0.22 * uSel) + uAccent * (contour * 0.55 + 0.012) * uSel + uAccent * uGlow * (contour * 0.4 + 0.02);
    c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
    c = pow(clamp(c, 0.0, 1.0), vec3(0.4545));
    // En plein jour, les pièces éteintes pâlissent vers la couleur de la page.
    c = mix(c, mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), uPage, 0.72), uDim * uJour);
    sortie = vec4(c, alpha);
#endif
#endif
}`;

const ACCENT = new THREE.Color('#3B82F6'), LED = new THREE.Color('#2F74FF');

// La couleur s'ajoute à l'image ; la part « alpha » cache ce qui est derrière (utile en mode clair).
export function lumineux(m) {
    m.blending = THREE.CustomBlending;
    m.blendSrc = THREE.OneFactor;
    m.blendDst = THREE.OneMinusSrcAlphaFactor;
}

function matiere(d, genre, u, image) {
    const defines = { TEINTES: MAX_TEINTES };
    if (genre === 'verre') defines.VERRE = 1;
    if (genre === 'halo') defines.HALO = 1;
    if (genre.startsWith('image')) defines.IMAGE = 1;
    const m = new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, defines, vertexShader: VERTEX, fragmentShader: FRAGMENT,
        uniforms: {
            uTeinte: { value: d.teintes }, uMat: { value: d.mats }, uLumMax: { value: d.tete.emax }, uStudio: { value: studio() },
            uLed: { value: LED }, uAccent: { value: ACCENT }, uOuvert: u.uOuvert, uAllume: u.uAllume, uDim: u.uDim, uSel: u.uSel, uGlow: u.uGlow, uFondu: u.uFondu, uJour: DECOR.uJour, uPage: DECOR.uPage
        }
    });
    if (image) m.uniforms.uImage = { value: image };
    if (genre === 'verre') { m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; }
    if (genre === 'halo') { m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide; lumineux(m); }
    if (genre === 'imaget') { m.transparent = true; m.depthWrite = false; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2; }
    return m;
}

function texture(d) {
    if (!d.image) return null;
    const t = new THREE.Texture(d.image);
    t.flipY = false;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
}

/* Crée les maillages. Renvoie ce que le moteur attend :
   maillages, réglages par pièce (surbrillance), groupes par couche, ventilateurs à faire tourner. */
export function poserModele(donnees, options = {}) {
    const meshes = [], materials = [], spinners = [], layerGroups = new Map(), partLayer = new Map();
    const allume = { value: 0 }, ouvert = { value: 0 }, sans = new Set(options.sans || []);
    const pieces = options.pieces || {}, couches = options.couches || {};   // autres noms dans la scène
    const connues = options.connues ? new Set(options.connues) : null;      // pièces qui ont une fiche
    const couche = id => {
        let g = layerGroups.get(id);
        if (!g) {
            g = new THREE.Group();
            g.name = 'couche:' + id;
            g.userData.fondu = { value: 0 };
            layerGroups.set(id, g);
        }
        return g;
    };
    for (const d of donnees) {
        const { tete } = d, T = tete.palette;
        d.teintes = Array.from({ length: MAX_TEINTES }, (_, i) => new THREE.Vector4(...(T[i] ? T[i].slice(0, 4) : [0, 0, 0, 0])));
        d.mats = Array.from({ length: MAX_TEINTES }, (_, i) => new THREE.Vector2(...(T[i] ? T[i].slice(4, 6) : [0, 0])));
        const image = texture(d), rotors = new Map();
        for (const l of tete.lots) {
            if (sans.has(l.c)) continue;
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.BufferAttribute(l.pos, 4, true));
            g.setAttribute('normal', new THREE.BufferAttribute(l.nor, 4, true));
            g.setAttribute('lum', new THREE.BufferAttribute(l.lum, 4, true));
            if (l.uv) g.setAttribute('uv', new THREE.BufferAttribute(l.uv, 2, true));
            g.setIndex(new THREE.BufferAttribute(l.idx, 1));
            const nom = l.p ? (pieces[l.p] || l.p) : null, piece = nom && (!connues || connues.has(nom)) ? nom : null, idCouche = couches[l.c] || l.c, groupe = couche(idCouche);
            const u = { uDim: { value: 0 }, uSel: { value: 0 }, uGlow: { value: 0 }, uAllume: allume, uOuvert: ouvert, uFondu: groupe.userData.fondu };
            const mesh = new THREE.Mesh(g, matiere(d, l.g, u, l.g.startsWith('image') ? image : null));
            mesh.scale.setScalar(tete.ech);
            if (l.g === 'halo') mesh.renderOrder = 5; else if (l.g === 'verre') mesh.renderOrder = 4; else if (l.g === 'imaget') mesh.renderOrder = 2;
            mesh.userData.part = piece;
            mesh.userData.genre = l.g;
            if (l.r) {
                // Pièce qui tourne (pales) : son repère est au centre du ventilateur.
                let r = rotors.get(l.r);
                if (!r) {
                    const q = tete.rotors[l.r];
                    r = new THREE.Group();
                    r.position.set(...q.c);
                    r.userData.axe = new THREE.Vector3(...q.a);
                    rotors.set(l.r, r);
                    groupe.add(r);
                    spinners.push({ group: r, axe: r.userData.axe, speed: q.v });
                }
                r.add(mesh);
            } else {
                mesh.position.set(...tete.mil);
                groupe.add(mesh);
            }
            if (piece && !partLayer.has(piece)) partLayer.set(piece, idCouche);
            meshes.push(mesh);
            materials.push({ part: piece, u, glow: 0, dim: 0, sel: 0, glowT: 0, dimT: 0, selT: 0 });
        }
    }
    return { meshes, materials, layerGroups, partLayer, spinners, allume, ouvert };
}

/* Pièce sous le curseur : premier triangle touché par le rayon (la vitre ne compte pas). */
const inv = new THREE.Matrix4(), rayon = new THREE.Ray(), boite = new THREE.Box3(), touche = new THREE.Vector3();
export function pieceSous(meshes, ray) {
    let mieux = Infinity, trouve = null;
    for (const m of meshes) {
        if (!m.userData.part || m.userData.genre === 'verre' || m.userData.genre === 'halo' || m.userData.genre === 'imaget' || !visible(m)) continue;
        const g = m.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        boite.copy(g.boundingBox).applyMatrix4(m.matrixWorld);
        if (!ray.intersectBox(boite, touche) || (!boite.containsPoint(ray.origin) && touche.distanceTo(ray.origin) >= mieux)) continue;
        inv.copy(m.matrixWorld).invert();
        rayon.copy(ray).applyMatrix4(inv);
        const p = g.attributes.position.array, ix = g.index.array, k = 1 / 32767;
        const ox = rayon.origin.x, oy = rayon.origin.y, oz = rayon.origin.z, dx = rayon.direction.x, dy = rayon.direction.y, dz = rayon.direction.z;
        const echelle = m.matrixWorld.getMaxScaleOnAxis();
        for (let i = 0; i < ix.length; i += 3) {
            const a = ix[i] * 4, b = ix[i + 1] * 4, c = ix[i + 2] * 4;
            const ax = p[a] * k, ay = p[a + 1] * k, az = p[a + 2] * k;
            const e1x = p[b] * k - ax, e1y = p[b + 1] * k - ay, e1z = p[b + 2] * k - az;
            const e2x = p[c] * k - ax, e2y = p[c + 1] * k - ay, e2z = p[c + 2] * k - az;
            const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
            const det = e1x * hx + e1y * hy + e1z * hz;
            if (det < 1e-12) continue;                     // face vue de dos
            const f = 1 / det, sx = ox - ax, sy = oy - ay, sz = oz - az;
            const u = f * (sx * hx + sy * hy + sz * hz);
            if (u < 0 || u > 1) continue;
            const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
            const v = f * (dx * qx + dy * qy + dz * qz);
            if (v < 0 || u + v > 1) continue;
            const t = f * (e2x * qx + e2y * qy + e2z * qz) * echelle;
            if (t > 0 && t < mieux) { mieux = t; trouve = m.userData.part; }
        }
    }
    return trouve;
}
function visible(o) {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
}
