/* Scene 3D "psu" de la documentation HelPConfig.
   Alimentation ATX de 150 x 86 x 160 mm (1 unite = 100 mm), posee a plat :
   bloc bas et large, pas un cube. Repere : centre a l'origine,
   largeur x 1,50 ; hauteur y 0,86 ; profondeur z 1,60.
   Dessus +y (ventilateur), face avant +z (connecteurs modulaires),
   face droite +x (etiquette), face arriere -z (secteur, interrupteur, ventilation),
   face gauche -x (grille d'air). */
import { Builder, addPlate, addBox, addCyl, addTube, addFanDecal, addSeg, decalZ, pinGridZ, addLabel } from '../engine.js';
import { P, decalX, decalXN, decalY, decalDiscY, decalZN } from '../palette.js';
import { sticker } from '../labels.js';

const W = 1.50;            // largeur (150 mm)
const HT = 0.86;           // hauteur (86 mm) : bloc bas
const D = 1.60;            // profondeur (160 mm)
const HX = W / 2;          // demi-largeur (0,75)
const HY = HT / 2;         // demi-hauteur (0,43)
const HZ = D / 2;          // demi-profondeur (0,80)

// Étiquette collée sur la pièce (texte simple, sans marque).
function drawPsuLabel(ctx, W, H) {
    sticker(ctx, W, H, { title: 'ALIMENTATION ATX', big: '750 W', rows: [['Certification', '80 PLUS Gold'], ['Rail +12 V', '62 A (744 W)'], ['+5 V et +3,3 V', '20 A'], ['Entrée', '200-240 V']] });
}

// Vis cruciforme posee sur une face tournee vers +y (capot du dessus)
function screwTop(b, x, y, z, r, h) {
    addCyl(b, x, y, z, r, h, 'y', P.steel, { n: 12, capColor: P.slate2 });
    const ty = y + h / 2 + 0.0006;
    decalY(b, x, ty, z, r * 1.05, r * 0.24, P.dark);
    decalY(b, x, ty + 0.0004, z, r * 0.24, r * 1.05, P.dark);
}

// Vis cruciforme posee sur la face arriere (-z)
function screwBack(b, x, y, z, r, h) {
    addCyl(b, x, y, z, r, h, 'z', P.steel, { n: 12, capColor: P.slate2 });
    const tz = z - h / 2 - 0.0006;
    decalZN(b, x, y, tz, r * 1.05, r * 0.24, P.dark);
    decalZN(b, x, y, tz - 0.0004, r * 0.24, r * 1.05, P.dark);
}

function scenePsu() {
    const b = new Builder();

    /* ============================================================
       Boitier ATX 150 x 86 x 160 mm : coque, pieds, bande bleue, grille laterale
       ============================================================ */
    b.part('case', 'Boîtier', "Boîtier standard au format ATX : environ 150 mm de large, 86 mm de haut et 150 à 160 mm de profondeur. Le boîtier métallique protège l'électronique et guide l'air du ventilateur vers les composants. Ne jamais l'ouvrir : risque d'électrocution.", [-0.55, 0.30, 0.62]);
    // Bac : faces avant et arrière, fond. Le capot (dessus et côtés) se soulève d'un bloc.
    addBox(b, 0, 0, HZ - 0.012, W - 0.03, HT, 0.024, P.dark);
    addBox(b, 0, 0, -HZ + 0.012, W - 0.03, HT, 0.024, P.dark);
    b.layer('cover');
    for (const sx of [-1, 1]) addBox(b, sx * (HX - 0.010), 0, 0, 0.020, HT, D, P.dark);
    // Plaque de dessus legerement en retrait (cadre autour du ventilateur)
    const PLATE_TOP = HY + 0.016;                                          // dessus de la plaque (0,446)
    addPlate(b, 0, HY + 0.006, 0, D - 0.08, W - 0.08, 0.020, 'y', P.slate, { radius: 0.03, bevel: 0.005, segments: 32, holes: [{ x: 0, y: 0, r: 0.60 }] });       // y 0,436..0,446
    // Joints du capot : quatre baguettes fines sur le pourtour du dessus
    addBox(b, 0.705, PLATE_TOP + 0.0025, 0, 0.012, 0.006, D - 0.10, P.slate2);
    addBox(b, -0.705, PLATE_TOP + 0.0025, 0, 0.012, 0.006, D - 0.10, P.slate2);
    addBox(b, 0, PLATE_TOP + 0.0025, 0.755, W - 0.10, 0.006, 0.012, P.slate2);
    addBox(b, 0, PLATE_TOP + 0.0025, -0.755, W - 0.10, 0.006, 0.012, P.slate2);
    b.layer(null);
    // Bande bleue qui fait le tour du bloc sous l'etiquette (y -0,42..-0,39)
    const BY = -0.405;
    addBox(b, 0, BY, HZ + 0.002, W - 0.06, 0.030, 0.010, P.blue);
    addBox(b, 0, BY, -HZ - 0.002, W - 0.06, 0.030, 0.010, P.blue);
    addBox(b, HX + 0.002, BY, 0, 0.010, 0.030, D - 0.06, P.blue);
    addBox(b, -HX - 0.002, BY, 0, 0.010, 0.030, D - 0.06, P.blue);
    // Semelle et patins caoutchouc (10 mm de diametre, 3,5 mm de haut)
    addBox(b, 0, -HY + 0.014, 0, W - 0.04, 0.028, D - 0.04, P.slate2);     // semelle : y -0,43..-0,402
    for (const sx of [-0.56, 0.56]) for (const sz of [-0.64, 0.64]) {
        addCyl(b, sx, -HY - 0.0175, sz, 0.050, 0.035, 'y', P.rubber, { n: 18, capColor: P.black });   // patins
    }
    b.layer('cover');
    // Vis du capot superieur (4 coins)
    for (const sx of [-0.64, 0.64]) for (const sz of [-0.70, 0.70]) {
        screwTop(b, sx, PLATE_TOP + 0.008, sz, 0.036, 0.022);
    }
    // Vis de la face gauche (4 coins)
    for (const sy of [-0.36, 0.36]) for (const sz of [-0.72, 0.72]) {
        addCyl(b, -HX - 0.004, sy, sz, 0.026, 0.012, 'x', P.steel, { n: 10, capColor: P.slate2 });
    }
    // Face gauche (-x) : panneau ajoure pour l'aspiration laterale (hauteur 0,72)
    decalXN(b, -HX - 0.0012, 0, 0, 0.72, 1.40, P.slate);
    decalXN(b, -HX - 0.0018, 0, 0, 0.76, 1.44, P.slate2);                  // cadre du panneau
    decalXN(b, -HX - 0.0024, 0, 0, 0.72, 1.40, P.slate);
    for (let r = 0; r < 6; r++) {
        const ny = -0.25 + r * 0.10;
        const off = r % 2 ? 0.065 : 0;
        for (let c = 0; c < 10; c++) {
            const nz = -0.60 + c * 0.13 + off;
            if (nz > 0.62) continue;
            decalXN(b, -HX - 0.0030, ny, nz, 0.050, 0.085, P.black);
            decalXN(b, -HX - 0.0034, ny + 0.010, nz, 0.010, 0.060, P.chip); // reflet dans la fente
        }
    }
    // Etiquette de garantie posee sur le capot, pres du coin arriere droit (au-dessus de la plaque)
    decalY(b, 0.54, PLATE_TOP + 0.0011, 0.615, 0.11, 0.045, P.white);
    decalY(b, 0.54, PLATE_TOP + 0.0016, 0.615, 0.085, 0.012, P.blue);

    b.layer(null);

    /* ============================================================
       Ventilateur 135 mm sur le dessus, sous une grille metallique
       ============================================================ */
    b.part('fan', 'Ventilateur', "Le ventilateur de 135 mm aspire l'air à travers la grille et le souffle sur les composants. Il tourne lentement quand la consommation est faible : c'est souvent lui qui fait le bruit le plus audible.", [-0.58, 0.53, 0.26]);
    const YF = PLATE_TOP + 0.0014;                                         // dessus de la plaque + decal (pas de coplanarite)
    addFanDecal(b, 0, HY - 0.23, 0, 0.60, 'y', 1, {
        depth: 0.20, well: P.black, ring: P.black, cap: P.blue, blades: 9
    });
    addTube(b, 0, YF + 0.004, 0, 0.67, 0.60, 0.024, 'y', P.silver, { n: 44 });   // cadre rond du ventilateur
    addTube(b, 0, YF + 0.006, 0, 0.59, 0.565, 0.014, 'y', P.slate2, { n: 44 });
    // Cadre carre du ventilateur (quatre barres) et vis de coin
    const FB = 0.69, FW = 0.055;
    addBox(b, 0, YF + 0.010, FB, FB * 2, 0.018, FW, P.slate);
    addBox(b, 0, YF + 0.010, -FB, FB * 2, 0.018, FW, P.slate);
    addBox(b, FB, YF + 0.010, 0, FW, 0.018, FB * 2, P.slate);
    addBox(b, -FB, YF + 0.010, 0, FW, 0.018, FB * 2, P.slate);
    for (const sx of [-0.66, 0.66]) for (const sz of [-0.66, 0.66]) {
        screwTop(b, sx, YF + 0.024, sz, 0.032, 0.016);
    }
    // Grille : anneaux concentriques et branches
    for (const [ro, ri] of [[0.62, 0.585], [0.52, 0.485], [0.40, 0.368], [0.28, 0.250], [0.16, 0.135]]) {
        addTube(b, 0, YF + 0.020, 0, ro, ri, 0.014, 'y', P.steel, { n: 40 });
    }
    addBox(b, 0, YF + 0.018, 0, 1.08, 0.012, 0.026, P.steel);
    addBox(b, 0, YF + 0.018, 0, 0.026, 0.012, 1.08, P.steel);
    addBox(b, 0, YF + 0.017, 0, 1.04, 0.011, 0.024, P.slate2, { ry: Math.PI / 4 });
    addBox(b, 0, YF + 0.017, 0, 1.04, 0.011, 0.024, P.slate2, { ry: -Math.PI / 4 });
    addCyl(b, 0, YF + 0.024, 0, 0.075, 0.016, 'y', P.blue, { n: 20, capColor: P.pale });   // cabochon central
    decalDiscY(b, 0, YF + 0.0326, 0, 0.042, 16, P.pale);                   // pastille de moyeu
    decalDiscY(b, 0, YF + 0.0330, 0, 0.018, 12, P.blue);

    /* ============================================================
       Etiquette technique sur la face droite (+x), format bas 0,76 x 1,46
       ============================================================ */
    b.part('label', 'Étiquette technique', "Puissance (ici 750 W), certification 80 PLUS (Gold…), rails 12 V et protections : c'est la fiche d'identité de l'alimentation.", [HX + 0.03, 0.16, -0.20]);
    const LX = HX + 0.0014;
    decalX(b, LX, 0, 0, 0.76, 1.46, P.pale);                              // cadre clair de l'etiquette : y -0,38..0,38, z -0,73..0,73
    // Vraie etiquette technique dessinee sur canvas 2D, posee sur la face droite (+x).
    // Le haut du canvas est en haut (+y) ; le texte se lit de +z vers -z (face +x).
    addLabel(b, {
        x: HX + 0.0030, y: 0, z: 0, w: 1.44, h: 0.74,
        axis: 'x', dir: 1, px: 2048,
        draw: drawPsuLabel
    });
    // Vis de coin de l'etiquette (petites, hors zone utile)
    for (const sy of [-0.385, 0.385]) for (const sz of [-0.725, 0.725]) {
        addCyl(b, HX + 0.006, sy, sz, 0.028, 0.018, 'x', P.steel, { n: 10, capColor: P.slate2 });
    }

    /* ============================================================
       Connecteurs modulaires sur la face avant (+z), format 1,50 x 0,86
       ============================================================ */
    b.part('mod', 'Connecteurs modulaires', "Les câbles se branchent à la demande : carte mère (24 broches), processeur (8 broches), carte graphique (12V-2x6 ou 8 broches), disques (SATA). Cela simplifie le câblage et le remplacement d'un câble.", [0.38, 0.27, 0.85]);
    const MZ = HZ + 0.0014;
    decalZ(b, 0, 0, MZ, 1.32, 0.70, P.black);                             // panneau noir : x -0,66..0,66, y -0,35..0,35
    decalZ(b, 0, 0.335, MZ + 0.0004, 0.34, 0.016, P.blue);                // petit trait bleu de repere
    // Vis du panneau modulaire (4 coins)
    for (const sx of [-0.62, 0.62]) for (const sy of [-0.315, 0.315]) {
        addCyl(b, sx, sy, HZ + 0.010, 0.022, 0.012, 'z', P.steel, { n: 10, capColor: P.slate2 });
    }
    // Un connecteur en relief : cadre, cuvette sombre, plots dores, ergot et repere
    const socket = (cx, cy, w, h, cols, rows, frame, opts = {}) => {
        addBox(b, cx, cy, HZ + 0.008, w + 0.032, h + 0.028, 0.014, frame);
        addBox(b, cx, cy, HZ + 0.013, w, h, 0.006, P.chip);
        const fz = HZ + 0.0166;
        const pitchX = w / (cols + 0.6), pitchY = h / (rows + 0.6);
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
            const px = cx + (i - (cols - 1) / 2) * pitchX;
            const py = cy + (j - (rows - 1) / 2) * pitchY;
            decalZ(b, px, py, fz, pitchX * 0.46, pitchY * 0.44, P.gold);
        }
        if (opts.sense) {
            for (let i = 0; i < opts.sense; i++) {
                const px = cx + (i - (opts.sense - 1) / 2) * (w / (opts.sense + 0.8));
                decalZ(b, px, cy - h / 2 + 0.012, fz, 0.012, 0.012, P.silver);
            }
        }
        // ergot de verrouillage au-dessus du connecteur
        addBox(b, cx, cy + h / 2 + 0.016, HZ + 0.011, w * 0.34, 0.014, 0.010, P.slate2);
        // petit repere grave sous le connecteur
        decalZ(b, cx, cy - h / 2 - 0.014, MZ + 0.0008, w * 0.46, 0.008, P.slate2);
    };
    // Rangee haute : 24 broches (53 mm) + 12V-2x6 (15 x 9,5 mm, 6+6 broches et 4 broches de detection)
    socket(-0.245, 0.235, 0.53, 0.095, 12, 2, P.slate);
    socket(0.420, 0.235, 0.15, 0.095, 6, 2, P.silver, { sense: 4 });
    // Rangee milieu : trois 8 broches (CPU / PCIe, 20 mm) + un 6 broches (16 mm)
    socket(-0.435, 0.075, 0.20, 0.085, 4, 2, P.slate);
    socket(-0.145, 0.075, 0.20, 0.085, 4, 2, P.slate);
    socket(0.145, 0.075, 0.20, 0.085, 4, 2, P.slate);
    socket(0.440, 0.075, 0.16, 0.085, 3, 2, P.slate);
    // Rangee basse : quatre SATA (20 x 6 mm) + un Molex (16 x 9 mm)
    socket(-0.460, -0.075, 0.20, 0.060, 4, 1, P.slate2);
    socket(-0.215, -0.075, 0.20, 0.060, 4, 1, P.slate2);
    socket(0.030, -0.075, 0.20, 0.060, 4, 1, P.slate2);
    socket(0.275, -0.075, 0.20, 0.060, 4, 1, P.slate2);
    socket(0.520, -0.075, 0.16, 0.090, 2, 2, P.slate2);
    // Derniere rangee : deux 6 broches PCIe (17 mm) et un petit connecteur de ventilateur (10 mm)
    socket(-0.435, -0.235, 0.17, 0.080, 3, 2, P.slate);
    socket(-0.135, -0.235, 0.17, 0.080, 3, 2, P.slate);
    socket(0.260, -0.235, 0.10, 0.055, 4, 1, P.blue);
    // Petites mentions gravees (blocs gris) en bas du panneau
    decalZ(b, -0.42, -0.318, MZ + 0.0008, 0.26, 0.012, P.slate2);
    decalZ(b, -0.12, -0.318, MZ + 0.0008, 0.16, 0.012, P.slate2);
    decalZ(b, 0.30, -0.318, MZ + 0.0008, 0.30, 0.012, P.slate2);

    /* ============================================================
       Face arriere (-z) : prise secteur, interrupteur et grille d'air
       ============================================================ */
    b.part('ac', 'Entrée secteur et interrupteur', "La prise IEC reçoit le câble secteur (220-240 V). L'interrupteur coupe l'alimentation. Ne jamais ouvrir une alimentation : risque d'électrocution.", [-0.46, 0.22, -0.86]);
    const BZ = -HZ - 0.0014;
    decalZN(b, 0, 0, BZ, 1.32, 0.72, P.slate);                            // panneau arriere : x -0,66..0,66, y -0,36..0,36
    // Prise IEC C14 en relief : cadre, creux, 3 broches et tiroir a fusible
    addBox(b, -0.44, 0.10, -HZ - 0.008, 0.36, 0.26, 0.014, P.silver);
    addBox(b, -0.44, 0.10, -HZ - 0.013, 0.30, 0.20, 0.008, P.black);
    addBox(b, -0.44, 0.10, -HZ - 0.016, 0.22, 0.13, 0.004, P.chip);
    addBox(b, -0.44, 0.145, -HZ - 0.021, 0.048, 0.048, 0.012, P.gold);    // terre (haut)
    addBox(b, -0.50, 0.055, -HZ - 0.021, 0.048, 0.048, 0.012, P.gold);    // phase
    addBox(b, -0.38, 0.055, -HZ - 0.021, 0.048, 0.048, 0.012, P.gold);    // neutre
    addBox(b, -0.44, -0.065, -HZ - 0.008, 0.16, 0.07, 0.014, P.slate2);   // tiroir a fusible
    decalZN(b, -0.44, -0.065, -HZ - 0.0156, 0.10, 0.012, P.pale);
    decalZN(b, -0.44, 0.262, BZ - 0.0008, 0.30, 0.020, P.pale);           // mention 220-240 V
    // Interrupteur a bascule (boitier en relief)
    addBox(b, -0.05, 0.12, -HZ - 0.016, 0.22, 0.24, 0.032, P.black);
    decalZN(b, -0.05, 0.185, -HZ - 0.0326, 0.16, 0.09, P.red);            // bascule : moitie rouge (I)
    decalZN(b, -0.05, 0.175, -HZ - 0.0332, 0.022, 0.050, P.white);        // trait « I »
    decalZN(b, -0.05, 0.070, -HZ - 0.0326, 0.16, 0.09, P.slate2);         // moitie grise (O)
    decalZN(b, -0.05, 0.070, -HZ - 0.0334, 0.050, 0.050, P.pale);
    decalZN(b, -0.05, 0.070, -HZ - 0.0340, 0.028, 0.028, P.slate2);
    decalZN(b, -0.05, 0.262, BZ - 0.0008, 0.030, 0.030, P.pale);          // repere « I »
    decalZN(b, -0.05, 0.262, BZ - 0.0012, 0.016, 0.016, P.slate);
    // Grille d'aeration nid d'abeille sur la moitie droite
    decalZN(b, 0.39, 0, BZ - 0.0004, 0.50, 0.64, P.dark);
    for (let r = 0; r < 7; r++) {
        const ny = -0.27 + r * 0.09;
        const off = r % 2 ? 0.045 : 0;
        for (let c = 0; c < 5; c++) {
            const nx = 0.19 + c * 0.095 + off;
            if (nx > 0.61) continue;
            decalZN(b, nx, ny, BZ - 0.0008, 0.075, 0.044, P.chip);
            decalZN(b, nx, ny, BZ - 0.0014, 0.060, 0.030, P.black);
        }
    }
    // Vis de la face arriere (4 coins) et etiquette de garantie
    for (const sx of [-0.655, 0.655]) for (const sy of [-0.385, 0.385]) {
        screwBack(b, sx, sy, -HZ - 0.006, 0.030, 0.018);
    }
    // Etiquette de garantie sur le bas de la face arriere, a l'ecart des vis de coin
    decalZN(b, 0.46, -0.395, -HZ - 0.0018, 0.12, 0.044, P.white);
    decalZN(b, 0.46, -0.395, -HZ - 0.0022, 0.09, 0.011, P.blue);

    /* ============================================================
       Intérieur : ce que l'on découvre quand le capot se soulève
       ============================================================ */
    b.part('inside', 'Composants internes', "Le transformateur abaisse la tension, les gros condensateurs la lissent et les radiateurs refroidissent les transistors. À regarder seulement : une alimentation reste dangereuse même débranchée, ne l'ouvre jamais.", [-0.20, -0.02, 0.05]);
    addBox(b, 0, -0.36, 0, 1.40, 0.020, 1.52, P.pcbGreen);
    // Transformateur principal : noyau, bobinage et ruban.
    addBox(b, 0.10, -0.17, 0.08, 0.36, 0.34, 0.12, P.dark);
    addBox(b, 0.10, -0.17, 0.08, 0.26, 0.24, 0.34, P.gold2);
    // Deux gros condensateurs d'entrée.
    for (const z of [-0.20, 0.12]) addCyl(b, -0.42, -0.17, z, 0.135, 0.36, 'y', P.capacitor, { n: 24, capColor: P.silver });
    // Bobine de filtrage (anneau de cuivre).
    addTube(b, -0.40, -0.27, -0.52, 0.15, 0.07, 0.14, 'y', P.copper, { n: 24 });
    // Radiateurs des transistors.
    for (const x of [-0.17, 0.40]) {
        addBox(b, x, -0.17, -0.02, 0.022, 0.36, 0.92, P.alu);
        for (let i = 0; i < 9; i++) addBox(b, x + 0.045, -0.12, -0.42 + i * 0.10, 0.07, 0.24, 0.014, P.alu2);
    }
    // Condensateurs de sortie, petite bobine et circuit de contrôle.
    for (let i = 0; i < 6; i++) addCyl(b, 0.14 + (i % 3) * 0.13, -0.26, 0.50 + Math.floor(i / 3) * 0.13, 0.050, 0.18, 'y', P.chip, { n: 14, capColor: P.gold });
    addTube(b, -0.14, -0.28, 0.56, 0.11, 0.05, 0.12, 'y', P.copper2, { n: 20 });
    addBox(b, 0.60, -0.20, 0.30, 0.016, 0.28, 0.44, P.pcb);
    for (let i = 0; i < 3; i++) addBox(b, 0.585, -0.16, 0.16 + i * 0.14, 0.020, 0.07, 0.08, P.chip);
    // Filtre secteur près de la prise.
    addBox(b, 0.16, -0.27, -0.58, 0.24, 0.16, 0.16, P.cableYellow);
    addSeg(b, [-0.44, 0.10, -0.77], [-0.30, -0.10, -0.68], 0.016, P.cableBlue, 8);
    addSeg(b, [-0.30, -0.10, -0.68], [0.05, -0.26, -0.62], 0.016, P.cableBlue, 8);
    addSeg(b, [-0.38, 0.06, -0.77], [-0.24, -0.14, -0.64], 0.016, P.cableRed, 8);
    addSeg(b, [-0.24, -0.14, -0.64], [0.05, -0.30, -0.56], 0.016, P.cableRed, 8);

    // Air aspiré par le dessus, air chaud évacué à l'arrière, courant qui sort des connecteurs.
    b.part('fan');
    for (const x of [-0.30, 0.30]) b.path([[x, 1.15, 0.1], [x, 0.52, 0.1]], P.blue, { when: 'on', count: 3, speed: 0.40, tone: P.blue });
    b.part('ac');
    b.path([[0.1, 0.05, -0.84], [0.1, 0.05, -1.45]], P.red, { when: 'on', count: 3, speed: 0.40, tone: P.red });
    b.part('mod');
    for (const [x, y] of [[-0.245, 0.235], [0.420, 0.235], [-0.435, 0.075], [0.145, 0.075]]) {
        b.path([[x, y, 0.83], [x, y, 1.10], [x, y - 0.10, 1.40]], P.gold, { when: 'on', count: 3, speed: 0.50, tone: P.ledAmber });
    }
    return { b };
}

// Ce que montrent les points de couleur quand l'alimentation est allumée.
const ON = 'Points bleus : air frais. Rouges : air chaud. Orange : courant envoyé aux pièces du PC.';

export const meta = {
    build: () => scenePsu(),
    aria: 'Alimentation PC au format ATX 150 x 86 x 160 mm en 3D : bloc bas et large, ventilateur de 135 mm sur le dessus sous sa grille, étiquette technique 750 W 80 PLUS Gold, connecteurs modulaires sur la face avant, prise secteur, interrupteur et grille d\'air sur la face arrière.',
    yaw: -0.78, pitch: 0.40, zoom: 1.04, autoRotate: false, speed: 0.13,
    pulse: 0.014,
    layers: {
        order: ['case', 'inside', 'mod', 'ac', 'cover', 'label', 'fan'],
        solo: true,
        open: { cover: [0, 0.85, 0], fan: [0, 1.50, 0], label: [0.40, 0.85, 0], mod: [0, 0, 0.45], ac: [0, 0, -0.45] },
        reveal: { case: ['cover', 'label', 'fan'], inside: ['fan', 'cover', 'label'], label: ['cover', 'label', 'fan'] }
    },
    views: { ac: [2.6, 0.25], fan: [-0.78, 0.55], inside: [-0.60, 0.62] },
    focus: { inside: 1.38, case: 1.25, label: 1.05, fan: 0.95 },
    actions: [{
        levels: [{ v: 0, label: '▶ Allumer' }, { v: 1, label: '▶ Forte charge', info: ON }, { v: 2.4, label: '■ Éteindre', info: ON }],
        title: 'Voir l\'air et le courant traverser l\'alimentation'
    }],
    title: 'Anatomie d\'une alimentation',
};
export default { meta };
