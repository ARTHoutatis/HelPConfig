// Test des cartes mères DDR4 / DDR5 : bun scripts/test-carte-ddr.mjs
import assert from 'node:assert/strict';
import { ddrLue, ddrContredit, separerDdr } from './carte-ddr.mjs';

assert.equal(ddrLue('https://www.alternate.de/ASRock/B760M-HDV-M-2-D4-Mainboard/html/product/1888727'), 'DDR4');
assert.equal(ddrLue('https://infomaxparis.com/fr/x/34254-asus-prime-b760m-k-ddr5.html'), 'DDR5');
assert.equal(ddrLue('https://www.pccomponentes.com/placa-base-asus-pro-h610m-c-csm-d4'), 'DDR4');
assert.equal(ddrLue('https://www.ldlc.com/fiche/PB00552870.html'), null);
assert.equal(ddrLue('https://x.fr/carte-ddr4-ddr5'), null);
assert.equal(ddrLue('https://x.fr/md40-carte'), null);
assert.equal(ddrContredit({ category: 'ram', ramType: 'DDR5' }, { url: 'https://x.fr/ddr4' }), false);

const o = (merchant, price, url) => ({ merchant, price, url, stock: true, shipping: 0, updatedAt: '2026-12-23T10:00:00.000Z' });
const carte = (id, name, ramType) => ({ id, category: 'motherboard', name, ramType, socket: 'LGA1700', price: 1, image: '/i.webp' });
const data = { components: [carte('a', 'ASRock B760M HDV M', 'DDR5'), carte('b', 'MSI PRO B760M P', 'DDR5'), carte('b4', 'MSI PRO B760M-P DDR4', 'DDR4')] };
const offers = {
    a: [o('Alternate.de', 80, 'https://www.alternate.de/A/B760M-HDV-M-2-D4-Mainboard/html/product/1'), o('Caseking', 90, 'https://www.caseking.de/a-ddr5/1.html'), o('LDLC', 95, 'https://www.ldlc.com/fiche/1.html')],
    b: [o('PcComponentes', 99, 'https://www.pccomponentes.com/msi-pro-b760m-p-ddr4'), o('Caseking', 85, 'https://www.caseking.de/b-ddr5/1.html')],
    b4: [o('X', 70, 'https://x.fr/b-ddr4')]
};
const h = { products: { a: [{ date: 'd', price: 80, merchant: 'Alternate.de' }, { date: 'd', price: 90, merchant: 'Caseking' }] } };
assert.deepEqual(separerDdr(data, offers, h), { separees: 1, offresDeplacees: 2 });
const n = data.components.find(c => c.id === 'a-ddr4');
assert.equal(n.name, 'ASRock B760M HDV M DDR4');
assert.equal(n.ramType, 'DDR4');
assert.equal(n.price, 80);
assert.equal(n.image, undefined);
assert.equal(data.components[0].price, 90);
assert.equal(offers.a.length, 2, "l'offre sans type écrit reste");
assert.equal(offers.b4.length, 2, 'la fiche DDR4 qui existe reçoit son offre');
assert.deepEqual(h.products['a-ddr4'].map(p => p.merchant), ['Alternate.de']);
assert.equal(separerDdr(data, offers, h).offresDeplacees, 0, 'relancer ne change rien');
console.log('Cartes mères DDR4 / DDR5 : tout est bon');
