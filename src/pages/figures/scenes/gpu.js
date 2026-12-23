/* Scene 3D "gpu" de la documentation HelPConfig.
   Echelle : 1 unite = 100 mm. Carte de reference : 300 mm de long (ecler), 120 mm de haut (equerre),
   50 mm d'epaisseur (2,5 slots), PCB 111 mm, connecteur PCIe x16 89 mm, ventilateurs de 90 mm. */
import { Builder, addBox, addTube, addCyl, addFan, addPlate, addLabel, decalZ, pinGridZ } from '../engine.js';
import { P, decalXN, decalZN } from '../palette.js';
import { sticker } from '../labels.js';

// Étiquette collée sur la pièce (texte simple, sans marque).
function drawBackplateSticker(ctx, W, H) {
    sticker(ctx, W, H, { title: 'CARTE GRAPHIQUE', big: '16 Go', rows: [['Mémoire', 'GDDR6'], ['Interface', 'PCIe x16'], ['Alimentation', '12V-2x6'], ['Taille', '300 mm, 2,5 slots']] });
}

function sceneGpu() {
    const b = new Builder();

    /* --- Backplate (plaque arriere, cote -z) --- */
    const order = ['back', 'core', 'fan', 'pcie', 'power', 'out', 'heat'];
    b.part('back', 'Backplate', "La plaque arrière protège le circuit imprimé et rigidifie la carte. La grille ajourée à droite laisse passer l'air traversant du ventilateur le plus éloigné de l'équerre.", [0.95, -0.30, -0.25]);
    addBox(b, 0, 0.0, -0.238, 2.92, 1.12, 0.012, P.slate);                 // plaque arriere (292 x 112 mm)
    addBox(b, 0, 0.565, -0.238, 2.92, 0.02, 0.018, P.slate2);              // liseré haut
    addBox(b, 0, -0.565, -0.238, 2.92, 0.02, 0.018, P.slate2);             // liseré bas
    // Grille d'air traversante (cote droit, loin de l'equerre) : fond sombre + ailettes claires
    decalZN(b, 0.99, -0.05, -0.2445, 0.74, 0.70, P.black);
    for (let i = 0; i < 8; i++) {
        decalZN(b, 0.99, 0.22 - i * 0.077, -0.245, 0.66, 0.030, P.slate2);
    }
    // Filet bleu et rappel decoratif
    decalZN(b, -0.35, 0.51, -0.2445, 1.70, 0.022, P.blue);
    decalZN(b, -1.20, 0.20, -0.2445, 0.28, 0.07, P.blue2);
    // Vis de fixation de la backplate
    for (const sx of [-1.36, -0.52, 0.52, 1.36]) for (const sy of [-0.50, 0.50]) {
        addCyl(b, sx, sy, -0.246, 0.028, 0.014, 'z', P.silver, { n: 10, capColor: P.slate2 });
    }
    // Renfort central (barre metallique)
    decalZN(b, 0.05, 0.0, -0.2445, 0.06, 0.96, P.slate2);
    // Étiquette réaliste collée sur la backplate (côté gauche, loin de la grille d'air)
    addLabel(b, {
        x: -0.68, y: -0.02, z: -0.2468, w: 1.12, h: 0.62, axis: 'z', dir: -1, px: 1400,
        draw: drawBackplateSticker
    });

    /* --- PCB, etage d'alimentation, GPU et memoire vidéo --- */
    b.part('core', 'GPU et VRAM', "Le processeur graphique et la mémoire vidéo (8, 12, 16 ou 32 Go) sont soudés sur le PCB, sous le dissipateur. La tranche laisse voir la puce, les modules VRAM, les bobines d'alimentation et les condensateurs.", [-0.62, 0.46, 0.04]);
    addBox(b, 0, 0.015, 0, 2.92, 1.11, 0.016, P.pcb);                       // PCB 292 x 111 mm
    // Pistes visibles sur la tranche haute
    decalZ(b, -0.90, 0.505, 0.0085, 1.40, 0.012, P.board2);
    decalZ(b, 0.85, 0.505, 0.0085, 0.90, 0.012, P.board2);
    decalZ(b, -1.30, 0.46, 0.0085, 0.02, 0.16, P.board2);
    decalZ(b, 1.30, 0.46, 0.0085, 0.02, 0.16, P.board2);
    // Trous de fixation du PCB
    for (const sx of [-1.40, 1.40]) for (const sy of [-0.48, 0.50]) {
        addCyl(b, sx, sy, 0.0085, 0.022, 0.006, 'z', P.silver, { n: 8, capColor: P.black });
    }
    // Empreinte du GPU : substrat, chape metallique et die
    addBox(b, -0.62, 0.06, 0.018, 0.40, 0.40, 0.020, P.board2);
    addBox(b, -0.62, 0.06, 0.031, 0.34, 0.34, 0.008, P.steel);
    addBox(b, -0.62, 0.06, 0.039, 0.22, 0.20, 0.010, P.sky);
    for (const sx of [-0.17, 0.17]) addBox(b, -0.62 + sx, 0.06, 0.031, 0.03, 0.30, 0.010, P.silver);
    for (const sy of [-0.17, 0.17]) addBox(b, -0.62, 0.06 + sy, 0.031, 0.30, 0.03, 0.010, P.silver);
    // Modules VRAM (8 puces de 13 x 11 mm autour du GPU)
    const vram = [[-0.88, 0.36], [-0.62, 0.36], [-0.36, 0.36], [-0.88, -0.24], [-0.62, -0.24], [-0.36, -0.24], [-0.22, 0.16], [-0.22, -0.04]];
    for (const [vx, vy] of vram) {
        addBox(b, vx, vy, 0.018, 0.13, 0.11, 0.020, P.chip);
        decalZ(b, vx, vy, 0.0285, 0.075, 0.032, P.light);
        decalZ(b, vx - 0.035, vy + 0.026, 0.0285, 0.022, 0.012, P.blue2);
    }
    // Bobines d'alimentation (VRM) cote gauche et en haut du PCB
    for (let i = 0; i < 6; i++) {
        const x = -1.34 + i * 0.09;
        addBox(b, x, 0.16, 0.042, 0.072, 0.105, 0.068, P.slate);
        decalZ(b, x, 0.16, 0.0765, 0.044, 0.07, P.silver);
        addBox(b, x, 0.02, 0.026, 0.060, 0.045, 0.036, P.chip);
    }
    for (let i = 0; i < 6; i++) {
        const x = 0.24 + i * 0.095;
        addBox(b, x, 0.30, 0.040, 0.072, 0.095, 0.064, P.slate);
        decalZ(b, x, 0.30, 0.0725, 0.044, 0.062, P.silver);
    }
    // Condensateurs solides
    for (let i = 0; i < 5; i++) {
        addCyl(b, -1.30 + i * 0.115, -0.30, 0.040, 0.042, 0.064, 'z', P.slate, { n: 10, capColor: P.steel });
    }
    for (let i = 0; i < 4; i++) {
        addCyl(b, 0.30 + i * 0.115, 0.44, 0.044, 0.038, 0.056, 'z', P.slate, { n: 10, capColor: P.steel });
    }
    // Puce BIOS, controleur et connecteur de ventilateur
    addBox(b, 0.68, 0.46, 0.026, 0.10, 0.07, 0.020, P.chip);
    decalZ(b, 0.68, 0.46, 0.0365, 0.055, 0.030, P.light);
    addBox(b, 0.88, 0.46, 0.024, 0.09, 0.09, 0.016, P.chip);
    pinGridZ(b, 0.88, 0.46, 0.0325, 4, 4, 0.018, 0.010, P.gold);
    addBox(b, 1.10, 0.47, 0.028, 0.14, 0.055, 0.024, P.light);
    pinGridZ(b, 1.10, 0.47, 0.0405, 5, 1, 0.022, 0.012, P.gold);
    // Petit composant de mesure et pistes libres
    addBox(b, -1.36, 0.46, 0.026, 0.08, 0.06, 0.020, P.chip);
    decalZ(b, -0.10, 0.50, 0.0085, 0.55, 0.010, P.board2);
    decalZ(b, 0.60, 0.40, 0.0085, 0.35, 0.010, P.board2);

    /* --- Shroud, dissipateur et ventilateurs (cote +z) --- */
    b.part('fan', 'Shroud et ventilateurs', "Les trois ventilateurs de 90 mm aspirent l'air à travers les ailettes du dissipateur en aluminium. Quatre caloducs en cuivre transportent la chaleur du GPU vers les ailettes. 2 ou 3 ventilateurs selon la longueur de la carte.", [-0.95, -0.11, 0.25]);
    b.layer('heat');
    b.part('heat', 'Dissipateur', "Quatre caloducs en cuivre prennent la chaleur du GPU et de la mémoire, puis des dizaines d'ailettes en aluminium la donnent à l'air des ventilateurs.", [0.55, 0.30, 0.12]);
    // Semelle et ailettes du dissipateur (derriere la coque)
    addBox(b, 0, -0.0525, 0.018, 2.78, 0.985, 0.016, P.slate);               // semelle
    for (let i = 0; i < 45; i++) {
        const x = -1.30 + i * 0.060;
        addBox(b, x, -0.0525, 0.112, 0.012, 0.985, 0.168, P.steel);          // ailette (hauteur 92 mm, profondeur 17 mm)
    }
    for (const pz of [0.05, 0.09, 0.13, 0.17]) {                            // quatre caloducs en cuivre
        addCyl(b, 0, 0.30, pz, 0.017, 2.66, 'x', P.gold2, { n: 10 });
        addCyl(b, -1.33, 0.30, pz, 0.017, 0.06, 'x', P.copper, { n: 10, capColor: P.copper2 });
        addCyl(b, 1.33, 0.30, pz, 0.017, 0.06, 'x', P.copper, { n: 10, capColor: P.copper2 });
    }
    b.layer(null);
    b.part('fan');
    // Coque avant (0,20 a 0,25 d'epaisseur) : panneau + rebords
    // Panneau percé de trois ouvertures : on voit les ailettes derrière les pales.
    addPlate(b, 0, -0.11, 0.230, 2.90, 1.00, 0.070, 'z', P.dark, {
        radius: 0.06, bevel: 0.014, segments: 28,
        holes: [-0.95, 0, 0.95].map(x => ({ x, y: 0, r: 0.452 }))
    });
    addBox(b, 0, 0.380, 0.225, 2.88, 0.030, 0.062, P.slate);               // levre haute
    addBox(b, 0, -0.600, 0.225, 2.88, 0.030, 0.062, P.slate);              // levre basse
    addBox(b, -1.460, -0.11, 0.223, 0.040, 1.010, 0.078, P.slate2);        // flanc gauche
    addBox(b, 1.460, -0.11, 0.223, 0.040, 1.010, 0.078, P.slate2);         // flanc droit
    // Filets decoratifs bleus sur la levre haute et la levre basse
    decalZ(b, -0.72, 0.380, 0.2565, 0.52, 0.016, P.blue);
    decalZ(b, 0.72, 0.380, 0.2565, 0.52, 0.016, P.blue);
    // Repère sérigraphié sur la lèvre basse de la coque (remplace le filet argent)
    addLabel(b, {
        x: 0, y: -0.600, z: 0.2565, w: 0.78, h: 0.026, axis: 'z', dir: 1, px: 1200, transparent: true,
        draw: (ctx, W, H) => {
            ctx.fillStyle = '#E2E8F0';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            ctx.font = `700 ${Math.round(H * 0.78)}px Arial, Helvetica, sans-serif`;
            ctx.fillText('PCIe x16  ·  12V-2x6  ·  2,5 SLOTS', W / 2, H * 0.54);
        }
    });
    b.layer('fans');
    // Trois ventilateurs de 90 mm (rayon 0,45) poses sur la face avant
    for (const fx of [-0.95, 0, 0.95]) {
        addFan(b, fx, -0.11, 0.232, 0.452, 'z', { bare: true, thick: 0.062, blades: 11, cap: P.blue });
        addTube(b, fx, -0.11, 0.264, 0.472, 0.452, 0.008, 'z', P.slate2);
        // Quatre vis de fixation par ventilateur (entraxe 82 mm)
        for (const sx of [-0.41, 0.41]) for (const sy of [-0.41, 0.41]) {
            addCyl(b, fx + sx, -0.11 + sy, 0.268, 0.022, 0.012, 'z', P.silver, { n: 8, capColor: P.dark });
        }
    }
    b.layer(null);
    // Petits losanges de marque entre les ventilateurs (sans texte invente)
    for (const fx of [-0.475, 0.475]) {
        addBox(b, fx, 0.27, 0.267, 0.085, 0.085, 0.008, P.slate2, { rz: Math.PI / 4 });
        decalZ(b, fx, 0.27, 0.2716, 0.045, 0.045, P.blue);
    }

    /* --- Connecteur PCIe x16 (89 mm, detrompeur au quart) --- */
    b.part('pcie', 'PCIe x16', "Le connecteur qui relie la carte à la carte mère : 16 lignes de données, une encoche de détrompeur et un ergot de verrouillage. Vérifie la longueur de la carte face au boîtier.", [-0.905, -0.60, 0.0]);
    addBox(b, -0.905, -0.5825, 0, 0.89, 0.085, 0.016, P.pcb);               // languette du PCB (89 x 8,5 mm)
    addBox(b, -1.29, -0.5825, 0, 0.12, 0.078, 0.019, P.gold);               // petits contacts cote equerre
    addBox(b, -0.825, -0.5825, 0, 0.73, 0.078, 0.019, P.gold);              // longs contacts (16 lignes)
    addBox(b, -1.21, -0.5825, 0, 0.04, 0.087, 0.020, P.black);              // encoche du detrompeur
    for (let i = 0; i < 8; i++) decalZ(b, -1.335 + i * 0.014, -0.5825, 0.0098, 0.006, 0.060, P.gold2);
    for (let i = 0; i < 30; i++) decalZ(b, -1.175 + i * 0.024, -0.5825, 0.0098, 0.010, 0.060, P.gold2);

    /* --- Connecteur d'alimentation 12V-2x6 (bord haut du PCB) --- */
    b.part('power', "Connecteur d'alimentation", "8 broches ou 12V-2x6 (16 broches : 12 pour la puissance, 4 pour la détection) selon la carte. Vérifie que l'alimentation fournit le bon connecteur et assez de watts pour le TDP.", [0.22, 0.62, 0.09]);
    addBox(b, 0.22, 0.620, 0.020, 0.24, 0.140, 0.120, P.dark);              // corps du connecteur (24 x 14 mm)
    addBox(b, 0.085, 0.620, 0.020, 0.022, 0.156, 0.132, P.slate2);          // paroi gauche
    addBox(b, 0.355, 0.620, 0.020, 0.022, 0.156, 0.132, P.slate2);          // paroi droite
    addBox(b, 0.22, 0.543, 0.020, 0.292, 0.022, 0.132, P.slate2);           // bord bas
    addBox(b, 0.22, 0.697, 0.020, 0.292, 0.022, 0.132, P.slate2);           // bord haut
    decalZ(b, 0.22, 0.620, 0.0805, 0.20, 0.108, P.black);                   // creux du connecteur
    pinGridZ(b, 0.22, 0.640, 0.0815, 6, 2, 0.030, 0.024, P.gold);           // 12 broches de puissance
    pinGridZ(b, 0.22, 0.578, 0.0815, 4, 1, 0.030, 0.020, P.light);          // 4 broches de detection
    decalZ(b, 0.22, 0.676, 0.0815, 0.10, 0.010, P.blue);
    // Repère « 12V-2x6 » gravé sur le dessus du connecteur d'alimentation
    addLabel(b, {
        x: 0.22, y: 0.7088, z: 0.02, w: 0.24, h: 0.085, axis: 'y', dir: 1, px: 512,
        draw: (ctx, W, H) => {
            ctx.fillStyle = '#1C2129';
            ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = '#E2E8F0';
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            ctx.font = `700 ${Math.round(H * 0.46)}px Arial, Helvetica, sans-serif`;
            ctx.fillText('12V-2×6', W / 2, H * 0.52);
        }
    });

    /* --- Equerre, vis et sorties vidéo --- */
    b.part('out', 'Sorties vidéo', "Trois DisplayPort et un HDMI à l'arrière, avec des fentes d'aération sur l'équerre. Vérifie les versions (HDMI 2.1, DisplayPort 2.1) selon ton écran.", [-1.55, 0.10, -0.04]);
    addBox(b, -1.510, 0.0, 0.0, 0.020, 1.20, 0.52, P.silver);               // equerre PCI (120 x 52 mm)
    addBox(b, -1.430, 0.605, 0.0, 0.160, 0.020, 0.120, P.silver);           // patte de vis repliee vers l'interieur
    addBox(b, -1.498, 0.590, 0.0, 0.026, 0.030, 0.120, P.slate2);           // pliage de la patte
    addCyl(b, -1.400, 0.605, 0.0, 0.032, 0.026, 'y', P.silver, { n: 12, capColor: P.dark }); // vis de l'equerre (axe vertical)
    // Ports : un HDMI en haut, trois DisplayPort en dessous (rangee verticale)
    const ports = [
        { y: 0.34, w: 0.15, h: 0.058, color: P.dark },                     // HDMI
        { y: 0.12, w: 0.165, h: 0.080, color: P.dark },                    // DisplayPort
        { y: -0.10, w: 0.165, h: 0.080, color: P.dark },                   // DisplayPort
        { y: -0.32, w: 0.165, h: 0.080, color: P.dark }                    // DisplayPort
    ];
    for (const port of ports) {
        addBox(b, -1.5235, port.y, -0.04, 0.013, port.h + 0.030, port.w + 0.030, P.slate2); // cadre metallique
        decalXN(b, -1.5305, port.y, -0.04, port.h, port.w, port.color);                       // ouverture sombre
        decalXN(b, -1.531, port.y, -0.04, port.h * 0.34, port.w * 0.78, P.blue2);             // languette interne
    }
    // Fentes d'aeration de l'equerre sous les ports
    for (const sy of [-0.455, -0.515]) {
        for (const sz of [-0.19, -0.12, -0.05, 0.02, 0.09]) {
            decalXN(b, -1.521, sy, sz, 0.034, 0.050, P.black);
        }
    }
    // Petites decoupes laterales de l'equerre
    for (const sy of [0.47, 0.50]) decalXN(b, -1.521, sy, 0.16, 0.018, 0.065, P.black);

    b.parts.sort((p, q) => order.indexOf(p.id) - order.indexOf(q.id)).forEach((p, i) => { p.num = i + 1; });

    // Air frais aspiré par l'avant, air chaud rejeté vers le haut (visible quand la carte travaille).
    b.part('fan');
    for (const fx of [-0.95, 0, 0.95]) {
        b.path([[fx + 0.18, -0.02, 0.95], [fx + 0.16, -0.02, 0.32]], P.blue, { when: 'on', min: 1.2, count: 3, speed: 0.42, tone: P.blue });
        b.path([[fx + 0.12, 0.42, 0.12], [fx + 0.12, 0.72, 0.13], [fx + 0.12, 1.0, 0.10]], P.red, { when: 'on', min: 1.2, count: 3, speed: 0.42, tone: P.red });
    }
    // Courant du connecteur 12V-2x6 vers les étages d'alimentation du GPU.
    b.part('power');
    b.path([[0.22, 0.98, 0.05], [0.22, 0.72, 0.05]], P.gold, { when: 'on', count: 2, speed: 0.6, tone: P.ledAmber });
    return { b };
}

export const meta = {
    build: () => sceneGpu(),
    aria: 'Carte graphique en 3D : trois ventilateurs de 90 mm, ailettes et caloducs en cuivre, GPU et VRAM, étage d\'alimentation, connecteur PCIe x16, connecteur 12V-2x6, sorties vidéo et backplate ajouré.',
    yaw: -0.52, pitch: 0.26, zoom: 1.32, autoRotate: false, speed: 0.14,
    pulse: 0.013,
    openView: [-0.95, 0.30],
    wide: 0.80,
    views: { core: [-0.75, 0.28], heat: [-0.80, 0.28], fan: [-0.80, 0.22], back: [2.5, 0.22], out: [1.75, 0.15] },
    actions: [{
        levels: [{ v: 0, label: '▶ Allumer la carte' }, { v: 1, label: '▶ Lancer un jeu', info: 'Carte au repos : les ventilateurs tournent doucement. Points orange : le courant arrive.' }, { v: 2.6, label: '■ Éteindre la carte', info: 'En jeu, les ventilateurs accélèrent. Points bleus : air frais. Rouges : air chaud. Orange : courant.' }],
        title: 'Repos, jeu ou arrêt : la vitesse des ventilateurs change'
    }],
    title: 'Anatomie d\'une carte graphique',
    layers: {
        order: ['back', 'core', 'out', 'heat', 'fan', 'fans'],
        map: { back: 'back', core: 'core', pcie: 'core', power: 'core', out: 'out', heat: 'heat', fan: 'fan' },
        solo: true,
        open: { back: [0, 0, -0.55], out: [-0.40, 0, 0], heat: [0, 0, 0.50], fan: [0, 0, 1.05], fans: [0, 0, 1.55] },
        reveal: {
            core: ['heat', 'fan', 'fans', 'back'], heat: ['heat', 'fan', 'fans'], fan: ['fans', 'fan'],
            pcie: [], power: [], out: ['out'], back: ['back']
        }
    },
    extra: '<div class="mini-rows"><p class="mini-title">Bien choisir sa carte graphique</p><p><b>Longueur :</b> mesure la place disponible dans le boîtier (souvent 240 à 340 mm).</p><p><b>Épaisseur :</b> 2 à 3 slots (40 à 60 mm) : vérifie l\'espace sous la carte et devant les autres cartes.</p><p><b>Alimentation :</b> 8 broches ou 12V-2x6 selon le modèle ; vérifie la puissance (TDP) et le connecteur.</p><p><b>Mémoire vidéo :</b> 8 Go suffisent en 1080p, 12 à 16 Go sont plus confortables en 1440p et 4K.</p></div>'
};
export default { meta };
