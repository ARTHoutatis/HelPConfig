/**
 * HelPConfig - Couleur des boîtiers, seulement quand une boutique la dit.
 *
 * `couleur` sur une offre ou sur une fiche : « noir », « blanc »... ou null si on ne sait pas. Jamais supposée.
 * Une fiche qui mélange deux couleurs est séparée : chaque offre va sur la fiche de sa couleur.
 * Une offre dont la couleur est inconnue reste sur la fiche sans couleur.
 * Test : bun scripts/test-boitier-couleurs.mjs
 */
import { readFileSync } from 'node:fs';

const LUES = JSON.parse(readFileSync(new URL('./couleurs-lues.json', import.meta.url), 'utf8'));
const COULEURS = [
    ['noir', /\b(?:noire?|black|schwarz|negr[oa]|nero|nera)\b/],
    ['blanc', /\b(?:blanc|blanche|white|weiss|blanc[oa]|bianc[oa]|snow)\b/],
    ['gris', /\b(?:grise?|gr[ea]y|grau|dunkelgrau)\b/],
    ['argent', /\b(?:argent|silver|silber|plateado)\b/],
    ['rouge', /\b(?:rouge|rot|rojo)\b/],
    ['rose', /\b(?:rose|pink|rosa)\b/],
    ['bleu', /\b(?:bleue?|blue|blau|azul)\b/],
    ['vert', /\b(?:verte?|green|gruen|verde)\b/],
    ['beige', /\bbeige\b/]
];

/** Couleur écrite dans un nom ou une adresse. null si rien, ou si deux couleurs sont écrites. */
export function couleurLue(texte) {
    let t = String(texte || '');
    try { t = decodeURIComponent(t); } catch { /* adresse mal encodée : lue telle quelle */ }
    t = t.replace(/^https?:\/\/[^/]+/i, '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ');
    const vues = COULEURS.filter(([, re]) => re.test(t)).map(([nom]) => nom);
    return vues.length === 1 ? vues[0] : null;
}

/** Numéro d'article : le même numéro désigne le même produit, donc la même couleur. */
export function article(offre) {
    const url = String((offre && offre.url) || '');
    const essais = [
        ['alternate', /alternate\.[a-z]+\/.*\/product\/(\d+)/i], ['materiel', /materiel\.net\/produit\/(\d+)/i],
        ['rueducommerce', /rueducommerce\.fr\/p\/(r\d+)/i], ['topachat', /topachat\.com\/.*ref_est_(in\d+)/i],
        ['amazon', /amazon\.[a-z.]+\/(?:.*\/)?dp\/([A-Z0-9]{10})/i]
    ];
    for (const [boutique, re] of essais) {
        const m = url.match(re);
        if (m) return { boutique, numero: m[1], cle: `${boutique}:${m[1]}` };
    }
    return null;
}

/** Corrige les boîtiers du catalogue. Modifie data, offers et historique. */
export function separerCouleurs(data, offers, historyData) {
    const bilan = { separees: 0, offresDeplacees: 0 };
    const boitiers = data.components.filter(c => c && c.category === 'case');
    const listeDe = id => (Array.isArray(offers[id]) ? offers[id] : []);

    // Ce que les adresses et les noms de fiches disent d'un numéro d'article. Deux réponses différentes : on ne sait plus.
    const appris = new Map();
    for (const c of boitiers) {
        for (const o of listeDe(c.id)) {
            const a = article(o);
            const lue = couleurLue(o.url) || couleurLue(c.name);
            if (a && lue) appris.set(a.cle, appris.has(a.cle) && appris.get(a.cle) !== lue ? null : lue);
        }
    }
    const couleurOffre = o => {
        const a = article(o);
        return couleurLue(o.url) || (a && ((LUES[a.boutique] || {})[a.numero] || appris.get(a.cle))) || o.couleur || null;
    };

    const parId = new Map(data.components.map(c => [c.id, c]));
    const parNom = new Map(boitiers.map(c => [c.name.toLowerCase(), c]));
    for (const c of boitiers) {
        const groupes = new Map();
        for (const o of listeDe(c.id)) {
            const couleur = couleurOffre(o);
            if (couleur) o.couleur = couleur;
            if (!groupes.has(couleur)) groupes.set(couleur, []);
            groupes.get(couleur).push(o);
        }
        const duNom = couleurLue(c.name);
        const base = c.name; // nom avant tout changement
        const connues = [...groupes.keys()].filter(Boolean);
        const aPartir = duNom ? connues.filter(x => x !== duNom) : connues.length > 1 ? connues : [];
        // Plus rien ne resterait sur la fiche : elle garde la couleur la plus fréquente, et son adresse sur le site.
        if (!duNom && aPartir.length && !groupes.has(null)) {
            const garde = aPartir.sort((a, b) => groupes.get(b).length - groupes.get(a).length).shift();
            const nom = `${c.name} ${garde[0].toUpperCase()}${garde.slice(1)}`;
            if (parNom.has(nom.toLowerCase())) aPartir.push(garde);
            else { c.name = nom; parNom.set(nom.toLowerCase(), c); delete c.image; }
        }
        for (const couleur of aPartir) {
            const liste = groupes.get(couleur);
            const Couleur = couleur[0].toUpperCase() + couleur.slice(1);
            const nom = duNom ? base.replace(new RegExp(duNom, 'i'), Couleur) : `${base} ${Couleur}`;
            let cible = parNom.get(nom.toLowerCase());
            if (!cible) {
                let id = duNom ? c.id.replace(new RegExp(`-${duNom}\\b`), `-${couleur}`) : `${c.id}-${couleur}`;
                while (parId.has(id)) id += '-b';
                cible = { ...c, id, name: nom, price: 0, priceSource: 'offre déplacée' };
                delete cible.image; // la photo montre peut-être l'autre couleur
                data.components.push(cible);
                parId.set(id, cible);
                parNom.set(nom.toLowerCase(), cible);
                bilan.separees++;
            }
            const deja = new Set(listeDe(cible.id).map(o => o.merchant + '|' + o.url));
            offers[cible.id] = [...listeDe(cible.id), ...liste.filter(o => !deja.has(o.merchant + '|' + o.url))];
            offers[c.id] = listeDe(c.id).filter(o => !liste.includes(o));
            bilan.offresDeplacees += liste.length;
            // Historique : les points de ces boutiques suivent leurs offres, sauf si la fiche d'arrivée a déjà le sien.
            const produits = historyData && historyData.products;
            if (produits && Array.isArray(produits[c.id])) {
                const part = p => liste.some(o => o.merchant === p.merchant) && !offers[c.id].some(o => o.merchant === p.merchant);
                if (!(produits[cible.id] || []).length) produits[cible.id] = produits[c.id].filter(part);
                produits[c.id] = produits[c.id].filter(p => !part(p));
            }
            for (const x of [c, cible]) {
                const enStock = listeDe(x.id).filter(o => o.stock !== false);
                const best = (enStock.length ? enStock : listeDe(x.id)).slice().sort((a, b) => a.price + (a.shipping || 0) - b.price - (b.shipping || 0))[0];
                if (best) Object.assign(x, { price: Math.round((best.price + (best.shipping || 0)) * 100) / 100, priceSource: best.merchant, priceUpdatedAt: best.updatedAt });
            }
        }
    }
    // Couleur de la fiche : celle du nom, sinon celle de toutes ses offres, sinon inconnue.
    for (const c of data.components) {
        if (!c || c.category !== 'case') continue;
        const vues = new Set(listeDe(c.id).map(o => o.couleur || null));
        c.couleur = couleurLue(c.name) || (vues.size === 1 ? [...vues][0] : null);
    }
    return bilan;
}
