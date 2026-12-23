// Génère public/og-image.png (1200x630) : visuel de partage aux couleurs du site (bleu, blanc, gris, rouge).
// Usage : node scripts/make-og-image.mjs
// Options : --out=<chemin> (autre fichier de sortie), --preview (écrit dans le dossier temporaire),
//           --dry-run (n'écrit rien, affiche seulement les informations).
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 1200, H = 630;

// ---------- Couleurs du site ----------
const C = {
    bg: [248, 250, 252],
    white: [255, 255, 255],
    blue: [37, 99, 235],
    blueDark: [29, 78, 216],
    blueLight: [96, 165, 250],
    bluePale: [219, 234, 254],
    red: [220, 38, 38],
    redDark: [185, 28, 28],
    slate: [71, 85, 105],
    slateDark: [30, 41, 59],
    slateSoft: [100, 116, 139],
    ink: [15, 23, 42],
    text: [51, 65, 85],
    border: [226, 232, 240],
    shadow: [226, 232, 240]
};

// ---------- Canevas RVB ----------
const px = Buffer.alloc(W * H * 3);
const set = (x, y, r, g, b) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 3;
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
};
const rect = (x0, y0, x1, y1, r, g, b) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) set(x, y, r, g, b);
};
const roundRect = (x0, y0, x1, y1, rad, r, g, b) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const dx = Math.max(x0 + rad - x, 0, x - (x1 - rad - 1));
        const dy = Math.max(y0 + rad - y, 0, y - (y1 - rad - 1));
        if (dx * dx + dy * dy <= rad * rad + rad) set(x, y, r, g, b);
    }
};
const disc = (cx, cy, radius, r, g, b) => {
    for (let y = cy - radius; y <= cy + radius; y++) for (let x = cx - radius; x <= cx + radius; x++) {
        const dx = x - cx, dy = y - cy;
        if (dx * dx + dy * dy <= radius * radius) set(x, y, r, g, b);
    }
};

// ---------- Police pixel 5x7 (majuscules, chiffres et ponctuation) ----------
const FONT = {
    A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
    C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
    D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
    E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
    F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
    G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.###.'],
    H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
    I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
    K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
    L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
    M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
    N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
    O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
    Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
    R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
    S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
    T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
    U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
    V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
    W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
    X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
    Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
    Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
    0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
    1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
    2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
    3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
    4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
    5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
    6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
    7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
    8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
    9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
    '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
    '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
    ',': ['.....', '.....', '.....', '.....', '.##..', '.##..', '.#...'],
    '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
    ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
    '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
    '/': ['....#', '...#.', '...#.', '..#..', '.#...', '.#...', '#....'],
    "'": ['..#..', '..#..', '.....', '.....', '.....', '.....', '.....'],
    '·': ['.....', '.....', '.....', '.###.', '.###.', '.....', '.....']
};

// Normalise le texte : majuscules, sans accents, caractères inconnus remplacés par un espace.
function normalizeText(text) {
    const plain = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    let out = '';
    for (const ch of plain) {
        if (ch === ' ') { out += ' '; continue; }
        out += FONT[ch] ? ch : (ch === '•' ? '·' : ' ');
    }
    return out;
}

function textWidth(text, scale = 2, spacing = 1) {
    const chars = [...normalizeText(text)];
    if (!chars.length) return 0;
    return chars.length * (5 * scale + spacing * scale) - spacing * scale;
}

function drawText(x, y, text, scale, r, g, b, spacing = 1) {
    let cursor = x;
    for (const ch of normalizeText(text)) {
        if (ch !== ' ') {
            const glyph = FONT[ch];
            for (let row = 0; row < 7; row++) {
                for (let col = 0; col < 5; col++) {
                    if (glyph[row][col] !== '#') continue;
                    const gx = cursor + col * scale;
                    const gy = y + row * scale;
                    for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) set(gx + sx, gy + sy, r, g, b);
                }
            }
        }
        cursor += (5 + spacing) * scale;
    }
}

function drawTextCentered(cx, y, text, scale, r, g, b, spacing = 1) {
    drawText(Math.round(cx - textWidth(text, scale, spacing) / 2), y, text, scale, r, g, b, spacing);
}

// ---------- Options en ligne de commande ----------
function argValue(name) {
    for (const raw of process.argv.slice(2)) {
        if (raw === `--${name}`) return true;
        if (raw.startsWith(`--${name}=`)) return raw.slice(name.length + 3);
    }
    return null;
}
const dryRun = process.argv.includes('--dry-run');
const preview = process.argv.includes('--preview');
const outArg = argValue('out');
let outPath = path.join(ROOT, 'public', 'og-image.png');
if (typeof outArg === 'string' && outArg.trim()) outPath = path.resolve(outArg.trim());
else if (preview) outPath = path.join(os.tmpdir(), 'helpconfig-og-preview.png');

// ---------- Composition ----------
// Fond gris très clair
rect(0, 0, W, H, ...C.bg);

// Bande supérieure bleue, avec un liseré plus foncé en bas
rect(0, 0, W, 124, ...C.blue);
rect(0, 120, W, 124, ...C.blueDark);

// Logo : carré blanc arrondi, marque bleue, barre rouge
roundRect(48, 28, 104, 84, 12, ...C.white);
roundRect(64, 44, 88, 68, 5, ...C.blue);
roundRect(88, 28, 128, 46, 6, ...C.red);

// Titre et sous-titre dans la bande bleue
drawText(150, 32, 'HELPCONFIG', 4, ...C.white);
drawText(152, 80, 'GUIDE HARDWARE 3D & CONFIGURATEUR PC', 2, ...C.bluePale);

// Ombre douce et panneau blanc central
roundRect(48, 168, 1152, 592, 28, ...C.shadow);
roundRect(48, 160, 1152, 584, 28, ...C.white);
// Fin liseré de bordure sur le haut du panneau
roundRect(48, 160, 1152, 170, 5, ...C.border);

// Colonne de gauche : titre, arguments et pastille rouge
drawText(96, 204, 'TOUT POUR MONTER TON PC', 3, ...C.ink);

const bullets = [
    'SCHEMAS 3D INTERACTIFS',
    'COMPATIBILITE VERIFIEE',
    'PRIX COMPARES EN DIRECT',
    'ASSISTANT BUDGET GRATUIT'
];
let bulletY = 272;
for (const line of bullets) {
    disc(104, bulletY + 7, 7, ...C.blue);
    drawText(126, bulletY, line, 2, ...C.text);
    bulletY += 44;
}

drawText(96, 452, '13 GUIDES CLAIRS, SANS JARGON', 2, ...C.slateSoft);

// Pastille rouge en bas à gauche
const badgeText = 'GRATUIT · SANS INSCRIPTION';
const badgeWidth = textWidth(badgeText, 2) + 40;
roundRect(96, 500, 96 + badgeWidth, 540, 20, ...C.red);
drawTextCentered(96 + badgeWidth / 2, 505, badgeText, 2, ...C.white);

// Colonne de droite : six cartes de composants (2 colonnes x 3 lignes)
const cards = [
    { label: 'CPU', fill: C.blue, ink: C.white },
    { label: 'GPU', fill: C.red, ink: C.white },
    { label: 'RAM', fill: C.slateDark, ink: C.white },
    { label: 'SSD', fill: C.blueLight, ink: C.ink },
    { label: 'PSU', fill: C.blueDark, ink: C.white },
    { label: 'BOITIER', fill: C.slate, ink: C.white }
];
const cardW = 196, cardH = 92, gapX = 24, gapY = 22;
const gridX = 668, gridY = 204;
cards.forEach((card, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x0 = gridX + col * (cardW + gapX);
    const y0 = gridY + row * (cardH + gapY);
    // Légère ombre sous la carte
    roundRect(x0, y0 + 5, x0 + cardW, y0 + cardH + 5, 16, ...C.border);
    roundRect(x0, y0, x0 + cardW, y0 + cardH, 16, ...card.fill);
    const labelScale = card.label.length > 4 ? 3 : 4;
    const labelW = textWidth(card.label, labelScale);
    const labelY = y0 + Math.round((cardH - 7 * labelScale) / 2);
    drawTextCentered(x0 + cardW / 2, labelY, card.label, labelScale, ...card.ink);
    // Petit trait clair sous le libellé
    const barW = Math.min(64, Math.round(labelW * 0.6));
    roundRect(x0 + Math.round((cardW - barW) / 2), y0 + cardH - 18, x0 + Math.round((cardW + barW) / 2), y0 + cardH - 14, 2, ...C.white);
});

// Pied de panneau : petite ligne de texte grise à droite
drawText(1152 - textWidth('DOCUMENTATION · CONFIGURATEUR · PRIX', 2), 548, 'DOCUMENTATION · CONFIGURATEUR · PRIX', 2, ...C.slateSoft);

// ---------- Encodage PNG (RVB 8 bits) ----------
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

if (dryRun) {
    console.log(`og-image.png : ${W}x${H}, ${png.length} octets (aperçu sans écriture) — ${outPath}`);
} else {
    writeFileSync(outPath, png);
    console.log(`og-image.png généré (${W}x${H}, ${png.length} octets) : ${outPath}`);
}
