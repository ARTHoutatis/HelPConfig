/* Schéma « mémoire RAM ». Modèles : public/3d/ram.bin (DIMM de PC fixe) et sodimm.bin (portable).
   1 unité = 43,72 mm. */
const mm = v => v / 43.72;
const portable = mode => mode === 'sodimm';

// Couches d'une barrette : circuit, coque gauche, coque droite, barre lumineuse.
const barrette = n => ['mod' + n, 'c' + n + 'L', 'c' + n + 'R', 'c' + n + 'T'];

function layers(mode) {
    if (portable(mode)) return {
        order: ['base', 'mod1', 'mod2'], solo: true,
        movers: {
            mod2: { pivot: [0, 0.119, 0.114], axis: [1, 0, 0] },
            clipA: { pivot: [-0.855, 0.08, 0.2], axis: [0, 1, 0] }, clipB: { pivot: [0.855, 0.08, 0.2], axis: [0, 1, 0] }
        },
        map: { chips: 'mod2', heat: 'mod1', conn: 'mod2', spd: 'mod2', label: 'mod2', dual: 'base' },
        open: { mod1: [0, 0.34, 0], mod2: [0, 0.68, 0] },
        reveal: { chips: [], heat: [], label: [], spd: [], conn: ['mod2'], dual: [] }
    };
    // Vue décomposée : les barrettes sortent des slots, leurs deux coques s'ouvrent de chaque côté.
    const open = {};
    for (const [n, s] of [[1, -1], [2, 1]]) {
        const x = s * 17, y = 25;
        open['mod' + n] = [mm(x), mm(y), 0];
        open['c' + n + 'L'] = [mm(x - 13), mm(y), 0];
        open['c' + n + 'R'] = [mm(x + 13), mm(y), 0];
        open['c' + n + 'T'] = [mm(x), mm(y + 15), 0];
    }
    return {
        order: ['base', ...barrette(1), ...barrette(2)], solo: true, open,
        movers: { clipA: { pivot: [0.326, 0.05, -1.569], axis: [1, 0, 0] }, clipB: { pivot: [0.326, 0.05, 1.569], axis: [1, 0, 0] } },
        map: { chips: 'mod2', heat: 'c2T', label: 'c2R', conn: 'mod2', dual: 'base' },
        // Pour voir les puces, la coque de droite passe au-dessus du circuit.
        pour: { chips: { c2R: [mm(30), mm(68), 0], c2L: [mm(4), mm(25), 0], c2T: [mm(17), mm(68), 0], c1T: [mm(-17), mm(68), 0] } },
        reveal: { chips: [...barrette(1), ...barrette(2)], heat: [...barrette(1), ...barrette(2)], label: barrette(2), conn: barrette(2), dual: [] }
    };
}

function actions(mode) {
    const so = portable(mode);
    const pose = so
        ? [[0.9, 0, 0, 0, 0], [2.0, 0, 0.30, 0.55, -0.45], [3.4, 0, 0.30, 0.55, -0.45], [4.8, 0, 0, 0, -0.45], [5.6, 0, 0, 0, 0]]
        : [[0.9, 0, 0, 0], [2.0, 0, 0.82, 0], [3.4, 0, 0.82, 0], [4.8, 0, 0, 0]];
    const clip = a => [[0, 0, 0, 0, 0], [0.8, 0, 0, 0, a], [5.3, 0, 0, 0, a], [5.8, 0, 0, 0, 0]];
    return [{
        label: 'Insérer une barrette', title: 'Voir la pose d\'une barrette de RAM',
        seq: {
            dur: 8, cam: so ? [1.12, 0.12] : [1.22, 0.30],
            tracks: { mod2: pose, ...(so ? {} : { c2L: pose, c2R: pose, c2T: pose }), clipA: clip(so ? -0.10 : -0.42), clipB: clip(so ? 0.10 : 0.42) },
            light: [[2.0, 3.4, ['conn']]],
            say: [
                [0, '1. Ouvre les loquets du slot.'],
                [1.8, '2. Aligne l\'encoche avec le repère du slot.'],
                [3.4, so ? '3. Glisse la barrette en biais dans le slot.' : '3. Appuie bien droit, des deux côtés.'],
                [5.0, so ? '4. Rabats-la jusqu\'au clic des loquets.' : '4. Les loquets se referment : clic !']
            ]
        }
    }];
}

export const meta = {
    modeles: mode => [portable(mode) ? 'sodimm' : 'ram'],
    modes: [['dimm', 'PC fixe (DIMM)'], ['sodimm', 'Portable (SODIMM)']],
    modesTitre: 'Type de barrette',
    aria: 'Deux barrettes de mémoire RAM en 3D, au format DIMM pour PC fixe ou SODIMM pour ordinateur portable : dissipateur et barre RGB, puces, étiquette, contacts dorés et encoche du détrompeur.',
    vue: mode => (portable(mode) ? [-0.52, 0.62] : [-0.78, 0.30]),
    openView: [-0.85, 0.26], speed: 0.12,
    views: mode => (portable(mode)
        ? { chips: [-0.35, 0.72], heat: [-0.35, 0.72], label: [-0.10, 0.85], conn: [2.75, 0.42], spd: [-0.35, 0.72], dual: [-0.55, 0.55] }
        : { chips: [-1.0, 0.16], heat: [-0.78, 0.34], label: [-1.15, 0.18], conn: [-1.0, 0.12], dual: [-0.60, 0.50] }),
    focus: { chips: 1.18, label: 0.78, conn: 0.80, spd: 0.62 },
    pieces: mode => (portable(mode) ? [
        ['chips', 'Puces mémoire (DRAM)', "Chaque puce noire est un circuit de mémoire. Sur une SODIMM, elles sont visibles sur les deux faces (8 Go, 16 Go, 24 Go… par barrette).", [-0.42, 0.15, 0.50]],
        ['heat', 'Barrette nue', "Une SODIMM n'a ni dissipateur ni lumières. Sa taille réduite (69,6 × 30 mm) lui permet d'entrer dans un ordinateur portable ou un mini-PC.", [-0.74, 0.12, -0.32]],
        ['label', 'Étiquette technique', "Elle indique la capacité, la génération (DDR4 ou DDR5), la fréquence et la latence. Vérifie le format avant d'acheter : SODIMM pour un portable, DIMM pour un PC fixe.", [0.35, 0.16, 0.60]],
        ['conn', 'Contacts dorés et encoche', "Les contacts s'enfilent dans le slot SODIMM, incliné puis abaissé. L'encoche du détrompeur empêche de l'enfoncer à l'envers.", [0.50, 0.13, 0.16]],
        ['spd', 'Puce SPD et PMIC', "La puce SPD garde les réglages de la barrette (fréquence, latence, profil XMP ou EXPO). Sur DDR5, le PMIC régule la tension directement sur la barrette.", [-0.05, 0.16, 0.30]],
        ['dual', 'Deux barrettes identiques', "Deux barrettes identiques (même capacité, même fréquence) activent le dual channel sur les portables qui ont deux slots accessibles.", [-1.02, 0.12, -0.80]]
    ] : [
        ['chips', 'Puces mémoire (DRAM)', "Les puces sont soudées sur le circuit imprimé, sous le dissipateur. Plus de puces = plus de capacité (16, 32, 48 Go…).", [0.33, 0.62, -1.2]],
        ['heat', 'Dissipateur et RGB', "Le dissipateur en aluminium évite la surchauffe. La barre lumineuse RGB se règle par logiciel.", [0.33, 1.06, 0.7]],
        ['label', 'Étiquette technique', "La référence, la capacité, la fréquence (ex. DDR5-6000) et les latences (CL30…) y sont inscrites.", [0.42, 0.51, -0.46]],
        ['conn', 'Contacts dorés et encoche', "Le connecteur s'enfiche dans le slot DIMM : l'encoche du détrompeur évite de le monter à l'envers.", [0.34, 0.12, 1.35]],
        ['dual', 'Installation en dual channel', "Monte les barrettes par paires sur les bons slots (souvent A2 et B2) pour activer le dual channel : le débit théorique est doublé.", [-0.11, 0.20, -1.65]]
    ]),
    layers, actions,
    extra: '<div class="mini-rows"><p class="mini-title">Latence réelle = CL × 2000 ÷ fréquence</p><div class="mini-bar"><span>DDR5-6000 CL30</span><i style="width:80%"></i><b>10,0 ns</b></div><div class="mini-bar"><span>DDR5-6000 CL36</span><i class="soft" style="width:96%"></i><b>12,0 ns</b></div><div class="mini-bar"><span>DDR4-3200 CL16</span><i style="width:80%"></i><b>10,0 ns</b></div><p class="mini-foot">Plus le chiffre est bas, plus la RAM répond vite.</p><p><b>XMP / EXPO :</b> le profil rapide est enregistré dans la puce SPD de la barrette. Active-le dans le BIOS pour atteindre la fréquence annoncée.</p></div>'
};
export default { meta };
