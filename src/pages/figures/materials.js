/* ============================================================
   Matériaux et lumière d'ambiance des schémas 3D.
   - surfaceOf() : fiche de matière (métal, plastique, caoutchouc…) d'une couleur de la palette ;
   - makeMaterial() : matériau physique (PBR) d'un lot de faces ;
   - makeStudio() : reflets d'un petit studio photo (panneaux lumineux doux), calculés
     une seule fois par figure et sans aucune image à télécharger.
   ============================================================ */
import * as THREE from 'three';
import { P } from './palette.js';
import { currentLevel } from './quality.js';

/* Fiches de matière : m = métal (0 à 1), r = rugosité (0 = miroir, 1 = mat),
   e = intensité lumineuse propre (voyants, anneaux lumineux), pcb = motif de circuit imprimé. */
const SURFACES = new Map();
const def = (keys, spec) => { for (const k of keys) if (P[k]) SURFACES.set(P[k].toUpperCase(), spec); };
def(['dark', 'black', 'chip', 'plastic', 'connector'], { m: 0, r: 0.52 });
def(['epoxy', 'capacitor'], { m: 0, r: 0.42 });
def(['rubber', 'cableBlack', 'fiber'], { m: 0, r: 0.82 });
def(['blade'], { m: 0, r: 0.34 });
def(['board', 'board2', 'pcb', 'pcb2', 'pcbGreen', 'pcbBlack', 'pcbRed', 'pcbBlue'], { m: 0.05, r: 0.40, pcb: true });
def(['steel', 'nickel', 'chrome', 'iron', 'solder'], { m: 0.95, r: 0.34 });
def(['silver', 'light'], { m: 0.92, r: 0.30 });
def(['alu', 'alu2', 'heatsink'], { m: 0.90, r: 0.40 });
def(['slate', 'slate2', 'heatsinkDark'], { m: 0.70, r: 0.44 });
def(['gold', 'gold2', 'contactGold', 'brass'], { m: 1, r: 0.26 });
def(['copper', 'copper2'], { m: 1, r: 0.28 });
def(['blue', 'blue2'], { m: 0.25, r: 0.36 });
def(['glow'], { m: 0, r: 0.5, e: 0.9 });
def(['ledGreen', 'ledAmber', 'ledRed'], { m: 0, r: 0.5, e: 0.55 });
const DEFAULT_SURFACE = { m: 0, r: 0.55 };

export function surfaceOf(color) {
    return SURFACES.get(String(color).toUpperCase()) || DEFAULT_SURFACE;
}

/* Motif de circuit imprimé (pistes fines, trous métallisés), dessiné une seule fois.
   La texture est en niveaux de gris clairs : elle module la couleur de la carte. */
let PCB_CANVAS = null;
function pcbCanvas() {
    if (PCB_CANVAS) return PCB_CANVAS;
    const S = 512, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.fillStyle = '#C4C4C4';
    g.fillRect(0, 0, S, S);
    // Suite pseudo-aléatoire fixe : le motif est le même à chaque visite.
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    g.lineCap = 'round'; g.lineJoin = 'round';
    // Faisceaux de pistes parallèles avec un coude à 45 degrés. Chaque faisceau est
    // redessiné décalé d'une tuile pour que le motif se répète sans couture visible.
    for (let k = 0; k < 15; k++) {
        const x = rnd() * S, y = rnd() * S, horiz = rnd() > 0.5, n = 2 + Math.floor(rnd() * 5);
        const a = 50 + rnd() * 130, d = (rnd() > 0.5 ? 1 : -1) * (18 + rnd() * 34), e = 40 + rnd() * 110;
        for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
            for (let i = 0; i < n; i++) {
                const o = i * 7;
                const pts = [[0, 0], [a, 0], [a + Math.abs(d), d], [a + Math.abs(d) + e, d]]
                    .map(([u, v]) => (horiz ? [x + ox + u, y + oy + v + o] : [x + ox + v + o, y + oy + u]));
                g.strokeStyle = '#F4F4F4';
                g.lineWidth = 2.2;
                g.beginPath();
                pts.forEach((p, j) => (j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
                g.stroke();
                for (const p of [pts[0], pts[3]]) {
                    g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(p[0], p[1], 3.4, 0, 7); g.fill();
                    g.fillStyle = '#6E6E6E'; g.beginPath(); g.arc(p[0], p[1], 1.5, 0, 7); g.fill();
                }
            }
        }
    }
    PCB_CANVAS = c;
    return c;
}

/* Mode léger : une petite image ronde (« matcap ») contient déjà la lumière et les reflets
   d'une matière. La carte graphique n'a qu'une lecture d'image à faire par pixel. */
const BALLS = new Map();
function ballCanvas(kind) {
    if (BALLS.has(kind)) return BALLS.get(kind);
    const S = 96, c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S);
    const lobe = (d, p) => Math.pow(Math.max(0, d), p);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
        let x = (i + 0.5) / S * 2 - 1, y = 1 - (j + 0.5) / S * 2;
        const len = Math.hypot(x, y);
        if (len > 0.995) { x *= 0.995 / len; y *= 0.995 / len; }
        const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
        // Lumière principale en haut à gauche, contre-jour froid à droite.
        const key = x * -0.46 + y * 0.66 + z * 0.60, rim = x * 0.86 + y * 0.22 + z * 0.12;
        let v;
        if (kind === 'metal') {
            v = 0.34 + 0.26 * Math.max(0, key) + 0.16 * y + 0.50 * lobe(key, 9) + 0.30 * lobe(rim, 6)
                - 0.16 * lobe(1 - Math.abs(y + 0.12), 7);
        } else {
            v = 0.36 + 0.46 * Math.max(0, key) + 0.08 * y + 0.09 * lobe(rim, 4);
            if (kind === 'satin') v += 0.20 * lobe(key, 16);
        }
        const k = (j * S + i) * 4, w = Math.max(0, Math.min(1, v));
        img.data[k] = 255 * Math.pow(w, 1 / 2.2);
        img.data[k + 1] = 255 * Math.pow(Math.min(1, w * 1.005), 1 / 2.2);
        img.data[k + 2] = 255 * Math.pow(Math.min(1, w * 1.03), 1 / 2.2);
        img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    BALLS.set(kind, c);
    return c;
}
function ballTexture(kind) {
    const t = new THREE.CanvasTexture(ballCanvas(kind));
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    return t;
}

// Teintes de surbrillance, communes à tous les matériaux.
const SHARED = {
    uDimColor: { value: new THREE.Color('#E2E8F0') },
    uSelColor: { value: new THREE.Color('#2563EB') }
};

// Ajoute au matériau la surbrillance (pièce choisie, pièces estompées) et les voyants.
// Tout passe par des réglages : aucune recompilation pendant l'utilisation.
function withStates(mat, own) {
    const u = { uDim: { value: 0 }, uSel: { value: 0 }, uGlow: { value: 0 }, uOwn: { value: own } };
    mat.userData.u = u;
    mat.userData.own = own;
    mat.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, u, SHARED);
        let f = 'uniform float uDim, uSel, uGlow, uOwn;\nuniform vec3 uDimColor, uSelColor;\n' + sh.fragmentShader;
        f = f.replace('#include <color_fragment>', `#include <color_fragment>
            vec3 ownColor = diffuseColor.rgb;
            diffuseColor.rgb = mix(mix(diffuseColor.rgb, uDimColor, uDim), uSelColor, uSel);`);
        f = f.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
            metalnessFactor *= 1.0 - 0.8 * max(uDim, uSel);`);
        f = f.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance += ownColor * uOwn * (1.0 - uDim) + uSelColor * uGlow * 0.6;`);
        f = f.replace('vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;', `vec3 outgoingLight = diffuseColor.rgb
            * mix(matcapColor.rgb * 1.55, vec3(1.35), clamp(uOwn * (1.0 - uDim) + uGlow * 0.6, 0.0, 1.0));`);
        sh.fragmentShader = f;
    };
    mat.customProgramCacheKey = () => 'hc-etats';
    return mat;
}

// Famille d'une couleur : les faces d'une même famille partagent un seul matériau,
// leur teinte est stockée dans la géométrie (moins d'appels de dessin).
export function familyOf(color, decal) {
    if (color === P.glass) return 'verre';
    if (decal) return 'decal';
    const s = surfaceOf(color);
    if (s.e) return 'glow';
    if (s.pcb) return 'pcb';
    if (s.m >= 0.6) return s.r <= 0.32 ? 'poli' : 'metal';
    return s.r >= 0.7 ? 'mat' : 'satin';
}
const FAMILY = {
    decal: { m: 0.12, r: 0.48, ball: 'satin' },
    glow: { m: 0, r: 0.5, ball: 'satin', own: 0.9 },
    pcb: { m: 0.05, r: 0.40, ball: 'satin' },
    poli: { m: 0.95, r: 0.29, ball: 'metal' },
    metal: { m: 0.80, r: 0.40, ball: 'metal' },
    mat: { m: 0, r: 0.82, ball: 'mate' },
    satin: { m: 0.03, r: 0.48, ball: 'satin' },
    verre: { m: 0, r: 0.08, ball: 'metal' }
};

// Matériau d'un lot de faces (une famille, une pièce).
// Les décalques utilisent un décalage de profondeur (polygonOffset) : ils restent posés
// sur leur face hôte sans jamais clignoter avec elle (pas de z-fighting).
export function makeMaterial(family, side) {
    const s = FAMILY[family], decal = family === 'decal';
    const base = { vertexColors: true, side: decal ? THREE.DoubleSide : (side === 'back' ? THREE.BackSide : THREE.FrontSide) };
    const mat = currentLevel() === 'leger'
        ? new THREE.MeshMatcapMaterial({ ...base, matcap: ballTexture(s.ball) })
        : new THREE.MeshStandardMaterial({ ...base, metalness: s.m, roughness: s.r });
    if (family === 'pcb') {
        const tex = new THREE.CanvasTexture(pcbCanvas());
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        mat.map = tex;
        // Le motif assombrit un peu la carte : on compense dans la couleur de base.
        mat.color.setScalar(1.45);
    }
    // Vitre : on voit les pièces à travers.
    if (family === 'verre') {
        mat.transparent = true;
        mat.opacity = 0.20;
        mat.depthWrite = false;
        mat.side = THREE.DoubleSide;
    }
    if (decal) {
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -2;
        mat.polygonOffsetUnits = -2;
        mat.depthWrite = false;
    }
    return withStates(mat, s.own || 0);
}

// Matériau des étiquettes texte (image dessinée par la scène).
export function makeLabelMaterial(tex, transparent) {
    const base = { map: tex, transparent, depthWrite: !transparent, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 };
    const mat = currentLevel() === 'leger'
        ? new THREE.MeshMatcapMaterial({ ...base, color: 0xF0F0F0, matcap: ballTexture('mate') })
        : new THREE.MeshStandardMaterial({ ...base, color: 0xD2D2D2, metalness: 0, roughness: 0.95, envMapIntensity: 0.6 });
    return withStates(mat, 0);
}

/* Studio photo : pièce gris clair, grand panneau au plafond, deux panneaux latéraux et
   un panneau arrière. Il n'est jamais affiché, il sert seulement aux reflets. */
export function makeStudio(renderer) {
    const studio = new THREE.Scene();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const mats = [];
    const add = (color, power, sx, sy, sz, x, y, z, side) => {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: side || THREE.FrontSide });
        mats.push(m);
        const mesh = new THREE.Mesh(box, m);
        mesh.scale.set(sx, sy, sz);
        mesh.position.set(x, y, z);
        studio.add(mesh);
    };
    add('#C9D1DC', 0.62, 20, 12, 20, 0, 0, 0, THREE.BackSide);    // murs
    add('#8E98A8', 0.40, 19, 0.2, 19, 0, -5.8, 0);                // sol plus sombre
    add('#FFFFFF', 5.0, 9, 0.2, 6, -1, 5.7, 1);                   // boîte à lumière du plafond
    add('#FFFFFF', 5.0, 0.2, 5, 7, -9.7, 1.5, 2);                 // panneau gauche
    add('#DCE8FF', 3.2, 0.2, 6, 3, 9.7, 1, 4);                    // panneau droit, plus froid
    add('#FFFFFF', 3.0, 7, 3, 0.2, 3, 2.5, 9.7);                  // panneau avant
    add('#CFE0FF', 4.0, 8, 1.2, 0.2, 0, 3.5, -9.7);               // bandeau arrière (contour)
    add('#1E293B', 0.5, 0.3, 11, 3, -9.6, 0, -5);                 // drapeaux noirs : contraste des métaux
    add('#1E293B', 0.5, 0.3, 11, 3, 9.6, 0, -3);
    const gen = new THREE.PMREMGenerator(renderer);
    const target = gen.fromScene(studio, 0.035);
    gen.dispose();
    box.dispose();
    for (const m of mats) m.dispose();
    return target;
}
