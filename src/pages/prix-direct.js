/**
 * HelPConfig - Prix en direct (côté page)
 * Demande au serveur privé de relire les prix des pièces choisies, puis affiche chaque prix dès qu'il arrive.
 * Sans serveur privé (site en ligne), la route n'existe pas : seul le lien « Voir le prix du jour » s'affiche.
 *
 * Amazon, AliExpress et PcComponentes refusent la lecture automatique. Leur ancien prix reste affiché avec sa date,
 * avec un lien vers la page. Sur le serveur privé, on peut noter le prix qu'on vient de voir.
 */
import './assets/prix-direct.css';

const ROUTE = '/api/prix-direct';
const AUTO_AGE_MS = 60 * 60 * 1000;     // pièce choisie ou visible : relire si un prix a plus d'une heure
const AUTO_REPOS_MS = 60 * 60 * 1000;   // une même pièce n'est pas redemandée toute seule avant une heure
const LOT_VISIBLE = 6;                  // pièces visibles relues par petits lots : celles à l'écran passent d'abord
const SUIVI_MS = 20 * 1000;             // toutes les 20 s, la page prend les prix relus par le serveur
const MAX_PIECES = 20;                  // même limite que le serveur
const SANS_LECTURE = /^(amazon|aliexpress|pccomponentes)/i;
const JOUR_MS = 24 * 60 * 60 * 1000;
const LIGNES_MAX = 3;                   // offres anciennes montrées sur une carte, les moins chères d'abord

let outils = null;          // fonctions données par le configurateur
let disponible = false;
let boite = null;
let actif = false;          // une demande est en cours
let attente = new Set();    // pièces à relire ensuite
const demandees = new Map(); // pièce -> heure de la dernière demande
const bilans = new Map();    // pièce -> { lus, changes, nonLus: Map(marchand -> raison), fini }
let avancement = null;       // { fait, total }
let minuterie = null;
let redessin = null;
let erreur = '';
let lot = [];                // pièces de la demande en cours
const visibles = new Set();  // cartes affichées à l'écran
let oeil = null;             // surveille les cartes qui entrent à l'écran
let suivi = { depuis: 0, demarrage: '' };

let saisie = null;           // { id, url, prix, stock, message, confirme, envoi } : prix en train d'être noté

const pluriel = (n, un, plusieurs) => `${n} ${n > 1 ? plusieurs : un}`;

function nouveauBilan() {
    return { lus: 0, changes: 0, recents: 0, nonLus: new Map(), fini: false };
}

function resume(liste) {
    const total = nouveauBilan();
    for (const b of liste) {
        total.lus += b.lus;
        total.changes += b.changes;
        total.recents += b.recents;
        b.nonLus.forEach((raison, marchand) => total.nonLus.set(marchand, raison));
    }
    const morceaux = [];
    if (total.lus) morceaux.push(`${pluriel(total.lus, 'prix vérifié', 'prix vérifiés')} à l'instant, ${total.changes ? pluriel(total.changes, 'changement', 'changements') : 'aucun changement'}`);
    if (total.recents) morceaux.push(`${pluriel(total.recents, 'prix déjà vérifié', 'prix déjà vérifiés')} il y a moins de 10 min`);
    if (total.nonLus.size) morceaux.push(`Pas pu lire : ${[...total.nonLus.keys()].join(', ')} (ancien prix et ancienne date gardés)`);
    return { texte: morceaux.join('. '), detail: [...total.nonLus].map(([m, r]) => `${m} : ${r}`).join('\n') };
}

function dessinerBoite() {
    if (!boite) return;
    const ids = outils.idsChoisis();
    boite.hidden = !disponible || !ids.length;
    if (boite.hidden) return;
    const bouton = boite.querySelector('button');
    const texte = boite.querySelector('p');
    const enCours = actif && ids.some(id => lot.includes(id));
    bouton.disabled = enCours;
    bouton.textContent = enCours ? 'Lecture des prix…' : 'Actualiser les prix maintenant';
    let message = '';
    let detail = '';
    if (enCours) message = avancement && avancement.total ? `${avancement.fait} sur ${avancement.total} fiches lues dans les boutiques.` : 'Demande envoyée aux boutiques.';
    else if (erreur) message = erreur;
    else {
        const r = resume(ids.map(id => bilans.get(id)).filter(b => b && b.fini));
        message = r.texte ? r.texte + '.' : 'Relit tout de suite les prix de ta config dans les boutiques.';
        detail = r.detail;
    }
    if (texte.textContent !== message) texte.textContent = message;
    texte.title = detail;
}

// Les prix arrivent un par un : on regroupe les mises à jour de l'affichage.
const aRedessiner = new Set();
function redessiner(ids) {
    ids.forEach(id => aRedessiner.add(id));
    if (redessin) return;
    redessin = setTimeout(() => {
        redessin = null;
        const liste = [...aRedessiner];
        aRedessiner.clear();
        outils.redessiner(liste);
    }, 400);
}

const aRelire = id => Date.now() - (demandees.get(id) || 0) > AUTO_REPOS_MS
    && outils.offresBrutes(id).some(o => Date.now() - Date.parse(o.updatedAt) > AUTO_AGE_MS);

function recevoir(ligne) {
    if (ligne.type === 'debut') { avancement = { fait: 0, total: ligne.total }; dessinerBoite(); return; }
    if (ligne.type === 'erreur') throw new Error('lecture');
    if (ligne.type !== 'offre') return;
    const b = bilans.get(ligne.id) || nouveauBilan();
    bilans.set(ligne.id, b);
    if (ligne.etat === 'recent') b.recents++;
    else if (ligne.offre) {
        b.lus++;
        if (ligne.etat === 'change') b.changes++;
        outils.appliquer(ligne.id, ligne.offre);
        redessiner([ligne.id]);
    } else b.nonLus.set(ligne.marchand, ligne.raison);
    if (avancement && ligne.etat !== 'recent') avancement.fait = Math.min(avancement.total, avancement.fait + 1);
    dessinerBoite();
}

async function lancer() {
    if (actif || !disponible) return;
    // D'abord les pièces demandées ou choisies, puis celles qu'on voit à l'écran.
    const ids = attente.size ? [...attente].slice(0, MAX_PIECES) : [...visibles].filter(aRelire).slice(0, LOT_VISIBLE);
    if (!ids.length) return;
    lot = ids;
    ids.forEach(id => { attente.delete(id); demandees.set(id, Date.now()); bilans.set(id, nouveauBilan()); });
    actif = true;
    erreur = '';
    avancement = null;
    redessiner(ids);
    dessinerBoite();
    try {
        const reponse = await fetch(ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }) });
        if (!reponse.ok || !reponse.body) throw new Error('HTTP ' + reponse.status);
        const lecteur = reponse.body.getReader();
        const decodeur = new TextDecoder();
        let reste = '';
        for (;;) {
            const { value, done } = await lecteur.read();
            reste += decodeur.decode(value || new Uint8Array(), { stream: !done });
            const lignes = reste.split('\n');
            reste = lignes.pop();
            lignes.filter(Boolean).forEach(l => recevoir(JSON.parse(l)));
            if (done) break;
        }
    } catch {
        erreur = 'La lecture des prix s\'est arrêtée. Les prix affichés gardent leur date. Tu peux réessayer.';
    }
    ids.forEach(id => { const b = bilans.get(id); if (b) b.fini = true; });
    actif = false;
    lot = [];
    redessiner(ids);
    dessinerBoite();
    if (erreur) attente.clear();
    else lancer();
}

function demander(ids) {
    if (!disponible) return;
    ids.forEach(id => attente.add(id));
    lancer();
}

/** Appelé à chaque changement de la config : relit les pièces choisies dont un prix a plus d'une heure. */
export function prixDirectSelection() {
    if (!outils || !disponible) return;
    dessinerBoite();
    clearTimeout(minuterie);
    minuterie = setTimeout(() => {
        const ids = outils.idsChoisis().filter(aRelire);
        if (ids.length) demander(ids);
    }, 700);
}

export const prixDirectActif = () => disponible;

/** Appelé quand la liste des pièces change : relit toutes seules les pièces visibles. */
export function prixDirectVisibles() {
    if (!disponible || typeof IntersectionObserver !== 'function') return;
    if (oeil) oeil.disconnect();
    visibles.clear();
    let attenteVue = null;
    oeil = new IntersectionObserver(entrees => {
        entrees.forEach(e => {
            const id = e.target.querySelector('[data-pick]')?.dataset.pick;
            if (!id) return;
            if (e.isIntersecting) visibles.add(id);
            else visibles.delete(id);
        });
        // Petite attente : on ne lit pas tout ce qui défile vite.
        clearTimeout(attenteVue);
        attenteVue = setTimeout(lancer, 700);
    });
    document.querySelectorAll('#product-list .product-card').forEach(c => oeil.observe(c));
}

// Prend les prix que le serveur a relus tout seul depuis la dernière fois.
async function suivre() {
    if (document.hidden) return;
    try {
        const r = await (await fetch(`${ROUTE}?depuis=${suivi.depuis}`, { cache: 'no-store' })).json();
        const redemarre = suivi.demarrage && suivi.demarrage !== r.demarrage;
        suivi = { depuis: r.heure - 5000, demarrage: r.demarrage };
        if (redemarre) { outils.recharger(); return; } // le serveur a redémarré : on relit les fichiers
        const changees = (r.offres || []).filter(({ id, offre }) => {
            const o = outils.offresBrutes(id).find(x => x.merchant === offre.merchant && x.url === offre.url);
            return o && Date.parse(o.updatedAt) < Date.parse(offre.updatedAt);
        });
        changees.forEach(({ id, offre }) => outils.appliquer(id, offre));
        if (changees.length) redessiner(changees.map(x => x.id));
    } catch { /* serveur occupé ou arrêté : on réessaie au prochain tour */ }
}

/** Bouton et résultat affichés sur la carte d'une pièce, dans la liste de choix. */
export function prixDirectCarte(id) {
    if (!outils || !outils.offresBrutes(id).length) return { bouton: '', note: '' };
    const anciennes = lignesAnciennes(id);
    if (!disponible) return { bouton: '', note: anciennes };
    const b = bilans.get(id);
    const lecture = (b && !b.fini) || attente.has(id);
    const texte = b && b.fini ? resume([b]).texte : '';
    // Le texte vient du serveur : il passe toujours par l'échappement du configurateur.
    return {
        bouton: `<button type="button" class="btn-watch" data-prix-direct="${outils.echapper(id)}"${lecture ? ' disabled' : ''}>${lecture ? 'Lecture des prix…' : 'Actualiser les prix'}</button>`,
        note: (texte ? `<p class="prix-direct-note">${outils.echapper(texte)}.</p>` : '') + anciennes
    };
}

/* ---------- Boutiques sans lecture automatique ---------- */

function lignesAnciennes(id) {
    const e = outils.echapper;
    const offres = outils.offresBrutes(id)
        .filter(o => SANS_LECTURE.test(o.merchant) && /^https:\/\//.test(String(o.url)) && Date.now() - Date.parse(o.updatedAt) > JOUR_MS)
        .sort((a, b) => a.price - b.price).slice(0, LIGNES_MAX);
    if (!offres.length) return '';
    return `<ul class="prix-anciens">${offres.map(o => {
        const jours = Math.max(1, Math.round((Date.now() - Date.parse(o.updatedAt)) / JOUR_MS));
        const ici = saisie && saisie.id === id && saisie.url === o.url ? saisie : null;
        return `<li>
            <span>${e(o.merchant)} : ${e(Number(o.price).toFixed(2).replace('.', ','))} € il y a ${jours} jour${jours > 1 ? 's' : ''}</span>
            <a href="${e(o.url)}" target="_blank" rel="noopener noreferrer">Voir le prix du jour</a>
            ${disponible && !ici ? `<button type="button" class="btn-watch" data-noter-prix="${e(id)}" data-url="${e(o.url)}">Noter le prix vu</button>` : ''}
            ${ici ? `<form data-prix-vu>
                <label>Prix vu, sans le port <input name="prix" data-prix-saisi type="number" inputmode="decimal" min="1" step="0.01" required value="${e(String(ici.prix))}"></label>
                <label><input name="stock" type="checkbox"${ici.stock ? ' checked' : ''}> En stock</label>
                <button type="submit" class="btn-watch"${ici.envoi ? ' disabled' : ''}>${ici.confirme ? 'Oui, c\'est bien ce prix' : 'Enregistrer'}</button>
                <button type="button" class="btn-watch" data-annuler-prix>Annuler</button>
                ${ici.message ? `<p role="alert">${e(ici.message)}</p>` : ''}
            </form>` : ''}
        </li>`;
    }).join('')}</ul>`;
}

function dessinerSaisie(id) {
    outils.redessiner([id]);
    setTimeout(() => document.querySelector('[data-prix-vu] input[name="prix"]')?.focus(), 50);
}

async function envoyerPrixVu(form) {
    const s = saisie;
    if (!s || s.envoi) return;
    const prix = Number(form.elements.prix.value);
    const confirme = s.confirme === prix; // prix changé depuis la question : on redemande
    Object.assign(s, { prix: form.elements.prix.value, stock: form.elements.stock.checked, envoi: true, message: '', confirme: false });
    try {
        const reponse = await fetch(ROUTE, {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ prixVu: { id: s.id, url: s.url, prix, stock: s.stock, confirme } })
        });
        const r = await reponse.json();
        if (r.offre) { outils.appliquer(s.id, r.offre); saisie = null; outils.redessiner([s.id]); return; }
        if (r.aConfirmer) { s.confirme = prix; s.message = `${r.aConfirmer} Vérifie que c'est la même pièce, neuve.`; } else s.message = r.erreur || 'Prix non enregistré.';
    } catch { s.message = 'Le serveur ne répond pas. Réessaie.'; }
    s.envoi = false;
    dessinerSaisie(s.id);
}

function brancherSaisie() {
    document.addEventListener('click', e => {
        const noter = e.target.closest('[data-noter-prix]');
        if (noter) {
            saisie = { id: noter.dataset.noterPrix, url: noter.dataset.url, prix: '', stock: true, message: '', confirme: false, envoi: false };
            dessinerSaisie(saisie.id);
        } else if (saisie && e.target.closest('[data-annuler-prix]')) {
            const { id } = saisie;
            saisie = null;
            outils.redessiner([id]);
        }
    });
    // La carte peut être redessinée pendant la saisie : le texte tapé est gardé.
    document.addEventListener('input', e => {
        const form = saisie && e.target.closest('[data-prix-vu]');
        if (form) Object.assign(saisie, { prix: form.elements.prix.value, stock: form.elements.stock.checked });
    });
    document.addEventListener('submit', e => {
        if (!e.target.matches('[data-prix-vu]')) return;
        e.preventDefault();
        envoyerPrixVu(e.target);
    });
}

export async function initPrixDirect(fonctions) {
    outils = fonctions;
    const panier = document.getElementById('basket-content');
    if (panier) {
        boite = document.createElement('div');
        boite.className = 'prix-direct';
        boite.hidden = true;
        boite.innerHTML = '<button type="button" class="btn-copy-basket">Actualiser les prix maintenant</button><p role="status"></p>';
        boite.querySelector('button').addEventListener('click', () => demander(outils.idsChoisis()));
        panier.before(boite);
    }
    document.addEventListener('click', e => {
        const bouton = e.target.closest('[data-prix-direct]');
        if (!bouton) return;
        bouton.disabled = true;
        bouton.textContent = 'Lecture des prix…';
        demander([bouton.getAttribute('data-prix-direct')]);
    });
    try {
        const r = await fetch(ROUTE, { cache: 'no-store' });
        const etat = r.ok ? await r.json() : {};
        disponible = etat.disponible === true;
        // Les fichiers sont écrits toutes les 2 min : on reprend aussi ce qui vient d'être lu.
        if (disponible) suivi = { depuis: etat.heure - 10 * 60 * 1000, demarrage: etat.demarrage };
    } catch { disponible = false; }
    outils.redessiner([]);
    if (!disponible) return;
    brancherSaisie();
    prixDirectVisibles();
    suivre();
    setInterval(suivre, SUIVI_MS);
    document.addEventListener('visibilitychange', suivre);
}
