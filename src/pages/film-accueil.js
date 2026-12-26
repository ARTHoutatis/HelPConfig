/* ============================================================
   Film 3D de l'accueil : le PC se démonte et se remonte pendant le défilement.
   Les images sont calculées d'avance (public/rendu/film, et public/rendu/clair/film en mode clair). Le navigateur les affiche
   seulement : aucun calcul 3D, donc fluide même sur un petit PC.
   - « h » : 84 images de 1600 x 800.
   - « l » : 42 images de 1120 x 560, si le PC est lent à les ouvrir.
   - « t » : 42 images de 640 x 800, pour le téléphone et les écrans en hauteur.
   - Quelques images seulement restent dépliées en mémoire, autour de la position.
   - Rien ne tourne quand la page ne bouge pas.
   ============================================================ */
import { estLeger, passerEnLeger } from './ambiance.js';
import { DEBUT, FIN, NOMS } from './film-noms.js';
import { avantTheme, imageDuTheme, quandThemeChange } from './theme.js';

const DOSSIER = import.meta.env.BASE_URL + 'rendu/film/';
const SERIES = {
    h: { nombre: 84, w: 1600, h: 800, garde: 12 },
    l: { nombre: 42, w: 1120, h: 560, garde: 9 },
    t: { nombre: 42, w: 640, h: 800, garde: 9 }
};
const HAUTEUR = matchMedia('(max-aspect-ratio: 17/10), (max-width: 899px)');

/* ---------- Noms des pièces quand le PC est démonté ---------- */
function creerNoms(n, classe) {
    const s = NOMS[n === 't' ? 't' : 'h'], svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${s.w} ${s.h}`);
    svg.setAttribute('class', classe);
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = s.noms.map(nom => `<path/><circle r="4"/><text text-anchor="middle">${nom}</text>`).join('');
    const traits = [...svg.querySelectorAll('path')], ronds = [...svg.querySelectorAll('circle')], textes = [...svg.querySelectorAll('text')];
    // f : numéro d'image sur 84. Entre deux places connues, on prend le milieu juste.
    const placer = f => {
        const u = Math.max(0, Math.min(s.points.length - 1.001, (f - DEBUT) / 2)), i = Math.floor(u), k = u - i, a = s.points[i], b = s.points[i + 1];
        const v = j => (a[j] + (b[j] - a[j]) * k).toFixed(1);
        s.noms.forEach((_, j) => {
            const q = j * 4, tx = v(q), ty = v(q + 1);
            textes[j].setAttribute('x', tx); textes[j].setAttribute('y', ty);
            if (!a[q + 2]) return;
            const x = v(q + 2), y = v(q + 3), dessous = Number(ty) > Number(y);
            traits[j].setAttribute('d', `M${tx} ${Number(ty) + (dessous ? -20 : 8)}L${x} ${y}`);
            ronds[j].setAttribute('cx', x); ronds[j].setAttribute('cy', y);
        });
        s.noms.forEach((_, j) => { if (!a[j * 4 + 2]) { traits[j].remove(); ronds[j].remove(); } });
    };
    return { svg, placer };
}

// Sans animation : l'image du PC démonté garde les noms des pièces.
export function nomsFixes(film) {
    const chap = film.querySelector('.film-pieces');
    if (!chap) return;
    for (const n of ['h', 't']) { const e = creerNoms(n, 'film-noms fixe-' + n); e.placer(40); chap.append(e.svg); }
}

// Temps mis pour déplier une grande image : c'est la vraie limite d'un petit PC.
async function largeAssezVite() {
    const reseau = navigator.connection || {};
    if (reseau.saveData || (navigator.deviceMemory || 8) <= 2) return false;
    try {
        const b = await (await fetch(DOSSIER + 'h/000.webp')).blob();
        let mieux = 1e3;
        for (let i = 0; i < 3; i++) {
            const t = performance.now();
            const image = await createImageBitmap(b);
            mieux = Math.min(mieux, performance.now() - t);
            image.close();
        }
        return mieux < 26;
    } catch { return false; }
}

// Lance le film. Renvoie la fonction qui l'arrête et remet la page fixe.
export function initFilm(film) {
    const scene = film.querySelector('.film-scene');
    const affiche = film.querySelector('.film-affiche');
    const chapitres = [...film.querySelectorAll('.film-chap')];
    const points = [...film.querySelectorAll('.film-points i')];
    if (!scene || !affiche || !window.createImageBitmap) return () => {};

    const canvas = document.createElement('canvas');
    canvas.className = 'film-image';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return () => {};
    affiche.after(canvas);
    let etiquettes = null;
    document.documentElement.classList.add('film-actif');
    // Les fondus entre textes commencent après la première image affichée.
    requestAnimationFrame(() => requestAnimationFrame(() => { if (!fin.signal.aborted) document.documentElement.classList.add('film-pret'); }));
    const fin = new AbortController();
    const ecouter = (cible, nom, fn, plus) => cible.addEventListener(nom, fn, { passive: true, signal: fin.signal, ...plus });

    let nom = '', serie = SERIES.l, fichiers = [], images = new Map(), enCours = new Set(), lot = 0;
    let haut = 0, course = 1, vise = 0, place = 0, dessinee = -1, sens = 1, boucle = 0, avant = 0;

    function vider() { lot++; for (const b of images.values()) b.close(); images = new Map(); enCours = new Set(); fichiers = []; dessinee = -1; }
    function choisir(n) {
        if (n === nom) return;
        vider();
        nom = n; serie = SERIES[n];
        if (etiquettes) etiquettes.svg.remove();
        etiquettes = creerNoms(n, 'film-noms'); canvas.after(etiquettes.svg);
        film.classList.remove('en-film');
        if (lance) charger();
        // La toile change de taille au premier dessin, pour ne pas montrer une image vide.
    }

    const adresse = (i, jour) => `${imageDuTheme(DOSSIER, jour)}${nom}/${String(i).padStart(3, '0')}.webp`;
    const voulue = () => Math.round(place * (serie.nombre - 1));

    /* ---------- Chargement : une image sur 12, puis on complète ---------- */
    let lance = false;
    function charger() {
        const monLot = lot, s = serie, ordre = [], vus = new Set();
        for (const pas of [12, 6, 3, 1]) for (let i = 0; i < s.nombre; i += pas) if (!vus.has(i)) { vus.add(i); ordre.push(i); }
        ordre.splice(1, 0, ...ordre.splice(ordre.indexOf(s.nombre - 1), 1));
        const suivant = async () => {
            while (ordre.length && monLot === lot) {
                const i = ordre.shift();
                try {
                    const r = await fetch(adresse(i), { priority: 'low' });
                    if (!r.ok) continue;
                    const b = await r.blob();
                    if (monLot !== lot) return;
                    fichiers[i] = b;
                    if (Math.abs(i - voulue()) <= 6) preparer();
                } catch { /* image absente : la plus proche est affichée */ }
            }
        };
        for (let k = 0; k < 4; k++) suivant();
    }
    const demarrer = () => { if (!lance && nom) { lance = true; charger(); } };

    /* ---------- Images dépliées autour de la position ---------- */
    function preparer() {
        const c = voulue(), n = serie.nombre, monLot = lot;
        const liste = [c];
        for (let k = 1; k <= 4; k++) liste.push(c + k * sens);
        liste.push(c - sens);
        // Si l'image voulue n'est pas encore là, on prend la plus proche.
        if (!fichiers[c]) for (let k = 1; k < 12; k++) if (fichiers[c - k] || fichiers[c + k]) { liste.push(fichiers[c - k] ? c - k : c + k); break; }
        for (const i of liste) {
            if (i < 0 || i >= n || !fichiers[i] || images.has(i) || enCours.has(i) || enCours.size > 5) continue;
            enCours.add(i);
            createImageBitmap(fichiers[i]).then(b => {
                if (monLot !== lot) { b.close(); return; }
                enCours.delete(i);
                images.set(i, b);
                while (images.size > serie.garde) {
                    let loin = -1, d = -1;
                    for (const j of images.keys()) { const e = Math.abs(j - voulue()); if (e > d) { d = e; loin = j; } }
                    images.get(loin).close(); images.delete(loin);
                }
                reveiller();
            }, () => enCours.delete(i));
        }
    }

    function dessiner() {
        const c = voulue();
        let i = -1;
        for (const j of images.keys()) if (i < 0 || Math.abs(j - c) < Math.abs(i - c)) i = j;
        if (i < 0 || i === dessinee) return;
        // Trop loin de la bonne image : on garde celle qui est affichée.
        if (dessinee >= 0 && Math.abs(i - c) > Math.abs(dessinee - c)) return;
        if (canvas.width !== serie.w || canvas.height !== serie.h) { canvas.width = serie.w; canvas.height = serie.h; }
        ctx.drawImage(images.get(i), 0, 0);
        dessinee = i;
        const f = i * 83 / (serie.nombre - 1), ouvert = f > DEBUT - 0.6 && f < FIN + 0.6;
        if (ouvert) etiquettes.placer(f);
        etiquettes.svg.classList.toggle('la', ouvert);
        // L'affiche nette reste devant tant qu'on est en haut de page.
        film.classList.toggle('en-film', !(c === 0 && i === 0));
    }

    /* ---------- Mode clair ou sombre : la même image, dans l'autre décor ---------- */
    let suite = null;
    const oublier = [avantTheme(async jour => {
        suite = null;
        if (dessinee < 0) return;
        const i = dessinee, n = nom, b = await (await fetch(adresse(i, jour))).blob();
        suite = { i, n, b, jour, image: await createImageBitmap(b) };
    }), quandThemeChange(jour => {
        const s = suite;
        suite = null;
        vider();
        if (s && s.n === nom && s.jour === jour) { fichiers[s.i] = s.b; images.set(s.i, s.image); dessiner(); }
        else film.classList.remove('en-film');
        if (lance) charger();
    })];

    /* ---------- Textes ---------- */
    let chapitre = -1;
    function textes() {
        let n = 0;
        chapitres.forEach((el, i) => { if (vise >= Number(el.dataset.de)) n = i; });
        if (n === chapitre) return;
        chapitre = n;
        chapitres.forEach((el, i) => { el.classList.toggle('la', i === n); el.classList.toggle('passe', i < n); });
        points.forEach((el, i) => el.classList.toggle('la', i === n));
    }

    /* ---------- Boucle : seulement pendant un mouvement ---------- */
    let mesures = 0, lentes = 0;
    function tour(t) {
        boucle = 0;
        const dt = Math.min(100, t - avant || 16);
        // Trop d'images en retard : on passe tout seul aux images légères.
        if (nom === 'h' && avant) {
            mesures++;
            if (dt > 34) lentes++;
            if (mesures >= 60) {
                if (lentes > 26) { passerEnLeger(); choisir('l'); }
                mesures = lentes = 0;
            }
        }
        avant = t;
        const ecart = vise - place;
        if (Math.abs(ecart) < 0.0008) place = vise;
        else { sens = ecart > 0 ? 1 : -1; place += ecart * (1 - Math.exp(-dt / 90)); }
        preparer();
        dessiner();
        if (place !== vise) reveiller(); else avant = 0;
    }
    function reveiller() { if (!boucle && !fin.signal.aborted) boucle = requestAnimationFrame(tour); }

    function mesurer() {
        haut = film.offsetTop - (parseFloat(getComputedStyle(scene).top) || 0);
        course = Math.max(1, film.offsetHeight - scene.offsetHeight);
        suivre();
    }
    function suivre() {
        const p = Math.max(0, Math.min(1, (scrollY - haut) / course));
        if (p === vise && chapitre >= 0) return;
        vise = p;
        textes();
        reveiller();
    }

    const regler = async () => {
        if (HAUTEUR.matches) return choisir('t');
        const large = await largeAssezVite();
        if (!fin.signal.aborted && !HAUTEUR.matches) { choisir(large ? 'h' : 'l'); if (scrollY > 40) demarrer(); }
    };
    ecouter(window, 'scroll', () => { demarrer(); suivre(); });
    ecouter(window, 'resize', mesurer);
    ecouter(HAUTEUR, 'change', regler);
    mesurer();

    // Au clavier, un lien d'un autre chapitre amène à ce chapitre.
    chapitres.forEach((el, i) => ecouter(el, 'focusin', () => {
        if (i === chapitre) return;
        const suite = i + 1 < chapitres.length ? Number(chapitres[i + 1].dataset.de) : 1;
        scrollTo({ top: haut + course * (Number(el.dataset.de) + suite) / 2, behavior: 'auto' });
    }));

    // Le film se charge après la page. Avec l'économie de données, il attend un défilement.
    const eco = navigator.connection && navigator.connection.saveData;
    const plusTard = () => setTimeout(async () => { await regler(); if (!eco) demarrer(); }, 200);
    if (document.readyState === 'complete') plusTard(); else ecouter(window, 'load', plusTard, { once: true });

    // Léger mouvement à la souris : l'image glisse de quelques points (pas en mode léger).
    if (!estLeger() && matchMedia('(hover: hover) and (pointer: fine)').matches) {
        let x = 0, y = 0, vx = 0, vy = 0, r = 0;
        const pas = () => {
            r = 0;
            x += (vx - x) * 0.09; y += (vy - y) * 0.09;
            film.style.setProperty('--px', x.toFixed(2) + 'px');
            film.style.setProperty('--py', y.toFixed(2) + 'px');
            if (Math.abs(vx - x) + Math.abs(vy - y) > 0.1) r = requestAnimationFrame(pas);
        };
        ecouter(scene, 'pointermove', e => {
            vx = (0.5 - e.clientX / innerWidth) * 12; vy = (0.5 - e.clientY / innerHeight) * 8;
            if (!r && !estLeger()) r = requestAnimationFrame(pas);
        });
    }

    return () => {
        fin.abort();
        oublier.forEach(fn => fn());
        cancelAnimationFrame(boucle);
        vider();
        canvas.remove();
        if (etiquettes) etiquettes.svg.remove();
        film.classList.remove('en-film');
        document.documentElement.classList.remove('film-actif', 'film-pret');
        chapitres.forEach((el, i) => { el.classList.toggle('la', i === 0); el.classList.remove('passe'); });
    };
}
