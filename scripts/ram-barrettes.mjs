/**
 * HelPConfig - Nombre de barrettes d'une RAM, seulement quand la boutique le dit.
 *
 * `modules` dans components.json : un nombre = écrit par une boutique ; null = inconnu. Jamais supposé.
 * Test : bun scripts/test-ram-barrettes.mjs
 */
const enTexte = v => {
    let t = String(v || '');
    try { t = decodeURIComponent(t); } catch { /* adresse mal encodée : lue telle quelle */ }
    return t.toLowerCase().replace(/×/g, 'x').replace(/^https?:\/\/[^/]+/, '').replace(/[^a-z0-9]+/g, ' ').trim();
};

/** Lit « 2x8 », « 1x 16 », « dual kit »... dans un titre ou une adresse. Réponse : nombre, ou null si rien n'est écrit. */
export function barrettesLues(texte, capaciteGo) {
    const t = enTexte(texte);
    for (const m of t.matchAll(/(?:^|[^0-9])([1248]) ?x ?(\d{1,3})(?![0-9])/g)) {
        if (Number(m[1]) * Number(m[2]) === Number(capaciteGo)) return Number(m[1]);
    }
    const mot = t.match(/\b(single|dual|quad) kit\b/);
    return mot ? { single: 1, dual: 2, quad: 4 }[mot[1]] : null;
}

/** Nombre de barrettes d'après l'adresse d'une offre. */
export function barrettesOffre(offre, capaciteGo) {
    const url = String((offre && offre.url) || '');
    const marchand = String((offre && (offre.merchant || offre.source)) || '');
    const lu = barrettesLues(url, capaciteGo);
    if (lu) return lu;
    const t = enTexte(url);
    // Alternate écrit « 2x 8 GB » dans l'adresse de tous ses kits. Sans cela, sa fiche dit « 1 Stück » (6 fiches lues sur 6, 23/12/2026).
    if (/^alternate/i.test(marchand) && /\b(?:arbeitsspeicher|memoire|mémoire|m moire)\b/.test(t)) return 1;
    // 1FODiscount écrit « barrette mémoire » pour une seule et « kit barrettes mémoire » pour un lot.
    if (/^1fodiscount/i.test(marchand) && /\bbarrette memoire\b/.test(t) && !/\bkit\b/.test(t)) return 1;
    return null;
}

/** Nom avec « (2×8) » si le nombre est connu, sans rien sinon. */
export function nomAvecBarrettes(nom, capaciteGo, modules) {
    const net = String(nom || '').replace(/\s*\(\d+×\d+\)/, '');
    return modules ? net.replace(/(\d+ Go)\b/, `$1 (${modules}×${capaciteGo / modules})`) : net;
}

/**
 * Corrige les RAM du catalogue d'après les adresses des offres. Modifie data, offers et historique.
 * - toutes les adresses disent la même chose : c'est le nombre de la fiche ;
 * - une fiche mélange barrette seule et kit : les offres les moins nombreuses partent sur leur propre fiche ;
 * - `effacerSupposees` (une seule fois, 23/12/2026) : les nombres supposés par l'ancien code deviennent null.
 */
export function corrigerBarrettes(data, offers, historyData, { effacerSupposees = false } = {}) {
    const bilan = { corrigees: 0, inconnues: 0, separees: 0 };
    const ids = new Set(data.components.map(c => c.id));
    const nouvelles = [];
    const regler = (c, modules) => {
        if (c.modules !== modules) { bilan.corrigees++; if (modules === null) bilan.inconnues++; }
        c.modules = modules;
        c.name = nomAvecBarrettes(c.name, c.capacityGo, modules);
    };
    for (const c of data.components) {
        if (!c || c.category !== 'ram') continue;
        const groupes = new Map();
        let sansPreuve = 0;
        for (const o of offers[c.id] || []) {
            const n = barrettesOffre(o, c.capacityGo);
            if (!n) { sansPreuve++; continue; }
            if (!groupes.has(n)) groupes.set(n, []);
            groupes.get(n).push(o);
        }
        if (!groupes.size) {
            // Sans preuve dans l'adresse : une fiche écrite à la main avec « (2×8) » dans son nom est gardée telle quelle.
            const suppose = c.bulk || !/\(\d+×\d+\)/.test(c.name);
            if (effacerSupposees && suppose) regler(c, null);
            continue;
        }
        const tri = [...groupes].sort((a, b) => b[1].length - a[1].length || b[0] - a[0]);
        for (const [n, liste] of tri.slice(1)) {
            let id = `${c.id}-${n}x${c.capacityGo / n}`;
            while (ids.has(id)) id += '-b';
            ids.add(id);
            const best = [...liste].sort((a, b) => (a.stock === false) - (b.stock === false) || (a.price + (a.shipping || 0)) - (b.price + (b.shipping || 0)))[0];
            const copie = {
                ...c, id, modules: n, name: nomAvecBarrettes(c.name, c.capacityGo, n),
                price: Math.round((best.price + (best.shipping || 0)) * 100) / 100, priceSource: best.merchant, priceUpdatedAt: best.updatedAt
            };
            delete copie.image; // la photo montre peut-être le kit
            nouvelles.push(copie);
            offers[id] = liste;
            offers[c.id] = offers[c.id].filter(o => !liste.includes(o));
            // Historique : les points de ces boutiques suivent leurs offres.
            const points = historyData && historyData.products && historyData.products[c.id];
            if (Array.isArray(points)) {
                const part = p => liste.some(o => o.merchant === p.merchant) && !offers[c.id].some(o => o.merchant === p.merchant);
                historyData.products[id] = points.filter(part);
                historyData.products[c.id] = points.filter(p => !part(p));
            }
            // Le prix de la fiche venait d'une offre partie : le nettoyage le recalcule.
            if (!offers[c.id].some(o => o.merchant === c.priceSource)) c.priceSource = 'offre déplacée';
            bilan.separees++;
        }
        // Une fiche qui mélangeait garde un doute sur ses offres sans preuve.
        regler(c, tri.length > 1 && sansPreuve ? null : tri[0][0]);
    }
    data.components.push(...nouvelles);
    return bilan;
}
