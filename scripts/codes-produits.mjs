/**
 * HelPConfig - Codes-barres et vendeurs lus sur les fiches (sans réseau).
 *
 * Le code-barres (EAN) est le même dans toutes les boutiques : il relie deux offres du même produit
 * sans comparer les noms. Il est gardé dans l'offre (champ `ean`), donc il part avec elle si elle est retirée.
 *
 * Test : bun scripts/test-nouveautes.mjs
 */

/** EAN/UPC valide (clé de contrôle vérifiée), sans zéros au début. Vide si le texte n'est pas un code-barres. */
export function codeBarres(valeur) {
    const brut = String(valeur ?? '').trim();
    if (!/^\d{12,14}$/.test(brut)) return ''; // les codes courts ressemblent trop à une référence interne
    const c = brut.padStart(14, '0');
    let somme = 0;
    for (let i = 0; i < 13; i++) somme += Number(c[i]) * (i % 2 ? 1 : 3);
    if ((10 - (somme % 10)) % 10 !== Number(c[13])) return '';
    const net = c.replace(/^0+/, '');
    // Codes 2xx (EAN-13) : numéros internes à une boutique, sans valeur ailleurs.
    if (net.length < 10 || (net.length === 13 && net[0] === '2')) return '';
    return net;
}

/** Numéro d'article Alternate. Il est le même sur alternate.fr et alternate.de. */
export function articleAlternate(url) {
    const m = String(url || '').match(/^https?:\/\/www\.alternate\.(?:fr|de)\/.*\/product\/(\d+)/i);
    return m ? m[1] : '';
}

/**
 * Galaxus : le vendeur n'est pas dans le JSON-LD, mais dans les données de la page.
 * Réponse : 'direct', 'tiers' ou 'inconnu' (dans le doute, l'offre n'est pas prise).
 */
export function vendeurGalaxus(html) {
    const texte = String(html || '').replace(/\\"/g, '"');
    if (/"merchant":\s*\{/.test(texte)) return 'tiers';
    return /"merchant":\s*null/.test(texte) ? 'direct' : 'inconnu';
}

/** Galaxus France : 3,90 € de port sous 39 €, gratuit au-delà (page « Livraison », galaxus.fr/fr/guide/28). */
export const portGalaxus = prix => (Number(prix) >= 39 ? 0 : 3.9);

/** Codes-barres connus -> pièces du catalogue. */
export function indexCodes(composants, offres) {
    const index = new Map();
    for (const c of composants) for (const o of offres[c.id] || []) {
        if (!o || !o.ean) continue;
        if (!index.has(o.ean)) index.set(o.ean, new Set());
        index.get(o.ean).add(c);
    }
    return index;
}
