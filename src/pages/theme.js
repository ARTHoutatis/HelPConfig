/* ============================================================
   Décor du site : la nuit ou le jour.
   - Sans choix, le site suit le thème de l'appareil (Windows, téléphone…), même s'il change pendant la visite.
   - Le bouton de l'en-tête prend le dessus. Le choix est gardé dans le navigateur et suit d'une page à l'autre.
   - Revenir au thème de l'appareil avec le bouton efface ce choix : le site le suit de nouveau.
   - La classe « clair » est posée sur <html> avant l'affichage par le petit script en tête de page.
   - Les images 3D existent dans les deux décors : public/rendu et public/rendu/clair.
   ============================================================ */
import { animations } from './mouvement.js';

const CLE = 'helpconfig-theme';
const racine = globalThis.document?.documentElement;   // absent quand les tests chargent ce fichier sans page
const appareil = globalThis.matchMedia?.('(prefers-color-scheme: light)');
const abonnes = new Set(), preparations = new Set();

export const clair = () => !!racine?.classList.contains('clair');
// Adresse d'une image dans le décor voulu.
export const imageDuTheme = (url, jour = clair()) => (jour ? url.replace(/\/(rendu|apercu)\//, '/$1/clair/') : url);

// fn(jour) est appelée juste après le changement de décor.
export function quandThemeChange(fn) {
    abonnes.add(fn);
    return () => abonnes.delete(fn);
}
// fn(jour) charge ce qu'il faut avant le changement, pour ne rien montrer à moitié.
export function avantTheme(fn) {
    preparations.add(fn);
    return () => preparations.delete(fn);
}

const poserImage = el => el.setAttribute(el.tagName === 'IMG' ? 'src' : el.tagName === 'SOURCE' ? 'srcset' : 'href', imageDuTheme(el.dataset.image));

function appliquer(jour) {
    racine.classList.toggle('clair', jour);
    const couleur = document.querySelector('meta[name="theme-color"]');
    if (couleur) couleur.content = jour ? '#F2F6FC' : '#05080F';
    document.querySelectorAll('[data-image]').forEach(poserImage);
    nommerBoutons();
    for (const fn of abonnes) fn(jour);
}

function nommerBoutons() {
    document.querySelectorAll('[data-theme]').forEach(b => {
        b.title = clair() ? 'Mode sombre' : 'Mode clair';
        b.setAttribute('aria-label', clair() ? 'Passer en mode sombre' : 'Passer en mode clair');
    });
}

/* Images visibles à l'écran : elles sont chargées avant le changement (0,7 seconde au plus). */
function chargerImages(jour) {
    const urls = new Set();
    for (const el of document.querySelectorAll('[data-image]')) if (el.tagName !== 'SOURCE' && el.getClientRects().length && el.getBoundingClientRect().top < innerHeight) urls.add(imageDuTheme(el.dataset.image, jour));
    for (const el of document.querySelectorAll('.bandeau, .cta-section, .film-chap')) {
        if (el.getBoundingClientRect().top > innerHeight) continue;
        const u = /url\("?([^")]+)/.exec(getComputedStyle(el, el.classList.contains('bandeau') ? '::after' : null).backgroundImage);
        if (u) urls.add(imageDuTheme(u[1].replace('/rendu/clair/', '/rendu/'), jour));
    }
    const lire = [...urls].map(u => { const i = new Image(); i.src = u; return i.decode().catch(() => {}); });
    return Promise.race([Promise.all([...lire, ...[...preparations].map(fn => Promise.resolve(fn(jour)).catch(() => {}))]), new Promise(r => setTimeout(r, 700))]);
}

let enCours = false;
async function changer(bouton) {
    if (enCours) return;
    enCours = true;
    const jour = !clair();
    try {
        if (jour === appareil.matches) localStorage.removeItem(CLE);
        else localStorage.setItem(CLE, jour ? 'clair' : 'sombre');
    } catch { /* stockage bloqué */ }
    await chargerImages(jour);
    if (!animations() || !document.startViewTransition || document.hidden) { appliquer(jour); enCours = false; return; }
    // Le nouveau décor s'ouvre en cercle depuis le bouton.
    const r = bouton.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    racine.style.setProperty('--tx', x + 'px');
    racine.style.setProperty('--ty', y + 'px');
    racine.style.setProperty('--tr', Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + 'px');
    racine.classList.add('change-theme');
    const fini = () => { racine.classList.remove('change-theme'); enCours = false; };
    document.startViewTransition(() => appliquer(jour)).finished.then(fini, fini);
}

export function initTheme() {
    nommerBoutons();
    document.querySelectorAll('[data-theme]').forEach(b => b.addEventListener('click', () => changer(b)));
    // Même décor dans les autres onglets, sur une page retrouvée avec « Précédent », et quand l'appareil change de thème.
    const relire = () => {
        let voulu = null;
        try { voulu = localStorage.getItem(CLE); } catch { /* stockage bloqué */ }
        const jour = voulu ? voulu === 'clair' : appareil.matches;
        if (jour !== clair() && !enCours) appliquer(jour);
    };
    appareil.addEventListener('change', relire);
    addEventListener('storage', e => { if (e.key === CLE || e.key === null) relire(); });
    addEventListener('pageshow', e => { if (e.persisted) relire(); });
}
