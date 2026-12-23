// Test de la lecture polie des boutiques : bun scripts/test-politesse.mjs
// Aucun site réel n'est contacté : un petit serveur local joue le rôle des boutiques.
import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { lire, lirePage, parseRobots, robotsFor, robotsAllows, pageDeVerification, boutiqueCoupee, __remiseAZero } from './politesse.mjs';

let echecs = 0;
function check(nom, obtenu, attendu) {
    const ok = JSON.stringify(obtenu) === JSON.stringify(attendu);
    if (!ok) echecs++;
    console.log(`${ok ? 'OK   ' : 'ECHEC'} ${nom}${ok ? '' : ` : obtenu ${JSON.stringify(obtenu)}, attendu ${JSON.stringify(attendu)}`}`);
}

/* ---------- Règles robots.txt (extraits réels relevés le 23/12/2026) ---------- */
const permet = (robots, url) => robotsAllows(robotsFor(parseRobots(robots)), url);
const MATERIEL = 'User-agent: *\nDisallow: */produits/\nDisallow: /recherche/\n\nUser-agent: Yandex\nDisallow: /';
check('Materiel.net : fiche /produit/ permise', permet(MATERIEL, 'https://www.materiel.net/produit/202203230059.html'), true);
check('Materiel.net : liste /produits/ interdite', permet(MATERIEL, 'https://www.materiel.net/carte-graphique/produits/'), false);
check('Materiel.net : recherche interdite', permet(MATERIEL, 'https://www.materiel.net/recherche/rtx/'), false);
const CASEKING = 'User-agent: *\n\n# Demandware Paths\nDisallow: /search\nDisallow: /*srule=*';
check('Caseking : recherche interdite', permet(CASEKING, 'https://www.caseking.de/search?q=rtx'), false);
check('Caseking : fiche permise', permet(CASEKING, 'https://www.caseking.de/intel-core-i5/HPIT-756.html'), true);
const INFOMAX = 'User-agent: *\nDisallow: /*controller=search\nDisallow: /fr/recherche';
check('Infomax : recherche interdite', permet(INFOMAX, 'https://infomaxparis.com/fr/recherche?controller=search&s=rtx'), false);
check('Infomax : fiche permise', permet(INFOMAX, 'https://infomaxparis.com/fr/promotions/34751-amd-ryzen.html'), true);
check('Longueur égale : Allow gagne', permet('User-agent: *\nDisallow: /a\nAllow: /a', 'https://x.fr/a'), true);
check('Groupe à notre nom prioritaire', permet('User-agent: *\nAllow: /\n\nUser-agent: HelPConfigBot\nDisallow: /', 'https://x.fr/a'), false);
check('Groupe d\'un autre robot ignoré', permet('User-agent: Help\nDisallow: /', 'https://x.fr/a'), true);
check('Fin de règle $', [permet('User-agent: *\nDisallow: /*.zip$', 'https://x.fr/a.zip'), permet('User-agent: *\nDisallow: /*.zip$', 'https://x.fr/a.zip?b')], [false, true]);

/* ---------- Pages de vérification ---------- */
check('Page Cloudflare reconnue', pageDeVerification('<title>Just a moment...</title>'), true);
check('Vraie fiche citant datadome acceptée', pageDeVerification('x'.repeat(40000) + 'datadome'), false);

/* ---------- Boutiques coupées ---------- */
check('Boutiques coupées', ['Amazon.fr', 'Amazon.de', 'AliExpress', 'LDLC', 'PcComponentes'].map(n => !!boutiqueCoupee(n)), [true, true, true, false, false]);

/* ---------- Requêtes (serveur local) ---------- */
const vues = [];
let robotsStatut = 200;
const PAGE = '<html>' + 'fiche '.repeat(200) + '</html>';
const serveur = createServer((req, res) => {
    vues.push({ url: req.url, ua: req.headers['user-agent'], t: Date.now() });
    const envoyer = (code, corps) => { res.writeHead(code, { 'content-type': 'text/html' }); res.end(corps); };
    if (req.url === '/robots.txt') return envoyer(robotsStatut, 'User-agent: *\nDisallow: /recherche');
    if (req.url === '/refus') return envoyer(403, PAGE);
    if (req.url === '/defi') return envoyer(200, '<title>Just a moment...</title>' + PAGE);
    return envoyer(200, PAGE);
});
await new Promise(ok => serveur.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${serveur.address().port}`;
const pages = () => vues.filter(v => v.url !== '/robots.txt').map(v => v.url);
const erreur = async url => { try { await lire(url); return null; } catch (e) { return { robots: !!e.robots, arret: !!e.arret }; } };
const depart = () => { vues.length = 0; robotsStatut = 200; __remiseAZero(); };

depart();
await Promise.all([lire(`${base}/a`, { pauseMs: 200 }), lire(`${base}/b`, { pauseMs: 200 })]);
check('robots.txt lu une seule fois', vues.filter(v => v.url === '/robots.txt').length, 1);
const [a, b] = vues.filter(v => v.url !== '/robots.txt');
check('Pause entre deux requêtes simultanées', b.t - a.t >= 190, true);
check('Le robot dit son nom', vues.every(v => v.ua.startsWith('HelPConfigBot/')), true);

depart();
check('Page interdite : refusée sans requête', [await erreur(`${base}/recherche?q=x`), pages()], [{ robots: true, arret: false }, []]);

depart();
await erreur(`${base}/refus`);
check('Après un 403 : plus aucune requête', [await erreur(`${base}/a`), await lirePage(`${base}/b`), pages()], [{ robots: false, arret: true }, null, ['/refus']]);

depart();
await erreur(`${base}/defi`);
await erreur(`${base}/a`);
check('Après une page de vérification : plus aucune requête', pages(), ['/defi']);

depart();
robotsStatut = 503;
check('robots.txt illisible : on ne lit pas', [await erreur(`${base}/a`), pages()], [{ robots: false, arret: true }, []]);

depart();
robotsStatut = 404;
check('Pas de robots.txt : lecture permise', !!(await lirePage(`${base}/a`)), true);
serveur.close();

/* ---------- Garde-fou : aucun collecteur ne contourne le module ---------- */
const fautifs = [];
const dossier = new URL('./', import.meta.url);
for (const f of readdirSync(dossier)) {
    if (!f.endsWith('.mjs') || f.startsWith('test-')) continue;
    const code = readFileSync(new URL(f, dossier), 'utf8');
    if (/['"`]Mozilla\/\d/.test(code)) fautifs.push(`${f} : faux navigateur`);
    if (/Bun\.which\('curl'\)|spawn(?:Sync)?\(\s*\[?\s*['"]curl/.test(code)) fautifs.push(`${f} : curl`);
}
check('Aucun faux navigateur ni curl dans scripts/', fautifs, []);

console.log(echecs ? `test-politesse : ${echecs} échec(s)` : 'test-politesse : OK (0 échec)');
process.exitCode = echecs ? 1 : 0;
