/* Scene 3D "airflow" de la documentation HelPConfig. */
import { Builder, addBox, addCyl, addTube, addFan, addFanDecal, addSeg, decalZ, pinGridZ } from '../engine.js';
import { P, decalX, decalXN, decalY, decalDiscY, decalZN } from '../palette.js';
import { addTowerCase, addFrontFan, addBoard, addTowerCooler, addInstalledGpu, addInstalledPsu, addAio, addCustomLoop, addCables } from './tower-kit.js';

function sceneAirflow(m) {
    const b = new Builder();

    b.part('case', 'Boîtier', "Le boîtier loge les pièces et guide l'air : montants, panneaux, toit ajouré et pieds. Son format (ATX, mATX, ITX) doit correspondre à la carte mère et à la carte graphique.", [0.0, 2.33, 1.60]);
    addTowerCase(b);
    b.part('intake', 'Ventilateurs d\'entrée', "Trois ventilateurs à l'avant aspirent l'air frais (en bleu) et le poussent dans le boîtier. Le débit (en m³/h) et le bruit (en dB) varient selon les modèles.", [0.0, 2.0, 2.2]);
    addFrontFan(b, 1.44);
    addFrontFan(b, 0.16);
    addFrontFan(b, -1.12);

    b.part('mobo', 'Carte mère', "Support de tous les composants, elle reçoit aussi le SSD M.2, la RAM et les cartes d'extension.", [-0.94, 1.36, -1.86]);
    // Carte mère ATX 305 x 244 mm (1 unité = 101,7 mm), même géométrie que tower-kit.js (scène « rig »).
    addBox(b, -1.08, 0.50, -0.90, 0.07, 3.00, 2.40, P.board);              // PCB 305 x 244 mm
    // Blindage E/S (connecteurs arrière), ports USB, réseau et audio sur deux rangées.
    addBox(b, -0.98, 1.74, -1.93, 0.20, 0.44, 0.32, P.dark);
    addBox(b, -0.98, 1.98, -1.93, 0.20, 0.04, 0.32, P.blue);
    addBox(b, -0.877, 1.74, -1.93, 0.02, 0.36, 0.26, P.slate2);
    for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) {
        decalX(b, -0.8655, 1.84 - r * 0.13, -2.01 + i * 0.08, 0.075, 0.055, P.black);
        decalX(b, -0.864, 1.84 - r * 0.13, -2.01 + i * 0.08, 0.04, 0.03, P.gold);
    }
    // Radiateurs VRM (étage d'alimentation) côté connecteurs arrière et au-dessus du socket.
    addBox(b, -1.00, 1.36, -1.87, 0.11, 0.56, 0.18, P.slate);
    decalX(b, -0.944, 1.36, -1.86, 0.42, 0.035, P.blue);
    addBox(b, -1.00, 1.88, -1.20, 0.11, 0.16, 0.70, P.slate);
    for (let i = 0; i < 7; i++) decalX(b, -0.944, 1.88, -1.48 + i * 0.09, 0.12, 0.03, i % 2 ? P.slate2 : P.blue);
    decalX(b, -0.943, 1.88, -1.20, 0.04, 0.60, P.blue);
    // Socket et processeur.
    addBox(b, -1.01, 1.05, -1.45, 0.09, 0.64, 0.64, P.dark);
    addBox(b, -0.955, 1.05, -1.45, 0.035, 0.72, 0.72, P.steel);
    addBox(b, -0.935, 1.05, -1.45, 0.05, 0.46, 0.46, P.silver);
    // Levier du socket.
    addBox(b, -0.93, 1.05, -1.80, 0.03, 0.50, 0.04, P.steel);
    addCyl(b, -0.93, 0.80, -1.80, 0.03, 0.10, 'x', P.steel, { n: 8 });
    addBox(b, -0.93, 1.34, -1.80, 0.05, 0.05, 0.12, P.steel);
    // 4 slots DIMM DDR5 et 2 barrettes (slots A2 et B2) : 133,35 mm de long (1,31 u), 31 mm hors de la carte.
    // Slots DIMM aux cotes de tower-kit.js : corps 1,34 u, levier haut posé dessus (y = 1,43).
    for (let i = 0; i < 4; i++) {
        const sz = -0.62 + i * 0.18;
        addBox(b, -1.00, 0.72, sz, 0.10, 1.34, 0.12, P.dark);
        addBox(b, -1.00, 1.43, sz, 0.11, 0.09, 0.09, i % 2 ? P.light : P.blue);
        addBox(b, -1.00, 0.72, sz - 0.075, 0.12, 0.10, 0.03, P.steel);
        addBox(b, -1.00, 0.72, sz + 0.075, 0.12, 0.10, 0.03, P.steel);
    }
    for (const sz of [-0.44, -0.08]) {
        addBox(b, -0.88, 0.72, sz, 0.32, 1.31, 0.05, P.pcb);
        addBox(b, -0.88, 0.72, sz, 0.31, 1.25, 0.085, P.ice);
        addBox(b, -0.88, 1.31, sz, 0.32, 0.07, 0.13, P.blue);
        addBox(b, -0.88, 1.36, sz, 0.32, 0.03, 0.155, P.pale);
    }
    // Chipset et son dissipateur.
    addBox(b, -0.99, -0.50, -1.40, 0.10, 0.50, 0.50, P.slate);
    decalX(b, -0.938, -0.50, -1.40, 0.32, 0.32, P.blue);
    decalX(b, -0.937, -0.50, -1.40, 0.16, 0.16, P.pale);
    for (let i = 0; i < 5; i++) decalX(b, -0.936, -0.50, -1.56 + i * 0.08, 0.28, 0.03, P.slate2);
    // Logement SSD M.2 (avec vis) et slot PCIe x16 de 89 mm (norme PCIe).
    addBox(b, -0.99, -0.08, -1.40, 0.09, 0.24, 0.95, P.slate2);
    decalX(b, -0.944, -0.08, -1.30, 0.16, 0.48, P.blue);
    decalX(b, -0.943, -0.08, -1.44, 0.09, 0.16, P.pale);
    addCyl(b, -0.99, -0.08, -0.90, 0.03, 0.03, 'x', P.steel, { n: 8, capColor: P.slate2 });
    addBox(b, -1.02, -0.84, -1.42, 0.08, 0.12, 0.89, P.silver);
    decalX(b, -0.9785, -0.84, -1.30, 0.05, 0.34, P.gold);
    // Connecteur d'alimentation 24 broches (53 mm) et connecteur processeur 8 broches.
    addBox(b, -0.99, 0.55, 0.20, 0.15, 0.53, 0.14, P.dark);
    decalX(b, -0.914, 0.55, 0.20, 0.42, 0.055, P.slate2);
    decalX(b, -0.9125, 0.55, 0.20, 0.42, 0.03, P.gold);
    addBox(b, -1.00, 1.92, -1.66, 0.12, 0.10, 0.22, P.dark);
    decalX(b, -0.938, 1.92, -1.66, 0.06, 0.16, P.black);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {
        decalX(b, -0.937, 1.90 + j * 0.04, -1.74 + i * 0.05, 0.025, 0.025, P.gold);
    }
    // Bobines et condensateurs autour du socket, pile CMOS, ports SATA et en-têtes.
    for (let i = 0; i < 5; i++) {
        const cz = -1.70 + i * 0.13;
        addBox(b, -1.00, 1.50, cz, 0.10, 0.10, 0.10, P.dark);
        decalX(b, -0.948, 1.50, cz, 0.06, 0.06, P.gold);
    }
    for (let i = 0; i < 4; i++) addCyl(b, -0.99, 1.30, -1.05 + i * 0.10, 0.035, 0.10, 'x', P.slate2, { n: 10, capColor: P.silver });
    addCyl(b, -0.99, 0.15, -1.75, 0.11, 0.035, 'x', P.silver, { n: 18, capColor: P.steel });
    decalX(b, -0.971, 0.15, -1.75, 0.08, 0.08, P.blue);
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
    addBox(b, -1.00, -0.85, 0.10, 0.10, 0.14, 0.40, P.dark);
    for (let i = 0; i < 5; i++) decalX(b, -0.948, -0.85, -0.05 + i * 0.07, 0.03, 0.03, P.gold);
    for (const az of [-0.55, -0.45, -0.35, -0.25]) addCyl(b, -0.99, -0.92, az, 0.03, 0.09, 'x', P.slate2, { n: 10, capColor: P.gold });
    // Vis de fixation de la carte mère et pistes décoratives.
    for (const [sy, sz] of [[1.92, -2.0], [1.92, 0.2], [-0.92, -2.0], [-0.92, 0.2], [0.5, -2.0], [0.5, 0.2]]) {
        addCyl(b, -1.04, sy, sz, 0.04, 0.02, 'x', P.steel, { n: 10, capColor: P.slate2 });
    }
    decalX(b, -1.0445, 0.30, -0.90, 0.025, 0.50, P.board2);
    decalX(b, -1.0445, 1.20, -0.90, 0.025, 0.40, P.board2);
    decalX(b, -1.0445, -0.30, -0.70, 0.025, 0.60, P.board2);
    decalX(b, -1.0445, 0.90, -0.30, 0.025, 0.40, P.board2);

    b.part('gpu', 'Carte graphique', "Elle chauffe beaucoup : ses ventilateurs prennent l'air frais par le bas et le rejettent sur les côtés et vers l'arrière.", [0.30, -0.82, 0.42]);
    addInstalledGpu(b);

    b.part('psu', "Alimentation", "Son ventilateur prend l'air frais sous le boîtier et l'évacue derrière par la grille arrière : elle ne participe pas au refroidissement du reste du PC.", [0.47, -1.82, -1.0]);
    addInstalledPsu(b);
    addCables(b);
    // Grille d'évacuation de l'alimentation sur la face arrière du boîtier.
    decalZN(b, -0.30, -1.82, -2.2685, 1.05, 0.52, P.dark);
    for (let i = 0; i < 5; i++) decalZN(b, -0.30, -2.02 + i * 0.10, -2.2695, 0.95, 0.035, P.slate);

    const coolDesc = m === 'aqua'
        ? "Le watercooling custom (aqua) fait circuler le liquide entre le bloc du processeur, le radiateur du toit et le réservoir-pompe : la chaleur s'évacue par le haut."
        : m === 'aio'
            ? "Le watercooling AIO transporte la chaleur du processeur par deux tubes jusqu'à un radiateur monté sur le toit, ventilé vers l'extérieur."
            : "Le ventirad aspire l'air frais, le fait passer entre ses ailettes pour refroidir le processeur, puis l'air chaud part vers l'arrière.";
    b.part('cpu', "Refroidissement CPU", coolDesc,
        m === 'aqua' ? [0.60, -1.35, 0.40] : m === 'aio' ? [-0.25, 2.0, 0.5] : [-0.16, 1.63, -0.74]);
    if (m === 'aqua') addCustomLoop(b); else if (m === 'aio') addAio(b); else addTowerCooler(b, 1.05, -1.45);

    b.part('exhaust', 'Extraction de l\'air chaud', "Le ventilateur arrière et le ventilateur du toit (ou le radiateur sur le toit en AIO et en watercooling custom) évacuent l'air chaud. L'air entre par l'avant ou le bas, il sort par l'arrière et le haut.", [-0.16, 1.20, -2.23]);
    // Ventilateur d'extraction 120 mm à plat sur la face intérieure du panneau arrière (z = -2,2225).
    addFanDecal(b, -0.16, 1.20, -2.2225, 0.47, 'z', 1, {
        square: true, depth: 0.20, blades: 9,
        frame: P.dark, blade: P.red, cap: P.red, screw: P.slate2
    });
    // Ventilateur d'extraction 120 mm du toit, sous la grille ajourée (mode ventirad uniquement).
    if (m === 'air') {
        addFan(b, -0.10, 2.10, 0.85, 0.47, 'y', {
            square: true, thick: 0.14, depth: 0.10, blades: 9,
            frame: P.dark, blade: P.red, cap: P.red, screw: P.slate2
        });
    }

    // Trajets de l'air : bleu = air frais aspiré, rouge = air chaud évacué (arrière et toit).
    // Chaque trajet appartient à la pièce qu'il traverse pour rester lisible quand on sélectionne une pièce.
    b.part('intake');
    // Entrée par le ventilateur avant du bas, aspirée par la carte graphique.
    b.path([[0, -1.12, 2.62], [0, -1.12, 1.9], [-0.1, -1.16, 1.0], [-0.25, -1.16, 0.1], [0.0, -0.75, -1.05]], P.blue, { count: 5, speed: 0.13 });
    if (m === 'air') {
        // Entrée par le ventilateur avant du milieu, dirigée vers le ventirad.
        b.path([[0, 0.16, 2.62], [0, 0.16, 1.9], [-0.15, 0.32, 1.0], [-0.42, 0.7, 0.15], [-0.4, 0.98, -0.65], [-0.16, 1.05, -1.05]], P.blue, { count: 5, speed: 0.15 });
        // Entrée par le ventilateur avant du haut, évacuée par le ventilateur du toit.
        b.path([[0, 1.44, 2.62], [0, 1.44, 1.9], [-0.05, 1.62, 1.05], [-0.1, 1.78, 0.6], [-0.1, 2.0, 0.85]], P.blue, { count: 5, speed: 0.14 });
    } else {
        // Entrées par les ventilateurs avant du milieu et du haut, aspirées par le radiateur du toit.
        b.path([[0, 0.16, 2.62], [0, 0.16, 1.9], [-0.2, 0.34, 1.0], [-0.48, 0.72, 0.15], [-0.44, 0.98, -0.8], [-0.35, 1.35, -1.3], [-0.28, 1.7, -1.25], [-0.25, 1.95, -0.95]], P.blue, { count: 5, speed: 0.15 });
        b.path([[0, 1.44, 2.62], [0, 1.44, 1.9], [-0.08, 1.6, 1.05], [-0.2, 1.78, 0.35], [-0.25, 1.95, 0.15]], P.blue, { count: 5, speed: 0.14 });
    }
    // Air frais aspiré par le bas à travers la carte graphique (bleu), puis air chaud rejeté vers l'arrière (rouge).
    b.part('gpu');
    b.path([[-0.32, -2.05, 0.35], [-0.32, -1.45, 0.25], [-0.32, -1.05, 0.0], [-0.25, -0.95, -0.8]], P.blue, { count: 4, speed: 0.12 });
    b.path([[-0.25, -0.95, -0.8], [-0.1, -0.55, -1.55], [0.0, 0.35, -1.95], [0.02, 1.05, -2.45], [0.02, 1.25, -2.55]], P.red, { count: 4, speed: 0.12 });
    // Air frais de l'alimentation : entrée sous le boîtier, sortie par la grille arrière (hors du boîtier, reste bleu).
    b.part('psu');
    b.path([[-0.30, -2.38, -0.55], [-0.30, -2.28, -0.85], [-0.30, -1.98, -1.15], [-0.30, -1.82, -1.65], [-0.30, -1.82, -2.55]], P.blue, { count: 3, speed: 0.11 });
    // Air chaud évacué par l'arrière (ventirad) et par le toit (ventilateur du toit ou radiateur).
    b.part('exhaust');
    if (m === 'air') {
        b.path([[-0.16, 1.05, -1.05], [-0.12, 1.18, -1.75], [0.02, 1.28, -2.55]], P.red, { count: 3, speed: 0.15 });
        b.path([[-0.1, 2.0, 0.85], [-0.1, 2.35, 0.85], [-0.1, 2.75, 0.85]], P.red, { count: 3, speed: 0.14 });
    } else {
        b.path([[-0.25, 1.95, -0.95], [-0.25, 2.25, -0.95], [-0.25, 2.75, -0.95]], P.red, { count: 3, speed: 0.16 });
        b.path([[-0.25, 1.95, 0.15], [-0.25, 2.25, 0.15], [-0.25, 2.75, 0.15]], P.red, { count: 3, speed: 0.16 });
    }
    return { b };
}

export const meta = {
        build: m => sceneAirflow(m), defaultMode: 'air', animate: true,
        toggle: {
            a: 'air', b: 'aio', initial: 'Watercooling AIO', alt: 'Ventirad',
            states: [
                { mode: 'air', label: 'Watercooling AIO' },
                { mode: 'aio', label: 'Watercooling custom (aqua)' },
                { mode: 'aqua', label: 'Ventirad' }
            ],
            title: 'Basculer entre ventirad, watercooling AIO et watercooling custom (aqua)'
        },
        aria: 'Circulation de l\'air dans un boîtier de PC en 3D, avec un ventirad, un watercooling AIO ou un watercooling custom (aqua).',
        yaw: -0.92, pitch: 0.24, zoom: 1.12, autoRotate: false, speed: 0.09,
        layers: {
            order: ['case', 'front', 'intake', 'mobo', 'psu', 'gpu', 'gpuShroud', 'gpuBack', 'cpu', 'coolFan', 'roof', 'exhaust'],
            solo: true,
            open: {
                front: [0, 0, 1.75], intake: [0, 0, 0.9], psu: [1.9, 0, 0.2], cpu: [2.0, 0.25, 0], coolFan: [2.0, 0.25, 0.75],
                gpu: [1.9, 0.22, 0], gpuShroud: [1.9, -0.22, 0], gpuBack: [1.9, 0.52, 0], roof: [0, 0.65, 0], exhaust: [0, 0, -0.8]
            },
            reveal: {
                case: ['front', 'roof'], intake: ['intake', 'front'], gpu: ['gpu', 'gpuShroud', 'gpuBack'],
                cpu: ['cpu', 'coolFan'], exhaust: ['exhaust', 'roof']
            }
        },
        views: { exhaust: [2.4, 0.2] },
        focus: { case: 1.12, intake: 1.05 },
        actions: [{
            levels: [{ v: 0, label: '▶ Allumer' }, { v: 1, label: '▶ Passer en turbo' }, { v: 2.4, label: '■ Arrêter' }],
            title: 'Changer la vitesse des ventilateurs et de l\'air'
        }],
        title: 'Flux d\'air dans le boîtier',
        help: 'Bleu : air frais. Rouge : air chaud. Touche une pièce pour voir son rôle.',
    };
export default { meta };
