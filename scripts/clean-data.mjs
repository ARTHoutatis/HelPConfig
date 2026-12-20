// Migration douce des données : sauvegarde horodatée puis assainissement (voir sanitizeCatalog).
// Usage : node scripts/clean-data.mjs   (ne pas lancer pendant qu'un passage du relevé écrit ; relancer si besoin)
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sanitizeCatalog } from './update-prices.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DIST_DATA = path.join(ROOT, 'dist', 'data');
const backupDir = path.join(ROOT, '.backup-data', new Date().toISOString().replace(/[:.]/g, '-'));
mkdirSync(backupDir, { recursive: true });

const readJson = name => JSON.parse(readFileSync(path.join(DATA_DIR, name), 'utf8'));
const data = readJson('components.json');
const offersData = readJson('offers.json');
const history = readJson('price-history.json');
if (!offersData.offers || typeof offersData.offers !== 'object') offersData.offers = {};
if (!history.products || typeof history.products !== 'object') history.products = {};

for (const f of ['components.json', 'offers.json', 'price-history.json']) {
    try { copyFileSync(path.join(DATA_DIR, f), path.join(backupDir, f)); } catch { /* fichier absent */ }
}

const before = data.components.length;
const stats = sanitizeCatalog(data, offersData.offers, history);
console.log(`Sauvegarde : ${backupDir}`);
console.log(`Migration : ${stats.removedComponents} composant(s) retiré(s) (avant ${before}, après ${data.components.length}), ${stats.renamed} nom(s) corrigé(s), ${stats.priceSourceFixed} priceSource normalisé(s), ${stats.vramBackfilled} vramGo complété(s), ${stats.sellerTypes} sellerType calculé(s).`);

const write = (file, obj) => {
    const text = JSON.stringify(obj) + '\n';
    const target = path.join(DATA_DIR, file);
    const tmp = target + '.tmp';
    writeFileSync(tmp, text, 'utf8');
    try {
        renameSync(tmp, target);
    } catch {
        // Windows : le fichier peut être ouvert par le relevé en cours ; écriture directe.
        writeFileSync(target, text, 'utf8');
        try { rmSync(tmp, { force: true }); } catch { /* rien */ }
    }
    if (existsSync(DIST_DATA)) {
        try { writeFileSync(path.join(DIST_DATA, file), text, 'utf8'); } catch { /* miroir facultatif */ }
    }
};
write('components.json', data);
write('offers.json', offersData);
write('price-history.json', history);
console.log('Données écrites.');
