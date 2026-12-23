/**
 * HelPConfig - Cartes mères vendues en DDR4 et en DDR5 sous presque le même nom.
 *
 * Une carte DDR4 ne prend pas de RAM DDR5. Une offre dont l'adresse dit l'autre type part sur la bonne fiche.
 * Rien n'est supposé : sans type écrit dans l'adresse, l'offre reste où elle est.
 * Test : bun scripts/test-carte-ddr.mjs
 */

/** Type de RAM écrit dans l'adresse (« DDR4 », « D4 »...). null si rien, ou si les deux sont écrits. */
export function ddrLue(url) {
    const t = String(url || '').replace(/^https?:\/\/[^/]+/i, '').toLowerCase();
    const d4 = /ddr4|[-_]d4(?=[-_./]|$)/.test(t);
    const d5 = /ddr5|[-_]d5(?=[-_./]|$)/.test(t);
    return d4 === d5 ? null : d4 ? 'DDR4' : 'DDR5';
}

/** true si l'adresse de l'offre dit un autre type de RAM que la fiche. */
export function ddrContredit(carte, offre) {
    const lue = ddrLue(offre && offre.url);
    return Boolean(carte && carte.category === 'motherboard' && carte.ramType && lue && lue !== carte.ramType);
}

const sansDdr = nom => String(nom || '').replace(/\s*\b(?:DDR[45]|D[45])\b/gi, '').trim();
const cle = (nom, type) => sansDdr(nom).toLowerCase().replace(/[^a-z0-9]+/g, '') + '|' + type;

/** Déplace les offres mal rangées. Modifie data, offers et historique. Rend le nombre d'offres déplacées. */
export function separerDdr(data, offers, historyData) {
    const bilan = { separees: 0, offresDeplacees: 0 };
    const cartes = data.components.filter(c => c && c.category === 'motherboard');
    const ids = new Set(data.components.map(c => c && c.id));
    const parCle = new Map(cartes.map(c => [cle(c.name, c.ramType), c]));
    const produits = historyData && historyData.products;
    for (const c of cartes) {
        const liste = Array.isArray(offers[c.id]) ? offers[c.id] : [];
        const partent = liste.filter(o => ddrContredit(c, o));
        if (!partent.length) continue;
        const type = c.ramType === 'DDR4' ? 'DDR5' : 'DDR4';
        let cible = parCle.get(cle(c.name, type));
        if (!cible) {
            let id = `${c.id.replace(/-d(?:dr)?[45]$/, '')}-${type.toLowerCase()}`;
            while (ids.has(id)) id += '-b';
            cible = { ...c, id, name: `${sansDdr(c.name)} ${type}`, ramType: type };
            delete cible.image; // la photo montre peut-être l'autre carte
            data.components.push(cible);
            ids.add(id);
            parCle.set(cle(c.name, type), cible);
            offers[id] = [];
            bilan.separees++;
        }
        const deja = new Set((offers[cible.id] || []).map(o => o.merchant + '|' + o.url));
        offers[cible.id] = [...(offers[cible.id] || []), ...partent.filter(o => !deja.has(o.merchant + '|' + o.url))];
        offers[c.id] = liste.filter(o => !partent.includes(o));
        bilan.offresDeplacees += partent.length;
        if (produits && Array.isArray(produits[c.id])) {
            const part = p => partent.some(o => o.merchant === p.merchant) && !offers[c.id].some(o => o.merchant === p.merchant);
            if (!(produits[cible.id] || []).length) produits[cible.id] = produits[c.id].filter(part);
            produits[c.id] = produits[c.id].filter(p => !part(p));
        }
        for (const x of [c, cible]) {
            const enStock = offers[x.id].filter(o => o.stock !== false);
            const best = (enStock.length ? enStock : offers[x.id].slice()).sort((a, b) => a.price + (a.shipping || 0) - b.price - (b.shipping || 0))[0];
            if (best) Object.assign(x, { price: Math.round((best.price + (best.shipping || 0)) * 100) / 100, priceSource: best.merchant, priceUpdatedAt: best.updatedAt });
        }
    }
    return bilan;
}
