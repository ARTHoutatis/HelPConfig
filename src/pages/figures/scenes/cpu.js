/* Scene 3D "cpu" de la documentation HelPConfig.
   Dimensions de reference (1 unite = 37,7 mm) :
   - processeur AM5 / AM4 : substrat 40 x 40 mm, epaisseur du capot (IHS) ~ 8 mm ;
   - socket : boitier plastique ~ 49 x 49 mm, cadre metallique (ILM) ~ 59 x 59 mm ;
   - carte mere : fragment de PCB 3 x 3 unites avec fixations, VRM, 8 broches, 24 broches et M.2. */
import { Builder, addBox, addCyl, addTube, addSeg, decalZ, pinGridZ, addLabel } from '../engine.js';
import { P, decalX, decalXN } from '../palette.js';

// Texte centre sur un canvas d'etiquette (police systeme, gras, sans empattement).
function labelText(ctx, text, x, y, size, color, align = 'center', weight = 700) {
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.font = `${weight} ${Math.round(size)}px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(text, x, y);
}

// Code matriciel genere (carres pleins sur grille) dessine dans un canvas d'etiquette.
function drawMatrixCode(ctx, x, y, size, color) {
    const n = 9, cell = size / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const edge = i === 0 || j === 0;
        const on = edge || ((i * 3 + j * 5 + (i ^ j)) % 4 === 0) || (i === 1 && j === 1) || (i === 1 && j === 7) || (i === 7 && j === 1);
        if (on) ctx.fillRect(x + i * cell, y + j * cell, cell - 0.6, cell - 0.6);
    }
}

// Pastille ronde posee a plat sur une face tournee vers +z (repere, plot dore, goutte de pate).
function discZ(b, cx, cy, z, r, n, color) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]);
    }
    b.poly(pts, color, { decal: true });
}

// Petit composant soude (condensateur ou resistance CMS) pose sur la carte (face +z, base a z0).
function smd(b, x, y, z0, w, h, color) {
    addBox(b, x, y, z0 + 0.018, w, h, 0.036, color);
    decalZ(b, x, y, z0 + 0.0365, w * 0.62, h * 0.36, P.gold);
}

// Hauteurs de reference du montage assemble (en unites de scene, z vers le haut).
const BOARD_TOP = 0.05;          // face superieure du PCB
const SOCKET_TOP = 0.191;        // dessus des contacts du socket
const SUB_BOTTOM = 0.198;        // dessous du substrat du processeur
const SUB_THICK = 0.080;
const SUB_TOP = SUB_BOTTOM + SUB_THICK;   // 0.278
const PCB2_TOP = SUB_TOP + 0.008;         // 0.286 (couche de masque du substrat)
const DIE_TOP = PCB2_TOP + 0.055;         // 0.341 (chiplets)
const IHS_BOTTOM = DIE_TOP + 0.002;       // 0.343
const IHS_TOP = IHS_BOTTOM + 0.173;       // 0.516 (face usinee du capot)

function sceneCpu() {
    const b = new Builder();

    /* --- Fragment de carte mere avec socket --- */
    b.part('socket', 'Socket (carte mère)', "Le socket accueille le processeur : AM4, AM5, LGA1700 ou LGA1851. Il doit correspondre à la carte mère.", [-1.02, 0.82, 0.20]);
    addBox(b, 0, 0, 0.00, 3.0, 3.0, 0.10, P.board);                        // PCB (dessus a z = 0.05)
    addBox(b, 0, 1.51, 0, 3.04, 0.02, 0.10, P.pcb);                        // chants du PCB
    addBox(b, 0, -1.51, 0, 3.04, 0.02, 0.10, P.pcb);
    addBox(b, -1.51, 0, 0, 0.02, 3.0, 0.10, P.pcb);
    addBox(b, 1.51, 0, 0, 0.02, 3.0, 0.10, P.pcb);
    // Trous de fixation (vis de carte mere) avec bague metallique
    for (const sx of [-1.30, 1.30]) for (const sy of [-1.30, 1.30]) {
        decalZ(b, sx, sy, BOARD_TOP + 0.001, 0.17, 0.17, P.navy);
        decalZ(b, sx, sy, BOARD_TOP + 0.002, 0.13, 0.13, P.board2);
        addTube(b, sx, sy, BOARD_TOP + 0.010, 0.075, 0.050, 0.036, 'z', P.silver, { n: 18 });
        decalZ(b, sx, sy, BOARD_TOP + 0.0285, 0.10, 0.10, P.pcb);
    }
    // Pistes decoratives et lignes de serigraphie sur le PCB (jamais sur le socket)
    const trace = P.board2;
    for (const sx of [-1, 1]) {
        decalZ(b, sx * 0.55, 1.40, BOARD_TOP + 0.001, 0.52, 0.026, trace);
        decalZ(b, sx * 0.55, -1.42, BOARD_TOP + 0.001, 0.52, 0.026, trace);
        decalZ(b, sx * 1.20, 0.62, BOARD_TOP + 0.001, 0.026, 0.58, trace);
        decalZ(b, sx * 1.20, -0.62, BOARD_TOP + 0.001, 0.026, 0.58, trace);
        decalZ(b, sx * 1.20, 1.40, BOARD_TOP + 0.001, 0.42, 0.022, trace);
    }
    for (let i = 0; i < 5; i++) decalZ(b, -1.06 + i * 0.06, -1.22, BOARD_TOP + 0.001, 0.026, 0.34, trace);
    decalZ(b, 0.88, -1.14, BOARD_TOP + 0.001, 0.36, 0.028, trace);
    decalZ(b, 0.88, -1.24, BOARD_TOP + 0.001, 0.24, 0.018, P.steel);

    // Socket : boitier plastique (49 mm), cuvette, zone de contacts et matrice de plots dores
    addBox(b, 0, 0, BOARD_TOP + 0.0625, 1.30, 1.30, 0.125, P.dark);        // boitier (0.05 -> 0.175)
    addBox(b, 0, 0, 0.177, 1.22, 1.22, 0.012, P.slate);                    // rebord interieur
    addBox(b, 0, 0, 0.187, 1.12, 1.12, 0.008, P.slate2);                   // zone des contacts
    pinGridZ(b, 0, 0, SOCKET_TOP, 14, 14, 0.066, 0.038, P.gold);           // 196 plots dores
    // Detrompeur : deux encoches sur les cotes, reperes de coins et triangle du premier contact
    for (const sx of [-1, 1]) {
        addBox(b, sx * 0.576, 0, 0.186, 0.045, 0.16, 0.022, P.dark);
        addBox(b, sx * 0.576, 0, 0.160, 0.050, 0.18, 0.050, P.dark);
    }
    for (const sx of [-0.56, 0.56]) for (const sy of [-0.56, 0.56]) addBox(b, sx, sy, 0.186, 0.060, 0.060, 0.020, P.dark);
    b.poly([[-0.47, 0.47, 0.1915], [-0.33, 0.47, 0.1915], [-0.47, 0.33, 0.1915]], P.gold, { decal: true });
    // Marquages reels du socket : texte clair sur le rebord et repere « 1 » du premier contact
    addLabel(b, {
        x: -0.30, y: -0.578, z: 0.1844, w: 0.36, h: 0.036, axis: 'z', dir: 1, px: 512, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, 'SOCKET', W / 2, H / 2 + 1, H * 0.72, '#E2E8F0');
        }
    });
    addLabel(b, {
        x: 0.30, y: -0.578, z: 0.1844, w: 0.36, h: 0.036, axis: 'z', dir: 1, px: 512, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, 'AM5', W / 2, H / 2 + 1, H * 0.78, '#E2E8F0');
        }
    });
    addLabel(b, {
        x: -0.535, y: 0.535, z: 0.1920, w: 0.052, h: 0.052, axis: 'z', dir: 1, px: 128, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, '1', W / 2, H / 2 + 1, H * 0.82, '#F8FAFC');
        }
    });
    // Serigraphie de la carte mere : noms reels des connecteurs et de l'emplacement M.2
    addLabel(b, {
        x: -0.55, y: 0.965, z: BOARD_TOP + 0.0022, w: 0.50, h: 0.085, axis: 'z', dir: 1, px: 768, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, 'SOCKET AM5', W / 2, H / 2 + 2, H * 0.72, '#E2E8F0');
        }
    });
    addLabel(b, {
        x: 1.10, y: 1.215, z: BOARD_TOP + 0.0022, w: 0.26, h: 0.060, axis: 'z', dir: 1, px: 512, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, 'CPU_12V', W / 2, H / 2 + 2, H * 0.74, '#E2E8F0');
        }
    });
    addLabel(b, {
        x: 1.10, y: -0.98, z: BOARD_TOP + 0.0022, w: 0.34, h: 0.075, axis: 'z', dir: 1, px: 640, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, 'ATX_24P', W / 2, H / 2 + 2, H * 0.72, '#E2E8F0');
        }
    });
    addLabel(b, {
        x: 0.30, y: -1.30, z: BOARD_TOP + 0.0022, w: 0.30, h: 0.075, axis: 'z', dir: 1, px: 512, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, 'M.2_1', W / 2, H / 2 + 2, H * 0.72, '#E2E8F0');
        }
    });
    addLabel(b, {
        x: -0.15, y: -1.03, z: BOARD_TOP + 0.0022, w: 0.36, h: 0.075, axis: 'z', dir: 1, px: 640, transparent: true,
        draw(ctx, W, H) {
            labelText(ctx, 'CPU_FAN', W / 2, H / 2 + 2, H * 0.72, '#E2E8F0');
        }
    });

    // Cadre metallique de maintien (ILM ~ 59 mm), renforts de coins et vis
    for (const sy of [-0.74, 0.74]) addBox(b, 0, sy, 0.210, 1.58, 0.10, 0.070, P.silver);
    for (const sx of [-0.74, 0.74]) addBox(b, sx, 0, 0.210, 0.10, 1.38, 0.070, P.silver);
    for (const sx of [-0.74, 0.74]) for (const sy of [-0.74, 0.74]) {
        addBox(b, sx, sy, 0.2125, 0.15, 0.15, 0.075, P.steel);
        addCyl(b, sx, sy, 0.258, 0.042, 0.020, 'z', P.silver, { n: 14, capColor: P.light });
        decalZ(b, sx, sy, 0.2685, 0.046, 0.010, P.slate);
        decalZ(b, sx, sy, 0.2685, 0.010, 0.046, P.slate);
    }
    b.layer('lever');
    // Levier de verrouillage (cote droit) : tige, pivot, poignee et crochet
    addBox(b, 0.845, 0.00, 0.210, 0.055, 1.42, 0.055, P.steel);
    addCyl(b, 0.845, 0.68, 0.210, 0.066, 0.12, 'z', P.steel, { n: 14, capColor: P.silver });
    addBox(b, 0.925, 0.635, 0.200, 0.16, 0.070, 0.036, P.slate2);
    addBox(b, 0.925, 0.635, 0.2185, 0.10, 0.036, 0.010, P.light);
    addSeg(b, [0.845, 0.68, 0.210], [0.90, 0.635, 0.215], 0.022, P.silver, 8);
    addBox(b, 0.845, -0.68, 0.210, 0.095, 0.075, 0.055, P.steel);
    b.layer(null);
    for (const sy of [-0.34, 0.34]) addBox(b, 0.845, sy, 0.196, 0.095, 0.055, 0.050, P.slate2);

    // Petits composants soudes autour du socket (condensateurs CMS, resistances)
    for (const [sx, sy, sw, sh] of [
        [-1.25, 1.02, 0.10, 0.055], [-1.10, 1.02, 0.10, 0.055], [-0.95, 1.02, 0.10, 0.055],
        [-1.25, -1.02, 0.10, 0.055], [-1.10, -1.02, 0.10, 0.055], [-0.95, -1.02, 0.10, 0.055],
        [-1.30, 0.42, 0.055, 0.10], [-1.30, 0.12, 0.055, 0.10], [-1.30, -0.18, 0.055, 0.10],
        [1.18, 0.92, 0.10, 0.055], [1.34, 0.92, 0.10, 0.055], [1.28, -0.86, 0.10, 0.055],
        [-0.62, -1.02, 0.10, 0.055], [-0.47, -1.02, 0.10, 0.055], [0.62, -1.02, 0.10, 0.055],
        [0.47, -1.02, 0.10, 0.055], [-1.30, -0.52, 0.055, 0.10], [1.30, 0.52, 0.055, 0.10]
    ]) smd(b, sx, sy, BOARD_TOP, sw, sh, P.slate2);

    // Condensateurs solides (cylindres) ranges entre le socket et les bobines VRM
    for (const cx of [-1.12, -0.96, -0.80, 0.80, 0.96, 1.12]) {
        addCyl(b, cx, 1.13, BOARD_TOP + 0.065, 0.050, 0.130, 'z', P.slate, { n: 16, capColor: P.silver });
        decalZ(b, cx, 1.13, BOARD_TOP + 0.1305, 0.045, 0.010, P.slate2);
        decalZ(b, cx, 1.13, BOARD_TOP + 0.001, 0.115, 0.115, P.navy);
    }

    // Etage d'alimentation VRM : cinq bobines et connecteur 8 broches en haut du fragment
    for (let i = 0; i < 5; i++) {
        const cx = -0.66 + i * 0.33;
        addBox(b, cx, 1.34, BOARD_TOP + 0.070, 0.24, 0.22, 0.140, P.dark);
        addBox(b, cx, 1.34, BOARD_TOP + 0.141, 0.19, 0.17, 0.008, P.slate);
        decalZ(b, cx, 1.34, BOARD_TOP + 0.1455, 0.15, 0.13, P.gold2);
        decalZ(b, cx, 1.34, BOARD_TOP + 0.1460, 0.10, 0.08, P.gold);
    }
    addBox(b, 1.00, 1.34, BOARD_TOP + 0.070, 0.36, 0.18, 0.140, P.dark);   // connecteur d'alimentation CPU
    addBox(b, 1.00, 1.34, 0.204, 0.29, 0.115, 0.008, P.slate2);
    pinGridZ(b, 1.00, 1.34, 0.209, 4, 2, 0.075, 0.048, P.gold);
    addBox(b, 1.00, 1.418, BOARD_TOP + 0.108, 0.14, 0.030, 0.060, P.slate2);
    // Connecteur d'alimentation 24 broches sur le bord droit
    addBox(b, 1.36, -0.30, 0.125, 0.16, 0.86, 0.150, P.dark);
    addBox(b, 1.36, -0.30, 0.203, 0.10, 0.78, 0.008, P.slate2);
    pinGridZ(b, 1.36, -0.30, 0.208, 2, 10, 0.072, 0.038, P.gold);
    // Emplacement M.2 en bas du fragment
    addBox(b, -0.40, -1.30, 0.085, 0.90, 0.12, 0.070, P.dark);
    addBox(b, -0.40, -1.30, 0.1175, 0.80, 0.075, 0.008, P.slate);
    for (let i = 0; i < 8; i++) decalZ(b, -0.75 + i * 0.10, -1.30, 0.1225, 0.05, 0.055, P.gold);
    addBox(b, -0.40, -1.36, 0.075, 0.84, 0.022, 0.05, P.pcb2);

    /* --- Substrat du processeur (40 x 40 mm) --- */
    b.part('sub', 'Substrat et contacts', "Le circuit imprimé du processeur : des milliers de contacts dessous (pads ou broches) relient le CPU au socket, et de petits composants soudés l'entourent.", [0.46, -0.46, SUB_TOP]);
    const subZ = SUB_BOTTOM + SUB_THICK / 2;
    addBox(b, 0, 0, subZ, 1.06, 1.06, SUB_THICK, P.pcb);                   // substrat
    addBox(b, 0, 0, SUB_TOP + 0.004, 0.94, 0.94, 0.008, P.pcb2);           // masque superieur
    // Tranches du substrat : liseres dores (contacts lateraux)
    for (const sx of [-1, 1]) {
        addBox(b, sx * 0.532, 0, subZ, 0.006, 0.84, 0.036, P.gold);
        addBox(b, sx * 0.530, 0, subZ - 0.045, 0.008, 0.86, 0.030, P.pcb2);
    }
    for (const sy of [-1, 1]) {
        addBox(b, 0, sy * 0.532, subZ, 0.84, 0.006, 0.036, P.gold);
        addBox(b, 0, sy * 0.530, subZ - 0.045, 0.86, 0.008, 0.030, P.pcb2);
    }
    // Repere d'orientation (triangle dore) et plot de repere
    b.poly([[-0.43, 0.30, PCB2_TOP + 0.0005], [-0.28, 0.42, PCB2_TOP + 0.0005], [-0.28, 0.30, PCB2_TOP + 0.0005]], P.gold, { decal: true });
    discZ(b, 0.40, -0.40, PCB2_TOP + 0.0005, 0.030, 12, P.gold);
    // Cadre fin autour de la zone du die (sous-remplissage)
    for (const sy of [-0.33, 0.33]) decalZ(b, 0, sy, PCB2_TOP + 0.0005, 0.82, 0.012, P.slate2);
    for (const sx of [-0.41, 0.41]) decalZ(b, sx, 0, PCB2_TOP + 0.0005, 0.012, 0.65, P.slate2);
    // Composants CMS soudes autour du die (rangees haute, basse et colonnes laterales)
    for (let i = 0; i < 7; i++) {
        const cx = -0.36 + i * 0.12;
        for (const sy of [0.40, -0.40]) {
            addBox(b, cx, sy, PCB2_TOP + 0.014, 0.060, 0.035, 0.028, P.slate2);
            decalZ(b, cx, sy, PCB2_TOP + 0.0285, 0.040, 0.018, P.light);
        }
    }
    for (let i = 0; i < 5; i++) {
        const cy = -0.24 + i * 0.12;
        for (const sx of [-0.40, 0.40]) {
            addBox(b, sx, cy, PCB2_TOP + 0.014, 0.035, 0.060, 0.028, P.slate2);
            decalZ(b, sx, cy, PCB2_TOP + 0.0285, 0.018, 0.040, P.light);
        }
    }
    // Petits plots de test dores pres des coins
    for (const [tx, ty] of [[-0.44, -0.44], [0.44, 0.44], [-0.44, 0.44]]) discZ(b, tx, ty, PCB2_TOP + 0.0005, 0.022, 10, P.gold);

    /* --- Die : chiplets coeurs et cache, controleur d'E/S --- */
    b.part('die', 'Die : cœurs et cache', "Sous le capot : les chiplets de cœurs (calcul et cache L2/L3, jusqu'à 3D V-Cache) et le contrôleur d'E/S (mémoire, PCIe, graphique intégré).", [0.30, 0.0, DIE_TOP]);
    // Controleur d'E/S central (30 x 26 mm)
    addBox(b, 0.0, 0.0, PCB2_TOP + 0.0225, 0.30, 0.26, 0.045, P.blue2);
    decalZ(b, 0.0, 0.0, PCB2_TOP + 0.0455, 0.24, 0.20, P.ice);
    decalZ(b, 0.0, 0.0, PCB2_TOP + 0.0460, 0.10, 0.08, P.blue);
    for (const [mx, my] of [[-0.085, 0.07], [0.085, 0.07], [-0.085, -0.07], [0.085, -0.07]]) {
        decalZ(b, mx, my, PCB2_TOP + 0.0460, 0.05, 0.04, P.slate2);
    }
    // Deux chiplets de coeurs (gauche et droite), grille de coeurs et bandes de cache
    for (const side of [-1, 1]) {
        const cx = side * 0.27;
        addBox(b, cx, 0.0, PCB2_TOP + 0.0275, 0.20, 0.30, 0.055, P.blue);
        decalZ(b, cx, 0.0, PCB2_TOP + 0.0555, 0.16, 0.26, P.sky);
        for (let row = 0; row < 4; row++) {
            for (let col = 0; col < 2; col++) {
                decalZ(b, cx - 0.04 + col * 0.08, -0.075 + row * 0.05, PCB2_TOP + 0.0560, 0.045, 0.034, P.pale);
            }
        }
        decalZ(b, cx, 0.115, PCB2_TOP + 0.0560, 0.14, 0.022, P.pale);
        decalZ(b, cx, -0.115, PCB2_TOP + 0.0560, 0.14, 0.016, P.ice);
    }

    /* --- Capot IHS, centre sur le die --- */
    b.part('ihs', 'Capot (IHS)', "Le capot métallique protège la puce et répartit la chaleur vers le refroidisseur. Sa face supérieure reçoit la pâte thermique.", [0.34, -0.30, IHS_TOP]);
    addBox(b, 0, 0, IHS_BOTTOM + 0.0225, 1.00, 1.00, 0.045, P.silver);    // semelle du capot (0.343 -> 0.388)
    addBox(b, 0, 0, IHS_BOTTOM + 0.0900, 0.94, 0.94, 0.090, P.silver);     // plaque principale (0.388 -> 0.478)
    // Petites oreilles laterales du capot (style AM4), dans le gabarit 40 x 40 mm du processeur
    for (const sx of [-1, 1]) {
        addBox(b, sx * 0.50, 0, IHS_BOTTOM + 0.090, 0.060, 0.26, 0.080, P.silver);
        addBox(b, sx * 0.5305, 0, IHS_BOTTOM + 0.090, 0.005, 0.20, 0.030, P.steel);
    }
    addBox(b, 0, 0, IHS_BOTTOM + 0.1500, 0.82, 0.82, 0.030, P.light);      // plateau superieur (0.478 -> 0.508)
    addBox(b, 0, 0, IHS_TOP - 0.004, 0.78, 0.78, 0.008, P.silver);         // face usinee (0.508 -> 0.516)
    // Cadre grave et chanfreins des coins
    for (const sy of [-0.36, 0.36]) decalZ(b, 0, sy, IHS_TOP + 0.0005, 0.70, 0.011, P.steel);
    for (const sx of [-0.36, 0.36]) decalZ(b, sx, 0, IHS_TOP + 0.0005, 0.011, 0.70, P.steel);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        b.poly([[sx * 0.39, sy * 0.39, IHS_TOP + 0.0005], [sx * 0.39, sy * 0.33, IHS_TOP + 0.0005], [sx * 0.33, sy * 0.39, IHS_TOP + 0.0005]], P.slate2, { decal: true });
    }
    // Marquage laser realiste sur la face usinee du capot : texte grave dans les marges,
    // hors de la zone de pate thermique centrale (0.62 x 0.44) pour rester visible assemble.
    addLabel(b, {
        x: 0, y: 0, z: IHS_TOP + 0.0012, w: 0.76, h: 0.76, axis: 'z', dir: 1, px: 1024, transparent: true,
        draw(ctx, W, H) {
            // Bande du haut : identification du processeur et du socle
            labelText(ctx, 'CPU · SOCLE AM5', W / 2, H * 0.078, H * 0.064, 'rgba(51, 65, 85, 0.88)');
            labelText(ctx, '8 CŒURS · 16 THREADS', W / 2, H * 0.136, H * 0.037, 'rgba(51, 65, 85, 0.82)', 'center', 600);
            ctx.fillStyle = 'rgba(51, 65, 85, 0.55)';
            ctx.fillRect(W * 0.07, H * 0.165, W * 0.86, 4);
            // Bande du bas : code de lot et consigne d'ouverture, code matriciel a droite
            labelText(ctx, 'LOT HC-0000', W * 0.075, H * 0.915, H * 0.034, 'rgba(51, 65, 85, 0.86)', 'left', 600);
            labelText(ctx, 'NE PAS OUVRIR', W * 0.075, H * 0.960, H * 0.028, 'rgba(51, 65, 85, 0.80)', 'left', 500);
            ctx.fillStyle = 'rgba(51, 65, 85, 0.85)';
            drawMatrixCode(ctx, W * 0.855, H * 0.865, W * 0.105, 'rgba(51, 65, 85, 0.85)');
        }
    });
    b.poly([[-0.38, -0.36, IHS_TOP + 0.0005], [-0.38, -0.38, IHS_TOP + 0.0005], [-0.36, -0.36, IHS_TOP + 0.0005]], P.steel, { decal: true });
    b.poly([[-0.38, -0.36, IHS_TOP + 0.0005], [-0.32, -0.36, IHS_TOP + 0.0005], [-0.38, -0.30, IHS_TOP + 0.0005]], P.steel, { decal: true });
    // Petits trous d'event (coins du plateau, style capot AMD)
    for (const sx of [-0.365, 0.365]) for (const sy of [-0.365, 0.365]) discZ(b, sx, sy, IHS_TOP + 0.0005, 0.012, 8, P.slate2);

    /* --- Pate thermique : fine couche etalee sur le capot, sous le refroidisseur --- */
    b.part('paste', 'Pâte thermique', "Appliquée entre le processeur et le refroidisseur, elle comble les micro-espaces et améliore le transfert de chaleur. Une fine couche suffit : trop de pâte isole au lieu de refroidir.", [0.0, 0.0, IHS_TOP + 0.02]);
    addBox(b, 0, 0, IHS_TOP + 0.0035, 0.62, 0.44, 0.007, P.ice);          // couche etalee
    addBox(b, 0, 0, IHS_TOP + 0.0095, 0.56, 0.38, 0.005, P.pale);          // coeur de la couche
    addCyl(b, 0, 0, IHS_TOP + 0.0140, 0.075, 0.010, 'z', P.sky, { n: 20, capColor: P.pale });   // goutte centrale
    for (const [dx, dy] of [[0.23, 0.14], [-0.23, 0.14], [0.23, -0.14], [-0.23, -0.14]]) {
        addCyl(b, dx, dy, IHS_TOP + 0.0135, 0.036, 0.008, 'z', P.ice, { n: 12, capColor: P.pale });
    }
    for (const [dx, dy] of [[0.0, 0.20], [0.0, -0.20], [0.27, 0.0], [-0.27, 0.0]]) {
        addCyl(b, dx, dy, IHS_TOP + 0.0130, 0.026, 0.006, 'z', P.ice, { n: 10, capColor: P.pale });
    }
    return { b };
}

// Le processeur (substrat, puces et capot) se déplace d'un seul bloc.
const CPU_MOVE = [[1.1, 0, 0, 0], [2.3, 0, 0, 1.5], [3.6, 0, 0, 1.5], [5.0, 0, 0, 0]];

export const meta = {
        build: () => sceneCpu(),         aria: 'Anatomie d\'un processeur en 3D : socket, substrat et composants soudes, chiplets (coeurs et cache), capot IHS et pate thermique.',
        yaw: -0.68, pitch: 0.38, zoom: 1.02, autoRotate: false, speed: 0.13,
        actions: [{
            label: 'Installer le processeur', title: 'Voir la pose du processeur, étape par étape',
            seq: {
                dur: 9.4, cam: [1.1, 0],
                tracks: {
                    lever: [[0.1, 0, 0, 0, 0], [1.1, 0, 0, 0, -1.9], [5.2, 0, 0, 0, -1.9], [6.4, 0, 0, 0, 0]],
                    sub: CPU_MOVE, die: CPU_MOVE, ihs: CPU_MOVE,
                    paste: [[0, 0, 0, 0], [0.9, 0, 0, 2.1], [6.8, 0, 0, 2.1], [8.0, 0, 0, 0]]
                },
                say: [
                    [0, '1. Lève le levier du socket.'],
                    [1.6, '2. Aligne le triangle doré du processeur avec celui du socket.'],
                    [3.6, '3. Pose le processeur à plat, sans appuyer.'],
                    [5.2, '4. Rabats le levier pour le bloquer.'],
                    [6.6, '5. Mets un peu de pâte thermique avant le refroidisseur.']
                ]
            }
        }],
        title: 'Anatomie d\'un processeur',
        layers: {
            // Ordre physique du bas vers le haut : socket, substrat, die, capot, pate thermique (sous le refroidisseur).
            order: ['socket', 'sub', 'die', 'ihs', 'paste'],
            closed: {},
            movers: { lever: { pivot: [0.845, 0.68, 0.21], axis: [1, 0, 0] } },
            open: { sub: [0, 0, 0.28], die: [0, 0, 0.68], ihs: [0, 0, 1.12], paste: [0, 0, 1.54] }
        },
        extra: '<div class="mini-rows"><p class="mini-title">Selon l\'usage</p><p><b>Gaming :</b> cache et cœurs rapides (Ryzen 5/7 X3D, Core i5/i7).</p><p><b>Création, 3D :</b> plus de cœurs utiles (Ryzen 7/9, Core i7/i9).</p><p><b>Bureautique :</b> un modèle récent d\'entrée de gamme suffit.</p></div>'
    };
export default { meta };
