/**
 * Règles communes aux offres (configurateur et scripts/tests).
 * Aucune dépendance : le fichier est importé par le site (Vite) et par les tests Node/Bun.
 */

export const OFFER_STALE_AFTER_H = 24;

// Type de vendeur d'une offre :
// - 'direct'      : aucun vendeur publié (offre de la boutique elle-même), vendeur identique à la boutique,
//                   ou vendeur « Amazon » sur un site Amazon ;
// - 'marketplace' : tout autre vendeur (E.Leclerc Topbiz, Stock e-commerce, ZOOMICI, vendeur tiers Amazon…).
// « Stock e-commerce » chez E.Leclerc n'est pas confirmé comme stock propre E.Leclerc : il reste marketplace.
export function classifySeller(merchant, seller) {
    const m = String(merchant || '').trim();
    const s = String(seller || '').trim();
    if (!s) return 'direct';
    if (s.toLowerCase() === m.toLowerCase()) return 'direct';
    if (/^Amazon(?:\.|$)/i.test(m) && /^Amazon(?:\.(?:fr|de|es|it|be|nl|co\.uk))?$/i.test(s)) return 'direct';
    return 'marketplace';
}

export function offerSellerIsDirect(offer) {
    if (!offer) return true;
    if (offer.sellerType === 'direct') return true;
    if (offer.sellerType === 'marketplace') return false;
    return classifySeller(offer.merchant, offer.seller) === 'direct';
}

export function offerAgeHours(offer, nowMs = Date.now()) {
    const t = offer && offer.updatedAt ? new Date(offer.updatedAt).getTime() : NaN;
    if (!Number.isFinite(t)) return Infinity;
    return Math.max(0, (nowMs - t) / 36e5);
}

export function offerIsStale(offer, nowMs = Date.now(), maxAgeH = OFFER_STALE_AFTER_H) {
    return offerAgeHours(offer, nowMs) > maxAgeH;
}

export function formatOfferAge(ageH) {
    if (!Number.isFinite(ageH)) return 'date de relevé inconnue';
    if (ageH < 1) {
        const min = Math.round(ageH * 60);
        return min <= 0 ? 'relevé à l\'instant' : `relevé il y a ${min} min`;
    }
    if (ageH < 48) return `relevé il y a ${Math.round(ageH)} h`;
    return `relevé il y a ${Math.round(ageH / 24)} j`;
}

// Ordre : offres fraîches en stock, puis offres en stock périmées, puis ruptures fraîches, puis ruptures périmées.
// À groupe égal : prix total croissant, puis prix article.
export function sortOffers(list, nowMs = Date.now()) {
    const rank = o => (o && o.stock ? 0 : 2) + (offerIsStale(o, nowMs) ? 1 : 0);
    return [...(list || [])].sort((a, b) =>
        (rank(a) - rank(b))
        || ((Number(a.total) || 0) - (Number(b.total) || 0))
        || ((Number(a.price) || 0) - (Number(b.price) || 0)));
}

// Meilleure offre en stock, par ordre de préférence :
// 1. offre directe fraîche ; 2. offre de vendeur tiers fraîche (si aucune directe fraîche) ;
// 3. offre périmée (directe d'abord, sinon vendeur tiers) — elle porte alors stale: true.
export function pickBestOffer(list, nowMs = Date.now()) {
    const inStock = sortOffers(list, nowMs).filter(o => o && o.stock);
    if (!inStock.length) return null;
    const fresh = inStock.filter(o => !offerIsStale(o, nowMs));
    const directFresh = fresh.find(o => offerSellerIsDirect(o));
    if (directFresh) return directFresh;
    if (fresh.length) return fresh[0];
    return inStock.find(o => offerSellerIsDirect(o)) || inStock[0];
}

// Frais de port d'une sélection : un seul envoi par boutique, port publié le plus élevé,
// sinon forfait estimé (même règle que le panier malin).
export function offerShippingCost(offers, fallbackShipping = 8.9) {
    const byMerchant = new Map();
    for (const o of offers || []) {
        if (!o) continue;
        const merchant = String(o.merchant || 'Marchand');
        if (!byMerchant.has(merchant)) byMerchant.set(merchant, null);
        if (o.shipping != null && !o.shippingEstimated) {
            const known = Number(o.shipping);
            if (Number.isFinite(known) && known >= 0) {
                const cur = byMerchant.get(merchant);
                byMerchant.set(merchant, cur == null ? known : Math.max(cur, known));
            }
        }
    }
    let total = 0;
    for (const known of byMerchant.values()) total += known == null ? fallbackShipping : known;
    return Math.round(total * 100) / 100;
}

// Cherche la répartition la moins chère des offres déjà choisies pour un panier :
// chaque entrée garde une offre parmi ses candidates, et le coût additionne les prix article
// et un seul envoi par boutique. Amélioration par essais successifs d'une seule offre à la fois.
export function optimizeBasketOffers(baseOffers, candidatesByIndex, fallbackShipping = 8.9) {
    const round = value => Math.round(value * 100) / 100;
    const bases = Array.isArray(baseOffers) ? baseOffers : [];
    const optimizeIndexes = [];
    for (let i = 0; i < bases.length; i++) {
        if (!bases[i]) continue;
        const candidates = Array.isArray(candidatesByIndex && candidatesByIndex[i]) ? candidatesByIndex[i] : [];
        if (candidates.length) optimizeIndexes.push(i);
    }
    const selection = bases.slice();
    if (!optimizeIndexes.length) return { baseTotal: 0, total: 0, savings: 0, changed: false, selection };

    const costOf = offers => {
        let items = 0;
        for (const o of offers) items += Number(o && o.price) || 0;
        return round(items + offerShippingCost(offers, fallbackShipping));
    };
    const validCandidates = i => (Array.isArray(candidatesByIndex && candidatesByIndex[i]) ? candidatesByIndex[i] : [])
        .filter(candidate => candidate && Number.isFinite(Number(candidate.price)) && Number(candidate.price) > 0);
    const baseSelection = selection.slice();
    const baseTotal = costOf(optimizeIndexes.map(i => baseSelection[i]));

    // Descente : essaie de remplacer une seule offre à la fois tant que le total baisse.
    const descend = start => {
        const current = start.slice();
        let total = costOf(optimizeIndexes.map(i => current[i]));
        let improved = true;
        let guard = 0;
        while (improved && guard++ < 16) {
            improved = false;
            for (const i of optimizeIndexes) {
                let bestOffer = current[i];
                let bestTotal = total;
                for (const candidate of validCandidates(i)) {
                    if (candidate === current[i]) continue;
                    const trial = current.slice();
                    trial[i] = candidate;
                    const trialTotal = costOf(optimizeIndexes.map(index => trial[index]));
                    if (trialTotal < bestTotal - 0.005) {
                        bestTotal = trialTotal;
                        bestOffer = candidate;
                    }
                }
                if (bestTotal < total - 0.005) {
                    current[i] = bestOffer;
                    total = bestTotal;
                    improved = true;
                }
            }
        }
        return { selection: current, total };
    };

    let best = descend(baseSelection);

    // Départs ciblés : regrouper d'abord chaque composant possible chez un même marchand,
    // puis relâcher ce qui ne vaut pas le coup. Cela trouve les économies de port qui demandent
    // de déplacer deux composants à la fois (invisibles avec un seul changement).
    const merchants = new Set();
    for (const i of optimizeIndexes) {
        for (const candidate of validCandidates(i)) merchants.add(String(candidate.merchant || 'Marchand'));
    }
    for (const merchant of merchants) {
        const start = baseSelection.slice();
        let touched = false;
        for (const i of optimizeIndexes) {
            let cheapest = null;
            for (const candidate of validCandidates(i)) {
                if (String(candidate.merchant || 'Marchand') !== merchant) continue;
                if (!cheapest || Number(candidate.price) < Number(cheapest.price)) cheapest = candidate;
            }
            if (cheapest) {
                start[i] = cheapest;
                touched = true;
            }
        }
        if (!touched) continue;
        const trial = descend(start);
        if (trial.total < best.total - 0.005) best = trial;
    }

    return {
        baseTotal,
        total: best.total,
        savings: round(baseTotal - best.total),
        changed: best.total < baseTotal - 0.005,
        selection: best.selection
    };
}
