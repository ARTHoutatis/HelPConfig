/**
 * HelPConfig - Variantes d'une annonce AliExpress (site, serveur privé et tests).
 *
 * Une annonce AliExpress regroupe plusieurs produits : 8 Go, 16 Go, 2×8 Go… avec un prix pour chacun.
 * Ici, chaque variante devient une pièce à part, avec sa capacité, ses barrettes, sa fréquence et son prix.
 *
 * Aucune page AliExpress n'est lue par un robot. Deux sources : le texte que la personne copie,
 * ou l'API partenaire officielle (scripts/aliexpress-api.mjs, avec la clé gratuite de la personne).
 * Un prix non vu reste vide. Il n'est jamais calculé à partir d'une autre variante.
 *
 * Données : public/data/variantes-aliexpress.json (main) et variantes-aliexpress-api.json (API). Test : bun scripts/test-variantes.mjs
 */

export const FICHIER_VARIANTES = 'variantes-aliexpress.json';
export const FICHIER_VARIANTES_API = 'variantes-aliexpress-api.json';
export const MAX_VARIANTES = 40;
const MAX_ANNONCES = 300;
const PORT_ESTIME = 8.9; // même forfait que le reste du site quand le port n'est pas connu

const FREQUENCES = { DDR4: [2133, 2400, 2666, 2800, 2933, 3000, 3200, 3333, 3466, 3600, 3733, 3800, 4000, 4133, 4266, 4400, 4600, 4800], DDR5: [4400, 4800, 5200, 5600, 5800, 6000, 6200, 6400, 6600, 6800, 7000, 7200, 7600, 7800, 8000, 8200, 8400] };
const TOUTES_FREQUENCES = new Set([...FREQUENCES.DDR4, ...FREQUENCES.DDR5]);
const TAILLES_BARRETTE = new Set([4, 8, 16, 24, 32, 48, 64]);

const propre = (texte, max) => String(texte == null ? '' : texte).replace(/\s+/g, ' ').trim().slice(0, max);
const simple = texte => String(texte || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/×/g, 'x');
export const cleLibelle = texte => simple(texte).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const positif = valeur => { const n = Number(valeur); return Number.isFinite(n) && n > 0 ? n : null; };

/* ---------- Lien ---------- */

// Garde seulement l'adresse de l'annonce, sans les paramètres de suivi. Réponse : { id, url } ou null.
export function lireLienAnnonce(brut) {
    let u;
    try { u = new URL(/^https?:/i.test(String(brut).trim()) ? String(brut).trim() : 'https://' + String(brut).trim()); } catch { return null; }
    const site = u.hostname.toLowerCase().match(/(?:^|\.)aliexpress\.(com|us)$/);
    const id = u.pathname.match(/\/item\/(?:[^/]+\/)?(\d{8,20})(?:\.html)?\/?$/);
    if (!site || !id) return null;
    return { id: id[1], url: `https://${site[1] === 'us' ? 'www.aliexpress.us' : 'fr.aliexpress.com'}/item/${id[1]}.html` };
}
export const estLienAliexpress = brut => /^\s*(?:https?:\/\/)?(?:[\w-]+\.)*aliexpress\.(?:com|us)(?:\/|\s*$)/i.test(String(brut || ''));

/* ---------- Libellé d'une variante ---------- */

function frequencesDe(texte) {
    return [...new Set([...simple(texte).matchAll(/(?<!\d)(\d{4})(?!\d)/g)].map(m => Number(m[1])).filter(n => TOUTES_FREQUENCES.has(n)))];
}

/**
 * Lit « 3200MHz 8GBx2 » → { capaciteGo: 16, barrettes: 2, frequence: 3200 }.
 * Une valeur absente ou douteuse vaut null : la personne la complète.
 */
export function lireLibelleRam(libelle, titre = '') {
    const t = simple(libelle);
    const freq = frequencesDe(libelle);
    const freqTitre = freq.length ? [] : frequencesDe(titre);
    const frequence = freq.length === 1 ? freq[0] : (!freq.length && freqTitre.length === 1 ? freqTitre[0] : null);
    const vide = { capaciteGo: null, barrettes: null, frequence };

    const kits = [];
    // « 8+8GB », « 8GB+8GB », « 2pcs x 8GB » : même sens que « 2x8GB ».
    const net = t.replace(/(?<!\d)(\d{1,2})\s*(?:gb|go|g)?\s*\+\s*\1(?!\d)\s*(?:gb|go|g)?/g, ' 2x$1gb ')
        .replace(/(?<!\d)(\d)\s*(?:pcs|pieces?)\s*[x*]\s*(?=\d)/g, '$1x');
    let reste = net.replace(/(?<!\d)(\d{1,3})\s*(?:gb|go|g)\s*[x*]\s*(\d)(?!\d)/g, (m, taille, n) => { kits.push([Number(n), Number(taille)]); return ' '; });
    reste = reste.replace(/(?<!\d)(\d)\s*[x*]\s*(\d{1,3})\s*(?:gb|go|g)(?![a-z])/g, (m, n, taille) => { kits.push([Number(n), Number(taille)]); return ' '; });
    const capacites = [...new Set([...reste.matchAll(/(?<!\d)(\d{1,3})\s*(?:gb|go|g)(?![a-z])/g)].map(m => Number(m[1])))];

    if (kits.length === 1) {
        const [n, taille] = kits[0];
        if (n < 1 || n > 4 || !TAILLES_BARRETTE.has(taille)) return vide;
        // « 32GB (16GBx2) » : le total écrit doit être le bon. Sinon, on ne devine pas.
        if (capacites.some(c => c !== n * taille && c !== taille)) return vide;
        return { capaciteGo: n * taille, barrettes: n, frequence };
    }
    // « 16GB 2pcs », « kit 16GB » : 2×8 ou 2×16 ? On laisse la personne répondre.
    if (kits.length > 1 || capacites.length !== 1 || !TAILLES_BARRETTE.has(capacites[0])) return vide;
    if (/\d\s*(?:pcs|pieces?|barrettes?)\b|\bkit\b|dual|double|(?<![a-z0-9])x\s*\d(?!\d)/.test(reste)) return vide;
    return { capaciteGo: capacites[0], barrettes: 1, frequence };
}

export function lireLibelleSsd(libelle) {
    const t = simple(libelle);
    const valeurs = new Set();
    for (const m of t.matchAll(/(?<![\d.,])(\d{1,2})\s*(?:tb|to|t)(?![a-z])/g)) valeurs.add(Number(m[1]) * 1000);
    for (const m of t.matchAll(/(?<![\d.,])(\d{3,4})\s*(?:gb|go|g)(?![a-z])/g)) valeurs.add(Number(m[1]) === 1024 ? 1000 : Number(m[1]) === 2048 ? 2000 : Number(m[1]));
    return { capaciteGo: valeurs.size === 1 ? [...valeurs][0] : null };
}

export function lireLibelle(categorie, libelle, titre = '') {
    return categorie === 'storage' ? lireLibelleSsd(libelle) : lireLibelleRam(libelle, titre);
}

/* ---------- Texte copié depuis la page ---------- */

// Une ligne qui contient seulement un prix en euros : « 107,99€ », « € 107.99 », « 1 249,00 € ».
export function lirePrix(ligne) {
    const m = String(ligne).trim().match(/^(?:€\s*)?(\d{1,3}(?:[ .\u00a0\u202f]\d{3})*|\d+)(?:[.,](\d{1,2}))?\s*€?$/);
    if (!m || !/€/.test(ligne)) return null;
    return positif(`${m[1].replace(/\D/g, '')}.${m[2] || '0'}`);
}

// « 61,29€ 122,58€ -50% » : le prix actuel, puis l'ancien prix barré. Le premier doit être le plus bas.
function lirePrixPage(ligne) {
    const seul = lirePrix(ligne);
    if (seul) return seul;
    const m = String(ligne).trim().match(/^(\d[\d .\u00a0\u202f]*(?:[.,]\d{1,2})?\s*€)\s*(\d[\d .\u00a0\u202f]*(?:[.,]\d{1,2})?\s*€)?\s*(?:-\s*\d{1,2}\s*%)?$/);
    if (!m) return null;
    const prix = lirePrix(m[1]);
    const barre = m[2] ? lirePrix(m[2]) : null;
    return prix && (!m[2] || (barre && prix <= barre)) ? prix : null;
}

// Bruit dans un titre : moins de mots que BRUIT_RE, car de vrais titres contiennent « Garantie à vie ».
const BRUIT_TITRE_RE = /€|vendus|klarna|paypal|coupon|panier/i;
// Ces lignes ouvrent la suite de la page (avis, détails, autres produits) : plus de variantes après.
const SUITE_RE = /^(?:avis (?:des|clients?)|d[ée]tails|sp[ée]cifications|description|vous aimerez|articles? (?:similaires|associ[ée]s)|produits? similaires|customer reviews|you may also)/i;
const EXPEDITION_RE = /exp[ée]di|ship|envoi/i;
const LIGNE_CHOIX_RE = /^([^:]{3,40}?)\s*:\s*(.{2,80})$/;
const BRUIT_RE = /€|vendus|avis|livraison|réduction|reduction|coupon|garantie|retour|klarna|paypal|panier|acheter|quantit/i;

function categorieDuTexte(texte) {
    const t = simple(texte);
    if (/\bssd\b|\bnvme\b/.test(t)) return 'storage';
    if (/\bddr[345]\b|\bram\b|\budimm\b|\bsodimm\b/.test(t)) return 'ram';
    return '';
}

const MOTS_VIDES = new Set(('memoire memoires memory ram ddr ddr3 ddr4 ddr5 d4 d5 udimm dimm sodimm so xmp xmp2 xmp3 expo ssd nvme pcie m2 sata disque dur interne solid state drive '
    + 'kit dual channel double canal nouveau new original marque de du la le les des et l d pin 288pin 260pin cl16 cl18 desktop gaming gamer mhz mt s to tb go gb g gen gen3 gen4 gen5 2280').split(' '));

// Nom court proposé : « Mémoire RAM DDR4 Netac 8G 16G … Shadow III UDIMM … avec dissipateur » → « Netac Shadow III ».
export function nomCourt(titre) {
    const debut = propre(titre, 300).split(/\s(?:avec|pour|with|for|support|supporte|compatible)\s/i)[0];
    const mots = debut.split(/[\s,/|()]+/).filter(mot => {
        const t = simple(mot).replace(/[^a-z0-9.*]/g, '');
        if (!t || MOTS_VIDES.has(t.replace(/[.*]/g, ''))) return false;
        return !/^\d+(?:[.,]\d+)?(?:g|gb|go|t|tb|to|mhz|v|mt|pcs)?(?:[x*]\d+(?:gb?|go)?)?$/.test(t) && !/^xmp/.test(t);
    });
    return mots.slice(0, 4).join(' ').slice(0, 60);
}

/**
 * Lit le texte copié. Réponse : { titre, categorie, choisie, prix, libelles }.
 * « prix » est celui de la variante choisie sur la page au moment de la copie, et de elle seule.
 */
export function lireTexteCopie(texte, categorieForcee = '') {
    const lignes = String(texte || '').slice(0, 60000).split(/[\r\n\t]+/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const titre = lignes.find(l => l.length > 35 && categorieDuTexte(l) && !BRUIT_TITRE_RE.test(l) && !(LIGNE_CHOIX_RE.test(l) && l.length < 60)) || '';
    const categorie = categorieForcee || categorieDuTexte(titre || lignes.slice(0, 40).join(' '));
    const iTitre = Math.max(0, lignes.indexOf(titre));
    const estVariante = l => {
        if (l.length > 80 || BRUIT_RE.test(l) || l === titre) return false;
        const v = lireLibelle(categorie || 'ram', l, titre);
        return v.capaciteGo != null || /\d\s*(?:gb|go|g|tb|to|t)\s*(?:$|[x*×\s(])/i.test(l);
    };

    // « Capacité mémoire: 3200MHz 8GBx2 » : la variante choisie, puis la liste des autres juste après.
    let choisie = '';
    let iChoix = -1;
    for (let i = iTitre; i < lignes.length; i++) {
        const m = lignes[i].match(LIGNE_CHOIX_RE);
        if (i > iTitre && SUITE_RE.test(lignes[i])) break;
        if (m && !EXPEDITION_RE.test(m[1]) && estVariante(m[2]) && lignes[i] !== titre) { choisie = m[2].trim(); iChoix = i; break; }
    }
    const libelles = [];
    const ajouter = l => { if (libelles.length < MAX_VARIANTES && !libelles.some(x => cleLibelle(x) === cleLibelle(l))) libelles.push(l); };
    if (iChoix >= 0) {
        // Trois lignes d'affilée sans variante : la liste est finie (la suite de la page parle d'autres produits).
        for (let i = iChoix + 1, rates = 0; i < lignes.length && rates < 3 && !SUITE_RE.test(lignes[i]); i++) {
            if (!LIGNE_CHOIX_RE.test(lignes[i]) && estVariante(lignes[i])) { ajouter(lignes[i]); rates = 0; } else rates++;
        }
        ajouter(choisie);
    } else {
        const fin = lignes.findIndex((l, i) => i > iTitre && SUITE_RE.test(l));
        lignes.slice(0, fin < 0 ? undefined : fin).filter(l => l.length <= 40 && !LIGNE_CHOIX_RE.test(l) && estVariante(l)).forEach(ajouter);
    }

    // Prix : première ligne « prix seul » entre le titre et les variantes. Sans variante choisie, on ne l'attribue pas.
    let prix = null;
    if (choisie) {
        for (let i = titre ? iTitre : 0; i < iChoix && prix == null; i++) prix = lirePrixPage(lignes[i]);
    }

    // Annonce à deux choix, « Fréquence: 3200MHz » et « Capacité: 16GB » : on note la fréquence choisie sur la page,
    // et elle seule, car le prix copié est celui de cette fréquence.
    if (choisie && categorie === 'ram' && !frequencesDe(choisie).length) {
        for (let i = iTitre + 1; i < lignes.length && !SUITE_RE.test(lignes[i]); i++) {
            const m = lignes[i].match(LIGNE_CHOIX_RE);
            const f = m && !estVariante(m[2]) ? frequencesDe(m[2]) : [];
            if (f.length !== 1) continue;
            const avec = l => (frequencesDe(l).length ? l : `${l} ${f[0]}MHz`);
            return { titre, categorie, choisie: avec(choisie), prix, libelles: libelles.map(avec) };
        }
    }
    return { titre, categorie, choisie, prix, libelles };
}

/* ---------- Contrôle avant enregistrement ---------- */

/** Vérifie et nettoie une annonce envoyée par la page. Réponse : { annonce } ou { erreur }. */
export function nettoyerAnnonce(brut, maintenant = Date.now()) {
    if (!brut || typeof brut !== 'object') return { erreur: 'Annonce illisible.' };
    const nom = propre(brut.nom, 60);
    if (nom.length < 3) return { erreur: 'Donne un nom court au produit, par exemple « Netac Shadow III ».' };
    const categorie = brut.categorie === 'storage' ? 'storage' : brut.categorie === 'ram' ? 'ram' : '';
    if (!categorie) return { erreur: 'Choisis le type de pièce : RAM ou SSD.' };
    let url = '';
    if (propre(brut.url, 2000)) {
        const lien = lireLienAnnonce(brut.url);
        if (!lien) return { erreur: 'Le lien doit être celui de l\'annonce AliExpress complète, avec « /item/ » et un numéro.' };
        url = lien.url;
    }
    const annonce = { id: cleLibelle(brut.id || nom).slice(0, 60).replace(/-+$/, ''), nom, titre: propre(brut.titre, 300), url, categorie };
    if (!annonce.id) return { erreur: 'Donne un nom court au produit.' };
    if (categorie === 'ram') {
        if (!FREQUENCES[brut.type]) return { erreur: 'Choisis DDR4 ou DDR5.' };
        annonce.type = brut.type;
        annonce.format = brut.format === 'SODIMM' ? 'SODIMM' : 'DIMM';
    } else {
        if (!['NVMe', 'SATA'].includes(brut.interface)) return { erreur: 'Choisis NVMe ou SATA.' };
        annonce.interface = brut.interface;
    }

    const liste = Array.isArray(brut.variantes) ? brut.variantes : [];
    if (!liste.length) return { erreur: 'Ajoute au moins une variante.' };
    if (liste.length > MAX_VARIANTES) return { erreur: `${MAX_VARIANTES} variantes au plus par annonce.` };
    const vues = new Set();
    annonce.variantes = [];
    for (const v of liste) {
        const libelle = propre(v && v.libelle, 80);
        const cle = cleLibelle(libelle);
        if (!cle) return { erreur: 'Une variante n\'a pas de nom.' };
        if (vues.has(cle)) return { erreur: `La variante « ${libelle} » est en double.` };
        vues.add(cle);
        const capaciteGo = positif(v.capaciteGo);
        const propreV = { libelle, capaciteGo };
        if (categorie === 'ram') {
            const barrettes = positif(v.barrettes);
            const frequence = positif(v.frequence);
            if (!capaciteGo || !barrettes || !frequence) return { erreur: `Complète la capacité, les barrettes et la fréquence de « ${libelle} ».` };
            if (!Number.isInteger(barrettes) || barrettes > 4 || !TAILLES_BARRETTE.has(capaciteGo / barrettes)) return { erreur: `Capacité et barrettes ne vont pas ensemble pour « ${libelle} ». La capacité est le total du kit.` };
            if (!FREQUENCES[annonce.type].includes(frequence)) return { erreur: `${frequence} MHz n'est pas une fréquence ${annonce.type} connue (« ${libelle} »).` };
            propreV.barrettes = barrettes;
            propreV.frequence = frequence;
        } else if (!capaciteGo || capaciteGo < 100 || capaciteGo > 16000) return { erreur: `Complète la capacité de « ${libelle} » en Go (1 To = 1000).` };

        const prixDonne = v.prix != null && v.prix !== '';
        const prix = positif(v.prix);
        if (prixDonne && (!prix || prix < 5 || prix > 12800)) return { erreur: `Le prix de « ${libelle} » semble faux.` };
        propreV.prix = prix ? Math.round(prix * 100) / 100 : null;
        if (prix) {
            const vu = Date.parse(v.prixLe);
            if (!Number.isFinite(vu)) return { erreur: `La date du prix de « ${libelle} » manque.` };
            propreV.prixLe = new Date(Math.min(vu, maintenant)).toISOString();
        }
        if (v.stock === false) propreV.stock = false;
        const portV = v.port == null || v.port === '' ? null : Number(v.port);
        if (portV != null && portV >= 0 && portV < 500) propreV.port = Math.round(portV * 100) / 100;
        annonce.variantes.push(propreV);
    }
    const port = brut.port === '' || brut.port == null ? null : Number(brut.port);
    if (port != null && !(port >= 0 && port < 500)) return { erreur: 'Les frais de port semblent faux.' };
    if (port != null) annonce.port = Math.round(port * 100) / 100;
    return { annonce };
}

/** Remplace (même id) ou ajoute une annonce. Une nouvelle annonce ne peut pas en écraser une autre. */
export function rangerAnnonce(donnees, annonce, { nouvelle = false } = {}) {
    const annonces = donnees && Array.isArray(donnees.annonces) ? donnees.annonces.slice() : [];
    if (nouvelle) {
        const base = annonce.id;
        for (let n = 2; annonces.some(a => a.id === annonce.id); n++) annonce = { ...annonce, id: `${base}-${n}` };
    }
    const i = annonces.findIndex(a => a.id === annonce.id);
    if (i >= 0) annonces[i] = annonce;
    else if (annonces.length >= MAX_ANNONCES) throw new Error(`${MAX_ANNONCES} annonces au plus.`);
    else annonces.push(annonce);
    return { annonces, annonce };
}

/* ---------- Pièces et offres pour le configurateur ---------- */

const texteCapacite = go => (go >= 1000 && go % 1000 === 0 ? `${go / 1000} To` : `${go} Go`);

export function nomVariante(annonce, v) {
    if (annonce.categorie === 'storage') return `${annonce.nom} ${texteCapacite(v.capaciteGo)} ${annonce.interface}`;
    return `${annonce.nom} ${v.capaciteGo} Go (${v.barrettes}×${v.capaciteGo / v.barrettes}) ${annonce.type} ${v.frequence}`;
}

/** Une pièce par variante, et une offre AliExpress seulement si le prix et le lien sont connus. « auto » : données de l'API. */
export function construireVariantes(donnees, { auto = false } = {}) {
    const products = [];
    const offers = {};
    for (const brute of donnees && Array.isArray(donnees.annonces) ? donnees.annonces : []) {
        const { annonce } = nettoyerAnnonce(brute);
        if (!annonce) continue; // fichier modifié à la main et faux : on n'affiche pas
        const noms = annonce.variantes.map(v => nomVariante(annonce, v));
        annonce.variantes.forEach((v, i) => {
            const id = `${annonce.categorie === 'ram' ? 'ram' : 'ssd'}-ali-${annonce.id}-${cleLibelle(v.libelle)}`;
            // Deux couleurs de la même taille : le libellé AliExpress les distingue.
            const enDouble = noms.filter(n => n === noms[i]).length > 1;
            products.push({
                id, category: annonce.categorie, name: enDouble ? `${noms[i]} – ${v.libelle}` : noms[i], capacityGo: v.capaciteGo,
                ...(annonce.categorie === 'ram'
                    ? { type: annonce.type, modules: v.barrettes, speed: v.frequence, formFactor: annonce.format }
                    : { interface: annonce.interface }),
                price: v.stock === false ? null : v.prix,
                ...(v.prixLe ? { priceUpdatedAt: v.prixLe } : {}),
                priceSource: 'AliExpress',
                annonce: { id: annonce.id, libelle: v.libelle, url: annonce.url, prixLe: v.prixLe || '', auto }
            });
            const port = v.port != null ? v.port : annonce.port;
            if (v.prix && annonce.url) {
                offers[id] = [{
                    merchant: 'AliExpress', price: v.prix, url: annonce.url, stock: v.stock !== false, updatedAt: v.prixLe,
                    sellerType: 'marketplace', variant: v.libelle, aLaMain: true,
                    ...(port != null ? { shipping: port } : { shipping: PORT_ESTIME, shippingEstimated: true })
                }];
            }
        });
    }
    return { products, offers };
}
