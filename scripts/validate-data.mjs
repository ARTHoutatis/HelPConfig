// Validation des données public/data : node scripts/validate-data.mjs
// Code de sortie non nul si erreur. Les alertes (avertissements) ne bloquent pas.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const readJson = name => JSON.parse(readFileSync(path.join(DATA_DIR, name), 'utf8'));

const errors = [];
const warnings = [];
const err = msg => { errors.push(msg); };
const warn = msg => { warnings.push(msg); };

const components = readJson('components.json').components || [];
const offersData = readJson('offers.json');
const offers = offersData.offers || {};
const CATEGORIES = new Set(['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling']);
const REQUIRED = {
    cpu: ['socket', 'ramTypes'],
    gpu: ['tdp', 'length'],
    motherboard: ['socket', 'ramType', 'formFactor'],
    ram: ['type', 'capacityGo', 'modules', 'speed', 'formFactor'],
    storage: ['interface', 'capacityGo'],
    psu: ['wattage', 'efficiency'],
    case: ['formFactors'],
    cooling: ['coolerType', 'tdpRating', 'sockets']
};
const PRICE_RANGE = { cpu: [20, 12000], gpu: [40, 25000], motherboard: [25, 3000], ram: [8, 2000], storage: [8, 5000], psu: [15, 1500], case: [15, 1500], cooling: [8, 1200] };
const NAME_FORBIDDEN = [/\bEmplacement\b/i, /\bKingston Technology\b/i, /\bProart\b/, /\bBraun\b/, /\bWD\s+WD\b/i, /\bWi\s?Fi\s+Wi\s?Fi\b/i, /\b([A-Za-zÀ-ÿ]{2,})\s+\1\b/i];

const ids = new Set();
const names = new Map();
const catCount = {};
const urlSeen = new Map();
let offerCount = 0, stockCount = 0, noImage = 0, missingStockComponents = 0, zeroOffers = 0;

for (const c of components) {
    if (!c || typeof c.id !== 'string' || !c.id) { err('composant sans id'); continue; }
    if (ids.has(c.id)) err(`id en double : ${c.id}`);
    ids.add(c.id);
    if (!CATEGORIES.has(c.category)) err(`${c.id} : catégorie invalide (${c.category})`);
    catCount[c.category] = (catCount[c.category] || 0) + 1;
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
        if (missing) err(`${c.id} : champ obligatoire manquant (${field})`);
    }
    if (c.category === 'ram') {
        if (/\b(necc|ecc|rdimm|lrdimm|registered|buffered)\b/i.test(String(c.name).replace(/\bnon[-\s]?ecc\b/gi, ''))) err(`${c.id} : RAM ECC/serveur`);
        if (Number(c.capacityGo) > 256) err(`${c.id} : RAM > 256 Go (${c.capacityGo})`);
        if (Number(c.capacityGo) > 0 && Number.isFinite(Number(c.price)) && Number(c.price) > 2000) err(`${c.id} : prix RAM incohérent (${c.price})`);
    }
    if (c.category === 'case' && /\b(tinker board|raspberry pi|single board)\b/i.test(String(c.name))) err(`${c.id} : faux boîtier`);
    if (c.category === 'gpu' && (c.vramGo == null || !(Number(c.vramGo) > 0))) warn(`${c.id} : vramGo absent (${c.name})`);
    if (typeof c.priceSource === 'string' && (/undefined|prix indicatif/i.test(c.priceSource) || c.priceSource.includes('('))) err(`${c.id} : priceSource non normalisé (${c.priceSource})`);
    if (c.image) {
        const rel = String(c.image).replace(/^\//, '');
        if (!existsSync(path.join(PUBLIC_DIR, rel))) err(`${c.id} : image introuvable (${c.image})`);
    } else noImage++;
    const list = Array.isArray(offers[c.id]) ? offers[c.id] : [];
    if (!list.length) { zeroOffers++; err(`${c.id} : aucune offre`); }
    else if (!list.some(o => o && o.stock !== false)) { missingStockComponents++; warn(`${c.id} : aucune offre en stock`); }
}

for (const [id, list] of Object.entries(offers)) {
    if (!ids.has(id)) { err(`offre rattachée à un id inconnu : ${id}`); continue; }
    if (!Array.isArray(list)) { err(`offres ${id} : tableau attendu`); continue; }
    for (const o of list) {
        offerCount++;
        if (!o || typeof o !== 'object') { err(`${id} : offre vide`); continue; }
        const price = Number(o.price);
        if (!Number.isFinite(price) || price <= 0) err(`${id} : prix invalide (${o.price})`);
        if (typeof o.stock !== 'boolean') err(`${id} : stock non booléen (${o.merchant})`);
        else if (o.stock) stockCount++;
        if (!o.merchant) err(`${id} : marchand manquant`);
        if (!/^https?:\/\//i.test(String(o.url || ''))) err(`${id} : URL d'offre invalide (${o.merchant})`);
        if (!o.updatedAt || Number.isNaN(new Date(o.updatedAt).getTime())) err(`${id} : updatedAt invalide (${o.merchant})`);
        if (o.shipping != null && (!Number.isFinite(Number(o.shipping)) || Number(o.shipping) < 0)) err(`${id} : frais de port invalides (${o.merchant})`);
        if (o.url) {
            if (urlSeen.has(o.url)) err(`URL d'offre en double : ${o.url} (${id} et ${urlSeen.get(o.url)})`);
            else urlSeen.set(o.url, id);
        }
    }
}

// Prix de référence par catégorie (bornes larges, les GPU très chers restent autorisés).
for (const c of components) {
    const range = PRICE_RANGE[c.category];
    const p = Number(c.price);
    if (range && Number.isFinite(p) && p > 0 && (p < range[0] || p > range[1])) err(`${c.id} : prix hors plage ${c.category} (${p})`);
}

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
