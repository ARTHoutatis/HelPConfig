/**
 * Test des variantes AliExpress (sans réseau, dossier temporaire).
 * Lancement : bun scripts/test-variantes.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireLibelleRam, lireLibelleSsd, lirePrix, lireLienAnnonce, lireTexteCopie, nomCourt, nettoyerAnnonce, construireVariantes } from '../src/pages/variantes-logic.js';
import { enregistrer } from './variantes-aliexpress.mjs';
import { budgetOfferEligible } from '../src/pages/assistant-logic.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
function check(label, ok, detail = '') {
    if (!ok) failures++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail && !ok ? ' — ' + detail : ''}`);
}
const egal = (label, recu, attendu) => check(label, JSON.stringify(recu) === JSON.stringify(attendu), `reçu ${JSON.stringify(recu)}`);
const ram = (label, titre) => { const v = lireLibelleRam(label, titre); return [v.capaciteGo, v.barrettes, v.frequence]; };

// Libellés : les cinq de l'annonce Netac, puis d'autres écritures.
egal('3200MHz 8GB', ram('3200MHz 8GB'), [8, 1, 3200]);
egal('3200MHz 16GB', ram('3200MHz 16GB'), [16, 1, 3200]);
egal('3200MHz 8GBx2', ram('3200MHz 8GBx2'), [16, 2, 3200]);
egal('3200MHz 16GBx2', ram('3200MHz 16GBx2'), [32, 2, 3200]);
egal('3600MHz 8GBx2', ram('3600MHz 8GBx2'), [16, 2, 3600]);
egal('2x16GB 3600', ram('2x16GB 3600'), [32, 2, 3600]);
egal('32GB(16GBx2) DDR4 3200', ram('32GB(16GBx2) DDR4 3200'), [32, 2, 3200]);
egal('8G*2 3200MHz', ram('8G*2 3200MHz'), [16, 2, 3200]);
egal('fréquence prise dans le titre si elle est seule', ram('16GB', 'RAM DDR4 3200MHz'), [16, 1, 3200]);
egal('fréquence non devinée si le titre en cite deux', ram('16GB', 'RAM DDR4 3200MHz 3600MHz'), [16, 1, null]);
egal('« 16GB 2pcs » reste à compléter', ram('16GB 2pcs 3200MHz'), [null, null, 3200]);
egal('« kit 32GB » reste à compléter', ram('Kit 32GB 3200MHz'), [null, null, 3200]);
egal('total faux refusé', ram('64GB (16GBx2) 3200'), [null, null, 3200]);
egal('SSD 1 To, 512 Go, 2048GB', ['1TB', '512GB', '2048GB', '1TB 2TB'].map(l => lireLibelleSsd(l).capaciteGo), [1000, 512, 2000, null]);
egal('prix', ['107,99€', '€ 107.99', '1 249,00 €', '-4,00€ sur 35,00€', '107,99', '4.9'].map(lirePrix), [107.99, 107.99, 1249, null, null, null]);
egal('lien nettoyé', lireLienAnnonce('https://fr.aliexpress.com/item/1005012345678901.html?spm=a2g&pdp_ext=1'), { id: '1005012345678901', url: 'https://fr.aliexpress.com/item/1005012345678901.html' });
egal('faux liens refusés', ['https://a.aliexpress.com/_abc', 'https://aliexpress.com.pirate.fr/item/1005012345678901.html', 'https://www.ldlc.com/fiche/1.html'].map(lireLienAnnonce), [null, null, null]);

egal('8+8GB', ram('DDR4 3200MHz 8+8GB'), [16, 2, 3200]);
egal('16GB(8GB+8GB)', ram('16GB(8GB+8GB) 3200'), [16, 2, 3200]);
egal('2pcs x 8GB', ram('2pcs x 8GB 3200MHz'), [16, 2, 3200]);
egal('8+16GB non deviné', ram('8GB+16GB 3200'), [null, null, 3200]);

// Texte copié : même contenu que la page montrée par ARTH.
const TITRE = 'Mémoire RAM DDR4 Netac 8G 16G DDR4 3200MHz 3600MHz 8GX2 16GX2 Shadow III UDIMM DDR4 1.35V XMP2.0 avec dissipateur thermique en métal pour ordinateur de bureau';
const page = (choisie, prix) => ['Accueil', TITRE, '4.9', '625 Avis', '+ 4 000 vendus', prix, 'Vente en gros', '10+ pièces, extra -1%', 'Le prix inclut la TVA | Les droits de douane sont calculés lors du paiement',
    'Profitez d\'une réduction allant jusqu\'à 33 € lors du paiement avec Klarna', '-4,00€ sur 35,00€', `Capacité mémoire: ${choisie}`,
    '3200MHz 8GB', '3200MHz 16GB', '3200MHz 8GBx2', '3200MHz 16GBx2', '3600MHz 8GBx2', 'Livraison', 'Quantité', 'Acheter maintenant',
    'Vous aimerez aussi', 'Kingston Fury 32GB', '89,99€'].join('\n');
const lu = lireTexteCopie(page('3200MHz 8GBx2', '107,99€'));
egal('cinq variantes lues, pas les produits voisins', lu.libelles, ['3200MHz 8GB', '3200MHz 16GB', '3200MHz 8GBx2', '3200MHz 16GBx2', '3600MHz 8GBx2']);
egal('prix donné à la variante choisie seulement', [lu.choisie, lu.prix, lu.categorie], ['3200MHz 8GBx2', 107.99, 'ram']);
egal('nom court', nomCourt(TITRE), 'Netac Shadow III');
const sansChoix = lireTexteCopie(page('3200MHz 8GBx2', '107,99€').replace(/^Capacité.*\n/m, ''));
check('sans variante choisie, aucun prix attribué', sansChoix.prix === null && sansChoix.libelles.length >= 5, JSON.stringify(sansChoix));
check('texte sans rapport : aucune variante', lireTexteCopie('Bonjour\nIl fait beau').libelles.length === 0);

// Vraie forme d'une page : « Garantie » dans le titre, avis traduits plus bas, prix barré.
const vraie = lireTexteCopie(['AliExpress', 'Mémoire RAM Netac Shadow III DDR4 8G 16G 8Gx2 DDR4 3200MHz 3600MHz avec dissipateur Garantie à vie pour ordinateur PC', '8 Avis', '61,29€ 122,58€ -50%',
    'Capacité mémoire: DDR4 3200MHz 8GBx2', 'DDR4 3200MHz 8GB', 'DDR4 3200MHz 8GBx2', 'DDR4 3600MHz 8GX2', 'Avis des acheteurs (8)', 'Ships From:China Mainland Memory Capacity:DDR4 3200MHz 16GBx2', '12 Go x 2'].join('\n'));
egal('vraie page : variantes, choix et prix', [vraie.libelles, vraie.choisie, vraie.prix], [['DDR4 3200MHz 8GB', 'DDR4 3200MHz 8GBx2', 'DDR4 3600MHz 8GX2'], 'DDR4 3200MHz 8GBx2', 61.29]);
const deux2 = lireTexteCopie(['Mémoire JUHOR RAM DDR4 8GB 16GB 32GB 3200MHz 3600MHz pour ordinateur de bureau', '50,00€', 'Fréquence: 3600MHz', '3200MHz', '3600MHz', 'Capacité: 16GB', '8GB', '16GB', 'Expédié de: CHINE'].join('\n'));
egal('deux choix sur la page : fréquence choisie ajoutée', [deux2.libelles, deux2.choisie, deux2.prix], [['8GB 3600MHz', '16GB 3600MHz'], '16GB 3600MHz', 50]);

// Fichier livré : chaque annonce est valable.
const livre = JSON.parse(fs.readFileSync(path.join(root, 'public/data/variantes-aliexpress.json'), 'utf8'));
for (const a of livre.annonces) check(`annonce « ${a.nom} » valable`, !nettoyerAnnonce(a).erreur, nettoyerAnnonce(a).erreur);
const ids = new Set(JSON.parse(fs.readFileSync(path.join(root, 'public/data/components.json'), 'utf8')).components.map(c => c.id));
const pieces = construireVariantes(livre).products;
check('identifiants uniques et absents du catalogue', new Set(pieces.map(p => p.id)).size === pieces.length && !pieces.some(p => ids.has(p.id)));

// Pièces et offres.
const NOW = Date.parse('2026-12-23T20:00:00Z');
const annonce = {
    nom: 'Netac Shadow III', titre: TITRE, url: '', categorie: 'ram', type: 'DDR4', format: 'DIMM',
    variantes: lu.libelles.map(libelle => ({ libelle, ...lireLibelleRam(libelle, TITRE), ...(libelle === lu.choisie ? { prix: lu.prix, prixLe: '2026-12-23T19:25:13Z' } : {}) }))
};
const monter = a => construireVariantes({ annonces: [{ id: 'netac-shadow-iii', ...a }] });
const sansLien = monter(annonce);
egal('un choix par variante', sansLien.products.map(p => p.name), ['Netac Shadow III 8 Go (1×8) DDR4 3200', 'Netac Shadow III 16 Go (1×16) DDR4 3200', 'Netac Shadow III 16 Go (2×8) DDR4 3200', 'Netac Shadow III 32 Go (2×16) DDR4 3200', 'Netac Shadow III 16 Go (2×8) DDR4 3600']);
egal('les prix non vus restent vides', sansLien.products.map(p => p.price), [null, null, 107.99, null, null]);
check('sans lien, pas d\'offre d\'achat', Object.keys(sansLien.offers).length === 0);
const avecLien = monter({ ...annonce, url: 'https://fr.aliexpress.com/item/1005012345678901.html' });
const offre = Object.values(avecLien.offers)[0][0];
check('avec le lien, une seule offre (celle au prix connu)', Object.keys(avecLien.offers).length === 1 && offre.price === 107.99 && offre.sellerType === 'marketplace' && offre.shippingEstimated === true);
check('l\'assistant écarte toujours AliExpress par défaut', !budgetOfferEligible(offre, NOW, { maxAgeH: 24 }));
const couleurs = monter({ ...annonce, variantes: ['Noir 3200 8GB', 'Blanc 3200 8GB'].map(libelle => ({ libelle, ...lireLibelleRam(libelle) })) });
check('deux couleurs ont deux noms', new Set(couleurs.products.map(p => p.name)).size === 2);

// Refus.
const refuse = (label, change) => check(label, !!nettoyerAnnonce({ ...annonce, ...change }).erreur);
refuse('variante incomplète refusée', { variantes: [{ libelle: '16GB 2pcs', capaciteGo: 16, frequence: 3200 }] });
refuse('variante en double refusée', { variantes: [annonce.variantes[0], annonce.variantes[0]] });
refuse('capacité et barrettes incohérentes refusées', { variantes: [{ libelle: 'a', capaciteGo: 16, barrettes: 3, frequence: 3200 }] });
refuse('lien d\'un autre site refusé', { url: 'https://exemple.fr/item/1005012345678901.html' });
refuse('prix sans date refusé', { variantes: [{ libelle: 'a', capaciteGo: 16, barrettes: 2, frequence: 3200, prix: 50 }] });

// Enregistrement.
const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'variantes-'));
const fichier = path.join(dossier, 'variantes-aliexpress.json');
const relu = () => JSON.parse(fs.readFileSync(fichier, 'utf8')).annonces;
const opt = { dossier, miroir: null };
const un = await enregistrer({ annonce, nouvelle: true }, opt);
const deux = await enregistrer({ annonce, nouvelle: true }, opt);
check('une nouvelle annonce n\'écrase pas une autre du même nom', un.id === 'netac-shadow-iii' && deux.id === 'netac-shadow-iii-2' && relu().length === 2);
await enregistrer({ annonce: { ...relu()[0], port: 2.5 } }, opt);
check('mise à jour sur place', relu().length === 2 && relu()[0].port === 2.5);
await enregistrer({ supprimer: deux.id }, opt);
check('suppression d\'une seule annonce', relu().length === 1 && relu()[0].id === un.id);
fs.writeFileSync(fichier, '{ abîmé');
const bloque = await enregistrer({ annonce, nouvelle: true }, opt).then(() => false, () => true);
check('fichier abîmé : rien n\'est écrasé', bloque && fs.readFileSync(fichier, 'utf8') === '{ abîmé');
fs.rmSync(dossier, { recursive: true, force: true });

console.log(failures ? `\n${failures} échec(s)` : '\ntest-variantes : OK');
if (failures) process.exitCode = 1;
