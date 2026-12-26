/* Schéma « carte mère ». Modèle : public/3d/carte.bin, 1 unité = 100 mm.
   Carte ATX de 244 × 305 mm posée à plat (x : de l'arrière vers l'avant, z : du haut vers le bas). */

// Trajet lumineux allumé seulement pendant une étape de « Suivre les données ».
const trajet = (part, from, to, ton, points) => ({ part, when: 'seq', from, to, count: 6, speed: 0.5, ton, points });

export const meta = {
    modeles: ['carte'],
    aria: 'Carte mère ATX en 3D : ports arrière, étages d\'alimentation, socket du processeur, quatre slots mémoire, emplacement M.2 avec dissipateur, slots PCIe, chipset, connecteurs d\'alimentation, zone audio et connecteurs internes.',
    yaw: 0, pitch: 1.08, speed: 0.1, pulse: 0.011, sol: 0.8,
    openView: [-0.55, 0.50],
    focus: { atx: 1, vrm: 0.72, socket: 0.56, ram: 0.62, m2: 0.66, pcie: 0.66, chipset: 0.60, power: 0.70, audio: 0.40, headers: 0.62, components: 0.70, io: 0.66 },
    vise: { audio: 0.8 },
    views: { io: [1.05, 0.50], vrm: [-0.40, 0.66], m2: [-0.35, 0.70], chipset: [-0.45, 0.66], socket: [-0.35, 0.80], ram: [-0.45, 0.70], pcie: [-0.30, 0.72], power: [-0.60, 0.70], audio: [0.30, 0.86], headers: [-0.35, 0.66], components: [-0.30, 0.80] },
    pieces: [
        ['atx', 'Format ATX et fixations', "La carte mère ATX mesure 244 mm de profondeur (de l'arrière vers l'avant) sur 305 mm de haut. Elle se fixe au boîtier par 9 points (vis sur entretoises). Le format doit correspondre au boîtier (ATX, mATX, ITX).", [-1.05, 0.02, 1.40]],
        ['io', 'Ports arrière', "Les ports arrière (USB, Ethernet, audio, vidéo) sont regroupés sous un capot, côté arrière du boîtier. Ils sont directement reliés au processeur ou au chipset.", [-1.02, 0.44, -0.40]],
        ['vrm', 'Étages d\'alimentation (VRM)', "Les radiateurs VRM refroidissent les étages qui transforment le 12 V en tension stable pour le processeur. Ils comptent surtout avec un processeur qui consomme beaucoup.", [-0.13, 0.26, -1.24]],
        ['socket', 'Socket processeur', "Le socket reçoit le CPU. Son nom (AM5, LGA1851…) doit correspondre à celui du processeur choisi. Le levier métallique verrouille le processeur.", [-0.26, 0.08, -0.62]],
        ['ram', 'Slots mémoire (DIMM)', "Quatre slots DIMM pour la RAM du PC fixe : deux barrettes suffisent pour le jeu. Les repères de slot (A2, B2) guident le montage en dual channel. Les barrettes SODIMM des portables ne rentrent pas ici.", [0.53, 0.19, -0.20]],
        ['m2', 'Emplacement M.2', "Le slot M.2 (clé M) reçoit un SSD NVMe au format 2280, posé à plat sur la carte mère : jusqu'à 14 Go/s et aucun câble. Un dissipateur métallique le recouvre.", [0, 0.09, 0.02]],
        ['pcie', 'Slots PCIe', "Le slot PCIe x16 (renforcé en métal) accueille la carte graphique. Les autres slots servent aux cartes d'extension (Wi-Fi, son, stockage…).", [-0.36, 0.12, 0.24]],
        ['chipset', 'Chipset (PCH)', "Le chipset gère les périphériques lents : SATA, USB, réseau. Son radiateur est souvent passif, sans ventilateur.", [0.74, 0.13, 0.86]],
        ['power', 'Connecteurs d\'alimentation', "Le 24 broches alimente la carte mère, les connecteurs 8 broches (EPS) alimentent le processeur. Ils viennent tous de l'alimentation.", [1.13, 0.13, -0.46]],
        ['audio', 'Zone audio', "La zone audio est isolée du reste de la carte pour éviter les parasites : une puce qui fabrique le son et huit condensateurs dorés qui le gardent propre. Elle alimente les prises jack à l'arrière.", [-1.13, 0.02, 0.83]],
        ['headers', 'Connecteurs internes', "Les connecteurs internes relient les disques SATA, les ports USB de façade, le bouton du boîtier, le casque et la pile CMOS qui garde l'heure et les réglages du BIOS.", [0.84, 0.08, 1.46]],
        ['components', 'Petits composants', "Condensateurs, résistances et petites puces sont soudés directement sur la carte mère. Ils filtrent l'alimentation et relient les circuits entre eux.", [0.27, 0.05, 0.66]]
    ],
    trajets: [
        trajet('power', 0.4, 3.4, 'courant', [[1.13, 0.22, -0.46], [0.95, 0.46, -0.95], [0.42, 0.52, -1.25], [-0.13, 0.44, -1.20], [-0.24, 0.16, -0.70]]),
        trajet('ram', 3.4, 6.4, 'donnees', [[-0.20, 0.16, -0.62], [0.14, 0.42, -0.56], [0.48, 0.24, -0.50]]),
        trajet('pcie', 6.4, 9.4, 'ecrit', [[-0.28, 0.16, -0.50], [-0.36, 0.42, -0.12], [-0.36, 0.18, 0.24]]),
        trajet('m2', 9.4, 12.4, 'donnees', [[0.20, 0.16, 0.02], [0.02, 0.36, -0.18], [-0.20, 0.16, -0.50]]),
        trajet('chipset', 12.4, 15.4, 'violet', [[-0.16, 0.16, -0.52], [0.30, 0.52, 0.15], [0.74, 0.20, 0.84]]),
        trajet('io', 15.4, 18.0, 'violet', [[0.70, 0.20, 0.82], [0.0, 0.76, 0.25], [-0.85, 0.66, -0.35], [-1.34, 0.30, -0.45]])
    ],
    actions: [{
        label: 'Suivre les données', title: 'Voir le courant et les données circuler entre les pièces',
        seq: {
            dur: 18.2,
            say: [
                [0, 'Le courant arrive par le 24 broches, et les VRM le règlent pour le processeur.'],
                [3.4, 'Le processeur échange sans arrêt avec la RAM.'],
                [6.4, 'Le slot PCIe x16 relie la carte graphique directement au processeur.'],
                [9.4, 'Le SSD M.2 envoie les fichiers au processeur.'],
                [12.4, 'Le chipset gère les périphériques plus lents.'],
                [15.4, 'Il relie aussi les ports arrière : USB, réseau, son.']
            ],
            light: [[0.4, 3.4, ['power', 'vrm']], [3.4, 6.4, ['ram', 'socket']], [6.4, 9.4, ['pcie', 'socket']], [9.4, 12.4, ['m2', 'socket']], [12.4, 15.4, ['chipset', 'socket']], [15.4, 18, ['io', 'chipset']]]
        }
    }],
    layers: {
        order: ['atx', 'components', 'headers', 'audio', 'socket', 'ram', 'pcie', 'power', 'm2Heat', 'chipHeat', 'vrmHeat', 'io'],
        map: { vrm: 'atx', m2: 'atx', chipset: 'atx' },
        solo: true,
        open: {
            io: [0, 0.62, 0], vrmHeat: [0, 0.55, 0], socket: [0, 0.34, 0], ram: [0, 0.42, 0], m2Heat: [0, 0.36, 0], pcie: [0, 0.30, 0],
            chipHeat: [0, 0.45, 0], power: [0, 0.34, 0], audio: [0, 0.26, 0], headers: [0, 0.22, 0], components: [0, 0.10, 0]
        },
        reveal: { vrm: ['vrmHeat'], m2: ['m2Heat'], chipset: ['chipHeat'], atx: [] }
    }
};
export default { meta };
