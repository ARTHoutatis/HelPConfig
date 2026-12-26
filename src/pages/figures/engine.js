/* ============================================================
   Moteur 3D des schémas de la documentation (Three.js)
   Les modèles viennent de public/3d (voir modele.js) : la lumière est déjà calculée.
   Ce fichier s'occupe de la caméra, des couches qui s'écartent, des étiquettes,
   des animations et des filets d'air ou de courant. Chaque scène (figures/scenes)
   donne ses textes, ses pièces et ses réglages.
   ============================================================ */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { chargerModele, DECOR, lumineux, pieceSous, poserModele } from './modele.js';
import { sampleTrack, captionAt } from './motion.js';
import { startLevel, currentLevel, setLevel, onLevel } from './quality.js';
import { animations, quandAnimationsChangent } from '../mouvement.js';
import { clair, quandThemeChange } from '../theme.js';

// Registre des scènes, rempli par src/pages/doc-figures.js
export const SCENES = {};

// Schémas actifs : le réglage « Animations » du site les réveille.
const FIG_STATES = new Set();
quandAnimationsChangent(() => { for (const st of FIG_STATES) st.reveiller(); });
quandThemeChange(() => { for (const st of FIG_STATES) st.changerDecor(); });

// Choix gardé : la personne a déjà lancé une animation elle-même sur un schéma.
const MOTION_KEY = 'helpconfig-3d-anim';
let MOTION_ASKED = false;
try { MOTION_ASKED = localStorage.getItem(MOTION_KEY) === 'oui'; } catch { /* stockage bloqué */ }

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
    return name.length > 26 ? name.split(' et ')[0] : name;
}

// Fichiers 3D d'une scène, pour un mode donné (ventirad, AIO…).
const fichiersDe = (scene, mode) => (typeof scene.modeles === 'function' ? scene.modeles(mode) : scene.modeles);
export const modeDeDepart = scene => (scene.modes ? scene.modes[0][0] : null);
export const chargerScene = (scene, mode) => Promise.all(fichiersDe(scene, mode).map(chargerModele));

/* ---------- Matières dessinées ici : sol éclairé et filets lumineux ---------- */
const SOL_VERTEX = `
in vec3 position; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; out vec2 vP;
void main() { vP = position.xz; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;
const SOL_FRAGMENT = `
precision highp float;
in vec2 vP; uniform vec2 uEmprise; uniform vec3 uFond; uniform float uForce, uJour; uniform vec2 uEcran; out vec4 sortie;
void main() {
    // Flaque de lumière douce qui se fond dans la page, et ombre de contact sous la pièce.
    float d = length(vP);
    float lumiere = max(0.0, 1.0 - d); lumiere *= lumiere * lumiere;
    vec2 q = abs(vP) - uEmprise;
    float bord = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float ombre = smoothstep(-0.05, 0.20, bord);
    vec3 c = uFond + vec3(0.075, 0.105, 0.165) * lumiere * (0.10 + 0.90 * ombre) * uForce;
    // Mode clair : lueur bleu pâle et ombre portée douce.
    float pres = 1.0 - smoothstep(-0.12, 0.30, bord); pres *= pres;
    vec3 jour = mix(uFond, vec3(0.80, 0.87, 0.98), lumiere * 0.85 * uForce);
    jour = mix(jour, vec3(0.34, 0.42, 0.60), pres * 0.62 * uForce);
    // Rien ne touche les bords du cadre : le schéma se fond dans la page.
    vec2 e = gl_FragCoord.xy / uEcran; e = smoothstep(vec2(0.0), vec2(0.14), min(e, 1.0 - e));
    c = mix(c, mix(uFond, jour, e.x * e.y), uJour);
    // Grain imperceptible : pas de bandes visibles dans les tons sombres.
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    sortie = vec4(c, 1.0);
}`;
const FILET_VERTEX = `
in vec3 position; in vec4 teinte; in float taille;
uniform mat4 modelViewMatrix, projectionMatrix; uniform float uEchelle; out vec4 vT;
void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); vT = teinte; gl_Position = projectionMatrix * p; gl_PointSize = clamp(taille * uEchelle / -p.z, 1.0, 64.0); }`;
const FILET_FRAGMENT = `
precision highp float;
in vec4 vT; uniform float uJour; out vec4 sortie;
void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float f = max(0.0, 1.0 - d); f = f * f * (1.0 + 3.0 * f * f);
    float a = min(1.0, vT.a * f);
    sortie = mix(vec4(vT.rgb * vT.a * f, 0.0), vec4(vT.rgb * vT.rgb * 0.85 * a, a), uJour);
}`;
const TONS = { froid: [0.24, 0.55, 1.0], chaud: [1.0, 0.27, 0.20], courant: [1.0, 0.66, 0.20], donnees: [0.45, 0.72, 1.0], ecrit: [0.30, 0.92, 0.72], violet: [0.68, 0.52, 1.0], clair: [0.92, 0.97, 1.0] };
const TRAINE = 14;     // points lumineux par filet (tête et traînée)

export function makeFigureState(el, sceneName, premieres) {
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
    // Traits fins entre les noms et les pièces (grands écrans).
    const SVG = 'http://www.w3.org/2000/svg';
    const leads = document.createElementNS(SVG, 'svg');
    leads.setAttribute('class', 'fig3d-leads');
    leads.setAttribute('aria-hidden', 'true');
    stage.append(leads, pinsBox);
    const tools = document.createElement('div');
    tools.className = 'fig3d-tools';
    stage.appendChild(tools);
    // Les réglages moins utiles sont rangés dans un menu, fermé au départ.
    const menu = document.createElement('div');
    menu.className = 'fig3d-menu';
    menu.hidden = true;
    stage.appendChild(menu);
    // Sous le schéma : le texte de la pièce à gauche, les boutons à droite. Rien ne couvre la 3D.
    const bar = document.createElement('div');
    bar.className = 'fig3d-bar';
    const info = document.createElement('div');
    info.className = 'fig3d-info';
    info.setAttribute('role', 'status');
    const actionsBox = document.createElement('div');
    actionsBox.className = 'fig3d-actions';
    bar.append(info, actionsBox);
    const chips = document.createElement('div');
    chips.className = 'fig3d-chips';
    el.append(stage, chips, bar);
    if (scene.extra) {
        // Conseils repliés : le titre du bloc devient la ligne à toucher pour les lire.
        const extra = document.createElement('details');
        extra.className = 'fig3d-extra';
        extra.innerHTML = '<summary></summary>' + scene.extra;
        const heading = extra.querySelector('.mini-title');
        extra.firstChild.textContent = heading ? heading.textContent : 'En savoir plus';
        if (heading) heading.remove();
        el.appendChild(extra);
    }

    const state = {
        el, scene, stage, canvas, mode: modeDeDepart(scene),
        parts: [], paths: [], layers: [], spinners: [], partLayer: new Map(),
        auto: false, selected: null, hover: null, explode: false, userMoved: false,
        dirty: true, visible: false, raf: 0, w: 0, h: 0, dragging: false, time: 0, disposed: false,
        // Marche / arrêt (ventilateurs, lumières, courant), séquence en cours, dernière utilisation.
        power: 0, powerT: 0, seq: null, seqT: 0, lit: [], motionOk: false, lastUse: 0, rest: 1, focused: false
    };
    const parMode = v => (typeof v === 'function' ? v(state.mode) : v);
    const layersOf = () => parMode(scene.layers) || {};
    // Vrai si le schéma doit rester immobile : réglage « moins d'animations »,
    // sauf si la personne a elle-même lancé une action sur un schéma.
    const still = () => !animations() && !state.motionOk && !MOTION_ASKED;
    // Un clic sur une animation est une demande claire : on la joue, et on s'en souvient.
    const askMotion = () => {
        state.motionOk = true;
        if (MOTION_ASKED || animations()) return;
        MOTION_ASKED = true;
        try { localStorage.setItem(MOTION_KEY, 'oui'); } catch { /* stockage bloqué */ }
    };
    const wake = () => { state.lastUse = performance.now(); };
    probeOnce();
    const isLight = () => currentLevel() === 'leger';

    let contextLost = false;   // contexte WebGL perdu (onglet en veille, pilote…) : rendu suspendu
    let renderer = null;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: !SOFTWARE, alpha: false, powerPreference: 'high-performance' });
    } catch { renderer = null; }
    if (!renderer) {
        for (const x of [stage, chips, bar]) x.remove();
        return null;
    }
    FIG_STATES.add(state);
    // Les couleurs sont déjà prêtes pour l'écran (voir modele.js) : aucune conversion ici.
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    // Le fond du schéma est exactement celui de la page : aucun bord visible.
    const fond = new THREE.Color(), ecran = new THREE.Vector2(1, 1);
    const lireFond = () => {
        const q = (getComputedStyle(stage).backgroundColor.match(/[\d.]+/g) || [5, 8, 15]).map(Number);
        fond.setRGB(q[0] / 255, q[1] / 255, q[2] / 255, THREE.LinearSRGBColorSpace);
        renderer.setClearColor(fond, 1);
        DECOR.uPage.value.copy(fond);
        DECOR.uJour.value = clair() ? 1 : 0;
    };
    lireFond();
    state.changerDecor = () => { lireFond(); state.reveiller(); };

    // Perte de contexte WebGL : on suspend la boucle, puis on reconstruit la scène au retour.
    canvas.addEventListener('webglcontextlost', e => {
        e.preventDefault();
        contextLost = true;
        if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
    }, false);
    canvas.addEventListener('webglcontextrestored', () => {
        if (state.disposed) return;
        contextLost = false;
        state.w = 0;
        resize();
        state.reveiller();
    }, false);

    /* --- Scène et caméra --- */
    const world = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 400);
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.rotateSpeed = 0.9;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.85;
    controls.screenSpacePanning = true;
    controls.enableZoom = false;                         // la molette fait défiler la page (voir plus bas)
    controls.autoRotateSpeed = (scene.speed || 0.12) * 9.55;
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };

    const model = new THREE.Group();
    world.add(model);

    let matEntries = [];      // réglages par maillage : { part, u, glow, dim, sel, … }
    let meshes = [];
    let lumiere = { value: 0 }, eclate = { value: 0 };
    let pinEls = [];          // { part, el, x, y, ax, ay, on }
    let flow = null;          // filets d'air, de courant ou de données
    let radius = 1, openRadius = 1;
    let coins = [], coinsOuverts = [];     // sommets de la boîte du modèle, assemblé puis ouvert
    let pinsDirty = true;
    const pinCam = new THREE.Matrix4();
    let camFly = null;        // transition douce de la caméra
    const center = new THREE.Vector3(), openCenter = new THREE.Vector3();
    const layerById = new Map();
    let explodeBtn = null;
    const syncExplodeBtn = () => {
        if (!explodeBtn) return;
        explodeBtn.classList.toggle('on', state.explode);
        explodeBtn.textContent = state.explode ? 'Assembler' : 'Décomposer';
        explodeBtn.title = state.explode ? 'Tout assembler' : 'Écarter toutes les pièces pour voir de quoi elles sont faites';
    };

    /* --- Filets lumineux : air, courant, données --- */
    const clearFlow = () => {
        if (!flow) return;
        model.remove(flow.points);
        flow.points.geometry.dispose();
        flow.points.material.dispose();
        flow = null;
    };
    const buildFlow = () => {
        const filets = state.paths.map(path => {
            const c = new THREE.CatmullRomCurve3(path.points.map(p => new THREE.Vector3(...p)), false, 'centripetal');
            const n = 90, pts = path.points.length > 2 ? c.getSpacedPoints(n) : Array.from({ length: n + 1 }, (_, i) => new THREE.Vector3(...path.points[0]).lerp(new THREE.Vector3(...path.points[1]), i / n));
            return { path, pts, n, long: c.getLength(), nb: path.count || 5, ton: TONS[path.ton] || TONS.froid };
        });
        const total = filets.reduce((s, f) => s + f.nb * TRAINE, 0);
        const g = new THREE.BufferGeometry();
        for (const [nom, k] of [['position', 3], ['teinte', 4], ['taille', 1]]) {
            const a = new THREE.BufferAttribute(new Float32Array(total * k), k);
            a.setUsage(THREE.DynamicDrawUsage);
            g.setAttribute(nom, a);
        }
        const m = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;' + FILET_VERTEX, fragmentShader: FILET_FRAGMENT,
            uniforms: { uEchelle: { value: 1 }, uJour: DECOR.uJour }, transparent: true, depthWrite: false
        });
        lumineux(m);
        const points = new THREE.Points(g, m);
        points.frustumCulled = false;
        points.renderOrder = 6;
        model.add(points);
        flow = { filets, points, grosseur: radius * (scene.pulse || 0.012) * 3.4 };
    };
    const montre = path => (path.when === 'on' ? state.power > (path.min || 0.05)
        : path.when === 'seq' ? !!state.seq && state.seqT >= path.from && state.seqT <= path.to : true);
    const updateFlow = () => {
        if (!flow) return;
        const { filets, points, grosseur } = flow;
        const pos = points.geometry.attributes.position, tei = points.geometry.attributes.teinte, tai = points.geometry.attributes.taille;
        let k = 0;
        for (const f of filets) {
            // Pièce choisie : ses filets restent vifs, les autres s'estompent.
            const on = montre(f.path), autre = state.selected && ![].concat(f.path.part).includes(state.selected);
            // Trajet attaché à une couche (liquide dans ses tubes) : il se déplace avec elle.
            const L = f.path.couche && layerById.get(f.path.couche), dx = L ? L.shift.x : 0, dy = L ? L.shift.y : 0, dz = L ? L.shift.z : 0;
            const force = on ? (autre ? 0.16 : 0.85) * (f.path.when === 'on' ? Math.min(1, state.power) : 1) : 0;
            const pas = Math.min(0.022, 0.032 * radius / f.long), arret = still(), n = f.nb * TRAINE;
            for (let i = 0; i < n; i++, k++) {
                // En mouvement : une tête brillante et sa traînée. À l'arrêt : tout le trajet en pointillé.
                const j = i % TRAINE, d = arret ? 0.62 : 1 - j / TRAINE;
                const v = arret ? (i + 0.5) / n : ((state.time * (f.path.speed || 0.16) + (i - j) / n) % 1 + 1) % 1 - j * pas;
                if (!force || v < 0) { tai.array[k] = 0; tei.array[k * 4 + 3] = 0; continue; }
                const x = v * f.n, q = Math.min(f.n - 1, Math.floor(x)), t = x - q, a = f.pts[q], b = f.pts[q + 1];
                pos.array[k * 3] = a.x + (b.x - a.x) * t + dx;
                pos.array[k * 3 + 1] = a.y + (b.y - a.y) * t + dy;
                pos.array[k * 3 + 2] = a.z + (b.z - a.z) * t + dz;
                const bout = Math.min(1, v * 7, (1 - v) * 7);
                tai.array[k] = grosseur * (0.3 + 0.7 * d);
                // Trajet « réchauffé » : bleu au départ, rouge à l'arrivée.
                const c = f.path.chauffe ? Math.max(0, Math.min(1, (v - 0.35) / 0.3)) : 0, h = TONS.chaud;
                for (let z = 0; z < 3; z++) tei.array[k * 4 + z] = f.ton[z] + (h[z] - f.ton[z]) * c;
                tei.array[k * 4 + 3] = force * bout * d * (arret ? 0.8 : d);
            }
        }
        pos.needsUpdate = tei.needsUpdate = tai.needsUpdate = true;
    };

    // Couches : quand une pièce est choisie, ce qui la cache s'écarte.
    // Sans sélection, toutes les couches reviennent à leur place (composant assemblé).
    const updateLayerTargets = () => {
        const spec = layersOf();
        const selLayer = state.selected ? state.partLayer.get(state.selected) : null;
        const selIdx = selLayer == null ? -1 : state.layers.findIndex(L => L.id === selLayer);
        for (const L of state.layers) {
            // Mode « solo » : seule la pièce choisie sort de son logement.
            const solo = !!spec.solo;
            const reveal = state.selected && spec.reveal ? spec.reveal[state.selected] || (solo ? null : []) : null;
            const opens = reveal ? reveal.includes(L.id) : selIdx >= 0 && (solo ? L.index === selIdx : L.index > selIdx);
            const idle = spec.idle && spec.idle[L.id];
            const target = idle != null ? idle : state.explode || opens ? 1 : 0;
            // Certaines pièces demandent un autre écart pour être bien visibles.
            if (target) L.but.fromArray((!state.explode && spec.pour && spec.pour[state.selected] && spec.pour[state.selected][L.id]) || (spec.open || {})[L.id] || [0, 0, 0]);
            if (target !== L.target) {
                // Les couches s'ouvrent en cascade, de la plus proche du socle à la plus éloignée.
                L.delay = target === 1 ? (state.explode ? Math.min(0.5, L.index * 0.045) : reveal ? Math.max(0, reveal.indexOf(L.id)) * 0.10 : Math.min(0.28, Math.max(0, solo ? 0 : L.index - selIdx - 1) * 0.085)) : 0;
                L.target = target;
            }
        }
    };

    let sol = null;
    const vider = () => {
        for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); }
        meshes = [];
        clearFlow();
        if (sol) { model.remove(sol); sol.geometry.dispose(); sol.material.dispose(); sol = null; }
        for (const enfant of [...model.children]) model.remove(enfant);
        pinsBox.innerHTML = '';
        leads.replaceChildren();
        pinEls = [];
        matEntries = [];
    };
    const coinsDe = b => [0, 1, 2, 3, 4, 5, 6, 7].map(i => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));

    const buildScene = donnees => {
        vider();
        const spec = layersOf();
        state.parts = parMode(scene.pieces).map(([id, label, desc, anchor], i) => ({ id, label, desc, anchor, num: i + 1 }));
        state.paths = parMode(scene.trajets) || [];
        const pose = poserModele(donnees, { ...(parMode(scene.reglages) || {}), connues: state.parts.map(p => p.id) });
        meshes = pose.meshes;
        matEntries = pose.materials;
        state.partLayer = pose.partLayer;
        for (const [id, couche] of Object.entries(spec.map || {})) state.partLayer.set(id, couche);
        state.spinners = pose.spinners;
        lumiere = pose.allume;
        eclate = pose.ouvert;
        for (const g of pose.layerGroups.values()) model.add(g);

        state.layers = [];
        layerById.clear();
        const open = spec.open || {}, movers = spec.movers || {}, turn = spec.turn || {}, efface = spec.efface || {};
        [...spec.order, ...Object.keys(movers).filter(id => !spec.order.includes(id))].forEach((id, i) => {
            const g = pose.layerGroups.get(id);
            if (!g) return;
            const mv = movers[id] || {};
            const L = {
                id, index: i, group: g, open: new THREE.Vector3().fromArray(open[id] || [0, 0, 0]), but: new THREE.Vector3().fromArray(open[id] || [0, 0, 0]),
                t: 0, v: 0, target: 0, delay: 0, shift: new THREE.Vector3(), turn: turn[id] || 0, angle: 0, seqNow: null, res: null,
                fade: !!(turn[id] || efface[id]), cache: (spec.cache || []).includes(id),
                pivot: new THREE.Vector3().fromArray(mv.pivot || [0, 0, 0]),
                axis: new THREE.Vector3().fromArray(mv.axis || [1, 0, 0])
            };
            state.layers.push(L);
            layerById.set(id, L);
        });

        // Boîte du modèle, assemblé puis ouvert : elle sert au cadrage.
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3(), openBox = new THREE.Box3(), tmp = new THREE.Box3();
        for (const mesh of meshes) {
            if (mesh.userData.genre === 'halo') continue;
            mesh.geometry.computeBoundingBox();
            tmp.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
            let g = mesh.parent;
            while (g.parent && g.parent !== model) g = g.parent;
            const L = state.layers.find(q => q.group === g);
            if (!(L && L.cache)) bounds.union(tmp);
            openBox.union(L && !L.fade ? tmp.clone().translate(L.open) : tmp);
        }
        bounds.getCenter(center);
        openBox.getCenter(openCenter);
        coins = coinsDe(bounds);
        coinsOuverts = coinsDe(openBox);
        const sphere = new THREE.Sphere();
        radius = Math.max(0.5, bounds.getBoundingSphere(sphere).radius);
        openRadius = openBox.getBoundingSphere(sphere).radius;
        controls.minDistance = radius * 0.8;
        controls.maxDistance = radius * 12;
        controls.maxTargetRadius = radius * 1.8;
        camera.near = Math.max(0.02, radius * 0.05);
        camera.far = radius * 60;

        // Sol : une flaque de lumière qui se perd dans le fond de la page.
        const R = radius * 3.4, taille = bounds.getSize(new THREE.Vector3());
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, -1, -1, 0, 1, 1, 0, 1, 1, 0, -1]), 3));
        geo.setIndex([0, 1, 2, 0, 2, 3]);
        sol = new THREE.Mesh(geo, new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: 'precision highp float;' + SOL_VERTEX, fragmentShader: SOL_FRAGMENT, depthWrite: false,
            uniforms: { uEmprise: { value: new THREE.Vector2(taille.x / 2 / R, taille.z / 2 / R) }, uFond: { value: fond }, uForce: { value: scene.sol == null ? 1 : scene.sol }, uJour: DECOR.uJour, uEcran: { value: ecran } }
        }));
        sol.scale.setScalar(R);
        sol.position.set(center.x, bounds.min.y - radius * 0.004, center.z);
        sol.renderOrder = -2;
        model.add(sol);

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
            btn.setAttribute('aria-label', part.label);
            btn.addEventListener('click', e => { e.stopPropagation(); selectPart(state.selected === part.id ? null : part.id); });
            btn.addEventListener('pointerenter', () => setHover(part.id));
            btn.addEventListener('pointerleave', () => { if (state.hover === part.id) setHover(null); });
            pinsBox.appendChild(btn);
            const line = document.createElementNS(SVG, 'polyline'), dot = document.createElementNS(SVG, 'circle');
            dot.setAttribute('r', '2.5');
            leads.append(line, dot);
            pinEls.push({ part, layer: state.partLayer.get(part.id) || '', el: btn, line, dot, side: 0, ly: null, x: 0, y: 0, ax: 0, ay: 0, on: false });
        }

        if (state.paths.length) { buildFlow(); state.time = Math.max(state.time, 0.35); updateFlow(); }
        if (state.selected && !state.parts.some(p => p.id === state.selected)) state.selected = null;
        updateLayerTargets();
        initialView();
        for (const m of matEntries) paintEntry(m);
        lumiere.value = Math.min(1, state.power);
        applyHighlight();
        state.dirty = true;
    };

    /* --- Cadrage --- */
    const viewDir = ([yaw, pitch]) => new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const vueDepart = () => parMode(scene.vue) || [scene.yaw == null ? -0.55 : scene.yaw, scene.pitch == null ? 0.3 : scene.pitch];
    const grand = () => state.w >= 760 && state.h >= 330;
    // Distance juste assez grande pour que toute la boîte tienne entre les deux colonnes de noms.
    const vx = new THREE.Vector3(), vy = new THREE.Vector3(), vr = new THREE.Vector3(), HAUT = new THREE.Vector3(0, 1, 0);
    const cadrer = (dir, boite, milieu, zoom = 1) => {
        const W = state.w || 1000, H = state.h || 560;
        const large = grand() ? Math.max(0.42, 1 - 2 * Math.min(190, W * 0.19) / W) : 0.92, haut = grand() ? 0.88 : 0.90;
        const th = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        vx.crossVectors(HAUT, dir).normalize();
        vy.crossVectors(dir, vx);
        let d = 0;
        for (const c of boite) {
            vr.copy(c).sub(milieu);
            const z = vr.dot(dir);
            d = Math.max(d, Math.abs(vr.dot(vx)) / (th * (W / H) * large) + z, Math.abs(vr.dot(vy)) / (th * haut) + z);
        }
        return Math.max(controls.minDistance, Math.min(controls.maxDistance, d / zoom));
    };
    const initialPose = () => {
        const dir = viewDir(vueDepart());
        return { pos: dir.multiplyScalar(cadrer(dir.clone(), coins, center, scene.zoom || 1)).add(center), target: center.clone() };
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
            state.reveiller();
            return;
        }
        const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
        const to = new THREE.Spherical().setFromVector3(pos.clone().sub(target));
        let turn = to.theta - from.theta;
        turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
        camFly = { t: 0, dur, from, to, turn, fromTarget: controls.target.clone(), target: target.clone(), home };
        state.userMoved = !home;
        state.reveiller();
    };
    const resetViewAnimated = () => {
        const pose = initialPose();
        state.focused = false;
        flyTo(pose.pos, pose.target, 0.9, true);
    };
    // Rapproche la caméra de la pièce choisie ; scene.views donne l'angle des pièces cachées
    // depuis la vue de départ (face arrière, dessous…), scene.vise rapproche le centre de l'image de la pièce.
    const focusPart = id => {
        const part = state.parts.find(p => p.id === id);
        if (!part) {
            if (state.focused) resetViewAnimated();
            return;
        }
        const L = layerById.get(state.partLayer.get(id) || '');
        const goal = new THREE.Vector3().fromArray(part.anchor);
        if (L && !L.fade) goal.addScaledVector(L.open, 0.8);
        const target = center.clone().lerp(goal, (scene.vise && scene.vise[id]) || 0.45);
        const view = parMode(scene.views) && parMode(scene.views)[id];
        const dir = view
            ? viewDir(view)
            : camFly ? new THREE.Vector3().setFromSpherical(camFly.to).normalize() : camera.position.clone().sub(controls.target).normalize();
        const base = cadrer(viewDir(vueDepart()), coins, center, scene.zoom || 1);
        const dist = Math.max(controls.minDistance, base * Math.max(camera.aspect < 1.2 ? 1.05 : 0, (scene.focus && scene.focus[id]) || 0.9));
        state.focused = true;
        flyTo(target.clone().addScaledVector(dir, dist), target, 1.0, false);
    };
    const orbitBy = (dYaw, dPitch) => {
        state.userMoved = true;
        camFly = null;
        const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
        sph.theta += dYaw;
        sph.phi = Math.max(0.12, Math.min(Math.PI - 0.12, sph.phi - dPitch));
        camera.position.setFromSpherical(sph).add(controls.target);
        controls.update();
        state.reveiller();
    };
    const zoomBy = factor => {
        state.userMoved = true;
        camFly = null;
        const off = camera.position.clone().sub(controls.target);
        off.setLength(Math.max(controls.minDistance, Math.min(controls.maxDistance, off.length() / factor)));
        camera.position.copy(controls.target).add(off);
        controls.update();
        state.reveiller();
    };

    /* --- Rendu et noms des pièces --- */
    const render = () => {
        if (state.disposed || !state.w || !state.h) return;
        if (flow) flow.points.material.uniforms.uEchelle.value = canvas.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
        renderer.render(world, camera);
        // Les noms ne bougent que si la caméra ou une couche a bougé.
        if (pinsDirty || !pinCam.equals(camera.matrixWorldInverse)) {
            pinCam.copy(camera.matrixWorldInverse);
            pinsDirty = false;
            updatePins();
        }
        state.dirty = pinsMoving;
    };

    const flySph = new THREE.Spherical();
    const proj = new THREE.Vector3();
    let wasNamed = null, pinsMoving = false;
    const updatePins = () => {
        const W = state.w, H = state.h;
        if (!W || !H) return;
        const raw = [];
        for (const pin of pinEls) {
            const a = pin.part.anchor, L = pin.layer ? layerById.get(pin.layer) : null;
            proj.set(a[0], a[1], a[2]);
            if (L && !L.fade) proj.add(L.shift);
            proj.project(camera);
            const behind = proj.z > 1 || proj.z < -1;
            const x = (proj.x * 0.5 + 0.5) * W, y = (-proj.y * 0.5 + 0.5) * H;
            pin.on = !behind && x > -30 && y > -30 && x < W + 30 && y < H + 30;
            pin.ax = x; pin.ay = y; pin.x = x; pin.y = y;
            if (pin.on) raw.push(pin);
        }
        // Grand écran : noms rangés de chaque côté du modèle. Petit écran : numéros sur les pièces.
        const named = grand();
        if (named !== wasNamed) {
            wasNamed = named;
            state.el.classList.toggle('fig3d-named', named);
        }
        pinsMoving = false;
        if (named) { layoutNames(raw, W, H); markPins(); return; }
        const pinR = 12, minGap = pinR * 2.4;
        for (let it = 0; it < 14; it++) {
            let moved = false;
            for (let i = 0; i < raw.length; i++) for (let j = i + 1; j < raw.length; j++) {
                const a = raw[i], b = raw[j];
                let dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
                if (d >= minGap) continue;
                if (d < 0.01) { dx = j - i; dy = -1; d = Math.hypot(dx, dy); }
                const push = (minGap - d) / 2 + 1.5, ux = dx / d, uy = dy / d;
                a.x -= ux * push; a.y -= uy * push;
                b.x += ux * push; b.y += uy * push;
                moved = true;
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
    // État visuel d'un nom : on ne touche à la page que s'il a changé.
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
            pin.el.className = 'fig3d-pin' + cls + (wasNamed ? ' named' : '') + (pin.side < 0 ? ' gauche' : '');
            pin.line.setAttribute('class', cls.trim());
            pin.dot.setAttribute('class', cls.trim());
            pin.el.setAttribute('aria-pressed', sel ? 'true' : 'false');
        }
    };
    const layoutNames = (list, W, H) => {
        const mid = W / 2;
        // Colonnes de noms : juste à côté du modèle, jamais contre le bord.
        const reach = Math.min(mid - 164, Math.max(230, mid * 0.70));
        const max = Math.ceil(list.length / 2) + 1;
        for (const p of list) {
            // Hauteur du nom (une ou deux lignes), mesurée une seule fois.
            if (!p.haut && p.el.offsetHeight) p.haut = p.el.offsetHeight;
            // Côté le plus proche ; on ne change de côté que si la pièce a nettement traversé.
            const far = (p.ax - mid) / W;
            if (!p.side || Math.abs(far) > 0.05) p.side = far < 0 ? -1 : 1;
        }
        for (const side of [-1, 1]) {
            const mine = list.filter(p => p.side === side).sort((a, b) => side * (a.ax - b.ax));
            while (mine.length > max) mine.shift().side = -side;
        }
        for (const side of [-1, 1]) {
            const mine = list.filter(p => p.side === side).sort((a, b) => a.ay - b.ay);
            const top = side > 0 ? 82 : (scene.modes ? 76 : 40), end = H - 30, ecart = (a, b) => ((a.haut || 30) + (b.haut || 30)) / 2 + 1;
            mine.forEach((p, i) => { p.ty = Math.max(i ? mine[i - 1].ty + ecart(mine[i - 1], p) : top, Math.min(end, Math.max(top, p.ay))); });
            for (let i = mine.length - 1; i >= 0; i--) mine[i].ty = Math.min(mine[i].ty, i === mine.length - 1 ? end : mine[i + 1].ty - ecart(mine[i], mine[i + 1]));
            for (const p of mine) {
                if (p.ly == null || still() || p.wasSide !== side) { p.wasSide = side; p.ly = p.ty; }
                p.ly += (p.ty - p.ly) * 0.22;
                if (Math.abs(p.ty - p.ly) > 0.4) pinsMoving = pinsDirty = true; else p.ly = p.ty;
                const x = mid + side * reach, ly = p.ly.toFixed(1);
                p.el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + ly + 'px) translate(' + (side < 0 ? '-100%' : '0') + ',-50%)';
                p.line.setAttribute('points', x.toFixed(1) + ',' + ly + ' ' + (x - side * 26).toFixed(1) + ',' + ly + ' ' + p.ax.toFixed(1) + ',' + p.ay.toFixed(1));
                p.dot.setAttribute('cx', p.ax.toFixed(1));
                p.dot.setAttribute('cy', p.ay.toFixed(1));
            }
        }
    };

    /* --- Surbrillance : la pièce choisie garde ses couleurs et un contour bleu, le reste s'éteint --- */
    const applyHighlight = () => {
        // Cibles seulement : le fondu est calculé dans tick().
        const amis = (parMode(scene.ensembles) || []).find(g => g.includes(state.selected)) || [];   // pièces qui vont ensemble
        for (const e of matEntries) {
            const id = e.part;
            e.glowT = 0; e.dimT = 0; e.selT = 0;
            if (state.selected) {
                if (id === state.selected) e.selT = 0.55;
                else if (id && id === state.hover) { e.glowT = 0.7; e.dimT = 0.35; }
                else e.dimT = amis.includes(id) ? 0 : 0.82;
            } else if (id && (id === state.hover || state.lit.includes(id))) e.selT = 0.6;
        }
        pinsDirty = true;
        schedule();
    };

    /* --- Survol, sélection, texte de la pièce --- */
    const refreshChips = () => {
        // Reconstruit la liste seulement si les pièces ont changé : le focus clavier est gardé.
        const kids = [...chips.children];
        if (!(kids.length === state.parts.length && kids.every((btn, i) => btn.dataset.part === state.parts[i].id))) {
            chips.innerHTML = '';
            for (const part of state.parts) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'fig3d-chip';
                btn.dataset.part = part.id;
                btn.innerHTML = '<span class="fig3d-num">' + part.num + '</span>' + part.label.replace(/^\d+\. /, '');   // le numéro est déjà dans la pastille
                btn.addEventListener('click', () => selectPart(state.selected === part.id ? null : part.id));
                chips.appendChild(btn);
            }
        }
        for (const btn of chips.children) {
            const id = btn.dataset.part;
            btn.classList.toggle('active', state.selected === id);
            btn.setAttribute('aria-pressed', state.selected === id ? 'true' : 'false');
        }
    };
    let infoCle = null;
    const refreshInfo = () => {
        let cle, html;
        const part = state.parts.find(p => p.id === (state.selected || state.hover));
        if (state.seq) {
            const t = captionAt(state.seq.say, state.seqT);
            cle = 's' + t;
            html = '<p class="fig3d-etape"></p>';
            if (cle === infoCle) return;
            info.innerHTML = html;
            info.firstChild.textContent = t;
            infoCle = cle;
            return;
        }
        if (part) {
            cle = 'p' + part.id;
            html = '<p class="fig3d-info-title">' + part.label + '</p><p class="fig3d-info-desc">' + part.desc + '</p>';
        } else {
            // Schéma allumé : une phrase dit ce qui bouge et ce que veulent dire les couleurs.
            const on = sceneActions().flatMap(a => a.levels || []).find(l => l.info && l.v === state.powerT && state.powerT > 0);
            cle = 'a' + (state.mode || '') + (on ? on.v : '');
            html = '<p class="fig3d-info-desc">' + ((on && on.info) || parMode(scene.help) || 'Touche une pièce pour voir son rôle. Glisse pour tourner autour.') + '</p>';
        }
        if (cle === infoCle) return;
        infoCle = cle;
        info.innerHTML = html;
    };
    const setHover = id => {
        if (state.hover === id) return;
        state.hover = id;
        refreshInfo();
        applyHighlight();
        state.reveiller();
    };
    const selectPart = id => {
        wake();
        if (id && state.seq) stopSequence();
        const changed = state.selected !== id;
        state.selected = id;
        if (changed && id) askMotion();
        if (changed) focusPart(id);
        updateLayerTargets();
        refreshChips();
        refreshInfo();
        applyHighlight();
        state.reveiller();
    };
    state.selectPart = selectPart;
    // Accès en lecture pour les tests et le diagnostic.
    state.debugInfo = () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, level: currentLevel(), ratio: currentPixelRatio, power: state.power });

    const setAuto = on => {
        state.auto = on;
        controls.autoRotate = on;
        rotBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        state.reveiller();
    };

    /* --- Boutons du coin et menu --- */
    const ICONES = {
        plein: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg>',
        reduire: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10h-6V4M4 14h6v6M14 10l6-6M10 14l-6 6"/></svg>',
        menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>'
    };
    const makeButton = (icone, title, fn) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fig3d-btn';
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = ICONES[icone];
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
    const fullBtn = makeButton('plein', 'Agrandir le schéma', () => setFull(!state.el.classList.contains('fig3d-full')));
    const menuBtn = makeButton('menu', 'Options du schéma', () => openMenu(menu.hidden));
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
    makeItem('Zoomer', () => zoomBy(1.18), true);
    makeItem('Dézoomer', () => zoomBy(1 / 1.18), true);
    const rotBtn = makeItem('Rotation automatique', () => { askMotion(); setAuto(!state.auto); });
    rotBtn.setAttribute('aria-pressed', 'false');
    if (scene.layers) {
        explodeBtn = document.createElement('button');
        explodeBtn.type = 'button';
        explodeBtn.className = 'fig3d-action soft';
        explodeBtn.addEventListener('click', ev => { ev.stopPropagation(); setExplode(!state.explode); });
        syncExplodeBtn();
    }
    // Rendu léger par défaut ; l'image plus nette se choisit ici et reste gardée pour la suite.
    const levelBtn = makeItem('Image plus nette (HD)', () => setLevel(isLight() ? 'detaille' : 'leger', true));
    levelBtn.title = 'Plus de pixels : plus net, mais demande plus au PC';
    const syncLevelBtn = () => levelBtn.setAttribute('aria-pressed', isLight() ? 'false' : 'true');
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
            const dir = viewDir(scene.openView || vueDepart());
            state.focused = false;
            flyTo(dir.clone().multiplyScalar(cadrer(dir, coinsOuverts, openCenter, scene.zoomOuvert || 1)).add(openCenter), openCenter.clone(), 1.1, false);
        } else resetViewAnimated();
        state.reveiller();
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
        const idle = layersOf().idle || {};
        let i = 0;
        for (const L of state.layers) {
            L.v = 0;
            const turned = idle[L.id] === 1;
            L.t = turned ? 0 : 1;
            // Les portes s'ouvrent en dernier, une fois les pièces en place.
            L.delay = turned ? 1.15 : 0.25 + Math.min(0.7, i++ * 0.07);
        }
        const pose = initialPose(), sph = new THREE.Spherical().setFromVector3(pose.pos.clone().sub(pose.target));
        sph.theta -= 0.85; sph.phi = Math.max(0.2, sph.phi - 0.16); sph.radius *= 1.45;
        controls.target.copy(pose.target);
        camera.position.setFromSpherical(sph).add(pose.target);
        camera.lookAt(pose.target);
        flyTo(pose.pos, pose.target, 1.9, true);
        pinsDirty = true;
        state.reveiller();
    };

    /* --- Actions animées propres à chaque scène --- */
    const sceneActions = () => parMode(scene.actions) || [];
    let actionBtns = [];
    const stopSequence = () => {
        if (!state.seq) return;
        state.seq = null;
        state.seqT = 0;
        // Les pièces en mouvement finissent leur trajet en douceur (reste qui s'efface).
        for (const L of state.layers) { L.montre = true; L.res = L.seqNow; L.seqNow = null; }
        pinsBox.classList.remove('quiet');
        leads.classList.remove('quiet');
        state.lit = [];
        pinsDirty = true;
        applyHighlight();
        if (state.seqCam) {
            state.seqCam = false;
            resetViewAnimated();
        }
        syncActions();
        state.reveiller();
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
            state.seqT = 0;
            pinsBox.classList.add('quiet');
            leads.classList.add('quiet');
            // On recule et on vise plus haut pour garder toutes les pièces dans l'image.
            if (a.seq.cam) {
                const [recul, lift, vue] = a.seq.cam;
                const dir = viewDir(vue || vueDepart()), target = center.clone();
                target.y += lift;
                state.focused = false;
                flyTo(dir.clone().multiplyScalar(cadrer(dir, coins, center, scene.zoom || 1) * recul).add(target), target, 0.8, false);
                state.seqCam = true;
            }
        }
        syncActions();
        state.reveiller();
    };
    const syncActions = () => {
        for (const { a, btn } of actionBtns) {
            const running = !!a.seq && state.seq === a.seq;
            const i = a.levels ? a.levels.findIndex(l => l.v === state.powerT) : -1;
            btn.textContent = a.levels ? a.levels[Math.max(0, i)].label : (running ? 'Arrêter' : a.label);
            btn.classList.toggle('on', running || (!!a.levels && state.powerT > 0 && i === a.levels.length - 1));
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
            // Déplacer le schéma dans <body> : un ancêtre transformé piège sinon position: fixed dans son cadre.
            state.savedScroll = window.scrollY || document.documentElement.scrollTop || 0;
            state.placeholder = document.createComment('fig3d');
            if (state.el.parentNode) state.el.parentNode.insertBefore(state.placeholder, state.el);
            document.body.appendChild(state.el);
        } else {
            const ph = state.placeholder;
            if (ph && ph.parentNode) { ph.parentNode.insertBefore(state.el, ph); ph.parentNode.removeChild(ph); }
            state.placeholder = null;
        }
        state.el.classList.toggle('fig3d-full', on);
        document.body.classList.toggle('fig3d-lock', on);
        document.documentElement.classList.toggle('fig3d-lock', on);
        // Le changement de taille déclenchera resize() : on revient au cadrage auto.
        state.userMoved = false;
        fullBtn.innerHTML = on ? ICONES.reduire : ICONES.plein;
        fullBtn.title = on ? 'Réduire le schéma' : 'Agrandir le schéma';
        fullBtn.setAttribute('aria-label', fullBtn.title);
        state.visible = true;
        state.lastTs = 0;
        requestAnimationFrame(() => {
            lireFond();
            resize();
            if (on) canvas.focus({ preventScroll: true });
            else if (state.savedScroll !== undefined) window.scrollTo(0, state.savedScroll);
            state.reveiller();
        });
    }
    const onDocKey = e => {
        if (e.key === 'Escape' && !e.defaultPrevented && state.el.classList.contains('fig3d-full')) setFull(false);
    };
    document.addEventListener('keydown', onDocKey);

    // Plusieurs versions du schéma (M.2 / SATA, ventirad / watercooling…) : un choix toujours visible.
    if (scene.modes) {
        const choix = document.createElement('div');
        choix.className = 'fig3d-modes';
        choix.setAttribute('role', 'group');
        choix.setAttribute('aria-label', scene.modesTitre || 'Version du schéma');
        const boutons = scene.modes.map(([mode, label]) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.innerHTML = label.replace('Watercooling ', '<span class="fig3d-long">Watercooling </span>');   // nom court sur téléphone
            btn.setAttribute('aria-pressed', mode === state.mode ? 'true' : 'false');
            btn.addEventListener('click', async () => {
                if (state.mode === mode || state.disposed) return;
                boutons.forEach(b => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
                state.attendu = mode;
                try {
                    const donnees = await chargerScene(scene, mode);
                    if (state.attendu !== mode || state.disposed) return;
                    stopSequence();
                    state.selected = state.hover = null;
                    state.focused = state.explode = false;
                    syncExplodeBtn();
                    state.mode = mode;
                    buildScene(donnees);
                    seat();
                    buildActions();
                    refreshChips();
                    playIntro();
                } catch {
                    infoCle = null;
                    info.innerHTML = '<p class="fig3d-info-desc">Cette version du schéma n\'a pas pu être chargée. Vérifie ta connexion, puis réessaie.</p>';
                }
            });
            choix.appendChild(btn);
            return btn;
        });
        stage.appendChild(choix);
    }

    /* --- Taille du canvas et rendu à la demande --- */
    // Qualité adaptative : si le rendu devient lent (machine modeste, grand écran),
    // on baisse la résolution interne sans toucher à la taille affichée.
    const maxRatio = () => Math.min(isLight() ? 1.25 : 2, window.devicePixelRatio || 1);
    let targetPixelRatio = maxRatio(), currentPixelRatio = targetPixelRatio;
    let perfTime = 0, perfFrames = 0;
    let frameGap = 9;   // temps mini entre deux images (ms)
    const applyPixelRatio = pr => {
        const next = Math.max(0.8, Math.min(targetPixelRatio, Math.round(pr * 100) / 100));
        if (Math.abs(next - currentPixelRatio) < 0.01) return;
        currentPixelRatio = next;
        renderer.setPixelRatio(next);
        if (state.w && state.h) renderer.setSize(state.w, state.h, false);
        renderer.getDrawingBufferSize(ecran);
        state.dirty = true;
    };
    const trackPerf = dt => {
        if (!dt || document.visibilityState === 'hidden') return;
        perfTime += dt;
        perfFrames++;
        if (perfFrames < 40) return;
        const avg = perfTime / perfFrames;
        perfTime = 0; perfFrames = 0;
        if (avg > (frameGap > 20 ? 0.045 : 0.024)) {
            if (currentPixelRatio > 0.8) applyPixelRatio(currentPixelRatio - 0.2);
            else frameGap = 28;           // 30 images par seconde régulières plutôt que 60 irrégulières
        }
    };
    const resize = () => {
        if (state.disposed) return;
        const w = Math.round(canvas.clientWidth), h = Math.round(canvas.clientHeight);
        if (!w || !h) return;
        if (w === state.w && h === state.h && canvas.width === Math.floor(w * renderer.getPixelRatio())) return;
        state.w = w; state.h = h;
        targetPixelRatio = maxRatio();
        if (currentPixelRatio > targetPixelRatio) currentPixelRatio = targetPixelRatio;
        renderer.setPixelRatio(currentPixelRatio);
        renderer.setSize(w, h, false);
        renderer.getDrawingBufferSize(ecran);
        camera.aspect = w / h;
        // Petit écran étroit : champ de vision plus large, la pièce garde sa taille.
        camera.fov = 30;
        pinsDirty = true;
        camera.updateProjectionMatrix();
        // Tant que la personne n'a pas bougé la caméra, on recadre pour le nouveau format.
        if (!state.userMoved && !camFly && meshes.length) initialView();
        state.reveiller();
    };

    const paintEntry = e => {
        e.u.uGlow.value = e.glow;
        e.u.uDim.value = e.dim;
        e.u.uSel.value = e.sel;
    };
    const seqOut = [0, 0, 0, 0], fonduOut = [0, 0, 0, 0];

    const tick = ts => {
        state.raf = 0;
        if (!state.visible || state.disposed || contextLost) return;
        // 60 images par seconde au plus, 30 si le PC a du mal à suivre (voir trackPerf).
        if (state.lastTs && ts - state.lastTs < frameGap) { schedule(); return; }
        const real = state.lastTs ? Math.min(0.1, (ts - state.lastTs) / 1000) : 0;
        // Après un accroc, l'animation ralentit un instant au lieu de sauter.
        const dt = Math.min(0.04, real);
        state.lastTs = ts;
        const moved = camFly ? false : controls.update(dt || null);
        if (moved) state.dirty = true;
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
        // Marche / arrêt : montée et descente douces des ventilateurs, lumières et filets.
        if (state.power !== state.powerT) {
            const gap = state.powerT - state.power, step = dt * 0.9;
            state.power = still() || Math.abs(gap) <= step ? state.powerT : state.power + Math.sign(gap) * step;
            lumiere.value = Math.min(1, state.power);
            state.dirty = true;
        }
        // Sans aucune utilisation pendant 15 s, tout ralentit puis s'arrête (PC et batterie au repos).
        // Passer la souris sur le schéma relance l'animation.
        const resting = !state.seq && ts - state.lastUse > 15000;
        state.rest = Math.max(0, Math.min(1, state.rest + (resting ? -dt : dt) * 0.8));
        const pace = still() ? 0 : state.power * state.rest;
        const spin = pace > 0 && state.spinners.length > 0;
        if (spin) {
            for (const sp of state.spinners) sp.group.rotateOnAxis(sp.axe, sp.speed * pace * dt * 1.15);
            state.dirty = true;
        }
        // Séquence (montage, copie…) : avance du temps et phrase de l'étape.
        if (state.seq) {
            state.seqT += dt;
            const sq = state.seq, t = state.seqT;
            refreshInfo();
            for (const [from, v] of sq.power || []) if (t >= from) state.powerT = v;
            const lit = (sq.light || []).filter(l => t >= l[0] && t < l[1]).flatMap(l => l[2]);
            if (lit.join() !== state.lit.join()) { state.lit = lit; applyHighlight(); }
            for (const L of state.layers) if (sq.appear && sq.appear[L.id] != null) L.montre = t >= sq.appear[L.id];
            state.dirty = true;
            if (state.seqT >= state.seq.dur) stopSequence();
        }
        // Couches : écartement en cascade et rangement animés (ressort sans rebond).
        let layersMoving = false, ecart = 0;
        for (const L of state.layers) {
            if (L.t !== L.target) {
                if (still()) { L.t = L.target; L.v = 0; }
                else if (L.delay > 0) L.delay = Math.max(0, L.delay - dt);
                else {
                    const w = L.turn ? 3.6 : 5.6, x = L.t - L.target, c = L.v + w * x, k = Math.exp(-w * dt);
                    L.t = L.target + (x + c * dt) * k;
                    L.v = (L.v - w * c * dt) * k;
                    if (Math.abs(L.t - L.target) < 0.0006 && Math.abs(L.v) < 0.006) { L.t = L.target; L.v = 0; }
                }
                state.dirty = pinsDirty = true;
            }
            if (!L.open.equals(L.but)) {
                if (still() || L.t < 0.01 || L.open.distanceTo(L.but) < 0.002) L.open.copy(L.but);
                else { L.open.lerp(L.but, 1 - Math.exp(-dt * 7)); layersMoving = true; }
                state.dirty = pinsDirty = true;
            }
            L.shift.copy(L.open).multiplyScalar(L.t);
            L.angle = L.turn * L.t;
            const keys = state.seq && state.seq.tracks && state.seq.tracks[L.id];
            if (keys) {
                sampleTrack(keys, state.seqT, seqOut);
                L.seqNow = [...seqOut];
                L.res = null;
            } else if (L.res) {
                const k = still() ? 0 : Math.exp(-dt * 5);
                L.res = L.res.map(q => q * k);
                if (Math.max(...L.res.map(Math.abs)) < 0.0008) L.res = null;
                layersMoving = state.dirty = pinsDirty = true;
            }
            const extra = keys ? L.seqNow : L.res;
            if (extra) {
                L.shift.x += extra[0]; L.shift.y += extra[1]; L.shift.z += extra[2];
                L.angle += extra[3];
                pinsDirty = true;
            }
            // Vitre, porte ou capot : il s'efface pour laisser la vue libre.
            let vu = L.montre !== false, f = L.fade ? Math.max(0, Math.min(1, L.turn ? (L.angle / L.turn - 0.45) / 0.5 : L.t * 1.6 - 0.1)) : 0;
            const reglage = state.seq && state.seq.fondus && state.seq.fondus[L.id];
            if (reglage) f = sampleTrack(reglage, state.seqT, fonduOut)[0];
            L.group.userData.fondu.value = f;
            if (f > 0.98) vu = false;
            // Pièce montrée seulement quand elle est utile (pâte thermique).
            if (L.cache && L.t < 0.01 && !extra && !(state.selected && state.partLayer.get(state.selected) === L.id)) vu = false;
            L.group.visible = vu;
            if (L.angle) {
                L.group.quaternion.setFromAxisAngle(L.axis, L.angle);
                L.group.position.copy(L.pivot).applyQuaternion(L.group.quaternion).negate().add(L.pivot).add(L.shift);
            } else {
                L.group.quaternion.identity();
                L.group.position.copy(L.shift);
            }
            if (L.t !== L.target) layersMoving = true;
            // Plus une pièce est loin de sa place, plus elle reçoit la lumière de face.
            ecart = Math.max(ecart, L.turn ? 0 : Math.min(1, L.shift.length() / (radius * 0.16)));
        }
        if (Math.abs(eclate.value - ecart) > 0.002) { eclate.value += (ecart - eclate.value) * (still() ? 1 : 1 - Math.exp(-dt * 9)); state.dirty = true; layersMoving = true; }
        // Surbrillance : fondu doux entre les états.
        let hlMoving = false;
        const hk = still() ? 1 : 1 - Math.exp(-dt * 11);
        for (const e of matEntries) {
            const dg = e.glowT - e.glow, dd = e.dimT - e.dim, ds = e.selT - e.sel;
            if (!dg && !dd && !ds) continue;
            const fini = Math.abs(dg) + Math.abs(dd) + Math.abs(ds) < 0.008;
            e.glow = fini ? e.glowT : e.glow + dg * hk;
            e.dim = fini ? e.dimT : e.dim + dd * hk;
            e.sel = fini ? e.selT : e.sel + ds * hk;
            paintEntry(e);
            state.dirty = true;
            if (!fini) hlMoving = true;
        }
        // Les filets réservés à une séquence ne font pas tourner la boucle au repos.
        const flowing = !!flow && !still() && (state.seq ? true : pace > 0 && state.paths.some(p => p.when !== 'seq'));
        if (flow) {
            if (flowing) { state.time += dt * (state.seq ? 1 : pace); state.dirty = true; }
            if (state.dirty) updateFlow();
        }
        trackPerf(real);
        if (state.dirty) render();
        // La boucle s'arrête quand rien ne bouge.
        if (state.auto || flowing || spin || state.seq || state.power !== state.powerT || layersMoving || hlMoving || pinsMoving || camFly || state.dragging || moved || state.dirty) schedule();
        else state.lastTs = 0;
    };
    const schedule = () => {
        if (state.disposed || !state.visible) return;
        if (!state.raf) state.raf = requestAnimationFrame(tick);
    };
    state.reveiller = () => { state.dirty = true; schedule(); };

    controls.addEventListener('change', () => state.reveiller());
    controls.addEventListener('start', () => {
        state.dragging = true;
        state.userMoved = true;
        camFly = null;
        wake();
        if (state.auto) setAuto(false);
        schedule();
    });
    controls.addEventListener('end', () => { state.dragging = false; schedule(); });

    /* --- Pièce sous le curseur --- */
    const raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const partAt = (clientX, clientY) => {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
        raycaster.setFromCamera(ndc, camera);
        return pieceSous(meshes, raycaster.ray);
    };

    /* --- Souris / tactile --- */
    let downX = 0, downY = 0, pointed = false;
    // Capture : Maj + clic gauche = déplacement au lieu de rotation.
    canvas.addEventListener('pointerdown', e => {
        if (e.button === 0) controls.mouseButtons.LEFT = e.shiftKey ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
        downX = e.clientX; downY = e.clientY; pointed = false;
    }, { capture: true });
    // Zoom à la molette seulement une fois le schéma touché ou en plein écran : la page défile normalement sinon.
    canvas.addEventListener('wheel', e => {
        const plein = state.el.classList.contains('fig3d-full');
        if (!plein && !e.ctrlKey && document.activeElement !== canvas) return;
        e.preventDefault();
        zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0014)));
    }, { passive: false });
    let lastPickTs = 0;
    canvas.addEventListener('pointermove', e => {
        if (e.buttons) {
            if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 5) pointed = true;
            return;
        }
        // La recherche de pièce est limitée à 20 fois par seconde.
        const now = performance.now();
        if (now - lastPickTs < 50 || e.pointerType === 'touch') return;
        lastPickTs = now;
        wake();
        if (state.rest < 1) schedule();
        const id = partAt(e.clientX, e.clientY);
        canvas.style.cursor = id ? 'pointer' : 'grab';
        setHover(id);
    });
    canvas.addEventListener('pointerup', e => {
        if (e.button !== 0 || pointed) return;
        canvas.style.cursor = 'grab';
        const id = partAt(e.clientX, e.clientY);
        selectPart(id && id === state.selected ? null : id || null);
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerleave', () => { setHover(null); canvas.style.cursor = 'grab'; });
    // Geste tactile ou clic interrompu : on remet l'état à plat.
    canvas.addEventListener('pointercancel', () => { state.dragging = false; pointed = false; schedule(); });
    canvas.addEventListener('keydown', e => {
        const k = e.key;
        if (k === 'ArrowLeft') orbitBy(-0.14, 0);
        else if (k === 'ArrowRight') orbitBy(0.14, 0);
        else if (k === 'ArrowUp') orbitBy(0, -0.1);
        else if (k === 'ArrowDown') orbitBy(0, 0.1);
        else if (k === '+' || k === '=') zoomBy(1.15);
        else if (k === '-' || k === '_') zoomBy(1 / 1.15);
        else if (k === '0' || k === 'Home') resetViewAnimated();
        else if (k === 'f' || k === 'F') setFull(!state.el.classList.contains('fig3d-full'));
        else if (k === 'Escape') {
            if (!state.el.classList.contains('fig3d-full')) { selectPart(null); return; }
            setFull(false);
        } else return;
        e.preventDefault();
    });
    canvas.addEventListener('dblclick', () => resetViewAnimated());

    /* --- Observateurs : visibilité, taille, retrait de la page --- */
    const io = new IntersectionObserver(entries => {
        for (const entry of entries) {
            state.visible = entry.isIntersecting;
            if (state.visible) {
                wake();
                resize();
                state.lastTs = 0;
                state.reveiller();
            } else if (state.raf) {
                cancelAnimationFrame(state.raf);
                state.raf = 0;
            }
        }
    }, { rootMargin: '120px' });
    io.observe(stage);
    // Changer la taille efface l'image : on redessine tout de suite pour éviter un éclair.
    const ro = new ResizeObserver(() => {
        resize();
        if (state.dirty && state.visible && !contextLost && meshes.length) { render(); state.dirty = true; }
    });
    ro.observe(stage);
    // Onglet caché puis réaffiché : on repart sur une mesure de temps propre.
    const onVisibility = () => {
        if (state.disposed) return;
        state.lastTs = 0;
        perfTime = 0; perfFrames = 0;
        if (document.visibilityState === 'visible' && state.visible) state.reveiller();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', resize);

    /* --- Libération des ressources --- */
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
        window.removeEventListener('resize', resize);
        controls.dispose();
        vider();
        renderer.dispose();
        try { renderer.forceContextLoss(); } catch { /* contexte déjà perdu */ }
        for (const x of [document.body, document.documentElement]) x.classList.remove('fig3d-lock');
        state.el.classList.remove('fig3d-full');
        state.w = 0; state.h = 0;
    };
    state.dispose = dispose;
    // Si le schéma est retiré de la page, on libère la carte graphique et les écouteurs.
    const removalObserver = new MutationObserver(() => { if (!state.el.isConnected) dispose(); });
    removalObserver.observe(document.documentElement, { childList: true, subtree: true });

    const offLevel = onLevel(() => {
        if (state.disposed) return;
        targetPixelRatio = maxRatio();
        frameGap = 9;
        applyPixelRatio(targetPixelRatio);
        syncLevelBtn();
        perfTime = 0; perfFrames = 0;
        state.reveiller();
    });

    // Allumé dès l'arrivée : les lumières sont belles, même quand les animations sont coupées.
    const starter = sceneActions().find(a => a.levels);
    state.powerT = 1;
    if (!starter || !animations()) state.power = 1;
    wake();
    buildScene(premieres);
    // Portes et panneaux ouverts au repos : déjà en place si l'animation d'ouverture ne joue pas.
    const seat = () => { for (const L of state.layers) { L.t = L.target; L.v = 0; L.delay = 0; } state.dirty = true; };
    seat();
    buildActions();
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
