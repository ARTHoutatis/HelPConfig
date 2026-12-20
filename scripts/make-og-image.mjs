// Génère public/og-image.png (1200x630) : visuel de partage aux couleurs du site (bleu, blanc, gris, rouge).
// Usage : node scripts/make-og-image.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 1200, H = 630;
const px = Buffer.alloc(W * H * 3);
const set = (x, y, r, g, b) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
};
const rect = (x0, y0, x1, y1, r, g, b) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, r, g, b); };
const roundRect = (x0, y0, x1, y1, rad, r, g, b) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const dx = Math.max(x0 + rad - x, 0, x - (x1 - rad - 1));
        const dy = Math.max(y0 + rad - y, 0, y - (y1 - rad - 1));
        if (dx * dx + dy * dy <= rad * rad + rad) set(x, y, r, g, b);
    }
};

// Fond gris très clair
rect(0, 0, W, H, 248, 250, 252);
// Bande bleue en haut
rect(0, 0, W, 96, 37, 99, 235);
// Logo simple : carré blanc dans la bande bleue + carré rouge
roundRect(48, 24, 96, 72, 10, 255, 255, 255);
roundRect(62, 38, 82, 58, 4, 37, 99, 235);
roundRect(96, 24, 136, 42, 6, 220, 38, 38);
// Grand panneau blanc central (carte de configuration)
roundRect(120, 150, 1080, 540, 28, 255, 255, 255);
// Bordure grise du panneau
roundRect(120, 150, 1080, 162, 0, 226, 232, 240);
rect(120, 158, 1080, 162, 226, 232, 240);
// Blocs de composants : 6 cartes bleu/gris
const cards = [
    [170, 220, 420, 300, 37, 99, 235],
    [170, 330, 420, 410, 96, 165, 250],
    [450, 220, 700, 300, 148, 163, 184],
    [450, 330, 700, 410, 37, 99, 235],
    [730, 220, 980, 300, 220, 38, 38],
    [730, 330, 980, 410, 148, 163, 184]
];
for (const [x0, y0, x1, y1, r, g, b] of cards) roundRect(x0, y0, x1, y1, 16, r, g, b);
// Lignes grises simulant du texte sous les cartes
for (let i = 0; i < 3; i++) roundRect(170, 444 + i * 26, 980 - i * 160, 456 + i * 26, 6, 203, 213, 225);
// Petit accent rouge en bas à gauche
roundRect(48, 558, 300, 582, 12, 220, 38, 38);

function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    let crc = 0xFFFFFFFF;
    for (const byte of body) {
        crc ^= byte;
        for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
    }
    const c = Buffer.alloc(4); c.writeUInt32BE((crc ^ 0xFFFFFFFF) >>> 0);
    return Buffer.concat([len, body, c]);
}
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    px.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
]);
const out = path.join(ROOT, 'public', 'og-image.png');
writeFileSync(out, png);
console.log(`og-image.png généré (${png.length} octets) : ${out}`);
