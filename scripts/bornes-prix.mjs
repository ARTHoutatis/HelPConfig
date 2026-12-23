/**
 * HelPConfig - Bornes de prix par catégorie (contrôle des données et relecture des offres).
 * Elles servent seulement à repérer une erreur de lecture. Elles ne corrigent et n'inventent aucun prix.
 */
export const PRICE_RANGE = {
    cpu: [20, 12000], gpu: [40, 25000], motherboard: [25, 5000], ram: [8, 2000],
    storage: [8, 5000], psu: [15, 1500], case: [15, 1500], cooling: [8, 1200]
};

// Mémoire : le plafond dépend de la capacité. Relevé du 20 au 23/12/2026 : les kits de 96 Go coûtent
// 2 100 € et plus dans toutes les boutiques, ceux de 128 Go de 3 000 à 7 200 €. Un plafond fixe de
// 2 000 € signalait donc de vrais prix. Au-delà de 100 € par Go, le prix reste suspect.
const RAM_EUROS_PAR_GO = 100;

export function bornesPrix(category, capacityGo) {
    const range = PRICE_RANGE[category];
    if (!range) return null;
    if (category !== 'ram') return range;
    return [range[0], Math.max(range[1], (Number(capacityGo) || 0) * RAM_EUROS_PAR_GO)];
}

export function prixPlausible(category, price, capacityGo) {
    const range = bornesPrix(category, capacityGo);
    const p = Number(price);
    return Number.isFinite(p) && p > 0 && (!range || (p >= range[0] && p <= range[1]));
}
