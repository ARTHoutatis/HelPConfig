/* ============================================================
   Ambiance du site : choix automatique entre rendu complet et rendu léger,
   film de l'accueil et préparation des pages voisines.
   ============================================================ */
import { animations, quandAnimationsChangent } from './mouvement.js';

const CLE = 'helpconfig-leger';
let leger = null;

// Petit PC, téléphone, mémoire faible ou économie de données : rendu léger.
export function estLeger() {
    if (leger !== null) return leger;
    let garde = null;
    try { garde = sessionStorage.getItem(CLE); } catch { /* stockage bloqué */ }
    const reseau = navigator.connection || {};
    leger = garde === '1'
        || (navigator.deviceMemory || 8) <= 4
        || (navigator.hardwareConcurrency || 8) <= 4
        || !!reseau.saveData || /(^|-)[23]g/.test(reseau.effectiveType || '')
        || matchMedia('(max-width: 700px)').matches;
    return leger;
}

// Appelé quand l'affichage a été mesuré trop lent. Gardé jusqu'à la fermeture de l'onglet.
export function passerEnLeger() {
    leger = true;
    try { sessionStorage.setItem(CLE, '1'); } catch { /* stockage bloqué */ }
    document.documentElement.classList.add('leger');
}

export function initAmbiance() {
    document.documentElement.classList.toggle('leger', estLeger());

    // Le film suit l'interrupteur des animations, sans recharger la page.
    const film = document.getElementById('film');
    if (film) {
        let arreter = null, voulu = false, nommes = false;
        const regler = oui => {
            voulu = oui;
            if (oui && !arreter) import('./film-accueil.js').then(m => { if (voulu && !arreter) arreter = m.initFilm(film); }).catch(() => {});
            if (!oui && arreter) { arreter(); arreter = null; }
            if (!oui && !nommes) { nommes = true; import('./film-accueil.js').then(m => m.nomsFixes(film)).catch(() => {}); }
        };
        quandAnimationsChangent(regler);
        regler(animations());
    }

    // La page suivante est lue dès que la souris s'arrête sur son lien : la transition part tout de suite.
    if (HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
        const s = document.createElement('script');
        s.type = 'speculationrules';
        s.textContent = JSON.stringify({ prefetch: [{ where: { and: [{ href_matches: '/*' }, { not: { href_matches: '/api/*' } }] }, eagerness: 'moderate' }] });
        document.head.append(s);
    }
}
