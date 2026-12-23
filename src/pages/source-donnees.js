/**
 * HelPConfig - Où lire les prix.
 * Sur le PC : le dossier /data du serveur privé, tenu à jour en continu.
 * En ligne : la branche « donnees » du dépôt, mise à jour toutes les 6 h par GitHub, si elle est plus récente
 * que les fichiers publiés avec le site. Si elle ne répond pas, les fichiers du site servent.
 */
import { fetchJson } from './fetch-retry.js';

const BRANCHE = 'https://raw.githubusercontent.com/ARTHoutatis/HelPConfig/donnees/';
const CHOIX_MS = 15 * 60 * 1000;

const hote = typeof location === 'undefined' ? 'localhost' : location.hostname;
export const EN_LIGNE = !['localhost', '127.0.0.1', '[::1]'].includes(hote);

let choix = null; // { t, promesse } : vrai si la branche « donnees » est la plus récente

async function brancheChoisie() {
    if (choix && Date.now() - choix.t < CHOIX_MS) return choix.promesse;
    const lire = url => fetchJson(url, { attempts: 1, timeoutMs: 6000 }).catch(() => null);
    choix = {
        t: Date.now(),
        promesse: Promise.all([lire(BRANCHE + 'stats.json'), lire('/data/stats.json')])
            .then(([b, s]) => !!(b && Date.parse(b.updatedAt) > (Date.parse(s && s.updatedAt) || 0)))
    };
    return choix.promesse;
}

// En ligne, le site peut être dans un sous-dossier (/HelPConfig/) : les images du catalogue le suivent.
export function adapterImages(donnees, dossier) {
    if (dossier !== '/' && donnees && Array.isArray(donnees.components)) {
        donnees.components.forEach(c => { if (c && typeof c.image === 'string') c.image = c.image.replace(/^\/(?=imgs\/)/, dossier); });
    }
    return donnees;
}

/** Lit un fichier de prix : components, offers, price-history, stats ou health. */
export async function lireDonnees(nom, options) {
    if (EN_LIGNE && await brancheChoisie()) {
        try {
            const donnees = await fetchJson(`${BRANCHE}${nom}.json`, { attempts: 2, timeoutMs: 30000 });
            return adapterImages(donnees, new URL('.', location.href).pathname);
        } catch { /* repli ci-dessous */ }
    }
    return fetchJson(`/data/${nom}.json`, options);
}
