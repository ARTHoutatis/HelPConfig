/* Palette de couleurs et petits décors partagés par les scènes 3D.
   Chaque couleur a sa matière (métal, plastique, caoutchouc, circuit imprimé…) dans
   materials.js : pour ajouter une teinte avec un reflet particulier, l'ajouter aussi là-bas.
   Les clés existantes sont conservées (les scènes, rig et tower-kit les utilisent). */
export const P = {
    // Bleus de marque et fonds
    navy: '#0F2557', board: '#1B3866', board2: '#315B94', pcb: '#132C57', pcb2: '#0F2247',
    blue: '#2563EB', blue2: '#3B82F6', sky: '#60A5FA', pale: '#DBEAFE', ice: '#BFDBFE',
    // Métaux (acier, aluminium anodisé, dorures) et plastiques sombres
    steel: '#A3ABB5', light: '#C6CCD4', silver: '#DDE1E6',
    dark: '#262B33', slate: '#414852', slate2: '#626B77', red: '#DC2626', white: '#F8FAFC',
    gold: '#E0B65C', gold2: '#C2954A', chip: '#1A1E25', black: '#101319',
    // Pales de ventilateur et anneaux lumineux
    blade: '#39424F', glow: '#3B82F6',
    // Matériaux mats : cuivre, aluminium brossé, caoutchouc, plastique, pâte thermique, soudure, fibre
    copper: '#B87333', copper2: '#8C5A2B', alu: '#B8C2CE', alu2: '#8E9AAB',
    rubber: '#151A21', plastic: '#2C333F', thermal: '#D9DEE5', solder: '#C9CED6', fiber: '#0E1A2E',
    // Papier, encre et voyants (étiquettes, repères, témoins lumineux)
    paper: '#F1F5F9', ink: '#1E293B',
    ok: '#16A34A', ok2: '#22C55E', warn: '#D97706', warn2: '#F59E0B',
    ledGreen: '#22C55E', ledAmber: '#F59E0B', ledRed: '#EF4444',
    // Accents secondaires (repères de socket, câbles, badges)
    purple: '#7C3AED', teal: '#0D9488',
    // --- Teintes de matériaux ajoutées (mats, réalistes, contrastées sur fond clair) ---
    // Circuits imprimés : vert classique, noir haut de gamme, rouge et bleu clair de marque
    pcbGreen: '#1F6B45', pcbBlack: '#151B24', pcbRed: '#8E2430', pcbBlue: '#1D4E8F',
    // Autres métaux
    brass: '#A8873F', nickel: '#A9B4C2', iron: '#5B6472', chrome: '#D5DCE4',
    // Composants : boîtier noir époxy, céramique claire, capas, condensateurs, radiateur
    epoxy: '#1A1D24', ceramic: '#D8CBB0', capacitor: '#2B4F8A', heatsink: '#7C8A9C', heatsinkDark: '#3A4452',
    // Connecteurs et câbles : doré des contacts, plastique noir, gaines colorées
    contactGold: '#C9A14A', connector: '#1F242C', connectorWhite: '#E8ECF1',
    cableBlack: '#1C2129', cableRed: '#B91C1C', cableYellow: '#D9A514', cableBlue: '#1D4ED8',
    // Divers : verre teinté (panneau, vitrine), caoutchouc clair, mousse, adhésif, métal peint blanc
    glass: '#9FC4E0', rubberLight: '#3B4350', foam: '#39404A', tape: '#B7BEC8', whitePaint: '#EEF2F6'
};

// Teintes reconnues comme métal par engine.js (reflet spéculaire renforcé).
export const METAL_KEYS = ['steel', 'silver', 'gold', 'gold2', 'slate', 'slate2'];

// Contraste (ratio WCAG) entre deux couleurs hexadécimales #RRGGBB, utile pour vérifier la lisibilité.
export function contrastRatio(hexA, hexB) {
    const lum = hex => {
        const n = parseInt(String(hex).replace('#', ''), 16);
        const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
            const s = v / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const a = lum(hexA), b = lum(hexB);
    return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
}

// Rectangle décoratif posé sur une face tournée vers +x (étiquette, port, voyant…)
export function decalX(b, x, y, z, h, d, color) {
    b.poly([
        [x, y - h / 2, z + d / 2], [x, y - h / 2, z - d / 2],
        [x, y + h / 2, z - d / 2], [x, y + h / 2, z + d / 2]
    ], color, { decal: true });
}

// Rectangle décoratif sur une face tournée vers -x (étiquette, contact…)
export function decalXN(b, x, y, z, h, d, color) {
    b.poly([
        [x, y - h / 2, z - d / 2], [x, y - h / 2, z + d / 2],
        [x, y + h / 2, z + d / 2], [x, y + h / 2, z - d / 2]
    ], color, { decal: true });
}

// Rectangle décoratif sur une face tournée vers +y (dessus d'une carte)
export function decalY(b, x, y, z, w, d, color) {
    b.poly([
        [x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2],
        [x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2]
    ], color, { decal: true });
}

// Rectangle décoratif sur une face tournée vers +z (face avant, connecteur, étiquette)
export function decalZP(b, x, y, z, w, h, color) {
    b.poly([
        [x - w / 2, y - h / 2, z], [x + w / 2, y - h / 2, z],
        [x + w / 2, y + h / 2, z], [x - w / 2, y + h / 2, z]
    ], color, { decal: true });
}

// Rectangle décoratif sur une face tournée vers -z
export function decalZN(b, x, y, z, w, h, color) {
    b.poly([
        [x + w / 2, y - h / 2, z], [x - w / 2, y - h / 2, z],
        [x - w / 2, y + h / 2, z], [x + w / 2, y + h / 2, z]
    ], color, { decal: true });
}

// Pastille ronde posée à plat sur une face tournée vers +y (trous de fixation, vis…)
export function decalDiscY(b, x, y, z, r, n, color) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r]);
    }
    b.poly(pts.reverse(), color, { decal: true });
}

// Pastille ronde sur une face tournée vers +x ou -x (tête de vis, contact, voyant)
export function decalDiscX(b, x, y, z, r, n, color) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([x, y + Math.cos(a) * r, z + Math.sin(a) * r]);
    }
    b.poly(pts.reverse(), color, { decal: true });
}

export function decalDiscXN(b, x, y, z, r, n, color) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([x, y + Math.cos(a) * r, z + Math.sin(a) * r]);
    }
    b.poly(pts, color, { decal: true });
}

// Pastille ronde sur une face tournée vers +z ou -z (prise, bouton, vis)
export function decalDiscZ(b, x, y, z, r, n, color) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]);
    }
    b.poly(pts, color, { decal: true });
}

export function decalDiscZN(b, x, y, z, r, n, color) {
    const pts = [];
    for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2;
        pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]);
    }
    b.poly(pts.reverse(), color, { decal: true });
}

// Anneau plat sur une face tournée vers +y (grille, joint, cadre de ventilateur)
export function decalRingY(b, x, y, z, rOut, rIn, n, color) {
    for (let i = 0; i < n; i++) {
        const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        b.poly([
            [x + c0 * rOut, y, z + s0 * rOut], [x + c1 * rOut, y, z + s1 * rOut],
            [x + c1 * rIn, y, z + s1 * rIn], [x + c0 * rIn, y, z + s0 * rIn]
        ], color, { decal: true });
    }
}

// Cadre rectangulaire plat sur une face tournée vers +y (entourage, joint, zone cliquable)
export function decalFrameY(b, x, y, z, w, d, t, color) {
    const hw = w / 2, hd = d / 2;
    decalY(b, x, y, z + hd - t / 2, w, t, color);
    decalY(b, x, y, z - hd + t / 2, w, t, color);
    decalY(b, x - hw + t / 2, y, z, t, d - 2 * t, color);
    decalY(b, x + hw - t / 2, y, z, t, d - 2 * t, color);
}

// Croix de tournevis sur une face tournée vers +y, +x ou +z
export function decalCrossY(b, x, y, z, size, thick, color) {
    decalY(b, x, y, z, size, thick, color);
    decalY(b, x, y, z, thick, size, color);
}

export function decalCrossX(b, x, y, z, size, thick, color) {
    decalX(b, x, y, z, size, thick, color);
    decalX(b, x, y, z, thick, size, color);
}

export function decalCrossZ(b, x, y, z, size, thick, color) {
    decalZP(b, x, y, z, size, thick, color);
    decalZP(b, x, y, z, thick, size, color);
}

// Grille de petits plots sur une face tournée vers +y (contacts, broches, pastilles)
export function decalGridY(b, cx, y, cz, cols, rows, pitchX, pitchZ, w, d, color) {
    const x0 = cx - (cols - 1) * pitchX / 2, z0 = cz - (rows - 1) * pitchZ / 2;
    for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) decalY(b, x0 + i * pitchX, y, z0 + j * pitchZ, w, d, color);
    }
}
