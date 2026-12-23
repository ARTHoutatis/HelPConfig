// Migration douce des données : sauvegarde horodatée puis assainissement (voir sanitizeCatalog).
// Usage : node scripts/clean-data.mjs [--dry-run]
//   --dry-run : affiche le résultat de la migration sans toucher aux fichiers.
// À ne pas lancer pendant qu'un passage du relevé écrit ; le script s'arrête de lui-même
// si les fichiers de données ont changé pendant la préparation (écriture concurrente).
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, renameSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { sanitizeCatalog } from './update-prices.mjs';

const DRY_RUN = process.argv.includes('--dry-run');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DIST_DATA = path.join(ROOT, 'dist', 'data');
const DATA_FILES = ['components.json', 'offers.json', 'price-history.json'];
const STAMP = new Date().toISOString().replace(/[:.]/g, '-');
const backupDir = path.join(ROOT, '.backup-data', STAMP);

function fail(message) {
    console.error(`Erreur : ${message}`);
    process.exitCode = 1;
}

function readJson(name) {
    const file = path.join(DATA_DIR, name);
    let text;
    try {
        text = readFileSync(file, 'utf8');
    } catch (error) {
        throw new Error(`impossible de lire ${name} (${error.message})`);
    }
    try {
        return JSON.parse(text);
    } catch (error) {
        throw new Error(`${name} n'est pas un JSON valide (${error.message})`);
    }
}

// Empreinte légère d'un fichier : taille + date de modification. Sert à détecter
// une écriture du relevé en cours entre la lecture et l'écriture finale.
function signature(name) {
    try {
        const st = statSync(path.join(DATA_DIR, name));
        return `${st.size}:${Math.round(st.mtimeMs)}`;
    } catch {
        return '';
    }
}

let data;
let offersData;
let history;
try {
    data = readJson('components.json');
    offersData = readJson('offers.json');
    history = readJson('price-history.json');
} catch (error) {
    fail(error.message);
}

if (!process.exitCode) {
    if (!data || !Array.isArray(data.components)) {
        fail('components.json ne contient pas de liste « components »');
    } else {
        if (!offersData || typeof offersData !== 'object') offersData = { offers: {} };
        if (!offersData.offers || typeof offersData.offers !== 'object') offersData.offers = {};
        if (!history || typeof history !== 'object') history = { products: {} };
        if (!history.products || typeof history.products !== 'object') history.products = {};

        const signaturesBefore = new Map(DATA_FILES.map(name => [name, signature(name)]));

        if (!DRY_RUN) {
            mkdirSync(backupDir, { recursive: true });
            let backedUp = 0;
            for (const f of [...DATA_FILES, 'stats.json']) {
                try {
                    copyFileSync(path.join(DATA_DIR, f), path.join(backupDir, f));
                    backedUp++;
                } catch { /* fichier absent : rien à sauvegarder */ }
            }
            console.log(`Sauvegarde : ${backupDir} (${backedUp} fichier(s))`);
        } else {
            console.log('Mode --dry-run : aucun fichier ne sera écrit.');
        }

        const before = data.components.length;
        const offersBefore = Object.keys(offersData.offers).length;
        const historyBefore = Object.keys(history.products).length;
        const stats = sanitizeCatalog(data, offersData.offers, history);

        // Hygiène complémentaire : retire les offres et l'historique orphelins
        // (dont le composant n'existe plus dans le catalogue).
        const ids = new Set(data.components.map(c => c && c.id).filter(Boolean));
        let orphanOffers = 0;
        for (const id of Object.keys(offersData.offers)) {
            if (!ids.has(id)) {
                delete offersData.offers[id];
                orphanOffers++;
            } else if (!Array.isArray(offersData.offers[id])) {
                delete offersData.offers[id];
                orphanOffers++;
            }
        }
        let orphanHistory = 0;
        for (const id of Object.keys(history.products)) {
            if (!ids.has(id)) {
                delete history.products[id];
                orphanHistory++;
            }
        }
        // Une entrée d'offres vide pour un composant existant est retirée sans supprimer le composant.
        for (const id of ids) {
            if (Array.isArray(offersData.offers[id]) && offersData.offers[id].length === 0) delete offersData.offers[id];
        }

        const removed = Math.max(0, before - data.components.length);
        console.log(`Migration : ${removed} composant(s) retiré(s) (avant ${before}, après ${data.components.length}), `
            + `${stats.removedOffers || 0} offre(s) exclue(s), ${stats.mergedDuplicates || 0} doublon(s) fusionné(s), `
            + `${stats.renamed || 0} nom(s) corrigé(s), ${stats.priceSourceFixed || 0} priceSource normalisé(s), `
            + `${stats.vramBackfilled || 0} vramGo complété(s), ${stats.priceRecomputed || 0} prix recalculé(s), `
            + `${stats.sellerTypes || 0} sellerType calculé(s).`);
        console.log(`Hygiène : ${orphanOffers} entrée(s) d'offres orpheline(s) retirée(s) (${offersBefore} → ${Object.keys(offersData.offers).length}), `
            + `${orphanHistory} entrée(s) d'historique orpheline(s) retirée(s) (${historyBefore} → ${Object.keys(history.products).length}).`);

        // Le relevé a-t-il écrit pendant la préparation ? Dans ce cas on n'écrase rien.
        const changed = DATA_FILES.filter(name => signature(name) !== signaturesBefore.get(name));
        if (changed.length && !DRY_RUN) {
            fail(`les fichiers ${changed.join(', ')} ont été modifiés pendant la migration (relevé en cours ?) — aucune écriture effectuée. Relance le script quand le relevé est au repos.`);
            rmSync(backupDir, { recursive: true, force: true });
        } else if (!DRY_RUN) {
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
            // Le compteur de statistiques suit le catalogue nettoyé.
            try {
                const statsPath = path.join(DATA_DIR, 'stats.json');
                if (existsSync(statsPath)) {
                    const statsObj = JSON.parse(readFileSync(statsPath, 'utf8'));
                    if (statsObj && typeof statsObj === 'object') {
                        statsObj.components = data.components.length;
                        if (data.updatedAt) statsObj.updatedAt = data.updatedAt;
                        write('stats.json', statsObj);
                    }
                }
            } catch { /* statistiques facultatives */ }
            console.log('Données écrites.');
        }
    }
}
