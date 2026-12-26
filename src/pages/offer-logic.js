/**
 * Règles communes aux offres (configurateur et scripts/tests).
 * Aucune dépendance : le fichier est importé par le site (Vite) et par les tests Node/Bun.
 */

export const OFFER_STALE_AFTER_H = 24;
// Tolérance sur une date de relevé légèrement dans le futur (horloges de boutiques).
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

// Normalise un nom de boutique ou de vendeur pour comparaison (espaces, casse, ponctuation finale).
function normalizeParty(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').replace(/[.,;]+$/, '').toLowerCase();
}

// Type de vendeur d'une offre :
// - 'direct'      : aucun vendeur publié (offre de la boutique elle-même), vendeur identique à la boutique,
//                   ou vendeur « Amazon » sur un site Amazon ;
// - 'marketplace' : tout autre vendeur (E.Leclerc Topbiz, Stock e-commerce, ZOOMICI, vendeur tiers Amazon…).
// « Stock e-commerce » chez E.Leclerc n'est pas confirmé comme stock propre E.Leclerc : il reste marketplace.
export function classifySeller(merchant, seller) {
    const m = normalizeParty(merchant);
    const s = normalizeParty(seller);
    if (!s) return 'direct';
    if (s === m) return 'direct';
    // Vendeur propre d'Amazon sur ses sites (Amazon, Amazon.fr, Amazon EU S.à r.l., Amazon.com Services…).
    if (/^amazon(?:\.|$)/i.test(m) && /^amazon(?:\.(?:fr|de|es|it|be|nl|co\.uk))?(?:\s+(?:eu|services|export sales)(?:\s+[a-z.]+)*)?$/i.test(s)) return 'direct';
    return 'marketplace';
}

export function offerSellerIsDirect(offer) {
    if (!offer) return true;
    if (offer.sellerType === 'direct') return true;
    if (offer.sellerType === 'marketplace') return false;
    return classifySeller(offer.merchant, offer.seller) === 'direct';
}

// Marketplaces de confiance pour l'assistant budget : une offre d'un vendeur tiers y est acceptée
// uniquement dans la variante « Meilleur prix ». Le prix affiché est réel et la fiche d'achat du vendeur
// est accessible directement depuis la page produit. E.Leclerc est exclu : ses offres marketplace
// (Stock e-commerce, Topbiz, ZOOMICI…) n'ont pas de page d'achat directe pour le vendeur.
const TRUSTED_MARKETPLACES = [/^amazon\./i, /^pccomponentes$/i];
const NO_DIRECT_BUY_LINK_MARKETPLACE = /^e\.?leclerc$/i;

// Offre sans lien direct vers une page d'achat : vendeur tiers E.Leclerc, URL absente / non http(s),
// ou offre sans marchand identifiable.
// Règle « neuf seulement » : produit reconditionné, d'occasion ou ouvert, repéré dans un titre ou une adresse.
const NOT_NEW_RE = /refurbished|reconditionn|reacondicionad|ricondizionat|generaluberholt|generalueberholt|\bgebraucht|\bb[\s_-]ware\b|\bd['’\s_-]occasion\b|\bsegunda[\s_-]mano\b/;
// Les mêmes adresses sont relues des milliers de fois par l'assistant : la réponse est gardée.
const NEUF_VU = new Map();
export function textIsNotNew(value) {
    let text = String(value == null ? '' : value);
    const vu = NEUF_VU.get(text);
    if (vu !== undefined) return vu;
    const cle = text;
    try { text = decodeURIComponent(text); } catch { /* adresse mal encodée : lue telle quelle */ }
    const oui = NOT_NEW_RE.test(text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
    if (NEUF_VU.size > 60000) NEUF_VU.clear();
    NEUF_VU.set(cle, oui);
    return oui;
}

export function offerIsExcluded(offer) {
    if (!offer) return true;
    const url = String(offer.url || '').trim();
    if (textIsNotNew(url)) return true;
    if (url && !/^https?:\/\//i.test(url)) return true;
    const merchant = String(offer.merchant || '').trim();
    if (!merchant) return true;
    return !offerSellerIsDirect(offer) && NO_DIRECT_BUY_LINK_MARKETPLACE.test(merchant);
}

// L'offre mène directement à la page d'achat du produit (lien http(s) valide, pas de marketplace sans page d'achat).
export function offerHasDirectBuyLink(offer) {
    if (!offer) return false;
    if (!/^https?:\/\//i.test(String(offer.url || '').trim())) return false;
    return !offerIsExcluded(offer);
}

export function offerIsTrustedMarketplace(offer) {
    if (!offer || offerSellerIsDirect(offer)) return false;
    const merchant = String(offer.merchant || '').trim();
    return TRUSTED_MARKETPLACES.some(re => re.test(merchant));
}

// Éligibilité d'une offre pour l'assistant budget :
// - en stock, prix valide (> 0) et relevée depuis moins de maxAgeH heures (24 h par défaut) ;
// - date de relevé absente, invalide ou trop dans le futur refusée ;
// - vendeur direct, ou vendeur tiers d'une marketplace de confiance si allowMarketplace est vrai.
export function offerEligibleForAssistant(offer, { nowMs = Date.now(), maxAgeH = OFFER_STALE_AFTER_H, allowMarketplace = false } = {}) {
    if (!offer || offer.stock !== true) return false;
    const price = Number(offer.price);
    if (!Number.isFinite(price) || price <= 0) return false;
    if (!offerHasDirectBuyLink(offer)) return false;
    if (!offerSellerIsDirect(offer) && !(allowMarketplace && offerIsTrustedMarketplace(offer))) return false;
    const t = offer.updatedAt ? new Date(offer.updatedAt).getTime() : NaN;
    if (!Number.isFinite(t)) return false;
    if (t > nowMs + FUTURE_TOLERANCE_MS) return false;
    return (nowMs - t) <= maxAgeH * 36e5;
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

// Prix total d'une offre : champ total s'il est valide, sinon prix article ; prix absent classé en dernier.
function offerTotalValue(offer) {
    const total = Number(offer && offer.total);
    if (Number.isFinite(total) && total > 0) return total;
    const price = Number(offer && offer.price);
    return Number.isFinite(price) && price > 0 ? price : Infinity;
}

// Ordre : offres fraîches en stock, puis offres en stock périmées, puis ruptures fraîches, puis ruptures périmées.
// À groupe égal : prix total croissant, puis prix article, puis marchand (ordre stable).
export function sortOffers(list, nowMs = Date.now()) {
    const rank = o => (o && o.stock ? 0 : 2) + (offerIsStale(o, nowMs) ? 1 : 0);
    return [...(list || [])].sort((a, b) =>
        (rank(a) - rank(b))
        || (offerTotalValue(a) - offerTotalValue(b))
        || ((Number(a && a.price) || Infinity) - (Number(b && b.price) || Infinity))
        || String((a && a.merchant) || '').localeCompare(String((b && b.merchant) || '')));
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
    const fallback = Number.isFinite(Number(fallbackShipping)) && Number(fallbackShipping) >= 0 ? Number(fallbackShipping) : 8.9;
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
    for (const known of byMerchant.values()) total += known == null ? fallback : known;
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
