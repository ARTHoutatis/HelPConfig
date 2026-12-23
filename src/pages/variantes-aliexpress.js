/**
 * HelPConfig - Panneau « Variantes AliExpress » du configurateur.
 * La personne copie le texte de l'annonce, le site sépare les variantes, elle vérifie puis enregistre.
 * Sans serveur privé (site en ligne), le bouton n'apparaît pas : les variantes déjà enregistrées restent visibles.
 */
import './assets/variantes-aliexpress.css';
import { cleLibelle, lireLibelle, lireLienAnnonce, lireTexteCopie, nomCourt, nettoyerAnnonce } from './variantes-logic.js';

const ROUTE = '/api/variantes-aliexpress';
let outils = null;
let disponible = false;
let panneau = null;
let bouton = null;
let brouillon = null;   // annonce en cours de saisie
let message = null;     // { texte, erreur }
let occupe = false;

export const variantesDisponibles = () => disponible;
const e = t => outils.echapper(String(t == null ? '' : t));
const annonces = () => outils.annonces();

function vide(url = '') {
    return { id: '', nom: '', titre: '', url, categorie: 'ram', type: 'DDR4', format: 'DIMM', interface: 'NVMe', port: '', variantes: [] };
}

const options = (liste, choisi) => liste.map(([v, t]) => `<option value="${v}"${v === choisi ? ' selected' : ''}>${t}</option>`).join('');

function ligneVariante(v, i) {
    const ram = brouillon.categorie === 'ram';
    const champ = (nom, titre, valeur, attributs) => `<td data-titre="${titre}"><input data-v="${nom}" value="${e(valeur)}" aria-label="${titre}, variante ${i + 1}" ${attributs}></td>`;
    const chiffre = 'inputmode="numeric" autocomplete="off"';
    return `<tr data-i="${i}">
        ${champ('libelle', 'Nom sur AliExpress', v.libelle, 'maxlength="80" autocomplete="off"')}
        ${champ('capaciteGo', 'Total en Go', v.capaciteGo, chiffre)}
        ${ram ? champ('barrettes', 'Barrettes', v.barrettes, chiffre) + champ('frequence', 'MHz', v.frequence, chiffre) : ''}
        ${champ('prix', 'Prix en €', v.prix == null ? '' : String(v.prix).replace('.', ','), 'inputmode="decimal" autocomplete="off" placeholder="pas vu"')}
        <td data-titre="En stock"><input type="checkbox" data-v="stock" aria-label="En stock, variante ${i + 1}"${v.stock === false ? '' : ' checked'}></td>
        <td><button type="button" class="link-match-link var-retirer" data-var="retirer" aria-label="Retirer la variante ${i + 1}">Retirer</button></td>
    </tr>`;
}

function dessiner() {
    if (!panneau || !brouillon) return;
    const b = brouillon;
    const ram = b.categorie === 'ram';
    const connues = annonces();
    panneau.innerHTML = `<div class="link-add-head">
            <h2 class="link-add-title" id="var-titre">Variantes AliExpress</h2>
            <button type="button" class="link-add-close" data-var="fermer" aria-label="Fermer les variantes AliExpress">×</button>
        </div>
        <p class="link-add-desc">Ouvre l'annonce, choisis une variante, puis copie toute la page (Ctrl+A, Ctrl+C) et colle-la ici. Le site crée un choix par variante. AliExpress montre un seul prix à la fois : pour les autres prix, choisis la variante suivante, recopie et recolle.</p>
        <form class="link-manual-form" novalidate>
            ${connues.length ? `<label class="link-manual-full">Annonce<select data-var="annonce"><option value="">Nouvelle annonce</option>${options(connues.map(a => [e(a.id), e(a.nom)]), e(b.id))}</select></label>` : ''}
            <label class="link-manual-full">Lien de l'annonce<input type="url" data-a="url" value="${e(b.url)}" placeholder="https://fr.aliexpress.com/item/….html" maxlength="2000" autocomplete="off" spellcheck="false"></label>
            <label class="link-manual-full">Texte copié de la page<textarea data-var="texte" rows="3" placeholder="Colle ici" spellcheck="false"></textarea></label>
            <label>Nom court du produit<input data-a="nom" value="${e(b.nom)}" maxlength="60" placeholder="Netac Shadow III" autocomplete="off"></label>
            <label>Type de pièce<select data-a="categorie">${options([['ram', 'RAM'], ['storage', 'SSD']], b.categorie)}</select></label>
            ${ram ? `<label>Génération<select data-a="type">${options([['DDR4', 'DDR4'], ['DDR5', 'DDR5']], b.type)}</select></label>
            <label>Format<select data-a="format">${options([['DIMM', 'PC fixe (DIMM)'], ['SODIMM', 'PC portable (SODIMM)']], b.format)}</select></label>`
            : `<label>Interface<select data-a="interface">${options([['NVMe', 'NVMe'], ['SATA', 'SATA']], b.interface)}</select></label>`}
            <label>Frais de port en € (vide si inconnus)<input data-a="port" value="${e(b.port)}" inputmode="decimal" autocomplete="off"></label>
            ${b.variantes.length ? `<div class="link-manual-full"><table class="var-table">
                <thead><tr><th>Nom sur AliExpress</th><th>Total en Go</th>${ram ? '<th>Barrettes</th><th>MHz</th>' : ''}<th>Prix en €</th><th>En stock</th><th></th></tr></thead>
                <tbody>${b.variantes.map(ligneVariante).join('')}</tbody></table></div>` : ''}
            <p class="link-add-msg link-manual-full${message && message.erreur ? ' error' : ''}" role="status">${e(message ? message.texte : '')}</p>
            <div class="link-manual-full var-actions">
                <button type="submit" class="btn btn-select"${occupe || !b.variantes.length ? ' disabled' : ''}>${occupe ? 'Enregistrement…' : 'Enregistrer les variantes'}</button>
                <button type="button" class="link-match-link" data-var="ajouter">Ajouter une variante à la main</button>
                ${b.id ? `<button type="button" class="link-match-link var-retirer" data-var="supprimer">${b.confirmer ? 'Confirmer : supprimer cette annonce' : 'Supprimer cette annonce'}</button>` : ''}
            </div>
            <p class="link-add-desc link-manual-full">Un prix laissé vide reste « pas encore vu ». Les prix AliExpress changent avec les promos et les coupons. Les droits de douane sont calculés au paiement et ne sont pas comptés ici.</p>
        </form>`;
}

const nombre = t => { const s = String(t).replace(',', '.').replace(/\s/g, ''); return s === '' ? null : Number(s); };

// Ajoute au brouillon ce qui est lu dans le texte. Un prix déjà noté n'est remplacé que par le prix de la même variante.
function lireTexte(texte) {
    const b = brouillon;
    const lu = lireTexteCopie(texte, b.variantes.length ? b.categorie : '');
    if (!lu.libelles.length) {
        message = { texte: 'Aucune variante trouvée dans ce texte. Tu peux les ajouter à la main.', erreur: true };
        return dessiner();
    }
    // Garde-fou : le texte d'une autre annonce ne doit pas se mélanger à celle-ci.
    if (b.id && b.titre && lu.titre && cleLibelle(b.titre) !== cleLibelle(lu.titre) && !lu.libelles.some(l => b.variantes.some(v => cleLibelle(v.libelle) === cleLibelle(l)))) {
        message = { texte: 'Ce texte semble venir d\'une autre annonce. Choisis « Nouvelle annonce » en haut.', erreur: true };
        return dessiner();
    }
    if (!b.variantes.length) {
        b.categorie = lu.categorie || b.categorie;
        const titre = lu.titre.toLowerCase();
        b.type = /ddr5/.test(titre) && !/ddr4/.test(titre) ? 'DDR5' : 'DDR4';
        b.format = /so-?dimm|portable|laptop|notebook/.test(titre) && !/udimm|bureau|desktop/.test(titre) ? 'SODIMM' : 'DIMM';
        b.interface = /sata/.test(titre) && !/nvme/.test(titre) ? 'SATA' : 'NVMe';
    }
    b.titre = b.titre || lu.titre;
    b.nom = b.nom || nomCourt(lu.titre);
    for (const libelle of lu.libelles) {
        if (!b.variantes.some(v => cleLibelle(v.libelle) === cleLibelle(libelle))) {
            b.variantes.push({ libelle, ...lireLibelle(b.categorie, libelle, lu.titre), prix: null });
        }
    }
    const choisie = lu.choisie && b.variantes.find(v => cleLibelle(v.libelle) === cleLibelle(lu.choisie));
    if (choisie && lu.prix) {
        choisie.prix = lu.prix;
        choisie.prixLe = new Date().toISOString();
    }
    const sansPrix = b.variantes.filter(v => !v.prix).length;
    message = {
        texte: (choisie && lu.prix
            ? `Prix lu pour « ${choisie.libelle} » : ${outils.prix(lu.prix)}. `
            : 'Variantes lues, mais aucun prix sûr trouvé. ')
            + (sansPrix ? `${sansPrix} variante${sansPrix > 1 ? 's' : ''} sans prix. ` : '') + 'Vérifie le tableau, puis enregistre.'
    };
    dessiner();
}

function choisirAnnonce(id) {
    const a = annonces().find(x => x.id === id);
    brouillon = a ? { ...vide(), ...JSON.parse(JSON.stringify(a)), port: a.port == null ? '' : String(a.port).replace('.', ',') } : vide();
    message = null;
}

async function envoyer(demande, fini) {
    if (occupe) return;
    occupe = true;
    dessiner();
    try {
        const r = await fetch(ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(demande) });
        const reponse = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(reponse.erreur || 'Enregistrement impossible.');
        await outils.recharger();
        choisirAnnonce(reponse.id || '');
        message = { texte: fini };
    } catch (error) {
        message = { texte: error instanceof TypeError ? 'Le site local ne répond pas. Rien n\'a été enregistré.' : error.message, erreur: true };
    }
    occupe = false;
    dessiner();
}

function enregistrer() {
    const b = brouillon;
    const annonce = { ...b, port: b.port === '' ? null : nombre(b.port) };
    delete annonce.confirmer;
    const { erreur } = nettoyerAnnonce(annonce);
    if (erreur) { message = { texte: erreur, erreur: true }; dessiner(); return; }
    const n = b.variantes.length;
    envoyer({ annonce, nouvelle: !b.id }, `${n} variante${n > 1 ? 's' : ''} enregistrée${n > 1 ? 's' : ''}. ${n > 1 ? 'Elles sont' : 'Elle est'} dans la liste ${b.categorie === 'ram' ? 'RAM' : 'SSD'}.`);
}

/** Ouvre le panneau sur une annonce connue (id) ou sur une nouvelle, avec son lien. */
export function ouvrirVariantes({ id = '', url = '' } = {}) {
    if (!disponible || !panneau) return;
    const lien = url && lireLienAnnonce(url);
    const connue = id || (lien && (annonces().find(a => a.url === lien.url) || {}).id) || '';
    choisirAnnonce(connue);
    if (!connue && url) brouillon.url = lien ? lien.url : url;
    panneau.hidden = false;
    bouton.setAttribute('aria-expanded', 'true');
    dessiner();
    panneau.scrollIntoView({ behavior: 'smooth', block: 'start' });
    panneau.querySelector('[data-var="texte"]').focus({ preventScroll: true });
}

function fermer() {
    panneau.hidden = true;
    bouton.setAttribute('aria-expanded', 'false');
    bouton.focus({ preventScroll: true });
}

function brancher() {
    const champ = cible => {
        const b = brouillon;
        if (cible.dataset.a) { b[cible.dataset.a] = cible.value; return; }
        const ligne = cible.closest('tr[data-i]');
        if (!ligne || !cible.dataset.v) return;
        const v = b.variantes[Number(ligne.dataset.i)];
        const nom = cible.dataset.v;
        if (nom === 'stock') v.stock = cible.checked;
        else if (nom === 'libelle') v.libelle = cible.value;
        else v[nom] = nombre(cible.value);
        if (nom === 'prix') v.prixLe = v.prix ? new Date().toISOString() : undefined;
    };
    panneau.addEventListener('input', ev => {
        if (ev.target.dataset.var === 'texte') { if (ev.target.value.trim().length > 5) lireTexte(ev.target.value); return; }
        champ(ev.target);
    });
    panneau.addEventListener('change', ev => {
        if (ev.target.dataset.var === 'annonce') { choisirAnnonce(ev.target.value); dessiner(); }
        // Le type de pièce change les colonnes : les noms sont relus.
        else if (ev.target.dataset.a === 'categorie') {
            brouillon.variantes = brouillon.variantes.map(v => ({ ...v, ...lireLibelle(brouillon.categorie, v.libelle, brouillon.titre) }));
            dessiner();
        }
    });
    panneau.addEventListener('submit', ev => { ev.preventDefault(); enregistrer(); });
    panneau.addEventListener('click', ev => {
        const cible = ev.target.closest('button[data-var]');
        if (!cible) return;
        const action = cible.dataset.var;
        if (action === 'fermer') return fermer();
        if (action === 'ajouter') brouillon.variantes.push({ libelle: '', capaciteGo: null, barrettes: null, frequence: null, prix: null });
        if (action === 'retirer') brouillon.variantes.splice(Number(cible.closest('tr').dataset.i), 1);
        if (action === 'supprimer') {
            if (brouillon.confirmer) { envoyer({ supprimer: brouillon.id }, 'Annonce supprimée.'); return; }
            brouillon.confirmer = true;
        }
        dessiner();
    });
    panneau.addEventListener('keydown', ev => { if (ev.key === 'Escape') fermer(); });
    bouton.addEventListener('click', () => (panneau.hidden ? ouvrirVariantes() : fermer()));
}

/** fonctions : { echapper, prix, annonces, recharger, redessiner }. */
export async function initVariantes(fonctions) {
    outils = fonctions;
    const lien = document.getElementById('btn-add-link');
    const panneauLien = document.getElementById('link-add-panel');
    if (!lien || !panneauLien) return;
    try {
        const r = await fetch(ROUTE, { cache: 'no-store' });
        disponible = r.ok && (await r.json()).disponible === true;
    } catch { disponible = false; }
    if (!disponible) return;
    bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'btn btn-add-link';
    bouton.id = 'btn-variantes';
    bouton.textContent = 'Variantes AliExpress';
    bouton.setAttribute('aria-expanded', 'false');
    bouton.setAttribute('aria-controls', 'variantes-panel');
    lien.after(bouton);
    panneau = document.createElement('section');
    panneau.className = 'link-add-panel';
    panneau.id = 'variantes-panel';
    panneau.setAttribute('aria-labelledby', 'var-titre');
    panneau.hidden = true;
    panneauLien.after(panneau);
    brancher();
    outils.redessiner();
}

