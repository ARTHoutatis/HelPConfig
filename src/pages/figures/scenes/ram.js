/* Scene 3D "ram" de la documentation HelPConfig. */
import { Builder, addBox, addCyl, addLabel } from '../engine.js';
import { P, decalX, decalXN, decalY, decalDiscX, decalDiscXN } from '../palette.js';
import { sticker } from '../labels.js';

// Échelle de la scène : 1 unité 3D = 43,72 mm.
// Une barrette DIMM mesure 133,35 mm de long, soit 3,05 unités (PCB ±66,675 mm ; embouts du
// dissipateur à ±67,575 mm, soit 135,15 mm). Avec les leviers des slots, la scène s'étend
// jusqu'à ±69,8 mm (139,6 mm, 3,19 unités) : les leviers dépassent donc de 3,1 mm par côté.
// Une SODIMM mesure 69,6 mm (1,59 unité) et la scène SODIMM s'étend jusqu'à ±37,5 mm (75 mm).
// Toutes les cotes ci-dessous sont écrites en millimètres réels, puis converties par mm().
const mm = value => value / 43.72;

// Étiquette collée sur la pièce (texte simple, sans marque).
function drawDimmLabel(ctx, W, H) {
    sticker(ctx, W, H, { title: 'DIMM DDR5', big: '16 Go', rows: [['Vitesse', '6000 MT/s'], ['Latence', 'CL30'], ['Tension', '1,35 V']] });
}

// Étiquette collée sur la pièce (texte simple, sans marque).
function drawSodimmLabel(ctx, W, H) {
    sticker(ctx, W, H, { title: 'SODIMM DDR4', big: '16 Go', rows: [['Vitesse', '3200 MT/s'], ['Latence', 'CL22'], ['Tension', '1,2 V']] });
}

// Barrette DIMM de bureau (288 broches) : PCB 133,35 × 31,25 mm (1,27 mm d'épaisseur),
// dissipateur aluminium 1,6 mm par face avec ailettes, diffuseur RGB, étiquette, 144 contacts
// dorés par face (pas de 0,85 mm) et encoche du détrompeur.
// Chaque primitive est rattachée à sa pièce (chips, heat, label, conn) pour le clic et la surbrillance.
function addDimm(b, xMm, withLabel, body, cover) {
    const cx = mm(xMm);
    const L = 133.35, H = 31.25, pcbT = 1.27;

    // PCB : les puces DRAM sont soudées dessus, sous le dissipateur.
    b.part('chips');
    b.layer(body);
    addBox(b, cx, 0, 0, mm(pcbT), mm(H), mm(L), P.pcb);
    // Huit puces par face, visibles quand le dissipateur est retiré.
    for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
        addBox(b, cx + side * mm(pcbT / 2 + 0.3), mm(4), mm(-56 + i * 16), mm(0.6), mm(11), mm(10), P.chip);
    }

    // Dissipateur : deux plaques d'aluminium, ailettes verticales, embouts et chapeau.
    b.part('heat');
    b.layer(cover);
    const gap = 0.7, plateT = 1.6;
    const plateX = pcbT / 2 + gap + plateT / 2;          // 2,135 mm du centre de la barrette
    const plateY0 = -9.5, plateY1 = 20.5;
    const plateYc = (plateY0 + plateY1) / 2, plateH = plateY1 - plateY0;
    const plateL = L - 1.6;
    const finT = 0.9, finD = 2.4, finH = 27.0, finX = plateX + plateT / 2 + finT / 2;
    const finStep = 7.5;
    const labelZ0 = 3.2, labelZ1 = 38.0, labelY0 = 1.6, labelY1 = 13.0;
    for (const side of [-1, 1]) {
        b.layer(cover + (side < 0 ? 'L' : 'R'));
        addBox(b, cx + side * mm(plateX), mm(plateYc), 0, mm(plateT), mm(plateH), mm(plateL), P.slate);
        // 17 ailettes de 0,9 × 2,4 mm espacées de 7,5 mm ; la zone de l'étiquette reste lisse.
        for (let i = 0; i < 17; i++) {
            const zMm = -60 + i * finStep;
            if (side === 1 && zMm > labelZ0 - finD / 2 && zMm < labelZ1 + finD / 2) continue;
            addBox(b, cx + side * mm(finX), mm(plateYc), mm(zMm), mm(finT), mm(finH), mm(finD), P.slate2);
        }
        // Vis de maintien aux quatre coins de chaque plaque (tête de 3,2 mm).
        for (const sz of [-63.5, 63.5]) {
            for (const sy of [-6.0, 17.0]) {
                addCyl(b, cx + side * mm(plateX + plateT / 2 + 0.3), mm(sy), mm(sz), mm(1.6), mm(0.6), 'x', P.silver, { n: 10 });
                addCyl(b, cx + side * mm(plateX + plateT / 2 + 0.62), mm(sy), mm(sz), mm(0.7), mm(0.06), 'x', P.slate2, { n: 8 });
            }
        }
    }
    b.layer(cover + 'T');
    // Embouts du dissipateur (1,4 mm) qui enveloppent les deux extrémités du PCB.
    const capT = 1.4, capX = plateX + plateT / 2 + 0.15;
    for (const sz of [-1, 1]) {
        addBox(b, cx, mm(plateYc), sz * mm(plateL / 2 + capT / 2), mm(capX * 2), mm(plateH + 0.6), mm(capT), P.slate);
    }
    // Chapeau du dissipateur (20,5 → 22,1 mm) puis diffuseur lumineux (22,1 → 25,0 mm).
    addBox(b, cx, mm(21.3), 0, mm(6.4), mm(1.6), mm(133.0), P.slate2);
    addBox(b, cx, mm(23.55), 0, mm(5.2), mm(2.9), mm(126.0), P.ice);
    // Segments lumineux RGB et repères de série sur le chapeau.
    for (let i = 0; i < 8; i++) {
        const zMm = -49 + i * 14;
        b.poly([
            [cx + mm(-2.2), mm(25.04), mm(zMm + 5.75)], [cx + mm(-2.2), mm(25.04), mm(zMm - 5.75)],
            [cx + mm(2.2), mm(25.04), mm(zMm - 5.75)], [cx + mm(2.2), mm(25.04), mm(zMm + 5.75)]
        ], i % 2 ? P.glow : P.sky, { decal: true });
    }
    for (const sz of [-61.0, 61.0]) addBox(b, cx, mm(25.25), mm(sz), mm(5.4), mm(0.5), mm(3.0), P.slate2);
    decalY(b, cx, mm(22.16), mm(-62.0), mm(1.0), mm(3.6), P.blue);
    decalY(b, cx, mm(22.16), mm(62.0), mm(1.0), mm(3.6), P.blue);

    // Contacts dorés : 144 par face au pas de 0,85 mm, 2,6 mm retirés au niveau du détrompeur.
    b.part('conn');
    b.layer(body);
    const padPitch = 0.85, padW = 0.55, padH = 4.8, padYc = -13.2;
    const keyZ = -14.75, keyHalf = 1.9;
    const z0 = -((144 - 1) * padPitch) / 2;
    const faceX = pcbT / 2 + 0.03;
    for (let i = 0; i < 144; i++) {
        const z = z0 + i * padPitch;
        if (Math.abs(z - keyZ) < keyHalf) continue;
        decalX(b, cx + mm(faceX), mm(padYc), mm(z), mm(padH), mm(padW), P.gold);
        decalXN(b, cx - mm(faceX), mm(padYc), mm(z), mm(padH), mm(padW), P.gold);
    }
    // Encoche du détrompeur, creusée dans le bord bas du PCB entre les deux groupes de contacts.
    addBox(b, cx, mm(-15.55), mm(keyZ), mm(pcbT + 0.06), mm(0.7), mm(2.6), P.black);
    decalX(b, cx + mm(faceX + 0.04), mm(padYc), mm(keyZ), mm(padH + 0.4), mm(2.6), P.black);
    decalXN(b, cx - mm(faceX + 0.04), mm(padYc), mm(keyZ), mm(padH + 0.4), mm(2.6), P.black);

    if (withLabel) {
        // Étiquette constructeur (34,8 × 11,4 mm) collée sur la plaque, à la place des ailettes.
        b.part('label');
        b.layer(cover + 'R');
        const lz = (labelZ0 + labelZ1) / 2, ly = (labelY0 + labelY1) / 2;
        addBox(b, cx + mm(plateX + plateT / 2 + 0.06), mm(ly), mm(lz), mm(0.12), mm(labelY1 - labelY0), mm(labelZ1 - labelZ0), P.white);
        // Étiquette texte réaliste posée sur la face +x, juste devant la plaque blanche.
        addLabel(b, {
            x: cx + mm(plateX + plateT / 2 + 0.13), y: mm(ly), z: mm(lz),
            w: mm(labelZ1 - labelZ0), h: mm(labelY1 - labelY0),
            axis: 'x', dir: 1, px: 1024, draw: drawDimmLabel
        });
    }
    b.layer(null);
}

// Slot DIMM de carte mère : corps de 135 mm, leviers de verrouillage et ergot du détrompeur.
// Le PCB de la barrette entre de 3,4 mm dans le slot : seuls 1,3 mm de contacts dorés restent visibles.
function addDimmSlot(b, xMm, moving) {
    const cx = mm(xMm);
    addBox(b, cx, mm(-15.7), 0, mm(7.2), mm(7.0), mm(135.0), P.slate);
    addBox(b, cx, mm(-12.35), 0, mm(7.6), mm(0.6), mm(136.4), P.slate2);
    // Leviers de verrouillage : ils dépassent de 3,1 mm au plus du bout de la barrette (bord à ±69,8 mm).
    for (const sz of [-68.0, 68.0]) {
        b.layer(moving ? (sz < 0 ? 'clipA' : 'clipB') : null);
        addBox(b, cx, mm(-11.4), mm(sz), mm(7.2), mm(15.6), mm(3.6), P.blue);
        addBox(b, cx, mm(-3.9), mm(sz - Math.sign(sz) * 1.0), mm(5.0), mm(1.1), mm(1.4), P.sky);
        addBox(b, cx, mm(-15.9), mm(sz), mm(7.4), mm(1.2), mm(3.4), P.blue2);
    }
    b.layer(null);
    addBox(b, cx, mm(-12.0), mm(-14.75), mm(2.2), mm(1.6), mm(2.2), P.blue2);
}

// Barrette SODIMM (portable, 260 broches) : PCB nu 69,6 × 30 mm (1,0 mm), 8 puces par face
// (7,4 × 9,2 mm), puce SPD, PMIC, condensateurs, contacts dorés au pas de 0,5 mm et détrompeur.
function addSodimm(b, xMm, withLabel) {
    const cx = mm(xMm);
    const L = 69.6, H = 30, pcbT = 1.0;

    b.part('heat');
    addBox(b, cx, 0, 0, mm(pcbT), mm(H), mm(L), P.board2);
    // Encoches latérales de retenue, à 7,5 mm du haut du PCB.
    for (const sz of [-34.5, 34.5]) addBox(b, cx, mm(7.5), mm(sz), mm(pcbT + 0.02), mm(2.2), mm(1.8), P.black);

    // Puces DRAM : 8 par face, soudées sur le PCB.
    b.part('chips');
    const chipStep = 7.96, chipT = 0.9;
    for (const side of [-1, 1]) {
        for (let i = 0; i < 8; i++) {
            const cz = -(7 * chipStep) / 2 + i * chipStep;
            addBox(b, cx + side * mm(pcbT / 2 + chipT / 2), mm(-5.0), mm(cz), mm(chipT), mm(9.2), mm(7.4), P.black);
            const fx = cx + side * mm(pcbT / 2 + chipT + 0.03);
            if (side === 1) {
                decalDiscX(b, fx, mm(-2.2), mm(cz - 2.4), mm(0.35), 8, P.light);        // repère de broche 1
                decalX(b, fx, mm(-5.4), mm(cz), mm(0.50), mm(3.4), P.slate2);            // marquage du modèle
                decalX(b, fx, mm(-6.4), mm(cz), mm(0.35), mm(2.4), P.slate);
            } else {
                decalDiscXN(b, fx, mm(-2.2), mm(cz - 2.4), mm(0.35), 8, P.light);
                decalXN(b, fx, mm(-5.4), mm(cz), mm(0.50), mm(3.4), P.slate2);
                decalXN(b, fx, mm(-6.4), mm(cz), mm(0.35), mm(2.4), P.slate);
            }
        }
        // Petits condensateurs céramique sur la bande haute du PCB.
        const caps = side === 1 ? [-6.2, -3.4, -0.6] : [-6.2, -3.4, -0.6, 6.0, 9.0, 12.0];
        caps.forEach((cz, i) => {
            addBox(b, cx + side * mm(pcbT / 2 + 0.12), mm(7.2), mm(cz), mm(0.24), mm(0.9), mm(1.9), i % 2 ? P.gold2 : P.slate2);
        });
    }

    // Puce SPD (profils XMP/EXPO) et PMIC (régulation de tension DDR5), sur la bande haute.
    b.part('spd');
    for (const side of [-1, 1]) {
        addBox(b, cx + side * mm(pcbT / 2 + 0.22), mm(8.6), mm(-22.0), mm(0.44), mm(2.8), mm(4.2), P.chip);
        addBox(b, cx + side * mm(pcbT / 2 + 0.22), mm(8.6), mm(-13.5), mm(0.44), mm(2.6), mm(3.6), P.slate2);
        const fx = cx + side * mm(pcbT / 2 + 0.46);
        if (side === 1) {
            decalX(b, fx, mm(8.6), mm(-22.0), mm(0.5), mm(0.9), P.light);
            decalX(b, fx, mm(8.6), mm(-13.5), mm(0.4), mm(0.7), P.blue2);
        } else {
            decalXN(b, fx, mm(8.6), mm(-22.0), mm(0.5), mm(0.9), P.light);
            decalXN(b, fx, mm(8.6), mm(-13.5), mm(0.4), mm(0.7), P.blue2);
        }
    }

    // Contacts dorés : 130 par face au pas de 0,5 mm, 1,8 mm retirés au niveau du détrompeur.
    b.part('conn');
    const padPitch = 0.5, padW = 0.32, padH = 3.4, padYc = -13.3;
    const keyZ = -4.0, keyHalf = 0.9;
    const z0 = -((130 - 1) * padPitch) / 2;
    const faceX = pcbT / 2 + 0.03;
    for (let i = 0; i < 130; i++) {
        const z = z0 + i * padPitch;
        if (Math.abs(z - keyZ) < keyHalf) continue;
        decalX(b, cx + mm(faceX), mm(padYc), mm(z), mm(padH), mm(padW), P.gold);
        decalXN(b, cx - mm(faceX), mm(padYc), mm(z), mm(padH), mm(padW), P.gold);
    }
    addBox(b, cx, mm(-14.9), mm(keyZ), mm(pcbT + 0.06), mm(0.6), mm(1.6), P.black);
    decalX(b, cx + mm(faceX + 0.04), mm(padYc), mm(keyZ), mm(padH + 0.3), mm(1.7), P.black);
    decalXN(b, cx - mm(faceX + 0.04), mm(padYc), mm(keyZ), mm(padH + 0.3), mm(1.7), P.black);

    if (withLabel) {
        // Étiquette blanche (26,6 × 12,2 mm) posée à plat sur la face +x du PCB.
        b.part('label');
        const labelZ0 = 3.0, labelZ1 = 29.6, labelY0 = 1.4, labelY1 = 13.6, labelT = 0.12;
        addBox(b, cx + mm(pcbT / 2 + labelT / 2), mm((labelY0 + labelY1) / 2), mm((labelZ0 + labelZ1) / 2),
            mm(labelT), mm(labelY1 - labelY0), mm(labelZ1 - labelZ0), P.white);
        // Étiquette texte réaliste posée sur la face +x du PCB, devant le papier blanc.
        addLabel(b, {
            x: cx + mm(pcbT / 2 + labelT + 0.02), y: mm((labelY0 + labelY1) / 2), z: mm((labelZ0 + labelZ1) / 2),
            w: mm(labelZ1 - labelZ0), h: mm(labelY1 - labelY0),
            axis: 'x', dir: 1, px: 1024, draw: drawSodimmLabel
        });
    }
}

// Slot SODIMM : rail étroit de 71,2 mm, levier bleu à chaque extrémité et ergot du détrompeur.
function addSodimmSlot(b, xMm, moving) {
    const cx = mm(xMm);
    addBox(b, cx, mm(-16.2), 0, mm(4.6), mm(4.6), mm(71.2), P.slate);
    addBox(b, cx, mm(-13.95), 0, mm(4.9), mm(0.4), mm(72.2), P.slate2);
    // Leviers de verrouillage : ils dépassent de 2,7 mm au plus du bout de la SODIMM (bord à ±37,5 mm).
    for (const sz of [-36.2, 36.2]) {
        b.layer(moving ? (sz < 0 ? 'clipA' : 'clipB') : null);
        addBox(b, cx, mm(-12.6), mm(sz), mm(4.6), mm(11.8), mm(2.6), P.blue);
        addBox(b, cx, mm(-7.2), mm(sz - Math.sign(sz) * 0.6), mm(3.0), mm(0.8), mm(1.2), P.sky);
        addBox(b, cx, mm(-16.2), mm(sz), mm(4.8), mm(0.9), mm(2.6), P.blue2);
    }
    b.layer(null);
    addBox(b, cx, mm(-13.0), mm(-4.0), mm(1.6), mm(1.2), mm(1.6), P.blue2);
}

function sceneRam(mode) {
    const b = new Builder();
    if (mode === 'sodimm') {
        // Pièces déclarées AVANT la géométrie : chaque maillage reçoit la bonne pièce.
        b.part('chips', 'Puces mémoire (DRAM)', "Chaque puce noire est un circuit de mémoire. Sur une SODIMM, elles sont visibles sur les deux faces du PCB (8 Go, 16 Go, 24 Go… par barrette).", [mm(-8), mm(-5), mm(-20)]);
        b.part('heat', 'PCB sans dissipateur', "Une SODIMM est nue : ni dissipateur ni RGB. Sa taille réduite (69,6 × 30 mm) lui permet d'entrer dans un ordinateur portable ou un mini-PC.", [mm(-8), mm(12), mm(-25)]);
        b.part('label', 'Étiquette technique', "Elle indique la capacité, la génération (DDR4 ou DDR5), la fréquence et la latence. Vérifie le format avant d'acheter : SODIMM pour un portable, DIMM pour un PC fixe.", [mm(8), mm(10), mm(18)]);
        b.part('conn', 'Doigts dorés et détrompeur', "Les contacts s'enfilent dans le slot SODIMM, incliné puis abaissé. L'encoche du détrompeur empêche de l'enfoncer à l'envers.", [mm(8), mm(-14), mm(28)]);
        b.part('spd', 'Puce SPD et PMIC', "La puce SPD garde les réglages de la barrette (fréquence, latence, profil XMP ou EXPO). Sur DDR5, le PMIC régule la tension directement sur la barrette.", [mm(-8), mm(9), mm(-21)]);
        b.part('dual', 'Deux barrettes SODIMM', "Deux barrettes identiques (même capacité, même fréquence) activent le dual channel sur les portables qui ont deux slots accessibles.", [mm(-8), mm(-17), mm(-30)]);
        addSodimm(b, -8, false);
        b.layer('mod2');
        addSodimm(b, 8, true);
        b.layer(null);
        b.part('dual');
        addSodimmSlot(b, -8);
        addSodimmSlot(b, 8, true);
        return { b };
    }
    b.part('chips', 'Puces mémoire (DRAM)', "Les puces sont soudées sur le PCB, sous le dissipateur. Plus de puces = plus de capacité (16, 32, 48 Go…).", [mm(-40), mm(-8), mm(-20)]);
    b.part('heat', 'Dissipateur et RGB', "Le dissipateur en aluminium évite la surchauffe. La barre lumineuse RGB se pilote par logiciel.", [mm(0), mm(20), mm(30)]);
    b.part('label', 'Étiquette technique', "La référence, la capacité, la fréquence (ex. DDR5-6000) et les latences (CL30…) y sont inscrites.", [mm(16), mm(7), mm(21)]);
    b.part('conn', 'Doigts dorés et détrompeur', "Le connecteur s'enfiche dans le slot DIMM : encoche et détrompeur évitent de le monter à l'envers.", [mm(-13), mm(-13), mm(45)]);
    b.part('dual', 'Installation en dual channel', "Monte les barrettes par paires sur les bons slots (souvent A2 et B2) pour activer le dual channel : le débit théorique est doublé.", [mm(-13), mm(-18), mm(-30)]);
    // Deux barrettes espacées de 26 mm (slots A2 et B2 d'une carte mère à 4 slots).
    addDimm(b, -13, false, 'mod1', 'c1');
    addDimm(b, 13, true, 'mod2', 'c2');
    b.part('dual');
    addDimmSlot(b, -13);
    addDimmSlot(b, 13, true);
    return { b };
}

// Couches : le dissipateur se soulève pour montrer les puces ; la deuxième barrette et les
// loquets de son slot bougent pendant « Insérer une barrette ».
function ramLayers(mode) {
    const so = mode === 'sodimm', z = so ? 36.2 : 68;
    const movers = {
        clipA: { pivot: [0, mm(-18), mm(-z)], axis: [1, 0, 0] },
        clipB: { pivot: [0, mm(-18), mm(z)], axis: [1, 0, 0] }
    };
    if (so) return {
        order: ['base', 'mod2'], movers: { ...movers, mod2: { pivot: [mm(8), mm(-14), 0], axis: [0, 0, 1] } },
        map: { chips: 'base', heat: 'base', label: 'mod2', conn: 'base', spd: 'base', dual: 'base' },
        open: { mod2: [0, mm(26), 0] }, reveal: { label: [] }
    };
    // Vue décomposée : les barrettes sortent des slots, leurs deux coques s'ouvrent de chaque côté.
    const open = {}, set = n => ['mod' + n, 'c' + n + 'L', 'c' + n + 'R', 'c' + n + 'T'];
    for (const [n, s] of [[1, -1], [2, 1]]) {
        const x = s * 17, y = 25;
        open['mod' + n] = [mm(x), mm(y), 0];
        open['c' + n + 'L'] = [mm(x - 13), mm(y), 0];
        open['c' + n + 'R'] = [mm(x + 13), mm(y), 0];
        open['c' + n + 'T'] = [mm(x), mm(y + 15), 0];
    }
    return {
        order: ['base', ...set(1), ...set(2)], movers, solo: true, open,
        map: { chips: 'mod2', heat: 'c2T', label: 'c2R', conn: 'mod2', dual: 'base' },
        reveal: { chips: [...set(1), ...set(2)], heat: [...set(1), ...set(2)], label: set(2), conn: set(2), dual: [] }
    };
}

function ramActions(mode) {
    const so = mode === 'sodimm', up = mm(so ? 24 : 36), tilt = so ? -0.45 : 0;
    const move = [[0.9, 0, 0, 0, 0], [2.0, 0, up, 0, tilt], [3.4, 0, up, 0, tilt], [4.8, 0, 0, 0, tilt], [5.6, 0, 0, 0, 0]];
    const clip = s => [[0, 0, 0, 0, 0], [0.8, 0, 0, 0, s * 0.42], [5.4, 0, 0, 0, s * 0.42], [5.9, 0, 0, 0, 0]];
    return [{
        label: 'Insérer une barrette', title: 'Voir la pose d\'une barrette de RAM',
        seq: {
            dur: 8, cam: [so ? 1.3 : 1.25, up * 0.45],
            tracks: { mod2: move, c2L: move, c2R: move, c2T: move, clipA: clip(-1), clipB: clip(1) },
            light: [[2.0, 3.4, ['conn']]],
            say: [
                [0, '1. Ouvre les loquets du slot.'],
                [1.8, '2. Aligne l\'encoche avec le repère du slot.'],
                [3.4, so ? '3. Glisse la barrette en biais dans le slot.' : '3. Appuie bien droit, des deux côtés.'],
                [5.0, so ? '4. Rabats-la jusqu\'au clic des loquets.' : '4. Les loquets se referment : clic !']
            ]
        }
    }];
}

export const meta = {
        build: m => sceneRam(m), defaultMode: 'dimm',
        toggle: { a: 'dimm', b: 'sodimm', initial: 'Voir une SODIMM (portable)', alt: 'Voir une DIMM (PC fixe)', title: 'Basculer entre RAM DIMM (PC fixe) et SODIMM (portable)' },
        aria: 'Deux barrettes de mémoire RAM en 3D, au format DIMM pour PC fixe ou SODIMM pour ordinateur portable : dissipateur avec vis et barre RGB, puces DRAM, étiquette, contacts dorés, encoche du détrompeur et puce SPD.',
        yaw: -0.42, pitch: 0.3, zoom: 1.24, autoRotate: false, speed: 0.12,
        layers: ramLayers, actions: ramActions,
        title: 'Lire une barrette de RAM : DIMM (PC fixe) ou SODIMM (portable)',
        extra: '<div class="mini-rows"><p class="mini-title">Latence réelle = CL × 2000 ÷ fréquence</p><div class="mini-bar"><span>DDR5-6000 CL30</span><i style="width:80%"></i><b>10,0 ns</b></div><div class="mini-bar"><span>DDR5-6000 CL36</span><i class="soft" style="width:96%"></i><b>12,0 ns</b></div><div class="mini-bar"><span>DDR4-3200 CL16</span><i style="width:80%"></i><b>10,0 ns</b></div><p class="mini-foot">Plus le chiffre est bas, plus la RAM répond vite.</p><p><b>XMP / EXPO :</b> le profil rapide est enregistré dans la puce SPD de la barrette. Active-le dans le BIOS pour atteindre la fréquence annoncée.</p></div>'
    };
export default { meta };
