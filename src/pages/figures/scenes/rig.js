/* Schéma « PC complet ». Modèle : public/3d/tour.bin, 1 unité = 100 mm.
   Vitre à gauche (x < 0) et carte mère au fond à droite, comme sur un vrai boîtier. */

// Montage animé : chaque pièce arrive par le côté ouvert, dans l'ordre conseillé.
const STEP = 1.9;
const ORDER = [
    ['mb', ['mb'], '1. Fixe la carte mère sur son plateau.', [-1.8, 0, 0]],
    ['cpu', ['cpu'], '2. Pose le processeur dans son socket, sans forcer.', [-1.5, 0, 0]],
    ['ram', ['ram'], '3. Enfonce les barrettes de RAM jusqu\'au clic.', [-1.5, 0, 0]],
    ['ssd', ['ssd', 'ssdHeat'], '4. Glisse le SSD M.2, visse-le et remets son dissipateur.', [-1.4, 0, 0]],
    ['cool', ['cool', 'coolFan'], '5. Mets la pâte thermique, puis le ventirad.', [-2.0, 0, 0]],
    ['psu', ['psu'], '6. Installe l\'alimentation en bas.', [-2.0, 0, 0]],
    ['cables', ['cables'], '7. Passe les câbles derrière le plateau, puis branche-les.', [0, 0, 0]],
    ['gpu', ['gpu', 'gpuShroud', 'gpuBack'], '8. Enclenche la carte graphique dans le slot PCIe.', [-2.0, 0, 0]]
];
const at = i => 0.7 + i * STEP, END = at(ORDER.length);
const steps = fn => Object.fromEntries(ORDER.flatMap((s, i) => s[1].map((id, k) => [id, fn(s, i, k)])));
const DOOR = -1.75;   // ouverture de la vitre (radians)
const BUILD = {
    dur: END + 4.4,
    appear: steps((s, i, k) => at(i) + k * 0.22),
    // Le cache du bas ne revient qu'une fois l'alimentation en place.
    fondus: { shroud: [[0, 0], [0.5, 1], [at(5) + 1.2, 1], [at(6) + 0.6, 0]] },
    tracks: {
        ...steps((s, i, k) => [[at(i) + k * 0.22, ...s[3], 0], [at(i) + 1.05 + k * 0.22, 0, 0, 0, 0]]),
        door: [[END, 0, 0, 0, 0], [END + 1.5, 0, 0, 0, -DOOR]]
    },
    light: ORDER.map(([id], i) => [at(i) + 0.9, at(i + 1) - 0.1, [id]]),
    say: [[0, 'Le boîtier est vide : on commence.'], ...ORDER.map((s, i) => [at(i), s[2]]), [END, '9. Referme la vitre et allume le PC.']],
    power: [[0, 0], [END + 1.5, 1]]
};

// L'air frais entre par l'avant, passe sur les pièces et ressort par l'arrière.
const AIR = [
    [[0, 1.44, 3.0], [0, 1.44, 2.1], [-0.10, 1.30, 0.9], [-0.23, 1.12, -0.6], [-0.26, 1.22, -1.45], [-0.34, 1.46, -2.05], [-0.36, 1.50, -2.9]],
    [[0, 0.14, 3.0], [0, 0.14, 2.1], [-0.20, 0.42, 1.1], [-0.36, 0.86, 0.1], [-0.28, 1.08, -0.6], [-0.30, 1.30, -1.45], [-0.34, 1.40, -2.05], [-0.32, 1.36, -2.9]]
];

export const meta = {
    modeles: ['tour'],
    aria: 'PC complet en 3D, vitre ouverte : boîtier, carte mère, processeur, ventirad, RAM, SSD, carte graphique, alimentation et câbles.',
    yaw: 0.92, pitch: 0.20, speed: 0.11, pulse: 0.011,
    openView: [1.10, 0.18], zoomOuvert: 1.05,
    pieces: [
        ['case', 'Boîtier et ventilation', "Le boîtier loge les pièces et organise l'air : trois ventilateurs à l'avant font entrer l'air frais, celui de l'arrière l'évacue. Vérifie la taille (ATX, mATX, ITX) et la longueur maxi de la carte graphique.", [-0.75, 2.36, 1.5]],
        ['mb', 'Carte mère', "Elle relie tous les composants : socket du processeur, slots mémoire, PCIe, M.2, alimentation. Son format et son chipset doivent être compatibles avec le CPU et le boîtier.", [0.72, 1.90, -1.35]],
        ['cpu', 'Processeur (sous le ventirad)', "Le processeur exécute les calculs. Il est fixé sur le socket de la carte mère et refroidi par le ventirad posé dessus.", [0.62, 0.96, -1.34]],
        ['cool', 'Ventirad processeur', "Un dissipateur à ailettes et son ventilateur évacuent la chaleur du processeur vers l'arrière du boîtier.", [-0.83, 1.12, -1.1]],
        ['ram', 'Mémoire RAM', "Deux barrettes DDR5 en dual channel : 16 ou 32 Go suffisent pour jouer, 32 Go et plus pour la création.", [0.27, 1.30, -0.37]],
        ['ssd', 'SSD NVMe M.2', "Un SSD au format M.2 fixé directement sur la carte mère : démarrage et chargements rapides, sans câble.", [0.64, 0.48, -0.70]],
        ['gpu', 'Carte graphique', "Elle calcule les images du jeu. Elle se branche sur le slot PCIe x16 et demande un connecteur d'alimentation dédié.", [-0.54, 0.10, 0.30]],
        ['psu', 'Alimentation', "Elle transforme le 230 V en courant continu pour tous les composants. Sa puissance (en watts) dépend surtout du processeur et de la carte graphique.", [-0.84, -1.67, -1.0]],
        ['exhaust', 'Ventilateur arrière', "Il extrait l'air chaud rejeté par le ventirad et la carte graphique.", [-0.34, 1.90, -1.95]],
        ['cables', 'Câbles rangés derrière', "Les câbles passent derrière le plateau de la carte mère, puis ressortent tout près de leur prise. L'air circule mieux devant et le montage reste propre.", [0.50, 0.96, 0.40]]
    ],
    reglages: { pieces: { front: 'case' } },
    trajets: AIR.map(points => ({ part: 'case', when: 'on', count: 5, speed: 0.10, chauffe: true, points })),
    actions: [
        { levels: [{ v: 0, label: 'Allumer le PC' }, { v: 1, label: 'Éteindre le PC', info: 'Le PC est allumé : l\'air frais (bleu) entre par l\'avant et l\'air chaud (rouge) sort par l\'arrière.' }], menu: true, title: 'Mettre en marche ou arrêter les ventilateurs et les lumières' },
        { label: 'Monter le PC', title: 'Voir l\'ordre de montage, pièce par pièce', seq: BUILD }
    ],
    views: { exhaust: [2.6, 0.20], cables: [-1.12, 0.12], psu: [1.05, 0.10], case: [0.70, 0.30], mb: [1.25, 0.12], cool: [1.15, 0.12] },
    focus: { cables: 0.92, case: 1.08, cpu: 0.55, ssd: 0.55, ram: 0.60, cool: 0.70, exhaust: 0.80, psu: 0.86, gpu: 0.84 },
    layers: {
        order: ['case', 'mb', 'ssd', 'ssdHeat', 'cpu', 'ram', 'psu', 'gpu', 'gpuShroud', 'gpuBack', 'cool', 'coolFan', 'frontFans', 'front', 'roof', 'shroud', 'backPanel', 'exhaust', 'cables', 'door'],
        solo: true,
        map: { case: 'case' },
        idle: { door: 1 },
        turn: { door: DOOR, backPanel: 1.75 },
        efface: { shroud: true },
        movers: {
            door: { pivot: [-1.07, 0, -2.10], axis: [0, 1, 0] },
            backPanel: { pivot: [1.08, 0, -2.10], axis: [0, 1, 0] }
        },
        open: {
            cpu: [-1.0, 0, 0], ram: [-1.15, 0, 0.30], ssd: [-1.0, 0, 0], ssdHeat: [-1.45, 0, 0], psu: [-1.9, 0, 0.2],
            gpu: [-1.9, 0.10, 0], gpuShroud: [-1.9, -0.34, 0], gpuBack: [-1.9, 0.42, 0],
            cool: [-2.0, 0.25, 0], coolFan: [-2.0, 0.25, 0.75], exhaust: [0, 0, -0.8],
            frontFans: [0, 0, 0.85], front: [0, 0, 1.75], roof: [0, 0.65, 0]
        },
        reveal: {
            case: ['roof', 'frontFans', 'front'], cables: ['backPanel'], gpu: ['gpu', 'gpuShroud', 'gpuBack'],
            cool: ['cool', 'coolFan'], ssd: ['ssd', 'ssdHeat'], psu: ['psu', 'shroud'], mb: ['gpu', 'gpuShroud', 'gpuBack', 'cool', 'coolFan'], cpu: ['cool', 'coolFan']
        }
    }
};
export default { meta };
