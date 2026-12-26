/* Schéma « flux d'air ». Modèles : public/3d/tour.bin, avec le ventirad d'origine,
   ou à la place un watercooling (aio.bin, aqua.bin : tout est dans la couche « eau »). 1 unité = 100 mm. */
const TOIT = m => m !== 'air';

// L'air frais (bleu) devient chaud (rouge) après être passé sur la pièce.
const filet = (part, points, plus = {}) => ({ part, points, count: 6, speed: 0.115, ...plus });

// Le liquide : des points qui courent à la surface des tubes et montrent le sens.
const CIRCUIT = ['reservoir', 'bloc', 'radiateur', 'tubes'];
const liquide = (points, ton, count) => ({ part: CIRCUIT, couche: 'eau', points, ton, count, speed: 0.16 });
const LIQUIDE = {
    aio: [
        liquide([[0.38, 1.24, -0.64], [0.26, 1.24, -0.48], [-0.07, 1.26, -0.14], [-0.21, 1.34, 0.34], [-0.27, 1.58, 0.80], [-0.27, 1.76, 0.92], [-0.27, 1.92, 0.92]], 'chaud', 4),
        liquide([[-0.63, 1.92, 0.92], [-0.63, 1.76, 0.92], [-0.64, 1.46, 0.90], [-0.43, 1.06, 0.46], [-0.15, 1.00, -0.12], [0.26, 1.00, -0.46], [0.38, 1.00, -0.64]], 'froid', 4)
    ],
    aqua: [
        liquide([[-0.27, -0.78, 0.97], [-0.27, 0.0, 0.97], [-0.27, 0.86, 0.96], [-0.27, 0.99, 0.80], [-0.27, 0.99, 0.0], [-0.27, 0.99, -1.06]], 'clair', 5),
        liquide([[-0.27, 1.25, -1.06], [-0.27, 1.25, 0.0], [-0.27, 1.25, 0.74], [-0.27, 1.38, 0.89], [-0.27, 1.92, 0.89]], 'clair', 4),
        liquide([[-0.63, 1.92, 0.89], [-0.63, 1.60, 0.92], [-0.63, 1.51, 1.08], [-0.63, 1.40, 1.26], [-0.63, 0.86, 1.26]], 'clair', 2)
    ]
};

function trajets(m) {
    // Watercooling : l'air contourne le circuit pour ne pas le cacher.
    if (TOIT(m)) return [
        filet('gpu', [[0, -1.16, 3.0], [0, -1.12, 2.1], [-0.05, -0.92, 1.2], [0.05, -0.55, 0.35], [0.05, -0.10, -0.35], [-0.45, 0.30, -0.95], [-0.55, 0.62, -1.62], [-0.44, 1.20, -2.05], [-0.42, 1.30, -2.95]], { chauffe: true }),
        filet('intake', [[0, 1.44, 3.0], [0, 1.44, 2.1], [-0.30, 1.48, 1.3], [-0.46, 1.62, 0.55], [-0.36, 1.95, 0.18], [-0.36, 2.45, 0.18], [-0.36, 3.10, 0.18]], { chauffe: true }),
        filet('radiateur', [[-0.46, 1.66, 0.10], [-0.50, 1.64, -0.55], [-0.38, 1.95, -1.06], [-0.36, 2.45, -1.06], [-0.36, 3.10, -1.06]], { count: 4, chauffe: true }),
        ...LIQUIDE[m]
    ];
    return [
        // Ventilateur du bas : l'air passe sur la carte graphique, puis ressort par l'arrière.
        filet('gpu', [[0, -1.16, 3.0], [0, -1.12, 2.1], [-0.05, -0.92, 1.2], [0.05, -0.55, 0.35], [0.05, -0.10, -0.35], [-0.45, 0.35, -0.95], [-0.62, 0.95, -1.50], [-0.42, 1.30, -2.05], [-0.42, 1.30, -2.95]], { chauffe: true }),
        // L'alimentation respire seule : air pris sous le boîtier, rejeté derrière.
        filet('psu', [[-0.10, -2.62, -0.75], [-0.10, -2.30, -1.10], [-0.10, -1.85, -1.40], [0.14, -1.66, -1.95], [0.16, -1.62, -2.95]], { count: 4, chauffe: true }),
        filet('intake', [[0, 1.44, 3.0], [0, 1.44, 2.1], [-0.10, 1.34, 1.0], [-0.23, 1.18, -0.45], [-0.23, 1.14, -1.10], [-0.30, 1.38, -1.75], [-0.34, 1.52, -2.15], [-0.34, 1.56, -2.95]], { chauffe: true }),
        filet('intake', [[0, 0.14, 3.0], [0, 0.14, 2.1], [-0.20, 0.45, 1.1], [-0.36, 0.86, 0.1], [-0.30, 1.04, -0.55], [-0.26, 1.06, -1.15], [-0.32, 1.32, -1.80], [-0.34, 1.42, -2.95]], { chauffe: true })
    ];
}

// Fiches du refroidissement. Pour le montage sur mesure, les numéros suivent le trajet du liquide.
const FROID = {
    air: [['cpu', 'Ventirad du processeur', "Le ventirad pousse l'air frais entre ses ailettes pour refroidir le processeur, puis l'air chaud part vers l'arrière.", [-0.83, 1.12, -1.1]]],
    aio: [
        ['bloc', 'Bloc-pompe', "Posé sur le processeur. Sa plaque de cuivre prend la chaleur, et la pompe cachée dedans fait tourner le liquide. Tout est déjà rempli et prêt à monter.", [0.24, 1.12, -1.16]],
        ['tubes', 'Tubes', "Un tube emmène le liquide chaud vers le radiateur (points rouges), l'autre le ramène refroidi (points bleus). Ils sont fermés en usine : rien à remplir.", [-0.40, 1.06, 0.44]],
        ['radiateur', 'Radiateur', "Le liquide chaud passe entre ses ailettes, et ses deux ventilateurs soufflent la chaleur dehors, par le toit. Vérifie que ton boîtier accepte sa taille : ici, 240 mm.", [-0.96, 2.16, -0.6]]
    ],
    aqua: [
        ['reservoir', '1. Réservoir et pompe', "Le réservoir garde le liquide. En dessous, la pompe le pousse vers le processeur. C'est par ici qu'on remplit le circuit.", [-0.62, 0.0, 1.25]],
        ['bloc', '2. Bloc du processeur', "Posé sur le processeur. Le liquide arrive froid (en bleu), prend la chaleur, puis repart chaud (en rouge).", [0.40, 1.12, -1.16]],
        ['radiateur', '3. Radiateur', "Le liquide chaud passe entre ses ailettes. Ses deux ventilateurs soufflent la chaleur dehors, par le toit, et le liquide repart froid vers le réservoir.", [-0.96, 2.16, -0.6]],
        ['tubes', 'Tubes sur mesure', "Chaque pièce s'achète et se monte à part : il faut couper les tubes, visser les raccords, remplir, puis changer le liquide de temps en temps. Les couleurs montrent le chaud et le froid : en vrai, le liquide n'a qu'une couleur.", [-0.26, 1.25, 0.10]]
    ]
};
const AIDE = {
    air: "En bleu, l'air frais. En rouge, l'air chaud. Touche une pièce pour voir son rôle.",
    aio: "Le liquide prend la chaleur au processeur (en rouge), le radiateur la souffle dehors par le toit, et le liquide revient froid (en bleu).",
    aqua: "Suis le liquide : 1. la pompe l'envoie, 2. il prend la chaleur du processeur et devient rouge, 3. le radiateur le refroidit et il redevient bleu."
};

export const meta = {
    modeles: m => (TOIT(m) ? ['tour', m] : ['tour']),
    modes: [['air', 'Ventirad'], ['aio', 'Watercooling AIO'], ['aqua', 'Custom']],
    modesTitre: 'Refroidissement du processeur',
    aria: 'Circulation de l\'air dans un boîtier de PC en 3D, avec un ventirad, un watercooling AIO ou un watercooling custom.',
    speed: 0.09, pulse: 0.013,
    openView: [1.10, 0.18], zoomOuvert: 1.05,
    // En watercooling, on regarde plus de côté : la pompe, les tubes et le réservoir sont bien en face.
    vue: m => (TOIT(m) ? [1.22, 0.13] : [0.92, 0.20]),
    ensembles: [CIRCUIT],
    // La vitre est retirée. En watercooling, le ventirad laisse sa place au circuit d'eau.
    reglages: m => ({
        sans: TOIT(m) ? ['door', 'cool', 'coolFan'] : ['door'],
        pieces: { front: 'intake', mb: 'mobo', ssd: 'mobo', ram: 'mobo', cpu: 'mobo', cool: 'cpu', cables: 'case' },
        couches: { frontFans: 'intake', mb: 'mobo', ssd: 'mobo', ssdHeat: 'mobo', cpu: 'mobo', ram: 'mobo', cool: 'cpu' }
    }),
    pieces: m => [
        ...(TOIT(m) ? FROID[m] : []),
        ['case', 'Boîtier', "Le boîtier loge les pièces et guide l'air : façade et toit ajourés, filtres, panneaux. Son format (ATX, mATX, ITX) doit correspondre à la carte mère et à la carte graphique.", [-0.75, 2.36, 1.5]],
        ['intake', 'Ventilateurs d\'entrée', "Trois ventilateurs à l'avant aspirent l'air frais (en bleu) et le poussent dans le boîtier. Le débit (en m³/h) et le bruit (en dB) varient selon les modèles.", [-0.50, 1.44, 2.05]],
        ['mobo', 'Carte mère', "Support de tous les composants, elle reçoit aussi le SSD M.2, la RAM et les cartes d'extension.", [0.72, 1.90, -1.35]],
        ['gpu', 'Carte graphique', "Elle chauffe beaucoup : ses ventilateurs prennent l'air frais par le bas et rejettent l'air chaud sur les côtés et vers l'arrière.", [-0.54, 0.10, 0.30]],
        ['psu', 'Alimentation', "Son ventilateur prend l'air frais sous le boîtier et l'évacue derrière : elle ne participe pas au refroidissement du reste du PC.", [-0.84, -1.67, -1.0]],
        ...(TOIT(m) ? [] : FROID[m]),
        ['exhaust', 'Sortie de l\'air chaud', TOIT(m)
            ? "Le radiateur du toit et le ventilateur arrière évacuent l'air chaud. L'air entre par l'avant ou le bas, il sort par l'arrière et le haut."
            : "Le ventilateur arrière évacue l'air chaud du ventirad et de la carte graphique. L'air entre par l'avant ou le bas, il sort par l'arrière.", [-0.34, 1.90, -1.95]]
    ].filter(q => !TOIT(m) || !['case', 'mobo', 'psu'].includes(q[0])),   // watercooling : moins de noms, le circuit se lit mieux
    trajets,
    layers: {
        order: ['case', 'mobo', 'psu', 'gpu', 'gpuShroud', 'gpuBack', 'cpu', 'coolFan', 'eau', 'intake', 'front', 'roof', 'shroud', 'exhaust'],
        solo: true,
        map: { case: 'case', intake: 'intake', mobo: 'mobo', cpu: 'cpu' },
        turn: { backPanel: 1.75 },
        efface: { shroud: true },
        open: {
            front: [0, 0, 1.75], intake: [0, 0, 0.9], psu: [-1.9, 0, 0.2], cpu: [-2.0, 0.25, 0], coolFan: [-2.0, 0.25, 0.75], eau: [-3.0, 0.2, 0],
            gpu: [-1.9, 0.10, 0], gpuShroud: [-1.9, -0.34, 0], gpuBack: [-1.9, 0.42, 0], roof: [0, 1.25, 0], exhaust: [0, 0, -0.8]
        },
        reveal: {
            case: ['front', 'roof'], intake: ['intake', 'front'], gpu: ['gpu', 'gpuShroud', 'gpuBack'], psu: ['psu', 'shroud'],
            cpu: ['cpu', 'coolFan'], reservoir: ['eau'], bloc: ['eau'], radiateur: ['eau'], tubes: ['eau'], exhaust: ['exhaust'], mobo: []
        },
        // Circuit d'eau choisi : il sort d'un seul bloc devant le boîtier.
        pour: Object.fromEntries(CIRCUIT.map(id => [id, { eau: [-1.9, 0.1, 0] }]))
    },
    views: { exhaust: [2.6, 0.20], psu: [1.05, 0.10], intake: [0.60, 0.16], radiateur: [0.95, 0.46], bloc: [1.35, 0.14], tubes: [1.20, 0.20], reservoir: [1.10, 0.16] },
    focus: { case: 1.12, intake: 1.0, radiateur: 1.12, reservoir: 1.0 },
    actions: [{
        levels: [{ v: 0, label: 'Allumer' }, { v: 1, label: 'Passer en turbo' }, { v: 2.4, label: 'Arrêter' }],
        title: 'Changer la vitesse des ventilateurs et de l\'air'
    }],
    help: m => AIDE[m]
};
export default { meta };
