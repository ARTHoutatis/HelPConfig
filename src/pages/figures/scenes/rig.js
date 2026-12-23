/* Scene 3D "rig" de la documentation HelPConfig. */
import { Builder, addBox, addCyl, addTube, addFan, addFanDecal, addSeg, decalZ, pinGridZ } from '../engine.js';
import { P, decalX, decalXN, decalY, decalDiscY, decalZN } from '../palette.js';
import { addTowerCase, addFrontFan, addBoard, addTowerCooler, addInstalledGpu, addInstalledPsu, addCables } from './tower-kit.js';

// Vis cruciforme sur une face tournée vers +x.
function addScrewX(b, x, y, z, r, color) {
    addCyl(b, x, y, z, r, 0.02, 'x', color || P.steel, { n: 10 });
    decalX(b, x + 0.011, y, z, r * 1.1, r * 0.22, P.dark);
    decalX(b, x + 0.011, y, z, r * 0.22, r * 1.1, P.dark);
}

// Vis cruciforme sur une face tournée vers +y.
function addScrewY(b, x, y, z, r, color) {
    addCyl(b, x, y, z, r, 0.02, 'y', color || P.steel, { n: 10 });
    decalY(b, x, y + 0.011, z, r * 1.1, r * 0.22, P.dark);
    decalY(b, x, y + 0.011, z, r * 0.22, r * 1.1, P.dark);
}

// Vis cruciforme sur une face tournée vers +z.
function addScrewZ(b, x, y, z, r, color) {
    addCyl(b, x, y, z, r, 0.02, 'z', color || P.steel, { n: 10 });
    decalZ(b, x, y, z + 0.011, r * 1.1, r * 0.22, P.dark);
    decalZ(b, x, y, z + 0.011, r * 0.22, r * 1.1, P.dark);
}

function sceneRig() {
    const b = new Builder();

    // Toutes les pièces sont déclarées dans l'ordre des pastilles (1 à 9) avant la géométrie :
    // la carte mère peut ainsi rattacher ses barrettes RAM et son SSD aux bonnes pièces.
    // Repere du kit (tower-kit.js) : 1 unite ~ 70 mm. Boitier 2,44 x 4,53 x 4,49 u (~210 x 460 x 455 mm
    // avec pieds), carte mere ATX 3,00 x 2,40 u (305 x 244 mm), alimentation 1,50 x 0,86 x 1,60 u
    // (150 x 86 x 160 mm), carte graphique 2,50 u de long (~300 mm, 2,5 slots).
    b.part('case', 'Boîtier et ventilation', "Le boîtier loge les pièces et organise l'air : trois ventilateurs à l'avant font entrer l'air frais, celui de l'arrière l'évacue. Vérifie la taille (ATX, mATX, ITX) et la longueur maxi de la carte graphique.", [-0.55, 2.33, 1.55]);
    b.part('mb', 'Carte mère', "Elle relie tous les composants : socket du processeur, slots mémoire, PCIe, M.2, alimentation. Son format et son chipset doivent être compatibles avec le CPU et le boîtier.", [-0.92, -0.15, -1.95]);
    b.part('cpu', 'Processeur (sous le ventirad)', "Le processeur exécute les calculs. Il est fixé sur le socket de la carte mère et refroidi par le ventirad posé dessus.", [-0.93, 1.33, -1.45]);
    b.part('cool', 'Ventirad processeur', "Un dissipateur à ailettes et son ventilateur évacuent la chaleur du processeur vers l'arrière du boîtier.", [-0.16, 1.05, -0.84]);
    b.part('ram', 'Mémoire RAM', "Deux barrettes DDR5 en dual channel : 16 ou 32 Go suffisent pour jouer, 32 Go et plus pour la création.", [-0.85, 1.35, -0.26]);
    b.part('ssd', 'SSD NVMe M.2', "Un SSD au format M.2 fixé directement sur la carte mère : démarrage et chargements rapides, sans câble.", [-0.935, -0.08, -1.22]);
    b.part('gpu', 'Carte graphique', "Elle calcule les images du jeu. Elle se branche sur le slot PCIe x16 et demande un connecteur d'alimentation dédié.", [0.30, -0.82, 0.42]);
    b.part('psu', "Alimentation", "Elle transforme le 230 V en courant continu pour tous les composants. Sa puissance (en watts) dépend surtout du processeur et de la carte graphique.", [0.47, -1.82, -1.0]);
    b.part('exhaust', "Ventilateur arrière", "Il extrait l'air chaud rejeté par le ventirad et la carte graphique.", [-0.16, 1.20, -2.23]);
    b.part('cables', 'Câbles rangés derrière', "Les câbles passent derrière le plateau de la carte mère, puis ressortent par des passe-câbles tout près de leur prise. L'air circule mieux devant et le montage reste propre.", [-1.30, 0.75, 0.55]);

    /* ---------- Boîtier (tower-kit) et finitions qui lui appartiennent ---------- */
    b.part('case');
    addTowerCase(b, { door: true });
    b.layer('frontFans');
    addFrontFan(b, 1.44);
    addFrontFan(b, 0.16);
    addFrontFan(b, -1.12);
    b.layer('roof');
    // Vis de la plaque de toit (plaque : x ±1,05 ; z ±2,0 ; dessus y = 2,314).
    // Les ports du toit (bouton, USB, audio) sont déjà posés par tower-kit.js.
    for (const sx of [-0.96, 0.96]) for (const sz of [-1.94, 1.94]) addScrewY(b, sx, 2.3145, sz, 0.032, P.steel);
    b.layer('front');
    // Cadres du filtre à poussière devant les trois ventilateurs avant (x ±0,53, hors des montants avant).
    for (const fy of [1.44, 0.16, -1.12]) {
        addBox(b, -0.53, fy, 2.268, 0.03, 1.06, 0.02, P.slate2);
        addBox(b, 0.53, fy, 2.268, 0.03, 1.06, 0.02, P.slate2);
        addBox(b, 0, fy + 0.515, 2.268, 1.06, 0.03, 0.02, P.slate2);
        addBox(b, 0, fy - 0.515, 2.268, 1.06, 0.03, 0.02, P.slate2);
    }
    b.layer(null);
    // Ouïes d'aération du panneau arrière autour du ventilateur d'extraction (panneau intérieur z = -2,2225).
    for (const vy of [1.82, 1.88, 0.58, 0.52]) decalZ(b, -0.16, vy, -2.221, 0.90, 0.025, P.black);

    /* ---------- Carte mère (tower-kit) : pièces propres à la scène rig ---------- */
    b.part('mb');
    addBoard(b);
    // Condensateurs solides alignés sous le slot PCIe x16.
    for (const cz of [-0.95, -0.85, -0.75, -0.65, -0.55]) {
        addCyl(b, -0.99, 0.10, cz, 0.035, 0.10, 'x', P.slate2, { n: 10, capColor: P.silver });
    }
    // Slot PCIe x1 libre (y = -0,55 ; 0,10 u de haut, 0,50 u de long).
    addBox(b, -1.02, -0.55, -0.55, 0.08, 0.10, 0.50, P.silver);
    decalX(b, -0.978, -0.55, -0.55, 0.035, 0.42, P.gold);
    // Condensateurs audio dorés près du coin bas de la carte.
    for (const cz of [-1.98, -1.90, -1.82]) {
        addCyl(b, -0.985, -0.62, cz, 0.035, 0.10, 'x', P.gold2, { n: 10, capColor: P.gold });
    }

    /* ---------- Processeur : substrat visible autour de la base du ventirad ---------- */
    b.part('cpu');
    // Substrat 40 mm (~0,54 u) posé dans le cadre du socket ; il dépasse de la base du ventirad (0,44 x 0,50 u).
    addBox(b, -0.93, 1.05, -1.45, 0.05, 0.54, 0.54, P.pcbGreen);
    // Repère d'orientation (petit triangle doré dans un coin du substrat).
    decalX(b, -0.9045, 0.80, -1.70, 0.045, 0.045, P.gold);

    /* ---------- Ventirad (tower-kit) : embouts de caloducs et clips du ventilateur ---------- */
    b.part('cool');
    addTowerCooler(b, 1.05, -1.45);
    // Embouts dorés des quatre caloducs (les tubes du kit s'arrêtent à x = 0,49).
    for (const hy of [0.92, 1.18]) for (const hz of [-1.64, -1.26]) {
        addCyl(b, 0.495, hy, hz, 0.043, 0.03, 'x', P.gold2, { n: 10, capColor: P.gold });
    }
    b.layer('coolFan');
    // Clips métalliques du ventilateur sur le bord haut et le bord bas de son cadre.
    for (const cy of [0.61, 1.49]) addBox(b, -0.16, cy, -0.84, 0.10, 0.04, 0.06, P.steel);
    b.layer(null);

    /* ---------- Mémoire RAM : finitions des deux barrettes (slots A2 et B2 de tower-kit) ---------- */
    b.part('ram');
    // Cotes du kit : barrette DIMM 133,35 mm = 1,31 u en y (0,065..1,375), dissipateur à x = -0,725,
    // PCB à x = -0,72, bandeau bleu en haut (y 1,275..1,345), liseré clair au sommet (y 1,345..1,375).
    for (const sz of [-0.44, -0.08]) {
        // Contacts dorés sur la bande de PCB visible sous le dissipateur (y 0,065..0,095).
        decalX(b, -0.7195, 0.078, sz, 0.04, 0.022, P.gold);
        // Lignes du dissipateur, dans sa hauteur (y 0,095..1,345).
        for (const dz of [-0.026, 0.026]) decalX(b, -0.7245, 0.72, sz + dz, 1.30, 0.012, P.slate2);
        decalX(b, -0.724, 0.95, sz, 0.22, 0.055, P.pale);
        decalX(b, -0.724, 0.95, sz, 0.05, 0.035, P.blue);
        // Segments lumineux sur le liseré clair du sommet de la barrette (y 1,36).
        for (let i = 0; i < 5; i++) decalX(b, -0.7195, 1.36, sz - 0.12 + i * 0.06, 0.04, 0.016, i % 2 ? P.sky : P.pale);
    }

    /* ---------- Carte graphique (tower-kit) : finitions propres à la scène ---------- */
    b.part('gpu');
    addInstalledGpu(b);
    b.layer('gpuBack');
    // Deux vis supplémentaires de la plaque arrière, à mi-longueur.
    for (const [sx, sz] of [[-0.85, -0.72], [0.20, -0.72]]) {
        addScrewY(b, sx, -0.806, sz, 0.035, P.steel);
    }
    // Ouïes de ventilation au centre de la plaque arrière.
    for (let i = 0; i < 4; i++) decalY(b, -0.10, -0.8065, -1.62 + i * 0.15, 0.46, 0.055, P.dark);
    b.layer('gpuShroud');
    // Fentes d'aération du flanc droit de la coque (face extérieure à x = 0,351, sous le filet bleu).
    for (let i = 0; i < 5; i++) decalX(b, 0.352, -1.035, -1.55 + i * 0.20, 0.05, 0.035, P.black);

    b.layer(null);

    /* ---------- Alimentation et câbles rangés derrière le plateau (tower-kit) ---------- */
    b.part('psu');
    addInstalledPsu(b);
    b.part('cables');
    addCables(b);

    /* ---------- Ventilateur arrière d'extraction (120 mm sur le panneau arrière) ---------- */
    b.part('exhaust');
    addFanDecal(b, -0.16, 1.20, -2.2225, 0.44, 'z', 1, {
        square: true, depth: 0.20, blades: 9,
        frame: P.dark, cap: P.blue, screw: P.slate2
    });
    // Vis du ventilateur arrière (entraxe 105 mm pour un cadre de 120 mm, soit ±0,385 u).
    for (const [sx, sy] of [[-0.545, 1.585], [-0.545, 0.815], [0.225, 1.585], [0.225, 0.815]]) {
        addScrewZ(b, sx, sy, -2.212, 0.03, P.steel);
    }
    // Câble du ventilateur arrière vers un en-tête de ventilateur de la carte mère.
    for (const [p, q] of [[[-0.60, 1.52, -2.10], [-0.78, 1.62, -1.98]], [[-0.78, 1.62, -1.98], [-0.90, 1.66, -1.60]], [[-0.90, 1.66, -1.60], [-0.95, 1.74, -0.82]]]) addSeg(b, p, q, 0.016, P.cableBlack, 8);
    return { b };
}

// Montage animé : chaque pièce arrive par le côté ouvert, dans l'ordre conseillé.
const STEP = 1.9;
const ORDER = [
    ['mb', ['mb'], '1. Fixe la carte mère sur son plateau.', [1.8, 0, 0]],
    ['cpu', ['cpu'], '2. Pose le processeur dans son socket, sans forcer.', [1.5, 0, 0]],
    ['ram', ['ram'], '3. Enfonce les barrettes de RAM jusqu\'au clic.', [1.5, 0, 0]],
    ['ssd', ['ssd', 'ssdHeat'], '4. Glisse le SSD M.2, visse-le et remets son dissipateur.', [1.4, 0, 0]],
    ['cool', ['cool', 'coolFan'], '5. Mets la pâte thermique, puis le ventirad.', [2.0, 0, 0]],
    ['psu', ['psu'], '6. Installe l\'alimentation en bas.', [2.0, 0, 0]],
    ['cables', ['cables'], '7. Passe les câbles derrière le plateau, puis branche-les.', [0, 0, 0]],
    ['gpu', ['gpu', 'gpuShroud', 'gpuBack'], '8. Enclenche la carte graphique dans le slot PCIe.', [2.0, 0, 0]]
];
const at = i => 0.7 + i * STEP, END = at(ORDER.length);
const steps = fn => Object.fromEntries(ORDER.flatMap((s, i) => s[1].map((id, k) => [id, fn(s, i, k)])));
const DOOR = 1.75;   // ouverture de la vitre (radians)
const BUILD = {
    dur: END + 4.4,
    appear: steps((s, i, k) => at(i) + k * 0.22),
    tracks: {
        ...steps((s, i, k) => [[at(i) + k * 0.22, ...s[3], 0], [at(i) + 1.05 + k * 0.22, 0, 0, 0, 0]]),
        door: [[END, 0, 0, 0, 0], [END + 1.5, 0, 0, 0, -DOOR]]
    },
    light: ORDER.map(([id], i) => [at(i) + 0.9, at(i + 1) - 0.1, [id]]),
    say: [[0, 'Le boîtier est vide : on commence.'], ...ORDER.map((s, i) => [at(i), s[2]]), [END, '9. Referme la vitre et allume le PC.']],
    power: [[0, 0], [END + 1.5, 1]]
};

export const meta = {
        build: () => sceneRig(), aria: 'PC gaming en 3D : boîtier, carte mère, CPU, RAM, carte graphique, SSD, alimentation et refroidissement.',
        yaw: -0.92, pitch: 0.22, zoom: 1.12, autoRotate: false, speed: 0.11,
        pulse: 0.010,
        layers: {
            order: ['case', 'mb', 'ssd', 'ssdHeat', 'cpu', 'ram', 'psu', 'gpu', 'gpuShroud', 'gpuBack', 'cool', 'coolFan', 'frontFans', 'front', 'roof', 'backPanel', 'exhaust', 'cables', 'door'],
            solo: true,
            idle: { door: 1 },
            turn: { door: DOOR, backPanel: -1.75 },
            movers: {
                door: { pivot: [1.212, 0, -2.20], axis: [0, 1, 0] },
                backPanel: { pivot: [-1.535, 0, -2.22], axis: [0, 1, 0] }
            },
            open: {
                cpu: [1.0, 0, 0], ram: [1.15, 0, 0.30], ssd: [1.0, 0, 0], ssdHeat: [1.45, 0, 0], psu: [1.9, 0, 0.2],
                gpu: [1.9, 0.22, 0], gpuShroud: [1.9, -0.22, 0], gpuBack: [1.9, 0.52, 0],
                cool: [2.0, 0.25, 0], coolFan: [2.0, 0.25, 0.75], exhaust: [0, 0, -0.8],
                frontFans: [0, 0, 0.85], front: [0, 0, 1.75], roof: [0, 0.65, 0]
            },
            reveal: {
                case: ['roof', 'frontFans', 'front'], cables: ['backPanel'], gpu: ['gpu', 'gpuShroud', 'gpuBack'],
                cool: ['cool', 'coolFan'], ssd: ['ssd', 'ssdHeat']
            }
        },
        actions: [
            { levels: [{ v: 0, label: '▶ Allumer le PC' }, { v: 1, label: '■ Éteindre le PC', info: 'Le PC est allumé : les ventilateurs font entrer l\'air frais par l\'avant et sortir l\'air chaud par l\'arrière.' }], menu: true, title: 'Mettre en marche ou arrêter les ventilateurs et les lumières' },
            { label: 'Monter le PC', title: 'Voir l\'ordre de montage, pièce par pièce', seq: BUILD }
        ],
        views: { exhaust: [2.4, 0.2], cables: [1.12, 0.12] },
        focus: { cables: 0.92, case: 1.12, cpu: 0.62, ssd: 0.62, ram: 0.66 },
        title: 'Anatomie d\'un PC gaming',
    };
export default { meta };
