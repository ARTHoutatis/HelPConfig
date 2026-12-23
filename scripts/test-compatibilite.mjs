// Tests compatibilité boîtier : dimensions inconnues signalées, GPU trop longue bloquée.
// Usage : node scripts/test-compatibilite.mjs
import { caseMissingDims, caseDimensionWarning, gpuTooLong } from '../src/pages/compat-logic.js';

let fails = 0;
function check(label, cond, detail = '') {
    if (cond) return;
    fails++;
    console.log(`ÉCHEC : ${label}${detail ? ' — ' + detail : ''}`);
}

const partialCase = { specsPartial: true, formFactors: ['ATX', 'mATX', 'ITX'] };
const fullCase = { formFactors: ['ATX'], maxGpuLength: 320, maxCoolerHeight: 160, maxRadiator: 240 };
const gpu = { length: 300 };
const air = { coolerType: 'air', heightMm: 155 };
const aio = { coolerType: 'aio', radiatorMm: 240 };

check('boîtier sans dimensions + GPU → dimensions manquantes', caseMissingDims(partialCase, gpu, air).includes('longueur max de carte graphique'));
check('avertissement présent', caseDimensionWarning(partialCase, gpu, air).includes('Dimensions du boîtier non vérifiées'));
check('pas de fausse erreur GPU trop longue si max inconnu', gpuTooLong(partialCase, gpu) === false);
check('boîtier complet + GPU 300 mm OK', gpuTooLong(fullCase, gpu) === false);
check('boîtier complet + GPU 350 mm bloquée', gpuTooLong(fullCase, { length: 350 }) === true);
check('boîtier complet sans manque', caseMissingDims(fullCase, gpu, air).length === 0);
check('boîtier sans maxRadiator + AIO → manquant', caseMissingDims({ ...fullCase, maxRadiator: undefined }, gpu, aio).includes('taille max de radiateur'));
check('boîtier sans maxCoolerHeight + ventirad → manquant', caseMissingDims({ ...fullCase, maxCoolerHeight: null }, gpu, air).includes('hauteur max de ventirad'));
check('sans boîtier → rien', caseDimensionWarning(null, gpu, air) === '');

// Cohérence avec le code du configurateur : il doit utiliser ces règles.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(ROOT, 'src', 'pages', 'configurateur.js'), 'utf8');
check('configurateur importe compat-logic', /from '\.\/compat-logic\.js'/.test(src));
const moteur = readFileSync(path.join(ROOT, 'src', 'pages', 'assistant-logic.js'), 'utf8');
check('assistant de configs exclut les boîtiers specsPartial', /case 'case': return !p\.specsPartial/.test(moteur));

console.log(fails === 0 ? 'test-compatibilite : OK (0 échec)' : `test-compatibilite : ${fails} échec(s)`);
process.exitCode = fails === 0 ? 0 : 1;
