// Validation des données public/data : node scripts/validate-data.mjs
// Code de sortie non nul si erreur. Les alertes (avertissements) ne bloquent pas.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { bornesPrix, prixPlausible } from './bornes-prix.mjs';
import { textIsNotNew } from '../src/pages/offer-logic.js';
import { offresSuspectes } from './prix-suspects.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const PUBLIC_DIR = path.resolve(ROOT, 'public');
const readJson = name => JSON.parse(readFileSync(path.join(DATA_DIR, name), 'utf8'));

const errors = [];
const warnings = [];
const err = msg => { errors.push(msg); };
const warn = msg => { warnings.push(msg); };
const isString = v => typeof v === 'string' && v.trim().length > 0;
const isNum = v => v != null && v !== '' && Number.isFinite(Number(v));
const isPos = v => isNum(v) && Number(v) > 0;
const isInt = v => Number.isInteger(Number(v));

const componentsData = readJson('components.json');
const offersData = readJson('offers.json');
const components = Array.isArray(componentsData && componentsData.components) ? componentsData.components : [];
if (!Array.isArray(componentsData && componentsData.components)) err('components.json : tableau « components » attendu');
if (!offersData || typeof offersData.offers !== 'object' || Array.isArray(offersData.offers)) err('offers.json : objet « offers » attendu');
const offers = (offersData && offersData.offers && !Array.isArray(offersData.offers)) ? offersData.offers : {};

const CATEGORIES = new Set(['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling']);
const CATEGORY_PREFIX = { cpu: 'cpu', gpu: 'gpu', motherboard: 'mb', ram: 'ram', storage: 'ssd', psu: 'psu', case: 'case', cooling: 'cool' };
const REQUIRED = {
    cpu: ['socket', 'ramTypes'],
    gpu: ['tdp', 'length'],
    motherboard: ['socket', 'ramType', 'formFactor'],
    ram: ['type', 'capacityGo', 'speed', 'formFactor'], // modules : null si la boutique ne le dit pas
    storage: ['interface', 'capacityGo'],
    psu: ['wattage', 'efficiency'],
    case: ['formFactors'],
    cooling: ['coolerType', 'sockets']
};

const MAX_OFFER_PRICE = 30000;
const NAME_FORBIDDEN = [/\bEmplacement\b/i, /\bKingston Technology\b/i, /\bProart\b/, /\bBraun\b/, /\bWD\s+WD\b/i, /\bWi\s?Fi\s+Wi\s?Fi\b/i, /\b([A-Za-zÀ-ÿ]{2,})\s+\1\b/i];
const ALLOWED = {
    ramType: new Set(['DDR4', 'DDR5']),
    ramForm: new Set(['DIMM', 'SODIMM']),
    formFactor: new Set(['ATX', 'mATX', 'ITX']),
    storageInterface: new Set(['NVMe', 'SATA']),
    psuEfficiency: new Set(['White', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Titanium']),
    coolerType: new Set(['air', 'aio'])
};
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const ids = new Set();
const names = new Map();
const catCount = {};
const urlSeen = new Map();
let offerCount = 0, stockCount = 0, noImage = 0, missingStockComponents = 0, zeroOffers = 0;

for (const c of components) {
    if (!c || typeof c.id !== 'string' || !c.id) { err('composant sans id'); continue; }
    if (ids.has(c.id)) err(`id en double : ${c.id}`);
    ids.add(c.id);
    if (!ID_RE.test(c.id)) err(`${c.id} : identifiant mal formé`);
    if (!CATEGORIES.has(c.category)) err(`${c.id} : catégorie invalide (${c.category})`);
    else {
        catCount[c.category] = (catCount[c.category] || 0) + 1;
        const prefix = CATEGORY_PREFIX[c.category];
        if (!String(c.id).startsWith(`${prefix}-`)) err(`${c.id} : préfixe d'identifiant inattendu (${prefix}- attendu)`);
    }
    if (typeof c.name !== 'string' || !c.name.trim()) err(`${c.id} : nom manquant`);
    else {
        for (const re of NAME_FORBIDDEN) if (re.test(c.name)) err(`${c.id} : nom non normalisé (${c.name})`);
        const key = c.name.toLowerCase().replace(/\s+/g, ' ').trim();
        if (names.has(key)) warn(`nom en double : ${c.name} (${names.get(key)} et ${c.id})`);
        else names.set(key, c.id);
    }
    for (const field of REQUIRED[c.category] || []) {
        const v = c[field];
        const missing = v == null || v === '' || (Array.isArray(v) && v.length === 0);
        // Longueur de carte graphique non publiée : la fiche est incomplète, pas fausse (le configurateur prévient).
        if (missing && field === 'length' && (c.specsPartial || c.bulk)) warn(`${c.id} : longueur non publiée`);
        else if (missing) err(`${c.id} : champ obligatoire manquant (${field})`);
    }
    if (!isPos(c.price)) err(`${c.id} : prix absent ou invalide (${c.price})`);
    if (c.priceUpdatedAt != null && Number.isNaN(new Date(c.priceUpdatedAt).getTime())) err(`${c.id} : priceUpdatedAt invalide (${c.priceUpdatedAt})`);

    if (c.category === 'cpu') {
        if (c.socket != null && !isString(c.socket)) err(`${c.id} : socket invalide (${c.socket})`);
        if (c.ramTypes != null && (!Array.isArray(c.ramTypes) || !c.ramTypes.length || c.ramTypes.some(t => !ALLOWED.ramType.has(t)))) err(`${c.id} : ramTypes invalide (${JSON.stringify(c.ramTypes)})`);
        if (c.tdp != null && !isPos(c.tdp)) err(`${c.id} : TDP invalide (${c.tdp})`);
    }
    if (c.category === 'gpu') {
        if (c.tdp != null && !isPos(c.tdp)) err(`${c.id} : TDP invalide (${c.tdp})`);
        if (c.length != null && !isPos(c.length)) err(`${c.id} : longueur invalide (${c.length})`);
        if (c.vramGo == null || !(Number(c.vramGo) > 0)) warn(`${c.id} : vramGo absent (${c.name})`);
        else if (!isPos(c.vramGo)) err(`${c.id} : vramGo invalide (${c.vramGo})`);
    }
    if (c.category === 'motherboard') {
        if (c.formFactor != null && !ALLOWED.formFactor.has(c.formFactor)) err(`${c.id} : format de carte mère invalide (${c.formFactor})`);
        if (c.ramType != null && !ALLOWED.ramType.has(c.ramType)) err(`${c.id} : type de RAM invalide (${c.ramType})`);
        if (c.socket != null && !isString(c.socket)) err(`${c.id} : socket invalide (${c.socket})`);
        if (c.maxMemoryGo != null && !isPos(c.maxMemoryGo)) err(`${c.id} : maxMemoryGo invalide (${c.maxMemoryGo})`);
    }
    if (c.category === 'ram') {
        if (/\b(necc|ecc|rdimm|lrdimm|registered|buffered)\b/i.test(String(c.name).replace(/\bnon[-\s]?ecc\b/gi, ''))) err(`${c.id} : RAM ECC/serveur`);
        if (Number(c.capacityGo) > 256) err(`${c.id} : RAM > 256 Go (${c.capacityGo})`);
        if (c.type != null && !ALLOWED.ramType.has(c.type)) err(`${c.id} : type de RAM invalide (${c.type})`);
        if (c.formFactor != null && !ALLOWED.ramForm.has(c.formFactor)) err(`${c.id} : format de RAM invalide (${c.formFactor})`);
        if (c.capacityGo != null) {
            if (!isPos(c.capacityGo) || !isInt(c.capacityGo) || Number(c.capacityGo) < 4) err(`${c.id} : capacité RAM invalide (${c.capacityGo})`);
        }
        if (c.modules != null) {
            if (!isInt(c.modules) || Number(c.modules) < 1 || Number(c.modules) > 8) err(`${c.id} : nombre de modules invalide (${c.modules})`);
            else if (isPos(c.capacityGo) && Number(c.capacityGo) % Number(c.modules) !== 0) warn(`${c.id} : capacité RAM non divisible par le nombre de modules (${c.capacityGo} Go / ${c.modules})`);
        }
        if (c.speed != null && (!isInt(c.speed) || Number(c.speed) < 1000 || Number(c.speed) > 12000)) err(`${c.id} : fréquence RAM invalide (${c.speed})`);
    }
    if (c.category === 'storage') {
        if (c.interface != null && !ALLOWED.storageInterface.has(c.interface)) err(`${c.id} : interface de stockage invalide (${c.interface})`);
        if (c.capacityGo != null && (!isPos(c.capacityGo) || !isInt(c.capacityGo))) err(`${c.id} : capacité de stockage invalide (${c.capacityGo})`);
    }
    if (c.category === 'psu') {
        if (c.wattage != null && (!isInt(c.wattage) || Number(c.wattage) < 200 || Number(c.wattage) > 3000)) err(`${c.id} : puissance d'alimentation invalide (${c.wattage})`);
        if (c.efficiency != null && !ALLOWED.psuEfficiency.has(c.efficiency)) err(`${c.id} : rendement 80+ invalide (${c.efficiency})`);
    }
    if (c.category === 'case') {
        if (c.formFactors != null) {
            if (!Array.isArray(c.formFactors) || !c.formFactors.length || c.formFactors.some(f => !ALLOWED.formFactor.has(f))) err(`${c.id} : formats de boîtier invalides (${JSON.stringify(c.formFactors)})`);
        }
        for (const field of ['maxGpuLength', 'maxCoolerHeight', 'maxRadiator']) {
            if (c[field] != null && !isPos(c[field])) err(`${c.id} : ${field} invalide (${c[field]})`);
        }
        if (/\b(tinker board|raspberry pi|single board|prozessor|processor|konfigurator|komplett ?pc|complete pc|pc gamer|gaming ?pc|ordinateur complet|unite centrale)\b/i.test(String(c.name))) err(`${c.id} : faux boîtier`);
    }
    if (c.category === 'cooling') {
        if (c.coolerType != null && !ALLOWED.coolerType.has(c.coolerType)) err(`${c.id} : type de refroidissement invalide (${c.coolerType})`);
        if (c.tdpRating == null && !c.specsPartial) err(`${c.id} : puissance de refroidissement absente sans specsPartial`);
        if (c.tdpRating != null && !isPos(c.tdpRating)) err(`${c.id} : TDP refroidissement invalide (${c.tdpRating})`);
        if (c.sockets != null && (!Array.isArray(c.sockets) || !c.sockets.length || c.sockets.some(s => !isString(s)))) err(`${c.id} : sockets de refroidissement invalides`);
    }
    if (typeof c.priceSource === 'string' && (/undefined|prix indicatif/i.test(c.priceSource) || c.priceSource.includes('('))) err(`${c.id} : priceSource non normalisé (${c.priceSource})`);
    if (c.image) {
        const rel = String(c.image).replace(/^\//, '');
        const full = path.resolve(PUBLIC_DIR, rel);
        if (!String(c.image).startsWith('/imgs/products/') || !full.startsWith(PUBLIC_DIR + path.sep)) err(`${c.id} : chemin d'image invalide (${c.image})`);
        else if (!existsSync(full)) err(`${c.id} : image introuvable (${c.image})`);
        else {
            try { if (statSync(full).size === 0) err(`${c.id} : image vide (${c.image})`); } catch { /* fichier illisible : déjà signalé */ }
        }
    } else noImage++;
    const list = Array.isArray(offers[c.id]) ? offers[c.id] : [];
    if (!list.length) { zeroOffers++; err(`${c.id} : aucune offre`); }
    else {
        if (!list.some(o => o && o.stock !== false)) { missingStockComponents++; warn(`${c.id} : aucune offre en stock`); }
        const merchants = list.map(o => o && o.merchant).filter(Boolean);
        const dups = [...new Set(merchants.filter((m, i) => merchants.indexOf(m) !== i))];
        if (dups.length) warn(`${c.id} : plusieurs offres pour le même marchand (${dups.join(', ')})`);
    }
}

const nowMs = Date.now();
for (const [id, list] of Object.entries(offers)) {
    if (!ids.has(id)) { err(`offre rattachée à un id inconnu : ${id}`); continue; }
    if (!Array.isArray(list)) { err(`offres ${id} : tableau attendu`); continue; }
    for (const o of list) {
        offerCount++;
        if (!o || typeof o !== 'object') { err(`${id} : offre vide`); continue; }
        const merchant = typeof o.merchant === 'string' ? o.merchant.trim() : '';
        if (!merchant) err(`${id} : marchand manquant ou invalide (${o.merchant})`);
        const price = Number(o.price);
        if (!Number.isFinite(price) || price <= 0) err(`${id} : prix invalide (${o.price})`);
        else if (price > MAX_OFFER_PRICE) err(`${id} : prix d'offre anormalement élevé (${o.merchant} : ${price})`);
        if (typeof o.stock !== 'boolean') err(`${id} : stock non booléen (${o.merchant})`);
        else if (o.stock) stockCount++;
        if (!/^https?:\/\//i.test(String(o.url || ''))) err(`${id} : URL d'offre invalide (${o.merchant})`);
        if (!o.updatedAt || Number.isNaN(new Date(o.updatedAt).getTime())) err(`${id} : updatedAt invalide (${o.merchant})`);
        else if (new Date(o.updatedAt).getTime() > nowMs + 5 * 60 * 1000) warn(`${id} : date de relevé dans le futur (${o.merchant} : ${o.updatedAt})`);
        if (o.shipping != null && (!Number.isFinite(Number(o.shipping)) || Number(o.shipping) < 0)) err(`${id} : frais de port invalides (${o.merchant})`);
        else if (o.shipping != null && Number(o.shipping) > 300) warn(`${id} : frais de port très élevés (${o.merchant} : ${o.shipping})`);
        if (o.seller != null && !isString(o.seller)) warn(`${id} : vendeur tiers invalide (${o.merchant})`);
        if (textIsNotNew(o.url)) err(`${id} : produit non neuf (${o.merchant})`);
        if (o.url) {
            const urlKey = String(o.url).trim();
            if (urlSeen.has(urlKey)) {
                const prev = urlSeen.get(urlKey);
                if (prev.id === id) err(`URL d'offre en double sur ${id} : ${urlKey} (${prev.merchant} et ${o.merchant})`);
                else err(`URL d'offre en double : ${urlKey} (${prev.id} et ${id})`);
            } else urlSeen.set(urlKey, { id, merchant: o.merchant });
        }
    }
}

// Prix de référence par catégorie (bornes larges, les GPU très chers restent autorisés).
for (const c of components) {
    const p = Number(c.price);
    if (Number.isFinite(p) && p > 0 && bornesPrix(c.category) && !prixPlausible(c.category, p, c.capacityGo)) err(`${c.id} : prix hors plage ${c.category} (${p})`);
}

// Prix démesurés des vendeurs tiers, comparés au même produit puis aux produits proches.
for (const { id, offre, raison } of offresSuspectes(components, offers)) err(`${id} : ${raison} chez ${offre.merchant}`);

console.log(`Validation : ${components.length} composants, ${offerCount} offres (${stockCount} en stock).`);
console.log('Catégories : ' + Object.entries(catCount).map(([k, v]) => `${k} ${v}`).join(', '));
console.log(`Sans image : ${noImage} ; sans aucune offre : ${zeroOffers} ; sans stock : ${missingStockComponents}.`);
if (warnings.length) {
    console.log(`Avertissements (${warnings.length}) :`);
    warnings.slice(0, 20).forEach(w => console.log('  - ' + w));
    if (warnings.length > 20) console.log(`  … et ${warnings.length - 20} autre(s).`);
}
if (errors.length) {
    console.log(`ERREURS (${errors.length}) :`);
    errors.slice(0, 40).forEach(e => console.log('  - ' + e));
    if (errors.length > 40) console.log(`  … et ${errors.length - 40} autre(s).`);
    process.exitCode = 1;
} else {
    console.log('validate-data : OK (0 erreur)');
}
