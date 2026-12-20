// Tests refroidissement : AIO restent AIO, ventirads ajoutés, accessoires rejetés.
// Usage : node scripts/test-cooling.mjs
import { inferBulkProduct } from './update-prices.mjs';

let fails = 0;
function check(label, cond, detail = '') {
    if (cond) return;
    fails++;
    console.log(`ÉCHEC : ${label}${detail ? ' — ' + detail : ''}`);
}
const infer = (title, hint = 'cooling') => inferBulkProduct({ title, categoryHint: hint });

const aio = infer('Thermalright Frozen Notte 240 ARGB Schwarz');
check('AIO reste AIO', aio && aio.coolerType === 'aio' && aio.radiatorMm === 240, JSON.stringify(aio));

const airTitles = [
    ['Thermalright Peerless Assassin 120 SE', 'Thermalright Peerless Assassin 120 SE'],
    ['Thermalright Phantom Spirit 120 SE ARGB', 'Thermalright Phantom Spirit 120 SE'],
    ['Arctic Freezer 36 A-RGB Schwarz', 'Arctic Freezer 36 A-RGB'],
    ['DeepCool AK620 ZERO DARK', 'DeepCool AK620 ZERO DARK'],
    ['Noctua NH-U12S redux', 'Noctua NH-U12S redux'],
    ['be quiet! Pure Rock 2 Schwarz', 'be quiet! Pure Rock 2'],
    ['Cooler Master Hyper 212 Black Edition', 'Cooler Master Hyper 212 Black'],
    ['ID-Cooling SE-214-XT', 'ID-Cooling SE-214-XT'],
    ['Thermalright Peerless Assassin 120 SE Luftkühler', 'Thermalright Peerless Assassin 120 SE'],
    ['Thermalright Phantom Spirit 120 SE CPU-Kühler', 'Thermalright Phantom Spirit 120 SE'],
    ['Noctua NH-U12S redux Prozessorlüfter', 'Noctua NH-U12S redux'],
    ['be quiet! Pure Rock 2 CPU Kühler', 'be quiet! Pure Rock 2']
];
for (const [title, expected] of airTitles) {
    const item = infer(title);
    check(`ventirad : ${title}`, item && item.coolerType === 'air' && item.name.startsWith(expected), JSON.stringify(item));
    check(`hauteur et TDP renseignés : ${expected}`, item && Number(item.heightMm) > 0 && Number(item.tdpRating) > 0 && Array.isArray(item.sockets) && item.sockets.length > 0, JSON.stringify(item));
}

// Accessoires rejetés
for (const title of ['Kit 3 ventilateurs 120 mm ARGB', 'Ventilateur boîtier 140 mm Noir', 'Ventilateur 120 mm', 'Pâte thermique 4 g', 'Waterblock GPU RTX 4090', 'Support ventirad AM5']) {
    const item = infer(title);
    check(`accessoire rejeté : ${title}`, item === null, JSON.stringify(item));
}

console.log(fails === 0 ? 'test-cooling : OK (0 échec)' : `test-cooling : ${fails} échec(s)`);
process.exitCode = fails === 0 ? 0 : 1;
