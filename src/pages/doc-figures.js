/* ============================================================
   HelPConfig - Schémas interactifs de la documentation (point d'entrée)
   Assemble les scènes 3D (un module par schéma) et les modules interactifs
   sans 3D (comparateur, RAM/Core Ultra, débits SSD, calcul alim, écrans).
   ============================================================ */

import { imageDuTheme } from './theme.js';
import { puissanceCpu } from './puissance-cpu.js';
import './assets/doc-figures.css';
import { SCENES, makeFigureState, chargerScene, modeDeDepart } from './figures/engine.js';
import rig from './figures/scenes/rig.js';
import cpu from './figures/scenes/cpu.js';
import ram from './figures/scenes/ram.js';
import motherboard from './figures/scenes/motherboard.js';
import gpu from './figures/scenes/gpu.js';
import psu from './figures/scenes/psu.js';
import airflow from './figures/scenes/airflow.js';
import ssd from './figures/scenes/ssd.js';

Object.assign(SCENES, {
    rig: rig.meta,
    cpu: cpu.meta,
    ram: ram.meta,
    motherboard: motherboard.meta,
    gpu: gpu.meta,
    psu: psu.meta,
    airflow: airflow.meta,
    ssd: ssd.meta
});

const euro = value => Math.round(value).toLocaleString('fr-FR') + ' €';

/* ---------- Modules interactifs (sans 3D) ---------- */
function renderPrebuilt(el) {
    el.className = 'figw figw-compare';
    el.innerHTML = `
        <div class="psu-field" style="grid-column:1/-1;max-width:360px">
            <span>Budget exemple <b id="cmp-budget-val">1 500 €</b></span>
            <input id="cmp-budget" type="range" min="800" max="3000" step="50" value="1500" aria-label="Budget exemple en euros">
        </div>
        <div class="cmp-card cmp-old">
            <div class="cmp-head"><span class="cmp-title">PC pré-monté</span><span class="cmp-price" id="cmp-old-price">1 500 €</span></div>
            <div class="cmp-bar">
                <span class="cmp-seg cmp-seg-parts" id="cmp-old-parts" style="width:88%">Pièces ≈ 1 320 €</span>
                <span class="cmp-seg cmp-seg-margin" id="cmp-old-margin" style="width:12%">Marge</span>
            </div>
            <ul class="cmp-list">
                <li class="bad"><b>Marge du vendeur</b> incluse dans le prix (souvent 10 à 20 %).</li>
                <li class="bad"><b>Alimentation, carte mère, SSD</b> souvent non détaillés.</li>
                <li class="bad"><b>Ventirad d'origine</b> souvent bruyant.</li>
                <li class="bad"><b>Modèle exact des pièces</b> difficile à vérifier.</li>
                <li class="bad"><b>Garantie du PC entier</b> souvent limitée à 2 ans.</li>
            </ul>
        </div>
        <div class="cmp-card cmp-new">
            <div class="cmp-head"><span class="cmp-title">PC monté soi-même</span><span class="cmp-price" id="cmp-new-price">1 500 €</span></div>
            <div class="cmp-bar">
                <span class="cmp-seg cmp-seg-blue" style="width:100%">100 % du budget dans les pièces choisies</span>
            </div>
            <ul class="cmp-list">
                <li class="good"><b>Chaque pièce</b> est choisie et vérifiée.</li>
                <li class="good"><b>Compatibilité contrôlée</b> avant l'achat par le configurateur.</li>
                <li class="good"><b>Prix comparés</b> chez les boutiques suivies.</li>
                <li class="good"><b>Chaque pièce garde</b> sa garantie et sa facture, jusqu'à 10 ans sur certaines alimentations.</li>
            </ul>
        </div>
        <p class="figw-note" style="grid-column:1/-1">Exemple indicatif : la marge du vendeur varie selon la boutique et la configuration. Le budget affiché est réparti entre les pièces et cette marge.</p>`;
    const slider = el.querySelector('#cmp-budget');
    const val = el.querySelector('#cmp-budget-val');
    const oldPrice = el.querySelector('#cmp-old-price');
    const newPrice = el.querySelector('#cmp-new-price');
    const oldParts = el.querySelector('#cmp-old-parts');
    const oldMargin = el.querySelector('#cmp-old-margin');
    const update = () => {
        const budget = Number(slider.value) || 1500;
        const margin = Math.round(budget * 0.12);
        const parts = budget - margin;
        val.textContent = euro(budget);
        oldPrice.textContent = euro(budget);
        newPrice.textContent = euro(budget);
        oldParts.style.width = '88%';
        oldParts.textContent = `Pièces ≈ ${euro(parts)}`;
        oldMargin.style.width = '12%';
        oldMargin.textContent = margin >= 120 ? `Marge ≈ ${euro(margin)}` : 'Marge';
    };
    slider.addEventListener('input', update);
    update();
}

function renderUltra(el) {
    el.className = 'figw figw-ultra';
    el.innerHTML = `
        <div class="ultra-card">
            <div class="ultra-head"><span class="ultra-kicker">Bureau</span><h3>Core Ultra 200S</h3><span class="ultra-pill">DDR5 uniquement</span></div>
            <p class="ultra-sub">Socket LGA1851 · 200S et 200S Plus</p>
            <div class="ultra-opt good">
                <div class="ultra-sticks"><i></i><i></i></div>
                <div><strong>2 barrettes (1 par canal) : conseillé</strong><span>UDIMM 5600 MT/s · CUDIMM 6400 MT/s · XMP au-delà</span></div>
            </div>
            <div class="ultra-opt bad">
                <div class="ultra-sticks four"><i></i><i></i><i></i><i></i></div>
                <div><strong>4 barrettes : la vitesse retombe</strong><span>Environ 4400 à 4800 MT/s selon Intel, même en XMP</span></div>
            </div>
            <p class="ultra-note">Aucune carte LGA1851 n'accepte de DDR4. UDIMM = DDR5 classique, CUDIMM = DDR5 avec puce d'horloge (CKD).</p>
        </div>
        <div class="ultra-card">
            <div class="ultra-head"><span class="ultra-kicker">Portables</span><h3>Core Ultra</h3></div>
            <p class="ultra-sub">La mémoire dépend de la famille de processeur</p>
            <div class="ultra-row"><span class="ultra-tag">200V</span><div><strong>Lunar Lake : LPDDR5X soudée</strong><span>Aucun slot : la capacité se choisit à l'achat</span></div></div>
            <div class="ultra-row"><span class="ultra-tag">200H / U</span><div><strong>SO-DIMM DDR5, LPDDR5X ou LPCAMM2</strong><span>Selon le modèle, jusqu'à 96 Go en DDR5</span></div></div>
            <div class="ultra-row"><span class="ultra-tag">200HX</span><div><strong>SO-DIMM DDR5-5600, CSODIMM 6400</strong><span>Portables gamers : souvent 2 slots, jusqu'à 96 Go</span></div></div>
            <p class="ultra-note">Vérifie la liste QVL de la carte mère pour la fréquence XMP et les kits CUDIMM compatibles.</p>
        </div>
        <div class="ultra-card" style="grid-column:1/-1">
            <div class="ultra-head"><span class="ultra-kicker">À retenir</span><h3>Choisir sa RAM sur une plateforme récente</h3></div>
            <div class="ultra-row"><span class="ultra-tag">DDR5</span><div><strong>LGA1851 et AM5 : DDR5 seulement</strong><span>La DDR4 reste réservée aux plateformes AM4 et LGA1700.</span></div></div>
            <div class="ultra-row"><span class="ultra-tag">2 slots</span><div><strong>Deux barrettes suffisent pour le dual channel</strong><span>Deux barrettes identiques sont plus faciles à stabiliser que quatre.</span></div></div>
            <div class="ultra-row"><span class="ultra-tag">XMP / EXPO</span><div><strong>Active le profil dans le BIOS</strong><span>Sans profil, la RAM tourne à la fréquence de base de la plateforme.</span></div></div>
            <p class="ultra-note">En cas de doute, reste sur la liste QVL de la carte mère : c'est le meilleur gage de compatibilité.</p>
        </div>`;
}

function renderSsd(el) {
    el.className = 'figw figw-ssd';
    const rows = [
        ['HDD mécanique', 'SATA · 3,5 pouces · archivage, sauvegardes', 150, '100 à 200 Mo/s', 8, 'grey', 'hdd'],
        ['SSD SATA', 'SATA · 2,5 pouces · PC secondaire, jeux', 550, '≈ 550 Mo/s maximum', 14, 'sky', 'sata'],
        ['SSD NVMe PCIe 3.0', 'M.2 · système, jeux', 3500, '≈ 3 500 Mo/s', 38, 'blue', 'm2'],
        ['SSD NVMe PCIe 4.0', 'M.2 · le meilleur rapport prix/vitesse', 7000, '≈ 7 000 Mo/s', 58, 'blue', 'm2'],
        ['SSD NVMe PCIe 5.0', 'M.2 · gros fichiers, création', 14000, 'jusqu\'à 14 000 Mo/s et plus', 100, 'navy', 'm2']
    ];
    el.innerHTML = `
        <div class="psu-field" style="max-width:360px;margin-bottom:12px">
            <span>Taille du fichier à copier <b id="ssd-size-val">50 Go</b></span>
            <input id="ssd-size" type="range" min="10" max="200" step="10" value="50" aria-label="Taille du fichier à copier en gigaoctets">
        </div>
        <div class="ssd-chart">` + rows.map(r => `
        <div class="ssd-row">
            <span class="ssd-icon icon-${r[6]} tone-${r[5]}"><i></i></span>
            <div class="ssd-main">
                <div class="ssd-line"><strong>${r[0]}</strong><b>${r[3]}</b></div>
                <span class="ssd-sub">${r[1]} · <span class="ssd-copy" data-speed="${r[2]}"></span></span>
                <div class="ssd-track"><i class="ssd-bar tone-${r[5]}" style="--w:${r[4]}%"></i></div>
            </div>
        </div>`).join('') + `</div>
        <p class="figw-note">Débits séquentiels, ordres de grandeur. En jeu, le saut le plus visible est entre le HDD et le SSD. Le temps de copie est théorique : un disque rempli ou un petit cache ralentissent les gros transferts.</p>`;
    const chart = el.querySelector('.ssd-chart');
    if (typeof IntersectionObserver === 'function') {
        const io = new IntersectionObserver(entries => {
            for (const entry of entries) if (entry.isIntersecting) { chart.classList.add('in'); io.disconnect(); }
        }, { threshold: 0.25 });
        io.observe(chart);
    } else {
        // Navigateur sans IntersectionObserver : les barres sont affichées tout de suite.
        chart.classList.add('in');
    }
    const slider = el.querySelector('#ssd-size');
    const sizeVal = el.querySelector('#ssd-size-val');
    const copies = [...el.querySelectorAll('.ssd-copy')];
    const formatDuration = seconds => {
        if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
        const minutes = Math.floor(seconds / 60);
        const rest = Math.round(seconds % 60);
        return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
    };
    const update = () => {
        const sizeGo = Number(slider.value) || 50;
        sizeVal.textContent = `${sizeGo} Go`;
        copies.forEach(node => {
            const speed = Number(node.dataset.speed) || 1;
            node.textContent = `copie de ${sizeGo} Go en ~${formatDuration(sizeGo * 1000 / speed)}`;
        });
    };
    slider.addEventListener('input', update);
    update();
}

function renderPsuCalc(el) {
    el.className = 'figw figw-psu';
    // [nom, watts en jeu, watts au maximum] : mêmes valeurs que le configurateur.
    const cpus = ['Ryzen 5 5600', 'Ryzen 7 5700X', 'Ryzen 5 7600X', 'Ryzen 5 9600X', 'Ryzen 7 7800X3D', 'Ryzen 7 9800X3D', 'Ryzen 9 9950X', 'Core i5-12400F', 'Core i5-14600K', 'Core i7-14700K', 'Core Ultra 5 250K Plus', 'Core Ultra 7 265K', 'Core Ultra 9 285K'].map(nom => {
        const { game, peak } = puissanceCpu(nom);
        return [`${nom} (${game} W en jeu)`, game, peak];
    });
    // Consommations officielles publiées par nvidia.com et amd.com, une ligne par carte.
    const gpus = [
        ['RTX 5060 (145 W)', 145, ''],
        ['RX 9060 XT 8 Go (150 W)', 150, ''],
        ['RX 9060 XT 16 Go (160 W)', 160, ''],
        ['RTX 5060 Ti (180 W)', 180, ''],
        ['RTX 5070 (250 W)', 250, ''],
        ['RTX 5070 Ti (300 W)', 300, ''],
        ['RX 9070 XT (304 W)', 304, ''],
        ['RTX 5080 (360 W)', 360, ''],
        ['RTX 5090 (575 W)', 575, '12V-2x6 obligatoire : vérifie la norme ATX 3.1 de l\'alimentation']
    ];
    // Même règle que le configurateur (psuEstimate et pickPsuStandard dans assistant-logic.js).
    const steps = [450, 550, 650, 750, 850, 1000, 1200, 1300, 1600];
    el.innerHTML = `
        <div class="psu-grid">
            <div class="psu-form">
                <label class="psu-field"><span>Processeur</span><select id="psu-cpu">${cpus.map((c, i) => `<option value="${i}">${c[0]}</option>`).join('')}</select></label>
                <label class="psu-field"><span>Carte graphique</span><select id="psu-gpu">${gpus.map((g, i) => `<option value="${i}"${g[1] === 250 ? ' selected' : ''}>${g[0]}</option>`).join('')}</select></label>
                <label class="psu-field"><span>Autres composants <b id="psu-rest-val">60 W</b></span><input id="psu-rest" type="range" min="40" max="120" step="5" value="60"></label>
                <p class="psu-hint">Carte mère, RAM, SSD, ventilateurs et périphériques.</p>
            </div>
            <div class="psu-result">
                <div class="psu-big"><span>Alimentation conseillée</span><strong id="psu-rec" aria-live="polite">750 W</strong></div>
                <div class="psu-stats">
                    <div><span>En jeu</span><b id="psu-game">—</b></div>
                    <div><span>Au pic</span><b id="psu-peak">—</b></div>
                    <div><span>12 V au pic</span><b id="psu-amps">—</b></div>
                </div>
                <div class="psu-cap">
                    <div class="psu-track" id="psu-track"><i class="seg-cpu" id="seg-cpu"></i><i class="seg-gpu" id="seg-gpu"></i><i class="seg-rest" id="seg-rest"></i><span class="psu-marker" id="psu-marker"></span></div>
                    <div class="psu-legend"><span><i class="dot-cpu"></i>CPU</span><span><i class="dot-gpu"></i>GPU</span><span><i class="dot-rest"></i>Reste</span><span><i class="dot-marker"></i>Pic</span></div>
                </div>
                <p class="psu-hint" id="psu-advice" role="status" aria-live="polite"></p>
            </div>
        </div>
        <div class="psu-extra">
            <div class="psu-box"><p class="mini-title">Connecteurs à vérifier</p><div class="psu-conn"><span><b>24 broches</b>carte mère</span><span><b>8 broches</b>CPU</span><span><b>PCIe / 12V-2x6</b>carte graphique</span></div><p class="psu-eff-note">Un connecteur 12V-2x6 mal enfoncé chauffe : clipse-le jusqu'au clic.</p></div>
            <div class="psu-box"><p class="mini-title">80 Plus = rendement, pas qualité</p><div class="psu-eff"><span>White</span><span>Bronze</span><span class="on">Gold</span><span>Platinum</span><span>Titanium</span></div><p class="psu-eff-note">En Europe (230 V), de 20 à 100 % de charge : Bronze 85–88 % · Gold 89–92 % · Platinum 90–94 % · Titanium 91–95 %</p></div>
        </div>`;
    const selCpu = el.querySelector('#psu-cpu'), selGpu = el.querySelector('#psu-gpu'), rest = el.querySelector('#psu-rest');
    const recEl = el.querySelector('#psu-rec'), gameEl = el.querySelector('#psu-game'), peakEl = el.querySelector('#psu-peak'), ampsEl = el.querySelector('#psu-amps');
    const restVal = el.querySelector('#psu-rest-val'), marker = el.querySelector('#psu-marker'), advice = el.querySelector('#psu-advice');
    const segCpu = el.querySelector('#seg-cpu'), segGpu = el.querySelector('#seg-gpu'), segRest = el.querySelector('#seg-rest');
    const update = () => {
        const cpu = cpus[Number(selCpu.value)], gpu = gpus[Number(selGpu.value)], r = Number(rest.value);
        const game = cpu[1] + gpu[1] + r;
        const peak = cpu[2] + gpu[1] + r;
        const rec = steps.find(s => s >= game * 2 * 0.97) || 1600;
        restVal.textContent = r + ' W';
        recEl.textContent = rec + ' W';
        gameEl.textContent = game + ' W';
        peakEl.textContent = peak + ' W';
        ampsEl.textContent = Math.round(peak / 12) + ' A';
        segCpu.style.width = (cpu[1] / rec * 100).toFixed(1) + '%';
        segGpu.style.width = (gpu[1] / rec * 100).toFixed(1) + '%';
        segRest.style.width = (r / rec * 100).toFixed(1) + '%';
        marker.style.left = Math.min(100, peak / rec * 100).toFixed(1) + '%';
        const load = Math.round(peak / rec * 100);
        const bits = [`Charge au pic : ${load} % de l'alimentation.`];
        if (load > 85) bits.push('Marge faible : prévois la taille au-dessus pour rester silencieux.');
        else if (load < 45) bits.push('Marge confortable : l\'alimentation tournera souvent au ralenti.');
        if (gpu[2]) bits.push(gpu[2] + '.');
        advice.textContent = bits.join(' ');
    };
    selCpu.addEventListener('change', update);
    selGpu.addEventListener('change', update);
    rest.addEventListener('input', update);
    update();
}

function renderScreens(el) {
    el.className = 'figw figw-screens';
    const items = [
        { size: 24, res: '1080p', full: '1920 × 1080', ppp: 92, hz: '144 Hz', use: 'Jeux compétitifs, petit budget', px: 148, pp: 80, tone: 'grey', min: 50, max: 80 },
        { size: 27, res: '1440p', full: '2560 × 1440', ppp: 109, hz: '165–240 Hz', use: 'Le meilleur équilibre en 2026', px: 176, pp: 95, tone: 'blue', best: true, min: 60, max: 90 },
        { size: 32, res: '4K', full: '3840 × 2160', ppp: 138, hz: '144–240 Hz', use: 'Jeu haut de gamme, création', px: 204, pp: 100, tone: 'navy', min: 70, max: 110 }
    ];
    el.innerHTML = `
        <div class="psu-field" style="max-width:360px">
            <span>Recul entre tes yeux et l'écran <b id="scr-dist-val">70 cm</b></span>
            <input id="scr-dist" type="range" min="40" max="130" step="5" value="70" aria-label="Distance de recul en centimètres">
        </div>
        <div class="scr-grid">` + items.map(it => `
        <button type="button" class="scr-card${it.best ? ' best' : ''}" aria-pressed="false" data-min="${it.min}" data-max="${it.max}" data-label="${it.size} pouces ${it.res}">
            <span class="scr-stage"><span class="scr-monitor" style="width:${it.px}px"><i></i></span></span>
            <span class="scr-name">${it.size} pouces · ${it.res}</span>
            <span class="scr-res">${it.full}</span>
            <span class="scr-ppp"><span><b>${it.ppp} ppp</b><i class="scr-bar tone-${it.tone}" style="width:${it.pp}%"></i></span></span>
            <span class="scr-hz"><b>${it.hz}</b> conseillé</span>
            <span class="scr-use">${it.use}</span>
            <span class="scr-res">Recul conseillé : ${it.min} à ${it.max} cm</span>
        </button>`).join('') + `</div>
        <p class="psu-hint" id="scr-advice" role="status" aria-live="polite"></p>
        <div class="scr-notes">
            <p><b>ppp (pixels par pouce) :</b> plus le chiffre est haut, plus l'image est fine. Moins de 90 ppp : pixels visibles sur le texte · 90 à 110 ppp : correct · 135 ppp et plus : très net.</p>
            <p><b>Fréquence :</b> 60 Hz bureautique → 120–144 Hz confort → 165–240 Hz compétitif → 280 Hz et plus : esport. Elle n'a d'intérêt que si la carte graphique produit assez d'images par seconde.</p>
            <p><b>Recul :</b> plus l'écran est grand, plus il faut reculer pour garder une image nette et ne pas tourner la tête. Les plages indiquées sont des ordres de grandeur.</p>
        </div>`;
    const cards = [...el.querySelectorAll('.scr-card')];
    const slider = el.querySelector('#scr-dist');
    const distVal = el.querySelector('#scr-dist-val');
    const advice = el.querySelector('#scr-advice');
    const selectCard = card => {
        cards.forEach(c => { c.classList.remove('selected'); c.setAttribute('aria-pressed', 'false'); });
        if (card) { card.classList.add('selected'); card.setAttribute('aria-pressed', 'true'); }
    };
    const updateDistance = () => {
        const dist = Number(slider.value) || 70;
        distVal.textContent = `${dist} cm`;
        const match = cards.find(card => dist >= Number(card.dataset.min) && dist <= Number(card.dataset.max));
        selectCard(match || null);
        advice.textContent = match
            ? `À ${dist} cm, le ${match.dataset.label} est dans la plage conseillée.`
            : `À ${dist} cm, aucun des trois écrans n'est dans sa plage conseillée : rapproche-toi ou recule selon l'écran choisi.`;
    };
    cards.forEach(card => card.addEventListener('click', () => {
        const on = card.classList.contains('selected');
        selectCard(on ? null : card);
    }));
    slider.addEventListener('input', updateDistance);
    updateDistance();
}

// Message lisible quand une scène 3D ou un module ne peut pas s'afficher (WebGL absent, erreur…).
function showFigureNote(container, text) {
    if (!container) return;
    let note = container.querySelector(':scope > .fig-fallback-note');
    if (!note) {
        note = document.createElement('p');
        note.className = 'figw-note fig-fallback-note';
        note.setAttribute('role', 'note');
        container.appendChild(note);
    }
    note.textContent = text;
}

function initDocFigures() {
    const widgets = { prebuilt: renderPrebuilt, ultra: renderUltra, ssd: renderSsd, psu: renderPsuCalc, screens: renderScreens };
    for (const el of document.querySelectorAll('[data-widget]')) {
        const fn = widgets[el.dataset.widget];
        if (!fn) {
            showFigureNote(el, 'Module indisponible pour le moment.');
            continue;
        }
        // Un module en erreur ne doit pas bloquer les modules et scènes suivants.
        try {
            fn(el);
        } catch (err) {
            showFigureNote(el, 'Module indisponible pour le moment. Recharge la page pour réessayer.');
        }
    }
    // Les scènes 3D ne sont construites qu'à l'approche de l'écran : la page s'affiche
    // plus vite et la mémoire reste libre pour les figures déjà visibles.
    // En attendant (ou sans WebGL), une image du même modèle tient la place.
    const buildFigure = async el => {
        if (el.dataset.figureReady) return;
        el.dataset.figureReady = '1';
        const nom = el.dataset.scene, scene = SCENES[nom];
        const attente = document.createElement('div');
        attente.className = 'fig3d-attente';
        const apercu = `${import.meta.env.BASE_URL}3d/apercu/${nom}.webp`;
        attente.innerHTML = `<img src="${imageDuTheme(apercu)}" data-image="${apercu}" width="1200" height="640" alt="" decoding="async"><p role="status">Chargement du schéma 3D…</p>`;
        attente.firstChild.addEventListener('error', e => e.target.remove());
        el.appendChild(attente);
        const echec = texte => {
            el.setAttribute('data-figure-unavailable', 'true');
            attente.querySelector('p').textContent = texte;
        };
        if (!scene) { echec('Ce schéma est introuvable.'); return; }
        let donnees;
        try {
            donnees = await chargerScene(scene, modeDeDepart(scene));
        } catch {
            echec('Le schéma 3D n\'a pas pu être chargé. Vérifie ta connexion, puis recharge la page.');
            return;
        }
        if (!el.isConnected) return;
        let state = null;
        try { state = makeFigureState(el, nom, donnees); } catch { state = null; }
        if (!state) {
            echec('Cet appareil ne peut pas afficher la 3D. Le texte du guide dit la même chose.');
            return;
        }
        attente.remove();
    };
    const figures = [...document.querySelectorAll('.fig3d[data-scene]')];
    if (typeof IntersectionObserver === 'function') {
        const io = new IntersectionObserver(entries => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                io.unobserve(entry.target);
                buildFigure(entry.target);
            }
        }, { rootMargin: '600px' });
        figures.forEach(el => io.observe(el));
    } else {
        figures.forEach(buildFigure);
    }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initDocFigures);
else initDocFigures();
