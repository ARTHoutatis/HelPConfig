/**
 * HelPConfig - Reconnaissance des composants à partir d'une fiche de boutique.
 *
 * Une famille = ses propres règles : alimentation, boîtier, refroidissement (ventirad ou watercooling).
 * On lit le titre, la marque, la fiche technique (additionalProperty du JSON-LD) et la description.
 *
 * Règles :
 * - aucune valeur inventée : une donnée absente reste absente (specsPartial: true) ;
 * - si une donnée obligatoire manque, on répond { item: null, reason } et la fiche reste à revoir ;
 * - un accessoire ou un ventilateur de boîtier est reconnu comme tel et n'entre pas au catalogue ;
 * - deux modèles proches (A13 / A15, Pro, G2, V2, RGB) ne sont jamais mélangés (memeModele).
 *
 * Fonctions pures, sans réseau ni fichier. Tests : bun scripts/test-classifieur.mjs
 */

export const FAMILLES = new Set(['psu', 'case', 'cooling']);

/* ============================================================
   Outils texte
   ============================================================ */

const plat = text => String(text == null ? '' : text).toLowerCase().replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const mots = text => plat(text).replace(/[^a-z0-9]+/g, ' ').trim();
const slug = text => mots(text).replace(/ /g, '-');

const COULEURS = {
    noir: 'Noir', noire: 'Noir', black: 'Noir', schwarz: 'Noir', bk: 'Noir',
    blanc: 'Blanc', blanche: 'Blanc', white: 'Blanc', weiss: 'Blanc', snow: 'Blanc',
    gris: 'Gris', grise: 'Gris', grey: 'Gris', gray: 'Gris', argent: 'Argent', silver: 'Argent',
    rouge: 'Rouge', red: 'Rouge', rose: 'Rose', pink: 'Rose', bleu: 'Bleu', bleue: 'Bleu', blue: 'Bleu',
    vert: 'Vert', verte: 'Vert', green: 'Vert', beige: 'Beige', marron: 'Marron'
};

/* ============================================================
   Marques
   ============================================================ */

// Écriture dans le titre -> nom affiché. Une marque absente d'ici est prise dans le JSON-LD de la boutique.
const MARQUES = [
    ['be quiet', 'be quiet!'], ['cooler master', 'Cooler Master'], ['lian li', 'Lian Li'], ['fractal design', 'Fractal Design'],
    ['super flower', 'Super Flower'], ['geometric future', 'Geometric Future'], ['mars gaming', 'Mars Gaming'], ['in win', 'In Win'],
    ['lc power', 'LC-Power'], ['id cooling', 'ID-Cooling'], ['inter tech', 'Inter-Tech'], ['fox spirit', 'Fox Spirit'],
    ['gamer storm', 'DeepCool'], ['gamerstorm', 'DeepCool'], ['d by m red', 'M.RED'], ['m red', 'M.RED'], ['ek water blocks', 'EK Water Blocks'],
    ['corsair', 'Corsair'], ['msi', 'MSI'], ['seasonic', 'Seasonic'], ['evga', 'EVGA'], ['thermaltake', 'Thermaltake'],
    ['gigabyte', 'Gigabyte'], ['asus', 'ASUS'], ['asrock', 'ASRock'], ['nzxt', 'NZXT'], ['chieftec', 'Chieftec'], ['aerocool', 'Aerocool'],
    ['antec', 'Antec'], ['phanteks', 'Phanteks'], ['deepcool', 'DeepCool'], ['silverstone', 'SilverStone'], ['fsp', 'FSP'],
    ['kolink', 'Kolink'], ['sharkoon', 'Sharkoon'], ['xpg', 'XPG'], ['montech', 'Montech'], ['endorfy', 'Endorfy'], ['cougar', 'Cougar'],
    ['textorm', 'Textorm'], ['thermalright', 'Thermalright'], ['xigmatek', 'Xigmatek'], ['bitfenix', 'BitFenix'], ['darkflash', 'DarkFlash'],
    ['jonsbo', 'Jonsbo'], ['hyte', 'HYTE'], ['tryx', 'TRYX'], ['zalman', 'Zalman'], ['noctua', 'Noctua'], ['scythe', 'Scythe'],
    ['arctic', 'Arctic'], ['alphacool', 'Alphacool'], ['enermax', 'Enermax'], ['raijintek', 'Raijintek'], ['akasa', 'Akasa'], ['nox', 'NOX']
];

function trouverMarque(titre, marqueFiche) {
    const t = ` ${mots(titre)} `;
    let meilleur = null;
    for (const [cle, nom] of MARQUES) {
        const pos = t.indexOf(` ${cle} `);
        if (pos >= 0 && (!meilleur || pos < meilleur.pos)) meilleur = { cle, nom, pos };
    }
    // La marque est en tête du titre : plus loin, c'est souvent un mot de compatibilité (« pour Corsair »).
    if (meilleur && meilleur.pos === 0) return meilleur;
    const fiche = mots(marqueFiche);
    if (fiche) {
        const connue = MARQUES.find(([cle]) => cle === fiche);
        if (connue) return { cle: connue[0], nom: connue[1] };
        const brut = String(marqueFiche).trim();
        const nom = brut === brut.toUpperCase() && brut.length > 4
            ? brut.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : brut;
        return { cle: fiche, nom };
    }
    return meilleur;
}

/* ============================================================
   Fiche technique
   ============================================================ */

// additionalProperty peut être un objet, un tableau, ou contenir plusieurs fois le même nom.
export function lireProprietes(product) {
    const brut = product && product.additionalProperty;
    const liste = Array.isArray(brut) ? brut : (brut ? [brut] : []);
    const out = [];
    for (const p of liste) {
        if (!p || !p.name) continue;
        for (const v of Array.isArray(p.value) ? p.value : [p.value]) {
            if (v == null || v === '') continue;
            out.push({ nom: mots(p.name), valeur: String(v).trim() });
        }
    }
    return out;
}

const valeurs = (props, re) => props.filter(p => re.test(p.nom)).map(p => p.valeur);

function millimetres(props, re, min, max) {
    for (const v of valeurs(props, re)) {
        const m = plat(v).match(/(\d{2,3})(?:[.,]\d+)?\s*(mm|cm)?\b/);
        if (!m) continue;
        const n = Number(m[1]) * (m[2] === 'cm' ? 10 : 1);
        if (n >= min && n <= max) return n;
    }
    return null;
}

/* ============================================================
   Nom du modèle
   ============================================================ */

function preparer(titre) {
    return String(titre || '')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\bA-RGB\b/gi, 'ARGB')
        .replace(/chromax\.black(?:\.swap)?/gi, 'Noir')
        .replace(/\bO11D\b/gi, 'O11 Dynamic')
        .replace(/\s+/g, ' ').trim();
}

function joliMot(mot) {
    // « CORELIQUID » -> « Coreliquid », mais « RM850x », « ATX », « LCD » ne bougent pas.
    if (/^[A-Z]{5,}$|^(PURE|BASE|DARK|ROCK|LOOP|ZONE|WING|FLOW|CORE|EDGE|VIEW)$/.test(mot)) return mot[0] + mot.slice(1).toLowerCase();
    return /^[a-z]{3,}$/.test(mot) ? mot[0].toUpperCase() + mot.slice(1) : mot;
}

// Mots du modèle, dans l'ordre du titre, sans marque, couleur, ni mots inutiles.
function lireModele(titre, marque, ignorer) {
    let couleur = '';
    let rgb = '';
    const vus = new Set();
    const modele = [];
    const motsMarque = marque.cle.split(' ');
    let texte = preparer(titre);
    if (mots(texte).startsWith(marque.cle)) {
        const re = new RegExp('^\\W*' + motsMarque.join('[^a-z0-9]*') + '[^a-z0-9]*', 'i');
        texte = texte.replace(re, '');
    }
    for (const brut of texte.split(/[\s/,|]+/)) {
        const mot = brut.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
        const m = mots(mot);
        if (!m) continue;
        if (COULEURS[m]) { if (!couleur) couleur = COULEURS[m]; continue; }
        if (m === 'argb' || m === 'rgb' || m === 'drgb') { if (!rgb) rgb = m === 'rgb' ? 'RGB' : 'ARGB'; continue; }
        if (ignorer(m) || vus.has(m)) continue;
        vus.add(m);
        modele.push(joliMot(mot));
    }
    return { modele, couleur, rgb };
}

const MOTS_VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'avec', 'sans', 'pour', 'en', 'a', 'pc', 'cpu',
    'aio', 'watercooling', 'refroidisseur', 'ventirad', 'ventilateur', 'processeur', 'kit', 'boitier', 'alimentation', 'bloc', 'edition', 'neuf']);

/* ============================================================
   Comparaison de deux modèles
   ============================================================ */

const VIDES_CLE = new Set([...MOTS_VIDES, 'mm', 'w', '80', 'plus', 'icue', 'link', 'series', 'tg', 'chromax', 'watt', 'atx',
    'gold', 'bronze', 'platinum', 'titanium']);

export function cleModele(item) {
    let couleur = '';
    let rgb = false;
    const cle = new Set();
    const texte = mots(preparer(item && item.name)).replace(/\ba rgb\b/g, 'argb').replace(/\b(\d{3})mm\b/g, '$1');
    for (const m of texte.split(' ')) {
        if (COULEURS[m]) { couleur = couleur || COULEURS[m]; continue; }
        if (m === 'rgb' || m === 'argb' || m === 'drgb') { rgb = true; continue; }
        if (VIDES_CLE.has(m)) continue;
        if (item.category === 'psu' && m === String(item.wattage)) continue;
        cle.add(m);
    }
    if (item.category === 'psu') { couleur = ''; cle.add(`${item.wattage}w`); }
    if (item.category === 'cooling' && item.radiatorMm) cle.add(String(item.radiatorMm));
    return { base: [...cle].sort().join(' ') + (rgb ? ' +rgb' : ''), couleur };
}

// Cherche le même modèle au catalogue. Même couleur d'abord, sinon une fiche sans couleur précisée.
export function trouverMemeModele(components, item) {
    const voulu = cleModele(item);
    let sansCouleur = null;
    for (const c of components || []) {
        if (!c || c.category !== item.category || !c.name) continue;
        if (item.category === 'psu' && (Number(c.wattage) !== item.wattage || (item.efficiency && c.efficiency !== item.efficiency))) continue;
        if (item.category === 'cooling' && c.coolerType !== item.coolerType) continue;
        const cle = cleModele(c);
        if (cle.base !== voulu.base) continue;
        if (cle.couleur === voulu.couleur) return c;
        if (!cle.couleur && !sansCouleur) sansCouleur = c;
    }
    return sansCouleur;
}

/* ============================================================
   Alimentations
   ============================================================ */

const RENDEMENTS = { white: 'White', bronze: 'Bronze', silver: 'Silver', gold: 'Gold', platinum: 'Platinum', titanium: 'Titanium' };

function lireRendement(titre, props, description) {
    const sources = [titre, ...valeurs(props, /certification|rendement|80 ?plus/), description].map(plat);
    for (const s of sources) {
        const m = s.match(/\b80\s*(?:\+|plus)\s*[-:]?\s*(white|bronze|silver|gold|platinum|titanium)\b/);
        if (m) return RENDEMENTS[m[1]];
    }
    // « MWE Gold 850 » : le rendement fait partie du nom. Un label Cybenetics seul n'est pas un label 80+.
    const t = sources[0];
    const m = /cybenetics/.test(t) ? null : t.match(/\b(bronze|gold|platinum|titanium)\b/);
    return m ? RENDEMENTS[m[1]] : null;
}

function lirePuissance(titre, description) {
    const ok = n => n >= 200 && n <= 3000;
    const explicite = [...new Set([...plat(titre).matchAll(/\b(\d{3,4})\s*w(?:atts?)?\b/g)].map(m => Number(m[1])).filter(ok))];
    if (explicite.length) return explicite.length === 1 ? explicite[0] : null;
    // « RM850x », « GX-750 », « Elite 750 » : la puissance est dans la référence.
    const reference = [...new Set([...mots(titre).matchAll(/(?:^| )[a-z]{0,4}(\d{3,4})[a-z]{0,4}(?= |$)/g)]
        .map(m => Number(m[1])).filter(n => ok(n) && n >= 300 && n % 50 === 0 && n !== 2000))];
    if (reference.length) return reference.length === 1 ? reference[0] : null;
    const d = plat(description).match(/\b(\d{3,4})\s*w(?:atts?)?\b/);
    return d && ok(Number(d[1])) ? Number(d[1]) : null;
}

function classerAlimentation(f) {
    const t = mots(f.title);
    if (/\b(onduleur|chargeur|externe|secteur|universelle|serveur|redondante?|redundant|pico|cable|cables|nappe|adaptateur|rallonge|doubleur|testeur|kit cables|cage)\b/.test(t)) return { reason: 'accessoire', final: true };
    const marque = trouverMarque(f.title, f.brand);
    if (!marque) return { reason: 'marque inconnue' };
    const wattage = lirePuissance(f.title, f.description);
    if (!wattage) return { reason: 'puissance absente' };
    const { modele } = lireModele(f.title, marque, m =>
        MOTS_VIDES.has(m) || RENDEMENTS[m] || m === 'cybenetics' || /^80( plus)?$/.test(m) || m === 'plus' || m === 'w' || m === 'watts'
        || m === String(wattage) || m === `${wattage}w` || /^(atx(3|3 \d)?|3 [01]|pcie ?5?( \d)?|gen5|12v|2x6|12v 2x6|eps)$/.test(m)
        || /^((non|semi|full|fully|f|s) ?)?(modulaire|modular|mod)$|^(semi|non|full|fm)$/.test(m));
    if (!modele.length) return { reason: 'modèle absent' };
    let efficiency = lireRendement(f.title, f.props, f.description);
    const base = { category: 'psu', wattage };
    if (!efficiency) {
        // Le titre ne dit pas tout (« Corsair RM850x ») : on regarde si ce modèle exact est déjà au catalogue.
        const sosies = (f.catalog || []).filter(c => c && c.category === 'psu' && Number(c.wattage) === wattage
            && cleModele(c).base === cleModele({ ...base, name: `${marque.nom} ${modele.join(' ')}` }).base);
        const possibles = new Set(sosies.map(c => c.efficiency).filter(Boolean));
        if (possibles.size !== 1) return { reason: 'rendement 80+ absent' };
        efficiency = [...possibles][0];
    }
    const name = `${marque.nom} ${modele.slice(0, 6).join(' ')} ${wattage} W 80+ ${efficiency}`;
    return { item: { id: `psu-${slug(name)}`, category: 'psu', name, wattage, efficiency } };
}

/* ============================================================
   Boîtiers
   ============================================================ */

const REF_ALIM = /\b(?:(?:rm|hx|sf|cx|ax)\d{3,4}[a-z]*|p[qfnk]\d{3,4}[a-z]*|[am]\d{3,4}(?:gl|gs|bn|bnl|gls)|\d{3,4}w)\b/;

function lireFormats(titre, props, description) {
    const lire = texte => {
        const s = plat(texte);
        const out = new Set();
        if (/\bmini[\s-]?itx\b|\bitx\b/.test(s)) out.add('ITX');
        if (/\bmicro[\s-]?atx\b|\bm[\s.-]?atx\b/.test(s)) out.add('mATX');
        const reste = s.replace(/\b(micro|m)[\s.-]?atx\b/g, ' ');
        if (/\be?[\s-]?atx\b/.test(reste)) out.add('ATX');
        return out;
    };
    for (const texte of [valeurs(props, /format (de )?(la )?carte ?mere|cartes? meres?/).join(' / '), titre, description]) {
        const f = lire(texte);
        // Un boîtier qui prend une grande carte prend aussi les plus petites.
        if (f.has('ATX')) return ['ATX', 'mATX', 'ITX'];
        if (f.has('mATX')) return ['mATX', 'ITX'];
        if (f.has('ITX')) return ['ITX'];
    }
    return null;
}

function classerBoitier(f) {
    const t = mots(f.title);
    if (/\b(facade|porte laterale|panneau|support|riser cable|rack|serveur|cage|filtre|distro|plaque|cable|hub|adaptateur|mousse|ventilateurs? (de |pour )?boitier|raspberry|tinker board|disque)\b/.test(t)) return { reason: 'accessoire', final: true };
    if (REF_ALIM.test(t) || /\b(coreliquid|corefrozr)\b/.test(t)) return { reason: 'lot de plusieurs produits', final: true };
    const marque = trouverMarque(f.title, f.brand);
    if (!marque) return { reason: 'marque inconnue' };
    const formFactors = lireFormats(f.title, f.props, f.description);
    if (!formFactors) return { reason: 'format absent' };
    const { modele, couleur, rgb } = lireModele(f.title.replace(/\bsans\s+(alim\w*|ventilateurs?)/gi, ' '), marque, m =>
        MOTS_VIDES.has(m) || /^(mt|gt|pt|tg|tour|tower|midi|moyen|grand|ssalim|gaming)$/.test(m) || /^(e ?|micro ?|m ?)?atx$|^(mini ?)?itx$/.test(m)
        || (m === 'mini' && /\bmini[\s-]?(tour|itx|tower)\b/.test(t) && !/\bmini v?\d/.test(t)) || /^(verre|trempe|tempered|glass|vitree?|fenetre|usb)$/.test(m));
    if (!modele.length) return { reason: 'modèle absent' };
    const name = [marque.nom, ...modele.slice(0, 7), rgb, couleur].filter(Boolean).join(' ');
    const item = { id: `case-${slug(name)}`, category: 'case', name, formFactors };
    const dims = {
        maxGpuLength: millimetres(f.props, /longueur.*(gpu|carte graphique)|(gpu|carte graphique).*longueur/, 150, 600),
        maxCoolerHeight: millimetres(f.props, /hauteur.*(ventilateur cpu|ventirad|processeur|refroidisseur)/, 30, 250),
        maxRadiator: millimetres(f.props, /radiateur.*(max|taille|format)|(max|taille|format).*radiateur/, 120, 480)
    };
    for (const [champ, v] of Object.entries(dims)) if (v) item[champ] = v;
    if (!item.maxGpuLength || !item.maxCoolerHeight || !item.maxRadiator) item.specsPartial = true;
    return { item };
}

/* ============================================================
   Ventilateurs, ventirads et watercooling
   ============================================================ */

const VENTILATEUR_BOITIER = /\bventilateurs? (de |pour )?boitier\b|\bventilateur cadre\b|\b(uni fan|silent wings|pure wings|light wings|shadow wings|industrialppc)\b|\bnf [a-z]\d|\bnf r8\b|\b(ll|ql|qx|rx|lx|sp|af|rs|ml)(120|140)r?\b|\btl [a-z]\d+/;
const ACCESSOIRE_FROID = /\b(waterblock|water block|bloc|backplate|pompe|reservoir|distro|fitting|raccord|tube|tuyau|liquide|pate|pad|graisse|cadre|frame|kit de (montage|fixation)|fixation|controleur|controller|hub|cover|support|cable|geforce|radeon|rtx|kit watercooling|xl5|xd[56]|xc[57]|xg[57]|n[mla] [a-z]\w*|mx [46]|nettoyage)\b/;

export function estVentilateurBoitier(titre) {
    return VENTILATEUR_BOITIER.test(mots(titre));
}

export function lireSockets(textes) {
    const s = plat(textes.join(' / '));
    const out = [];
    if (/\bam4\b|\bam5\s*\/\s*4\b/.test(s)) out.push('AM4');
    if (/\bam5\b/.test(s)) out.push('AM5');
    for (const n of ['1150', '1151', '1155', '1200', '1700', '1851', '1954']) if (new RegExp(`(?:\\b|lga)${n}\\b`).test(s)) out.push(`LGA${n}`);
    return out;
}

function classerRefroidissement(f) {
    const t = mots(f.title);
    if (estVentilateurBoitier(f.title) || f.sousType === 'fan') return { reason: 'ventilateur de boîtier', final: true };
    if (ACCESSOIRE_FROID.test(t)) return { reason: 'accessoire', final: true };
    const marque = trouverMarque(f.title, f.brand);
    if (!marque) return { reason: 'marque inconnue' };
    const desc = mots(f.description);

    const radiateurs = texte => [...new Set([...mots(texte).matchAll(/(?:^| )[a-z]{0,6}(120|240|280|360|420)(?:mm|[a-z]\d{0,2})?(?= |$)/g)].map(m => Number(m[1])))];
    const type = f.sousType || (/\b(watercooling|water cooling|aio)\b/.test(`${t} ${desc}`) ? 'aio' : (/\b(ventirad|ventilateur cpu)\b/.test(`${t} ${desc}`) ? 'air' : null));
    if (!type) return { reason: 'ventirad ou watercooling non précisé' };

    const sockets = lireSockets([...valeurs(f.props, /socket/), (String(f.description).match(/socket[^.]*/i) || [''])[0], (String(f.description).match(/AMD AM\d[^.]*/i) || [''])[0]]);
    if (!sockets.length) return { reason: 'sockets absents' };

    let radiatorMm = null;
    if (type === 'aio') {
        if (/\bcustom\b/.test(desc)) return { reason: 'accessoire', final: true };
        const lus = [valeurs(f.props, /radiateur/).join(' '), f.title, (String(f.description).match(/(?:watercooling|aio)[^-.]*/i) || [''])[0]].map(radiateurs);
        const choix = lus.find(l => l.length === 1);
        if (!choix) return { reason: 'taille de radiateur absente' };
        radiatorMm = choix[0];
    }
    const { modele, couleur, rgb } = lireModele(f.title.replace(/\bcon[çc]u pour.*$/i, ''), marque, m =>
        MOTS_VIDES.has(m) || m === 'mm' || /^\d{2,3} ?mm$/.test(m) || m === String(radiatorMm));
    if (!modele.length) return { reason: 'modèle absent' };
    const name = [marque.nom, ...modele.slice(0, 7), rgb, couleur, radiatorMm ? `${radiatorMm} mm` : ''].filter(Boolean).join(' ');
    const item = { id: `cool-${slug(name)}`, category: 'cooling', name, coolerType: type, sockets };
    if (type === 'aio') {
        item.radiatorMm = radiatorMm;
        if (f.aioTdp && f.aioTdp[radiatorMm]) item.tdpRating = f.aioTdp[radiatorMm];
    } else {
        const h = millimetres(f.props, /hauteur/, 20, 200);
        if (h) item.heightMm = h;
        const w = plat(f.description).match(/\btdp\b[^.]{0,30}?\b(\d{2,3})\s*w\b/);
        if (w && Number(w[1]) >= 60 && Number(w[1]) <= 400) item.tdpRating = Number(w[1]);
        if (!item.heightMm || !item.tdpRating) item.specsPartial = true;
    }
    return { item };
}

/* ============================================================
   Entrée principale
   ============================================================ */

/**
 * fiche : { title, brand, description, props, sousType, catalog, connus, aioTdp }
 *   props   : résultat de lireProprietes(product)
 *   sousType: 'air' | 'aio' | 'fan' | null (rubrique de la boutique)
 *   catalog : composants déjà connus (sert à retrouver le rendement d'un modèle identique)
 *   connus  : modèles avec valeurs fabricant déjà dans le projet (complètent les cases vides)
 * Réponse : { item, reason, final } ; final = inutile de relire la fiche plus tard.
 */
export function classerFiche(categorie, fiche) {
    const f = { description: '', brand: '', props: [], catalog: [], connus: [], ...fiche, title: String((fiche && fiche.title) || '') };
    const non = r => ({ item: null, reason: r.reason, final: !!r.final });
    if (!f.title.trim()) return non({ reason: 'titre vide' });
    if (/\b(reconditionnee?|occasion|generaluberholt|refurbished|reacondicionad[oa])\b/.test(mots(f.title))) return non({ reason: 'produit non neuf', final: true });
    if (/\s\+\s/.test(f.title.replace(/\([^)]*\)/g, ''))) return non({ reason: 'lot de plusieurs produits', final: true });
    const classer = { psu: classerAlimentation, case: classerBoitier, cooling: classerRefroidissement }[categorie];
    if (!classer) return non({ reason: 'famille non gérée' });
    const r = classer(f);
    if (!r.item) return non(r);
    const connu = trouverMemeModele(f.connus.filter(c => c.category === categorie), r.item);
    if (connu) {
        for (const champ of ['heightMm', 'tdpRating', 'maxGpuLength', 'maxCoolerHeight', 'maxRadiator']) {
            if (r.item[champ] == null && connu[champ] != null) r.item[champ] = connu[champ];
        }
        const complet = categorie === 'cooling' ? r.item.heightMm && r.item.tdpRating : r.item.maxGpuLength && r.item.maxCoolerHeight && r.item.maxRadiator;
        if (complet) delete r.item.specsPartial;
    }
    return { item: r.item, reason: null, final: false };
}

/* ============================================================
   Catégorie lue dans le fil d'Ariane
   ============================================================ */

const REGLES_FIL = [
    ['gpu', /\bcartes? graphiques?\b|\bgpu\b/],
    ['motherboard', /\bcartes? meres?\b|motherboard/],
    ['cpu', /\bprocesseurs?\b|\bcpu\b/],
    ['ram', /\bmemoires?\b|\bram\b/],
    ['storage', /\bssd\b|disques? durs?|\bstockage\b|\bhdd\b|nvme/],
    ['psu', /\balimentations?\b/],
    ['case', /\bboitiers?\b/]
];
const FIL_IGNORE = /(portable|ordinateur|pc gamer|pc fixe|pc de bureau|unite centrale|\becran\b|moniteur|television|\btv\b|clavier|souris|casque|enceinte|imprimante|scanner|console|jeu video|smartphone|telephone|tablette|montre|appareil photo|jouet|maison|cuisine|bricolage|jardin|animalerie|beaute|sante|\blivre\b|logiciel|abonnement|externe|external|dock|station d accueil|sodimm|accessoire|carte memoire)/;

// Réponse : { categorie, sousType } ou null. Le refroidissement passe en premier :
// « Ventilateur CPU » n'est pas un processeur et « Ventilateur boîtier » n'est pas un boîtier.
export function categorieDepuisFil(items) {
    const texte = mots((Array.isArray(items) ? items.slice(0, -1) : []).join(' '));
    if (!texte || FIL_IGNORE.test(texte)) return null;
    if (/\bventilateurs? (de |pour )?boitiers?\b/.test(texte)) return { categorie: 'cooling', sousType: 'fan' };
    if (/\bwater ?cooling\b|\baio\b|refroidissement liquide/.test(texte)) return { categorie: 'cooling', sousType: 'aio' };
    if (/\bventirads?\b|\b(ventilateurs?|refroidissement|refroidisseurs?|dissipateurs?) (de |pour )?(cpu|processeurs?)\b/.test(texte)) return { categorie: 'cooling', sousType: 'air' };
    if (/ventilateurs?|refroidissement|dissipateurs?/.test(texte)) return { categorie: 'cooling', sousType: null };
    for (const [categorie, re] of REGLES_FIL) if (re.test(texte)) return { categorie, sousType: null };
    return null;
}

/* ============================================================
   Tri des adresses du sitemap (Cybertek, Grosbill)
   ============================================================ */

const SLUG_ALIM = /(^|-)(atx|sfx|sfx-l|tfx)(-\d-\d)?-\d{3,4}w(-|$)/;
const SLUG_FROID = /^noctua-nh-|^be-quiet-(dark-rock|pure-rock|shadow-rock|silent-loop|pure-loop|light-loop)|^arctic-(liquid-)?freezer|^corsair-(nautilus|icue-link-titan|icue-h\d|h\d{3}i)|coreliquid|corefrozr|masterliquid|cooler-master-(hyper|v8|masterair)|^nzxt-kraken|^deepcool-(ak|ag|as|assassin|ls|lt|le|lq|lp|lm|mystique|spartacus|gammaxx)-?\d*|^thermalright-(?!tl-|cadre)|galahad|hydroshift|glacier-one|^tryx-panorama|-aio(-|$)|^endorfy-(spartan|fera|fortis|navis)|^asus-.*(-lc-|ryujin|ryuo)|^thermaltake-(th\d|magcurve|toughliquid|astria)|^(scythe|id-cooling|xigmatek-(ak|connect))-/;
const SLUG_BOITIER = /^be-quiet-(pure-base|silent-base|shadow-base|light-base|dark-base)|^corsair-(\d{4}[dxt]-|frame-\d|air-\d|icue-(link-)?\d{4}[dxt])|^nzxt-h\d|^lian-li-(o11|lancool|vector|a3|dan|sup)|^fractal-design-(?!.*(aspect|ventilateur|ion|refine))|^phanteks-(xt|eclipse|nv|evolv)|^msi-mag-(forge|pano)|^msi-(mpg-(gungnir|velox)|meg-prospect)|^cooler-master-(masterbox|masterframe|elite-\d|qube|td\d|nr\d|haf|cosmos)|^deepcool-(ch|cg|cc|cl)\d|^thermaltake-(view|core|divider|versa|ceres|tower|ctrl|cte|capo)|^antec-(c\d|cx|ax|p\d|dp|vsk|performance|flux|nx)|^asus-(prime-ap|prime-a\d1|tuf-gaming-gt\d|rog-hyperion)|^m-red-(radiant|crystal|vision|raven|blackbird|phantom|iron|mercury|dreamstar|zephyr|storm-destroyer|white-destroyer)|^endorfy-(arx|ventum|regnum|signum)|^kolink-(observatory|unity|void|umbra)|^in-win-(\d{3}|modfree|prism)|^hyte-y|^(jonsbo|zalman-[pistnz]\d|montech|darkflash|xigmatek|bitfenix|aerocool|geometric-future)-/;
const SLUG_NON = /(cable|adaptateur|rallonge|doubleur|kit-(de-)?(montage|fixation|extension|ext|cables?)|pate-thermique|pad-thermique|liquide|distro|facade|porte-laterale|hdd-cage|fan-hub|cover|support|riser|backplate|quantum|plaque)/;
const SLUG_ALIM_DANS_LOT = /-(rm|hx|sf|cx)\d{3,4}[a-z]*(-|$)|-p[qf]\d{3,4}[a-z]*(-|$)|-a\d{3,4}(gl|gs|bn)/;

// Vrai si l'adresse ressemble à une alimentation, un boîtier ou un refroidisseur. Le fil d'Ariane confirme ensuite.
export function slugFamilles(url) {
    const s = plat(String(url || '').split('/').pop());
    if (SLUG_NON.test(s)) return false;
    if (SLUG_ALIM.test(s)) return true;
    if (SLUG_BOITIER.test(s)) return !SLUG_ALIM_DANS_LOT.test(s) && !/coreliquid|-ak\d{3}/.test(s);
    return SLUG_FROID.test(s) && !/ryzen/.test(s);
}
