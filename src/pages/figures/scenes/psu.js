/* Schéma « alimentation ». Modèle : public/3d/psu.bin, 1 unité = 100 mm.
   Bloc ATX de 150 × 86 × 160 mm, ventilateur de 135 mm, câbles modulaires. */
const INFO = 'En bleu, l\'air frais. En rouge, l\'air chaud. En orange, le courant envoyé aux pièces du PC.';

export const meta = {
    modeles: ['psu'],
    aria: 'Alimentation PC au format ATX en 3D : ventilateur de 135 mm sous sa grille, étiquette technique 750 W 80 PLUS Gold, prises modulaires à l\'avant, prise secteur, interrupteur et grille d\'air à l\'arrière, composants internes visibles quand on ouvre le capot.',
    yaw: -0.72, pitch: 0.42, speed: 0.13, pulse: 0.017, zoom: 0.94,
    openView: [-0.72, 0.26],
    views: { ac: [2.55, 0.25], fan: [-0.72, 0.62], inside: [-0.52, 0.70], label: [-1.30, 0.20], mod: [-0.30, 0.22] },
    focus: { inside: 1.12, case: 1.25, label: 0.90, fan: 1.02, mod: 0.88, ac: 0.90 },
    pieces: [
        ['case', 'Boîtier', "Boîtier standard au format ATX : environ 150 mm de large, 86 mm de haut et 150 à 160 mm de profondeur. Il protège l'électronique et guide l'air du ventilateur vers les composants. Ne jamais l'ouvrir : risque d'électrocution.", [0.74, 0.40, 0.72]],
        ['fan', 'Ventilateur', "Le ventilateur de 135 mm aspire l'air à travers la grille et le souffle sur les composants. Il tourne lentement quand la consommation est faible : c'est souvent lui qui fait le bruit le plus audible.", [-0.35, 0.46, 0.3]],
        ['label', 'Étiquette technique', "Puissance (ici 750 W), certification 80 PLUS (Gold…), rails 12 V et protections : c'est la fiche d'identité de l'alimentation.", [0.76, 0.15, -0.2]],
        ['mod', 'Connecteurs modulaires', "Les câbles se branchent à la demande : carte mère (24 broches), processeur (8 broches), carte graphique (12V-2x6 ou 8 broches), disques (SATA). Cela simplifie le câblage et le remplacement d'un câble.", [0.38, 0.20, 0.88]],
        ['ac', 'Entrée secteur et interrupteur', "La prise IEC reçoit le câble secteur (220-240 V). L'interrupteur coupe l'alimentation. Ne jamais ouvrir une alimentation : risque d'électrocution.", [-0.46, 0.12, -0.84]],
        ['inside', 'Composants internes', "Le transformateur abaisse la tension, les gros condensateurs la lissent et les radiateurs refroidissent les transistors. À regarder seulement : une alimentation reste dangereuse même débranchée, ne l'ouvre jamais.", [-0.22, 0.10, 0.02]]
    ],
    trajets: [
        // L'air entre par le ventilateur, traverse le bloc et ressort chaud par la grille arrière.
        ...[[-0.32, 0.22], [0.30, 0.30], [0.05, -0.30]].map(([x, z]) => ({
            part: 'fan', when: 'on', count: 4, speed: 0.22, chauffe: true,
            points: [[x, 1.45, z], [x, 0.80, z], [x, 0.30, z], [x * 0.6 + 0.12, 0.02, z * 0.4 - 0.15], [0.26 + x * 0.3, 0.02, -0.80], [0.26 + x * 0.4, 0.05, -1.65]]
        })),
        ...[[-0.46, 0.20], [0.0, 0.20], [0.42, 0.20], [0.2, -0.18]].map(([x, y]) => ({
            part: 'mod', when: 'on', count: 3, speed: 0.42, ton: 'courant',
            points: [[x, y, 0.86], [x, y, 1.15], [x, y - 0.14, 1.55]]
        }))
    ],
    actions: [{
        levels: [{ v: 0, label: 'Allumer' }, { v: 1, label: 'Forte charge', info: INFO }, { v: 2.4, label: 'Éteindre', info: INFO }],
        title: 'Voir l\'air et le courant traverser l\'alimentation'
    }],
    layers: {
        order: ['case', 'inside', 'mod', 'ac', 'cover', 'label', 'fan'],
        solo: true,
        map: { case: 'case' },
        open: { cover: [0, 0.95, 0], fan: [0, 1.45, 0], label: [0.55, 0.95, 0], mod: [0, 0, 0.45], ac: [0, 0, -0.45] },
        reveal: { case: ['cover', 'label', 'fan'], inside: ['fan', 'cover', 'label'], label: [], fan: ['fan'], mod: ['mod'], ac: ['ac'] }
    }
};
export default { meta };
