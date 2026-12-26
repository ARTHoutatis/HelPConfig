/* ============================================================
   Visite du PC au doigt (téléphone et tablette) : on fait glisser, la caméra va d'une pièce à l'autre.
   Les images sont calculées d'avance (public/rendu/visite, par scripts/rendu-3d/visite.py).
   Le téléphone les affiche seulement : aucun calcul 3D, et rien ne tourne quand la page ne bouge pas.
   ============================================================ */
import { animations, quandAnimationsChangent } from './mouvement.js';
import { avantTheme, imageDuTheme, quandThemeChange } from './theme.js';
import { CASES, GRILLES, PAS } from './visite-zones.js';

const DOSSIER = import.meta.env.BASE_URL + 'rendu/visite/';
const GARDE = 9;                    // images dépliées en mémoire
const LETTRES = { b: 'boitiers', g: 'gpu', r: 'ram', p: 'cpu', v: 'refroidissement', m: 'carte-mere', s: 'stockage', a: 'alimentation', e: 'ecrans', c: 'souris-clavier' };

export function initVisite(tour, ouvrir) {
    const piste = tour.querySelector('.tour-piste'), ecran = tour.querySelector('.tour-ecran'), affiche = ecran.querySelector('img');
    const vues = [...piste.children], traits = [...tour.querySelectorAll('.tour-traits i')];
    const [reculer, avancer] = tour.querySelectorAll('.tour-fleche');
    const derniere = (vues.length - 1) * PAS;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = canvas.height = Math.min(960, Math.round(ecran.clientWidth * Math.min(devicePixelRatio || 1, 2.5)) || 800);
    const ctx = canvas.getContext('2d', { alpha: false });
    affiche.after(canvas);

    let fichiers = [], images = new Map(), enCours = new Set(), demandes = new Set(), lot = 0, actifs = 0;
    let largeur = 1, vise = 0, place = 0, dessinee = -1, melange = -1, boucle = 0, avant = 0, ici = -1, montree = false, commencee = false;

    /* ---------- Chargement : d'abord l'arrêt affiché, puis le chemin vers les voisins ----------
       Tant qu'on n'a pas touché la visite, seul le premier trajet est chargé. */
    const adresse = (i, jour) => `${imageDuTheme(DOSSIER, jour)}${String(i).padStart(3, '0')}.webp`;
    const eco = navigator.connection && navigator.connection.saveData;
    function prochaine() {
        const c = place, arret = Math.round(c / PAS) * PAS;
        let mieux = -1, note = Infinity;
        for (let i = 0; i <= derniere; i++) {
            if (demandes.has(i)) continue;
            const estArret = i % PAS === 0;
            if (!commencee && i > (estArret ? 2 * PAS : PAS)) continue;
            if (!estArret && (eco || !animations())) continue;
            // Une image d'arrêt compte plus. Une image de passage sur deux arrive d'abord.
            const n = Math.abs(i - arret) + (i < arret ? 3 : 0) + (estArret ? -PAS * 1.2 : i % 2 ? 4 : 0);
            if (n < note) { note = n; mieux = i; }
        }
        return mieux;
    }
    async function charger() {
        if (actifs >= 4 || !montree) return;
        const i = prochaine(), monLot = lot;
        if (i < 0) return;
        demandes.add(i);
        actifs++;
        try {
            const r = await fetch(adresse(i), { priority: i % PAS ? 'low' : 'auto' });
            const b = r.ok ? await r.blob() : null;
            if (b && monLot === lot) { fichiers[i] = b; if (Math.abs(i - place) <= PAS) reveiller(); }
        } catch { /* image absente : la plus proche est affichée */ }
        actifs--;
        charger();
        charger();
    }

    function preparer() {
        const c = Math.round(place), monLot = lot, liste = [];
        for (let k = 0; k <= PAS && liste.length < 5; k++) for (const i of k ? [c + k, c - k] : [c]) if (fichiers[i] && !liste.includes(i)) liste.push(i);
        for (const i of liste) {
            if (images.has(i) || enCours.has(i) || enCours.size > 4) continue;
            enCours.add(i);
            createImageBitmap(fichiers[i]).then(b => {
                if (monLot !== lot) { b.close(); return; }
                enCours.delete(i);
                images.set(i, b);
                while (images.size > GARDE) {
                    let loin = -1, d = -1;
                    for (const j of images.keys()) if (Math.abs(j - place) > d) { d = Math.abs(j - place); loin = j; }
                    images.get(loin).close();
                    images.delete(loin);
                }
                reveiller();
            }, () => enCours.delete(i));
        }
    }

    // Les deux images les plus proches sont fondues l'une dans l'autre : le mouvement reste doux avec peu d'images.
    function dessiner() {
        let a = -1, b = -1;
        for (const j of images.keys()) {
            if (j <= place && (a < 0 || j > a)) a = j;
            if (j >= place && (b < 0 || j < b)) b = j;
        }
        if (a < 0) a = b;
        if (b < 0) b = a;
        if (a < 0) return;
        const t = b > a ? (place - a) / (b - a) : 0, k = Math.round(Math.max(0, Math.min(1, (t - 0.25) * 2)) * 20) / 20;
        if (a + b / 1000 === dessinee && k === melange) return;
        const c = canvas.width;
        ctx.globalAlpha = 1;
        ctx.drawImage(images.get(k === 1 ? b : a), 0, 0, c, c);
        if (k > 0 && k < 1) { ctx.globalAlpha = k; ctx.drawImage(images.get(b), 0, 0, c, c); }
        dessinee = a + b / 1000;
        melange = k;
        ecran.classList.add('la');
    }

    /* ---------- Position : elle suit le doigt ---------- */
    function image(t) {
        boucle = 0;
        const dt = Math.min(64, t - avant || 16), ecart = vise - place;
        avant = t;
        if (!animations()) place = Math.round(vise / PAS) * PAS;
        else place = Math.abs(ecart) < 0.02 ? vise : place + ecart * (1 - Math.exp(-dt / 55));
        preparer();
        dessiner();
        if (animations() && place !== vise) reveiller(); else { avant = 0; charger(); }
    }
    function reveiller() { if (!boucle) boucle = requestAnimationFrame(image); }

    // Une fois la visite commencée, l'image et la fiche doivent se voir en entier : la page bouge juste ce qu'il faut.
    // Seulement après un changement de pièce : faire défiler la page reste libre.
    let doigt = false, repos = 0, change = false;
    function montrer() {
        clearTimeout(repos);
        if (change) repos = setTimeout(() => {
            if (doigt || !montree) return;
            change = false;
            const r = tour.getBoundingClientRect(), entete = document.querySelector('header')?.offsetHeight || 0;
            const haut = r.top - entete, bas = r.bottom + 14 - innerHeight;
            const plus = haut > 0 && bas > 0 ? Math.min(haut, bas) : haut < 0 && bas < 0 ? Math.max(haut, bas) : 0;
            if (Math.abs(plus) > 4) scrollBy({ top: plus, behavior: animations() ? 'smooth' : 'auto' });
        }, 180);
    }
    piste.addEventListener('touchstart', () => { doigt = commencee = true; charger(); }, { passive: true });
    for (const fin of ['touchend', 'touchcancel']) piste.addEventListener(fin, e => { doigt = e.touches.length > 0; montrer(); }, { passive: true });

    const numero = () => Math.round(vise / PAS);
    function suivre() {
        if (!montree) return;
        vise = Math.max(0, Math.min(derniere, piste.scrollLeft / largeur * PAS));
        const n = numero();
        if (n !== ici) {
            change = ici >= 0;
            ici = n;
            vues.forEach((v, i) => v.classList.toggle('ici', i === n));
            traits.forEach((v, i) => v.classList.toggle('ici', i <= n));
            reculer.disabled = n === 0;
            avancer.disabled = n === vues.length - 1;
        }
        if (vise > 0.5) commencee = true;
        reveiller();
        charger();
    }
    function aller(n) {
        n = Math.max(0, Math.min(vues.length - 1, n));
        commencee = true;
        piste.scrollTo({ left: n * largeur, behavior: animations() ? 'smooth' : 'auto' });
    }
    function mesurer() {
        montree = tour.offsetWidth > 0;
        if (!montree) return;           // un guide est ouvert : on garde la place pour le retour
        const garde = ici;
        largeur = vues[1].offsetLeft - vues[0].offsetLeft || 1;
        if (garde > 0) piste.scrollTo({ left: garde * largeur, behavior: 'auto' });
        suivre();
        for (let k = 0; k < 4; k++) charger();
    }

    /* ---------- Toucher ---------- */
    reculer.addEventListener('click', () => aller(numero() - 1));
    avancer.addEventListener('click', () => aller(numero() + 1));
    tour.querySelector('.tour-debut').addEventListener('click', () => aller(1));
    const plonger = section => {
        const partir = () => { ouvrir(section); scrollTo({ top: 0, behavior: 'auto' }); };
        if (!animations() || !canvas.animate) { partir(); return; }
        canvas.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 280, easing: 'cubic-bezier(0.5, 0, 0.8, 0.4)' }).finished.then(partir, partir);
    };
    // Pièce sous le doigt. Une petite pièce se touche aussi juste à côté.
    function piece(e) {
        const r = ecran.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * CASES), y = Math.floor((e.clientY - r.top) / r.height * CASES);
        const lire = (u, v) => (u < 0 || v < 0 || u >= CASES || v >= CASES ? '.' : GRILLES[ici][v * CASES + u]);
        const juste = lire(x, y);
        if (!'.bm'.includes(juste)) return juste;
        for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) if ('rsp'.includes(lire(x + u, y + v))) return lire(x + u, y + v);
        return juste;
    }
    // « Voir le guide » : on plonge dans l'image avant que main.js ouvre le guide.
    piste.addEventListener('click', e => {
        const lien = e.target.closest('a[data-section]');
        if (!lien || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        plonger(lien.dataset.section);
    }, true);
    piste.addEventListener('click', e => {
        if (e.target.closest('.tour-carte')) return;
        const l = piece(e), section = LETTRES[l];
        if (!section) return;
        const n = vues.findIndex(v => v.dataset.section === section);
        if (n === ici) plonger(section);
        // De près, le fond de l'image (boîtier, carte mère) ne fait rien : ce serait un hasard.
        else if (ici === 0 || !'bm'.includes(l)) aller(n);
    });

    /* ---------- Mode clair ou sombre : la même image, dans l'autre décor ---------- */
    let suite = null;
    avantTheme(async jour => {
        suite = null;
        if (dessinee < 0) return;
        const i = numero() * PAS, b = await (await fetch(adresse(i, jour))).blob();
        suite = { i, b, jour, image: await createImageBitmap(b) };
    });
    quandThemeChange(jour => {
        lot++;
        for (const b of images.values()) b.close();
        images = new Map(); enCours = new Set(); demandes = new Set(); fichiers = [];
        dessinee = -1;
        if (suite && suite.jour === jour) { fichiers[suite.i] = suite.b; demandes.add(suite.i); images.set(suite.i, suite.image); dessiner(); }
        else ecran.classList.remove('la');
        suite = null;
        for (let k = 0; k < 4; k++) charger();
    });

    quandAnimationsChangent(suivre);
    piste.addEventListener('scroll', () => { suivre(); montrer(); }, { passive: true });
    new ResizeObserver(mesurer).observe(piste);
    mesurer();
}
