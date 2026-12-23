/**
 * Caractéristiques vérifiées des SSD et des alimentations.
 * Les boutiques ne les donnent pas toujours : elles viennent des pages des marques ou de tests publics (champ source).
 * Vérifié le 23/12/2026. Une pièce absente de ces listes est « non vérifiée », pas mauvaise.
 * Pour ajouter une ligne : lire la page source, puis noter seulement ce qui y est écrit.
 */

const TH = 'https://www.tomshardware.com/';

// nand : TLC ou QLC. dram : true (puce de cache), false (pas de puce), null (pas écrit sur la page).
const SSD_ROWS = [
    { re: /samsung 990 pro\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: 'https://www.samsung.com/fr/memory-storage/nvme-ssd/nvme-pcie-gen-4-1tb-mz-v9p1t0gw/' },
    { re: /samsung 9100 pro\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: 'https://www.samsung.com/fr/memory-storage/nvme-ssd/9100-pro-1tb-nvme-pcie-gen-5-mz-vap1t0cw/' },
    // Samsung écrit « 3bit MLC » : c'est l'autre nom de la TLC.
    { re: /samsung 870 evo\b/i, go: [1000], nand: 'TLC', dram: true, source: 'https://www.samsung.com/uk/memory-storage/sata-ssd/870-evo-1tb-sata-3-2-5-ssd-mz-77e1t0b-eu/' },
    { re: /\bsn850x\b/i, go: [1000, 2000, 4000, 8000], nand: 'TLC', dram: true, source: TH + 'pc-components/ssds/wd-black-sn850x-8tb-ssd-review-the-no-compromise-8tb-champion' },
    { re: /\bsn8100\b|optimus gx pro(?! 850x)/i, go: [1000, 2000, 4000, 8000], nand: 'TLC', dram: true, source: TH + 'pc-components/ssds/sandisk-optimus-gx-pro-8100-8tb-ssd-review' },
    { re: /kingston kc3000\b/i, go: [512, 1000, 2000, 4000], nand: 'TLC', dram: true, source: 'https://www.kingston.com/datasheets/KC3000_en.pdf' },
    { re: /kingston s?kc600\b/i, go: [256, 512, 1000, 2000], nand: 'TLC', dram: true, source: 'https://www.kingston.com/datasheets/kc600_en.pdf' },
    { re: /kingston (?:fury )?renegade g5\b/i, go: [1000, 2000, 4000, 8000], nand: 'TLC', dram: true, source: 'https://www.kingston.com/datasheets/SFYR2S_en.pdf' },
    { re: /kingston fury renegade(?! g5)/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: 'https://www.kingston.com/datasheets/SFYR_en.pdf' },
    { re: /crucial t700\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: TH + 'reviews/crucial-t700-ssd-review' },
    { re: /crucial t705\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: TH + 'pc-components/ssds/crucial-t705-2tb-ssd-review' },
    { re: /corsair mp700 pro se\b/i, go: [2000, 4000], nand: 'TLC', dram: true, source: TH + 'pc-components/ssds/corsair-mp700-pro-se-ssd-review' },
    { re: /corsair mp700 pro(?! (?:se|xt))\b/i, go: [1000, 2000], nand: 'TLC', dram: true, source: 'https://www.storagereview.com/review/corsair-mp700-pro-gen5-ssd-review' },
    { re: /corsair mp600 pro xt\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: TH + 'reviews/corsair-mp600-pro-xt-ssd-review-corsairs-best-just-leveled-up' },
    { re: /kioxia exceria pro(?! g2)\b/i, go: [1000, 2000], nand: 'TLC', dram: true, source: 'https://www.kitguru.net/components/ssd-drives/simon-crisp/kioxia-exceria-pro-2tb-review/all/1/' },
    { re: /kioxia exceria pro g2\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: TH + 'pc-components/ssds/kioxia-exceria-pro-g2-2tb-ssd-review' },
    { re: /gammix s70 blade\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: 'https://hothardware.com/reviews/adata-xpg-s70-blade-ssd-review?page=1' },
    { re: /patriot viper pv593\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: true, source: TH + 'video-games/xbox/patriot-viper-pv593-4tb-ssd-review' },

    { re: /\bsn7100\b/i, go: [500, 1000, 2000], nand: 'TLC', dram: false, source: TH + 'pc-components/ssds/wd-black-sn7100-ssd-review' },
    { re: /samsung 990 evo plus\b/i, go: [1000, 2000, 4000], nand: 'TLC', dram: false, source: TH + 'pc-components/ssds/samsung-990-evo-plus-ssd-review' },
    { re: /lexar nm790\b/i, go: [512, 1000, 2000, 4000], nand: 'TLC', dram: false, source: TH + 'reviews/lexar-nm790-ssd-review' },
    { re: /corsair (?:elite mp700|mp700 elite)\b/i, go: [1000, 2000], nand: 'TLC', dram: false, source: TH + 'pc-components/ssds/corsair-mp700-elite-ssd-review' },
    { re: /kioxia exceria plus g4\b/i, go: [1000, 2000], nand: 'TLC', dram: false, source: TH + 'pc-components/ssds/kioxia-exceria-plus-g4-2tb-ssd-review' },
    { re: /kioxia exceria plus g3\b/i, go: [1000, 2000], nand: 'TLC', dram: null, source: 'https://apac.kioxia.com/en-apac/personal/ssd/exceria-plus-g3-nvme-ssd.html' },
    { re: /fanxiang s880\b/i, go: [1000], nand: 'TLC', dram: false, source: 'https://ssd-tester.com/fanxiang_s880_1tb.html' },
    // Presque le même nom, mais une autre mémoire.
    { re: /fanxiang s880e\b/i, go: null, nand: 'QLC', dram: false, source: 'https://www.tech-critter.com/fanxiang-s880e-1tb-nvme-ssd-review/' },
    { re: /lexar nm620\b/i, go: [512, 1000, 2000], nand: 'TLC', dram: null, source: 'https://americas.lexar.com/product/lexar-nm620-m-2-2280-nvme-ssd/' },

    { re: /crucial p310\b/i, go: [500, 1000, 2000], nand: 'QLC', dram: false, source: TH + 'pc-components/ssds/crucial-p310-2280-ssd-review' },
    { re: /\bsn5100\b/i, go: null, nand: 'QLC', dram: null, source: TH + 'pc-components/ssds/sandisk-wd-blue-sn5100-2tb-ssd-review/2' },
    { re: /kioxia exceria g3\b/i, go: null, nand: 'QLC', dram: null, source: 'https://apac.kioxia.com/en-apac/personal/ssd/exceria-g3.html' },
    { re: /kioxia exceria basic\b/i, go: null, nand: 'QLC', dram: null, source: 'https://europe.kioxia.com/en-europe/personal/ssd/exceria-basic.html' },
    { re: /adata (?:ultimate )?su630\b/i, go: null, nand: 'QLC', dram: null, source: 'https://www.guru3d.com/news-story/adata-now-offers-su630-3d-qlc-nand-ssd.html' },
    { re: /\bqlc\b/i, go: null, nand: 'QLC', dram: null, source: '' }
];

// Garde la réponse de chaque pièce : l'assistant la demande des milliers de fois.
function remember(find) {
    const known = new WeakMap();
    return part => {
        if (!part) return null;
        if (!known.has(part)) known.set(part, find(part));
        return known.get(part);
    };
}

/** Renvoie { nand, dram, source } ou null si le modèle n'est pas vérifié. */
export const ssdMemory = remember(ssd => {
    const name = String((ssd && ssd.name) || '');
    const go = Number(ssd && ssd.capacityGo) || 0;
    const row = SSD_ROWS.find(r => r.re.test(name) && (!r.go || r.go.includes(go)));
    return row ? { nand: row.nand, dram: row.dram, source: row.source } : null;
});

/** « top » = TLC + cache DRAM, « tlc », « qlc », ou '' si non vérifié. */
export function ssdLevel(ssd) {
    const info = ssdMemory(ssd);
    if (!info) return '';
    if (info.nand === 'QLC') return 'qlc';
    return info.dram ? 'top' : 'tlc';
}

const BQ = 'https://www.bequiet.com/en/powersupply';
const CORSAIR_PSU = 'https://www.corsair.com/us/en/explorer/diy-builder/power-supply-units/';

// eff : niveau annoncé par la boutique. plus : niveau 80 PLUS et cyb : niveau Cybenetics écrits par la marque.
const PSU_ROWS = [
    { re: /seasonic core gc\b/i, w: [650, 750, 850], eff: 'Gold', plus: 'Gold', source: 'https://seasonic.com/core-gc-atx-3-1/' },
    { re: /seasonic g12 gc\b/i, w: [650, 750, 850], eff: 'Gold', plus: 'Gold', source: 'https://seasonic.com/g12-gc-2024/' },
    { re: /seasonic g12 gm\b/i, w: [650, 750, 850], eff: 'Gold', plus: 'Gold', source: 'https://seasonic.com/g12-gm-2024/' },
    { re: /seasonic core gx\b/i, w: [750, 850], eff: 'Gold', plus: 'Gold', cyb: 'Platinum', source: 'https://seasonic.com/core-gx-atx-3-2024/' },
    { re: /seasonic core gx\b/i, w: [650, 1000], eff: 'Gold', plus: 'Gold', source: 'https://seasonic.com/core-gx-atx-3-2024/' },
    { re: /seasonic core bc\b/i, w: [650, 750, 850], eff: 'Bronze', plus: 'Bronze', source: 'https://seasonic.com/core-bc/' },
    { re: /seasonic focus gx\b/i, w: [750, 850], eff: 'Gold', plus: 'Gold', cyb: 'Platinum', source: 'https://seasonic.com/focus-gx-atx-3/' },
    { re: /seasonic focus gx\b/i, w: [1000], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://seasonic.com/focus-gx-atx-3/' },
    { re: /seasonic vertex gx\b/i, w: [750, 850, 1000], eff: 'Gold', plus: 'Gold', cyb: 'Platinum', source: 'https://seasonic.com/vertex-gx/' },
    { re: /seasonic vertex gx\b/i, w: [1200], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://seasonic.com/vertex-gx/' },
    { re: /pure power 13 ?m\b/i, w: [550, 650, 750, 850, 1000], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://www.bequiet.com/en/press/34050' },
    { re: /pure power 13 ?m\b/i, w: [1200], eff: 'Gold', plus: 'Gold', source: BQ },
    { re: /pure power 12(?! ?m\b)/i, w: [550, 650, 750, 850, 1000], eff: 'Gold', plus: 'Gold', source: BQ },
    { re: /be quiet! power zone 2\b/i, w: [750, 850, 1000, 1200], eff: 'Platinum', plus: 'Platinum', cyb: 'Platinum', source: BQ },
    { re: /dark power 14\b/i, w: [850, 1000, 1200], eff: 'Titanium', plus: 'Titanium', cyb: 'Titanium', source: BQ },
    { re: /dark power pro 13\b/i, w: [1300, 1600], eff: 'Titanium', plus: 'Titanium', source: BQ },
    { re: /dark power pro 14\b/i, w: [1300, 1600], eff: 'Titanium', plus: 'Titanium', cyb: 'Titanium', source: BQ },
    { re: /system power 11\b/i, w: [450, 550, 650, 750], eff: 'Bronze', plus: 'Bronze', source: BQ + '/5903' },
    { re: /corsair cx(?:650|750)\b/i, w: [650, 750], eff: 'Gold', cyb: 'Gold', source: CORSAIR_PSU + 'corsair-cx-atx-31-series-psus-everything-you-need-to-know/' },
    { re: /corsair cx550\b/i, w: [550], eff: 'Silver', cyb: 'Silver', source: CORSAIR_PSU + 'corsair-cx-atx-31-series-psus-everything-you-need-to-know/' },
    { re: /corsair (?:rme\b|rm(?:850|1000)e\b)/i, w: [850, 1000], eff: 'Platinum', cyb: 'Platinum', source: 'https://www.corsair.com/newsroom/press-release/corsair-launches-rme-series-platinum-power-supplies-with-thermalprotect-12v-2x6-cable-for-enhanced-gpu-protection' },
    { re: /corsair (?:rme series )?rm750e\b/i, w: [750], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://www.corsair.com/ww/en/p/psu/cp-9020248-eu/rme-series-rm750e-fully-modular-low-noise-atx-power-supply-cp-9020248-eu' },
    { re: /corsair (?:rme series )?rm850e\b/i, w: [850], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://www.clearesult.com/80plus/certified-psus/Corsair/RPS0178-CP-9020263-RM850e-115V-Internal-7133' },
    { re: /corsair (?:rme series )?rm(?:650|1000)e\b/i, w: [650, 1000], eff: 'Gold', cyb: 'Gold', source: CORSAIR_PSU + 'explaining-the-corsair-psu-lineup/' },
    { re: /corsair (?:rmx series )?rm(?:750|850|1000)x\b(?! shift)/i, w: [750, 850, 1000], eff: 'Gold', cyb: 'Gold', source: CORSAIR_PSU + 'explaining-the-corsair-psu-lineup/' },
    { re: /corsair rm(?:850|1000)x shift\b/i, w: [850, 1000], eff: 'Gold', cyb: 'Gold', source: CORSAIR_PSU + 'explaining-the-corsair-psu-lineup/' },
    { re: /msi mag a(?:750|850)gl\b/i, w: [750, 850], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://www.msi.com/Power-Supply/MAG-A850GL-PCIE5' },
    { re: /deepcool pn750d\b/i, w: [750], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://www.deepcool.com/products/PowerSupplyUnits/powersupplyunits/PN750D-V2-ATX3.1-Direct-Power-Supply/2024/18393.shtml' },
    { re: /deepcool pn850-?m\b/i, w: [850], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://www.deepcool.com/products/PowerSupplyUnits/powersupplyunits/PN850M-ATX3.1-Modular-Power-Supply/2023/17874.shtml' },
    { re: /deepcool pl650d\b/i, w: [650], eff: 'Bronze', plus: 'Bronze', cyb: 'Silver', source: 'https://www.deepcool.com/products/PowerSupplyUnits/powersupplyunits/PL650D-V2-ATX3.1-Direct-Power-Supply/2024/19091.shtml' },
    { re: /xpg kyber\b/i, w: [850], eff: 'Gold', cyb: 'Platinum', source: 'https://www.xpg.com/en/xpg/pc-components-kyber?tab=spec' },
    { re: /xpg kyber\b/i, w: [650, 750], eff: 'Gold', cyb: 'Gold', source: 'https://www.xpg.com/en/xpg/pc-components-kyber?tab=spec' },
    { re: /xpg core ?reactor ii ve\b/i, w: [650, 750, 850], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://www.xpg.com/en/xpg/pc-components-core-reactor-ii-ve?tab=spec' },
    { re: /cooler master elite\b/i, w: [750, 850], eff: 'Gold', plus: 'Gold', source: 'https://www.coolermaster.com/en-global/products/elite-gold-750.html' },
    { re: /cooler master mwe\b/i, w: [750], eff: 'Gold', plus: 'Gold', source: 'https://www.coolermaster.com/en-global/products/mwe-gold-750-v2-atx-3-1.html' },
    { re: /asus tuf\b/i, w: [750, 850], eff: 'Gold', plus: 'Gold', source: 'https://www.asus.com/motherboards-components/power-supply-units/tuf-gaming/tuf-gaming-750g/' },
    { re: /asus tuf\b/i, w: [650], eff: 'Bronze', plus: 'Bronze', source: 'https://www.asus.com/motherboards-components/power-supply-units/tuf-gaming/tuf-gaming-650b/' },
    { re: /asus prime\b/i, w: [850], eff: 'Gold', plus: 'Gold', source: 'https://www.asus.com/motherboards-components/power-supply-units/prime/prime-850g/' },
    { re: /lian li edge\b/i, w: [750, 850, 1000, 1200], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://lian-li.com/product/edge-gold/' },
    { re: /nzxt c(?:750|850|1000) core\b/i, w: [750, 850, 1000], eff: 'Gold', plus: 'Gold', cyb: 'Platinum', source: 'https://nzxt.com/en-intl/blogs/news/nzxt-psu-family-explained-platinum-gold-gold-core-and-bronze' },
    { re: /nzxt c1000(?! core)\b/i, w: [1000], eff: 'Gold', plus: 'Gold', cyb: 'Gold', source: 'https://nzxt.com/en-intl/blogs/news/nzxt-psu-family-explained-platinum-gold-gold-core-and-bronze' },
    { re: /nzxt c750(?! core)\b/i, w: [750], eff: 'Bronze', plus: 'Bronze', source: 'https://nzxt.com/en-intl/blogs/news/nzxt-psu-family-explained-platinum-gold-gold-core-and-bronze' },
    { re: /montech beta 2\b/i, w: [550, 650, 750, 850], eff: 'Bronze', plus: 'Bronze', source: 'https://www.montechpc.com/news-beta-2' },
    { re: /thermaltake smart bm3\b/i, w: [550, 650, 750, 850], eff: 'Bronze', plus: 'Bronze', source: 'https://www.thermaltake.com/smart-bm3-bronze-650w-tt-premium-edition.html' },
    { re: /toughpower gf a3\b/i, w: [650, 750, 850, 1050, 1200], eff: 'Gold', plus: 'Gold', source: 'https://thermaltake.com/toughpower-gf-a3-gold-850w-tt-premium-edition.html' },
    // « Schwarz » est la couleur : la fiche de la boutique est la « Gaming Gold » (XP650R12, XP750R12, XP850R12).
    { re: /xilence schwarz\b/i, w: [650, 750, 850], eff: 'Gold', plus: 'Gold', source: 'https://www.xilence.net/en/power-supplies' }
];

/** Renvoie { plus, cyb, source } si la marque confirme la certification annoncée, sinon null. */
export const psuCertification = remember(psu => {
    const name = String((psu && psu.name) || '');
    const row = PSU_ROWS.find(r => r.eff === (psu && psu.efficiency) && r.w.includes(Number(psu.wattage)) && r.re.test(name));
    return row ? { plus: row.plus || '', cyb: row.cyb || '', source: row.source } : null;
});

/** Texte court : « 80 PLUS Gold et Cybenetics Gold ». */
export function psuCertificationText(info) {
    return [info.plus && `80 PLUS ${info.plus}`, info.cyb && `Cybenetics ${info.cyb}`].filter(Boolean).join(' et ');
}
