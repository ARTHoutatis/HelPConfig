// Test de la couleur des boîtiers : bun scripts/test-boitier-couleurs.mjs
import assert from 'node:assert/strict';
import { couleurLue, article, separerCouleurs } from './boitier-couleurs.mjs';

const o = (merchant, price, url, plus = {}) => ({ merchant, price, url, stock: true, updatedAt: '2026-12-23T10:00:00.000Z', shipping: 0, ...plus });
const boitier = (id, name, plus = {}) => ({ id, category: 'case', name, price: 1, priceSource: 'x', image: '/i.webp', ...plus });

// Lecture d'un nom ou d'une adresse
assert.equal(couleurLue('https://a.fr/nzxt-h7-flow-blanc-1'), 'blanc');
assert.equal(couleurLue('NZXT H7 Flow Noir (2024)'), 'noir');
assert.equal(couleurLue('https://a.de/Geh%C3%A4use-wei%C3%9F-5'), 'blanc');
assert.equal(couleurLue('Tower-Gehäuse schwarz'), 'noir');
assert.equal(couleurLue('NZXT H7 Flow'), null);
assert.equal(couleurLue('boitier noir et blanc'), null, 'deux couleurs : on ne choisit pas');
assert.equal(couleurLue('https://www.blackshop.fr/noir.fr/p1'), 'noir', "le nom du site ne compte pas");
assert.equal(couleurLue('https://www.black.fr/p1'), null);
assert.equal(article({ url: 'https://www.alternate.de/A/b/html/product/100037694' }).cle, article({ url: 'https://www.alternate.fr/A/c/html/product/100037694' }).cle);

// Le vrai cas : NZXT H7 Flow, blanc chez Alternate, noir chez Materiel.net, inconnu chez LDLC
{
    const data = { components: [boitier('h7', 'NZXT H7 Flow')] };
    const offers = { h7: [
        o('Alternate', 80, 'https://www.alternate.fr/NZXT/H7-Flow/html/product/100037694'),
        o('Materiel.net', 110, 'https://www.materiel.net/produit/202402200030.html'),
        o('LDLC', 109, 'https://www.ldlc.com/fiche/PB1.html')
    ] };
    const h = { products: { h7: [{ date: 'd', price: 80, merchant: 'Alternate' }, { date: 'd', price: 109, merchant: 'LDLC' }] } };
    separerCouleurs(data, offers, h);
    const par = Object.fromEntries(data.components.map(c => [c.id, c]));
    assert.equal(data.components.length, 3);
    assert.equal(par['h7-blanc'].couleur, 'blanc');
    assert.equal(par['h7-blanc'].price, 80);
    assert.equal(par['h7-blanc'].image, undefined, 'pas de photo peut-être fausse');
    assert.equal(par['h7-noir'].price, 110);
    assert.equal(par.h7.couleur, null, 'jamais supposée');
    assert.equal(par.h7.price, 109);
    assert.deepEqual(h.products['h7-blanc'].map(p => p.merchant), ['Alternate']);
    assert.deepEqual(h.products.h7.map(p => p.merchant), ['LDLC']);
    const avant = JSON.stringify([data, offers, h]);
    separerCouleurs(data, offers, h);
    assert.equal(JSON.stringify([data, offers, h]), avant, 'relancer ne change rien');
}

// Toutes les couleurs sont connues : la fiche garde la plus fréquente, l'autre part avec un nom propre
{
    const data = { components: [boitier('b', 'Marque B')] };
    const offers = { b: [o('X', 50, 'https://x.fr/b-noir'), o('Y', 51, 'https://y.fr/b-noir'), o('Z', 40, 'https://z.fr/b-blanc')] };
    separerCouleurs(data, offers, { products: {} });
    assert.deepEqual(data.components.map(c => c.name), ['Marque B Noir', 'Marque B Blanc']);
    assert.deepEqual(data.components.map(c => c.price), [50, 40]);
}

// La fiche de l'autre couleur existe déjà : l'offre la rejoint, sans doublon ni nouvelle fiche
{
    const data = { components: [boitier('c-noir', 'Marque C Noir'), boitier('c-blanc', 'Marque C Blanc')] };
    const offers = { 'c-noir': [o('X', 50, 'https://x.fr/c-noir'), o('Z', 40, 'https://z.fr/c-blanc')], 'c-blanc': [o('Z', 40, 'https://z.fr/c-blanc')] };
    separerCouleurs(data, offers, { products: {} });
    assert.equal(data.components.length, 2);
    assert.equal(offers['c-noir'].length, 1);
    assert.equal(offers['c-blanc'].length, 1);
}

// Une seule couleur connue et une offre muette : rien ne bouge. Les autres catégories non plus.
{
    const data = { components: [boitier('d', 'Marque D'), { id: 'ram', category: 'ram', name: 'RAM' }] };
    const offers = { d: [o('X', 50, 'https://x.fr/d-noir'), o('L', 60, 'https://l.fr/1')], ram: [o('X', 1, 'https://x.fr/noir'), o('Y', 1, 'https://y.fr/blanc')] };
    separerCouleurs(data, offers, { products: {} });
    assert.equal(data.components.length, 2);
    assert.equal(data.components[0].couleur, null);
    assert.equal(offers.d[0].couleur, 'noir');
    assert.equal(offers.ram[0].couleur, undefined);
}
console.log('Couleurs des boîtiers : tout est bon');
