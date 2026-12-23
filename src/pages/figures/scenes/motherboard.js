/* Scene 3D "motherboard" de la documentation HelPConfig.
   Carte mere ATX vue de dessus, 1 unite = 100 mm, en portrait comme dans un boitier :
   - x : de l'arriere (bord gauche, -x) vers l'avant (+x) -> 244 mm (ATX : 9,6 pouces) ;
   - z : du haut du boitier (haut de l'image, -z) vers le bas (+z) -> 305 mm (ATX : 12 pouces) ;
   - y : hauteur au-dessus du PCB.
   Implantation calquee sur une vraie carte ATX (type MSI MPG X570 Gaming Plus) :
   connecteur E/S le long du bord arriere (305 mm), deux 8 broches EPS sur le bord haut,
   radiateur VRM en haut et a gauche du socket, socket CPU au centre-gauche, quatre slots
   DIMM verticaux a droite du socket, 24 broches sur le bord droit, ports SATA sur le bord
   droit plus bas, slots PCIe horizontaux, radiateur du chipset et pile CMOS en bas a droite,
   zone audio isolee en bas a gauche, en-tetes de facade le long du bord bas. */
import { Builder, addBox, addCyl, addSeg, addLabel } from '../engine.js';
import { P, decalXN, decalY, decalDiscY } from '../palette.js';

const TOP = 0.05;          // face superieure du PCB (PCB de 1,6 mm : y 0,034..0,050)
const PCB_W = 2.44;        // 244 mm de profondeur (arriere -> avant)
const PCB_D = 3.05;        // 305 mm de haut (haut -> bas)
const HW = PCB_W / 2;
const HD = PCB_D / 2;

// Serigraphie : texte blanc casse pose sur le PCB (face +y), dessine sur un canvas 2D.
// w = largeur du texte en unites (1 = 100 mm) ; h deduite du nombre de caracteres.
const SILK = '#F1F5F9';
function silk(b, text, x, z, w, opts = {}) {
    const h = opts.h || Math.max(0.022, w / Math.max(1.8, text.length * 0.64 / 0.72));
    addLabel(b, {
        x: opts.x != null ? opts.x : x,
        y: opts.y != null ? opts.y : TOP + 0.0018,
        z,
        w, h,
        axis: opts.axis || 'y',
        dir: opts.dir == null ? 1 : opts.dir,
        rot: opts.rot || 0,
        px: opts.px || 512,
        transparent: true,
        draw(ctx, W, H) {
            ctx.clearRect(0, 0, W, H);
            ctx.fillStyle = opts.ink || SILK;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const weight = opts.weight || 700;
            const family = '"Segoe UI", Arial, sans-serif';
            let size = Math.floor(H * (opts.fill || 0.72));
            if ('letterSpacing' in ctx) ctx.letterSpacing = Math.max(0, Math.round(size * 0.04)) + 'px';
            ctx.font = `${weight} ${size}px ${family}`;
            const maxW = W * 0.94;
            const mw = ctx.measureText(text).width;
            if (mw > maxW) {
                size = Math.max(6, Math.floor(size * maxW / mw));
                if ('letterSpacing' in ctx) ctx.letterSpacing = Math.max(0, Math.round(size * 0.04)) + 'px';
                ctx.font = `${weight} ${size}px ${family}`;
            }
            ctx.fillText(text, W / 2, H / 2 + size * 0.04);
        }
    });
}

// Bande decoratrice inclinee posee a plat sur le PCB (face +y)
function slantY(b, xc, zc, w, len, slant, y, color) {
    b.poly([
        [xc - w / 2 - slant / 2, y, zc - len / 2],
        [xc + w / 2 - slant / 2, y, zc - len / 2],
        [xc + w / 2 + slant / 2, y, zc + len / 2],
        [xc - w / 2 + slant / 2, y, zc + len / 2]
    ], color, { decal: true });
}

function sceneMotherboard() {
    const b = new Builder();

    /* ============================================================
       PCB ATX 244 x 305 mm, serigraphie, pistes et 9 points de fixation
       ============================================================ */
    b.part('atx', 'Format ATX et fixations', "La carte mère ATX mesure 244 mm de profondeur (de l'arrière vers l'avant) sur 305 mm de haut. Elle se fixe au boîtier par 9 points (vis sur entretoises). Le format doit correspondre au boîtier (ATX, mATX, ITX).", [-1.05, 0.14, 1.38]);
    addBox(b, 0, TOP - 0.008, 0, PCB_W, 0.016, PCB_D, P.pcb);              // PCB de 1,6 mm : y 0,034..0,050

    // Liseres de serigraphie sur le pourtour
    decalY(b, 0, TOP + 0.0006, -HD + 0.035, PCB_W - 0.06, 0.016, P.board2);
    decalY(b, 0, TOP + 0.0006, HD - 0.035, PCB_W - 0.06, 0.016, P.board2);
    decalY(b, -HW + 0.035, TOP + 0.0006, 0, 0.016, PCB_D - 0.06, P.board2);
    decalY(b, HW - 0.035, TOP + 0.0006, 0, 0.016, PCB_D - 0.06, P.board2);

    // Pistes du PCB (fines lignes plus claires)
    // Socket -> memoire (traverse entre le socket et les slots DIMM)
    for (let i = 0; i < 6; i++) {
        decalY(b, 0.505, TOP + 0.0008, -0.80 + i * 0.055, 0.10, 0.010, P.board2);
    }
    // Memoire -> 24 broches (le long du bord droit)
    for (let i = 0; i < 4; i++) {
        decalY(b, 1.005 + i * 0.020, TOP + 0.0008, -0.56, 0.010, 0.46, P.board2);
    }
    // Socket -> PCIe x16 (pistes verticales sous le socket)
    for (let i = 0; i < 6; i++) {
        decalY(b, -0.20 + i * 0.09, TOP + 0.0008, 0.40, 0.012, 0.05, P.board2);
    }
    // Chipset -> SATA et chipset -> en-tetes du bas
    for (let i = 0; i < 4; i++) {
        decalY(b, 1.005, TOP + 0.0008, 0.50 + i * 0.075, 0.07, 0.010, P.board2);
    }
    for (let i = 0; i < 3; i++) {
        decalY(b, 0.52 + i * 0.14, TOP + 0.0008, 1.33, 0.012, 0.05, P.board2);
    }
    // Longues pistes discretes entre le socket et le bas de carte
    for (let i = 0; i < 4; i++) {
        decalY(b, -0.66 + i * 0.16, TOP + 0.0008, 0.86, 0.012, 0.20, P.board2);
    }
    // Pistes de la zone audio (en bas a gauche)
    for (let i = 0; i < 3; i++) {
        decalY(b, -1.12, TOP + 0.0008, 0.90 + i * 0.05, 0.07, 0.010, P.board2);
    }

    // 9 points de fixation ATX : bague metal + trou
    const mounts = [
        [-1.14, -1.44], [0.44, -1.44], [1.14, -1.44],
        [-1.14, 0.35], [0.44, 0.10], [1.14, 0.10],
        [-1.14, 1.44], [0.44, 1.44], [1.14, 1.44]
    ];
    for (const [hx, hz] of mounts) {
        decalDiscY(b, hx, TOP + 0.0012, hz, 0.075, 14, P.silver);
        decalDiscY(b, hx, TOP + 0.0018, hz, 0.042, 12, P.black);
        decalDiscY(b, hx, TOP + 0.0024, hz, 0.020, 8, P.steel);
    }

    /* ============================================================
       Blindage E/S (bord arriere gauche) et ports arriere
       ============================================================ */
    b.part('io', 'Blindage E/S', "Les ports arrière (USB, Ethernet, audio, vidéo) sont regroupés dans le blindage E/S, côté arrière du boîtier. Ils sont directement reliés au processeur ou au chipset.", [-1.00, 0.46, -0.62]);
    // Caisson du blindage E/S : x -1,22..-0,78, z -1,50..0,20, y 0,05..0,41
    addBox(b, -1.00, 0.230, -0.65, 0.44, 0.360, 1.70, P.dark);
    // Couvercle metallique (158 x 44 mm avec le caisson) et aretes claires
    addBox(b, -1.00, 0.428, -0.65, 0.45, 0.036, 1.72, P.slate);
    decalY(b, -1.00, 0.4472, -0.65, 0.06, 1.62, P.blue);                   // filet bleu sur le dessus
    decalY(b, -1.075, 0.4472, -0.65, 0.026, 1.60, P.silver);               // arete claire
    decalY(b, -0.925, 0.4472, -0.65, 0.026, 1.60, P.silver);
    // Bandes decoratives inclinees du capot (partie avant du blindage, z > -0.20)
    for (let i = 0; i < 5; i++) {
        slantY(b, -1.06 + i * 0.035, -0.08 + i * 0.05, 0.10, 0.10, 0.10, 0.4476, i % 2 ? P.blue2 : P.board2);
    }
    // Nervures du blindage sur le dessus du caisson
    for (const rx of [-1.11, -0.89]) {
        addBox(b, rx, 0.452, -0.65, 0.028, 0.016, 1.44, P.slate2);
    }
    // Ouies de ventilation sur le flanc du capot (cote avant, z > 0.05)
    for (let i = 0; i < 4; i++) {
        addBox(b, -1.005, 0.30, 0.03 + i * 0.04, 0.26, 0.012, 0.020, P.black);
    }

    // Ports sur la face arriere (x = -1,2208, regardent vers -x)
    const px = -1.2208;
    const usbA = (y, z, tongue) => {
        decalXN(b, px, y, z, 0.105, 0.105, P.silver);
        decalXN(b, px - 0.0006, y, z, 0.072, 0.082, P.black);
        decalXN(b, px - 0.0012, y, z, 0.024, 0.066, tongue || P.blue2);
    };
    const usbC = (y, z) => {
        decalXN(b, px, y, z, 0.064, 0.098, P.silver);
        decalXN(b, px - 0.0006, y, z, 0.040, 0.070, P.black);
        decalXN(b, px - 0.0012, y, z, 0.018, 0.050, P.slate2);
    };
    const videoPort = (y, z, color) => {
        decalXN(b, px, y, z, 0.115, 0.145, P.silver);
        decalXN(b, px - 0.0006, y, z, 0.085, 0.112, P.black);
        decalXN(b, px - 0.0012, y - 0.018, z, 0.020, 0.085, color);
    };
    const audioJack = (y, z, color) => {
        decalXN(b, px, y, z, 0.088, 0.088, P.gold);
        decalXN(b, px - 0.0006, y, z, 0.064, 0.064, P.black);
        decalXN(b, px - 0.0012, y, z, 0.030, 0.030, color);
    };

    // Rangee haute (y = 0,32) : USB-C, USB-A, HDMI, DisplayPort, USB-A rouge, Ethernet, USB-C, USB
    usbC(0.32, -1.320);
    usbA(0.32, -1.210, P.blue2);
    usbA(0.32, -1.100, P.blue2);
    videoPort(0.32, -0.960, P.steel);
    videoPort(0.32, -0.820, P.blue);
    usbA(0.32, -0.680, P.red);
    usbA(0.32, -0.570, P.blue2);
    // RJ45 Ethernet
    decalXN(b, px, 0.32, -0.415, 0.135, 0.165, P.silver);
    decalXN(b, px - 0.0006, 0.32, -0.415, 0.095, 0.125, P.black);
    decalXN(b, px - 0.0012, 0.273, -0.415, 0.016, 0.100, P.gold);
    decalXN(b, px - 0.0012, 0.34, -0.372, 0.045, 0.022, P.gold);
    decalXN(b, px - 0.0012, 0.34, -0.458, 0.045, 0.022, P.gold);
    usbC(0.32, -0.230);
    usbA(0.32, -0.115, P.blue2);
    // Rangee basse (y = 0,165) : USB et cinq jacks audio plaques or
    usbA(0.165, -1.320, P.blue2);
    usbC(0.165, -1.210);
    usbA(0.165, -1.100, P.blue2);
    usbC(0.165, -0.990);
    usbA(0.165, -0.875, P.blue2);
    audioJack(0.165, -0.720, P.blue2);
    audioJack(0.165, -0.610, P.red);
    audioJack(0.165, -0.500, P.pale);
    audioJack(0.165, -0.390, P.blue2);
    audioJack(0.165, -0.280, P.red);
    // Deux connecteurs d'antenne Wi-Fi (SMA dores) aux coins et bouton BIOS Flashback
    addCyl(b, -1.235, 0.40, -1.47, 0.034, 0.030, 'x', P.gold, { n: 14, capColor: P.gold2 });
    addCyl(b, -1.235, 0.40, 0.17, 0.034, 0.030, 'x', P.gold, { n: 14, capColor: P.gold2 });
    decalXN(b, px, 0.38, -1.40, 0.052, 0.052, P.slate2);
    decalXN(b, px - 0.0006, 0.38, -1.40, 0.030, 0.030, P.blue2);
    // Legende des ports sur le dessus du capot du blindage E/S
    const legendY = 0.4474;
    silk(b, 'USB-C', -1.20, -1.320, 0.090, { y: legendY, px: 256, fill: 0.80 });
    silk(b, 'USB', -1.20, -1.155, 0.075, { y: legendY, px: 256, fill: 0.80 });
    silk(b, 'HDMI', -1.20, -0.960, 0.090, { y: legendY, px: 256, fill: 0.80 });
    silk(b, 'DP', -1.20, -0.820, 0.050, { y: legendY, px: 256, fill: 0.80 });
    silk(b, 'LAN', -1.18, -0.415, 0.072, { y: legendY, px: 256, fill: 0.80 });
    silk(b, 'USB-C', -1.20, -0.230, 0.090, { y: legendY, px: 256, fill: 0.80 });

    /* ============================================================
       Etages d'alimentation (VRM) : radiateurs en L + bobines
       ============================================================ */
    b.part('vrm', 'Étages d\'alimentation (VRM)', "Les radiateurs VRM refroidissent les étages qui transforment le 12 V en tension stable pour le processeur. Plus il y en a, mieux c'est pour un CPU puissant.", [0.02, 0.40, -1.35]);
    b.layer('vrmHeat');
    // Radiateur du haut (au-dessus du socket, a droite des deux 8 broches EPS)
    addBox(b, 0.02, 0.195, -1.345, 0.82, 0.290, 0.29, P.slate);           // x -0,39..0,43, z -1,49..-1,20, y 0,05..0,34
    for (let i = 0; i < 7; i++) {
        addBox(b, -0.33 + i * 0.116, 0.355, -1.345, 0.072, 0.030, 0.27, P.slate2);
    }
    addBox(b, 0.02, 0.195, -1.196, 0.80, 0.260, 0.010, P.blue);            // liseré bleu sur la face côté socket
    // Caloduc en cuivre le long des ailettes du radiateur du haut
    addSeg(b, [-0.37, 0.376, -1.345], [0.41, 0.376, -1.345], 0.018, P.gold2, 10);
    // Vis de fixation du radiateur du haut
    for (const [sx, sz] of [[-0.37, -1.47], [0.41, -1.47], [-0.37, -1.22], [0.41, -1.22]]) {
        decalDiscY(b, sx, 0.3718, sz, 0.022, 10, P.silver);
        decalDiscY(b, sx, 0.3724, sz, 0.010, 8, P.slate2);
    }
    // Radiateur de gauche (entre le blindage E/S et le socket)
    addBox(b, -0.64, 0.180, -0.64, 0.24, 0.260, 1.12, P.slate);            // x -0,76..-0,52, z -1,20..-0,08, y 0,05..0,31
    for (let i = 0; i < 6; i++) {
        addBox(b, -0.64, 0.325, -1.12 + i * 0.185, 0.20, 0.030, 0.070, P.slate2);
    }
    addSeg(b, [-0.64, 0.346, -1.14], [-0.64, 0.346, -0.12], 0.016, P.gold2, 10);
    addBox(b, -0.516, 0.290, -0.64, 0.012, 0.022, 1.00, P.blue);           // liseré bleu côté socket
    for (const [sx, sz] of [[-0.64, -1.17], [-0.64, -0.12]]) {
        decalDiscY(b, sx, 0.3458, sz, 0.022, 10, P.silver);
        decalDiscY(b, sx, 0.3464, sz, 0.010, 8, P.slate2);
    }
    b.layer(null);
    // Transistors (MOSFET) cachés sous les radiateurs.
    for (let i = 0; i < 6; i++) addBox(b, -0.30 + i * 0.128, 0.066, -1.33, 0.085, 0.030, 0.085, P.chip);
    for (let i = 0; i < 6; i++) addBox(b, -0.64, 0.066, -1.08 + i * 0.176, 0.085, 0.030, 0.085, P.chip);
    addBox(b, 0.02, 0.0705, -1.24, 0.74, 0.012, 0.05, P.ice);
    // Bobines (chokes) entre le radiateur du haut et le socket
    for (let i = 0; i < 6; i++) {
        const cx = -0.24 + i * 0.12;
        addBox(b, cx, 0.092, -1.11, 0.085, 0.084, 0.085, P.chip);
        decalY(b, cx, 0.1352, -1.11, 0.048, 0.048, P.steel);
    }
    // Condensateurs solides entre la rangee de bobines et le socket
    for (let i = 0; i < 5; i++) {
        addCyl(b, -0.18 + i * 0.13, 0.074, -1.04, 0.022, 0.048, 'y', P.slate, { n: 8, capColor: P.silver });
    }
    // Colonne de bobines entre le radiateur de gauche et le socket
    for (let i = 0; i < 5; i++) {
        const cz = -0.88 + i * 0.13;
        addBox(b, -0.46, 0.092, cz, 0.085, 0.084, 0.085, P.chip);
        decalY(b, -0.46, 0.1352, cz, 0.048, 0.048, P.steel);
    }
    // Condensateurs solides et MOSFET entre ces bobines et le socket
    for (let i = 0; i < 5; i++) {
        const cz = -0.86 + i * 0.14;
        addCyl(b, -0.375, 0.074, cz, 0.022, 0.048, 'y', P.slate, { n: 8, capColor: P.silver });
        addBox(b, -0.405, 0.062, cz - 0.065, 0.050, 0.024, 0.030, P.chip);
    }

    /* ============================================================
       Socket processeur (AM5 / LGA) et levier
       ============================================================ */
    b.part('socket', 'Socket processeur', "Le socket reçoit le CPU. Son nom (AM5, LGA1851…) doit correspondre à celui du processeur choisi. Le levier métallique verrouille le processeur.", [0.06, 0.26, -0.48]);
    const SX = 0.06, SZ = -0.48;
    addBox(b, SX, 0.085, SZ, 0.62, 0.070, 0.62, P.dark);                   // support : y 0,05..0,12
    addBox(b, SX, 0.135, SZ, 0.76, 0.030, 0.76, P.steel);                  // cadre de retention : y 0,12..0,15
    addBox(b, SX, 0.160, SZ, 0.44, 0.022, 0.44, P.silver);                 // plaque a contacts (40 x 40 mm) : y 0,149..0,171
    decalY(b, SX, 0.1722, SZ, 0.40, 0.40, P.pale);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        decalY(b, SX + (i - 3.5) * 0.046, 0.1728, SZ + (j - 3.5) * 0.046, 0.028, 0.028, P.gold);
    }
    for (const [cx, cz] of [[SX - 0.355, SZ - 0.355], [SX + 0.355, SZ - 0.355], [SX - 0.355, SZ + 0.355], [SX + 0.355, SZ + 0.355]]) {
        decalDiscY(b, cx, 0.1508, cz, 0.034, 10, P.slate2);               // tetes de vis du cadre
    }
    // Reperes d'orientation du socket (triangle en coin et encoche de detrompeur)
    decalY(b, SX - 0.32, 0.1512, SZ - 0.32, 0.055, 0.055, P.blue2);
    decalY(b, SX - 0.32, 0.1518, SZ - 0.32, 0.028, 0.028, P.pale);
    decalY(b, SX - 0.33, 0.1512, SZ + 0.02, 0.020, 0.12, P.pale);
    // Supports noirs du cadre de retention (haut et bas du socket, comme sur une vraie carte)
    for (const dz of [-0.475, 0.475]) {
        addBox(b, SX, 0.100, SZ + dz, 0.68, 0.110, 0.100, P.chip);
        decalDiscY(b, SX - 0.29, 0.1568, SZ + dz, 0.030, 10, P.slate2);
        decalDiscY(b, SX + 0.29, 0.1568, SZ + dz, 0.030, 10, P.slate2);
        decalDiscY(b, SX - 0.29, 0.1574, SZ + dz, 0.014, 8, P.silver);
        decalDiscY(b, SX + 0.29, 0.1574, SZ + dz, 0.014, 8, P.silver);
    }
    // Levier : tige horizontale plaque contre le bord droit du socket, crochet en haut, poignee en bas
    addBox(b, SX + 0.405, 0.180, SZ, 0.026, 0.030, 0.560, P.steel);
    addBox(b, SX + 0.405, 0.180, SZ - 0.265, 0.100, 0.032, 0.040, P.steel);
    addBox(b, SX + 0.415, 0.180, SZ + 0.320, 0.060, 0.040, 0.095, P.slate2);
    addCyl(b, SX + 0.405, 0.180, SZ + 0.320, 0.026, 0.030, 'x', P.slate2, { n: 10, capColor: P.silver });
    // Serigraphie « CPU » entre le socket et les slots memoire
    silk(b, 'CPU', 0.515, -0.90, 0.08, { h: 0.036 });

    /* ============================================================
       Quatre slots memoire DIMM (DDR5), a droite du socket
       ============================================================ */
    b.part('ram', 'Slots mémoire (DIMM)', "Quatre slots DIMM pour la RAM fixe du PC de bureau : deux barrettes suffisent pour le jeu. Les languettes bleues et grises guident le montage en dual channel. Les barrettes SODIMM des portables ne rentrent pas ici.", [0.78, 0.20, -0.62]);
    const slotX = [0.60, 0.71, 0.82, 0.93];
    for (let i = 0; i < 4; i++) {
        const sx = slotX[i];
        addBox(b, sx, 0.082, -0.62, 0.058, 0.064, 1.30, P.dark);          // corps du slot : y 0,05..0,114, z -1,27..0,03
        decalY(b, sx, TOP + 0.0652, -0.62, 0.034, 1.16, i % 2 ? P.slate2 : P.blue);
        decalY(b, sx, TOP + 0.0658, -0.78, 0.044, 0.075, P.pale);         // encoche de detrompeur
        addBox(b, sx, 0.125, -1.303, 0.048, 0.150, 0.075, i % 2 ? P.light : P.sky);  // languette haute
        addBox(b, sx, 0.125, 0.063, 0.048, 0.150, 0.075, i % 2 ? P.light : P.sky);   // languette basse
        decalY(b, sx, 0.2010, -1.303, 0.030, 0.045, P.slate2);
        decalY(b, sx, 0.2010, 0.063, 0.030, 0.045, P.slate2);
        silk(b, String(i + 1), sx, -1.375, 0.045, { h: 0.034 });
    }
    // Serigraphie « DDR5 » a cote des slots memoire
    silk(b, 'DDR5', 0.50, 0.24, 0.11, { h: 0.046 });
    // Etage d'alimentation memoire (bobines + condensateurs) entre le radiateur du haut et les slots
    for (const cz of [-1.16, -1.05]) {
        addBox(b, 0.49, 0.090, cz, 0.085, 0.080, 0.085, P.chip);
        decalY(b, 0.49, 0.1312, cz, 0.048, 0.048, P.steel);
    }
    for (const [cx, cz] of [[0.49, -0.93], [0.56, -0.93]]) {
        addCyl(b, cx, 0.074, cz, 0.022, 0.048, 'y', P.slate, { n: 8, capColor: P.silver });
    }

    /* ============================================================
       Emplacement M.2 2280 avec dissipateur (entre le socket et le PCIe x16)
       ============================================================ */
    b.part('m2', 'Emplacement M.2', "Le slot M.2 (clé M) reçoit un SSD NVMe au format 2280, posé à plat sur la carte mère : jusqu'à 14 Go/s et aucun câble. Le dissipateur métallique le recouvre et la vis maintient le SSD côté opposé au connecteur.", [-0.25, 0.18, 0.23]);
    // SSD M.2 posé dans son logement, visible quand le dissipateur se soulève.
    addBox(b, -0.27, 0.072, 0.235, 0.80, 0.010, 0.22, P.pcbBlack);
    for (const cx of [-0.52, -0.33, -0.10]) addBox(b, cx, 0.082, 0.235, 0.15, 0.012, 0.15, P.chip);
    b.layer('m2Heat');
    // Dissipateur metallique du M.2 : x -0,80..0,30, z 0,11..0,36, y 0,09..0,115
    addBox(b, -0.25, 0.102, 0.235, 1.10, 0.024, 0.25, P.slate);
    addBox(b, -0.25, 0.116, 0.235, 1.08, 0.006, 0.23, P.silver);           // plaque claire sur le dessus
    decalY(b, -0.25, 0.1198, 0.235, 1.02, 0.20, P.steel);
    // Bandes decoratives bleues posees sur le dissipateur
    for (let i = 0; i < 4; i++) {
        slantY(b, -0.68 + i * 0.08, 0.235, 0.045, 0.17, 0.06, 0.1202, i % 2 ? P.blue2 : P.blue);
    }
    for (let i = 0; i < 3; i++) {
        slantY(b, 0.02 + i * 0.07, 0.235, 0.040, 0.16, 0.05, 0.1202, i % 2 ? P.board2 : P.slate2);
    }
    // Vis du dissipateur (cote connecteur et cote oppose)
    for (const hx of [-0.72, 0.22]) {
        addCyl(b, hx, 0.122, 0.185, 0.026, 0.014, 'y', P.steel, { n: 12, capColor: P.slate2 });
        decalY(b, hx, 0.1294, 0.185, 0.024, 0.007, P.dark);
    }
    // Serigraphie « M.2_1 · 2280 » sur le dissipateur (entre les bandes decoratives)
    silk(b, 'M.2_1 · 2280', -0.30, 0.235, 0.50, { y: 0.1204, h: 0.038, ink: P.white });
    b.layer(null);
    // Connecteur M.2 (cle M) visible sous le bord avant du dissipateur et entretoise
    addBox(b, 0.285, 0.082, 0.235, 0.07, 0.060, 0.22, P.silver);
    for (let i = 0; i < 6; i++) decalY(b, 0.285, 0.1126, 0.15 + i * 0.034, 0.05, 0.018, P.gold);
    decalY(b, 0.285, 0.1132, 0.235, 0.06, 0.045, P.pale);
    // Entretoises intermediaires 2242 et 2260 sous le dissipateur
    for (const hx of [-0.55, -0.35]) {
        decalDiscY(b, hx, TOP + 0.0018, 0.335, 0.032, 12, P.silver);
        decalDiscY(b, hx, TOP + 0.0024, 0.335, 0.016, 10, P.slate2);
    }

    /* ============================================================
       Slots PCIe : x16 renforce, x1 et second x16 (comme sur la photo)
       ============================================================ */
    b.part('pcie', 'Slots PCIe', "Le slot PCIe x16 (renforcé en métal) accueille la carte graphique. Les autres slots servent aux cartes d'extension (Wi-Fi, son, stockage…).", [-0.30, 0.20, 0.49]);
    // PCIe x16 principal (renforce) : 89 mm de long, z = 0,49
    addBox(b, -0.295, 0.090, 0.49, 0.89, 0.080, 0.11, P.dark);
    addBox(b, -0.530, 0.091, 0.426, 0.40, 0.082, 0.026, P.steel);          // renfort cote haut
    addBox(b, -0.530, 0.091, 0.554, 0.40, 0.082, 0.026, P.steel);          // renfort cote bas
    addBox(b, -0.755, 0.091, 0.49, 0.030, 0.082, 0.154, P.steel);          // renfort extremite arriere
    decalY(b, -0.295, 0.1312, 0.49, 0.80, 0.052, P.black);
    for (let i = 0; i < 22; i++) {
        decalY(b, -0.680 + i * 0.036, 0.1318, 0.471, 0.022, 0.014, P.gold);
        if (i < 14) decalY(b, -0.680 + i * 0.036, 0.1318, 0.509, 0.022, 0.014, P.gold);
    }
    decalY(b, -0.540, 0.1324, 0.49, 0.030, 0.060, P.pale);                 // detrompeur
    addBox(b, 0.175, 0.105, 0.49, 0.050, 0.055, 0.12, P.slate2);           // loquet avant
    for (const [sx, sz] of [[-0.695, 0.426], [-0.365, 0.426], [-0.695, 0.554], [-0.365, 0.554]]) {
        decalDiscY(b, sx, 0.1322, sz, 0.018, 8, P.slate2);
    }
    // Petit slot PCIe x1 (25 mm) plus bas
    addBox(b, -0.615, 0.075, 1.07, 0.25, 0.050, 0.09, P.dark);
    decalY(b, -0.615, 0.1012, 1.07, 0.21, 0.04, P.black);
    for (let i = 0; i < 6; i++) decalY(b, -0.710 + i * 0.038, 0.1018, 1.07, 0.022, 0.014, P.gold);
    // Second x16 (cable en x4) : 89 mm lui aussi, en bas
    addBox(b, -0.295, 0.080, 1.285, 0.89, 0.060, 0.10, P.dark);
    decalY(b, -0.295, 0.1112, 1.285, 0.80, 0.046, P.black);
    for (let i = 0; i < 20; i++) decalY(b, -0.675 + i * 0.040, 0.1118, 1.285, 0.024, 0.014, P.gold);
    decalY(b, -0.540, 0.1124, 1.285, 0.030, 0.055, P.pale);
    addBox(b, 0.175, 0.095, 1.285, 0.045, 0.045, 0.11, P.slate2);
    // Serigraphies des slots PCIe
    silk(b, 'PCIE x16', -0.30, 0.393, 0.22, { h: 0.028 });
    silk(b, 'PCIE x1', -0.615, 0.985, 0.15, { h: 0.028 });
    silk(b, 'PCIE x16', -0.30, 1.19, 0.22, { h: 0.030 });
    // Petits condensateurs a droite du slot x16 principal
    for (const [cx, cz] of [[0.29, 0.49], [0.35, 0.49]]) {
        addCyl(b, cx, 0.070, cz, 0.020, 0.040, 'y', P.slate, { n: 8, capColor: P.silver });
    }

    /* ============================================================
       Chipset (PCH) : radiateur passif en bas a droite
       ============================================================ */
    b.part('chipset', 'Chipset (PCH)', "Le chipset gère les périphériques lents : SATA, USB, réseau. Son radiateur est souvent passif, sans ventilateur.", [0.71, 0.29, 0.68]);
    // Puce du chipset, cachée sous son radiateur.
    addBox(b, 0.71, 0.058, 0.68, 0.36, 0.016, 0.36, P.pcbGreen);
    addBox(b, 0.71, 0.072, 0.68, 0.18, 0.014, 0.16, P.steel);
    b.layer('chipHeat');
    addBox(b, 0.71, 0.105, 0.68, 0.50, 0.110, 0.56, P.slate);              // socle : y 0,05..0,16
    addBox(b, 0.71, 0.170, 0.68, 0.55, 0.020, 0.61, P.slate2);             // plaque : y 0,16..0,18
    // Ailettes du radiateur : y 0,18..0,25
    for (let i = 0; i < 7; i++) {
        addBox(b, 0.71, 0.215, 0.405 + i * 0.088, 0.51, 0.070, 0.034, P.steel);
    }
    // Pastille de marque posee sur le dessus des ailettes, avec le texte « PCH »
    addBox(b, 0.71, 0.256, 0.68, 0.26, 0.014, 0.15, P.navy);
    silk(b, 'PCH', 0.71, 0.68, 0.20, { y: 0.2638, h: 0.105, fill: 0.64, px: 384 });
    b.layer(null);
    // Serigraphie « CHIPSET » sur le PCB, a gauche du radiateur (texte vertical)
    silk(b, 'CHIPSET', 0.275, 0.68, 0.24, { h: 0.034, rot: Math.PI / 2 });
    b.layer('chipHeat');
    for (const [sx, sz] of [[0.475, 0.405], [0.945, 0.405], [0.475, 0.955], [0.945, 0.955]]) {
        decalDiscY(b, sx, 0.2588, sz, 0.022, 10, P.silver);
        decalDiscY(b, sx, 0.2594, sz, 0.010, 8, P.slate2);
    }
    b.layer(null);
    // Petit quartz et composants autour du chipset
    addBox(b, 0.40, 0.064, 0.60, 0.06, 0.028, 0.10, P.silver);
    decalY(b, 0.40, 0.0792, 0.60, 0.04, 0.07, P.light);
    for (const [cx, cz] of [[0.40, 0.82], [0.40, 0.92], [0.40, 1.04]]) {
        addCyl(b, cx, 0.070, cz, 0.020, 0.040, 'y', P.slate, { n: 8, capColor: P.silver });
    }

    /* ============================================================
       Alimentation : 24 broches (bord droit), deux 8 broches EPS (bord haut),
       connecteurs de ventilateurs et diodes de diagnostic
       ============================================================ */
    b.part('power', 'Connecteurs d\'alimentation', "Le 24 broches alimente la carte mère, les deux 8 broches (EPS) alimentent le processeur. Les deux viennent de l'alimentation.", [1.14, 0.32, -0.56]);
    // 24 broches : connecteur 2 x 12 (52 mm de long, 12,5 mm de haut), x 1,09..1,19, z -0,82..-0,30
    addBox(b, 1.14, 0.1125, -0.56, 0.10, 0.125, 0.52, P.dark);
    decalY(b, 1.14, 0.1762, -0.56, 0.082, 0.48, P.chip);
    for (let i = 0; i < 12; i++) {
        const pz = -0.78 + i * 0.040;
        decalY(b, 1.117, 0.1770, pz, 0.028, 0.026, P.gold);
        decalY(b, 1.163, 0.1770, pz, 0.028, 0.026, i === 9 ? P.red : P.gold);
    }
    addBox(b, 1.197, 0.125, -0.56, 0.020, 0.090, 0.070, P.slate2);         // clip de verrouillage
    silk(b, 'ATX_24P', 1.015, -0.56, 0.20, { h: 0.032, rot: Math.PI / 2 });
    silk(b, 'CPU_12V', -0.64, -1.31, 0.17, { h: 0.030 });
    silk(b, 'FAN', 1.015, -0.99, 0.15, { h: 0.030, rot: Math.PI / 2 });

    // Deux connecteurs 8 broches EPS (2 x 4) sur le bord haut : centres x -0,68 et -0,49, z -1,41
    for (const cx of [-0.68, -0.49]) {
        addBox(b, cx, 0.1075, -1.41, 0.17, 0.115, 0.10, P.dark);
        decalY(b, cx, 0.1658, -1.41, 0.15, 0.08, P.chip);
        for (let i = 0; i < 4; i++) for (const hz of [-0.032, 0.032]) {
            decalY(b, cx - 0.060 + i * 0.040, 0.1666, -1.41 + hz, 0.028, 0.022, P.gold);
        }
        addBox(b, cx, 0.1075, -1.353, 0.08, 0.070, 0.020, P.slate2);       // clip
    }
    // Connecteurs ventirad / pompe (4 broches) sur le bord droit, au-dessus du 24 broches
    for (const hz of [-1.10, -0.88]) {
        addBox(b, 1.12, 0.072, hz, 0.13, 0.044, 0.075, P.pcb2);
        for (let i = 0; i < 4; i++) decalY(b, 1.075 + i * 0.030, 0.0952, hz, 0.018, 0.045, P.gold);
        addBox(b, 1.185, 0.074, hz, 0.026, 0.052, 0.080, P.slate);
    }
    // Connecteur RGB (4 broches) pres du bord haut, a droite du dissipateur
    addBox(b, 0.66, 0.066, -1.44, 0.13, 0.032, 0.07, P.dark);
    for (let i = 0; i < 4; i++) decalY(b, 0.625 + i * 0.028, 0.0832, -1.44, 0.016, 0.044, i === 0 ? P.pale : P.gold);
    // Quatre diodes de diagnostic (CPU, DRAM, VGA, BOOT) sous le 24 broches
    const ledColors = [P.red, P.gold, P.blue2, P.pale];
    for (let i = 0; i < 4; i++) {
        addBox(b, 1.045, 0.060, -0.22 + i * 0.050, 0.030, 0.020, 0.030, ledColors[i]);
        decalY(b, 1.045, 0.0706, -0.22 + i * 0.050, 0.018, 0.018, P.white);
    }
    // Jumper Clear CMOS (3 broches)
    for (let i = 0; i < 3; i++) {
        addCyl(b, 1.035 + i * 0.035, 0.068, 0.02, 0.010, 0.036, 'y', P.gold, { n: 8 });
    }

    /* ============================================================
       Zone audio isolee (bas gauche)
       ============================================================ */
    b.part('audio', 'Zone audio', "La zone audio est isolée du reste de la carte pour éviter les parasites : puce audio dédiée et condensateurs plaqués or. Elle alimente les prises jack du panneau arrière.", [-1.05, 0.22, 1.08]);
    decalY(b, -1.04, TOP + 0.0012, 1.10, 0.32, 0.48, P.pcb2);              // plan de masse audio : x -1,20..-0,88, z 0,86..1,34
    decalY(b, -1.04, TOP + 0.0018, 0.86, 0.32, 0.012, P.blue2);
    decalY(b, -1.04, TOP + 0.0018, 1.34, 0.32, 0.012, P.blue2);
    decalY(b, -1.20, TOP + 0.0018, 1.10, 0.012, 0.48, P.blue2);
    decalY(b, -0.88, TOP + 0.0018, 1.10, 0.012, 0.48, P.blue2);
    // Puce audio et blindage
    addBox(b, -1.01, 0.074, 1.16, 0.12, 0.048, 0.12, P.chip);
    decalY(b, -1.01, 0.0988, 1.16, 0.08, 0.08, P.slate2);
    silk(b, 'CODEC', -1.01, 1.16, 0.10, { y: 0.0992, h: 0.052, fill: 0.62, px: 256 });
    // Serigraphie « AUDIO » dans la zone audio isolee
    silk(b, 'AUDIO', -1.07, 1.305, 0.14, { h: 0.036 });
    // Condensateurs audio plaques or
    addCyl(b, -1.13, TOP + 0.0475, 1.03, 0.042, 0.095, 'y', P.slate, { n: 14, capColor: P.gold });
    addCyl(b, -1.13, TOP + 0.0425, 1.18, 0.036, 0.085, 'y', P.slate, { n: 14, capColor: P.gold });
    addCyl(b, -0.95, TOP + 0.030, 1.03, 0.028, 0.060, 'y', P.slate, { n: 12, capColor: P.gold });
    // Deux petits amplis op
    addBox(b, -0.95, 0.066, 0.92, 0.07, 0.032, 0.07, P.chip);
    addBox(b, -0.95, 0.066, 1.28, 0.07, 0.032, 0.07, P.chip);

    /* ============================================================
       En-tetes et details : SATA, USB de facade, panneau avant, pile CMOS
       ============================================================ */
    b.part('headers', 'En-têtes et connecteurs internes', "Les connecteurs internes relient les disques SATA, les ports USB de façade, le bouton du boîtier, le casque et la pile CMOS qui garde l'heure et les réglages du BIOS.", [0.73, 0.18, 1.42]);
    // 4 ports SATA coudes sur le bord droit (z 0,50..0,80)
    for (let i = 0; i < 4; i++) {
        const pz = 0.530 + i * 0.080;
        addBox(b, 1.12, 0.078, pz, 0.16, 0.056, 0.060, P.pcb2);
        decalY(b, 1.12, 0.1070, pz, 0.13, 0.032, P.blue2);
        decalY(b, 1.12, 0.1076, pz - 0.010, 0.11, 0.010, P.black);
    }
    silk(b, 'SATA', 1.12, 0.44, 0.13, { h: 0.036 });
    // Connecteur USB-C de facade (Type-E) entre les slots memoire et le chipset
    addBox(b, 0.70, 0.085, 0.22, 0.12, 0.070, 0.10, P.dark);
    decalY(b, 0.70, 0.1212, 0.22, 0.085, 0.060, P.slate2);
    decalY(b, 0.70, 0.1218, 0.22, 0.050, 0.030, P.gold);
    silk(b, 'USB_E', 0.70, 0.315, 0.12, { h: 0.030 });
    // En-tete USB 3.0 interne vertical pres du chipset
    addBox(b, 0.38, 0.075, 1.06, 0.08, 0.050, 0.20, P.dark);
    for (let i = 0; i < 5; i++) decalY(b, 0.38, 0.1012, 0.98 + i * 0.04, 0.05, 0.018, P.gold);
    // Pile CMOS (bouton) : x 0,71, z 1,15
    addCyl(b, 0.71, 0.072, 1.15, 0.100, 0.044, 'y', P.silver, { n: 24, capColor: P.silver });
    decalDiscY(b, 0.71, 0.0960, 1.15, 0.082, 22, P.pale);
    decalDiscY(b, 0.71, 0.0966, 1.15, 0.048, 18, P.ice);
    decalDiscY(b, 0.71, 0.0972, 1.15, 0.020, 12, P.slate2);
    decalY(b, 0.71, 0.0978, 1.075, 0.040, 0.012, P.slate);
    decalY(b, 0.71, 0.0978, 1.225, 0.040, 0.012, P.slate);
    addBox(b, 0.71, 0.098, 1.045, 0.10, 0.014, 0.020, P.steel);
    addBox(b, 0.71, 0.098, 1.255, 0.10, 0.014, 0.020, P.steel);
    silk(b, 'BATT', 0.71, 1.30, 0.13, { h: 0.036 });
    // Serigraphies des en-tetes du bas
    silk(b, 'F_PANEL', -0.47, 1.355, 0.24, { h: 0.028 });
    silk(b, 'USB2', -0.06, 1.355, 0.12, { h: 0.028 });
    silk(b, 'TPM', 0.21, 1.355, 0.09, { h: 0.028 });
    silk(b, 'USB3', 0.73, 1.355, 0.12, { h: 0.028 });
    silk(b, 'FAN', 0.97, 1.355, 0.08, { h: 0.026 });
    // En-tete audio de facade (bas gauche)
    addBox(b, -0.89, 0.060, 1.42, 0.22, 0.022, 0.085, P.pcb2);
    for (let i = 0; i < 5; i++) for (const hz of [-0.021, 0.021]) {
        if (i === 3 && hz > 0) continue;
        decalY(b, -0.970 + i * 0.040, 0.0722, 1.42 + hz, 0.024, 0.024, P.gold);
    }
    // En-tete panneau avant (2 x 5 broches) : x -0,61..-0,33
    addBox(b, -0.47, 0.060, 1.42, 0.28, 0.022, 0.085, P.pcb2);
    for (let i = 0; i < 5; i++) for (const hz of [-0.021, 0.021]) {
        decalY(b, -0.570 + i * 0.050, 0.0722, 1.42 + hz, 0.026, 0.024, P.gold);
    }
    // En-tete USB 2.0 interne (x -0,18..0,06)
    addBox(b, -0.06, 0.062, 1.42, 0.24, 0.026, 0.085, P.dark);
    for (let i = 0; i < 5; i++) for (const hz of [-0.021, 0.021]) {
        decalY(b, -0.150 + i * 0.045, 0.0762, 1.42 + hz, 0.022, 0.022, P.gold);
    }
    // En-tete TPM (x 0,15..0,27)
    addBox(b, 0.21, 0.060, 1.42, 0.12, 0.022, 0.085, P.dark);
    for (let i = 0; i < 4; i++) for (const hz of [-0.021, 0.021]) {
        decalY(b, 0.180 + i * 0.020, 0.0722, 1.42 + hz, 0.012, 0.022, P.gold);
    }
    // En-tete USB 3.0 de facade (bleu) : x 0,56..0,90
    addBox(b, 0.73, 0.090, 1.43, 0.34, 0.080, 0.110, P.blue);
    decalY(b, 0.73, 0.1312, 1.43, 0.28, 0.052, P.ice);
    for (let i = 0; i < 10; i++) for (const hz of [-0.026, 0.026]) {
        if (i === 9 && hz < 0) continue;
        decalY(b, 0.585 + i * 0.030, 0.1320, 1.43 + hz, 0.016, 0.022, P.gold);
    }
    // En-tete ventilateur (4 broches) en bas a droite
    addBox(b, 0.97, 0.072, 1.42, 0.12, 0.044, 0.075, P.pcb2);
    for (let i = 0; i < 4; i++) decalY(b, 0.925 + i * 0.030, 0.0952, 1.42, 0.018, 0.045, P.gold);

    /* --- Petits composants et details sur le PCB (rattaches au PCB) --- */
    b.part('components', 'Petits composants CMS', "Condensateurs, résistances et petites puces sont soudés directement sur la carte mère. Ils filtrent l'alimentation et relient les circuits entre eux.", [0.27, 0.10, 0.68]);
    // Puce Super I/O entre le PCIe x16 et le bas de carte
    addBox(b, -0.02, 0.074, 0.70, 0.12, 0.032, 0.15, P.chip);
    decalY(b, -0.02, 0.0912, 0.70, 0.08, 0.10, P.slate2);
    silk(b, 'SIO', -0.02, 0.70, 0.08, { y: 0.0918, h: 0.060, fill: 0.60, px: 256 });
    // Double BIOS entre le socket et le bas de carte
    for (const cz of [0.85, 0.98]) {
        addBox(b, -0.10, 0.064, cz, 0.12, 0.028, 0.09, P.chip);
        decalY(b, -0.10, 0.0792, cz, 0.08, 0.05, P.slate2);
        silk(b, 'BIOS', -0.10, cz, 0.09, { y: 0.0804, h: 0.040, fill: 0.66, px: 256 });
    }
    // Puce reseau pres du chipset
    addBox(b, 0.10, 0.066, 0.78, 0.10, 0.032, 0.10, P.chip);
    decalY(b, 0.10, 0.0832, 0.78, 0.07, 0.06, P.slate2);
    silk(b, 'LAN', 0.10, 0.78, 0.08, { y: 0.0844, h: 0.044, fill: 0.64, px: 256 });
    // Petits circuits entre PCIe et chipset, et a droite du socket
    addBox(b, -0.40, 0.064, 0.70, 0.09, 0.028, 0.09, P.chip);
    decalY(b, -0.40, 0.0792, 0.70, 0.06, 0.05, P.slate2);
    addBox(b, -0.40, 0.064, 0.92, 0.08, 0.028, 0.08, P.chip);
    decalY(b, -0.40, 0.0792, 0.92, 0.05, 0.05, P.slate2);
    addBox(b, -0.55, 0.064, 0.74, 0.09, 0.028, 0.10, P.silver);
    decalY(b, -0.55, 0.0792, 0.74, 0.06, 0.07, P.light);
    // Petits condensateurs et resistances disperses dans les zones libres
    for (const [cx, cz] of [[-0.66, 0.62], [-0.66, 0.80], [-0.24, 0.60], [-0.24, 0.78], [0.10, 0.88], [0.33, 0.52], [0.98, 0.30], [0.98, 0.38], [0.52, 1.08], [0.50, 1.24], [0.90, 1.08], [0.94, 1.26], [-1.10, 0.58], [-1.00, 0.44]]) {
        addCyl(b, cx, 0.070, cz, 0.020, 0.040, 'y', P.slate, { n: 8, capColor: P.silver });
    }
    // Petits circuits dans la bande libre a gauche (entre le blindage E/S et la zone audio)
    addBox(b, -1.10, 0.064, 0.58, 0.09, 0.028, 0.10, P.chip);
    decalY(b, -1.10, 0.0792, 0.58, 0.06, 0.06, P.slate2);
    addBox(b, -0.98, 0.064, 0.42, 0.08, 0.028, 0.10, P.silver);
    decalY(b, -0.98, 0.0792, 0.42, 0.05, 0.06, P.light);
    // Quelques resistances CMS pres du socket et du chipset
    for (let i = 0; i < 4; i++) {
        addBox(b, -0.66 + i * 0.05, 0.058, 0.66, 0.036, 0.016, 0.022, P.slate2);
    }
    for (let i = 0; i < 4; i++) {
        addBox(b, 0.50 + i * 0.06, 0.058, 0.71, 0.036, 0.016, 0.022, P.slate2);
    }

    // Trajets montrés par « Suivre les données » (secondes de début et de fin de chaque étape).
    const way = (part, from, to, tone, pts) => { b.part(part); b.path(pts, P.blue, { when: 'seq', from, to, count: 5, speed: 0.55, tone }); };
    way('power', 0.4, 3.4, P.ledAmber, [[1.14, 0.30, -0.56], [0.95, 0.42, -1.00], [0.40, 0.48, -1.30], [0.02, 0.46, -1.25], [0.06, 0.24, -0.60]]);
    way('ram', 3.4, 6.4, P.blue2, [[0.10, 0.24, -0.48], [0.40, 0.36, -0.52], [0.76, 0.26, -0.56]]);
    way('pcie', 6.4, 9.4, P.ok2, [[0.04, 0.24, -0.38], [-0.05, 0.34, 0.10], [-0.30, 0.20, 0.49]]);
    way('m2', 9.4, 12.4, P.sky, [[-0.60, 0.18, 0.235], [-0.20, 0.24, 0.20], [0.02, 0.26, -0.40]]);
    way('chipset', 12.4, 15.4, P.purple, [[0.10, 0.24, -0.40], [0.42, 0.40, 0.20], [0.71, 0.32, 0.62]]);
    way('io', 15.4, 18.0, P.purple, [[0.66, 0.32, 0.66], [-0.10, 0.62, 0.20], [-1.00, 0.52, -0.50], [-1.30, 0.34, -0.65]]);
    return { b };
}

export const meta = {
    build: () => sceneMotherboard(),
    aria: 'Carte mère ATX en 3D (244 x 305 mm) : PCB, blindage E/S et ports arrière, étages VRM, socket processeur, quatre slots mémoire DIMM, emplacement M.2 avec dissipateur, slots PCIe, chipset, connecteurs d\'alimentation, zone audio et en-têtes internes.',
    yaw: 0, pitch: 1.0, zoom: 1.24, autoRotate: false, speed: 0.1,
    pulse: 0.012,
    layers: {
        order: ['atx', 'components', 'headers', 'audio', 'socket', 'ram', 'pcie', 'power', 'm2Heat', 'chipHeat', 'vrmHeat', 'io'],
        map: { vrm: 'atx', m2: 'atx', chipset: 'atx' },
        solo: true,
        open: {
            io: [0, 0.62, 0], vrmHeat: [0, 0.55, 0], socket: [0, 0.34, 0], ram: [0, 0.42, 0], m2Heat: [0, 0.36, 0], pcie: [0, 0.30, 0],
            chipHeat: [0, 0.45, 0], power: [0, 0.34, 0], audio: [0, 0.26, 0], headers: [0, 0.22, 0], components: [0, 0.10, 0]
        },
        reveal: { vrm: ['vrmHeat'], m2: ['m2Heat'], chipset: ['chipHeat'], atx: [] }
    },
    openView: [-0.55, 0.62],
    focus: { vrm: 0.98, socket: 0.9 },
    views: { io: [0.95, 0.55], vrm: [-0.45, 0.62], m2: [-0.40, 0.62], chipset: [-0.55, 0.60], socket: [-0.40, 0.70], ram: [-0.50, 0.66], pcie: [-0.35, 0.66], power: [-0.60, 0.66] },
    actions: [{
        label: 'Suivre les données', title: 'Voir le courant et les données circuler entre les pièces',
        seq: {
            dur: 18.2,
            say: [
                [0, 'Le courant arrive par le 24 broches et les VRM le règlent pour le processeur.'],
                [3.4, 'Le processeur échange sans arrêt avec la RAM.'],
                [6.4, 'Le slot PCIe x16 relie la carte graphique directement au processeur.'],
                [9.4, 'Le SSD M.2 envoie les fichiers au processeur.'],
                [12.4, 'Le chipset gère les périphériques plus lents.'],
                [15.4, 'Il relie aussi les ports arrière : USB, réseau, son.']
            ],
            light: [[0.4, 3.4, ['power', 'vrm']], [3.4, 6.4, ['ram', 'socket']], [6.4, 9.4, ['pcie', 'socket']], [9.4, 12.4, ['m2', 'socket']], [12.4, 15.4, ['chipset', 'socket']], [15.4, 18, ['io', 'chipset']]]
        }
    }],
    title: 'Les zones de la carte mère',
};
export default { meta };
