/* ============================================================
   Consommation des processeurs, modèle par modèle, en watts.
   - maxi : limite annoncée par la marque. « Maximum Turbo Power » chez Intel, « PPT » chez AMD.
     Sources : fiches intel.com, computerbase.de, kitguru.net, skatterbencher.com. Sans fiche, la règle AMD : TDP x 1,35.
     Exception : certains Ryzen X3D n'atteignent jamais leur limite. On garde alors la valeur mesurée à fond
     (7800X3D : 84 W chez computerbase.de, 80 W chez hwcooling.net ; 7700X3D : 74 W chez tomshardware.com ;
     5800X3D : 116 W chez hwcooling.net), arrondie un peu au-dessus.
   - jeu : moyenne mesurée en jeu par computerbase.de (plusieurs jeux) ou hwcooling.net (un jeu en 1080p), arrondie à 5 W.
     Modèle jamais mesuré : valeur du modèle le plus proche, signalé par « ~ » en bout de ligne.
   Relevé le 26 décembre 2026. La gamme (Ryzen 5, Core i7…) ne dit pas la chauffe : ne pas revenir à une valeur par gamme.
   ============================================================ */
const MODELES = {
    // AMD AM4 : [jeu, maxi]
    '4100': [60, 88], '4500': [60, 88], '5500': [60, 88], '5500f': [60, 88],        // ~ 5600
    '5600': [60, 76], '5600x': [70, 76],
    '5700': [65, 88],                                                              // ~ 5700X
    '5700x': [65, 76], '5700x3d': [80, 120],                                       // ~ 5800X3D pour le 5700X3D
    '5800x': [90, 142], '5800x3d': [80, 120], '5900x': [115, 142],
    '5900xt': [130, 142],                                                          // ~ 5950X
    '5950x': [130, 142],
    // AMD AM5
    '7500f': [75, 88], '7600': [80, 88], '7600x': [80, 142], '7600x3d': [60, 88],
    '7500x3d': [60, 88],                                                           // ~ 7600X3D
    '7700': [85, 88], '7700x': [90, 142], '7800x3d': [65, 85], '7900': [88, 88],
    '7700x3d': [60, 80],                                                           // en jeu : ~ 7800X3D
    '7900x': [115, 230], '7950x': [130, 230], '7950x3d': [80, 162],
    '7900x3d': [80, 162],                                                          // ~ 7950X3D
    '8400f': [75, 88], '8700f': [85, 88],                                          // ~ 7500F et 7700
    '9600': [85, 88],                                                              // ~ 9600X
    '9600x': [85, 88], '9700x': [85, 88], '9800x3d': [90, 162], '9850x3d': [115, 162],
    '9900x': [120, 162], '9900x3d': [125, 162], '9950x': [125, 200], '9950x3d': [130, 200],
    '9950x3d2': [130, 270],                                                        // ~ 9950X3D
    // Intel LGA1700 (la lettre F, sans image intégrée, ne change rien)
    '12100': [60, 89], '13100': [60, 110], '14100': [65, 110],
    '12400': [70, 117], '12500': [70, 117],                                        // ~ 12400
    '12600k': [105, 150],                                                          // ~ 13600K
    '13400': [70, 148], '14400': [70, 148],
    '13500': [100, 154], '14500': [100, 154],
    '13600k': [105, 181], '14600k': [120, 181],
    '12700k': [130, 190],                                                          // ~ 13700K
    '13700k': [130, 253], '14700k': [165, 253],
    '12900k': [165, 241], '13900k': [160, 253], '14900k': [175, 253],
    // Intel LGA1851
    '225': [65, 121], '235': [65, 121],                                            // ~ 245K
    '245k': [65, 159], '250k plus': [75, 159],
    '265': [85, 182],                                                              // ~ 265K
    '265k': [85, 250],
    '270k plus': [95, 250], '285': [95, 182],                                      // ~ 285K
    '285k': [95, 250]
};

function reference(nom) {
    const n = String(nom || '').toLowerCase();
    const amd = n.match(/ryzen\s+\d\s+(?:pro\s+)?(\d{4}[a-z0-9]*)/);
    if (amd) return amd[1];
    const core = n.match(/\bi[3579][\s-]*(\d{5}[a-z]*)/);
    if (core) return core[1].replace(/f$/, '');
    const ultra = n.match(/ultra\s+\d\s+(\d{3}[a-z]*)(\s+plus)?/);
    return ultra ? ultra[1].replace(/f$/, '') + (ultra[2] ? ' plus' : '') : '';
}

// { game, peak } : watts en jeu et au maximum. Modèle inconnu : calcul prudent d'après le TDP de sa fiche.
export function puissanceCpu(cpu) {
    const nom = typeof cpu === 'string' ? cpu : cpu?.name;
    const connu = MODELES[reference(nom)];
    if (connu) return { game: connu[0], peak: connu[1] };
    const tdp = Number(cpu?.tdp) > 0 ? Number(cpu.tdp) : 65;
    const intel = /intel|\bi[3579]\b|ultra/i.test(nom || '');
    const peak = Math.round(intel ? (tdp >= 125 ? 253 : tdp * 2.3) : tdp * 1.35);
    return { game: Math.min(peak, tdp >= 120 ? 130 : tdp >= 100 ? 100 : 85), peak };
}
