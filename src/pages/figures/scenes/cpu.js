/* Schéma « processeur ». Modèle : public/3d/cpu.bin, 1 unité = 37,7 mm.
   Processeur de 40 mm posé dans son socket, sur un morceau de carte mère. */

// Trajet du processeur pendant la pose : il monte, attend, puis redescend bien droit.
const POSE = [[1.9, 0, 0, 0], [3.0, 0, 1.15, 0], [4.4, 0, 1.15, 0], [5.8, 0, 0, 0]];

export const meta = {
    modeles: ['cpu'],
    aria: 'Anatomie d\'un processeur en 3D : socket, substrat et composants soudés, puces de cœurs et de cache, capot métallique et pâte thermique.',
    yaw: -0.62, pitch: 0.50, speed: 0.13, zoom: 1.18,
    openView: [-0.62, 0.30],
    views: { socket: [-0.55, 0.62], sub: [-0.55, 0.52], die: [-0.55, 0.62], ihs: [-0.55, 0.50], paste: [-0.55, 0.62] },
    focus: { socket: 0.72, sub: 0.64, die: 0.60, ihs: 0.58, paste: 0.54 },
    pieces: [
        ['socket', 'Socket (carte mère)', "Le socket accueille le processeur : AM4, AM5, LGA1700 ou LGA1851. Il doit correspondre à la carte mère.", [0.74, 0.12, 0.74]],
        ['sub', 'Substrat et contacts', "Le circuit imprimé du processeur : des milliers de contacts dessous (pads ou broches) relient le CPU au socket, et de petits composants soudés l'entourent.", [0.42, 0.11, 0.42]],
        ['die', 'Die : cœurs et cache', "Sous le capot : les puces des cœurs (calcul et cache L2/L3, jusqu'à 3D V-Cache) et le contrôleur d'E/S (mémoire, PCIe, graphique intégré).", [-0.17, 0.12, 0]],
        ['ihs', 'Capot (IHS)', "Le capot métallique protège la puce et répartit la chaleur vers le refroidisseur. Sa face supérieure reçoit la pâte thermique.", [0.30, 0.22, 0.30]],
        ['paste', 'Pâte thermique', "Appliquée entre le processeur et le refroidisseur, elle comble les micro-espaces et améliore le transfert de chaleur. Une noisette ou une ligne suffit : la pression l'étale, et le surplus déborde sans rien apporter.", [0, 0.24, 0]]
    ],
    actions: [{
        label: 'Installer le processeur', title: 'Voir la pose du processeur, étape par étape',
        seq: {
            dur: 11.4, cam: [1.1, 0.28, [-0.62, 0.42]],
            tracks: {
                lever: [[0.1, 0, 0, 0, 0], [1.1, 0, 0, 0, -1.9], [6.9, 0, 0, 0, -1.9], [7.8, 0, 0, 0, 0]],
                frame: [[1.0, 0, 0, 0, 0], [1.9, 0, 0, 0, 1.9], [6.0, 0, 0, 0, 1.9], [6.9, 0, 0, 0, 0]],
                sub: POSE, die: POSE, ihs: POSE,
                paste: [[8.2, 0, 0.9, 0], [9.5, 0, 0, 0]]
            },
            appear: { paste: 8.2 },
            fondus: { paste: [[8.2, 1], [8.7, 0], [10.7, 0], [11.4, 1]] },
            say: [
                [0, '1. Lève le levier, puis ouvre le cadre en métal.'],
                [2.6, '2. Aligne le triangle doré du processeur avec celui du socket.'],
                [4.4, '3. Pose le processeur à plat, sans appuyer.'],
                [6.0, '4. Referme le cadre, puis rabats le levier pour le bloquer.'],
                [8.2, '5. Mets un peu de pâte thermique avant le refroidisseur.']
            ]
        }
    }],
    layers: {
        // Du bas vers le haut : socket, substrat, puces, capot, pâte thermique, puis le cadre et son levier.
        order: ['socket', 'sub', 'die', 'ihs', 'paste', 'frame', 'lever'],
        map: { socket: 'socket' },
        cache: ['paste'],
        movers: { lever: { pivot: [0, 0.18, -0.835], axis: [1, 0, 0] }, frame: { pivot: [0, 0.19, 0.9], axis: [1, 0, 0] } },
        open: { sub: [0, 0.45, 0], die: [0, 0.85, 0], ihs: [0, 1.25, 0], paste: [0, 1.6, 0], frame: [0, 2.0, 0], lever: [0, 2.0, 0] },
        reveal: {
            socket: ['sub', 'die', 'ihs', 'frame', 'lever'], sub: ['die', 'ihs', 'frame', 'lever'], die: ['ihs', 'frame', 'lever'],
            ihs: ['frame', 'lever'], paste: ['frame', 'lever']
        }
    },
    extra: '<div class="mini-rows"><p class="mini-title">Selon l\'usage</p><p><b>Gaming :</b> 6 à 8 cœurs rapides, et beaucoup de cache (Ryzen X3D).</p><p><b>Création, 3D :</b> 12 cœurs ou plus, selon tes logiciels.</p><p><b>Bureautique :</b> un modèle récent d\'entrée de gamme suffit.</p></div>'
};
export default { meta };
