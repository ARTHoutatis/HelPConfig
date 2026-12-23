/**
 * HelPConfig - Prix démesurés : compare une offre aux autres offres du même produit, puis aux produits proches.
 *
 * Règles :
 * - une boutique qui vend elle-même garde son prix, même élevé : c'est le vrai prix publié ;
 * - seules les offres d'un vendeur tiers (ou d'Amazon sans vendeur connu) peuvent être écartées ;
 * - s'il n'y a pas assez de points de comparaison, l'offre est gardée ;
 * - aucun prix n'est corrigé ni inventé : l'offre est écartée, c'est tout.
 *
 * Usage :
 *   const controler = creerControlePrix(composants, offres);  // composants : tableau ; offres : { id: [offre] }
 *   controler(produit, offre)                                  // null si tout va bien, sinon la raison (texte)
 *
 * Test : bun scripts/test-prix-suspects.mjs
 */
import { offerSellerIsDirect } from '../src/pages/offer-logic.js';

const FOIS_MEME_PRODUIT = 1.8;   // plus de 1,8 fois le prix habituel du même produit
// Plus de X fois le prix habituel des produits proches. Alimentations et cartes mères : les gammes sont plus variées.
const FOIS_PROCHES = { ram: 2, storage: 2, gpu: 2, cpu: 2, psu: 3, motherboard: 3 };
const PROCHES_MIN = 5;           // il faut au moins 5 produits proches
const PRIX_UNIQUE_MIN = 5;       // même vendeur, même prix sur 5 produits différents...
const PRIX_UNIQUE_PART = 0.75;   // ... et bien moins cher que les autres boutiques : prix bidon

export const totalOffre = o => Number(o.price) + (Number(o.shipping) || 0);
const prixOk = o => !!o && Number(o.price) > 0;
const mediane = liste => {
    const t = [...liste].sort((a, b) => a - b);
    const m = t.length >> 1;
    return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
};

/** La boutique vend elle-même. Amazon sans nom de vendeur : on ne sait pas, donc non. */
export function vendeurSur(offre) {
    if (!offerSellerIsDirect(offre)) return false;
    return !(/^(amazon|aliexpress)/i.test(offre.merchant || '') && !offre.seller);
}

// Famille de comparaison. null : prix trop variés (boîtiers, refroidissement, cartes mères haut de gamme), pas de comparaison.
function famille(c) {
    if (c.category === 'ram') return ['ram', c.type, c.formFactor, c.capacityGo].join('|');
    if (c.category === 'storage') return ['storage', c.interface, c.capacityGo].join('|');
    if (c.category === 'psu') return ['psu', c.wattage, c.efficiency].join('|');
    if (c.category === 'gpu') return 'gpu';
    if (c.category === 'cpu') {
        const gamme = String(c.name || '').match(/Ryzen (?:Threadripper|\d)|Core Ultra \d|Core i\d/i);
        return gamme ? 'cpu|' + gamme[0].toLowerCase() : null;
    }
    if (c.category === 'motherboard') {
        const puce = String(c.name || '').match(/\b([ABH]\d{3})[EMI]?\b/i);
        return puce ? 'motherboard|' + puce[1].toUpperCase() : null;
    }
    return null;
}
function proche(c, x) {
    if (c.category === 'ram') return x.speed >= c.speed * 0.8 && x.speed <= c.speed * 1.25;
    if (c.category !== 'cpu' && c.category !== 'gpu') return true;
    if (!c.perfScore || !x.perfScore || Math.abs(x.perfScore - c.perfScore) > (c.category === 'cpu' ? 15 : 6)) return false;
    // La mémoire d'une carte graphique compte dans le prix : une 24 Go n'est pas comparée à une 16 Go.
    return c.category === 'cpu' || Number(x.vramGo) >= Number(c.vramGo);
}

export function creerControlePrix(composants, offres) {
    const familles = new Map();     // famille -> [{ c, prix }], prix le plus bas chez un vendeur sûr
    const memePrix = new Map();     // vendeur tiers + prix -> produits
    const clePrix = o => `${String(o.seller || '').trim().toLowerCase()}|${Number(o.price)}`;
    for (const c of composants) {
        const liste = (offres[c.id] || []).filter(prixOk);
        const surs = liste.filter(vendeurSur).map(totalOffre);
        const f = famille(c);
        if (f && surs.length) {
            if (!familles.has(f)) familles.set(f, []);
            familles.get(f).push({ c, prix: Math.min(...surs) });
        }
        for (const o of liste) {
            if (!o.seller || vendeurSur(o)) continue;
            const k = clePrix(o);
            if (!memePrix.has(k)) memePrix.set(k, new Set());
            memePrix.get(k).add(c.id);
        }
    }

    return function prixSuspect(produit, offre) {
        if (!produit || !prixOk(offre) || vendeurSur(offre)) return null;
        const prix = totalOffre(offre);
        const autres = (offres[produit.id] || []).filter(o => prixOk(o) && o !== offre
            && !(o.merchant === offre.merchant && o.url === offre.url) && !(offre.seller && o.seller === offre.seller));
        const surs = autres.filter(vendeurSur).map(totalOffre);
        // Prix habituel du produit : les boutiques qui vendent elles-mêmes, sinon au moins 3 autres offres.
        const habituel = surs.length ? mediane(surs) : autres.length >= 3 ? mediane(autres.map(totalOffre)) : null;
        if (habituel) {
            if (prix > habituel * FOIS_MEME_PRODUIT) return `prix démesuré (${prix.toFixed(2)} € contre ${habituel.toFixed(2)} € ailleurs)`;
            const pareils = offre.seller ? memePrix.get(clePrix(offre)) : null;
            if (pareils && pareils.size >= PRIX_UNIQUE_MIN && prix < habituel * PRIX_UNIQUE_PART) return `prix bidon (${prix.toFixed(2)} € sur ${pareils.size} produits différents du même vendeur)`;
            // Sans boutique sûre, les vendeurs tiers peuvent être tous trop chers : on regarde aussi les produits proches.
            if (surs.length) return null;
        }
        const f = famille(produit);
        const voisins = (f && familles.get(f) || []).filter(x => x.c.id !== produit.id && proche(produit, x.c)).map(x => x.prix);
        if (voisins.length < PROCHES_MIN) return null;
        const repere = mediane(voisins);
        if (prix > repere * FOIS_PROCHES[produit.category]) return `prix démesuré (${prix.toFixed(2)} € contre ${repere.toFixed(2)} € pour un produit proche)`;
        return null;
    };
}

/** Toutes les offres suspectes du catalogue : [{ id, offre, raison }]. Ne modifie rien. */
export function offresSuspectes(composants, offres) {
    const controler = creerControlePrix(composants, offres);
    const trouvees = [];
    for (const c of composants) for (const offre of offres[c.id] || []) {
        const raison = controler(c, offre);
        if (raison) trouvees.push({ id: c.id, offre, raison });
    }
    return trouvees;
}
