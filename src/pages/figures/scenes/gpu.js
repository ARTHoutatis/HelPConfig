/* Schéma « carte graphique ». Modèle : public/3d/gpu.bin, 1 unité = 100 mm.
   Carte de 300 mm de long, 2,5 slots, trois ventilateurs de 90 mm. */

// Air : aspiré par les ventilateurs, il traverse les ailettes et ressort chaud par le haut et par le bas.
const air = [-0.97, 0, 0.97].flatMap(x => [1, -1].map(s => ({
    part: 'fan', when: 'on', min: 1.2, count: 3, speed: 0.34, chauffe: true,
    points: [[x + s * 0.10, 0.02 + s * 0.12, 1.25], [x + s * 0.12, 0.02 + s * 0.14, 0.45], [x + s * 0.14, 0.10 + s * 0.22, 0.14], [x + s * 0.14, s * 0.72, 0.12], [x + s * 0.14, s * 1.12, 0.16]]
})));

export const meta = {
    modeles: ['gpu'],
    aria: 'Carte graphique en 3D : trois ventilateurs de 90 mm, ailettes et caloducs en cuivre, GPU et VRAM, étage d\'alimentation, connecteur PCIe x16, connecteur 12V-2x6, sorties vidéo et plaque arrière ajourée.',
    yaw: -0.52, pitch: 0.24, speed: 0.14, pulse: 0.013,
    openView: [-0.95, 0.26],
    views: { core: [-0.62, 0.26], heat: [-0.72, 0.24], fan: [-0.55, 0.18], back: [2.55, 0.20], out: [1.85, 0.15], pcie: [-0.42, -0.10], power: [-0.42, 0.62] },
    focus: { out: 0.80, pcie: 0.70, power: 0.62, core: 1.22, heat: 1.18, fan: 1.24 },
    pieces: [
        ['back', 'Backplate', "La plaque arrière protège le circuit imprimé et rigidifie la carte. Sa partie ajourée laisse passer l'air du ventilateur le plus éloigné de l'équerre.", [0.95, -0.30, -0.12]],
        ['core', 'GPU et VRAM', "Le processeur graphique et la mémoire vidéo (8, 12, 16 ou 32 Go) sont soudés sur le circuit imprimé, sous le dissipateur. Autour, les bobines et les condensateurs règlent leur alimentation.", [-0.62, 0.56, 0.04]],
        ['fan', 'Coque et ventilateurs', "Les ventilateurs de 90 mm poussent l'air frais entre les ailettes en aluminium. Une carte en a 2 ou 3, selon sa longueur.", [-0.97, 0.02, 0.45]],
        ['pcie', 'PCIe x16', "Le connecteur qui relie la carte à la carte mère : 16 lignes de données, une encoche de détrompeur et un ergot de verrouillage. Vérifie la longueur de la carte face au boîtier.", [-0.64, -0.58, 0]],
        ['power', "Connecteur d'alimentation", "8 broches ou 12V-2x6 (16 broches : 12 pour la puissance, 4 pour la détection) selon la carte. Vérifie que l'alimentation fournit le bon connecteur et assez de watts.", [0.22, 0.66, 0.04]],
        ['out', 'Sorties vidéo', "Trois DisplayPort et un HDMI à l'arrière, avec des fentes d'aération sur l'équerre. Vérifie les versions (HDMI 2.1, DisplayPort 2.1) selon ton écran.", [-1.54, 0.10, 0.05]],
        ['heat', 'Dissipateur', "Des caloducs en cuivre prennent la chaleur du GPU et de la mémoire, puis des dizaines d'ailettes en aluminium la donnent à l'air des ventilateurs.", [0.80, 0.52, 0.20]]
    ],
    trajets: [
        ...air,
        // Courant du connecteur 12V-2x6 vers les étages d'alimentation du GPU.
        { part: 'power', when: 'on', count: 3, speed: 0.5, ton: 'courant', points: [[0.22, 1.25, 0.04], [0.22, 0.95, 0.04], [0.22, 0.60, 0.04]] }
    ],
    actions: [{
        levels: [
            { v: 0, label: 'Allumer la carte' },
            { v: 1, label: 'Lancer un jeu', info: 'Carte au repos : les ventilateurs tournent doucement. En orange, le courant arrive.' },
            { v: 2.6, label: 'Éteindre la carte', info: 'En jeu, les ventilateurs accélèrent. En bleu, l\'air frais. En rouge, l\'air chaud. En orange, le courant.' }
        ],
        title: 'Repos, jeu ou arrêt : la vitesse des ventilateurs change'
    }],
    layers: {
        order: ['back', 'core', 'out', 'heat', 'fan', 'fans'],
        solo: true,
        open: { back: [0, 0, -0.55], out: [-0.40, 0, 0], heat: [0, 0, 0.50], fan: [0, 0, 1.05], fans: [0, 0, 1.55] },
        reveal: { core: ['heat', 'fan', 'fans', 'back'], heat: ['heat', 'fan', 'fans'], fan: ['fans', 'fan'], pcie: [], power: [], out: ['out'], back: ['back'] }
    },
    extra: '<div class="mini-rows"><p class="mini-title">Bien choisir sa carte graphique</p><p><b>Longueur :</b> mesure la place disponible dans le boîtier (souvent 240 à 340 mm).</p><p><b>Épaisseur :</b> 2 à 3 slots (40 à 60 mm) : vérifie l\'espace sous la carte et devant les autres cartes.</p><p><b>Alimentation :</b> 8 broches ou 12V-2x6 selon le modèle ; vérifie la puissance (TDP) et le connecteur.</p><p><b>Mémoire vidéo :</b> 8 Go suffisent en 1080p, 12 à 16 Go sont plus confortables en 1440p et 4K.</p></div>'
};
export default { meta };
