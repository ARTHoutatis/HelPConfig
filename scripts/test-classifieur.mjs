// Tests du classifieur par famille, sur de vraies fiches (TopAchat et Cybertek, lues le 23/12/2026).
// Usage : bun scripts/test-classifieur.mjs
import { classerFiche, lireProprietes, trouverMemeModele, categorieDepuisFil, slugFamilles } from './classifieur.mjs';
import { MODELES_CONNUS, AIO_TDP } from './update-prices.mjs';

let fails = 0;
function check(label, cond, detail) {
    if (cond) return;
    fails++;
    console.log(`ÉCHEC : ${label}${detail === undefined ? '' : ' — ' + JSON.stringify(detail)}`);
}
const lire = (categorie, fiche) => classerFiche(categorie, { connus: MODELES_CONNUS, aioTdp: AIO_TDP, ...fiche });

// [catégorie, sous-type, titre, marque, description, nom attendu (null = pas un composant du catalogue)]
const FICHES = [
    ['psu', null, 'Asus ROG Loki SFX-L - 750W', 'ASUS', 'Alimentation pour mini-PC et media-centers (SFX-L) - Certifiée 80+ Platinum - Modulaire - Semi-passive - ATX 3.0', 'ASUS ROG Loki SFX-L 750 W 80+ Platinum'],
    ['psu', null, 'Seasonic Focus SGX-750 - 750 W', 'SEASONIC', 'Alimentation pour mini-PC et media-centers - Certifiée 80+ Gold - Modulaire - Semi-passive', 'Seasonic Focus SGX-750 750 W 80+ Gold'],
    ['psu', null, 'Seasonic G12 GM (2024) - 850W', 'SEASONIC', 'Alimentation PC Certifiée 80+ Gold - Semi-modulaire', 'Seasonic G12 GM 850 W 80+ Gold'],
    ['psu', null, 'Textorm TX650+ - 650W', 'TEXTORM', 'Alimentation PC Certifiée 80+ Bronze', 'Textorm TX650 650 W 80+ Bronze'],
    ['psu', null, 'MSI MPG A850GS PCIE5 - 850W', 'MSI', 'Alimentation PC Certifiée 80+ Gold - Modulaire - ATX 3.0', 'MSI MPG A850GS 850 W 80+ Gold'],
    ['psu', null, 'Thermalright TGFX-750 - 750 W', 'THERMALRIGHT', 'Alimentation pour mini-PC et media-centers (SFX) - Certifiée 80+ Gold - Modulaire - ATX 3.0', 'Thermalright TGFX-750 750 W 80+ Gold'],
    ['psu', null, 'MSI MAG A750GLS PCIE5 - 750W', 'MSI', 'Alimentation PC Certifiée 80+ Gold - Modulaire - ATX 3.1', 'MSI MAG A750GLS 750 W 80+ Gold'],
    ['psu', null, 'Seasonic Core GC - 850W', 'SEASONIC', 'Alimentation PC Certifiée 80+ Gold - ATX 3.1', 'Seasonic Core GC 850 W 80+ Gold'],
    ['psu', null, 'Lian Li SP850 V2 Noir - 850W', 'LIAN LI', 'Alimentation pour mini-PC et media-centers - Certifiée 80+ Gold - Modulaire - Semi-passive - ATX 3.1', 'Lian Li SP850 V2 850 W 80+ Gold'],
    ['psu', null, 'Cooler Master MWE Gold 850 V3 ATX 3.1 Non-Modular - 850W', 'COOLER MASTER', 'Alimentation PC Certifiée 80+ Gold - ATX 3.1', 'Cooler Master MWE V3 850 W 80+ Gold'],
    ['psu', null, 'Thermalright ABFX-500 Blanc - 500W', 'THERMALRIGHT', 'Alimentation pour mini-PC et media-centers (SFX) - Certifiée 80+ Bronze - Semi-passive - ATX 3.0', 'Thermalright ABFX-500 500 W 80+ Bronze'],
    ['psu', null, 'Cooler Master Elite Gold 750 - 750W', 'COOLER MASTER', 'Alimentation PC Certifiée 80+ Gold - Modulaire - ATX 3.1', 'Cooler Master Elite 750 W 80+ Gold'],
    ['psu', null, 'Lian Li Edge Platinum V2 Noir - 1000W (+ Edge Hub V2)', 'LIAN LI', 'Alimentation PC Certifiée 80+ Platinum / Cybenetics Platinum - Modulaire - Semi-passive - ATX 3.1', 'Lian Li Edge V2 1000 W 80+ Platinum'],
    ['psu', null, 'Thermaltake Dockpower FI Blanc - 850W', 'THERMALTAKE', 'Alimentation PC Certifiée 80+ Gold - Modulaire - ATX 3.1', 'Thermaltake Dockpower FI 850 W 80+ Gold'],
    ['case', null, 'Corsair iCUE 5000T RGB - Noir', 'CORSAIR', 'Boitier PC Moyen Tour - E-ATX / ATX / mATX / Mini-ITX - USB 3.1 Type C - Avec fenêtre', 'Corsair iCUE 5000T RGB Noir'],
    ['case', null, 'NZXT H6 Flow RGB - Noir', 'NZXT', 'Boitier PC Moyen Tour - ATX / mATX / Mini-ITX - USB 3.1 Type C - Aquarium', 'NZXT H6 Flow RGB Noir'],
    ['case', null, 'Xigmatek Endorphin WD - Blanc', 'XIGMATEK', 'Boitier PC Moyen Tour - E-ATX / ATX / mATX / Mini-ITX - USB 3.0 - Avec fenêtre', 'Xigmatek Endorphin WD Blanc'],
    ['case', null, 'Xigmatek Cubi M - Noir', 'XIGMATEK', 'Boitier PC Mini Tour - mATX / Mini-ITX - USB 3.0 - Aquarium', 'Xigmatek Cubi M Noir'],
    ['case', null, 'Xigmatek Meta - Blanc', 'XIGMATEK', 'Boitier PC Moyen Tour - E-ATX / ATX / mATX / Mini-ITX - USB 3.1 Type C - Aquarium - Compatible Asus BTF / MSI Project Zero / Gigabyte Stealth', 'Xigmatek Meta Blanc'],
    ['case', null, 'Darkflash DK351 - Blanc', 'DARKFLASH', 'Boitier PC Moyen Tour - ATX / mATX / Mini-ITX - USB 3.0 - Avec fenêtre', 'DarkFlash DK351 Blanc'],
    ['case', null, 'Lian Li O11D Mini V2 - Blanc', 'LIAN LI', 'Boitier PC Moyen Tour - ATX / mATX / Mini-ITX - USB 3.1 Type C - Aquarium - Sans ventilateurs', 'Lian Li O11 Dynamic Mini V2 Blanc'],
    ['case', null, 'Corsair Frame 5000D RS ARGB - Blanc', 'CORSAIR', 'Boitier PC Moyen Tour - E-ATX / ATX / mATX / Mini-ITX - USB 3.2 Type C - Avec fenêtre', 'Corsair Frame 5000D RS ARGB Blanc'],
    ['case', null, 'Jonsbo D200 - Blanc', 'JONSBO', 'Boitier PC Mini Tour - mATX / Mini-ITX - USB 3.2 Type C - Aquarium - Sans ventilateurs', 'Jonsbo D200 Blanc'],
    ['case', null, 'Jonsbo T9 Riser 5.0 - Noir', 'JONSBO', 'Boitier PC Mini Tour - Mini-ITX - USB 3.1 Type C - Sans ventilateurs - Riser PCI-Express inclus', 'Jonsbo T9 Riser 5.0 Noir'],
    ['case', null, 'Bitfenix Ceto Premium Edition - Blanc', 'BITFENIX', 'Boitier PC Moyen Tour - ATX / mATX / Mini-ITX - USB 3.0 Type C - Aquarium', 'BitFenix Ceto Premium Blanc'],
    ['case', null, 'Corsair 2800X RS-R ARGB - Blanc', 'CORSAIR', 'Boitier PC Mini Tour - mATX / Mini-ITX - USB 3.1 Type C - Avec fenêtres', 'Corsair 2800X RS-R ARGB Blanc'],
    ['case', null, 'Silverstone SUGO SG13B-Q - Noir', 'SILVERSTONE', 'Boitier PC Mini Tour - Mini-ITX / Mini-DTX - USB 3.0 - Sans ventilateurs', 'SilverStone SUGO SG13B-Q Noir'],
    ['case', null, 'Thermaltake Capo X - Blanc', 'THERMALTAKE', 'Boitier PC Grand Tour - 2x mATX / Mini-ITX - USB 3.1 Type C - Aquarium', 'Thermaltake Capo X Blanc'],
    ['cooling', 'aio', 'ASUS ROG Ryujin III 240 ARGB - Blanc', 'ASUS', 'Watercooling AIO 240 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'ASUS ROG Ryujin III ARGB Blanc 240 mm'],
    ['cooling', 'aio', 'MSI MAG Coreliquid I360 - Noir', 'MSI', 'Watercooling AIO 360 mm - PWM - Socket AMD AM5 / AM4 et Intel 1700 / 1200 / 115x', 'MSI MAG Coreliquid I360 Noir 360 mm'],
    ['cooling', 'aio', 'MSI MAG CORELIQUID A13 240 - Noir', 'MSI', 'Watercooling AIO 240 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700', 'MSI MAG Coreliquid A13 Noir 240 mm'],
    ['cooling', 'aio', 'Corsair Nautilus 360 RS - Noir', 'CORSAIR', 'Watercooling AIO 360 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700', 'Corsair Nautilus RS Noir 360 mm'],
    ['cooling', 'aio', 'Corsair Titan 240 RX LCD - Noir', 'CORSAIR', 'Watercooling AIO 240 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 - Écosystème iCue Link', 'Corsair Titan RX LCD Noir 240 mm'],
    ['cooling', 'aio', 'Arctic Liquid Freezer III Pro 280 A-RGB - Noir', 'ARCTIC', 'Watercooling AIO 280 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700', 'Arctic Liquid Freezer III Pro ARGB Noir 280 mm'],
    ['cooling', 'aio', 'NZXT Kraken Elite 240 RGB - Noir', 'NZXT', 'Watercooling AIO 240 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'NZXT Kraken Elite RGB Noir 240 mm'],
    ['cooling', 'aio', 'be quiet! Pure Loop 3 LX 240', 'BE QUIET!', 'Watercooling AIO 240 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'be quiet! Pure Loop 3 LX 240 mm'],
    ['cooling', 'aio', 'Xigmatek Connect Ultra 360 - Noir', 'XIGMATEK', 'Watercooling AIO 360 mm - PWM - Socket AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x / 20xx', 'Xigmatek Connect Ultra Noir 360 mm'],
    ['cooling', 'aio', 'Thermaltake MAGCurve 360 Ultra - Noir', 'THERMALTAKE', 'Watercooling AIO 360 mm - PWM - Socket AM5 / AM4 / FMx et Intel 1954 / 1851 / 1700 / 1366 / 1200 / 115x / 20xx', 'Thermaltake MAGCurve Ultra Noir 360 mm'],
    ['cooling', 'aio', 'Phanteks Glacier One 360M25 G2 LCD - Blanc', 'PHANTEKS', 'Watercooling AIO 360 mm - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 115x - Ecran LCD', 'Phanteks Glacier One 360M25 G2 LCD Blanc 360 mm'],
    ['cooling', 'aio', 'ASUS ROG Strix SLC IV 360 ARGB LCD - Blanc', 'ASUS', 'Watercooling AIO 360 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700', 'ASUS ROG Strix SLC IV LCD ARGB Blanc 360 mm'],
    ['cooling', 'aio', 'Cooler Master MasterLiquid 240 ATMOS Stealth', 'COOLER MASTER', 'Watercooling AIO 240 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'Cooler Master MasterLiquid Atmos Stealth 240 mm'],
    ['cooling', 'aio', 'Cooler Master MasterLiquid Core LCD 6" 240 - Blanc', 'COOLER MASTER', 'Watercooling AIO 240 mm - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'Cooler Master MasterLiquid Core LCD 6 Blanc 240 mm'],
    ['cooling', 'air', 'Noctua NH-D9L', 'NOCTUA', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 / AM3(+) / AM2(+) / FMx et Intel 1954 / 1851 / 1700 / 1200 / 115x / 20xx', 'Noctua NH-D9L'],
    ['cooling', 'air', 'Noctua NH-L9I-17XX', 'NOCTUA', 'Ventirad Top flow - PWM - Socket Intel 1954 / 1851 / 1700', 'Noctua NH-L9I-17XX'],
    ['cooling', 'air', 'Thermalright Peerless Assassin 120 SE ARGB - Blanc', 'THERMALRIGHT', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 et Intel 1700 / 1200 / 115x', 'Thermalright Peerless Assassin 120 SE ARGB Blanc'],
    ['cooling', 'air', 'NH-D9L chromax.black', 'NOCTUA', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'Noctua NH-D9L Noir'],
    ['cooling', 'air', 'Thermalright Frost Commander 140 - Gris', 'THERMALRIGHT', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x / 20xx', 'Thermalright Frost Commander 140 Gris'],
    ['cooling', 'air', 'Thermalright Assassin Spirit 120 Vision ARGB - Noir', 'THERMALRIGHT', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'Thermalright Assassin Spirit 120 Vision ARGB Noir'],
    ['cooling', 'air', 'Cooler Master Hyper 612 Apex', 'COOLER MASTER', 'Ventirad Tour - PWM - AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'Cooler Master Hyper 612 Apex'],
    ['cooling', 'air', 'Xigmatek AK6 Dual Digital - Blanc', 'XIGMATEK', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 et Intel 1700 / 1200 / 115x', 'Xigmatek AK6 Dual Digital Blanc'],
    ['cooling', 'air', 'Thermalright Royal Pretor 130 Ultra - Noir', 'THERMALRIGHT', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700 / 1200 / 115x', 'Thermalright Royal Pretor 130 Ultra Noir'],
    ['cooling', 'air', 'Arctic Freezer 36-S ARGB - Noir', 'ARCTIC', 'Ventirad Tour - PWM - Socket AMD AM5 / AM4 et Intel 1954 / 1851 / 1700', 'Arctic Freezer 36-S ARGB Noir'],
    ['cooling', 'air', 'Cooler Master V8 Ace 3DHP AMD - Noir', 'COOLER MASTER', 'Ventirad Tour - PWM - AMD AM5 / AM4', 'Cooler Master V8 Ace 3DHP AMD Noir'],
    ['cooling', 'air', 'Arctic Freezer 61 - Noir', 'ARCTIC', 'Ventirad Tour - PWM - Socket AMD AM5 et Intel 1954 / 1851 / 1700', 'Arctic Freezer 61 Noir'],
    ['cooling', null, 'Corsair Hydro X Series XL5 Liquide Performant 1L - Rouge', 'CORSAIR', 'Liquide de refroidissement pour watercooling custom', null],
    ['cooling', null, 'Noctua NM-AM5/4-MP83 chromax.black', 'NOCTUA', 'Kit de fixation pour ventirad  Noctua - AM4/AM5', null],
    ['cooling', null, 'Fox Spirit Lightflow ARGB Hub', 'FOX SPIRIT', 'Hub pour ventilateurs PWM 4 broches et ARGB 3 broches - 8 ports', null],
    ['cooling', null, 'Noctua NL-ACF1', 'NOCTUA', 'Ventilateur pour watercooling Noctua - PWM - 0 à 2200 RPM - 17.7 dB', null],
    ['cooling', 'fan', 'Noctua NF-A14 PWM chromax.black.swap', 'NOCTUA', 'Ventilateur boîtier 140 mm - 300 à 1200 RPM', null],
    ['cooling', 'fan', 'be quiet! Pure Wings 3 140 mm PWM High Speed - Noir', 'BE QUIET!', 'Ventilateur boîtier 140 mm - 1800 RPM', null],
    ['cooling', 'fan', 'Phanteks M25G2-140 - Noir', 'PHANTEKS', 'Ventilateur boîtier 140 mm - PWM', null],
    ['cooling', 'fan', 'Corsair RS120-R ARGB - Noir (Pack de 3)', 'CORSAIR', 'Ventilateur boîtier 120 mm - PWM', null],
    ['cooling', 'fan', 'NZXT F420 RGB Core - Blanc', 'NZXT', 'Ventilateur cadre (3 x 140 mm) - PWM', null],
    ['cooling', 'fan', 'Lian Li Uni Fan SL Flex 120 - Blanc', 'LIAN LI', 'Ventilateur boîtier 120 mm - PWM', null]
];
for (const [categorie, sousType, title, brand, description, attendu] of FICHES) {
    const r = lire(categorie, { title, brand, description, sousType });
    check(`${title}`, (r.item ? r.item.name : null) === attendu, r);
    if (!attendu) check(`écarté pour de bon : ${title}`, r.final === true, r);
}

// Fiche technique Cybertek : les dimensions viennent de la boutique.
const props = paires => lireProprietes({ additionalProperty: paires.map(([name, value]) => ({ '@type': 'PropertyValue', name, value })) });
const sockets = ['AMD AM4', 'AMD AM5', 'INTEL LGA1200', 'INTEL LGA1700', 'INTEL LGA1851'].map(s => ['Socket', s]);
const d15 = lire('cooling', { title: 'Noctua NH-D15 G2 - 140mm', sousType: 'air', props: props([...sockets, ['Couleur', 'Beige'], ['Hauteur ventilateur CPU', '168 mm']]) }).item;
check('NH-D15 G2 reconnu', d15 && d15.name === 'Noctua NH-D15 G2' && d15.heightMm === 168 && d15.sockets.includes('AM5'), d15);
check('puissance non inventée', d15 && d15.tdpRating === undefined && d15.specsPartial === true, d15);
const base501 = lire('case', { title: 'be quiet! PURE BASE 501 Noir - MT/Sans Alim/ATX', props: props([['Format Carte-mère', 'ATX'], ['Format Carte-mère', 'Mini-ITX'], ['Format alimentation PC', 'ATX'], ['Hauteur ventilateur CPU', '190 mm'], ['Longueur GPU', '369 mm']]) }).item;
check('Pure Base 501 reconnu', base501 && base501.name === 'be quiet! Pure Base 501 Noir' && base501.maxGpuLength === 369 && base501.maxCoolerHeight === 190, base501);
check('radiateur max non inventé', base501 && base501.maxRadiator === undefined && base501.specsPartial === true, base501);
const pz2 = lire('psu', { title: 'be quiet! ATX 750W - 80+ Platinum - Power Zone 2 Noir' }).item;
check('modèle écrit après le rendement', pz2 && pz2.name === 'be quiet! Power Zone 2 750 W 80+ Platinum', pz2);
const spartacus = lire('cooling', { title: 'Deepcool Spartacus 360 - 360mm - Noir', sousType: 'aio', props: props([...sockets, ['Format Radiateur', '360mm']]) }).item;
check('Spartacus 360 reconnu', spartacus && spartacus.name === 'DeepCool Spartacus Noir 360 mm' && spartacus.radiatorMm === 360, spartacus);
const ak400 = lire('cooling', { title: 'DeepCool AK400 - Noir', sousType: 'air', props: props(sockets) }).item;
check('valeurs fabricant déjà connues reprises', ak400 && ak400.heightMm === 155 && ak400.tdpRating === 200 && !ak400.specsPartial, ak400);

// Corsair RM850x : le titre ne donne pas le rendement.
check('RM850x sans rendement : gardé en révision', lire('psu', { title: 'Corsair RM850x' }).reason === 'rendement 80+ absent' && !lire('psu', { title: 'Corsair RM850x' }).final);
const rm = { id: 'a', category: 'psu', name: 'Corsair RM850X 850 W 80+ Gold', wattage: 850, efficiency: 'Gold' };
check('RM850x : rendement repris du même modèle au catalogue', lire('psu', { title: 'Corsair RM850x', catalog: [rm] }).item?.efficiency === 'Gold');
check('RM850x : deux rendements possibles = on ne choisit pas', lire('psu', { title: 'Corsair RM850x', catalog: [rm, { ...rm, id: 'b', efficiency: 'Platinum' }] }).item === null);
check('Cybenetics seul n\'est pas 80+', lire('psu', { title: 'Marque X 850W Cybenetics Gold', brand: 'Marque X' }).item === null);

// Produits à écarter
check('lot boîtier + alimentation', lire('case', { title: 'Corsair 3200D RS Noir RM850x', description: 'ATX' }).reason === 'lot de plusieurs produits');
check('occasion', lire('psu', { title: 'Corsair RM850e 850W 80+ Gold reconditionné' }).reason === 'produit non neuf');
check('sockets absents : rien d\'inventé', lire('cooling', { title: 'Noctua NH-U14S TR5-SP6', sousType: 'air' }).reason === 'sockets absents');

// Rapprochement strict
const aio = (name, radiatorMm) => ({ id: name, category: 'cooling', name, coolerType: 'aio', radiatorMm });
const a13 = aio('MSI MAG Coreliquid A13 Noir 360 mm', 360);
const trouve = (liste, item) => trouverMemeModele(liste, item)?.name || null;
check('même modèle, ordre et casse différents', trouve([a13], aio('MSI MAG CORELIQUID A13 360 Noir', 360)) === a13.name);
check('A15 différent de A13', trouve([a13], aio('MSI MAG Coreliquid A15 Noir 360 mm', 360)) === null);
check('autre couleur = autre fiche', trouve([a13], aio('MSI MAG Coreliquid A13 Blanc 360 mm', 360)) === null);
check('RGB différent de sans RGB', trouve([a13], aio('MSI MAG Coreliquid A13 ARGB Noir 360 mm', 360)) === null);
const air = name => ({ id: name, category: 'cooling', name, coolerType: 'air' });
check('fiche sans couleur acceptée', trouve([air('DeepCool AK400')], air('DeepCool AK400 Blanc')) === 'DeepCool AK400');
check('Dark Rock Pro 5 différent de Dark Rock 5', trouve([air('be quiet! Dark Rock 5')], air('be quiet! Dark Rock Pro 5')) === null);
check('NH-D15 G2 différent de NH-D15', trouve([air('Noctua NH-D15')], air('Noctua NH-D15 G2')) === null);

// Fil d'Ariane
const fil = nom => categorieDepuisFil(['Accueil', nom, 'Produit']);
check('Ventilateur CPU = ventirad', fil('Ventilateur CPU')?.categorie === 'cooling' && fil('Ventilateur CPU')?.sousType === 'air', fil('Ventilateur CPU'));
check('Ventilateur boîtier = ventilateur', fil('Ventilateur boîtier')?.sousType === 'fan', fil('Ventilateur boîtier'));
check('Watercooling = aio', fil('Watercooling')?.sousType === 'aio');
for (const [nom, cat] of [['Boîtier PC', 'case'], ['Alimentation', 'psu'], ['Processeur', 'cpu'], ['Carte graphique', 'gpu'], ['Mémoire PC', 'ram'], ['Carte mère', 'motherboard']]) check(`fil ${nom}`, fil(nom)?.categorie === cat, fil(nom));
for (const nom of ['Accessoire boîtier', 'Accessoire alimentation', 'Boîtier externe', 'Accessoires watercooling']) check(`fil ignoré : ${nom}`, fil(nom) === null, fil(nom));

// Adresses du sitemap Cybertek
for (const s of ['be-quiet-atx-750w-150842', 'corsair-atx-1000w-rm1000x-80-gold-f-mod-146795', 'deepcool-atx-3-1-850w-162840', 'noctua-nh-d15-g2-146587', 'deepcool-ak620-digital-138147',
    'be-quiet-pure-base-501-noir-149121', 'nzxt-h9-flow-blanc-158015', 'corsair-frame-4000d-rs-argb-noir-148574', 'arctic-liquid-freezer-iii-pro-360-155163', 'msi-mag-coreliquid-a13-360-148589',
    'lian-li-o11-vision-noir-148653', 'thermalright-aqua-elite-360-v3-blanc-argb-148415', 'corsair-nautilus-360-149571', 'msi-mag-forge-m100r-white-149936']) check(`adresse gardée : ${s}`, slugFamilles(s));
for (const s of ['noctua-nf-a14-pwm-chromax-black-swap-112365', 'be-quiet-light-wings-lx-147816', 'corsair-icue-link-qx140-139792', 'corsair-frame-5000d-rs-noir-rm1000e-noir-170456', 'asus-tuf-gaming-vg27wq3b-150156',
    'cable-alimentation-220v-951', 'razer-kraken-v3-x-137257', 'corsair-katar-elite-136212', 'thermalright-tl-c12c-s-x3-pack-de-3x120mm-151652', 'port-alimentation-secteur-gan-65w-usb-c-165669', 'be-quiet-dark-mount-silent-linear-153273',
    'amd-ryzen-7-7800x3d-mag-coreliquid-a13-360-noir-169311']) check(`adresse écartée : ${s}`, !slugFamilles(s));

console.log(fails === 0 ? 'test-classifieur : OK (0 échec)' : `test-classifieur : ${fails} échec(s)`);
process.exitCode = fails === 0 ? 0 : 1;
