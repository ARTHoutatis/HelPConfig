/* Scene 3D "ssd" de la documentation HelPConfig.
   Deux formats : SSD M.2 2280 NVMe (par défaut) et SSD 2,5 pouces SATA.
   Chaque primitive est rattachée à sa pièce pour que le clic, la surbrillance
   et les pastilles numérotées fonctionnent sur chaque zone.
   Dimensions réelles respectées : M.2 2280 = 22 × 80 mm (1 unité = 25 mm),
   SSD 2,5 pouces = 69,85 × 100 × 7 mm (1 unité ≈ 26,9 mm). */
import { Builder, addBox, addCyl, addTube, decalZ, addLabel } from '../engine.js';
import { P, decalX, decalXN, decalY, decalDiscY } from '../palette.js';
import { sticker } from '../labels.js';

// Étiquette collée sur la pièce (texte simple, sans marque).
function drawM2Label(ctx, W, H) {
    sticker(ctx, W, H, { title: 'SSD NVMe M.2', big: '1 To', rows: [['Interface', 'PCIe 4.0 x4'], ['Format', '2280 (22 × 80 mm)'], ['Tension', '3,3 V']] });
}

// Étiquette collée sur la pièce (texte simple, sans marque).
function drawSataLabel(ctx, W, H) {
    sticker(ctx, W, H, { title: 'SSD 2,5 POUCES', big: '1 To', rows: [['Interface', 'SATA III'], ['Débit max', '6 Gb/s'], ['Format', '100 × 70 × 7 mm'], ['Tension', '5 V']] });
}

/* ============================================================
   Format M.2 2280 (22 × 80 mm) : PCB, NAND, contrôleur, DRAM,
   régulateurs, connecteur clé M, vis, pad et dissipateur.
   Repère : PCB de 0,88 × 3,20 unités (22 × 80 mm), épaisseur 1 mm,
   face supérieure à y = 0,02. Connecteur en z = +1,60, vis en z = -1,52.
   ============================================================ */
function sceneM2() {
    const b = new Builder();
    const TOP = 0.02;                      // face supérieure du PCB

    b.part('pcb', 'PCB et condensateurs', "Le circuit imprimé relie les composants. Les petits condensateurs lissent l'alimentation du contrôleur et des puces NAND.", [-0.30, 0.10, -1.10]);
    addBox(b, 0, 0, 0, 0.88, 0.04, 3.20, P.pcb);                           // PCB 22 × 80 mm (1 mm d'épaisseur)
    decalY(b, -0.33, TOP + 0.0006, 0.15, 0.022, 2.00, P.board2);           // pistes de cuivre sous vernis
    decalY(b, 0.35, TOP + 0.0006, 0.15, 0.022, 2.00, P.board2);
    decalY(b, -0.28, TOP + 0.0006, 0.15, 0.016, 1.80, P.board2);
    decalY(b, 0.30, TOP + 0.0006, 0.15, 0.016, 1.80, P.board2);
    for (let i = 0; i < 4; i++) {                                          // condensateurs céramiques près du connecteur
        addBox(b, -0.32, TOP + 0.03, -1.06 - i * 0.10, 0.13, 0.06, 0.055, P.gold2);
        decalY(b, -0.32, TOP + 0.0606, -1.06 - i * 0.10, 0.09, 0.02, P.pale);
    }
    for (const [sx, sz, sw, sd] of [[-0.40, 1.36, 0.06, 0.10], [0.40, 1.36, 0.06, 0.10], [-0.40, -1.36, 0.06, 0.10], [0.40, -1.36, 0.06, 0.10], [-0.40, 0.92, 0.06, 0.10], [0.40, 0.92, 0.06, 0.10], [-0.40, -0.90, 0.06, 0.10], [0.40, -0.90, 0.06, 0.10]]) {
        addBox(b, sx, TOP + 0.0175, sz, sw, 0.035, sd, P.slate2);          // petits composants de bord, posés sur le PCB
        decalY(b, sx, TOP + 0.0356, sz, sw * 0.55, sd * 0.45, P.steel);
    }
    for (const [tx, tz] of [[-0.36, 1.46], [0.36, 1.46], [-0.36, 0.86], [0.36, 0.86], [-0.36, -0.10], [0.36, -0.10]]) {
        decalDiscY(b, tx, TOP + 0.0006, tz, 0.032, 10, P.gold);            // points de test dorés
    }
    // Pastille de fixation et entretoise : trou traversant doré, entretoise sous le PCB
    addTube(b, 0, 0, -1.52, 0.075, 0.040, 0.044, 'y', P.gold, { n: 18 });
    decalDiscY(b, 0, 0.0225, -1.52, 0.040, 12, P.navy);
    addCyl(b, 0, -0.0475, -1.52, 0.062, 0.055, 'y', P.gold2, { n: 14 });

    b.part('screw', 'Vis de fixation M.2', "Une seule petite vis maintient le SSD au format M.2 sur son entretoise. Elle se visse au bout de la carte, côté opposé au connecteur.", [0.0, 0.08, -1.52]);
    addCyl(b, 0, 0.036, -1.52, 0.060, 0.028, 'y', P.steel, { n: 16, capColor: P.silver });
    decalY(b, 0, 0.0505, -1.52, 0.075, 0.014, P.slate);                    // croix de tournevis
    decalY(b, 0, 0.0505, -1.52, 0.014, 0.075, P.slate);
    decalDiscY(b, 0, 0.0506, -1.52, 0.016, 10, P.dark);

    b.part('nand', 'Puces NAND (stockage)', "Ce sont les puces qui stockent réellement les données. Leur type (TLC, QLC) influence la vitesse et la durée de vie.", [0.0, 0.12, 0.48]);
    for (const cz of [1.14, 0.44]) {
        addBox(b, 0, TOP + 0.035, cz, 0.52, 0.07, 0.68, P.chip);           // boîtier 13 × 17 mm posé sur le PCB
        decalY(b, 0.02, TOP + 0.0706, cz + 0.14, 0.32, 0.11, P.light);
        decalY(b, -0.05, TOP + 0.0706, cz - 0.02, 0.22, 0.035, P.slate2);
        decalY(b, -0.10, TOP + 0.0706, cz - 0.11, 0.13, 0.028, P.blue2);
        decalY(b, -0.23, TOP + 0.0706, cz, 0.022, 0.022, P.slate2);
        decalDiscY(b, -0.20, TOP + 0.0710, cz - 0.25, 0.026, 10, P.light); // repère de broche 1
        decalY(b, 0.02, TOP + 0.0710, cz - 0.24, 0.24, 0.018, P.slate);
    }

    b.part('ctrl', 'Contrôleur NVMe', "Le cerveau du SSD : il gère le protocole NVMe, l'usure des cellules et la vitesse. C'est lui qui limite souvent les performances.", [0.0, 0.10, -0.26]);
    addBox(b, 0, TOP + 0.03, -0.26, 0.44, 0.06, 0.44, P.slate2);           // boîtier 11 × 11 mm
    decalY(b, 0, TOP + 0.0606, -0.26, 0.28, 0.26, P.blue);
    decalY(b, 0, TOP + 0.0610, -0.26, 0.17, 0.07, P.pale);
    decalY(b, 0, TOP + 0.0610, -0.35, 0.21, 0.026, P.sky);
    decalY(b, 0, TOP + 0.0610, -0.16, 0.19, 0.018, P.slate2);
    decalDiscY(b, -0.16, TOP + 0.0612, -0.42, 0.024, 10, P.pale);          // repère de broche 1

    b.part('dram', 'Cache DRAM', "Un petit cache mémoire qui accélère l'accès à la table d'allocation. Les SSD sans DRAM empruntent un peu de RAM au PC (HMB).", [0.0, 0.09, -0.72]);
    addBox(b, 0, TOP + 0.025, -0.72, 0.30, 0.05, 0.40, P.dark);            // boîtier 7,5 × 10 mm
    decalY(b, 0, TOP + 0.0506, -0.68, 0.18, 0.09, P.light);
    decalY(b, 0, TOP + 0.0506, -0.78, 0.13, 0.03, P.slate2);
    decalDiscY(b, -0.10, TOP + 0.0510, -0.86, 0.020, 10, P.light);

    b.part('pwr', 'Régulateurs et condensateurs', "Le régulateur (PMIC) et les condensateurs fournissent des tensions stables au contrôleur et aux puces NAND.", [0.32, 0.08, -0.12]);
    addBox(b, 0.32, TOP + 0.02, -0.10, 0.16, 0.04, 0.24, P.chip);          // PMIC
    decalY(b, 0.32, TOP + 0.0406, -0.10, 0.09, 0.12, P.gold);
    addBox(b, 0.32, TOP + 0.025, -0.36, 0.14, 0.05, 0.14, P.slate2);       // petite bobine d'alimentation
    decalY(b, 0.32, TOP + 0.0506, -0.36, 0.08, 0.08, P.steel);
    for (const cz of [-0.12, -0.30, -0.48]) {                              // condensateurs tantale
        addCyl(b, -0.34, TOP + 0.035, cz, 0.045, 0.07, 'y', P.slate, { n: 10, capColor: P.steel });
    }
    for (const [sx, sz] of [[0.34, 0.10], [0.34, 0.22], [-0.32, -0.72], [-0.34, 0.10]]) {
        addBox(b, sx, TOP + 0.015, sz, 0.06, 0.03, 0.09, P.slate2);
        decalY(b, sx, TOP + 0.0306, sz, 0.035, 0.045, P.gold);
    }

    b.part('conn', 'Connecteur M.2 clé M', "Les doigts dorés s'enfichent dans le slot M.2. L'encoche (clé M) garantit le bon sens de montage.", [-0.12, 0.07, 1.54]);
    // Doigts dorés à fleur du PCB (même épaisseur), de part et d'autre de l'encoche clé M
    addBox(b, -0.18, TOP + 0.002, 1.52, 0.48, 0.004, 0.16, P.gold);
    addBox(b, 0.27, TOP + 0.002, 1.52, 0.30, 0.004, 0.16, P.gold);
    for (let i = 0; i < 15; i++) decalY(b, -0.40 + i * 0.030, TOP + 0.0046, 1.52, 0.012, 0.13, P.gold2);
    for (let i = 0; i < 9; i++) decalY(b, 0.15 + i * 0.030, TOP + 0.0046, 1.52, 0.012, 0.13, P.gold2);
    decalY(b, 0.09, TOP + 0.0006, 1.52, 0.06, 0.16, P.pcb2);               // encoche de la clé M (substrat nu)
    decalY(b, 0, TOP + 0.0006, 1.44, 0.84, 0.03, P.board2);                // liseré avant les doigts

    b.part('pad', 'Pad thermique', "Une bande souple conduit la chaleur des puces vers le dissipateur en aluminium. Sans elle, le SSD chauffe et ralentit (throttling).", [0.0, 0.13, 0.30]);
    addBox(b, 0, 0.104, 0.28, 0.62, 0.028, 2.40, P.ice);                   // posé sur les puces (y = 0,09 à 0,118)
    decalY(b, 0, 0.1182, 0.28, 0.54, 2.30, P.pale);
    decalY(b, 0, 0.1183, 0.28, 0.46, 0.035, P.sky);
    for (const cz of [-0.60, 0.28, 1.20]) decalY(b, 0, 0.1183, cz, 0.52, 0.025, P.sky);

    b.part('heat', 'Dissipateur (optionnel)', "Un dissipateur en aluminium colle au SSD pour limiter la baisse de débit (throttling). Sur les cartes mères récentes, il est souvent intégré.", [0.0, 0.58, 0.86]);
    // Position haute (éclatée) : la couche « heat » le redescend sur le pad (décalage -0,422 en y).
    addBox(b, 0, 0.56, 0.28, 0.68, 0.04, 2.44, P.dark);                    // semelle aluminium 17 × 61 mm
    for (const fx of [-0.24, -0.12, 0, 0.12, 0.24]) {                      // ailettes parallèles
        addBox(b, fx, 0.593, 0.28, 0.045, 0.026, 2.30, P.slate2);
    }
    // Plaque de dessus du dissipateur (couvre les ailettes) et étiquette réaliste collée dessus :
    // le texte reste lisible, posé à plat le long du SSD (c'est la pièce « heat » qui porte l'étiquette).
    addBox(b, 0, 0.612, 0.28, 0.66, 0.012, 2.40, P.dark);                  // plaque : y 0,606..0,618
    addLabel(b, {
        x: 0, y: 0.6188, z: 0.28, w: 2.26, h: 0.60, axis: 'y', dir: 1, rot: Math.PI / 2,
        px: 1280, draw: drawM2Label
    });
    addBox(b, 0, 0.56, 1.495, 0.72, 0.05, 0.05, P.blue);                   // embouts avant et arrière
    addBox(b, 0, 0.56, -0.935, 0.72, 0.05, 0.05, P.blue);
    decalZ(b, 0, 0.56, 1.521, 0.44, 0.024, P.pale);                        // repère sur la tranche avant
    decalZ(b, 0, 0.56, 1.522, 0.24, 0.014, P.blue);
    decalZ(b, 0, 0.56, -0.961, 0.40, 0.022, P.slate2);
    // Copie d'un fichier : connecteur, contrôleur, cache, puis puces de stockage.
    b.part('conn');
    b.path([[0.30, 0.16, 1.62], [0.36, 0.16, 0.04], [0.10, 0.16, -0.26]], P.blue, { when: 'seq', from: 1.6, to: 8.6, count: 6, speed: 0.55, tone: P.blue2 });
    b.part('dram');
    b.path([[0, 0.16, -0.26], [0, 0.21, -0.49], [0, 0.16, -0.72]], P.blue, { when: 'seq', from: 3.6, to: 8.6, count: 2, speed: 0.9, tone: P.ledAmber });
    b.part('nand');
    b.path([[-0.08, 0.16, -0.26], [-0.12, 0.22, 0.09], [-0.12, 0.16, 0.44], [-0.12, 0.16, 1.14]], P.blue, { when: 'seq', from: 5.4, to: 10.0, count: 6, speed: 0.5, tone: P.ok2 });
    return { b };
}

/* ============================================================
   Format 2,5 pouces SATA (69,85 × 100 × 7 mm) : boîtier aluminium,
   PCB, contrôleur, NAND, DRAM, connecteur SATA et capot étiqueté.
   Le capot est modélisé en position haute : la couche « heat » le
   redescend à la position fermée, puis le soulève quand on choisit
   une pièce interne ou « Éclater ».
   Repère : largeur 2,60 unités (69,85 mm), longueur 3,72 (100 mm).
   ============================================================ */
function sceneSata() {
    const b = new Builder();

    b.part('shell', 'Boîtier en aluminium', "Le boîtier protège le circuit imprimé et sert de radiateur. Les trous sur les côtés permettent de le visser dans un emplacement 2,5 pouces.", [1.30, 0.14, -1.20]);
    addBox(b, 0, 0.02, 0, 2.60, 0.04, 3.72, P.slate);                      // fond 69,85 × 100 mm
    addBox(b, -1.28, 0.13, 0, 0.04, 0.22, 3.72, P.slate);                  // paroi gauche
    addBox(b, 1.28, 0.13, 0, 0.04, 0.22, 3.72, P.slate);                   // paroi droite
    addBox(b, 0, 0.13, -1.84, 2.52, 0.22, 0.04, P.slate);                  // paroi arrière, entre les parois latérales
    addBox(b, -1.055, 0.13, 1.84, 0.41, 0.22, 0.04, P.slate);              // paroi avant, de part et d'autre du connecteur
    addBox(b, 1.055, 0.13, 1.84, 0.41, 0.22, 0.04, P.slate);
    addBox(b, 0, 0.235, 1.84, 1.70, 0.03, 0.04, P.slate2);                 // haut de la découpe du connecteur
    for (const cz of [-1.24, 0, 1.24]) {                                   // trous de fixation latéraux
        decalX(b, 1.3005, 0.13, cz, 0.085, 0.085, P.navy);
        decalXN(b, -1.3005, 0.13, cz, 0.085, 0.085, P.navy);
    }
    addBox(b, 0, 0.043, 0, 2.40, 0.006, 3.52, P.slate2);                   // renfort intérieur

    b.part('pcb', 'PCB et condensateurs', "Le circuit imprimé relie le contrôleur, les puces NAND et le connecteur SATA. Les condensateurs filtrent l'alimentation.", [-0.72, 0.12, 0.10]);
    addBox(b, 0, 0.10, 0, 2.20, 0.035, 3.15, P.pcb);                       // PCB 2,20 × 3,15 unités
    decalY(b, -0.86, 0.1185, 0.10, 0.025, 2.80, P.board2);
    decalY(b, 0.86, 0.1185, 0.10, 0.025, 2.80, P.board2);
    decalY(b, 0, 0.1185, -1.36, 1.80, 0.025, P.board2);
    for (const [hx, hz] of [[-0.95, -1.40], [0.95, -1.40], [-0.95, 1.40], [0.95, 1.40]]) {
        decalDiscY(b, hx, 0.1185, hz, 0.065, 12, P.navy);                  // trous de fixation du PCB
        decalDiscY(b, hx, 0.1190, hz, 0.030, 10, P.gold);
    }
    for (const [sx, sz, sw, sd] of [[-0.92, -0.20, 0.09, 0.14], [-0.92, -0.42, 0.09, 0.14], [-0.92, 0.62, 0.09, 0.14], [0.92, 0.62, 0.09, 0.14], [0.92, 0.84, 0.09, 0.14], [-0.92, 1.05, 0.09, 0.14]]) {
        addBox(b, sx, 0.135, sz, sw, 0.035, sd, P.slate2);                 // posés sur le PCB (y = 0,1175)
        decalY(b, sx, 0.1535, sz, sw * 0.55, sd * 0.45, P.steel);
    }
    for (const [tx, tz] of [[-0.90, 0.10], [0.90, 0.10], [-0.90, 0.36], [0.90, 0.36], [-0.90, -0.90], [0.90, -0.90]]) {
        decalDiscY(b, tx, 0.1185, tz, 0.04, 10, P.gold);
    }

    b.part('nand', 'Puces NAND (stockage)', "Les puces NAND stockent les données. Sur un SSD 2,5 pouces, elles sont réparties sur le PCB, sous le capot.", [0.0, 0.18, 0.60]);
    for (const cz of [0.28, 0.98]) {
        addBox(b, 0, 0.1455, cz, 0.80, 0.06, 0.62, P.chip);                // posées sur le PCB (y = 0,1155 à 0,1755)
        decalY(b, 0.04, 0.1760, cz + 0.12, 0.48, 0.12, P.light);
        decalY(b, -0.05, 0.1760, cz - 0.04, 0.34, 0.04, P.slate2);
        decalY(b, -0.12, 0.1760, cz - 0.13, 0.20, 0.03, P.blue2);
        decalY(b, 0.04, 0.1765, cz - 0.21, 0.36, 0.02, P.slate);
        decalDiscY(b, -0.32, 0.1765, cz - 0.24, 0.032, 10, P.light);       // repère de broche 1
    }

    b.part('ctrl', 'Contrôleur SATA', "Le contrôleur gère les échanges avec la carte mère (SATA III, jusqu'à 6 Gb/s) et la répartition des données sur les puces NAND.", [0.0, 0.17, -0.55]);
    addBox(b, 0, 0.1425, -0.55, 0.55, 0.05, 0.55, P.slate2);               // posé sur le PCB (y = 0,1175 à 0,1675)
    decalY(b, 0, 0.1680, -0.55, 0.36, 0.32, P.blue);
    decalY(b, 0, 0.1685, -0.55, 0.22, 0.09, P.pale);
    decalY(b, 0, 0.1685, -0.66, 0.26, 0.03, P.sky);
    decalY(b, 0, 0.1685, -0.44, 0.24, 0.022, P.slate2);
    decalDiscY(b, -0.21, 0.1685, -0.75, 0.03, 10, P.pale);

    b.part('dram', 'Cache DRAM', "Le cache DRAM accélère la table d'allocation. Les SSD sans DRAM empruntent un peu de RAM au PC (HMB).", [0.0, 0.16, -1.05]);
    addBox(b, 0, 0.140, -1.05, 0.32, 0.045, 0.40, P.dark);                 // posé sur le PCB (y = 0,1175 à 0,1625)
    decalY(b, 0, 0.1630, -1.01, 0.20, 0.09, P.light);
    decalY(b, 0, 0.1630, -1.12, 0.14, 0.035, P.slate2);
    decalDiscY(b, -0.12, 0.1635, -1.20, 0.026, 10, P.light);

    b.part('pwr', 'Régulateurs et condensateurs', "Le régulateur et les condensateurs fournissent des tensions stables au contrôleur et aux puces NAND.", [0.72, 0.16, -0.55]);
    addBox(b, 0.72, 0.138, -0.55, 0.22, 0.04, 0.30, P.chip);               // posé sur le PCB (y = 0,118 à 0,158)
    decalY(b, 0.72, 0.1585, -0.55, 0.14, 0.16, P.gold);
    for (const cz of [-0.55, -0.85, -1.15]) {                              // condensateurs tantale
        addCyl(b, -0.72, 0.155, cz, 0.05, 0.075, 'y', P.slate, { n: 10, capColor: P.steel });
    }
    for (const [sx, sz] of [[0.72, -0.20], [0.72, -0.90], [0.55, -0.55], [0.72, 0.05]]) {
        addBox(b, sx, 0.133, sz, 0.07, 0.03, 0.10, P.slate2);
        decalY(b, sx, 0.1485, sz, 0.04, 0.05, P.gold);
    }

    b.part('conn', 'Connecteur SATA (données + alimentation)', "Deux blocs côte à côte : 7 broches pour les données et 15 broches pour l'alimentation. Leur forme en L empêche un mauvais branchement.", [0.0, 0.18, 1.68]);
    addBox(b, -0.55, 0.17, 1.66, 0.55, 0.14, 0.28, P.black);               // bloc données (7 broches)
    addBox(b, 0.35, 0.17, 1.66, 0.95, 0.14, 0.28, P.black);                // bloc alimentation (15 broches)
    for (let i = 0; i < 7; i++) {
        decalY(b, -0.77 + i * 0.073, 0.2405, 1.66, 0.036, 0.18, P.gold);   // dessus des broches de données
        decalZ(b, -0.77 + i * 0.073, 0.17, 1.8015, 0.036, 0.10, P.gold);   // face avant
    }
    for (let i = 0; i < 15; i++) {
        decalY(b, -0.05 + i * 0.057, 0.2405, 1.66, 0.028, 0.18, P.gold);   // dessus des broches d'alimentation
        decalZ(b, -0.05 + i * 0.057, 0.17, 1.8015, 0.028, 0.10, P.gold);
    }
    decalY(b, -0.55, 0.2410, 1.56, 0.10, 0.05, P.slate2);                  // détrompeur en L
    decalY(b, 0.35, 0.2410, 1.56, 0.14, 0.05, P.slate2);
    decalY(b, -0.55, 0.2410, 1.76, 0.42, 0.025, P.slate);
    decalY(b, 0.35, 0.2410, 1.76, 0.78, 0.025, P.slate);

    b.part('cover', 'Capot et vis', "Le capot en aluminium ferme le boîtier. Quatre petites vis le maintiennent ; il se démonte pour accéder au PCB.", [0.0, 0.70, -1.50]);
    addBox(b, 0, 0.695, 0, 2.60, 0.035, 3.72, P.silver);                   // capot (position haute, abaissé par la couche)
    addBox(b, 0, 0.678, 1.845, 2.60, 0.05, 0.03, P.slate2);                // rebord avant
    addBox(b, 0, 0.678, -1.845, 2.60, 0.05, 0.03, P.slate2);               // rebord arrière
    addBox(b, -1.292, 0.678, 0, 0.03, 0.05, 3.70, P.slate2);               // rebords latéraux
    addBox(b, 1.292, 0.678, 0, 0.03, 0.05, 3.70, P.slate2);
    for (const [sx, sz] of [[-1.12, -1.60], [1.12, -1.60], [-1.12, 1.60], [1.12, 1.60]]) {
        addCyl(b, sx, 0.716, sz, 0.055, 0.018, 'y', P.steel, { n: 12, capColor: P.silver });
        decalY(b, sx, 0.7255, sz, 0.065, 0.012, P.slate);                  // croix de tournevis
        decalY(b, sx, 0.7255, sz, 0.012, 0.065, P.slate);
    }

    b.part('label', 'Étiquette du SSD', "L'étiquette indique la capacité, l'interface (SATA III) et le format. Elle est collée sur le capot.", [0.0, 0.72, 0.15]);
    addBox(b, 0, 0.716, 0.12, 1.90, 0.006, 2.34, P.white);                 // étiquette collée sur le capot
    // Étiquette réaliste : texte, tableau, avertissements, code-barres et marques de conformité.
    addLabel(b, {
        x: 0, y: 0.7198, z: 0.12, w: 1.86, h: 2.30, axis: 'y', dir: 1,
        px: 1024, draw: drawSataLabel
    });
    // Copie d'un fichier : connecteur, contrôleur, cache, puis puces de stockage.
    b.part('conn');
    b.path([[0.30, 0.26, 1.7], [0.36, 0.26, -0.25], [0.10, 0.26, -0.55]], P.blue, { when: 'seq', from: 1.6, to: 8.6, count: 6, speed: 0.55, tone: P.blue2 });
    b.part('dram');
    b.path([[0, 0.26, -0.55], [0, 0.31, -0.80], [0, 0.26, -1.05]], P.blue, { when: 'seq', from: 3.6, to: 8.6, count: 2, speed: 0.9, tone: P.ledAmber });
    b.part('nand');
    b.path([[-0.08, 0.26, -0.55], [-0.12, 0.32, -0.14], [-0.12, 0.26, 0.28], [-0.12, 0.26, 0.98]], P.blue, { when: 'seq', from: 5.4, to: 10.0, count: 6, speed: 0.5, tone: P.ok2 });
    return { b };
}

function sceneSsd(mode) {
    return mode === 'sata' ? sceneSata() : sceneM2();
}

// Couches : chaque puce se soulève, avec le dissipateur (ou le capot) au-dessus d'elle.
function ssdLayers(mode) {
    const sata = mode === 'sata', up = sata ? 0.30 : 0;
    const top = sata ? ['heat'] : ['pad', 'heat'], chip = id => [...top, ...(sata ? ['pcb', 'conn', 'nand', 'ctrl', 'dram', 'pwr'] : [id])];
    return {
        order: ['base', 'pcb', 'conn', 'nand', 'ctrl', 'dram', 'pwr', 'screw', 'pad', 'heat'],
        map: { shell: 'base', cover: 'heat', label: 'heat', ...(sata ? {} : { pcb: 'base', conn: 'base' }) },
        solo: true,
        closed: { heat: [0, -0.422, 0] },
        open: {
            pcb: [0, up, 0], conn: [0, up, 0], nand: [0, up + 0.20, 0], ctrl: [0, up + 0.20, 0], dram: [0, up + 0.20, 0], pwr: [0, up + 0.12, 0],
            screw: [0, 0.40, 0], pad: [0, 0.55, 0], heat: [0, sata ? 1.0 : 0.62, 0]
        },
        reveal: {
            nand: chip('nand'), ctrl: chip('ctrl'), dram: chip('dram'), pwr: chip('pwr'), pcb: chip('nand').filter(id => id !== 'nand' || sata),
            shell: top, pad: top, conn: sata ? chip('conn') : [], cover: top, label: [], heat: top
        }
    };
}

export const meta = {
        build: m => sceneSsd(m), defaultMode: 'm2',
        toggle: { a: 'm2', b: 'sata', initial: 'Voir un SSD 2,5 pouces (SATA)', alt: 'Voir un SSD M.2 (NVMe)', title: 'Basculer entre SSD M.2 (NVMe) et SSD 2,5 pouces (SATA)' },
        aria: 'Anatomie d\'un SSD en 3D : format M.2 2280 NVMe avec puces NAND, contrôleur, cache DRAM, pad, dissipateur et vis, ou format 2,5 pouces SATA avec boîtier aluminium, PCB, connecteur SATA et capot étiqueté.',
        yaw: -0.58, pitch: 0.52, zoom: 1.2, autoRotate: false, speed: 0.13,
        title: 'Anatomie d\'un SSD : M.2 NVMe ou 2,5 pouces SATA',
        layers: ssdLayers,
        focus: { nand: 0.98, ctrl: 0.98, dram: 0.98, pwr: 0.98, pcb: 1, conn: 0.98 },
        pulse: 0.022,
        actions: m => [{
            label: 'Copier un fichier', title: 'Voir le trajet des données dans le SSD',
            seq: {
                dur: 11.6, cam: [m === 'sata' ? 1.3 : 1.2, m === 'sata' ? 0.6 : 0.4],
                tracks: {
                    heat: [[0, 0, 0, 0], [1.3, 0, m === 'sata' ? 1.35 : 0.95, 0], [10.2, 0, m === 'sata' ? 1.35 : 0.95, 0], [11.4, 0, 0, 0]],
                    pad: [[0, 0, 0, 0], [1.3, 0, 0.7, 0], [10.2, 0, 0.7, 0], [11.4, 0, 0, 0]]
                },
                light: [[1.6, 3.4, ['conn']], [3.4, 5.4, ['ctrl', 'dram']], [5.4, 10, ['nand']]],
                say: [
                    [0, m === 'sata' ? 'Le capot se soulève pour montrer les puces.' : 'Le dissipateur se soulève pour montrer les puces.'],
                    [1.6, '1. Le fichier arrive par le connecteur.'],
                    [3.4, '2. Le contrôleur le découpe et note son adresse dans le cache DRAM.'],
                    [5.4, '3. Les données sont écrites dans les puces NAND.'],
                    [9.0, 'Elles y restent même quand le PC est éteint.']
                ]
            }
        }],
        extra: '<div class="mini-rows"><p class="mini-title">Deux formats</p><p><b>M.2 2280 :</b> 22 × 80 mm, se fixe sur la carte mère avec une vis, sans câble.</p><p><b>2,5 pouces :</b> 100 × 70 × 7 mm, relié par un câble SATA (données + alimentation).</p><p><b>PCIe 4.0 :</b> jusqu\'à 7 Go/s · <b>PCIe 5.0 :</b> jusqu\'à 14 Go/s · <b>SATA III :</b> jusqu\'à 550 Mo/s.</p></div>'
    };
export default { meta };
