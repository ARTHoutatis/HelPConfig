// Prépare dist/ pour GitHub Pages, où le site est rangé dans un sous-dossier (ex. /HelPConfig/).
// Vite corrige déjà ses propres fichiers. Ici on corrige les autres adresses qui commencent par "/" :
// liens entre pages, fichiers de données lus par le JavaScript, images citées dans les données.
// À lancer après : vite build --base=/HelPConfig/
// Usage : node scripts/chemins-github.mjs /HelPConfig/ [dossier dist]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';

const base = process.argv[2] || '';
const dist = resolve(process.argv[3] || 'dist');
if (!/^\/[A-Za-z0-9._-]+\/$/.test(base)) {
    console.error('Donner le sous-dossier du site, par exemple /HelPConfig/');
    process.exit(1);
}

// On ne touche qu'aux adresses qui existent vraiment dans dist/ (data, imgs, index.html...).
const echappe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const entrees = readdirSync(dist).map(echappe).join('|');
const adresse = new RegExp('(["\'`(])/(?=(?:' + entrees + ')(?:[/?#"\'`)]))', 'g');
const accueil = /(href=")\/(?=["#?])/g;

function fichiers(dossier) {
    return readdirSync(dossier, { withFileTypes: true }).flatMap(e => {
        const chemin = join(dossier, e.name);
        return e.isDirectory() ? fichiers(chemin) : [chemin];
    });
}

let total = 0;
for (const f of fichiers(dist)) {
    const ext = extname(f);
    if (!['.html', '.js', '.css', '.json'].includes(ext)) continue;
    const avant = readFileSync(f, 'utf8');
    let n = 0;
    let apres = avant.replace(adresse, (_, debut) => { n++; return debut + base; });
    if (ext === '.html') apres = apres.replace(accueil, (_, debut) => { n++; return debut + base; });
    if (n) {
        writeFileSync(f, apres, 'utf8');
        total += n;
    }
}
console.log(`${total} adresses corrigées pour ${base}`);
