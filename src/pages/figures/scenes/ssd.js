/* Schéma « SSD ». Modèles : public/3d/m2.bin (M.2 2280, 1 unité = 25 mm)
   et sata.bin (2,5 pouces, 1 unité = 26,9 mm). */
const estSata = mode => mode === 'sata';

// Chaque puce se soulève, avec le dissipateur (ou le capot) au-dessus d'elle.
function layers(mode) {
    const sata = estSata(mode), up = sata ? 0.30 : 0;
    const top = sata ? ['heat'] : ['pad', 'heat'], chip = id => [...top, ...(sata ? ['pcb', 'conn', 'nand', 'ctrl', 'dram', 'pwr'] : [id])];
    return {
        order: ['base', 'pcb', 'conn', 'nand', 'ctrl', 'dram', 'pwr', 'screw', 'pad', 'heat'],
        map: { shell: 'base', cover: 'heat', label: 'heat' },
        solo: true,
        open: {
            pcb: [0, up, 0], conn: [0, up, 0], nand: [0, up + 0.20, 0], ctrl: [0, up + 0.20, 0], dram: [0, up + 0.20, 0], pwr: [0, up + 0.12, 0],
            screw: [0, 0.40, 0], pad: [0, 0.55, 0], heat: sata ? [0, 1.05, -1.25] : [0, 0.95, 0]
        },
        reveal: {
            nand: chip('nand'), ctrl: chip('ctrl'), dram: chip('dram'), pwr: chip('pwr'), pcb: chip('pcb'), screw: ['screw'],
            shell: top, pad: top, conn: chip('conn'), cover: top, label: [], heat: top
        }
    };
}

// Trajets d'une copie : connecteur, contrôleur, cache, puis puces de stockage.
function trajets(mode) {
    const copie = { when: 'seq', from: 1.6, to: 8.8 };
    return estSata(mode) ? [
        { part: 'conn', ton: 'donnees', count: 5, speed: 0.6, ...copie, points: [[0.45, 0.55, 1.95], [0.40, 0.60, 1.55], [-0.30, 0.56, 1.11]] },
        { part: 'dram', ton: 'courant', count: 3, speed: 0.9, ...copie, from: 3.6, points: [[-0.30, 0.56, 1.11], [0.08, 0.72, 1.11], [0.45, 0.56, 1.11]] },
        { part: 'nand', ton: 'ecrit', count: 5, speed: 0.55, ...copie, from: 5.4, to: 10, points: [[-0.30, 0.56, 1.11], [-0.40, 0.72, 0.75], [-0.39, 0.58, 0.40], [-0.39, 0.56, -0.40]] },
        { part: 'nand', ton: 'ecrit', count: 5, speed: 0.55, ...copie, from: 5.7, to: 10, points: [[-0.30, 0.56, 1.11], [0.10, 0.76, 0.75], [0.39, 0.58, 0.40], [0.39, 0.56, -0.40]] }
    ] : [
        { part: 'conn', ton: 'donnees', count: 7, speed: 0.5, ...copie, points: [[-0.30, 0.20, 1.75], [-0.38, 0.26, 1.2], [-0.38, 0.26, 0.2], [0, 0.22, -0.40]] },
        { part: 'dram', ton: 'courant', count: 3, speed: 0.9, ...copie, from: 3.6, points: [[0, 0.22, -0.40], [0, 0.40, -0.70], [0, 0.20, -0.98]] },
        { part: 'nand', ton: 'ecrit', count: 6, speed: 0.5, ...copie, from: 5.4, to: 10, points: [[0, 0.22, -0.40], [0.06, 0.40, -0.1], [0.05, 0.24, 0.35], [0.05, 0.22, 1.15]] }
    ];
}

function actions(mode) {
    const sata = estSata(mode), puces = sata ? 0.30 : 0;
    const monte = (y, z = 0) => [[0, 0, 0, 0], [1.3, 0, y, z], [10.2, 0, y, z], [11.4, 0, 0, 0]];
    const carte = sata ? Object.fromEntries(['pcb', 'conn', 'nand', 'ctrl', 'dram', 'pwr'].map(id => [id, monte(puces)])) : {};
    return [{
        label: 'Copier un fichier', title: 'Voir le trajet des données dans le SSD',
        seq: {
            dur: 11.6, cam: sata ? [1.16, 0.45] : [1.08, 0.28],
            tracks: { heat: sata ? monte(1.15, -1.4) : monte(1.0), pad: monte(0.72), ...carte },
            light: [[1.6, 3.4, ['conn']], [3.4, 5.4, ['ctrl', 'dram']], [5.4, 10, ['nand']]],
            say: [
                [0, sata ? 'Le capot se soulève pour montrer les puces.' : 'Le dissipateur se soulève pour montrer les puces.'],
                [1.6, '1. Le fichier arrive par le connecteur.'],
                [3.4, '2. Le contrôleur le découpe et note son adresse dans le cache DRAM.'],
                [5.4, '3. Les données sont écrites dans les puces NAND.'],
                [9.0, 'Elles y restent même quand le PC est éteint.']
            ]
        }
    }];
}

export const meta = {
    modeles: mode => [estSata(mode) ? 'sata' : 'm2'],
    modes: [['m2', 'M.2 (NVMe)'], ['sata', '2,5 pouces (SATA)']],
    modesTitre: 'Format du SSD',
    aria: 'Anatomie d\'un SSD en 3D : format M.2 2280 NVMe avec puces NAND, contrôleur, cache DRAM, pad, dissipateur et vis, ou format 2,5 pouces SATA avec boîtier en aluminium, circuit imprimé, connecteur et capot étiqueté.',
    vue: mode => (estSata(mode) ? [-0.62, 0.52] : [-0.88, 0.46]),
    openView: [-0.78, 0.24], speed: 0.13, pulse: 0.016,
    focus: { nand: 0.72, ctrl: 0.62, dram: 0.62, pwr: 0.66, pcb: 0.86, conn: 0.72, screw: 0.52, pad: 0.86, label: 0.72 },
    views: mode => (estSata(mode)
        ? { conn: [-0.35, 0.40], label: [-0.30, 0.80], shell: [-0.62, 0.42] }
        : { conn: [-0.55, 0.46], screw: [-1.35, 0.42], nand: [-0.80, 0.60], ctrl: [-0.95, 0.60], dram: [-1.05, 0.60], pwr: [-0.95, 0.60], pcb: [-0.88, 0.60] }),
    pieces: mode => (estSata(mode) ? [
        ['shell', 'Boîtier en aluminium', "Le boîtier protège le circuit imprimé et sert de radiateur. Les trous sur les côtés permettent de le visser dans un emplacement 2,5 pouces.", [1.30, 0.14, -1.2]],
        ['pcb', 'Circuit et condensateurs', "Le circuit imprimé relie le contrôleur, les puces NAND et le connecteur SATA. Les condensateurs filtrent l'alimentation.", [-0.90, 0.13, 0.9]],
        ['nand', 'Puces NAND (stockage)', "Les puces NAND stockent les données. Sur un SSD 2,5 pouces, elles sont réparties sur le circuit, sous le capot.", [0.39, 0.16, 0.45]],
        ['ctrl', 'Contrôleur SATA', "Le contrôleur gère les échanges avec la carte mère (SATA III, jusqu'à 6 Gb/s) et la répartition des données sur les puces NAND.", [-0.30, 0.16, 1.11]],
        ['dram', 'Cache DRAM', "Le cache DRAM accélère la table d'allocation. Les SSD sans DRAM empruntent un peu de RAM au PC (HMB).", [0.45, 0.15, 1.11]],
        ['pwr', 'Régulateurs et condensateurs', "Le régulateur et les condensateurs fournissent des tensions stables au contrôleur et aux puces NAND.", [0.91, 0.15, 0.7]],
        ['conn', 'Connecteur SATA', "Deux blocs côte à côte : 7 broches pour les données et 15 broches pour l'alimentation. Leur forme en L empêche un mauvais branchement.", [-0.13, 0.14, 1.86]],
        ['cover', 'Capot et vis', "Le capot en aluminium ferme le boîtier. Quatre petites vis le maintiennent ; il se démonte pour accéder au circuit.", [-0.90, 0.28, -1.3]],
        ['label', 'Étiquette du SSD', "L'étiquette indique la capacité, l'interface (SATA III) et le format. Elle est collée sur le capot.", [0.41, 0.28, 1.0]]
    ] : [
        ['pcb', 'Circuit et condensateurs', "Le circuit imprimé relie les composants. Les petits condensateurs lissent l'alimentation du contrôleur et des puces NAND.", [-0.40, 0.12, -1.30]],
        ['screw', 'Vis de fixation M.2', "Une seule petite vis maintient le SSD au format M.2 sur son entretoise. Elle se visse au bout de la carte, côté opposé au connecteur.", [0, 0.16, -1.54]],
        ['nand', 'Puces NAND (stockage)', "Ce sont les puces qui stockent réellement les données. Leur type (TLC, QLC) influence la vitesse et la durée de vie.", [0, 0.16, 0.66]],
        ['ctrl', 'Contrôleur NVMe', "Le cerveau du SSD : il gère le protocole NVMe, l'usure des cellules et la vitesse. C'est lui qui limite souvent les performances.", [0, 0.18, -0.40]],
        ['dram', 'Cache DRAM', "Un petit cache mémoire qui accélère l'accès à la table d'allocation. Les SSD sans DRAM empruntent un peu de RAM au PC (HMB).", [0, 0.16, -0.98]],
        ['pwr', 'Régulateurs et condensateurs', "Le régulateur (PMIC) et les condensateurs fournissent des tensions stables au contrôleur et aux puces NAND.", [0.30, 0.17, -0.38]],
        ['conn', 'Connecteur M.2 clé M', "Les contacts dorés s'enfichent dans le slot M.2. L'encoche (clé M) garantit le bon sens de montage.", [-0.25, 0.12, 1.52]],
        ['pad', 'Pad thermique', "Une bande souple conduit la chaleur des puces vers le dissipateur en aluminium. Un SSD qui chauffe trop ralentit tout seul pour se protéger.", [-0.40, 0.20, 0.9]],
        ['heat', 'Dissipateur (optionnel)', "Un dissipateur en aluminium se colle sur le SSD pour limiter la baisse de débit. Sur les cartes mères récentes, il est souvent déjà fourni.", [0, 0.44, 0.3]]
    ]),
    layers, trajets, actions,
    extra: '<div class="mini-rows"><p class="mini-title">Deux formats</p><p><b>M.2 2280 :</b> 22 × 80 mm, se fixe sur la carte mère avec une vis, sans câble.</p><p><b>2,5 pouces :</b> 100 × 70 × 7 mm, relié par un câble SATA (données + alimentation).</p><p><b>PCIe 4.0 :</b> jusqu\'à 7 Go/s · <b>PCIe 5.0 :</b> jusqu\'à 14 Go/s · <b>SATA III :</b> jusqu\'à 550 Mo/s.</p></div>'
};
export default { meta };
