/* Elements 3D communs aux scenes boitier : tour ATX, carte mere installee, ventirad, AIO, GPU, alimentation, watercooling custom. */
import { Builder, addPlate, addBox, addCyl, addTube, addFan, addFanDecal, addSeg, decalZ, pinGridZ } from '../engine.js';
import { P, decalX, decalXN, decalY, decalDiscY, decalZN } from '../palette.js';

// ---------- Éléments communs aux scènes boîtier ----------
// Passages de câbles du plateau de la carte mère : [y, z, hauteur, largeur].
const GROMMETS = [[1.45, 0.52, 0.52, 0.17], [0.55, 0.52, 0.60, 0.17], [-0.35, 0.52, 0.52, 0.17], [2.075, -1.45, 0.14, 0.50], [-1.62, 0.05, 0.34, 0.34]];

// Boîtier tour ATX : façade percée, toit, plateau de carte mère et, derrière lui, un vrai
// passage de câbles fermé par un panneau. o.door ajoute la vitre latérale (couche « door »).
export function addTowerCase(b, o = {}) {
    for (const sx of [-1.48, 1.16]) for (const sz of [-2.2, 2.2]) {
        addBox(b, sx, 0, sz, 0.06, 4.4, 0.06, P.slate);                    // montants
    }
    addBox(b, -0.16, 2.245, 0, 2.76, 0.09, 4.53, P.slate);                 // toit
    addBox(b, -0.16, -2.245, 0, 2.76, 0.09, 4.53, P.slate);                // plancher
    addBox(b, -0.16, 0, -2.245, 2.74, 4.44, 0.045, P.slate2);              // panneau arrière
    addBox(b, -0.16, 2.08, 2.18, 2.64, 0.17, 0.05, P.slate);               // traverse avant haute
    addBox(b, -0.16, -2.08, 2.18, 2.64, 0.17, 0.05, P.slate);              // traverse avant basse
    // Plateau de la carte mère, percé pour les câbles et derrière le processeur.
    addPlate(b, -1.137, 0, -0.335, 4.40, 3.77, 0.022, 'x', P.slate, {
        radius: 0.02, bevel: 0.004, segments: 6,
        holes: [...GROMMETS.map(([y, z, h, w]) => ({ x: y, y: z + 0.335, w: h, h: w })), { x: 1.05, y: -1.115, w: 0.80, h: 0.80 }]
    });
    // Passe-câbles en caoutchouc : un simple contour souple autour de chaque trou.
    for (const [y, z, h, w] of GROMMETS) addPlate(b, -1.137, y, z, h + 0.08, w + 0.08, 0.05, 'x', P.rubber, {
        radius: 0.05, bevel: 0.008, segments: 6, holes: [{ x: 0, y: 0, w: h - 0.02, h: w - 0.02 }]
    });
    // Panneau arrière du passage de câbles (il s'ouvre comme une porte).
    b.layer('backPanel');
    addBox(b, -1.535, 0, 0, 0.035, 4.44, 4.50, P.slate);
    for (const sy of [-1.70, 1.70]) addCyl(b, -1.56, sy, -2.05, 0.045, 0.03, 'x', P.steel, { n: 12, capColor: P.slate2 });
    if (o.door) {
        // Vitre latérale : verre, cadre fin et poignée.
        b.layer('door');
        addBox(b, 1.212, 0, 0, 0.022, 4.30, 4.36, P.glass);
        for (const y of [-2.17, 2.17]) addBox(b, 1.212, y, 0, 0.034, 0.06, 4.42, P.dark);
        for (const z of [-2.19, 2.19]) addBox(b, 1.212, 0, z, 0.034, 4.28, 0.05, P.dark);
        addBox(b, 1.242, 0, 2.06, 0.03, 0.50, 0.05, P.steel);
    }
    // Façade en tôle percée de trois grandes ouvertures, une par ventilateur.
    b.layer('front');
    addPlate(b, -0.16, 0, 2.235, 2.70, 4.34, 0.05, 'z', P.slate, {
        radius: 0.05, bevel: 0.012, segments: 28,
        holes: [1.44, 0.16, -1.12].map(y => ({ x: 0.16, y, r: 0.555 }))
    });
    addBox(b, -0.16, -2.02, 2.264, 1.90, 0.032, 0.012, P.blue);            // filet bleu
    // Le toit : plaque ajourée et commandes.
    b.layer('roof');
    addBox(b, -0.16, 2.30, 0, 2.40, 0.028, 4.0, P.slate2);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        decalY(b, -0.55 + i * 0.30, 2.3145, 0.40 + j * 0.30, 0.15, 0.055, P.black);  // grille d'aération du toit
    }
    b.layer(null);
    for (const sx of [-0.85, 0.85]) for (const sz of [-1.75, 1.75]) {
        addBox(b, sx, -2.33, sz, 0.36, 0.09, 0.36, P.black);               // pieds
    }
    b.layer('roof');
    // bouton power, USB et audio sur le toit
    addCyl(b, 0.84, 2.33, 1.80, 0.085, 0.04, 'y', P.blue2, { n: 16, capColor: P.blue });
    for (const ux of [0.52, 0.36]) {
        addBox(b, ux, 2.322, 1.80, 0.11, 0.03, 0.06, P.black);
        decalY(b, ux, 2.338, 1.80, 0.08, 0.03, P.steel);
    }
    addCyl(b, 0.16, 2.325, 1.80, 0.05, 0.03, 'y', P.black, { n: 12, capColor: P.chip });
    // Anneau lumineux du bouton power, bouton reset, USB-C et prise casque
    addTube(b, 0.84, 2.332, 1.80, 0.105, 0.085, 0.014, 'y', P.blue2, { n: 22 });
    addCyl(b, 0.02, 2.325, 1.80, 0.032, 0.025, 'y', P.slate2, { n: 12, capColor: P.red });
    addBox(b, 0.68, 2.322, 1.80, 0.09, 0.028, 0.045, P.black);
    decalY(b, 0.68, 2.337, 1.80, 0.06, 0.022, P.steel);
    addTube(b, 0.16, 2.335, 1.80, 0.066, 0.05, 0.012, 'y', P.steel, { n: 16 });
    // Cadre du filtre à poussière magnétique du toit
    for (const sz of [0.35, 1.35]) addBox(b, -0.10, 2.318, sz, 1.16, 0.012, 0.04, P.slate2);
    for (const sx of [-0.66, 0.46]) addBox(b, sx, 2.318, 0.85, 0.04, 0.012, 1.04, P.slate2);
    b.layer(null);
    // Patins antidérapants sous les pieds
    for (const sx of [-0.85, 0.85]) for (const sz of [-1.75, 1.75]) {
        addBox(b, sx, -2.385, sz, 0.30, 0.03, 0.30, P.black);
    }
    // Face arrière : cadre du ventilateur d'extraction, E/S, équerres PCIe et alimentation
    addTube(b, -0.16, 1.20, -2.216, 0.50, 0.45, 0.012, 'z', P.slate2, { n: 28 });
    decalZ(b, -0.98, 1.74, -2.222, 0.30, 0.50, P.black);
    for (const [px, py, pw, ph, pc] of [
        [-1.07, 1.88, 0.06, 0.06, P.steel], [-1.07, 1.78, 0.06, 0.06, P.blue],
        [-0.98, 1.90, 0.12, 0.05, P.steel], [-0.98, 1.80, 0.12, 0.05, P.steel],
        [-0.98, 1.70, 0.12, 0.05, P.gold], [-0.90, 1.60, 0.05, 0.10, P.steel]
    ]) decalZ(b, px, py, -2.2215, pw, ph, pc);
    for (let i = 0; i < 7; i++) {
        const sy = -0.46 - i * 0.14;
        decalZ(b, -0.32, sy, -2.222, 0.92, 0.09, P.slate2);
        decalZ(b, -0.32, sy, -2.2215, 0.80, 0.045, P.black);
        decalZ(b, 0.10, sy, -2.221, 0.04, 0.04, P.steel);
    }
    decalZ(b, -0.30, -1.82, -2.222, 1.25, 0.60, P.black);
    decalZ(b, -0.62, -1.82, -2.2215, 0.24, 0.18, P.slate);
    decalZ(b, -0.30, -1.82, -2.2215, 0.12, 0.07, P.red);
    decalZ(b, 0.05, -1.82, -2.2215, 0.42, 0.42, P.dark);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        decalZ(b, -0.10 + i * 0.10, -1.72 - j * 0.07, -2.221, 0.06, 0.03, P.black);
    }
    // Filtre à poussière sous le plancher, côté alimentation
    addBox(b, -0.30, -2.292, -1.25, 1.30, 0.012, 1.40, P.slate2);
}

export function addFrontFan(b, y) {
    addFan(b, 0, y, 2.13, 0.47, 'z', {
        square: true, thick: 0.14, blades: 9, led: true,
        frame: P.dark, cap: P.blue, screw: P.slate2
    });
    // Les quatre vis du cadre sont déjà posées par le moteur (option square, entraxe 105 mm) : rien à ajouter.
}

export function addBoard(b) {
    addBox(b, -1.08, 0.50, -0.90, 0.07, 3.00, 2.40, P.board);              // PCB
    // Blindage E/S : hauteur 44 mm (norme ATX), longueur limitée à la place libre derrière le radiateur VRM.
    addBox(b, -0.98, 1.74, -1.93, 0.20, 0.44, 0.32, P.dark);
    addBox(b, -0.98, 1.98, -1.93, 0.20, 0.04, 0.32, P.blue);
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
    // 4 slots RAM et 2 barrettes installées (rattachées à la pièce « ram »).
    // Cotes réelles : barrette DIMM 133,35 mm = 1,31 u, 31 mm hors de la carte mère.
    b.part('ram');
    for (let i = 0; i < 4; i++) {
        const sz = -0.62 + i * 0.18;
        addBox(b, -1.00, 0.72, sz, 0.10, 1.34, 0.12, P.dark);              // corps du slot : y 0,05..1,39
        addBox(b, -1.00, 1.43, sz, 0.11, 0.09, 0.09, i % 2 ? P.light : P.blue);  // levier haut
    }
    // Deux barrettes (slots A2 et B2), insérées dans leur slot, même cote que airflow.js.
    for (const sz of [-0.44, -0.08]) {
        addBox(b, -0.88, 0.72, sz, 0.32, 1.31, 0.05, P.pcb);
        addBox(b, -0.88, 0.72, sz, 0.31, 1.25, 0.085, P.ice);
        addBox(b, -0.88, 1.31, sz, 0.32, 0.07, 0.13, P.blue);
        addBox(b, -0.88, 1.36, sz, 0.32, 0.03, 0.155, P.pale);
    }
    b.part('mb');
    // chipset
    addBox(b, -0.99, -0.50, -1.40, 0.10, 0.50, 0.50, P.slate);
    decalX(b, -0.938, -0.50, -1.40, 0.32, 0.32, P.blue);
    decalX(b, -0.937, -0.50, -1.40, 0.16, 0.16, P.pale);
    // SSD M.2 (rattaché à la pièce « ssd »)
    b.part('ssd');
    addBox(b, -1.028, -0.08, -1.40, 0.014, 0.22, 0.93, P.pcbBlack);
    for (const cz of [-1.12, -1.36, -1.62]) addBox(b, -1.012, -0.08, cz, 0.020, 0.15, 0.19, P.chip);
    addCyl(b, -1.015, -0.08, -0.955, 0.03, 0.02, 'x', P.steel, { n: 10, capColor: P.slate2 });
    b.layer('ssdHeat');
    addBox(b, -0.978, -0.08, -1.42, 0.040, 0.24, 0.84, P.slate2);
    for (let i = 0; i < 4; i++) addBox(b, -0.950, -0.155 + i * 0.05, -1.42, 0.018, 0.022, 0.80, P.alu2);
    b.layer(null);
    b.part('mb');
    // slot PCIe x16 : 89 mm (norme PCIe), contacts dorés affleurant la coque de la carte graphique
    addBox(b, -1.02, -0.84, -1.42, 0.08, 0.12, 0.89, P.silver);
    decalX(b, -0.9785, -0.84, -1.30, 0.05, 0.34, P.gold);
    // connecteur 24 broches : 53 mm de long (2 rangées de 12 broches)
    addBox(b, -0.99, 0.55, 0.20, 0.15, 0.53, 0.14, P.dark);
    decalX(b, -0.914, 0.55, 0.20, 0.42, 0.055, P.slate2);
    decalX(b, -0.9125, 0.55, 0.20, 0.42, 0.03, P.gold);
    // Radiateur VRM supérieur et ailettes
    addBox(b, -1.00, 1.88, -1.20, 0.11, 0.16, 0.70, P.slate);
    for (let i = 0; i < 7; i++) decalX(b, -0.944, 1.88, -1.48 + i * 0.09, 0.12, 0.03, i % 2 ? P.slate2 : P.blue);
    decalX(b, -0.943, 1.88, -1.20, 0.04, 0.60, P.blue);
    // Bobines et condensateurs autour du socket
    for (let i = 0; i < 5; i++) {
        const cz = -1.70 + i * 0.13;
        addBox(b, -1.00, 1.50, cz, 0.10, 0.10, 0.10, P.dark);
        decalX(b, -0.948, 1.50, cz, 0.06, 0.06, P.gold);
    }
    for (let i = 0; i < 4; i++) addCyl(b, -0.99, 1.30, -1.05 + i * 0.10, 0.035, 0.10, 'x', P.slate2, { n: 10, capColor: P.silver });
    // Levier du socket
    addBox(b, -0.93, 1.05, -1.80, 0.03, 0.50, 0.04, P.steel);
    addCyl(b, -0.93, 0.80, -1.80, 0.03, 0.10, 'x', P.steel, { n: 8 });
    addBox(b, -0.93, 1.34, -1.80, 0.05, 0.05, 0.12, P.steel);
    // Ergots de verrouillage des slots mémoire
    for (let i = 0; i < 4; i++) {
        const sz = -0.62 + i * 0.18;
        addBox(b, -1.00, 0.72, sz - 0.075, 0.12, 0.10, 0.03, P.steel);
        addBox(b, -1.00, 0.72, sz + 0.075, 0.12, 0.10, 0.03, P.steel);
    }
    // Pile CMOS et connecteur d'alimentation processeur 8 broches
    addCyl(b, -0.99, 0.15, -1.75, 0.11, 0.035, 'x', P.silver, { n: 18, capColor: P.steel });
    decalX(b, -0.971, 0.15, -1.75, 0.08, 0.08, P.blue);
    addBox(b, -1.00, 1.92, -1.66, 0.12, 0.10, 0.22, P.dark);
    decalX(b, -0.938, 1.92, -1.66, 0.06, 0.16, P.black);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
        decalX(b, -0.937, 1.90 + j * 0.04, -1.74 + i * 0.05, 0.025, 0.025, P.gold);
    }
    // Ports SATA, en-tête USB 3 et en-têtes de ventilateurs
    for (const sy of [-0.55, -0.43, -0.31, -0.19]) {
        addBox(b, -1.00, sy, 0.20, 0.12, 0.10, 0.14, P.dark);
        decalX(b, -0.938, sy, 0.20, 0.06, 0.10, P.black);
        decalX(b, -0.937, sy, 0.20, 0.03, 0.08, P.gold);
    }
    addBox(b, -1.00, -0.02, 0.20, 0.12, 0.12, 0.16, P.blue);
    decalX(b, -0.938, -0.02, 0.20, 0.06, 0.10, P.pale);
    for (const hz of [-0.75, -0.60, -0.45]) {
        addBox(b, -1.00, 1.75, hz, 0.08, 0.06, 0.10, P.dark);
        decalX(b, -0.958, 1.75, hz, 0.03, 0.06, P.steel);
    }
    // En-tête du panneau avant et condensateurs audio
    addBox(b, -1.00, -0.85, 0.10, 0.10, 0.14, 0.40, P.dark);
    for (let i = 0; i < 5; i++) decalX(b, -0.948, -0.85, -0.05 + i * 0.07, 0.03, 0.03, P.gold);
    for (const az of [-0.55, -0.45, -0.35, -0.25]) addCyl(b, -0.99, -0.92, az, 0.03, 0.09, 'x', P.slate2, { n: 10, capColor: P.gold });
    // Vis de fixation de la carte mère et pistes
    for (const [sy, sz] of [[1.92, -2.0], [1.92, 0.2], [-0.92, -2.0], [-0.92, 0.2], [0.5, -2.0], [0.5, 0.2]]) {
        addCyl(b, -1.04, sy, sz, 0.04, 0.02, 'x', P.steel, { n: 10, capColor: P.slate2 });
    }
    decalX(b, -1.0445, 0.30, -0.90, 0.025, 0.50, P.board2);
    decalX(b, -1.0445, 1.20, -0.90, 0.025, 0.40, P.board2);
    decalX(b, -1.0445, -0.30, -0.70, 0.025, 0.60, P.board2);
    decalX(b, -1.0445, 0.90, -0.30, 0.025, 0.40, P.board2);
    // Vis du SSD M.2 et ailettes du chipset
    for (let i = 0; i < 5; i++) decalX(b, -0.936, -0.50, -1.56 + i * 0.08, 0.28, 0.03, P.slate2);
}

export function addTowerCooler(b, cy, cz) {
    addBox(b, -0.905, cy, cz, 0.15, 0.44, 0.50, P.silver);                 // base
    for (const dy of [-0.13, 0.13]) for (const dz of [-0.19, 0.19]) {
        addCyl(b, -0.22, cy + dy, cz + dz, 0.04, 1.42, 'x', P.steel, { n: 8 });
    }
    for (let i = 0; i < 24; i++) {                                          // ailettes fines et serrées
        addBox(b, -0.70 + i * 0.045, cy, cz, 0.014, 1.12, 0.98, P.silver);
    }
    addBox(b, -0.18, cy + 0.57, cz, 1.10, 0.028, 0.07, P.blue);            // filet bleu sur les ailettes
    b.layer('coolFan');
    addFan(b, -0.16, cy, cz + 0.61, 0.49, 'z', {
        square: true, thick: 0.20, blades: 9, led: true,
        frame: P.dark, cap: P.blue, screw: P.slate2
    });
    b.layer(null);
    // Platine de fixation et vis
    addBox(b, -1.00, cy, cz, 0.04, 0.26, 0.72, P.slate2);
    for (const dz of [-0.30, 0.30]) addCyl(b, -0.975, cy, cz + dz, 0.035, 0.03, 'x', P.steel, { n: 10, capColor: P.slate2 });
    // Pointes des caloducs et plaque supérieure
    for (const dy of [-0.13, 0.13]) for (const dz of [-0.19, 0.19]) {
        addCyl(b, -0.22, cy + 0.60, cz + dz, 0.04, 0.05, 'y', P.steel, { n: 10, capColor: P.gold });
    }
    addBox(b, -0.18, cy + 0.575, cz, 1.06, 0.02, 0.96, P.slate);
    decalY(b, -0.18, cy + 0.586, cz, 0.80, 0.06, P.blue);
    decalY(b, 0.15, cy + 0.586, cz, 0.16, 0.16, P.blue2);
    // Pattes métalliques du ventilateur et vis
    for (const dx of [-0.28, 0.28]) for (const dy of [-0.28, 0.28]) {
        addBox(b, -0.16 + dx, cy + dy, cz + 0.53, 0.025, 0.025, 0.10, P.steel);
    }
    // Les quatre vis du ventilateur 120 mm sont déjà posées par le moteur (option square, entraxe 105 mm).
    // Câble court du ventilateur : il longe le cadre jusqu'à la prise en haut de la carte mère.
    run(b, [[-0.70, cy + 0.45, cz + 0.62], [-0.84, cy + 0.58, cz + 0.70], [-0.92, cy + 0.68, cz + 0.76], [-0.95, cy + 0.70, cz + 0.88]], 0.018, P.cableBlack);
}

export function addInstalledGpu(b) {
    // PCB 1,6 mm : le bord avant (vers la carte mère) entre dans le slot PCIe (x -1,06..-0,98).
    addBox(b, -0.345, -0.8505, -0.72, 1.31, 0.016, 2.50, P.pcb);           // PCB (1,6 mm), x -1,00..0,31
    // Dissipateur : ailettes et caloducs, visibles quand la coque s'écarte.
    for (let i = 0; i < 30; i++) addBox(b, -0.32, -0.955, -1.90 + i * 0.082, 1.16, 0.12, 0.014, P.silver);
    for (const px of [-0.72, -0.44, -0.16, 0.12]) addCyl(b, px, -0.935, -0.72, 0.028, 2.46, 'z', P.copper, { n: 10 });
    b.layer('gpuBack');
    addBox(b, -0.32, -0.825, -0.72, 1.30, 0.035, 2.56, P.slate);           // backplate
    b.layer('gpuShroud');
    // Coque : cadre percé sous les ventilateurs et flancs.
    addPlate(b, -0.32, -1.045, -0.72, 2.60, 1.32, 0.06, 'y', P.dark, {
        radius: 0.06, bevel: 0.012, segments: 24, holes: [-0.74, 0, 0.74].map(x => ({ x, y: 0, r: 0.375 }))
    });
    for (const sx of [-0.965, 0.325]) addBox(b, sx, -0.945, -0.72, 0.03, 0.17, 2.56, P.dark);
    addBox(b, -0.32, -0.945, 0.565, 1.30, 0.17, 0.03, P.dark);
    addBox(b, 0.343, -0.975, -0.72, 0.016, 0.045, 2.16, P.glow);           // filet lumineux
    addBox(b, -0.32, -0.975, 0.586, 1.08, 0.045, 0.016, P.glow);
    b.layer(null);
    addBox(b, 0.33, -0.82, 0.22, 0.14, 0.11, 0.26, P.dark);                // connecteur d'alim
    decalX(b, 0.401, -0.82, 0.22, 0.075, 0.17, P.gold);
    addBox(b, -0.32, -0.94, -2.01, 1.30, 0.30, 0.035, P.silver);           // équerre : 130 mm de haut, 18 mm de large, fixation arrière
    for (const fz of [-1.46, -0.72, 0.02]) {
        // Vrais ventilateurs logés dans les ouvertures de la coque, tournés vers le bas.
        b.layer('gpuShroud');
        addFan(b, -0.32, -1.045, fz, 0.37, 'y', { bare: true, flip: true, thick: 0.07, cap: P.blue, blades: 9 });
    }
    b.layer(null);
    // Support anti-affaissement : petit pilier posé sur l'alimentation, sous l'avant de la carte.
    addBox(b, 0.22, -1.2575, -0.55, 0.07, 0.345, 0.07, P.slate2);
    addBox(b, 0.22, -1.085, -0.55, 0.13, 0.03, 0.11, P.steel);
    b.layer('gpuBack');
    // Dessus de la plaque arrière : bande claire, filet bleu et ouïes de ventilation.
    decalY(b, 0.22, -0.8065, -0.72, 0.09, 2.30, P.slate2);
    decalY(b, 0.22, -0.8055, -0.72, 0.035, 2.00, P.blue);
    for (let i = 0; i < 4; i++) decalY(b, -0.62, -0.8065, -1.62 + i * 0.15, 0.46, 0.055, P.dark);
    b.layer('gpuShroud');
    // Flanc droit de la coque : liseré clair et deux repères bleus.
    decalX(b, 0.3405, -1.045, -0.72, 0.022, 2.20, P.slate2);
    decalX(b, 0.3405, -1.035, 0.46, 0.03, 0.055, P.blue);
    decalX(b, 0.3405, -1.035, 0.53, 0.03, 0.055, P.sky);
    b.layer(null);
    // Contacts dorés du connecteur PCIe (dans le slot, longueur utile 86 mm) et encoche de détrompeur
    decalXN(b, -1.002, -0.86, -1.42, 0.045, 0.86, P.gold);
    decalXN(b, -1.0015, -0.86, -1.15, 0.05, 0.08, P.pcb);
    b.layer('gpuBack');
    // Vis de la plaque arrière
    for (const sx of [-0.86, 0.22]) for (const sz of [-1.80, 0.35]) {
        addCyl(b, sx, -0.80, sz, 0.03, 0.02, 'y', P.steel, { n: 10, capColor: P.slate2 });
    }
    b.layer(null);
    // Sorties vidéo et ouïes sur l'équerre arrière (alignées sur l'épaisseur de la carte)
    for (const px of [-0.80, -0.60, -0.40, -0.20]) {
        decalZN(b, px, -0.94, -2.029, 0.16, 0.09, P.black);
        decalZN(b, px, -0.94, -2.0295, 0.12, 0.055, P.steel);
        decalZN(b, px, -1.025, -2.029, 0.12, 0.03, P.dark);
    }
    for (const px of [-0.90, 0.26]) addCyl(b, px, -0.88, -2.035, 0.03, 0.02, 'z', P.steel, { n: 8, capColor: P.slate2 });
    b.layer('gpuShroud');
    // Repères bleus sur la coque et vis du pilier de soutien
    decalX(b, 0.342, -0.93, -1.70, 0.03, 0.10, P.sky);
    decalX(b, 0.342, -0.93, 0.20, 0.03, 0.10, P.sky);
    b.layer(null);
    addCyl(b, 0.22, -1.06, -0.55, 0.035, 0.02, 'y', P.steel, { n: 10, capColor: P.slate2 });
}

export function addInstalledPsu(b) {
    addBox(b, -0.30, -1.86, -1.25, 1.50, 0.86, 1.60, P.dark);              // caisson ATX 150 x 86 x 160 mm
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
    // Grille du ventilateur sur le dessus et vis du caisson
    decalDiscY(b, -0.30, -1.429, -1.25, 0.28, 24, P.black);
    decalDiscY(b, -0.30, -1.4285, -1.25, 0.24, 24, P.slate);
    decalDiscY(b, -0.30, -1.428, -1.25, 0.07, 16, P.steel);
    for (const sx of [-0.92, 0.32]) for (const sz of [-1.93, -0.57]) {
        decalDiscY(b, sx, -1.428, sz, 0.035, 12, P.steel);
    }
    // Lignes de l'étiquette technique et badges de certification
    for (const ly of [-1.60, -1.64, -1.68]) decalX(b, 0.466, ly, -1.20, 0.02, 0.50, P.slate2);
    decalX(b, 0.466, -1.52, -1.02, 0.06, 0.06, P.gold);
    decalX(b, 0.466, -1.52, -1.11, 0.06, 0.06, P.ice);
    // Repères des connecteurs modulaires
    for (const [cx, cw] of [[-0.85, 0.24], [-0.55, 0.24], [-0.22, 0.26], [0.10, 0.26], [0.36, 0.22]]) {
        decalZ(b, cx, -1.585, -0.4315, cw * 0.7, 0.022, P.pale);
        decalZ(b, cx, -1.955, -0.4315, cw * 0.6, 0.022, P.blue2);
    }
}

// Câble souple passant par tous les points donnés.
function run(b, points, r, color) {
    for (let i = 0; i < points.length - 1; i++) addSeg(b, points[i], points[i + 1], r, color, 8);
}

// Nappe de fils gainés, rangés côte à côte dans la direction dir.
function ribbon(b, points, count, dir, r, color) {
    for (let i = 0; i < count; i++) {
        const k = (i - (count - 1) / 2) * r * 2.15;
        run(b, points.map(p => p.map((v, a) => v + dir[a] * k)), r, color);
    }
}

// Câbles rangés comme dans un montage propre : ils quittent l'alimentation, passent derrière le
// plateau de la carte mère, puis ressortent par le passe-câble le plus proche de leur prise.
export function addCables(b) {
    const X = -1.31, black = P.cableBlack;
    // 24 broches de la carte mère.
    run(b, [[-0.85, -1.66, -0.43], [-0.86, -1.64, -0.20], [-1.02, -1.62, -0.02], [X, -1.56, 0.06], [X, -1.15, 0.40], [X, -0.40, 0.70], [X, 0.25, 0.68], [X, 0.50, 0.58], [-1.20, 0.55, 0.52]], 0.075, black);
    ribbon(b, [[-1.20, 0.55, 0.52], [-1.02, 0.55, 0.51], [-0.86, 0.55, 0.44], [-0.80, 0.55, 0.32], [-0.84, 0.55, 0.22]], 8, [0, 1, 0], 0.027, P.slate);
    addBox(b, -0.880, 0.55, 0.20, 0.09, 0.50, 0.12, P.connector);
    addBox(b, -0.875, 0.55, 0.275, 0.06, 0.10, 0.03, P.slate2);
    // 8 broches du processeur, par le haut.
    run(b, [[-0.55, -1.72, -0.43], [-0.62, -1.72, -0.24], [-1.00, -1.74, -0.04], [X, -1.68, -0.02], [X, -1.20, 0.14], [X, 0.20, 0.38], [X, 1.30, 0.36], [X, 1.92, 0.05], [X, 2.06, -0.60], [-1.29, 2.08, -1.30], [-1.14, 2.08, -1.45], [-0.98, 2.09, -1.52]], 0.045, black);
    ribbon(b, [[-0.98, 2.09, -1.52], [-0.86, 2.07, -1.60], [-0.83, 1.99, -1.655], [-0.86, 1.93, -1.66]], 4, [0, 0, 1], 0.024, P.slate);
    addBox(b, -0.905, 1.92, -1.66, 0.09, 0.11, 0.22, P.connector);
    // Carte graphique : sort sous le bord de la carte mère, contourne l'avant de la carte.
    run(b, [[0.10, -1.66, -0.43], [0.02, -1.58, -0.22], [-0.70, -1.52, -0.04], [-1.08, -1.52, 0.06], [X, -1.44, 0.16], [X, -0.95, 0.52], [X, -0.50, 0.58], [-1.20, -0.36, 0.52]], 0.055, black);
    ribbon(b, [[-1.20, -0.36, 0.52], [-1.00, -0.40, 0.56], [-0.60, -0.52, 0.74], [0.05, -0.64, 0.80], [0.44, -0.74, 0.62], [0.54, -0.81, 0.38], [0.47, -0.82, 0.24]], 4, [0, 1, 0], 0.024, P.slate);
    addBox(b, 0.435, -0.82, 0.22, 0.08, 0.12, 0.23, P.connector);
    // Répartiteur des ventilateurs, fixé derrière le plateau.
    addBox(b, -1.19, 0.10, 1.05, 0.07, 0.56, 0.26, P.dark);
    for (let i = 0; i < 5; i++) addBox(b, -1.235, -0.10 + i * 0.10, 1.05, 0.03, 0.055, 0.12, P.blue2);
    [[1.44, 0.30], [0.16, 0.10], [-1.12, -0.10]].forEach(([fy, hy]) => {
        run(b, [[-0.56, fy, 2.08], [-1.05, fy, 1.95], [-1.36, fy * 0.9 + hy * 0.1, 1.72], [-1.38, fy * 0.4 + hy * 0.6, 1.40], [-1.30, hy, 1.18], [-1.25, hy, 1.08]], 0.017, black);
    });
    run(b, [[-1.25, 0.20, 1.02], [-1.36, 0.60, 0.92], [-1.36, 1.15, 0.72], [-1.28, 1.42, 0.56], [-1.12, 1.46, 0.52], [-0.99, 1.58, 0.30], [-0.95, 1.73, -0.10], [-0.95, 1.75, -0.40]], 0.017, black);
    // Façade (bouton, USB, audio).
    run(b, [[0.40, 2.17, 1.80], [-0.70, 2.16, 1.86], [-1.30, 2.06, 1.80], [-1.38, 1.40, 1.45], [-1.38, 0.55, 0.82], [-1.36, -0.05, 0.80], [-1.28, -0.24, 0.58], [-1.12, -0.26, 0.52], [-0.99, -0.52, 0.42], [-0.95, -0.80, 0.30]], 0.022, black);
    // Attaches auto-agrippantes.
    for (const [y, z, w] of [[-0.62, 0.52, 0.62], [0.12, 0.58, 0.62], [1.05, 0.52, 0.56]]) addBox(b, X, y, z, 0.17, 0.07, w, P.blue2);
}

// Détails communs du radiateur sur le toit (bouchons, vis de fixation et vis des ventilateurs).
function addRadiatorDetails(b) {
    addCyl(b, -0.25, 2.03, -1.535, 0.05, 0.03, 'z', P.steel, { n: 10, capColor: P.slate2 });
    addCyl(b, -0.25, 2.03, 0.735, 0.05, 0.03, 'z', P.steel, { n: 10, capColor: P.slate2 });
    for (const sx of [-0.61, 0.11]) for (const sz of [-1.35, 0.55]) {
        addCyl(b, sx, 2.18, sz, 0.028, 0.02, 'y', P.slate2, { n: 8, capColor: P.steel });
    }
    for (const fz of [-0.95, 0.15]) for (const dx of [-0.36, 0.36]) for (const dz of [-0.36, 0.36]) {
        addCyl(b, -0.25 + dx, 1.882, fz + dz, 0.025, 0.016, 'y', P.slate2, { n: 8, capColor: P.steel });
    }
}

export function addAio(b) {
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
            square: true, depth: 0.12, frame: P.dark, cap: P.blue, blades: 9
        });
    }
    // Vis du bloc pompe et anneau décoratif
    for (const dy of [-0.24, 0.24]) for (const dz of [-0.24, 0.24]) {
        addCyl(b, -0.762, 1.05 + dy, -1.45 + dz, 0.028, 0.02, 'x', P.steel, { n: 8, capColor: P.slate2 });
    }
    addTube(b, -0.775, 1.05, -1.45, 0.20, 0.17, 0.02, 'x', P.blue2, { n: 24 });
    // Colliers des tubes côté pompe et côté radiateur
    addCyl(b, -0.76, 1.28, -1.55, 0.062, 0.04, 'y', P.steel, { n: 10 });
    addCyl(b, -0.76, 1.28, -1.382, 0.062, 0.04, 'y', P.steel, { n: 10 });
    for (const zs of [[-1.56, -1.52, -1.46, -1.44], [-1.39, -1.36, -1.32, -1.28]]) {
        addCyl(b, -0.40, 1.90, zs[3], 0.065, 0.07, 'y', P.steel, { n: 10 });
    }
    addRadiatorDetails(b);
}

export function addCustomLoop(b) {
    // Bloc processeur (watercooling custom / aqua)
    addBox(b, -0.86, 1.05, -1.45, 0.22, 0.54, 0.54, P.dark);
    addBox(b, -0.735, 1.05, -1.45, 0.03, 0.42, 0.42, P.ice);
    addCyl(b, -0.71, 1.05, -1.45, 0.13, 0.03, 'x', P.blue2, { n: 18, capColor: P.blue });
    addCyl(b, -0.69, 1.05, -1.45, 0.06, 0.02, 'x', P.pale, { n: 12 });
    for (const fz of [-1.33, -1.57]) addCyl(b, -0.86, 1.36, fz, 0.055, 0.12, 'y', P.steel, { n: 10 });
    // Ensemble pompe-réservoir vertical, posé sur le plancher (y = -2,20) dans l'angle avant.
    addBox(b, 0.74, -2.09, 0.35, 0.38, 0.22, 0.38, P.dark);              // embase de la pompe
    addCyl(b, 0.74, -2.09, 0.555, 0.11, 0.03, 'z', P.blue2, { n: 14, capColor: P.blue });  // logo sur la façade
    addCyl(b, 0.74, -1.42, 0.35, 0.20, 1.10, 'y', P.ice, { n: 18, capColor: P.steel });    // tube réservoir
    addCyl(b, 0.74, -1.47, 0.35, 0.13, 0.86, 'y', P.blue2, { n: 16, capColor: P.blue });   // liquide
    for (const ry of [-1.97, -0.87]) addCyl(b, 0.74, ry, 0.35, 0.22, 0.05, 'y', P.steel, { n: 18 });
    addCyl(b, 0.74, -0.82, 0.35, 0.05, 0.10, 'y', P.steel, { n: 10 });   // bouchon de remplissage
    addCyl(b, 0.74, -2.05, 0.60, 0.05, 0.12, 'z', P.steel, { n: 10 });   // raccord de sortie de pompe
    // Radiateur sur le toit
    addBox(b, -0.25, 2.03, -0.40, 1.20, 0.28, 2.05, P.slate2);
    addBox(b, -0.25, 2.03, -1.48, 1.24, 0.32, 0.10, P.dark);
    addBox(b, -0.25, 2.03, 0.68, 1.24, 0.32, 0.10, P.dark);
    addBox(b, 0.37, 2.03, -0.40, 0.03, 0.08, 1.80, P.blue);
    for (let i = 0; i < 7; i++) decalX(b, 0.352, 2.03, -1.15 + i * 0.25, 0.24, 0.03, P.slate);
    for (const fz of [-0.95, 0.15]) {
        addFanDecal(b, -0.25, 1.89, fz, 0.42, 'y', -1, {
            square: true, depth: 0.12, frame: P.dark, cap: P.blue, blades: 9
        });
    }
    // Tubes : bloc CPU -> radiateur
    const tubeA = [[-0.86, 1.42, -1.33], [-0.86, 1.66, -1.30], [-0.58, 1.86, -1.22], [-0.25, 1.90, -1.15]];
    for (let i = 0; i < tubeA.length - 1; i++) addSeg(b, tubeA[i], tubeA[i + 1], 0.05, P.slate2, 8);
    // Tubes : bloc CPU -> bouchon du réservoir
    const tubeB = [[-0.86, 1.42, -1.57], [-0.86, 1.58, -1.62], [-0.30, 1.72, -0.55], [0.34, 1.10, 0.02], [0.68, -0.20, 0.28], [0.74, -0.77, 0.35]];
    for (let i = 0; i < tubeB.length - 1; i++) addSeg(b, tubeB[i], tubeB[i + 1], 0.05, P.slate2, 8);
    // Tubes : sortie de pompe -> radiateur du toit
    const tubeC = [[0.74, -2.05, 0.66], [0.66, -1.60, 0.86], [0.58, -0.50, 0.94], [0.38, 0.65, 0.86], [0.05, 1.72, 0.62], [-0.25, 1.90, 0.42]];
    for (let i = 0; i < tubeC.length - 1; i++) addSeg(b, tubeC[i], tubeC[i + 1], 0.05, P.slate2, 8);
    // Vis du bloc processeur et anneau décoratif
    for (const dy of [-0.22, 0.22]) for (const dz of [-0.22, 0.22]) {
        addCyl(b, -0.742, 1.05 + dy, -1.45 + dz, 0.026, 0.02, 'x', P.steel, { n: 8, capColor: P.slate2 });
    }
    addTube(b, -0.745, 1.05, -1.45, 0.16, 0.13, 0.02, 'x', P.blue2, { n: 24 });
    // Colliers des raccords du bloc processeur
    for (const fz of [-1.33, -1.57]) addCyl(b, -0.86, 1.44, fz, 0.06, 0.04, 'y', P.steel, { n: 10 });
    // Collier de maintien, bouchon et vanne de vidange du réservoir
    addTube(b, 0.74, -1.99, 0.35, 0.24, 0.20, 0.05, 'y', P.slate2, { n: 20 });
    addCyl(b, 0.74, -0.76, 0.35, 0.09, 0.03, 'y', P.steel, { n: 16, capColor: P.slate2 });
    addCyl(b, 0.74, -2.14, 0.58, 0.04, 0.10, 'z', P.steel, { n: 10, capColor: P.blue });
    addCyl(b, 0.74, -2.14, 0.64, 0.055, 0.03, 'z', P.blue2, { n: 12 });
    addTube(b, 0.74, -2.09, 0.572, 0.13, 0.11, 0.015, 'z', P.steel, { n: 20 });
    // Colliers des tubes côté radiateur et côté pompe
    addCyl(b, -0.25, 1.90, -1.15, 0.06, 0.06, 'y', P.steel, { n: 10 });
    addCyl(b, -0.25, 1.90, 0.42, 0.06, 0.06, 'y', P.steel, { n: 10 });
    addCyl(b, 0.74, -2.05, 0.64, 0.06, 0.05, 'z', P.steel, { n: 10 });
    addRadiatorDetails(b);
}
