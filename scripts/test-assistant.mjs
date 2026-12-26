/**
 * Test de l'assistant de configs (sans navigateur, Bun ou Node) :
 * - quelles offres sont acceptées (neuf, vendeur direct, âge du prix) ;
 * - configs sur les vraies données : compatibles, totaux justes, budget respecté, prix anciens signalés ;
 * - « Changer cette pièce » : remplaçants compatibles et au prix annoncé.
 * Lancement : bun scripts/test-assistant.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { offerEligibleForAssistant, offerSellerIsDirect, offerIsTrustedMarketplace } from '../src/pages/offer-logic.js';
import { buildAssistantConfigs, alternativesFor, swapPart, budgetOfferEligible, budgetUsableOffers, cpuHasGraphics } from '../src/pages/assistant-logic.js';
import { ssdMemory, ssdLevel, psuCertification } from '../src/pages/pieces-verifiees.js';
import { gpuIsRecent, boardLevel, ramSticks, cpuNeededFor, storageSizes, storageSizeOf } from '../src/pages/assistant-logic.js';
import { __setBudgetTestData, buildBudgetConfigs } from '../src/pages/configurateur.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
function check(label, ok, detail = '') {
    if (!ok) failures++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? ' — ' + detail : ''}`);
}

const now = Date.now();
const fresh = new Date(now - 2 * 36e5).toISOString();
const stale = new Date(now - 30 * 36e5).toISOString();
const base = { price: 100, stock: true, updatedAt: fresh, shipping: 8.9, shippingEstimated: true, url: 'https://www.ldlc.com/fiche/PB1.html' };

// 1. Règle d'éligibilité
const directOffer = { ...base, merchant: 'LDLC', sellerType: 'direct' };
const leclercOffer = { ...base, merchant: 'E.Leclerc', seller: 'Topbiz', sellerType: 'marketplace', url: 'https://www.e.leclerc/fp/produit-123?offerId=1' };
const unknownMarket = { ...base, merchant: 'Boutique X', seller: 'Vendeur Y', sellerType: 'marketplace' };
check('offre directe en stock et fraîche éligible', offerEligibleForAssistant(directOffer, { nowMs: now }));
check('offre sans lien d\'achat refusée', !offerEligibleForAssistant({ ...directOffer, url: '' }, { nowMs: now, allowMarketplace: true }));
check('vendeur tiers E.Leclerc refusé en mode direct', !offerEligibleForAssistant(leclercOffer, { nowMs: now }));
check('vendeur tiers E.Leclerc refusé même en mode « Meilleur prix » (pas de page d\'achat directe)', !offerEligibleForAssistant(leclercOffer, { nowMs: now, allowMarketplace: true }));
check('marketplace inconnue refusée même en mode « Meilleur prix »', !offerEligibleForAssistant(unknownMarket, { nowMs: now, allowMarketplace: true }));
check('offre périmée (30 h) refusée', !offerEligibleForAssistant({ ...directOffer, updatedAt: stale }, { nowMs: now, allowMarketplace: true }));
check('offre en rupture refusée', !offerEligibleForAssistant({ ...directOffer, stock: false }, { nowMs: now }));
check('E.Leclerc n\'est plus une marketplace de confiance', !offerIsTrustedMarketplace(leclercOffer) && !offerSellerIsDirect(leclercOffer));
check('vendeur tiers Amazon toujours accepté en mode « Meilleur prix »', offerEligibleForAssistant({ ...base, merchant: 'Amazon.fr', seller: 'x-kom', sellerType: 'marketplace', url: 'https://www.amazon.fr/dp/B000000000' }, { nowMs: now, allowMarketplace: true }));

// 2. Offres retenues par le moteur
const opts = { maxAgeH: 168 };
const days = n => new Date(now - n * 24 * 36e5).toISOString();
check('prix de 3 jours accepté (signalé à l\'écran)', budgetOfferEligible({ ...directOffer, updatedAt: days(3) }, now, opts));
check('prix de 8 jours refusé', !budgetOfferEligible({ ...directOffer, updatedAt: days(8) }, now, opts));
check('réglage « moins de 24 h » : prix de 3 jours refusé', !budgetOfferEligible({ ...directOffer, updatedAt: days(3) }, now, { maxAgeH: 24 }));
check('vendeur d\'occasion refusé', !budgetOfferEligible({ ...base, merchant: 'PcComponentes', seller: 'OCASIONIA', sellerType: 'marketplace' }, now, { ...opts, allowMarketplace: true }));
check('fiche reconditionnée refusée', !budgetOfferEligible({ ...directOffer, url: 'https://www.ldlc.com/fiche/rtx-reconditionn%C3%A9.html' }, now, opts));
const ali = { ...directOffer, merchant: 'AliExpress', url: 'https://fr.aliexpress.com/item/1.html' };
check('AliExpress refusé par défaut, accepté avec les vendeurs tiers', !budgetOfferEligible(ali, now, opts) && budgetOfferEligible(ali, now, { ...opts, allowMarketplace: true }));
check('Amazon sans nom de vendeur refusé par défaut', !budgetOfferEligible({ ...directOffer, merchant: 'Amazon.fr', url: 'https://www.amazon.fr/dp/B0' }, now, opts));
check('puce vidéo : i5-14400 oui, i5-14400F non, Ryzen 5 7600 oui, Ryzen 5 7500F non, Ryzen 5 5600 non',
    cpuHasGraphics({ name: 'Intel Core i5-14400' }) && !cpuHasGraphics({ name: 'Intel Core i5-14400F' }) && cpuHasGraphics({ name: 'AMD Ryzen 5 7600' })
    && !cpuHasGraphics({ name: 'AMD Ryzen 5 7500F' }) && !cpuHasGraphics({ name: 'AMD Ryzen 5 5600' }) && !cpuHasGraphics({ name: 'Intel Core Ultra 7 265KF' }));

// 3. Configs sur les vraies données du site. L'heure est celle du dernier relevé : le test reste stable dans le temps.
const components = JSON.parse(fs.readFileSync(path.join(root, 'public/data/components.json'), 'utf8')).components;
const offers = JSON.parse(fs.readFileSync(path.join(root, 'public/data/offers.json'), 'utf8')).offers;
const dataNow = Math.max(...Object.values(offers).flat().map(o => new Date(o.updatedAt).getTime()).filter(t => Number.isFinite(t) && t <= now)) + 60000;
const data = { products: components, offersFor: id => offers[id] || [] };
const defaults = {
    periphMode: 'part', periphAmount: 0, shopMode: 'multi', noGpu: false, usage: 'gaming', resolution: '1440p',
    games: [], software: [], network: 'ethernet', aesthetic: [], priceAge: 'week', allowMarketplace: false
};
const run = prefs => buildAssistantConfigs(data, { ...defaults, ...prefs }, dataNow);

// Vérifie une config sans se servir des fonctions du moteur. Renvoie la liste des problèmes.
function problems(build, prefs) {
    const out = [];
    const p = Object.fromEntries(build.parts.map(part => [part.category, part.product]));
    const gpu = p.gpu || null;
    for (const category of ['cpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling']) if (!p[category]) { out.push(`${category} absent`); return out; }
    if (p.cpu.socket !== p.motherboard.socket) out.push('support processeur');
    if (p.ram.type !== p.motherboard.ramType || !p.cpu.ramTypes.includes(p.ram.type)) out.push('type de mémoire');
    if (!p.cooling.sockets.includes(p.cpu.socket)) out.push('support refroidissement');
    if (!(p.cooling.tdpRating >= p.cpu.tdp)) out.push('refroidissement trop faible');
    if (!p.case.formFactors.includes(p.motherboard.formFactor)) out.push('carte mère trop grande');
    if (gpu && gpu.length > p.case.maxGpuLength) out.push('carte graphique trop longue');
    if (p.cooling.heightMm && p.cooling.heightMm > p.case.maxCoolerHeight) out.push('ventirad trop haut');
    if (p.cooling.coolerType === 'aio' && p.cooling.radiatorMm > p.case.maxRadiator) out.push('radiateur trop grand');
    if (p.psu.wattage < (gpu ? gpu.tdp : 0) + p.cpu.tdp + 60) out.push('alimentation trop faible');
    if (build.integrated && !cpuHasGraphics(p.cpu)) out.push('aucune image possible');
    if (build.checks.some(c => c.state === 'fail')) out.push('vérification en échec');
    const ports = new Map();
    for (const part of build.parts) {
        const o = part.offer;
        if (!(offers[part.product.id] || []).some(x => x.merchant === o.merchant && x.url === o.url && x.price === part.price)) out.push(`offre introuvable : ${part.product.name}`);
        const known = o.shipping != null && !o.shippingEstimated ? o.shipping : null;
        const cur = ports.get(o.merchant);
        ports.set(o.merchant, cur == null ? known : Math.max(cur, known ?? 0));
        const ageH = (dataNow - new Date(o.updatedAt).getTime()) / 36e5;
        if (part.old !== ageH > 24) out.push('âge du prix mal signalé');
        if (prefs.priceAge === 'fresh' && ageH > 24) out.push('prix ancien malgré le réglage');
        if (!prefs.allowMarketplace && part.thirdParty) out.push('vendeur tiers non demandé');
        if (!part.why) out.push('explication absente');
    }
    if (build.parts.some(part => part.old) && !build.alerts.some(a => /plus de 24 h/.test(a))) out.push('alerte prix anciens absente');
    const total = build.parts.reduce((sum, part) => sum + part.price, 0) + [...ports.values()].reduce((sum, port) => sum + (port ?? 8.9), 0);
    if (Math.abs(total - build.total) > 0.011) out.push(`total ${build.total} au lieu de ${total.toFixed(2)}`);
    if (build.overBudget !== build.total > build.pcBudget + 0.005) out.push('dépassement mal signalé');
    return out;
}

const cases = [];
for (const budget of [600, 1000, 1400, 2000, 3500]) for (const usage of ['gaming', 'streaming', 'mixed', 'creation', 'office']) cases.push({ budget, usage, resolution: budget < 1200 ? '1080p' : (budget > 3000 ? '4k' : '1440p') });
cases.push({ budget: 1500, network: 'wifi', aesthetic: ['white', 'rgb'] }, { budget: 1500, aesthetic: ['compact', 'silent'] }, { budget: 1200, noGpu: true },
    { budget: 1600, shopMode: 'single' }, { budget: 2200, priceAge: 'fresh' }, { budget: 1300, allowMarketplace: true, games: ['fps'] }, { budget: 1500, periphMode: 'included', periphAmount: 300 });
let count = 0;
let slowest = 0;
for (const prefs of cases) {
    const started = performance.now();
    const res = run(prefs);
    slowest = Math.max(slowest, performance.now() - started);
    const label = JSON.stringify(prefs);
    if (!res.builds) { check(label, false, res.message || res.inputError); continue; }
    const bad = res.builds.flatMap(build => problems(build, { ...defaults, ...prefs }).map(text => `${build.variantLabel} : ${text}`));
    const main = res.builds[0];
    if (res.builds.some(b => b.variantId !== 'plus' && b.variantId !== 'best' && b.total > main.pcBudget + 0.005)) bad.push('variante au-dessus du budget');
    if (new Set(res.builds.map(b => b.parts.map(x => x.product.id).join())).size !== res.builds.length) bad.push('deux configs identiques');
    count += res.builds.length;
    if (bad.length) check(label, false, bad.join(' ; '));
}
check(`${count} configs vérifiées sur ${cases.length} demandes : compatibles, totaux justes, prix anciens signalés`, count > cases.length);
check('réponse rapide', slowest < 3000, `${Math.round(slowest)} ms au plus`);

// 4. Choix sensés
const mid = run({ budget: 1400 }).builds[0];
check('1 400 € en jeu : carte graphique neuve incluse', !mid.noGpu && !mid.overBudget, mid.summary);
check('bureautique : pas de carte graphique, image par le processeur', run({ budget: 900, usage: 'office' }).builds[0].integrated === true);
// Types de jeux : chaque réponse donne des configs valides, et change le choix quand il le faut.
for (const jeux of [['fps'], ['recents'], ['gestion'], ['legers'], ['fps', 'recents']]) for (const budget of [1000, 1600, 2500]) {
    const prefs = { budget, games: jeux, resolution: 'unknown' };
    const res = run(prefs);
    const bad = res.builds ? res.builds.flatMap(b => problems(b, { ...defaults, ...prefs })) : ['aucune config'];
    if (bad.length) check(`jeux ${jeux.join('+')} à ${budget} €`, false, bad.join(' ; '));
}
const perfCpu = b => b.parts.find(p => p.category === 'cpu').product.perfScore;
const legers = run({ budget: 2500, games: ['legers'], resolution: 'unknown' }).builds[0];
check('jeux légers : pas de dépense inutile, reste compté sur le vrai budget', legers.total <= 1400 && legers.pcBudget === 2500 && !legers.overBudget, `${legers.total} €`);
check('jeux compétitifs : processeur au moins aussi rapide', [1000, 1600, 2500].every(budget => perfCpu(run({ budget, games: ['fps'] }).builds[0]) >= perfCpu(run({ budget }).builds[0])));
const large = run({ budget: 3500, resolution: '4k' }).builds[0];
check('gros budget : pas de carte mère d\'entrée de gamme', !/\b(?:A520|A620|H610|H810)/i.test(large.parts.find(p => p.category === 'motherboard').product.name));
check('4 000 € de bureautique : l\'argent n\'est pas gaspillé', run({ budget: 4000, usage: 'office' }).builds[0].total < 1500);
check('budget trop bas : message clair', /200 €/.test(run({ budget: 100 }).inputError || ''));
const wifi = run({ budget: 1500, network: 'wifi' }).builds[0];
check('Wi-Fi demandé : carte mère Wi-Fi, ou alerte', /wi-?fi|\bax\b/i.test(wifi.parts.find(p => p.category === 'motherboard').product.name) || wifi.alerts.some(a => /Wi-Fi/.test(a)));

// 4 bis. Priorités : SSD TLC avec cache, certification vérifiée, carte graphique récente
const ssd = (name, capacityGo = 1000) => ssdLevel({ name, capacityGo });
check('SSD : 990 PRO avec cache, NM790 TLC sans cache, P310 en QLC, modèle inconnu non vérifié',
    ssd('Samsung 990 PRO 1 To NVMe') === 'top' && ssd('Lexar NM790 1 To NVMe') === 'tlc' && ssd('Crucial P310 1 To NVMe') === 'qlc' && ssd('Marque Inconnue X1 1 To NVMe') === '');
check('SSD : les noms proches ne sont pas confondus', ssd('Samsung 990 EVO 1 To NVMe') === '' && ssd('Samsung 990 EVO Plus 1 To NVMe') === 'tlc' && ssd('Kioxia Exceria PRO G2 1 To NVMe') === 'top'
    && ssd('SanDisk Optimus GX PRO 850X 1 To NVMe') === '' && ssd('Corsair MP700 NVMe') === '' && ssd('Kioxia Exceria Plus G3 1 To NVMe') === 'tlc');
check('alimentation : bon modèle, bonne puissance et bon niveau obligatoires', !!psuCertification({ name: 'DeepCool PN750D 750 W 80+ Gold', wattage: 750, efficiency: 'Gold' })
    && !psuCertification({ name: 'DeepCool PN750D 750 W 80+ Platinum', wattage: 750, efficiency: 'Platinum' }) && !psuCertification({ name: 'Cooler Master Elite 1200 W 80+ Gold', wattage: 1200, efficiency: 'Gold' })
    && !psuCertification({ name: 'be quiet! Pure Power 12 M 850 W 80+ Gold', wattage: 850, efficiency: 'Gold' }));
const verified = components.filter(p => (p.category === 'storage' && ssdMemory(p) && !/\bqlc\b/i.test(p.name)) || (p.category === 'psu' && psuCertification(p)));
check('chaque pièce vérifiée a sa page source', verified.length > 100 && verified.every(p => /^https:/.test((p.category === 'psu' ? psuCertification(p) : ssdMemory(p)).source)), `${verified.length} pièces`);
check('génération : RTX 5050 et RX 9060 XT récentes, RX 7600 et RTX 4060 anciennes', gpuIsRecent({ name: 'ASUS GeForce RTX 5050 Dual' }) && gpuIsRecent({ name: 'Radeon RX 9060 XT' }) && !gpuIsRecent({ name: 'Radeon RX 7600' }) && !gpuIsRecent({ name: 'GeForce RTX 4060' }));
const partOf = (build, category) => build.parts.find(p => p.category === category);
const low = run({ budget: 1000, resolution: '1080p' }).builds;
check('1 000 € en jeu : carte de nouvelle génération dans toutes les configs', low.every(b => !partOf(b, 'gpu') || gpuIsRecent(partOf(b, 'gpu').product)), partOf(low[0], 'gpu')?.product.name);
for (const budget of [1400, 1800, 2500]) {
    const b = run({ budget, resolution: budget > 2000 ? '4k' : '1440p' }).builds[0];
    const ssd = partOf(b, 'storage').product;
    // Les prix changent chaque jour : sans cache, le SSD doit être TLC, et aucun modèle avec cache ne doit rentrer dans le budget restant.
    const reste = budget - b.total;
    const cachePossible = alternativesFor(b, 'storage').some(o => ssdLevel(o.product) === 'top' && o.product.capacityGo >= ssd.capacityGo && o.delta <= reste);
    check(`${budget} € : SSD TLC vérifié, avec cache si le budget le permet, et alimentation vérifiée`, (ssdLevel(ssd) === 'top' || (ssdLevel(ssd) === 'tlc' && !cachePossible)) && !!psuCertification(partOf(b, 'psu').product), `${ssd.name} ; ${partOf(b, 'psu').product.name}`);
}

const niveaux = { 'Gigabyte A520M DS3H V2': 0, 'MSI PRO H610M E': 0, 'Gigabyte B840M Gaming Plus WIFI6E': 0, 'ASUS Prime B760M-K D4': 1, 'MSI PRO B650M-P': 1, 'ASRock B550M HDV': 1, 'Gigabyte B650': 1,
    'ASUS Prime B650M A II CSM': 1, 'ASRock B650M HDV M': 2, 'ASUS Prime B760M A WiFi': 2, 'MSI B550-A PRO': 2, 'ASUS TUF Gaming B550-Plus': 2, 'Gigabyte B850M Eagle WIFI6E': 2, 'Gigabyte X870M Aorus Elite WiFi7': 3 };
const niveauxFaux = Object.entries(niveaux).filter(([name, level]) => boardLevel({ name }) !== level).map(([name]) => `${name} : ${boardLevel({ name })}`);
check('carte mère : niveau reconnu d\'après la puce et la gamme', !niveauxFaux.length, niveauxFaux.join(', '));
for (const budget of [1200, 1400, 1800, 2500, 3500]) {
    const b = run({ budget, resolution: budget > 2000 ? '4k' : '1440p' }).builds[0];
    const board = partOf(b, 'motherboard').product;
    const mieux = alternativesFor(b, 'motherboard').some(o => boardLevel(o.product) >= 2 && b.total + o.delta <= budget);
    check(`${budget} € : pas de carte mère bas de gamme si une meilleure rentre dans le budget`, boardLevel(board) >= 2 || !mieux, board.name);
}

// 4 ter. Bon sens : RAM en kit, équilibre, boîtier, prix des petites pièces
const lien = (merchant, url) => ({ merchant, url });
check('RAM : le nombre de barrettes est lu dans le lien de la boutique, jamais deviné',
    ramSticks(lien('Alternate', 'https://www.alternate.fr/G-Skill/DIMM-1x-16-Go-DDR4-3200/html/product/1584019')) === 1
    && ramSticks(lien('Boutique', 'https://www.exemple.fr/vengeance-32go-2x16go-ddr5-6000')) === 2
    && !ramSticks(lien('Boutique', 'https://www.exemple.fr/vengeance-32go-ddr5-6000')));
check('SSD : Fanxiang S880 en TLC sans cache, S880E en QLC', ssd('Fanxiang S880 1 To NVMe') === 'tlc' && ssd('Fanxiang S880E 1 To NVMe') === 'qlc');
const controle = (runner, nom) => {
    const faux = [];
    for (const budget of [700, 1000, 1200, 1400, 1660, 2000, 2500, 3500]) {
        const usages = budget === 2000 ? ['gaming', 'streaming', 'creation'] : ['gaming'];
        for (const usage of usages) {
            const resolution = budget > 2300 ? '4k' : (budget < 1200 ? '1080p' : '1440p');
            for (const b of runner({ budget, usage, resolution }).builds || []) {
                const ici = `${budget} € ${usage} ${b.variantLabel}`;
                const ram = partOf(b, 'ram');
                const cpu = partOf(b, 'cpu').product;
                const gpu = partOf(b, 'gpu');
                const pcCase = partOf(b, 'case');
                if (!(ram.sticks >= 2) && !(ram.sticks === 1 && ram.product.type === 'DDR5' && b.alerts.some(a => /barrette/.test(a)))) faux.push(`${ici} : ${ram.product.name} (${ram.sticks || '?'} barrette)`);
                if (gpu && cpu.perfScore < cpuNeededFor(gpu.product, b.engine.meta) && !b.alerts.some(a => /Déséquilibre/.test(a))) faux.push(`${ici} : ${cpu.name} trop faible`);
                if (pcCase.color === 'white') faux.push(`${ici} : boîtier blanc non demandé`);
                if (budget <= 2000 && pcCase.price > 85) faux.push(`${ici} : boîtier à ${pcCase.price} €`);
                if (budget <= 2000 && partOf(b, 'psu').price > 100) faux.push(`${ici} : alimentation à ${partOf(b, 'psu').price} €`);
            }
        }
    }
    check(`${nom} : RAM en kit confirmé, processeur assez fort, pas de boîtier blanc, petites pièces à prix normal`, !faux.length, faux.slice(0, 5).join(' ; '));
};
controle(run, 'configs du jour');
// Mêmes contrôles si le catalogue ne connaît pas le nombre de barrettes : seul le lien de la boutique compte.
const sansNombre = { products: components.map(p => (p.category === 'ram' ? { ...p, modules: null } : p)), offersFor: data.offersFor };
controle(prefs => buildAssistantConfigs(sansNombre, { ...defaults, ...prefs }, dataNow), 'nombre de barrettes inconnu');
const blanc = run({ budget: 2000, aesthetic: ['white'] }).builds?.[0];
if (blanc) check('boîtier blanc respecté quand il est demandé', partOf(blanc, 'case').color === 'white' || blanc.alerts.length > 0, partOf(blanc, 'case').product.name);

// 4 quater. Taille du SSD choisie par la personne
check('taille de SSD : 500 et 512 Go ensemble, 960 Go avec 1 To, 256 Go refusé', storageSizeOf(500) === 512 && storageSizeOf(960) === 1000 && storageSizeOf(2048) === 2000 && !storageSizeOf(256) && !storageSizeOf(8000));
for (const [budget, storageGo] of [[1000, 512], [1200, 1000], [1200, 2000], [1500, 2000], [2500, 2000], [3500, 4000]]) {
    const { builds } = run({ budget, storageGo });
    const faux = builds.filter(b => storageSizeOf(partOf(b, 'storage').product.capacityGo) !== storageGo || (b.variantId !== 'plus' && !b.overBudget && b.total > budget + 0.01));
    check(`${budget} € : SSD de ${storageGo} Go respecté dans les ${builds.length} configs`, builds.length > 0 && !faux.length, partOf(builds[0], 'storage').product.name);
}
const tailles = storageSizes(mid);
const tailleFausse = tailles.filter(t => {
    const next = t.current ? mid : swapPart(mid, 'storage', t.id);
    return storageSizeOf(partOf(next, 'storage').product.capacityGo) !== t.size || next.total > mid.total + t.delta + 0.011;
});
check('changer la taille du SSD : bonne taille et prix annoncé', tailles.length >= 3 && !tailleFausse.length, tailles.map(t => `${t.size} : ${t.delta} €`).join(', '));
// Cas vu sur le site : le SSD de 512 Go habituel est en rupture, il ne reste que des modèles bien plus chers.
const sansPetits = { products: components.filter(p => !/nm620 512/i.test(p.name)), offersFor: data.offersFor };
for (const budget of [1200, 1500, 2500]) {
    const b = buildAssistantConfigs(sansPetits, { ...defaults, budget }, dataNow).builds[0];
    const liste = storageSizes(b);
    check(`${budget} € : un petit SSD n'est jamais proposé plus cher qu'un grand`, liste.every((t, i) => t.current || !liste.slice(i + 1).some(g => g.delta <= t.delta)), liste.map(t => `${t.size} : ${t.delta} €`).join(', '));
}
const apercu = run({ budget: 1400, preview: true });
check('aperçu : une seule config, la même que la recommandée', apercu.builds.length === 1 && apercu.builds[0].total === mid.total);
const rare = buildAssistantConfigs({ products: components.filter(p => p.category !== 'storage' || p.capacityGo < 3000), offersFor: data.offersFor }, { ...defaults, budget: 3000, storageGo: 4000 }, dataNow).builds[0];
check('taille introuvable : autre taille, et c\'est dit', !!rare && rare.alerts.some(a => /Aucun SSD de 4 To/.test(a)));

// 4 quinquies. Prix récents d'abord
const vieux = b => b.parts.filter(p => p.ageH > 24).length;
for (const budget of [1200, 1500, 2000, 2500]) {
    const b = run({ budget }).builds[0];
    const recent = run({ budget, priceAge: 'fresh' }).builds?.[0];
    const possible = recent && !recent.overBudget && !recent.autoNoGpu && recent.power >= b.power * 0.8;
    check(`${budget} € : offres de moins de 24 h quand une config complète est possible avec elles`, !possible || vieux(b) === 0, `${vieux(b)} offre(s) ancienne(s)`);
}
const recente = { ...directOffer, price: 105, updatedAt: new Date(now - 2 * 36e5).toISOString() };
const ancienne = { ...directOffer, merchant: 'Boutique B', price: 100, updatedAt: days(3) };
check('même pièce : l\'offre récente passe devant une offre de 3 jours un peu moins chère', budgetUsableOffers([ancienne, recente], now, opts)[0].o === recente);
check('même pièce : l\'offre ancienne reste devant si elle est nettement moins chère', budgetUsableOffers([{ ...ancienne, price: 80 }, recente], now, opts)[0].o.price === 80);

// 5. Changer une pièce
let swaps = 0;
const swapBad = [];
for (const part of mid.parts) {
    for (const option of alternativesFor(mid, part.category)) {
        const next = swapPart(mid, part.category, option.id);
        swaps++;
        if (next.parts.find(p => p.category === part.category).product.id !== option.id) swapBad.push(`${option.id} non appliqué`);
        swapBad.push(...problems(next, defaults));
        if (next.total > mid.total + option.delta + 0.011) swapBad.push(`${option.id} : total plus haut qu'annoncé`);
    }
}
check(`${swaps} remplacements essayés : compatibles et au prix annoncé`, swaps >= 10 && !swapBad.length, swapBad.slice(0, 4).join(' ; '));

// 6. Branchement avec la page
__setBudgetTestData(components, offers);
const page = buildBudgetConfigs({ ...defaults, budget: 1400 });
check('la page du configurateur utilise le même moteur', !!(page.builds || page.message));

console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'} — ${failures} échec(s)`);
process.exit(failures ? 1 : 0);
