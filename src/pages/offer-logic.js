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
