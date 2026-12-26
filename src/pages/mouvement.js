/* ============================================================
   Animations du site : un seul réglage pour toutes les pages.
   - Elles sont actives dès l'arrivée.
   - Le bouton « Animations » (en bas de chaque page) les coupe et garde ce choix.
   La classe « sans-anim » est posée sur <html> avant l'affichage par le petit script en tête de page.
   ============================================================ */
const CLE = 'helpconfig-anim';
const abonnes = new Set();
let choix = null;
try { choix = localStorage.getItem(CLE); } catch { /* stockage bloqué */ }

// Vrai si le site peut bouger.
export const animations = () => choix !== 'non';

const appliquer = () => {
    document.documentElement.classList.toggle('sans-anim', !animations());
    for (const fn of abonnes) fn(animations());
};

export function choisirAnimations(oui) {
    choix = oui ? 'oui' : 'non';
    try { localStorage.setItem(CLE, choix); } catch { /* stockage bloqué */ }
    appliquer();
}

export function quandAnimationsChangent(fn) {
    abonnes.add(fn);
    return () => abonnes.delete(fn);
}

/* Boutons de la page : l'interrupteur du bas (data-anim) et « Voir le PC s'ouvrir » (data-anim-on).
   Les blocs data-anim-off ne se voient que si les animations sont coupées. */
export function initBoutonsAnimations() {
    const inter = [...document.querySelectorAll('[data-anim]')];
    const lancer = [...document.querySelectorAll('[data-anim-on]')];
    const coupe = [...document.querySelectorAll('[data-anim-off]')];
    const afficher = oui => {
        inter.forEach(b => { b.hidden = false; b.setAttribute('aria-pressed', String(oui)); });
        coupe.forEach(b => { b.hidden = oui; });
    };
    inter.forEach(b => b.addEventListener('click', () => choisirAnimations(!animations())));
    lancer.forEach(b => b.addEventListener('click', () => choisirAnimations(true)));
    quandAnimationsChangent(afficher);
    afficher(animations());
}
