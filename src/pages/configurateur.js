import { offerSellerIsDirect, offerIsStale, formatOfferAge, sortOffers, pickBestOffer, optimizeBasketOffers } from './offer-logic.js';
import { caseDimensionWarning, gpuTooLong } from './compat-logic.js';
import { promoMatchesProduct, promoMatchesBasket, promoRequiresDirect } from './promo-logic.js';
import { fetchJson } from './fetch-retry.js';

/**
 * HelPConfig - Configurateur PC
 * Les composants, prix et liens marchands viennent de public/data/components.json.
 * Le fichier est relu automatiquement (toutes les 5 min et au retour sur l'onglet) :
 * si scripts/update-prices.mjs a actualisé les prix, l'affichage se met à jour sans recharger la page.
 */

const CATEGORY_LABELS = {
    cpu: 'Processeur (CPU)',
    gpu: 'Carte graphique (GPU)',
    motherboard: 'Carte mère',
    ram: 'Mémoire RAM',
    storage: 'Stockage (SSD)',
    psu: 'Alimentation (PSU)',
    case: 'Boîtier',
    cooling: 'Refroidissement'
};

const CATEGORY_ORDER = ['cpu', 'gpu', 'motherboard', 'ram', 'storage', 'psu', 'case', 'cooling'];
const MULTI_CATEGORIES = ['ram', 'storage'];

const state = {
    products: [],
    productById: new Map(),
    retailers: [],
    offers: {},
    offersUpdatedAt: null,
    history: {},
    promos: [],
    promoUpdatedAt: null,
    updatedAt: null,
    pricesSignature: '',
    loaded: false,
    loadError: false,
    linkIndex: null,
    budgetBuild: null,
    discordUsage: 'gaming-1440',
    analyzerTab: 'perf',
    perfRes: '1440p',
    modal: { category: null, row: null, search: '', filterCompatible: true, filters: {}, sort: 'price-asc', includeThirdParty: false },
    health: null,
    watchlist: [],
    basketOverrides: {},
    basketProposal: []
};

// Les prix sont actualisés en continu par le script de relevé : on recharge les données toutes les 30 s
const REFRESH_INTERVAL_MS = 30000;
const BUILD_STORAGE_KEY = 'helpconfig_build_v1';
const WATCHLIST_STORAGE_KEY = 'helpconfig_watchlist_v1';
const WATCHLIST_MAX = 30;

export function initConfigurateur() {
    const modal = document.getElementById('component-modal');
    if (!modal) return;

    const productList = document.getElementById('product-list');
    const searchInput = modal.querySelector('.search-input');
    const filterInput = modal.querySelector('.compat-filter');
    const thirdPartyInput = modal.querySelector('.thirdparty-filter');
    const closeBtn = modal.querySelector('.modal-close');
    const overlay = modal.querySelector('.modal-overlay');
    const builder = document.querySelector('.config-builder');
    const shareBtn = document.querySelector('.btn-share');
    const restartBtn = document.getElementById('btn-restart');
    loadWatchlist();
    setupLinkAdd();

    if (builder) {
        builder.addEventListener('click', function (e) {
            const selectBtn = e.target.closest('.btn-select');
            if (selectBtn) {
                const row = selectBtn.closest('.component-row');
                if (row) openModal(modal, row.dataset.category, row);
                return;
            }
            const addBtn = e.target.closest('.btn-add');
            if (addBtn) {
                const category = addBtn.getAttribute('data-component');
                const row = addExtraRow(category);
                if (row) {
                    renumberExtras(category);
                    openModal(modal, category, row);
                }
                return;
            }
            const removeManualBtn = e.target.closest('[data-remove-manual]');
            if (removeManualBtn) {
                const row = removeManualBtn.closest('.component-row');
                if (!row) return;
                const category = row.dataset.category;
                if (row.classList.contains('extra-slot')) row.remove();
                else clearRowSelection(row);
                renumberExtras(category);
                updateUI();
                return;
            }
            const removeBtn = e.target.closest('.btn-remove');
            if (removeBtn) {
                const row = removeBtn.closest('.component-row');
                if (!row) return;
                const category = row.dataset.category;
                if (row.classList.contains('extra-slot')) row.remove();
                else clearRowSelection(row);
                renumberExtras(category);
                updateUI();
            }
        });
    }

    if (productList) {
        productList.addEventListener('click', function (e) {
            const watchBtn = e.target.closest('[data-watch]');
            if (watchBtn) {
                const id = watchBtn.getAttribute('data-watch');
                const before = isWatched(id);
                const now = toggleWatch(id);
                if (before !== now) syncWatchButtons(id, now);
                return;
            }
            const pickBtn = e.target.closest('[data-pick]');
            if (!pickBtn || pickBtn.disabled) return;
            const row = state.modal.row;
            if (!row) return;
            const id = pickBtn.getAttribute('data-pick');

            if (row.dataset.productId === id) {
                // Retirer le composant
                delete row.dataset.productId;
                if (row.classList.contains('extra-slot')) {
                    const category = row.dataset.category;
                    row.remove();
                    renumberExtras(category);
                }
            } else {
                row.dataset.productId = id;
                delete row.dataset.manual;
            }
            closeModal(modal);
            updateUI();
        });
    }

    if (searchInput) {
        searchInput.addEventListener('input', function () {
            state.modal.search = searchInput.value;
            renderModalList();
        });
    }

    if (filterInput) {
        filterInput.addEventListener('change', function () {
            state.modal.filterCompatible = filterInput.checked;
            renderModalList();
        });
    }

    if (thirdPartyInput) {
        thirdPartyInput.checked = !!state.modal.includeThirdParty;
        thirdPartyInput.addEventListener('change', function () {
            state.modal.includeThirdParty = thirdPartyInput.checked;
            renderModalList();
        });
    }

    const filtersEl = document.getElementById('modal-filters');
    if (filtersEl) {
        filtersEl.addEventListener('change', function (e) {
            const select = e.target.closest('select[data-filter]');
            if (!select) return;
            const key = select.dataset.filter;
            if (select.value) state.modal.filters[key] = select.value;
            else delete state.modal.filters[key];
            select.classList.toggle('active', !!select.value);
            updateModalFilterReset();
            renderModalList();
        });
        filtersEl.addEventListener('click', function (e) {
            if (!e.target.closest('#modal-filter-reset')) return;
            state.modal.filters = {};
            renderModalFilters(state.modal.category);
            renderModalList();
        });
    }

    const sortSelect = document.getElementById('modal-sort');
    if (sortSelect) {
        sortSelect.addEventListener('change', function () {
            state.modal.sort = sortSelect.value || 'price-asc';
            renderModalList();
        });
    }

    if (closeBtn) closeBtn.addEventListener('click', () => closeModal(modal));
    if (overlay) overlay.addEventListener('click', () => closeModal(modal));

    document.addEventListener('keydown', function (e) {
        if (!modal.classList.contains('active')) return;
        if (e.key === 'Escape') {
            closeModal(modal);
            return;
        }
        if (e.key !== 'Tab') return;
        // Garder le focus dans la fenêtre tant qu'elle est ouverte
        const focusables = [...modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
            .filter(el => el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
        }
    });

    if (shareBtn) {
        shareBtn.addEventListener('click', function () {
            if (shareBtn.disabled) return;
            const url = location.href;
            const done = () => {
                const old = shareBtn.textContent;
                shareBtn.textContent = 'Lien copié !';
                setTimeout(() => { shareBtn.textContent = old; }, 2000);
            };
            // Sur mobile, proposer le partage natif s'il existe
            if (navigator.share) {
                navigator.share({ title: 'Ma configuration PC HelPConfig', url }).catch(() => {});
                return;
            }
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).then(done, () => window.prompt('Copie ce lien pour partager ta configuration :', url));
            } else {
                window.prompt('Copie ce lien pour partager ta configuration :', url);
            }
        });
    }

    if (restartBtn) {
        restartBtn.addEventListener('click', function () {
            if (!confirm('Voulez-vous vraiment recommencer une nouvelle configuration ?')) return;
            document.querySelectorAll('.component-row[data-category]').forEach(row => {
                clearRowSelection(row);
            });
            ['ram', 'storage'].forEach(category => {
                const slots = document.getElementById(category + '-slots');
                if (slots) slots.innerHTML = '';
            });
            state.basketOverrides = {};
            state.basketProposal = [];
            closeModal(modal);
            updateUI();
        });
    }

    const budgetBtn = document.getElementById('budget-generate');
    if (budgetBtn) budgetBtn.addEventListener('click', generateBudgetBuild);
    const budgetAmount = document.getElementById('budget-amount');
    if (budgetAmount) {
        budgetAmount.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                generateBudgetBuild();
            }
        });
    }
    const budgetAssistant = document.getElementById('budget-assistant');
    if (budgetAssistant) {
        budgetAssistant.addEventListener('click', function (e) {
            const preset = e.target.closest('.budget-preset');
            if (preset) {
                applyBudgetPreset(preset);
                return;
            }
            const chip = e.target.closest('.budget-chip');
            if (!chip) return;
            const pressed = chip.getAttribute('aria-pressed') === 'true';
            chip.setAttribute('aria-pressed', pressed ? 'false' : 'true');
            saveBudgetPrefs();
        });
        budgetAssistant.addEventListener('change', function (e) {
            if (e.target && e.target.id === 'budget-periphs') syncBudgetPeriphField();
            saveBudgetPrefs();
        });
    }
    const budgetLauncher = document.getElementById('budget-launcher');
    if (budgetLauncher) {
        budgetLauncher.addEventListener('click', function () {
            const panel = document.getElementById('budget-assistant');
            setBudgetPanel(!!(panel && panel.hidden));
        });
    }
    const budgetClose = document.getElementById('budget-close');
    if (budgetClose) budgetClose.addEventListener('click', function () { setBudgetPanel(false); });
    document.addEventListener('keydown', function (e) {
        const panel = document.getElementById('budget-assistant');
        if (e.key === 'Escape' && panel && !panel.hidden) setBudgetPanel(false);
    });
    document.addEventListener('click', function (e) {
        const dock = document.getElementById('budget-dock');
        const panel = document.getElementById('budget-assistant');
        if (!dock || !panel || panel.hidden) return;
        if (e.target.closest('#component-modal')) return;
        if (!dock.contains(e.target)) setBudgetPanel(false);
    });
    restoreBudgetPrefs();
    syncBudgetPeriphField();
    const budgetResult = document.getElementById('budget-result');
    if (budgetResult) {
        budgetResult.addEventListener('click', function (e) {
            const applyBtn = e.target.closest('[data-apply-build]');
            if (applyBtn) applyBudgetBuild(applyBtn);
        });
    }
    const basketContent = document.getElementById('basket-content');
    if (basketContent) {
        basketContent.addEventListener('click', function (e) {
            if (e.target.closest('#copy-basket')) { copyBasket(); return; }
            if (e.target.closest('[data-apply-optimization]')) { applyBasketOptimization(); return; }
            if (e.target.closest('#reset-basket-choices')) { state.basketOverrides = {}; updateUI(); return; }
            const promoBtn = e.target.closest('.promo-code');
            if (promoBtn) copyPromo(promoBtn);
        });
    }
    const discordUsage = document.getElementById('discord-usage');
    if (discordUsage) {
        discordUsage.addEventListener('change', function () {
            state.discordUsage = discordUsage.value;
            renderDiscordExport(Object.values(getSelectionFromRows()).flat());
        });
    }
    const copyDiscordBtn = document.getElementById('copy-discord');
    if (copyDiscordBtn) copyDiscordBtn.addEventListener('click', copyDiscordText);
    const watchlistContent = document.getElementById('watchlist-content');
    if (watchlistContent) {
        watchlistContent.addEventListener('click', function (e) {
            const btn = e.target.closest('[data-unwatch]');
            if (!btn) return;
            const id = btn.getAttribute('data-unwatch');
            state.watchlist = state.watchlist.filter(item => item.id !== id);
            saveWatchlist();
            renderWatchlist();
            syncWatchButtons(id, false);
        });
        watchlistContent.addEventListener('submit', function (e) {
            const form = e.target.closest('[data-target-form]');
            if (!form) return;
            e.preventDefault();
            const id = form.getAttribute('data-target-form');
            const item = state.watchlist.find(entry => entry.id === id);
            if (!item) return;
            const raw = String(new FormData(form).get('target') || '').trim().replace(',', '.');
            if (!raw) {
                item.targetPrice = null;
            } else {
                const value = Number(raw);
                if (!Number.isFinite(value) || value <= 0 || value > 100000) {
                    window.alert('Entre un objectif de prix valide en euros (par exemple 199,90).');
                    form.querySelector('input')?.focus();
                    return;
                }
                item.targetPrice = Math.round(value * 100) / 100;
            }
            saveWatchlist();
            renderWatchlist();
        });
    }

    const analyzer = document.getElementById('analyzer-section');
    if (analyzer) {
        analyzer.addEventListener('click', function (e) {
            const tabBtn = e.target.closest('[data-analyzer-tab]');
            if (tabBtn) {
                setAnalyzerTab(tabBtn.getAttribute('data-analyzer-tab'));
                return;
            }
            const resBtn = e.target.closest('[data-perf-res]');
            if (resBtn) {
                const res = resBtn.getAttribute('data-perf-res');
                if (res && PERF_RESOLUTIONS.some(r => r.value === res)) {
                    state.perfRes = res;
                    updateUI();
                }
            }
        });
        // Onglets : flèches gauche / droite, Début et Fin au clavier
        analyzer.addEventListener('keydown', function (e) {
            const tabBtn = e.target.closest('[data-analyzer-tab]');
            if (!tabBtn) return;
            const tabs = [...analyzer.querySelectorAll('[data-analyzer-tab]')];
            const index = tabs.indexOf(tabBtn);
            let next = -1;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % tabs.length;
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index - 1 + tabs.length) % tabs.length;
            else if (e.key === 'Home') next = 0;
            else if (e.key === 'End') next = tabs.length - 1;
            if (next < 0) return;
            e.preventDefault();
            tabs[next].focus();
            setAnalyzerTab(tabs[next].getAttribute('data-analyzer-tab'));
        });
        setAnalyzerTab(state.analyzerTab);
    }

    loadData(modal);
    loadHealth();
    startAutoRefresh(modal);
}

function loadData(modal) {
    const componentsPromise = fetchJson('/data/components.json');
    // Un fichier secondaire indisponible ne doit pas effacer les données déjà affichées :
    // on transmet null et applyData conserve les dernières valeurs valides.
    const offersPromise = fetchJson('/data/offers.json').catch(() => null);
    const historyPromise = fetchJson('/data/price-history.json').catch(() => null);
    const promosPromise = fetchJson('/data/promo-codes.json').catch(() => null);

    return Promise.all([componentsPromise, offersPromise, historyPromise, promosPromise])
        .then(([data, offersData, historyData, promosData]) => {
            if (!data || !Array.isArray(data.components)) throw new Error('Données composants invalides');
            const initial = !state.loaded;
            const changed = applyData(data, offersData, historyData, promosData);
            if (initial) {
                state.loaded = true;
                restoreFromUrl();
            }
            if (initial || changed) {
                updateUI();
                if (!initial && modal && modal.classList.contains('active')) {
                    renderModalList();
                }
            }
            return changed;
        })
        .catch(() => {
            if (!state.loaded) {
                state.loadError = true;
                updateUI();
            }
        });
}

function applyData(data, offersData, historyData, promosData) {
    const products = Array.isArray(data.components) ? data.components : [];
    const freshOffers = !!(offersData && offersData.offers && typeof offersData.offers === 'object');
    const offers = freshOffers ? offersData.offers : (state.loaded ? state.offers : {});
    const offersUpdatedAt = freshOffers ? (offersData.updatedAt || null) : (state.loaded ? state.offersUpdatedAt : null);
    const freshHistory = !!(historyData && historyData.products && typeof historyData.products === 'object');
    const history = freshHistory ? historyData.products : (state.loaded ? state.history : {});
    const freshPromos = !!(promosData && Array.isArray(promosData.codes));
    const promos = freshPromos ? promosData.codes : (state.loaded ? state.promos : []);
    const signature = products.map(p => `${p.id}:${p.price}:${p.priceUpdatedAt || ''}`).join('|')
        + '|' + (data.updatedAt || '')
        + '|' + JSON.stringify(offers)
        + '|' + (offersUpdatedAt || '')
        + '|' + JSON.stringify(history)
        + '|' + JSON.stringify(promos);
    const changed = signature !== state.pricesSignature;

    state.products = products;
    state.retailers = Array.isArray(data.retailers) ? data.retailers : [];
    state.offers = offers;
    state.offersUpdatedAt = offersUpdatedAt;
    state.history = history;
    state.promos = promos;
    state.promoUpdatedAt = freshPromos ? (promosData.updatedAt || null) : (state.loaded ? state.promoUpdatedAt : null);
    state.updatedAt = data.updatedAt || null;
    state.productById = new Map(products.map(p => [p.id, p]));
    state.linkIndex = null;
    state.pricesSignature = signature;
    state.loadError = false;
    return changed;
}

function startAutoRefresh(modal) {
    const refresh = () => {
        if (!document.hidden) { loadData(modal); loadHealth(); }
    };
    setInterval(refresh, REFRESH_INTERVAL_MS);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refresh();
    });
}

/* ============================================
   MODAL
   ============================================ */

function openModal(modal, category, row) {
    state.modal.lastFocus = document.activeElement;
    state.modal.category = category;
    state.modal.row = row;
    state.modal.search = '';
    state.modal.filters = {};
    state.modal.sort = 'price-asc';

    const title = document.getElementById('modal-title');
    if (title) {
        title.textContent = (row.dataset.productId ? 'Modifier : ' : 'Choisir : ') + (CATEGORY_LABELS[category] || 'Composant');
    }
    const searchInput = modal.querySelector('.search-input');
    if (searchInput) searchInput.value = '';
    const thirdPartyInput = modal.querySelector('.thirdparty-filter');
    if (thirdPartyInput) thirdPartyInput.checked = !!state.modal.includeThirdParty;
    const sortSelect = document.getElementById('modal-sort');
    if (sortSelect) {
        sortSelect.value = 'price-asc';
        const perfOption = sortSelect.querySelector('option[value="perf-desc"]');
        if (perfOption) perfOption.hidden = !(category === 'cpu' || category === 'gpu');
    }
    renderModalFilters(category);

    renderModalList();
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
    if (searchInput) setTimeout(() => searchInput.focus({ preventScroll: true }), 60);
}

function closeModal(modal) {
    const row = state.modal.row;
    if (row && row.classList.contains('extra-slot') && !row.dataset.productId) {
        const category = row.dataset.category;
        row.remove();
        renumberExtras(category);
    }
    const lastFocus = state.modal.lastFocus;
    state.modal.category = null;
    state.modal.row = null;
    state.modal.lastFocus = null;
    modal.classList.remove('active');
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) {
        lastFocus.focus({ preventScroll: true });
    }
}

function chipsetOf(name) {
    const m = String(name || '').match(/\b([ABHXZ]\d{3})(E)?/i);
    return m ? m[1].toUpperCase() + (m[2] ? 'E' : '') : '';
}

function modalFilterDefs(category) {
    const defs = [];
    if (category === 'cpu') {
        defs.push({ key: 'cpu-brand', label: 'Marque', get: p => (/ryzen|amd/i.test(p.name) ? 'AMD' : (/intel|core|ultra/i.test(p.name) ? 'Intel' : '')) });
        defs.push({ key: 'socket', label: 'Socket', get: p => p.socket || '' });
        defs.push({ key: 'cpu-ram', label: 'Mémoire', get: p => (Array.isArray(p.ramTypes) ? p.ramTypes.join(' / ') : '') });
    } else if (category === 'gpu') {
        defs.push({ key: 'gpu-brand', label: 'Marque', get: p => (/geforce|rtx|gtx/i.test(p.name) ? 'NVIDIA' : (/radeon|\brx\b/i.test(p.name) ? 'AMD' : (/\barc\b/i.test(p.name) ? 'Intel' : ''))) });
        defs.push({ key: 'gpu-vram', label: 'Mémoire vidéo', numeric: true, format: v => `${v} Go`, get: p => { const m = String(p.name).match(/(\d+)\s*Go\b/); return m ? m[1] : ''; } });
        defs.push({ key: 'gpu-length', label: 'Longueur max', type: 'max', unit: 'mm', ticks: [200, 220, 240, 260, 280, 300, 320, 340], get: p => p.length });
    } else if (category === 'motherboard') {
        defs.push({ key: 'socket', label: 'Socket', get: p => p.socket || '' });
        defs.push({ key: 'chipset', label: 'Chipset', get: p => chipsetOf(p.name) });
        defs.push({ key: 'form-factor', label: 'Format', get: p => p.formFactor || '' });
        defs.push({ key: 'mb-ram', label: 'Mémoire', get: p => p.ramType || '' });
        defs.push({ key: 'wifi', label: 'Wi-Fi intégré', type: 'boolean', get: p => WIFI_BOARD_RE.test(p.name) });
    } else if (category === 'ram') {
        defs.push({ key: 'ram-format', label: 'Format', get: p => (String(p.formFactor || 'DIMM').toUpperCase() === 'SODIMM' ? 'SODIMM (portable)' : 'DIMM (PC fixe)') });
        defs.push({ key: 'ram-type', label: 'Génération', get: p => p.type || '' });
        defs.push({ key: 'ram-capacity', label: 'Capacité', numeric: true, format: v => `${v} Go`, get: p => (p.capacityGo ? String(p.capacityGo) : '') });
        defs.push({ key: 'ram-modules', label: 'Barrettes', numeric: true, format: v => `${v} barrette${Number(v) > 1 ? 's' : ''}`, get: p => String(p.modules || 1) });
        defs.push({ key: 'ram-speed', label: 'Vitesse min', type: 'min', unit: 'MHz', ticks: [3600, 5600, 6000, 6400, 8000], get: p => p.speed });
    } else if (category === 'storage') {
        defs.push({ key: 'interface', label: 'Interface', get: p => p.interface || '' });
        defs.push({ key: 'storage-capacity', label: 'Capacité min', type: 'min', options: [500, 1000, 2000, 4000], format: v => Number(v) >= 1000 ? `${Number(v) / 1000} To` : `${v} Go`, get: p => p.capacityGo });
    } else if (category === 'psu') {
        defs.push({ key: 'psu-watts', label: 'Puissance min', type: 'min', unit: 'W', options: [650, 750, 850, 1000, 1200], get: p => p.wattage });
        defs.push({ key: 'efficiency', label: 'Rendement', format: v => `80+ ${v}`, get: p => p.efficiency || '' });
    } else if (category === 'case') {
        defs.push({ key: 'case-format', label: 'Accepte', type: 'includes', options: ['ATX', 'mATX', 'ITX'], get: p => (Array.isArray(p.formFactors) ? p.formFactors : []) });
        defs.push({ key: 'case-gpu', label: 'GPU max au moins', type: 'min', unit: 'mm', ticks: [220, 260, 300, 330, 360], get: p => p.maxGpuLength });
    } else if (category === 'cooling') {
        defs.push({ key: 'cooler-type', label: 'Type', get: p => (p.coolerType === 'aio' ? 'Watercooling' : 'Ventirad') });
        defs.push({ key: 'cooling-socket', label: 'Socket', type: 'includes', get: p => (Array.isArray(p.sockets) ? p.sockets : []) });
        defs.push({ key: 'cooling-tdp', label: 'TDP max au moins', type: 'min', unit: 'W', ticks: [180, 220, 250, 300], get: p => p.tdpRating });
        defs.push({ key: 'cooler-height', label: 'Hauteur ventirad max', type: 'max', unit: 'mm', ticks: [150, 155, 160, 165], get: p => (p.coolerType === 'air' ? p.heightMm : null) });
        defs.push({ key: 'cooler-rad', label: 'Radiateur AIO max', type: 'max', unit: 'mm', ticks: [240, 280, 360], get: p => (p.coolerType === 'aio' ? p.radiatorMm : null) });
    }
    return defs;
}

function modalProductMatchesFilter(def, product, want) {
    const raw = def.get(product);
    if (def.type === 'min') return Number(raw) >= Number(want);
    if (def.type === 'max') {
        const n = Number(raw);
        return Number.isFinite(n) && n > 0 && n <= Number(want);
    }
    if (def.type === 'includes') return Array.isArray(raw) && raw.includes(want);
    if (def.type === 'boolean') return (raw ? 'oui' : 'non') === want;
    return String(raw == null ? '' : raw) === want;
}

function modalFilterOptions(def, products) {
    if (def.options) return def.options.slice();
    if (def.type === 'boolean') return ['oui', 'non'];
    if (def.type === 'min' || def.type === 'max') {
        const present = products.map(def.get).map(Number).filter(n => Number.isFinite(n) && n > 0);
        if (!present.length) return [];
        const lo = Math.min(...present);
        const hi = Math.max(...present);
        const values = (def.ticks || []).filter(t => t >= lo && t <= hi);
        return values.length ? values : [def.type === 'min' ? lo : hi];
    }
    const set = new Set();
    products.forEach(p => {
        const v = def.get(p);
        if (v != null && v !== '') set.add(String(v));
    });
    const values = [...set];
    if (def.numeric) values.sort((a, b) => Number(a) - Number(b));
    else values.sort((a, b) => a.localeCompare(b, 'fr'));
    return values;
}

function updateModalFilterReset() {
    const btn = document.getElementById('modal-filter-reset');
    if (!btn) return;
    const count = Object.keys(state.modal.filters || {}).length;
    btn.disabled = count === 0;
    btn.textContent = count ? `Réinitialiser les filtres (${count})` : 'Réinitialiser les filtres';
}

function renderModalFilters(category) {
    const box = document.getElementById('modal-filters');
    if (!box) return;
    const defs = modalFilterDefs(category);
    if (!defs.length) {
        box.innerHTML = '';
        return;
    }
    const products = state.products.filter(p => p.category === category);
    const active = state.modal.filters || {};
    const html = defs.map(def => {
        const values = modalFilterOptions(def, products).map(String);
        if (!values.length) return '';
        const current = active[def.key] || '';
        const options = ['<option value="">Tous</option>'].concat(values.map(v => {
            let label = v;
            if (def.type === 'boolean') label = v === 'oui' ? 'Oui' : 'Non';
            else if (def.format) label = def.format(v);
            else if (def.type === 'min') label = `≥ ${v} ${def.unit || ''}`.trim();
            else if (def.type === 'max') label = `≤ ${v} ${def.unit || ''}`.trim();
            return `<option value="${escapeHtml(v)}"${v === current ? ' selected' : ''}>${escapeHtml(label)}</option>`;
        })).join('');
        return `<label class="modal-filter"><span>${escapeHtml(def.label)}</span><select data-filter="${escapeHtml(def.key)}" class="${current ? 'active' : ''}">${options}</select></label>`;
    }).filter(Boolean).join('');
    box.innerHTML = html ? `${html}<button type="button" class="modal-filter-reset" id="modal-filter-reset" disabled>Réinitialiser les filtres</button>` : '';
    updateModalFilterReset();
}

function compareModalProducts(a, b, mode) {
    const pa = effectivePrice(a);
    const pb = effectivePrice(b);
    if (mode === 'price-desc') return pb - pa || a.name.localeCompare(b.name, 'fr');
    if (mode === 'perf-desc') return (Number(b.perfScore) || 0) - (Number(a.perfScore) || 0) || pa - pb;
    if (mode === 'name-asc') return a.name.localeCompare(b.name, 'fr');
    return pa - pb || a.name.localeCompare(b.name, 'fr');
}

function renderModalList() {
    const listEl = document.getElementById('product-list');
    const { category, row } = state.modal;
    if (!listEl || !category || !row) return;

    if (state.loadError) {
        listEl.innerHTML = '<p class="placeholder-text">Impossible de charger la liste des composants (public/data/components.json).</p>';
        return;
    }

    const defs = modalFilterDefs(category);
    const filters = state.modal.filters || {};
    const activeDefs = defs.filter(def => filters[def.key]);
    const q = normalizeText(state.modal.search);
    const sortMode = state.modal.sort || 'price-asc';
    const evaluated = state.products
        .filter(p => p.category === category)
        .map(p => ({ p, errs: candidateErrors(category, p, row) }))
        .sort((a, b) => (a.errs.length ? 1 : 0) - (b.errs.length ? 1 : 0) || compareModalProducts(a.p, b.p, sortMode));

    let hidden = 0;
    let hiddenByFilter = 0;
    let shown = 0;
    const cards = [];
    const RENDER_CAP = 120;

    // RAM portable (SODIMM) : montrée sur demande (filtre Format ou recherche), même si elle est incompatible avec un PC fixe.
    const sodimmAsked = category === 'ram' && (String(filters['ram-format'] || '').toUpperCase().includes('SODIMM') || q.includes('sodimm'));

    evaluated.forEach(({ p, errs }) => {
        const incompatible = errs.length > 0;
        if (incompatible && state.modal.filterCompatible && !sodimmAsked) {
            hidden++;
            return;
        }
        if (q && !normalizeText(p.name + ' ' + specsText(p)).includes(q)) return;
        if (activeDefs.some(def => !modalProductMatchesFilter(def, p, filters[def.key]))) {
            hiddenByFilter++;
            return;
        }
        if (cards.length < RENDER_CAP) cards.push(renderCard(p, errs, row));
        shown++;
    });

    let html = '';
    if (hidden > 0) {
        html += `<p class="product-hidden-note">${hidden} composant${hidden > 1 ? 's' : ''} incompatible${hidden > 1 ? 's' : ''} masqué${hidden > 1 ? 's' : ''}.</p>`;
    }
    if (shown > 0 && (activeDefs.length > 0 || hiddenByFilter > 0 || q)) {
        html += `<p class="modal-result-note">${shown} composant${shown > 1 ? 's' : ''} affiché${shown > 1 ? 's' : ''}${activeDefs.length ? ` · ${activeDefs.length} filtre${activeDefs.length > 1 ? 's' : ''} actif${activeDefs.length > 1 ? 's' : ''}` : ''}${hiddenByFilter ? ` · ${hiddenByFilter} masqué${hiddenByFilter > 1 ? 's' : ''} par les filtres` : ''}</p>`;
    }
    if (shown > cards.length) {
        html += `<p class="modal-result-note">${cards.length} premiers résultats affichés sur ${shown} — affine la recherche ou les filtres pour voir les autres.</p>`;
    }
    if (shown === 0) {
        html += `<p class="product-empty">Aucun composant ne correspond${q ? ' à ta recherche' : ''}${activeDefs.length ? ' avec ces filtres' : ''}${hidden > 0 ? ' (les composants incompatibles sont masqués)' : ''}.</p>`;
    } else {
        html += cards.join('');
    }
    listEl.innerHTML = html;
}

function renderCard(p, errs, row) {
    const incompatible = errs.length > 0;
    const current = row.dataset.productId === p.id;
    const watched = isWatched(p.id);
    const bestOffer = getBestOffer(p.id);
    const offers = getOffers(p.id);
    const outOfStock = offers.length > 0 && !offers.some(o => o.stock);
    const encoded = encodeURIComponent(p.name);
    const encodedDash = encodeURIComponent(p.name.trim().replace(/\s+/g, '-'));
    const encodedUnderscore = encodeURIComponent(p.name.trim().replace(/\s+/g, '_'));
    const links = state.retailers.map(r => {
        const url = r.url
            .replaceAll('{q-}', encodedDash)
            .replaceAll('{q_}', encodedUnderscore)
            .replaceAll('{q}', encoded);
        return `<a class="retailer-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.name)}</a>`;
    }).join('');

    const includeThirdParty = !!state.modal.includeThirdParty;
    const directStockOffers = offers.filter(o => o.stock && offerSellerIsDirect(o));
    // Case « Inclure les vendeurs tiers » décochée : les offres tierces sont masquées, sauf s'il n'y a aucune offre directe en stock.
    const displayOffers = includeThirdParty
        ? offers
        : offers.filter(o => offerSellerIsDirect(o) || (!directStockOffers.length && bestOffer && o === bestOffer));
    const hiddenThirdParty = offers.length - displayOffers.length;
    const bestIsThirdParty = !!(bestOffer && !offerSellerIsDirect(bestOffer));
    const priceMain = bestOffer
        ? (bestOffer.stale ? 'dernier prix connu ' : (bestIsThirdParty ? 'prix vendeur tiers ' : 'dès ')) + escapeHtml(formatPrice(bestOffer.total))
        : (outOfStock ? 'Rupture' : (p.price != null ? '≈ ' + escapeHtml(formatPrice(p.price)) : '--'));
    const bestPromos = bestOffer ? offerPromoCodes(bestOffer, p) : [];
    const bestSellerTier = bestOffer && bestOffer.seller && !offerSellerIsDirect(bestOffer) ? ` · vendeur tiers : ${escapeHtml(bestOffer.seller)}` : '';
    const priceSub = bestOffer
        ? (bestOffer.stale ? 'dernier prix connu, non actualisé' : (bestIsThirdParty ? 'vendeur tiers : ' + escapeHtml(bestOffer.merchant) : 'meilleur prix : ' + escapeHtml(bestOffer.merchant)))
            + (bestOffer.shippingEstimated ? ' · port estimé' : '')
            + (bestOffer.stale ? ` · ${escapeHtml(formatOfferAge(bestOffer.ageH))}` : '')
            + bestSellerTier
            + (bestPromos.length ? ` · code promo ${escapeHtml(bestPromos[0].code)}` : '')
        : (outOfStock ? 'aucune offre en stock' : (p.priceUpdatedAt ? 'prix actualisé' : 'prix indicatif'));
    const estimatedMerchants = new Set(displayOffers.filter(o => o.stock && o.shippingEstimated).map(o => o.merchant)).size;
    const caseNoDims = p.category === 'case' && (p.specsPartial || dimValue(p.maxGpuLength) == null || dimValue(p.maxCoolerHeight) == null);

    const offersHtml = displayOffers.length ? `<div class="product-offers">
            <span class="product-offers-label">Prix chez les marchands (port inclus ou estimé, vendeur et code promo quand connus)${estimatedMerchants ? ` · totaux avec port estimé pour ${estimatedMerchants} marchand${estimatedMerchants > 1 ? 's' : ''}` : ''} :</span>
            ${displayOffers.map(o => {
                const isBest = bestOffer && o.merchant === bestOffer.merchant && o.price === bestOffer.price && o.total === bestOffer.total;
                const meta = [];
                if (o.shipping === 0 && !o.shippingEstimated) meta.push('port inclus');
                else if (o.shippingEstimated) meta.push(`port estimé ${escapeHtml(formatPrice(o.shipping))} inclus dans le total`);
                else if (o.shipping > 0) meta.push(`${escapeHtml(formatPrice(o.price))} + ${escapeHtml(formatPrice(o.shipping))} de port`);
                if (o.seller) meta.push(offerSellerIsDirect(o) ? `Vendeur : ${escapeHtml(o.seller)}` : `Vendeur tiers : ${escapeHtml(o.seller)}`);
                meta.push(o.stale ? `périmé (${escapeHtml(formatOfferAge(o.ageH))})` : escapeHtml(formatOfferAge(o.ageH)));
                const promos = offerPromoCodes(o, p);
                if (promos.length) meta.push(`code promo ${escapeHtml(promos[0].code)}${promos.length > 1 ? ` (+${promos.length - 1})` : ''}`);
                if (!o.stock) meta.push('rupture');
                const title = `${o.merchant}${meta.length ? ' — ' + meta.join(' · ') : ''}`;
                const inner = `<span class="offer-main"><span class="offer-merchant">${escapeHtml(o.merchant)}</span><span class="offer-price">${escapeHtml(formatPrice(o.total))}</span></span>${meta.length ? `<span class="offer-meta">${meta.join(' · ')}</span>` : ''}`;
                const cls = `offer-chip${isBest ? ' best' : ''}${meta.length ? ' has-meta' : ''}${o.stale ? ' stale' : ''}`;
                return o.url
                    ? `<a class="${cls}" href="${escapeHtml(o.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(title)}">${inner}</a>`
                    : `<span class="${cls}" title="${escapeHtml(title)}">${inner}</span>`;
            }).join('')}
            ${hiddenThirdParty > 0 ? `<span class="offer-hidden-note">${hiddenThirdParty} offre${hiddenThirdParty > 1 ? 's' : ''} de vendeur${hiddenThirdParty > 1 ? 's' : ''} tiers masquée${hiddenThirdParty > 1 ? 's' : ''} : coche « Inclure les vendeurs tiers » pour les voir.</span>` : ''}
        </div>` : '';

    return `<article class="product-card${current ? ' selected' : ''}${incompatible ? ' incompatible' : ''}${outOfStock ? ' out-of-stock' : ''}">
        <div class="product-main">
            ${productMediaHtml(p)}
            <div class="product-info">
                <h4 class="product-name">${escapeHtml(p.name)}</h4>
                <p class="product-specs">${escapeHtml(specsText(p))}</p>
                ${incompatible ? `<p class="product-incompat">Incompatible : ${escapeHtml(errs[0])}</p>` : ''}
                ${outOfStock ? `<p class="product-stock-out">Rupture chez les marchands : aucune offre en stock pour l'instant.</p>` : ''}
                ${caseNoDims ? `<p class="product-stock-out">Dimensions non vérifiées (fiche incomplète) : vérifie la longueur de la carte graphique et la hauteur du ventirad chez le fabricant.</p>` : ''}
                ${historyChartHtml(p)}
            </div>
            <div class="product-buy">
                <span class="product-price${outOfStock ? ' is-out' : ''}">${priceMain}<small>${priceSub}</small></span>
                <div class="product-buy-actions">
                    <button type="button" class="btn btn-select product-pick" data-pick="${escapeHtml(p.id)}"${incompatible && !current ? ' disabled' : ''}>${current ? 'Retirer' : 'Choisir'}</button>
                    <button type="button" class="btn-watch${watched ? ' active' : ''}" data-watch="${escapeHtml(p.id)}" aria-pressed="${watched ? 'true' : 'false'}" title="${watched ? 'Retirer ce composant des prix suivis' : 'Suivre l’évolution du prix de ce composant'}">${watched ? '★ Suivi' : '☆ Suivre le prix'}</button>
                </div>
            </div>
        </div>
        ${offersHtml}
        <div class="product-links">
            <span class="product-links-label">Boutiques où l'acheter :</span>${links}
        </div>
    </article>`;
}

function formatDateShort(ts) {
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
}

function historyChartHtml(p) {
    const raw = state.history && Array.isArray(state.history[p.id]) ? state.history[p.id] : [];
    const points = raw
        .map(pt => ({ t: new Date(pt.date).getTime(), price: Number(pt.price) }))
        .filter(pt => Number.isFinite(pt.t) && Number.isFinite(pt.price) && pt.price > 0)
        .sort((a, b) => a.t - b.t);
    if (!points.length) return '';
    if (points.length === 1) {
        const p0 = points[0];
        const width = 168, height = 44;
        const cx = Math.round(width / 2), cy = Math.round(height / 2);
        return `<div class="price-history" title="Évolution du meilleur prix relevé">
            <svg class="price-history-chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Premier relevé du prix : ${escapeHtml(formatPrice(p0.price))}">
                <line x1="6" y1="${cy}" x2="${width - 6}" y2="${cy}" class="price-history-line dashed"></line>
                <circle cx="${cx}" cy="${cy}" r="3.5" class="price-history-dot"></circle>
            </svg>
            <div class="price-history-meta">
                <span>1er relevé le ${escapeHtml(formatDateShort(p0.t))} : ${escapeHtml(formatPrice(p0.price))}</span>
                <span class="price-history-note">La courbe se dessine à chaque actualisation.</span>
            </div>
        </div>`;
    }

    const width = 168, height = 44, padX = 4, padTop = 6, padBottom = 6;
    const prices = points.map(pt => pt.price);
    const min = Math.min(...prices), max = Math.max(...prices);
    const span = max - min;
    const coords = points.map((pt, i) => {
        const x = padX + (i / (points.length - 1)) * (width - padX * 2);
        const y = span === 0 ? height / 2 : padTop + (1 - (pt.price - min) / span) * (height - padTop - padBottom);
        return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    });
    const line = coords.map(c => c.join(',')).join(' ');
    const area = `${padX},${height - padBottom} ${line} ${width - padX},${height - padBottom}`;
    const first = points[0], last = points[points.length - 1];
    const diff = last.price - first.price;
    const pct = first.price ? (diff / first.price) * 100 : 0;
    const trendClass = diff < -0.005 ? 'down' : diff > 0.005 ? 'up' : 'flat';
    const [lx, ly] = coords[coords.length - 1];
    const trendText = Math.abs(diff) < 0.005
        ? 'stable'
        : `${diff > 0 ? '↑ +' : '↓ '}${pct.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} % depuis le ${formatDateShort(first.t)}`;

    return `<div class="price-history" title="Évolution du meilleur prix relevé">
        <svg class="price-history-chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Évolution du prix de ${escapeHtml(formatPrice(first.price))} à ${escapeHtml(formatPrice(last.price))}">
            <polygon points="${area}" class="price-history-area"></polygon>
            <polyline points="${line}" class="price-history-line"></polyline>
            <circle cx="${lx}" cy="${ly}" r="3" class="price-history-dot"></circle>
        </svg>
        <div class="price-history-meta">
            <span>${points.length} relevés · de ${escapeHtml(formatPrice(min))} à ${escapeHtml(formatPrice(max))}</span>
            <span class="price-history-trend ${trendClass}">${escapeHtml(trendText)}</span>
        </div>
    </div>`;
}

const CATEGORY_ICONS = {
    cpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 3v2M12 3v2M15 3v2M9 19v2M12 19v2M15 19v2M3 9h2M3 12h2M3 15h2M19 9h2M19 12h2M19 15h2"/></svg>',
    gpu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="10" rx="2"/><circle cx="8" cy="12" r="2.5"/><circle cx="15" cy="12" r="2.5"/><path d="M5 17v2h4v-2"/></svg>',
    motherboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><rect x="7" y="7" width="6" height="6"/><path d="M16 7h2M16 10h2M7 16h10"/></svg>',
    ram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="8" width="20" height="8" rx="1.5"/><path d="M6 16v3M10 16v3M14 16v3M18 16v3M7 11h2M11 11h2M15 11h2"/></svg>',
    storage: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="2"/><rect x="8" y="8" width="8" height="4"/><circle cx="16" cy="16" r="1"/><path d="M8 16h4"/></svg>',
    psu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="9" cy="12" r="3"/><path d="M15 10h4M15 14h4"/></svg>',
    case: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2"/><circle cx="12" cy="7" r="1.2"/><path d="M8 11h8M8 14h8M8 17h5"/></svg>',
    cooling: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="12" cy="12" r="3.5"/><path d="M12 8.5V6M12 15.5V18M8.5 12H6M15.5 12H18"/></svg>'
};

function productMediaHtml(p) {
    if (p.image) {
        return `<div class="product-media"><img class="product-thumb" src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy" decoding="async"></div>`;
    }
    const icon = CATEGORY_ICONS[p.category] || '';
    return `<div class="product-media product-media-fallback" aria-hidden="true">${icon}</div>`;
}

/* ============================================
   LIGNES & SÉLECTION
   ============================================ */

function getRows(category) {
    return Array.from(document.querySelectorAll(`.component-row[data-category="${category}"]`));
}

function addExtraRow(category) {
    const container = document.getElementById(category + '-slots');
    if (!container) return null;

    const label = category === 'ram' ? 'RAM supplémentaire' : 'SSD supplémentaire';
    const row = document.createElement('div');
    row.className = 'component-row extra-slot';
    row.dataset.category = category;
    row.innerHTML = `
        <div class="component-info">
            <span class="component-number sub-number">2</span>
            <div class="component-details">
                <h3>${label}</h3>
                <p class="component-desc">Cliquez sur Choisir pour sélectionner</p>
            </div>
        </div>
        <div class="component-actions">
            <button type="button" class="btn btn-select" data-component="${category}">Choisir</button>
            <span class="action-slot">
                <button type="button" class="btn btn-remove" title="Supprimer cet emplacement" aria-label="Supprimer cet emplacement">×</button>
            </span>
            <span class="component-price">--</span>
        </div>
    `;
    container.appendChild(row);
    return row;
}

function renumberExtras(category) {
    getRows(category).slice(1).forEach((row, index) => {
        const number = row.querySelector('.sub-number');
        if (number) number.textContent = index + 2;
    });
}

function clearRowSelection(row) {
    if (!row) return;
    delete row.dataset.productId;
    delete row.dataset.manual;
}

function rowManualProduct(row) {
    if (!row || !row.dataset.manual) return null;
    try {
        const data = JSON.parse(row.dataset.manual);
        if (!data || !data.name) return null;
        return {
            id: data.id || makeManualId(row.dataset.category, data.name, data.url || ''),
            category: row.dataset.category,
            name: String(data.name),
            price: data.price,
            url: data.url || '',
            store: data.store || '',
            image: safeImageUrl(data.image),
            manual: true
        };
    } catch (e) {
        return null;
    }
}

function rowProduct(row) {
    if (!row) return null;
    if (row.dataset.productId) return state.productById.get(row.dataset.productId) || null;
    return rowManualProduct(row);
}

function catalogOnly(list) {
    return (list || []).filter(p => p && !p.manual);
}

function makeManualId(category, name, url) {
    const str = `${name}|${url}`;
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    return `manual-${category}-${hash.toString(36)}`;
}

function placeManualItem(category, manual) {
    const rows = getRows(category);
    if (!rows.length) return null;
    let target;
    if (!MULTI_CATEGORIES.includes(category)) {
        target = rows[0];
    } else {
        const existing = rows.find(r => {
            const m = rowManualProduct(r);
            return m && m.id === manual.id;
        });
        if (existing) return { row: existing, already: true };
        target = rows.find(r => !r.dataset.productId && !r.dataset.manual) || addExtraRow(category);
    }
    if (!target) return null;
    delete target.dataset.productId;
    target.dataset.manual = JSON.stringify(manual);
    return { row: target, already: false };
}

function applyCatalogIdRow(id) {
    const product = state.productById.get(id);
    if (!product) return false;
    const category = product.category;
    const rows = getRows(category);
    if (!rows.length) return false;
    let target = null;
    if (!MULTI_CATEGORIES.includes(category)) {
        target = rows[0];
    } else {
        if (rows.some(r => r.dataset.productId === id)) return false;
        target = rows.find(r => !r.dataset.productId && !r.dataset.manual) || addExtraRow(category);
    }
    if (!target) return false;
    target.dataset.productId = id;
    delete target.dataset.manual;
    return true;
}

function applyCatalogProductToBuild(productId) {
    const product = state.productById.get(productId);
    if (!product) return null;
    const category = product.category;
    const rows = getRows(category);
    if (!rows.length) return null;
    if (!MULTI_CATEGORIES.includes(category) && rows[0].dataset.productId === productId) {
        return { product, row: rows[0], already: true };
    }
    if (MULTI_CATEGORIES.includes(category) && rows.some(r => r.dataset.productId === productId)) {
        return { product, row: rows.find(r => r.dataset.productId === productId), already: true };
    }
    if (!applyCatalogIdRow(productId)) return null;
    if (MULTI_CATEGORIES.includes(category)) renumberExtras(category);
    const row = getRows(category).find(r => r.dataset.productId === productId) || null;
    updateUI();
    return { product, row, already: false };
}

function applyManualItemToBuild(item) {
    if (!item) return null;
    const category = item.category;
    if (!CATEGORY_LABELS[category]) return null;
    const name = String(item.name || '').trim().slice(0, 140);
    if (!name) return null;
    const rawPrice = Number(item.price);
    const manual = {
        id: item.id || makeManualId(category, name, item.url || ''),
        name,
        price: Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice * 100) / 100 : null,
        url: item.url || '',
        store: String(item.store || '').slice(0, 40),
        image: safeImageUrl(item.image)
    };
    const placed = placeManualItem(category, manual);
    if (!placed) return null;
    const product = { ...manual, category, manual: true };
    if (placed.already) {
        const existing = rowManualProduct(placed.row);
        if (existing && !existing.image && manual.image) {
            manual.id = existing.id;
            placed.row.dataset.manual = JSON.stringify(manual);
            updateRow(placed.row);
            return { product: { ...manual, category, manual: true }, row: placed.row, already: false };
        }
        return { product, row: placed.row, already: true };
    }
    if (MULTI_CATEGORIES.includes(category)) renumberExtras(category);
    updateUI();
    return { product, row: placed.row, already: false };
}

function getSelectionFromRows(excludeRow) {
    const selection = {};
    CATEGORY_ORDER.forEach(category => { selection[category] = []; });
    document.querySelectorAll('.component-row[data-category]').forEach(row => {
        if (row === excludeRow) return;
        const category = row.dataset.category;
        if (!selection[category]) selection[category] = [];
        const product = rowProduct(row);
        if (product) selection[category].push(product);
    });
    return selection;
}

function updateRow(row) {
    if (row.dataset.productId && !state.productById.get(row.dataset.productId)) delete row.dataset.productId;
    const product = rowProduct(row);
    if (row.dataset.manual && !product) delete row.dataset.manual;

    const priceEl = row.querySelector('.component-price');
    if (priceEl) {
        if (!product) {
            priceEl.textContent = '--';
        } else if (product.manual) {
            const price = Number(product.price);
            priceEl.innerHTML = Number.isFinite(price) && price > 0
                ? `${escapeHtml(formatPrice(price))}<small class="price-merchant">Manuel</small>`
                : '<span class="price-manual">Prix non indiqué</span>';
        } else {
            const best = getBasketOffer(product);
            if (best) {
                priceEl.innerHTML = `${escapeHtml(formatPrice(best.total))}<small class="price-merchant">${escapeHtml(best.merchant)}</small>`;
            } else {
                priceEl.textContent = formatPrice(product.price);
            }
        }
    }

    const selectBtn = row.querySelector('.btn-select');
    if (selectBtn) selectBtn.textContent = product ? 'Modifier' : 'Choisir';

    row.classList.toggle('has-selection', !!product);

    let picked = row.querySelector('.component-picked');
    if (product) {
        if (!picked) {
            picked = document.createElement('p');
            picked.className = 'component-picked';
            const details = row.querySelector('.component-details');
            if (details) details.appendChild(picked);
        }
        if (product.manual) {
            const link = safeHttpUrl(product.url);
            const nameHtml = link
                ? `<a class="picked-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(product.name)}</a>`
                : `<span>${escapeHtml(product.name)}</span>`;
            const thumbHtml = product.image
                ? `<img class="picked-thumb" src="${escapeHtml(product.image)}" alt="" loading="lazy" decoding="async">`
                : '';
            picked.innerHTML = `${thumbHtml}<span class="picked-badge">Manuel</span>${nameHtml}<button type="button" class="picked-remove" data-remove-manual>Retirer</button>`;
            const thumbImg = picked.querySelector('img.picked-thumb');
            if (thumbImg) {
                // Visuel introuvable côté boutique : on retire la vignette et on garde le composant.
                thumbImg.addEventListener('error', () => {
                    thumbImg.remove();
                    try {
                        const saved = JSON.parse(row.dataset.manual || '{}');
                        if (saved && saved.image) {
                            delete saved.image;
                            row.dataset.manual = JSON.stringify(saved);
                        }
                    } catch (e) { /* rien */ }
                });
            }
        } else if (product.image) {
            picked.innerHTML = `<img class="picked-thumb" src="${escapeHtml(product.image)}" alt="" loading="lazy" decoding="async"><span>${escapeHtml(product.name)}</span>`;
        } else {
            picked.textContent = product.name;
        }
    } else if (picked) {
        picked.remove();
    }
}

function updateUI() {
    if (state.loadError) {
        const totalEl = document.getElementById('total-price');
        if (totalEl) totalEl.textContent = '--';
        return;
    }

    document.querySelectorAll('.component-row[data-category]').forEach(updateRow);

    const selection = getSelectionFromRows();

    const ramCount = document.getElementById('ram-count');
    if (ramCount) ramCount.textContent = `(${selection.ram.length})`;
    const storageCount = document.getElementById('storage-count');
    if (storageCount) storageCount.textContent = `(${selection.storage.length})`;

    const allProducts = Object.values(selection).flat();
    const selectedIds = new Set(allProducts.map(p => p.id));
    Object.keys(state.basketOverrides).forEach(id => { if (!selectedIds.has(id)) delete state.basketOverrides[id]; });
    const selectedCountEl = document.getElementById('selected-count');
    if (selectedCountEl) selectedCountEl.textContent = `${allProducts.length}/8`;
    const total = basketCostSummary(allProducts).total;
    const totalEl = document.getElementById('total-price');
    if (totalEl) totalEl.textContent = formatPrice(total);

    updatePriceNote();
    renderWarnings(selection);
    renderBasket(allProducts);
    renderWatchlist();
    renderAnalyzer(selection);
    syncUrl(allProducts);
}

function encodeCustomItems(items) {
    try {
        const bytes = new TextEncoder().encode(JSON.stringify(items));
        let bin = '';
        bytes.forEach(b => { bin += String.fromCharCode(b); });
        return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch (e) {
        return '';
    }
}

function decodeCustomItems(raw) {
    try {
        const normalized = String(raw || '').replace(/-/g, '+').replace(/_/g, '/');
        const bin = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4));
        const bytes = Uint8Array.from(bin, ch => ch.charCodeAt(0));
        const data = JSON.parse(new TextDecoder().decode(bytes));
        return Array.isArray(data) ? data : [];
    } catch (e) {
        return [];
    }
}

function syncUrl(allProducts) {
    const shareBtn = document.querySelector('.btn-share');
    if (shareBtn) shareBtn.disabled = allProducts.length === 0;

    const catalogIds = allProducts.filter(p => !p.manual).map(p => p.id);
    const manualItems = allProducts.filter(p => p.manual).map(p => {
        const item = { c: p.category, i: p.id, n: p.name, p: p.price || 0, u: p.url || '', s: p.store || '' };
        if (p.image) item.img = p.image;
        return item;
    });
    let query = '';
    if (catalogIds.length) query += '?config=' + catalogIds.join(',');
    if (manualItems.length) {
        const encoded = encodeCustomItems(manualItems);
        if (encoded) query += (query ? '&' : '?') + 'custom=' + encoded;
    }
    const url = location.pathname + query;
    try {
        history.replaceState(null, '', url);
    } catch (e) {
        // Environnement sans history (rare) : le partage utilisera l'URL actuelle.
    }
    // Garder la configuration en cours pour la retrouver au retour sur la page.
    try {
        if (catalogIds.length || manualItems.length) {
            localStorage.setItem(BUILD_STORAGE_KEY, JSON.stringify({ ids: catalogIds, manual: manualItems }));
        } else {
            localStorage.removeItem(BUILD_STORAGE_KEY);
        }
    } catch (e) { /* stockage local indisponible */ }
}

function readSavedBuild() {
    try {
        const raw = localStorage.getItem(BUILD_STORAGE_KEY) || '';
        if (!raw) return { ids: [], manual: [] };
        if (raw.trim().startsWith('{')) {
            const data = JSON.parse(raw);
            return {
                ids: Array.isArray(data.ids) ? data.ids.filter(id => typeof id === 'string' && id) : [],
                manual: Array.isArray(data.manual) ? data.manual : []
            };
        }
        // Ancien format : identifiants séparés par des virgules
        return { ids: raw.split(',').filter(Boolean), manual: [] };
    } catch (e) {
        return { ids: [], manual: [] };
    }
}

function restoreFromUrl() {
    const applyIds = (raw) => {
        let applied = 0;
        String(raw || '').split(',').forEach(id => {
            if (id && applyCatalogIdRow(id)) applied++;
        });
        return applied;
    };
    const applyManualItems = (items) => {
        let applied = 0;
        (Array.isArray(items) ? items : []).forEach(item => {
            if (!item || !item.n || !CATEGORY_LABELS[item.c]) return;
            const category = item.c;
            const name = String(item.n).trim().slice(0, 140);
            if (!name) return;
            const url = safeHttpUrl(item.u);
            const manual = {
                id: typeof item.i === 'string' && item.i ? item.i.slice(0, 80) : makeManualId(category, name, url || ''),
                name,
                price: Number(item.p) > 0 ? Math.round(Number(item.p) * 100) / 100 : null,
                url: url || '',
                store: String(item.s || '').slice(0, 40),
                image: safeImageUrl(item.img)
            };
            if (placeManualItem(category, manual)) applied++;
        });
        return applied;
    };

    const params = new URLSearchParams(location.search);
    const param = params.get('config') || '';
    const customRaw = params.get('custom') || '';
    const saved = readSavedBuild();
    let applied = 0;
    if (param || customRaw) {
        applied += param ? applyIds(param) : 0;
        applied += customRaw ? applyManualItems(decodeCustomItems(customRaw)) : 0;
    }
    // Lien de partage invalide ou périmé : reprendre la configuration sauvegardée
    if (!applied && (saved.ids.length || saved.manual.length)) {
        applied += applyIds(saved.ids.join(','));
        applied += applyManualItems(saved.manual);
    }
    if (!applied) return;

    MULTI_CATEGORIES.forEach(category => renumberExtras(category));
}

/* ============================================
   COMPATIBILITÉ
   ============================================ */

/* Alimentation : méthode de la fiche « Consommation d'un PC de jeu et choix de l'alimentation ».
   CPU en jeu / au pic : estimations par gamme (i5/R5 : 65/125 W, i7/R7 : 100/190 W, i9/R9 : 130/250 W).
   GPU : TDP constructeur. Reste du PC : 60 W. Tout est compté sur le rail 12 V (prudent).
   Alim conseillée : capacité standard la plus proche pour rester autour de 50 % de charge. */
const PSU_STANDARDS = [450, 550, 650, 750, 850, 1000, 1200, 1300, 1600];
const PSU_REST_WATTS = 60;
const PSU_EFFICIENCY = 0.93;

function cpuPowerProfile(cpu) {
    const name = String(cpu.name || '');
    if (/\bi3\b|Ryzen 3/i.test(name)) return { game: 55, peak: 110 };
    if (/\bi9\b|Ryzen 9|Ultra 9/i.test(name)) return { game: 130, peak: 250 };
    if (/\bi7\b|Ryzen 7|Ultra 7/i.test(name)) return { game: 100, peak: 190 };
    return { game: 65, peak: 125 };
}

function pickPsuStandard(rawWatts) {
    const target = rawWatts * 0.97;
    for (const watts of PSU_STANDARDS) {
        if (watts >= target) return watts;
    }
    return Math.ceil(rawWatts / 100) * 100;
}

function psuEstimate(cpu, gpu) {
    const profile = cpuPowerProfile(cpu);
    const gpuWatts = Number(gpu.tdp) || 0;
    const gameWatts = profile.game + gpuWatts + PSU_REST_WATTS;
    const peakWatts = profile.peak + gpuWatts + PSU_REST_WATTS;
    return {
        cpuGameWatts: profile.game,
        cpuPeakWatts: profile.peak,
        gpuWatts,
        restWatts: PSU_REST_WATTS,
        gameWatts,
        peakWatts,
        gameAmps: Math.round((gameWatts / 12) * 10) / 10,
        peakAmps: Math.round((peakWatts / 12) * 10) / 10,
        wallGameWatts: Math.round(gameWatts / PSU_EFFICIENCY),
        wallPeakWatts: Math.round(peakWatts / PSU_EFFICIENCY),
        moderateWatts: pickPsuStandard(gameWatts / 0.5),
        intensiveWatts: pickPsuStandard(peakWatts / 0.5),
        quietWatts: pickPsuStandard(peakWatts / 0.6),
        minimumWatts: pickPsuStandard(peakWatts / 0.8)
    };
}

function minimumWattage(cpu, gpu) {
    return psuEstimate(cpu, gpu).minimumWatts;
}

function recommendedWattage(cpu, gpu) {
    return psuEstimate(cpu, gpu).moderateWatts;
}

function computeErrors(selection) {
    const errors = [];
    const push = message => { if (!errors.includes(message)) errors.push(message); };

    // Les composants ajoutés manuellement n'ont pas de fiche technique : on ne les compare pas.
    const cpu = catalogOnly(selection.cpu)[0];
    const gpu = catalogOnly(selection.gpu)[0];
    const mb = catalogOnly(selection.motherboard)[0];
    const psu = catalogOnly(selection.psu)[0];
    const pcCase = catalogOnly(selection.case)[0];
    const cooling = catalogOnly(selection.cooling)[0];
    const rams = catalogOnly(selection.ram);

    if (cpu && mb && cpu.socket !== mb.socket) {
        push(`Socket incompatible : le processeur est ${cpu.socket} et la carte mère ${mb.socket}.`);
    }
    if (cpu && mb && !cpu.ramTypes.includes(mb.ramType)) {
        push(`La carte mère ${mb.ramType} n'est pas compatible avec ce processeur (${cpu.ramTypes.join(' / ')} uniquement).`);
    }
    if (mb) {
        rams.forEach(ram => {
            if (ram.type !== mb.ramType) {
                push(`RAM ${ram.type} incompatible avec la carte mère (${mb.ramType} requis).`);
            }
        });
    } else if (cpu) {
        rams.forEach(ram => {
            if (!cpu.ramTypes.includes(ram.type)) {
                push(`RAM ${ram.type} incompatible avec ce processeur (${cpu.ramTypes.join(' / ')} requis).`);
            }
        });
    }
    // Les barrettes SODIMM (portables, mini-PC) n'entrent pas dans les slots DIMM d'une carte mère de bureau.
    rams.forEach(ram => {
        if (String(ram.formFactor || '').toUpperCase() === 'SODIMM') {
            push('RAM portable SODIMM incompatible avec une carte mère de bureau : choisis une barrette DIMM (PC fixe).');
        }
    });

    const modules = rams.reduce((count, ram) => count + (ram.modules || 1), 0);
    if (modules > 4) {
        push(`Trop de barrettes RAM : ${modules} modules sélectionnés (4 maximum).`);
    }

    if (mb && pcCase && !pcCase.formFactors.includes(mb.formFactor)) {
        push(`Format de carte mère incompatible avec le boîtier : ${mb.formFactor} contre ${pcCase.formFactors.join(' / ')}.`);
    }
    if (gpu && pcCase && gpuTooLong(pcCase, gpu)) {
        push(`Carte graphique trop longue pour le boîtier : ${gpu.length} mm pour ${pcCase.maxGpuLength} mm disponibles.`);
    }

    if (cooling && cpu) {
        if (!cooling.sockets.includes(cpu.socket)) {
            push(`Refroidissement non compatible avec le socket ${cpu.socket}.`);
        }
        if (cooling.tdpRating < cpu.tdp) {
            push(`Refroidissement trop juste : prévu pour ${cooling.tdpRating} W, ce processeur peut chauffer jusqu'à ${cpu.tdp} W.`);
        }
    }
    if (cooling && pcCase) {
        if (cooling.coolerType === 'air' && dimValue(cooling.heightMm) != null && dimValue(pcCase.maxCoolerHeight) != null && cooling.heightMm > pcCase.maxCoolerHeight) {
            push(`Ventirad trop haut pour le boîtier : ${cooling.heightMm} mm pour ${pcCase.maxCoolerHeight} mm maximum.`);
        }
        if (cooling.coolerType === 'aio' && dimValue(cooling.radiatorMm) != null && dimValue(pcCase.maxRadiator) != null && cooling.radiatorMm > pcCase.maxRadiator) {
            push(`Radiateur trop grand pour le boîtier : ${cooling.radiatorMm} mm pour ${pcCase.maxRadiator} mm maximum.`);
        }
    }

    if (cpu && gpu && psu) {
        const est = psuEstimate(cpu, gpu);
        if (psu.wattage < est.minimumWatts) {
            push(`Alimentation insuffisante : ${est.minimumWatts} W minimum pour cette configuration (pic estimé à ${est.peakWatts} W), ${psu.wattage} W sélectionnés.`);
        }
    }

    return errors;
}

function computeWarnings(selection) {
    const warnings = [];
    const cpu = catalogOnly(selection.cpu)[0];
    const gpu = catalogOnly(selection.gpu)[0];
    const psu = catalogOnly(selection.psu)[0];
    const rams = catalogOnly(selection.ram);

    if (cpu && gpu && psu) {
        const est = psuEstimate(cpu, gpu);
        if (psu.wattage >= est.minimumWatts && psu.wattage < est.moderateWatts) {
            warnings.push(`Alimentation un peu juste : ${est.moderateWatts} W sont conseillés pour un usage modéré (${psu.wattage} W sélectionnés).`);
        }
    }

    const cooling = catalogOnly(selection.cooling)[0];
    if (cpu && cooling && Number(cooling.tdpRating) > 0) {
        const peak = Math.max(Number(cpu.tdp) || 0, cpuPowerProfile(cpu).peak);
        if (cooling.tdpRating < peak) {
            warnings.push(`Refroidissement juste : ${cooling.tdpRating} W annoncés pour un processeur qui peut atteindre ${peak} W au pic. Prévois une marge (ventirad plus gros ou watercooling).`);
        }
    }

    const modules = rams.reduce((count, ram) => count + (ram.modules || 1), 0);
    if (modules === 1) {
        warnings.push('Une seule barrette de RAM : privilégie 2 barrettes (ou 2 kits identiques) pour profiter du dual channel.');
    }

    // Boîtier sans dimensions : ne jamais laisser croire que la compatibilité est vérifiée.
    const pcCase = catalogOnly(selection.case)[0];
    const caseWarning = caseDimensionWarning(pcCase, gpu, cooling);
    if (caseWarning) warnings.push(caseWarning);

    // Signaler les composants choisis sans offre en stock ou sans prix relevé
    const unavailable = [];
    const unpriced = [];
    const selected = Object.values(selection).flat();
    selected.forEach(product => {
        const offers = getOffers(product.id);
        if (offers.length > 0 && !offers.some(o => o.stock)) {
            unavailable.push(product.name);
        } else if (offers.length === 0 && !(Number(product.price) > 0)) {
            unpriced.push(product.name);
        }
    });
    if (unavailable.length) {
        warnings.push(`Rupture en stock : ${unavailable.join(', ')}. Le prix affiché est indicatif, vérifie la disponibilité chez les marchands.`);
    }
    if (unpriced.length) {
        warnings.push(`Prix non relevé : ${unpriced.join(', ')}. Le total ne compte pas ce composant, vérifie son prix en boutique.`);
    }

    return warnings;
}

function candidateErrors(category, candidate, row) {
    // Sélection actuelle sans la ligne en cours d'édition (remplacement ou ajout)
    const base = getSelectionFromRows(row);
    const before = computeErrors(base);

    const test = {};
    CATEGORY_ORDER.forEach(key => { test[key] = [...base[key]]; });
    if (MULTI_CATEGORIES.includes(category)) {
        test[category] = [...base[category], candidate];
    } else {
        test[category] = [candidate];
    }
    return computeErrors(test).filter(message => !before.includes(message));
}

function renderWarnings(selection) {
    const box = document.getElementById('warning-list');
    if (!box) return;

    const allProducts = Object.values(selection).flat();
    if (allProducts.length === 0) {
        box.innerHTML = '<p class="warning-empty">Sélectionnez des composants pour vérifier la compatibilité</p>';
        return;
    }

    const errors = computeErrors(selection);
    const warnings = computeWarnings(selection);
    const parts = [];
    const manualProducts = allProducts.filter(p => p.manual);

    errors.forEach(message => {
        parts.push(`<div class="warning-item error"><span class="warning-icon">✕</span><span>${escapeHtml(message)}</span></div>`);
    });
    if (errors.length === 0) {
        parts.push(`<div class="warning-item success"><span class="warning-icon">✓</span><span>${manualProducts.length ? 'Aucune incompatibilité détectée sur les composants du catalogue.' : 'Aucune incompatibilité détectée.'}</span></div>`);
    }
    if (manualProducts.length) {
        parts.push(`<div class="warning-item info"><span class="warning-icon">i</span><span>Composant${manualProducts.length > 1 ? 's' : ''} ajouté${manualProducts.length > 1 ? 's' : ''} manuellement (${escapeHtml(manualProducts.map(p => p.name).join(', '))}) : compatibilité non vérifiée automatiquement.</span></div>`);
    }
    const cpu = catalogOnly(selection.cpu)[0];
    const gpu = catalogOnly(selection.gpu)[0];
    if (cpu && gpu) {
        const est = psuEstimate(cpu, gpu);
        parts.push(`<div class="warning-item info"><span class="warning-icon">i</span><span>Consommation estimée : ${est.gameWatts} W en jeu, jusqu'à ${est.peakWatts} W au pic. Alimentation conseillée : ${est.moderateWatts} W (usage modéré) à ${est.intensiveWatts} W (usage intensif).</span></div>`);
    }
    warnings.forEach(message => {
        parts.push(`<div class="warning-item warning"><span class="warning-icon">!</span><span>${escapeHtml(message)}</span></div>`);
    });

    box.innerHTML = parts.join('');
}

/* ============================================
   ASSISTANT BUDGET
   ============================================ */

const BUDGET_USAGES = {
    gaming: 'Gaming',
    streaming: 'Streaming',
    creation: 'Création / montage',
    office: 'Bureautique',
    mixed: 'Jeu + travail'
};

const BUDGET_RES_LABELS = { '1080p': '1080p', '1440p': '1440p', '4k': '4K' };

const BUDGET_GAME_LABELS = {
    fps: 'FPS compétitifs',
    aaa: 'AAA récents',
    online: 'Jeux en ligne / coop'
};

const BUDGET_SOFTWARE_LABELS = {
    video: 'Montage vidéo',
    '3d': '3D / rendu',
    photo: 'Photo / design',
    stream: 'Stream / OBS',
    dev: 'Programmation / virtualisation',
    office: 'Bureautique'
};

const BUDGET_AESTHETIC_LABELS = {
    compact: 'Boîtier compact',
    silent: 'Silencieux / sobre',
    white: 'Boîtier blanc',
    black: 'Boîtier noir',
    rgb: 'RGB / éclairage',
    glass: 'Vitrine verre trempé'
};

const WIFI_BOARD_RE = /wi-?fi/i;
const SILENT_CASE_RE = /be quiet|pure base|fractal north/i;
const AESTHETIC_INFO_ONLY = ['white', 'black', 'rgb', 'glass'];
const BUDGET_STORAGE_KEY = 'helpconfig_budget_prefs_v1';
// Assistant budget : port estimé quand la boutique ne le publie pas, offres de moins de 24 h uniquement,
// SSD bas de gamme (QLC sans DRAM : Kingston NV1/NV2/NV3, Crucial P3, etc.) écartés des configurations auto.
const BUDGET_SHIPPING_FALLBACK = 8.9;
const BUDGET_MAX_OFFER_AGE_H = 24;
const BUDGET_LOW_END_STORAGE_RE = /kingston\s+nv[123]\b|crucial\s+p3\b|crucial\s+bx\d|wd\s+green\b|acer\s+fa100\b|silicon\s+power\s+a60\b|sandisk\s+plus\b/i;
// Choix favoris de stockage : NVMe Fanxiang S880 1 To quand un NVMe est demandé,
// SSD SATA Fanxiang S101 1 To (ou un autre SATA) quand le budget est serré.
const BUDGET_FAVORITE_NVME_ID = 'ssd-fanxiang-s880-1-to';
const BUDGET_FAVORITE_SATA_ID = 'ssd-fanxiang-s101-1-to';
const BUDGET_FAVORITE_STORAGE_IDS = new Set([BUDGET_FAVORITE_NVME_ID, BUDGET_FAVORITE_SATA_ID]);
// RAM : un kit 16 Go (2×8) DDR4 AliExpress en stock est le choix favori quand 16 Go suffisent.
function budgetFavoriteRam(entries) {
    return entries.find(e => e.live && e.offer && e.offer.merchant === 'AliExpress'
        && Number(e.p.capacityGo) === 16 && (Number(e.p.modules) || 1) >= 2) || null;
}
// Processeurs de l'assistant : le Ryzen 5 4500 (score 55) et les modèles moins puissants sont écartés
// (Ryzen 5 4500, Ryzen 3 4100, Core i3-12100F…). Seuls les processeurs strictement plus puissants sont proposés.
const BUDGET_MIN_CPU_PERF = 55;
// GPU de l'assistant : aucune carte Intel Arc ni carte neuve très bas de gamme. En jeu, toutes les cartes neuves
// d'un bon niveau sont comparées, toutes boutiques comprises (RX 7600, RTX 3060 12 Go AliExpress, RTX 5050/5060/5060 Ti, RX 9060/9070...).
const BUDGET_INTEL_GPU_RE = /\b(?:intel\s+)?arc\s+[ab]\d{3}\b/i;
const BUDGET_GAMING_GPU_PERF = 26;
const BUDGET_MIN_GPU_PERF = 24;
// Marge mise de côté pour une carte d'occasion quand aucune carte neuve correcte ne rentre dans le budget.
const BUDGET_USED_GPU_RESERVE_RATIO = 0.35;
const BUDGET_USED_GPU_RESERVE_MIN = 180;
const BUDGET_USED_GPU_RESERVE_MAX = 320;
const BUDGET_USED_GPU_MODELS = 'RTX 3060 Ti, RTX 3070, RTX 3070 Ti, RTX 4060, RX 7600, RX 6700 XT';
function budgetGpuReserve(pcBudget) {
    const raw = Math.min(BUDGET_USED_GPU_RESERVE_MAX, Math.max(BUDGET_USED_GPU_RESERVE_MIN, Math.round(pcBudget * BUDGET_USED_GPU_RESERVE_RATIO)));
    return Math.min(raw, Math.max(0, pcBudget - 200));
}
function budgetGpuAllowed(entry, meta) {
    const p = (entry && entry.p) || {};
    const name = String(p.name || '');
    if (BUDGET_INTEL_GPU_RE.test(name)) return false;
    const perf = Number(p.perfScore) || 0;
    if (!meta || meta.usage === 'office') return true;
    if (meta.gamingProfile) return perf >= BUDGET_GAMING_GPU_PERF;
    return perf >= BUDGET_MIN_GPU_PERF;
}
const PSU_EFFICIENCY_RANK = { '80 PLUS White': 1, '80+ White': 1, White: 1, Bronze: 2, Gold: 3, Platinum: 4, Titanium: 5 };
// Délais de livraison indicatifs (jours ouvrés) par boutique, et léger malus par jour d'attente à prix proche.
const MERCHANT_DELIVERY = [
    [/amazon\.(?:de|es|it)/i, 2, 5],
    [/pccomponentes/i, 3, 5],
    [/amazon/i, 1, 3],
    [/ldlc|materiel\.net|cybertek/i, 2, 3],
    [/rue du commerce|grosbill|infomax|1fodiscount/i, 2, 4],
    [/compumsa/i, 3, 5],
    [/alternate|reichelt/i, 3, 5],
    [/caseking/i, 4, 6],
    [/aliexpress/i, 10, 15]
];
const BUDGET_WAIT_COST_PER_DAY = 0.15;
function merchantDelivery(merchant) {
    const name = String(merchant || '');
    const hit = MERCHANT_DELIVERY.find(([re]) => re.test(name));
    return hit ? { min: hit[1], max: hit[2] } : { min: 3, max: 6 };
}

function dimValue(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

// Vérifie les dimensions physiques : format de la carte mère, longueur de la carte graphique,
// hauteur du ventirad ou taille du radiateur pour le boîtier. Une dimension absente ne bloque pas.
function caseFitsBuild(pcCase, mb, gpu, cooling) {
    if (!pcCase || !mb || !cooling) return false;
    if (!Array.isArray(pcCase.formFactors) || !pcCase.formFactors.includes(mb.formFactor)) return false;
    // GPU absente (configuration « sans carte graphique ») : seule la place pour le ventirad et la carte mère compte.
    const gpuLen = gpu ? dimValue(gpu.length) : null;
    const maxGpu = dimValue(pcCase.maxGpuLength);
    if (gpuLen != null && maxGpu != null && gpuLen > maxGpu) return false;
    if (cooling.coolerType === 'air') {
        const h = dimValue(cooling.heightMm);
        const maxH = dimValue(pcCase.maxCoolerHeight);
        if (h != null && maxH != null && h > maxH) return false;
    } else if (cooling.coolerType === 'aio') {
        const r = dimValue(cooling.radiatorMm);
        const maxR = dimValue(pcCase.maxRadiator);
        if (r != null && maxR != null && r > maxR) return false;
    }
    return true;
}

function syncBudgetPeriphField() {
    const select = document.getElementById('budget-periphs');
    const field = document.getElementById('budget-periph-field');
    if (!select || !field) return;
    field.hidden = select.value !== 'included';
}

function setBudgetPanel(open) {
    const panel = document.getElementById('budget-assistant');
    const launcher = document.getElementById('budget-launcher');
    if (!panel || !launcher) return;
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.classList.toggle('budget-open', open);
    if (!open) {
        // Rendre le focus au bouton si le focus etait dans le panneau
        const active = document.activeElement;
        if (active && (panel.contains(active) || active === document.body)) launcher.focus({ preventScroll: true });
        return;
    }
    const result = document.getElementById('budget-result');
    if (result && !result.hidden) {
        setTimeout(() => result.scrollIntoView({ block: 'nearest' }), 60);
    } else {
        const amount = document.getElementById('budget-amount');
        if (amount) setTimeout(() => amount.focus(), 80);
    }
}

function saveBudgetPrefs() {
    const get = id => document.getElementById(id);
    if (!get('budget-form')) return;
    try {
        localStorage.setItem(BUDGET_STORAGE_KEY, JSON.stringify({
            budget: get('budget-amount').value,
            periphs: get('budget-periphs').value,
            periphAmount: get('budget-periph-amount').value,
            shopMode: get('budget-shop-mode').value,
            gpuMode: get('budget-gpu-mode') ? get('budget-gpu-mode').value : 'with',
            profile: get('budget-profile').value,
            resolution: get('budget-resolution').value,
            gamesOther: get('budget-games-other').value,
            network: get('budget-network').value,
            games: getBudgetChips('budget-games'),
            software: getBudgetChips('budget-software'),
            aesthetic: getBudgetChips('budget-aesthetic')
        }));
    } catch (e) { /* stockage local indisponible */ }
}

function restoreBudgetPrefs() {
    let data = null;
    try { data = JSON.parse(localStorage.getItem(BUDGET_STORAGE_KEY) || 'null'); } catch (e) { data = null; }
    if (!data || typeof data !== 'object') return;
    const setInput = (id, value) => {
        const el = document.getElementById(id);
        if (el && value != null && value !== '') el.value = value;
    };
    setInput('budget-amount', data.budget);
    setSelectSafe('budget-periphs', data.periphs);
    setInput('budget-periph-amount', data.periphAmount);
    setSelectSafe('budget-shop-mode', data.shopMode);
    setSelectSafe('budget-gpu-mode', data.gpuMode);
    setSelectSafe('budget-profile', data.profile);
    setSelectSafe('budget-resolution', data.resolution);
    setInput('budget-games-other', data.gamesOther);
    setSelectSafe('budget-network', data.network);
    const press = (groupId, values) => {
        if (!Array.isArray(values)) return;
        document.querySelectorAll(`#${groupId} .budget-chip`).forEach(chip => {
            chip.setAttribute('aria-pressed', values.includes(chip.dataset.value) ? 'true' : 'false');
        });
    };
    press('budget-games', data.games);
    press('budget-software', data.software);
    press('budget-aesthetic', data.aesthetic);
}

function setSelectSafe(id, value) {
    const el = document.getElementById(id);
    if (!el || value == null) return;
    if ([...el.options].some(option => option.value === value)) el.value = value;
}

function applyBudgetPreset(btn) {
    if (!btn) return;
    const amount = document.getElementById('budget-amount');
    if (amount) amount.value = btn.dataset.presetBudget || '';
    setSelectSafe('budget-profile', btn.dataset.presetProfile || 'gaming');
    setSelectSafe('budget-resolution', btn.dataset.presetResolution || '1440p');
    setSelectSafe('budget-periphs', 'part');
    syncBudgetPeriphField();
    generateBudgetBuild();
}

function getBudgetChips(groupId) {
    return [...document.querySelectorAll(`#${groupId} .budget-chip[aria-pressed="true"]`)]
        .map(chip => chip.dataset.value);
}

function readBudgetForm() {
    const get = id => document.getElementById(id);
    const valueOf = id => (get(id) ? get(id).value : '');
    const profileValue = valueOf('budget-profile');
    const resValue = valueOf('budget-resolution');
    return {
        budget: Math.round(Number(valueOf('budget-amount'))),
        periphMode: valueOf('budget-periphs') || 'part',
        periphAmount: Math.round(Number(valueOf('budget-periph-amount'))),
        shopMode: valueOf('budget-shop-mode') || 'multi',
        noGpu: valueOf('budget-gpu-mode') === 'without',
        usage: BUDGET_USAGES[profileValue] ? profileValue : 'gaming',
        resolution: BUDGET_RES_LABELS[resValue] ? resValue : 'unknown',
        games: getBudgetChips('budget-games'),
        gamesOther: (valueOf('budget-games-other') || '').trim().slice(0, 80),
        software: getBudgetChips('budget-software'),
        network: valueOf('budget-network') === 'wifi' ? 'wifi' : 'ethernet',
        aesthetic: getBudgetChips('budget-aesthetic')
    };
}

function computeBudgetMeta(prefs) {
    const usage = prefs.usage;
    const resKey = prefs.resolution === 'unknown' ? '1440p' : prefs.resolution;
    // Poids processeur / carte graphique : en jeu, la carte graphique garde la plus grande part du budget
    // (principe des configurations de référence : l'essentiel de l'argent va dans la carte graphique,
    // le processeur suit sans brider la carte ; ~20-25 % pour le CPU à 1080p, moins en 1440p et 4K).
    const cpuByRes = {
        gaming: { '1080p': 0.22, '1440p': 0.18, '4k': 0.12 },
        streaming: { '1080p': 0.28, '1440p': 0.22, '4k': 0.15 },
        mixed: { '1080p': 0.28, '1440p': 0.22, '4k': 0.16 }
    };
    let cpuWeight;
    if (usage === 'creation') cpuWeight = 0.55;
    else if (usage === 'office') cpuWeight = 0.70;
    else cpuWeight = (cpuByRes[usage] || cpuByRes.gaming)[resKey];

    const heavySoftware = prefs.software.some(s => s === 'video' || s === '3d' || s === 'dev');
    const streamSoftware = prefs.software.includes('stream') || usage === 'streaming';
    if (prefs.games.includes('fps')) cpuWeight += 0.06;
    if (prefs.games.includes('aaa')) cpuWeight -= 0.04;
    if (streamSoftware) cpuWeight += 0.06;
    if (heavySoftware) cpuWeight += (usage === 'creation' || usage === 'office') ? 0.04 : 0.08;
    cpuWeight = Math.min(0.78, Math.max(0.15, cpuWeight));

    const pcBudget = Number(prefs.pcBudget) || 0;
    const noGpu = !!prefs.noGpu;
    const heavyRig = usage === 'creation' || heavySoftware || prefs.software.includes('photo');
    // RAM : 32 Go dès qu'on met plus de 1400 € dans le PC, ou en « sans carte graphique ». Le kit dual channel (2 barrettes)
    // passe avant une barrette seule, sauf avec un processeur X3D en jeu où une barrette seule est acceptée.
    let ramMinGo = heavyRig ? 32 : 16;
    if (pcBudget >= 1400 || noGpu) ramMinGo = Math.max(ramMinGo, 32);
    const gamingProfile = usage === 'gaming' || usage === 'streaming' || usage === 'mixed';
    // Marge de sécurité sur les budgets confortables : alim 80+ Gold minimum, dimensionnée pour rester discrète au pic, et
    // refroidissement prévu pour le pic processeur avec de la réserve.
    const psuMinRank = pcBudget >= 900 ? 3 : 2;
    const quietPsu = pcBudget >= 1200;
    // Marge de refroidissement : 25 % au-dessus du pic processeur suffisent pour un ventirad air de qualité
    // (les configurations de référence refroidissent même un 9800X3D avec un ventirad air à 35-50 €).
    const coolingMargin = pcBudget >= 1200 ? 1.25 : (pcBudget >= 900 ? 1.2 : 1.15);

    let discordUsage = 'gaming-1440';
    if (usage === 'creation') discordUsage = 'creation';
    else if (usage === 'office') discordUsage = 'office';
    else if (prefs.resolution === '1080p') discordUsage = 'gaming-1080';
    else if (prefs.resolution === '4k') discordUsage = 'gaming-4k';

    let label = BUDGET_USAGES[usage];
    if (usage !== 'creation' && usage !== 'office' && prefs.resolution !== 'unknown') {
        label += ' ' + BUDGET_RES_LABELS[prefs.resolution];
    }

    return {
        cpuWeight,
        gpuWeight: 1 - cpuWeight,
        ramMinGo,
        // Gros budgets (2 200 € et plus) : 32 Go de RAM deviennent obligatoires pour l'assistant,
        // les jeux récents et les mods dépassant 16 Go (même avec un processeur X3D).
        ramHardMinGo: (gamingProfile && pcBudget >= 2200) ? 32 : 0,
        heavySoftware,
        heavyRig,
        usage,
        noGpu,
        gamingProfile,
        wantNvme: heavyRig || pcBudget >= 700,
        psuMinRank,
        quietPsu,
        coolingMargin,
        wifiFirst: prefs.network === 'wifi',
        compact: prefs.aesthetic.includes('compact'),
        silent: prefs.aesthetic.includes('silent'),
        discordUsage,
        label
    };
}

// Vendeur direct / vendeur tiers : règle commune dans offer-logic.js (utilisée aussi par les tests et le relevé).

// Exception pour les SSD Fanxiang favoris : leur offre Amazon.fr est retenue même avec un vendeur tiers.
function budgetFavoriteOfferAllowed(offer, product) {
    if (!product || !BUDGET_FAVORITE_STORAGE_IDS.has(product.id)) return false;
    return /^amazon\.fr$/i.test(String(offer.merchant || ''));
}

function budgetOfferEligible(offer, nowMs, product) {
    if (!offer || !offer.stock) return false;
    // Vendeur tiers d'une place de marché (Amazon.fr (x-kom), PcComponentes (Leasi-fr)…) : livraison souvent lente, écarté des configurations auto.
    if (!offerSellerIsDirect(offer) && !budgetFavoriteOfferAllowed(offer, product)) return false;
    const t = offer.updatedAt ? new Date(offer.updatedAt).getTime() : NaN;
    // Prix sans date de relevé ou relevé de plus de 24 h : considéré comme non actualisé.
    return Number.isFinite(t) && (nowMs - t) <= BUDGET_MAX_OFFER_AGE_H * 36e5;
}

// Coût d'une offre pour l'assistant budget : prix de l'article, port (réel ou estimé), délai de livraison.
function budgetOfferCost(offer) {
    const known = offer.shipping != null && !offer.shippingEstimated;
    const ship = known ? offer.shipping : BUDGET_SHIPPING_FALLBACK;
    const delivery = merchantDelivery(offer.merchant);
    // Classement à prix proche : le port et le délai de livraison départagent (0,15 € par jour d'attente).
    const rank = Math.round((offer.price + ship + delivery.max * BUDGET_WAIT_COST_PER_DAY) * 100) / 100;
    return { ship, shipEstimated: !known, delivery, total: Math.round((offer.price + ship) * 100) / 100, rank };
}

// Frais de port d'une commande : une seule expédition par boutique (port publié, sinon estimé à 8,90 €).
function budgetShippingFor(entries) {
    const byMerchant = new Map();
    for (const e of entries) {
        if (!e || !e.live || !e.offer) continue;
        const name = e.offer.merchant;
        const cur = byMerchant.get(name) || { known: null, estimated: false };
        if (e.offer.shipping != null && !e.offer.shippingEstimated) cur.known = Math.max(cur.known == null ? 0 : cur.known, e.offer.shipping);
        else cur.estimated = true;
        byMerchant.set(name, cur);
    }
    let total = 0;
    const detail = new Map();
    for (const [merchant, info] of byMerchant) {
        const ship = info.known != null ? info.known : BUDGET_SHIPPING_FALLBACK;
        const estimated = info.known == null;
        total += ship;
        detail.set(merchant, { ship, estimated });
    }
    return { total: Math.round(total * 100) / 100, detail };
}

// Coût total d'une liste de pièces : articles + un port par boutique.
function budgetEntriesTotal(entries) {
    const items = entries.reduce((sum, e) => sum + (e && e.price ? e.price : 0), 0);
    return Math.round((items + budgetShippingFor(entries).total) * 100) / 100;
}

// Marge de refroidissement : le processeur est dimensionné sur son pic (turbo), pas sur son TDP de base.
function budgetCoolingRequirement(cpu, meta) {
    const peak = Math.max(Number(cpu.tdp) || 0, cpuPowerProfile(cpu).peak);
    return Math.ceil(peak * (meta.coolingMargin || 1.15));
}

function budgetPool(category, merchant) {
    const nowMs = Date.now();
    const items = state.products
        .filter(p => p.category === category)
        .filter(p => !(category === 'storage' && BUDGET_LOW_END_STORAGE_RE.test(String(p.name || ''))))
        // Pas de processeur trop faible : Ryzen 5 4500 ou moins puissant exclus des configurations automatiques.
        .filter(p => !(category === 'cpu' && (Number(p.perfScore) || 0) <= BUDGET_MIN_CPU_PERF))
        // Les GPU Intel Arc ne sont pas proposés par l'assistant (choix des configurations de référence : AMD ou NVIDIA).
        .filter(p => !(category === 'gpu' && BUDGET_INTEL_GPU_RE.test(String(p.name || ''))))
        // Mémoire du PC fixe : uniquement les barrettes DIMM (les SODIMM sont réservées aux portables).
        .filter(p => !(category === 'ram' && String(p.formFactor || '').toUpperCase() === 'SODIMM'))
        // Boîtiers sans dimensions relevées (références de catalogue) : hors configurations automatiques.
        .filter(p => !(category === 'case' && p.specsPartial))
        .map(p => {
            const offers = getOffers(p.id)
                .filter(o => budgetOfferEligible(o, nowMs, p) && (!merchant || o.merchant === merchant))
                .map(o => ({ o, cost: budgetOfferCost(o) }))
                .sort((a, b) => a.cost.rank - b.cost.rank);
            if (offers.length) {
                const { o, cost } = offers[0];
                return { p, price: o.price, itemPrice: o.price, ship: cost.ship, shipEstimated: cost.shipEstimated, delivery: cost.delivery, rank: cost.rank, live: true, offer: o, updatedAt: o.updatedAt };
            }
            return { p, price: merchant ? 0 : (Number(p.price) || 0), live: false, offer: null, updatedAt: p.priceUpdatedAt || null };
        })
        .filter(x => x.price > 0);
    const byRank = (a, b) => (a.rank || a.price) - (b.rank || b.price) || a.price - b.price;
    if (merchant) return { list: items.sort(byRank), estimated: false };
    const live = items.filter(x => x.live).sort(byRank);
    const list = live.length ? live : items.sort((a, b) => a.price - b.price);
    return { list, estimated: live.length === 0 };
}

function buildBudgetPools(merchant, noGpu, meta) {
    const pools = {};
    const missing = [];
    CATEGORY_ORDER.forEach(category => {
        if (noGpu && category === 'gpu') {
            pools.gpu = { list: [], estimated: false };
            return;
        }
        pools[category] = budgetPool(category, merchant);
        if (!pools[category].list.length) missing.push(CATEGORY_LABELS[category]);
    });
    if (!noGpu && pools.gpu && pools.gpu.list.length) {
        const allowed = pools.gpu.list.filter(entry => budgetGpuAllowed(entry, meta));
        // Si aucune carte autorisée n'a d'offre fraîche, on garde la liste sans Intel plutôt qu'une erreur.
        const filtered = allowed.length ? allowed : pools.gpu.list.filter(e => !BUDGET_INTEL_GPU_RE.test(String(e.p.name || '')));
        if (filtered.length) pools.gpu.list = filtered;
    }
    return { pools, missing };
}

function pickBudgetCase(cases, meta) {
    if (!cases.length) return null;
    let list = cases;
    if (meta.compact) {
        const compactList = list.filter(e => !e.p.formFactors.includes('ATX'));
        if (compactList.length) list = compactList;
    }
    if (meta.silent) {
        const silentList = list.filter(e => SILENT_CASE_RE.test(e.p.name));
        if (silentList.length) list = silentList;
    }
    return list[0];
}

function cheapestCompatibleRest(cpu, gpu, pools, meta) {
    // Sans carte graphique : l'alimentation est dimensionnée pour une GPU de ~250 W ajoutée plus tard.
    const gpuPower = gpu || { tdp: 250 };
    const minW = minimumWattage(cpu, gpuPower);
    const recW = recommendedWattage(cpu, gpuPower);
    const est = psuEstimate(cpu, gpuPower);
    const coolingNeed = budgetCoolingRequirement(cpu, meta);
    const cooling = pools.cooling.list.find(e => e.p.sockets && e.p.sockets.includes(cpu.socket) && (Number(e.p.tdpRating) || 0) >= coolingNeed);
    if (!cooling) return null;
    const psuRankMin = meta.psuMinRank || 2;
    const psuRank = e => PSU_EFFICIENCY_RANK[e.p.efficiency] || 1;
    const targetW = Math.max(minW, meta.quietPsu ? est.quietWatts : recW);
    const psu = pools.psu.list.find(e => (Number(e.p.wattage) || 0) >= targetW && psuRank(e) >= psuRankMin)
        || pools.psu.list.find(e => (Number(e.p.wattage) || 0) >= recW && psuRank(e) >= psuRankMin)
        || pools.psu.list.find(e => (Number(e.p.wattage) || 0) >= minW);
    if (!psu) return null;
    const storageList = pools.storage.list.filter(e => e.p.capacityGo >= (meta.storageMinGo || 1000));
    // NVMe demandé : le Fanxiang S880 est le choix favori. Budget serré : SSD SATA Fanxiang S101,
    // sinon un autre SATA, pour ne pas payer un NVMe trop cher.
    const storage = (meta.wantNvme
        ? (storageList.find(e => e.p.id === BUDGET_FAVORITE_NVME_ID) || storageList.find(e => e.p.interface === 'NVMe'))
        : (storageList.find(e => e.p.id === BUDGET_FAVORITE_SATA_ID) || storageList.find(e => e.p.interface === 'SATA')))
        || storageList[0] || pools.storage.list[0];
    if (!storage) return null;

    const isX3d = /x3d\b/i.test(String(cpu.name || ''));
    const x3dSingleOk = isX3d && !meta.heavyRig;
    const hardRamMin = Number(meta.ramHardMinGo) || 0;
    const ramMin = hardRamMin || (x3dSingleOk ? Math.min(16, meta.ramMinGo || 16) : (meta.ramMinGo || 16));
    const isDual = e => (Number(e.p.modules) || 1) >= 2;
    const pickRamFor = (ramType) => {
        const sameType = pools.ram.list.filter(e => e.p.type === ramType);
        const enough = sameType.filter(e => (e.p.capacityGo || 0) >= ramMin);
        if (hardRamMin && !enough.length) return null;
        const sixteen = sameType.filter(e => (e.p.capacityGo || 0) >= 16);
        // Un kit 16 Go (2×8) AliExpress moins cher est le choix favori quand 16 Go suffisent.
        const favoriteRam = budgetFavoriteRam(sameType);
        if (!hardRamMin && ramMin <= 16 && favoriteRam) return favoriteRam;
        // Processeur X3D en jeu : une barrette seule est acceptée pour laisser le budget au CPU et à la carte graphique.
        if (x3dSingleOk) return enough[0] || sixteen[0] || sameType[0] || null;
        // Sinon, toujours un kit dual channel (2 barrettes) avant une barrette seule.
        return enough.find(isDual) || sixteen.find(isDual) || sameType.find(isDual) || enough[0] || sixteen[0] || sameType[0] || null;
    };

    const scanBoards = (boards) => {
        let best = null;
        for (const mb of boards) {
            if (mb.p.socket !== cpu.socket || !cpu.ramTypes.includes(mb.p.ramType)) continue;
            const ram = pickRamFor(mb.p.ramType);
            if (!ram) continue;
            // Dimensions : format de carte mère, longueur du GPU, hauteur du ventirad ou radiateur AIO.
            const cases = pools.case.list.filter(e => caseFitsBuild(e.p, mb.p, gpu, cooling.p));
            const pcCase = pickBudgetCase(cases, meta);
            if (!pcCase) continue;
            const total = budgetEntriesTotal([mb, ram, cooling, psu, pcCase, storage]);
            if (!best || total < best.total) {
                best = { total, components: { motherboard: mb, ram, cooling, psu, case: pcCase, storage } };
            }
        }
        return best;
    };

    let best = null;
    if (meta.wifiFirst) {
        const wifiBoards = pools.motherboard.list.filter(e => WIFI_BOARD_RE.test(e.p.name));
        best = scanBoards(wifiBoards);
    }
    if (!best) best = scanBoards(pools.motherboard.list);
    if (!best) return null;
    const checks = [];
    if (meta.wifiFirst) checks.push(WIFI_BOARD_RE.test(best.components.motherboard.p.name));
    if (meta.compact) checks.push(!best.components.case.p.formFactors.includes('ATX'));
    if (meta.silent) checks.push(SILENT_CASE_RE.test(best.components.case.p.name));
    best.prefsOk = checks.every(Boolean);
    return best;
}

// Écarte les options dominées : à compatibilité égale (socket et type de mémoire pour un CPU, aucune contrainte
// pour une carte graphique), un modèle plus performant, moins gourmand et moins cher rend l'autre inutile.
// Cela garde exactement le même meilleur choix tout en rendant l'assistant beaucoup plus rapide.
function pruneDominatedEntries(list, perfFn, groupFn, accepts) {
    if (!Array.isArray(list) || list.length < 2) return list || [];
    const costOf = e => (Number(e.rank) || Number(e.price) || 0);
    return list.filter(e => !list.some(o => {
        if (o === e) return false;
        if (groupFn(o.p) !== groupFn(e.p)) return false;
        const co = costOf(o);
        const ce = costOf(e);
        const po = perfFn(o.p);
        const pe = perfFn(e.p);
        if (co > ce) return false;
        if (co === ce && po <= pe) return false;
        if (po < pe) return false;
        if ((Number(o.p.tdp) || 0) > (Number(e.p.tdp) || 0)) return false;
        return accepts(o.p, e.p);
    }));
}

function solveBudget(budget, pools, meta) {
    let best = null;
    let bestPreferred = null;
    let cheapest = null;
    const gpuList = meta.noGpu ? [null] : pruneDominatedEntries(pools.gpu.list, p => Number(p.perfScore) || 0, () => 'gpu', () => true);
    const cpuList = pruneDominatedEntries(
        pools.cpu.list,
        p => Number(p.perfScore) || 0,
        p => p.socket,
        (a, b) => (Array.isArray(a.ramTypes) ? a.ramTypes : []).some(t => (Array.isArray(b.ramTypes) ? b.ramTypes : []).includes(t))
    );
    for (const gpuE of gpuList) {
        const gpuPerf = gpuE ? (Number(gpuE.p.perfScore) || 0) : 0;
        for (const cpuE of cpuList) {
            // Pas d'accouplement déséquilibré en jeu : un processeur trop faible par rapport à la carte graphique
            // briderait les images par seconde (les configurations de référence gardent toujours un CPU assorti,
            // au minimum un 6 cœurs récent type Ryzen 5 / Core i5).
            const rawCpuPerf = Number(cpuE.p.perfScore) || 0;
            if (gpuE && meta.gamingProfile && rawCpuPerf < Math.max(gpuPerf + 18, 60)) continue;
            const rest = cheapestCompatibleRest(cpuE.p, gpuE ? gpuE.p : null, pools, meta);
            if (!rest) continue;
            const pairTotal = budgetEntriesTotal([cpuE, ...(gpuE ? [gpuE] : []), ...Object.values(rest.components)]);
            if (!cheapest || pairTotal < cheapest.total) cheapest = { total: pairTotal, cpuE, gpuE, rest };
            if (pairTotal > budget) continue;
            // En jeu, un processeur très au-dessus de ce que la carte graphique peut exploiter n'ajoute presque
            // pas d'images par seconde : le score CPU est plafonné à 35 points au-dessus de la carte graphique.
            const cpuPerf = (gpuE && meta.gamingProfile) ? Math.min(rawCpuPerf, gpuPerf + 35) : rawCpuPerf;
            const score = meta.cpuWeight * cpuPerf + (gpuE ? meta.gpuWeight * gpuPerf : 0);
            const cand = { score, total: pairTotal, cpuE, gpuE, rest };
            if (!best || score > best.score + 0.0001 || (Math.abs(score - best.score) < 0.0001 && pairTotal < best.total)) {
                best = cand;
            }
            if (rest.prefsOk && (!bestPreferred || score > bestPreferred.score + 0.0001 || (Math.abs(score - bestPreferred.score) < 0.0001 && pairTotal < bestPreferred.total))) {
                bestPreferred = cand;
            }
        }
    }
    if (!cheapest) return { none: true };
    const overBudget = !best;
    const chosen = bestPreferred || best || cheapest;
    const components = { cpu: chosen.cpuE, ...(chosen.gpuE ? { gpu: chosen.gpuE } : {}), ...chosen.rest.components };
    const baseTotal = chosen.total;
    const currentTotal = () => budgetEntriesTotal(Object.values(components).filter(Boolean));
    const tryUpgrade = (category, candidates, valueFn) => {
        const current = components[category];
        const options = candidates
            .filter(e => e.p.id !== current.p.id && valueFn(e.p) > valueFn(current.p))
            .sort((a, b) => (valueFn(b.p) - valueFn(a.p)) || (a.price - b.price));
        for (const option of options) {
            const test = { ...components, [category]: option };
            // Le total de test inclut un port par boutique : changer de boutique peut ajouter un port.
            if (budgetEntriesTotal(Object.values(test)) <= budget) {
                components[category] = option;
                return true;
            }
        }
        return false;
    };
    const mbType = components.motherboard.p.ramType;
    const gpuPart = components.gpu ? components.gpu.p : null;
    const fitsInCase = (cooling) => caseFitsBuild(components.case.p, components.motherboard.p, gpuPart, cooling);
    const coolingNeed = budgetCoolingRequirement(components.cpu.p, meta);
    const psuEst = psuEstimate(components.cpu.p, gpuPart || { tdp: 250 });
    const psuWattFloor = Math.max(psuEst.minimumWatts, meta.quietPsu ? psuEst.quietWatts : psuEst.moderateWatts);
    const psuRankMin = meta.psuMinRank || 2;
    // Au-delà de 6000 MHz, la fréquence ne compte plus dans le choix : un kit 6000 dual channel moins cher passe avant un 7000.
    const ramValue = p => (p.capacityGo || 0) * 1000 + ((Number(p.modules) || 1) >= 2 ? 6000 : 0) + Math.min(Number(p.speed) || 0, 6000) / 100;
    const storageValue = p => (p.capacityGo || 0) * 1000 + (p.interface === 'NVMe' ? 600000 : 0);
    // Au-delà de 125 % du besoin, une capacité de refroidissement en plus n'apporte rien : on plafonne la valeur
    // et un ventirad air passe avant un watercooling de même capacité (pas de dépense inutile).
    const coolingValue = p => Math.min(Number(p.tdpRating) || 0, coolingNeed * 1.10) * 10 - (p.coolerType === 'aio' ? 1 : 0);
    // 80+ Gold suffit en temps normal (plafond à Gold) ; au-delà de 1 200 €, Platinum/Titanium sont valorisés.
    // La puissance au-delà de 125 % de la puissance conseillée n'apporte plus rien : inutile de payer une alim surdimensionnée.
    const psuWattCap = Math.ceil((psuWattFloor * 1.25) / 50) * 50;
    const psuValue = p => Math.min(PSU_EFFICIENCY_RANK[p.efficiency] || 1, meta.quietPsu ? 5 : 3) * 10000 + Math.min(Number(p.wattage) || 0, psuWattCap);
    // Dépense la marge restante dans les pièces qui ne changent pas les performances de jeu :
    // RAM (dual channel d'abord), stockage NVMe, refroidissement plus gros et alimentation plus efficace.
    // (Sauf base sans carte graphique de l'assistant : la marge reste pour la carte d'occasion.)
    for (let pass = 0; !meta.noUpgrades && pass < 10; pass++) {
        let changed = false;
        if (tryUpgrade('ram', pools.ram.list.filter(e => e.p.type === mbType), ramValue)) changed = true;
        // NVMe demandé : on augmente la capacité en NVMe, sans redescendre sur un SSD SATA plus lent.
        // Budget serré : on reste sur un SSD SATA (Fanxiang S101 ou autre) et on augmente seulement sa capacité.
        const storageUpgrades = meta.wantNvme
            ? pools.storage.list.filter(e => e.p.interface === 'NVMe')
            : pools.storage.list.filter(e => e.p.interface === 'SATA');
        if (tryUpgrade('storage', storageUpgrades, storageValue)) changed = true;
        if (tryUpgrade('cooling', pools.cooling.list.filter(e => e.p.sockets && e.p.sockets.includes(components.cpu.p.socket) && (Number(e.p.tdpRating) || 0) >= coolingNeed && fitsInCase(e.p)), coolingValue)) changed = true;
        if (tryUpgrade('psu', pools.psu.list.filter(e => (e.p.wattage || 0) >= psuWattFloor && (PSU_EFFICIENCY_RANK[e.p.efficiency] || 1) >= psuRankMin), psuValue)) changed = true;
        if (!changed) break;
    }

    return {
        none: false,
        overBudget,
        score: chosen.score || 0,
        total: currentTotal(),
        components,
        leftover: Math.max(0, budget - currentTotal()),
        cheapestTotal: cheapest.total
    };
}

function solveBudgetWithFallback(budget, pools, meta) {
    const res = solveBudget(budget, pools, meta);
    if (res.none || !res.overBudget) return res;
    // Budget serré : on assouplit RAM, Wi-Fi, format et silence, mais on garde le type de stockage prévu
    // (NVMe Fanxiang S880 au-dessus de 700 €, SSD SATA Fanxiang S101 ou autre SATA en dessous).
    const relaxed = { ...meta, ramMinGo: 16, wifiFirst: false, compact: false, silent: false };
    const alt = solveBudget(budget, pools, relaxed);
    // La version assouplie est retenue si elle rentre dans le budget, ou si elle est moins chère quand rien ne rentre.
    if (!alt.none && (!alt.overBudget || alt.cheapestTotal < res.cheapestTotal)) {
        return { ...alt, relaxed: true };
    }
    return res;
}

function candidateSingleMerchants(noGpu) {
    const merchants = new Map();
    const nowMs = Date.now();
    CATEGORY_ORDER.forEach(category => {
        if (noGpu && category === 'gpu') return;
        state.products.filter(p => p.category === category).forEach(p => {
            getOffers(p.id).filter(o => budgetOfferEligible(o, nowMs, p)).forEach(o => {
                if (!merchants.has(o.merchant)) merchants.set(o.merchant, new Set());
                merchants.get(o.merchant).add(category);
            });
        });
    });
    const needed = CATEGORY_ORDER.filter(category => !(noGpu && category === 'gpu'));
    return [...merchants.entries()]
        .filter(([, cats]) => needed.every(category => cats.has(category)))
        .map(([name]) => name);
}

function budgetCompatibilityChecks(components) {
    const cpu = components.cpu.p;
    const gpu = components.gpu ? components.gpu.p : null;
    const mb = components.motherboard.p;
    const ram = components.ram.p;
    const psu = components.psu.p;
    const pcCase = components.case.p;
    const cooling = components.cooling.p;
    const checks = [];
    const add = (label, detail, state) => checks.push({ label, detail, state });

    const socketOk = cpu.socket === mb.socket;
    const ramTypes = Array.isArray(cpu.ramTypes) ? cpu.ramTypes : [];
    const cpuOk = socketOk && ramTypes.includes(mb.ramType);
    add('Processeur et carte mère', socketOk ? `${cpu.socket} · mémoire ${mb.ramType}` : `${cpu.socket} contre ${mb.socket}`, cpuOk ? 'ok' : 'fail');

    const formFactors = Array.isArray(pcCase.formFactors) ? pcCase.formFactors : [];
    add('Carte mère dans le boîtier', `${mb.formFactor} dans ${formFactors.join(' / ') || '?'}`, formFactors.includes(mb.formFactor) ? 'ok' : 'fail');

    if (gpu) {
        const gpuLen = dimValue(gpu.length);
        const maxGpu = dimValue(pcCase.maxGpuLength);
        if (gpuLen != null && maxGpu != null) {
            const gap = maxGpu - gpuLen;
            add('Longueur de la carte graphique', `${gpuLen} mm ≤ ${maxGpu} mm${gap >= 0 ? ` (${gap} mm de marge)` : ''}`, gap < 0 ? 'fail' : (gap < 10 ? 'warn' : 'ok'));
        } else {
            add('Longueur de la carte graphique', 'dimension non renseignée, à vérifier', 'warn');
        }
    } else if (dimValue(pcCase.maxGpuLength) != null) {
        add('Carte graphique (à ajouter)', `aucune GPU dans cette configuration ; le boîtier accepte jusqu'à ${pcCase.maxGpuLength} mm`, 'ok');
    }

    if (cooling.coolerType === 'air') {
        const h = dimValue(cooling.heightMm);
        const maxH = dimValue(pcCase.maxCoolerHeight);
        if (h != null && maxH != null) add('Hauteur du ventirad', `${h} mm ≤ ${maxH} mm`, h <= maxH ? 'ok' : 'fail');
        else add('Hauteur du ventirad', 'dimension non renseignée, à vérifier', 'warn');
    } else {
        const r = dimValue(cooling.radiatorMm);
        const maxR = dimValue(pcCase.maxRadiator);
        if (r != null && maxR != null) add('Radiateur du watercooling', `${r} mm ≤ ${maxR} mm`, r <= maxR ? 'ok' : 'fail');
        else add('Radiateur du watercooling', 'dimension non renseignée, à vérifier', 'warn');
    }

    const est = psuEstimate(cpu, gpu || { tdp: 250 });
    const watts = Number(psu.wattage) || 0;
    const psuLabel = gpu ? 'Alimentation' : 'Alimentation (GPU à venir, ~250 W)';
    if (watts >= est.moderateWatts) add(psuLabel, `${watts} W ≥ ${est.moderateWatts} W conseillés`, 'ok');
    else if (watts >= est.minimumWatts) add(psuLabel, `${watts} W ≥ ${est.minimumWatts} W minimum, ${est.moderateWatts} W conseillés`, 'warn');
    else add(psuLabel, `${watts} W < ${est.minimumWatts} W minimum`, 'fail');

    const cpuPeak = Math.max(Number(cpu.tdp) || 0, cpuPowerProfile(cpu).peak);
    const coolRating = Number(cooling.tdpRating) || 0;
    if (coolRating >= cpuPeak * 1.25) add('Refroidissement', `${coolRating} W pour un pic processeur de ${cpuPeak} W (marge de sécurité)`, 'ok');
    else if (coolRating >= cpuPeak) add('Refroidissement', `${coolRating} W pour un pic processeur de ${cpuPeak} W (marge faible)`, 'warn');
    else add('Refroidissement', `${coolRating} W < ${cpuPeak} W au pic du processeur`, 'fail');

    const modules = Number(ram.modules) || 1;
    const x3dCpu = /x3d\b/i.test(String(cpu.name || ''));
    if (ram.type !== mb.ramType) add('Mémoire RAM', `${ram.type} sur carte ${mb.ramType}`, 'fail');
    else if (modules >= 2) add('Mémoire RAM', `${ram.type} ${ram.capacityGo} Go · ${modules} barrettes (dual channel)`, 'ok');
    else if (x3dCpu) add('Mémoire RAM', `${ram.type} ${ram.capacityGo} Go · 1 barrette (accepté avec un processeur X3D : ajoute une barrette identique plus tard)`, 'ok');
    else add('Mémoire RAM', `${ram.type} ${ram.capacityGo} Go · 1 seule barrette (pas de dual channel)`, 'warn');

    return checks;
}

function budgetPartMeta(part) {
    const p = part.product || {};
    const bits = [];
    switch (part.category) {
        case 'cpu':
            bits.push(p.socket, p.tdp ? `${p.tdp} W` : '', Array.isArray(p.ramTypes) ? p.ramTypes.join(' / ') : '');
            break;
        case 'gpu':
            bits.push(dimValue(p.length) ? `${p.length} mm` : '', p.tdp ? `${p.tdp} W` : '');
            break;
        case 'motherboard':
            bits.push(p.socket, p.formFactor, p.ramType);
            break;
        case 'ram': {
            const modules = Number(p.modules) || 1;
            bits.push(String(p.formFactor || 'DIMM').toUpperCase() === 'SODIMM' ? 'SODIMM' : 'DIMM', p.capacityGo ? `${p.capacityGo} Go` : '', p.type, p.speed ? `${p.speed} MHz` : '', `${modules} barrette${modules > 1 ? 's' : ''}`);
            break;
        }
        case 'storage': {
            const cap = Number(p.capacityGo) || 0;
            bits.push(cap >= 1000 ? `${Math.round(cap / 1000 * 10) / 10} To` : (cap ? `${cap} Go` : ''), p.interface);
            break;
        }
        case 'psu':
            bits.push(p.wattage ? `${p.wattage} W` : '', p.efficiency ? (String(p.efficiency).includes('80') ? p.efficiency : `80+ ${p.efficiency}`) : '');
            break;
        case 'case':
            bits.push(Array.isArray(p.formFactors) ? p.formFactors.join(' / ') : '', dimValue(p.maxGpuLength) ? `GPU ≤ ${p.maxGpuLength} mm` : '', dimValue(p.maxCoolerHeight) ? `ventirad ≤ ${p.maxCoolerHeight} mm` : '', dimValue(p.maxRadiator) ? `radiateur ≤ ${p.maxRadiator} mm` : '');
            break;
        case 'cooling':
            if (p.coolerType === 'aio') bits.push(dimValue(p.radiatorMm) ? `Watercooling ${p.radiatorMm} mm` : 'Watercooling');
            else bits.push(dimValue(p.heightMm) ? `Ventirad ${p.heightMm} mm` : 'Ventirad');
            bits.push(p.tdpRating ? `${p.tdpRating} W` : '');
            break;
    }
    return bits.filter(Boolean).join(' · ');
}

function finalizeBudgetBuild(res, pools, meta, prefs, extra) {
    const components = res.components;
    const timeNow = Date.now();
    const parts = CATEGORY_ORDER.filter(category => components[category]).map(category => {
        const entry = components[category];
        const offer = entry.offer || null;
        const updatedAt = entry.updatedAt || (offer && offer.updatedAt) || null;
        return {
            category,
            label: CATEGORY_LABELS[category],
            product: entry.p,
            price: entry.price,
            itemPrice: entry.itemPrice != null ? entry.itemPrice : entry.price,
            ship: entry.ship != null ? entry.ship : null,
            shipEstimated: !!entry.shipEstimated,
            delivery: entry.delivery || merchantDelivery(offer ? offer.merchant : entry.p.priceSource),
            live: entry.live,
            updatedAt,
            ageH: updatedAt ? Math.max(0, Math.round((timeNow - new Date(updatedAt).getTime()) / 36e5)) : null,
            merchant: offer
                ? offer.merchant + (!offerSellerIsDirect(offer) ? ` (${offer.seller})` : '')
                : (entry.p.priceSource || 'Prix indicatif'),
            url: offer ? offer.url : ''
        };
    });
    // Frais de port : un seul envoi par boutique. Chaque ligne indique le port de sa boutique (ou « port groupé »).
    const shipping = budgetShippingFor(CATEGORY_ORDER.filter(category => components[category]).map(category => components[category]));
    const seenMerchants = new Set();
    parts.forEach(part => {
        if (!part.live) return;
        const key = part.merchant.split(' (')[0];
        const info = shipping.detail.get(key) || null;
        if (info) {
            part.ship = info.ship;
            part.shipEstimated = info.estimated;
        }
        part.shipOwner = !seenMerchants.has(key);
        seenMerchants.add(key);
    });
    const total = Math.round((parts.reduce((sum, part) => sum + part.price, 0) + shipping.total) * 100) / 100;
    const overBudgetFinal = extra.autoNoGpu ? total > prefs.pcBudget : res.overBudget;
    const estimatedCats = CATEGORY_ORDER.filter(category => pools[category].estimated);
    const merchants = [];
    parts.forEach(part => {
        const key = part.merchant.split(' (')[0];
        if (part.live && !merchants.includes(key)) merchants.push(key);
    });

    const notes = [];
    // Budget trop bas pour du neuf (aucun CPU ne rentre) : conseil matériel d'occasion.
    if (overBudgetFinal && !extra.autoNoGpu) {
        const cheapestNew = Math.min(res.cheapestTotal || total, total);
        if (meta.noGpu) {
            notes.push(`Budget insuffisant pour du neuf : même sans carte graphique, la configuration la moins chère coûte ${formatPrice(cheapestNew)} port inclus pour ${formatPrice(prefs.pcBudget)} de budget PC. À ce budget, cherche des composants d'occasion (processeur, carte mère, RAM, SSD) ou augmente le budget.`);
        } else {
            notes.push(`Budget insuffisant pour du neuf : la configuration la moins chère coûte ${formatPrice(cheapestNew)} port inclus pour ${formatPrice(prefs.pcBudget)} de budget PC. À ce budget, cherche une carte graphique d'occasion (${BUDGET_USED_GPU_MODELS}…) ou une offre AliExpress${meta.gamingProfile ? '' : ', et éventuellement processeur, carte mère et RAM d\'occasion'}, ou augmente le budget.`);
        }
    }
    if (extra.shopMode === 'single') {
        notes.push(`Commande groupée : les ${parts.length} composants sont pris chez ${extra.singleMerchant}, donc un seul frais de port.`);
    } else if (extra.shopMode === 'single-fallback') {
        notes.push(`Aucune boutique unique ne propose les 8 composants compatibles dans ce budget : la configuration est répartie chez ${merchants.length} boutique${merchants.length > 1 ? 's' : ''} au meilleur prix.`);
    } else if (merchants.length > 1) {
        notes.push(`Meilleur prix : ${merchants.length} boutiques utilisées (${merchants.join(', ')}). Choisis « Une seule boutique si possible » pour regrouper la commande.`);
    }
    if (extra.relaxed) {
        notes.push('Budget serré : le boîtier compact, le Wi-Fi et les 32 Go de RAM n\'ont pas pu être tous respectés. Augmente un peu le budget pour les inclure.');
    }
    if (meta.wifiFirst) {
        const wifi = WIFI_BOARD_RE.test(components.motherboard.p.name);
        notes.push(wifi
            ? 'Wi-Fi : la carte mère retenue intègre le Wi-Fi, aucun adaptateur n\'est nécessaire.'
            : 'Wi-Fi demandé : la carte mère retenue n\'a pas de Wi-Fi intégré. Ajoute une clé USB Wi-Fi ou une carte PCIe Wi-Fi, ou augmente le budget.');
    }
    if (meta.compact) {
        const pcCase = components.case.p;
        if (!pcCase.formFactors.includes('ATX')) {
            notes.push('Boîtier compact : la carte mère et le ventirad ont été choisis pour tenir dans ce format réduit.');
        } else {
            notes.push('Boîtier compact demandé : aucun boîtier compact ne rentre dans le budget avec ces pièces, un boîtier standard a été retenu.');
        }
    }
    if (meta.silent) {
        if (SILENT_CASE_RE.test(components.case.p.name)) {
            notes.push('Boîtier silencieux : un modèle orienté silence a été retenu.');
        } else {
            notes.push('Boîtier silencieux demandé : aucun modèle silencieux compatible ne rentre dans le budget, un boîtier classique a été retenu.');
        }
    }
    const infoOnly = prefs.aesthetic.filter(a => AESTHETIC_INFO_ONLY.includes(a));
    if (infoOnly.length) {
        notes.push(`${infoOnly.map(a => BUDGET_AESTHETIC_LABELS[a]).join(', ')} : le catalogue ne précise pas la couleur, le RGB ni le verre du boîtier. Vérifie la fiche du modèle ou change le boîtier avec « Modifier ».`);
    }
    const x3dSingleOk = !meta.heavyRig && /x3d\b/i.test(String(components.cpu.p.name || ''));
    if (meta.ramMinGo >= 32) {
        const ramGo = components.ram.p.capacityGo || 0;
        const ramModules = Number(components.ram.p.modules) || 1;
        if (ramGo < 32) {
            if (x3dSingleOk && ramModules < 2) {
                notes.push(`RAM : ${ramGo} Go en une barrette pour garder le budget sur le processeur X3D et la carte graphique ; ajoute une seconde barrette identique plus tard pour le dual channel.`);
            } else if (x3dSingleOk) {
                notes.push(`RAM : ${ramGo} Go en ${ramModules} barrettes (dual channel) pour garder le budget sur le processeur X3D et la carte graphique ; passe à 32 Go plus tard si besoin.`);
            } else {
                notes.push('32 Go de RAM sont conseillés pour ce budget : la configuration retenue a 16 Go pour rester dans le budget. Tu pourras ajouter une barrette plus tard.');
            }
        } else if (meta.heavyRig) {
            notes.push(`RAM : ${ramGo} Go retenus pour tes logiciels (montage, 3D ou multitâche), en ${ramModules} barrettes.`);
        } else {
            notes.push(`RAM : ${ramGo} Go retenus (${ramModules} barrettes, dual channel).`);
        }
    }
    if (meta.noGpu) {
        if (extra.autoNoGpu) {
            const gpuMargin = Math.max(0, prefs.pcBudget - total);
            if (overBudgetFinal) {
                notes.push(`Budget trop faible pour du matériel neuf : même la base sans carte graphique la moins chère coûte ${formatPrice(total)} port inclus, au-dessus de ${formatPrice(prefs.pcBudget)} de budget PC. À ce budget, cherche du matériel d'occasion : carte graphique (${BUDGET_USED_GPU_MODELS}…) et, si besoin, processeur, carte mère et RAM d'occasion, ou augmente le budget. Garantie : entre particuliers, aucune garantie en général sauf mention contraire ; chez un revendeur professionnel, la garantie légale de 2 ans s'applique, demande la facture d'origine.`);
            } else {
                notes.push(`Carte graphique : aucune configuration complète avec une carte neuve correcte (RX 7600, RTX 5050, RTX 5060, RTX 5060 Ti, RX 9060, RTX 3060 12 Go AliExpress) ne rentre dans ${formatPrice(prefs.pcBudget)} ; la moins chère coûte ${formatPrice(extra.gpuMinTotal || 0)} port inclus. La configuration proposée est donc prévue sans carte graphique, avec ${formatPrice(gpuMargin)} de marge pour une carte d'occasion (${BUDGET_USED_GPU_MODELS}…) ou une offre AliExpress. Compare les prix de l'occasion avant d'acheter. Garantie : entre particuliers, aucune garantie en général sauf mention contraire ; chez un revendeur professionnel, la garantie légale de 2 ans s'applique, demande la facture d'origine.`);
            }
        }
        notes.push(`Configuration sans carte graphique : le boîtier accepte une GPU jusqu'à ${components.case.p.maxGpuLength || '?'} mm et l'alimentation est dimensionnée pour une carte graphique d'environ 250 W en plus du processeur. Vérifie la longueur et la consommation de ta carte avant l'achat.`);
    }
    const promoCodes = [];
    const promoEntries = parts.filter(part => part.live && part.product).map(part => {
        const best = getBestOffer(part.product.id);
        return {
            merchant: part.merchant.split(' (')[0],
            product: part.product,
            price: best ? Number(best.price) || 0 : Number(part.price) || 0,
            total: best ? Number(best.total) || 0 : Number(part.price) || 0,
            direct: best ? offerSellerIsDirect(best) : true
        };
    });
    [...new Set(promoEntries.map(entry => entry.merchant))].forEach(merchant => {
        const entries = promoEntries.filter(entry => entry.merchant === merchant);
        promosForMerchant(merchant)
            .filter(promo => promoMatchesBasket(promo, entries))
            .slice(0, 3)
            .forEach(promo => {
                promoCodes.push(`${merchant} : ${promo.code}${promo.label ? ` (${promo.label})` : ''}`);
            });
    });
    if (promoCodes.length) {
        notes.push(`Codes promo disponibles chez les marchands de la configuration (non déduits du total) : ${promoCodes.join(' ; ')}.`);
    }
    if (meta.heavySoftware && meta.discordUsage !== 'creation') {
        notes.push('Logiciels lourds pris en compte : priorité donnée au processeur et à la RAM.');
    }
    if (meta.gpuWeight >= 0.6) {
        notes.push('Profil orienté carte graphique : priorité aux images par seconde dans les jeux.');
    }
    if (shipping.detail.size) {
        const estOrders = [...shipping.detail.entries()].filter(([, info]) => info.estimated).map(([name]) => name);
        const knownCount = shipping.detail.size - estOrders.length;
        const portBits = [];
        if (knownCount) portBits.push(`${knownCount} port${knownCount > 1 ? 's' : ''} publié${knownCount > 1 ? 's' : ''} par la boutique`);
        if (estOrders.length) portBits.push(`${estOrders.length} estimé${estOrders.length > 1 ? 's' : ''} à ${formatPrice(BUDGET_SHIPPING_FALLBACK)} (${estOrders.join(', ')})`);
        notes.push(`Frais de port : ${formatPrice(shipping.total)} au total pour ${shipping.detail.size} boutique${shipping.detail.size > 1 ? 's' : ''}, un seul envoi par boutique, déjà inclus dans le total (${portBits.join(' et ')}). Le port réel s'affiche chez le marchand au panier.`);
    }
    const liveParts = parts.filter(part => part.live && part.delivery);
    if (liveParts.length) {
        const slowest = liveParts.slice().sort((a, b) => b.delivery.max - a.delivery.max)[0];
        const daysMin = Math.min(...liveParts.map(part => part.delivery.min));
        const daysMax = Math.max(...liveParts.map(part => part.delivery.max));
        notes.push(`Délai de livraison estimé : ${daysMin} à ${daysMax} jours ouvrés pour recevoir toutes les pièces ; la plus lente est ${slowest.merchant.split(' (')[0]} (${slowest.delivery.min} à ${slowest.delivery.max} jours).`);
    }
    const oldest = parts.filter(part => part.ageH != null).sort((a, b) => b.ageH - a.ageH)[0];
    if (oldest) {
        const ageLabel = oldest.ageH < 1 ? 'moins d\'une heure' : `${oldest.ageH} h`;
        notes.push(`Prix relevés automatiquement (moins de ${BUDGET_MAX_OFFER_AGE_H} h), vendeurs tiers des places de marché exclus (sauf les SSD Fanxiang S880 et S101 sur Amazon.fr) ; le relevé le plus ancien de la configuration a ${ageLabel} (${oldest.label.split(' (')[0]}).`);
    }
    if (meta.psuMinRank >= 3) {
        notes.push(`Alimentation ${components.psu.p.efficiency || '80+ Gold'} minimum${meta.quietPsu ? ', dimensionnée pour rester sous 60 % de charge au pic (ventilateur discret)' : ''} : ${components.psu.p.wattage} W retenus.`);
    }
    const coolingNeed = budgetCoolingRequirement(components.cpu.p, meta);
    if (components.cooling.p.tdpRating) {
        notes.push(`Refroidissement : ${components.cooling.p.name} (${components.cooling.p.tdpRating} W) pour un pic processeur de ${Math.max(Number(components.cpu.p.tdp) || 0, cpuPowerProfile(components.cpu.p).peak)} W, soit une marge de sécurité (${coolingNeed} W demandés).`);
    }
    if (parts.some(part => part.category === 'storage' && part.product.interface === 'NVMe')) {
        const favorite = components.storage.p.id === BUDGET_FAVORITE_NVME_ID ? ' — choix favori de l\'assistant' : '';
        notes.push(`Stockage : ${components.storage.p.name}${favorite} (les SSD bas de gamme type Kingston NV3 sont écartés des configurations automatiques).`);
    } else if (parts.some(part => part.category === 'storage' && part.product.interface === 'SATA')) {
        const favorite = components.storage.p.id === BUDGET_FAVORITE_SATA_ID ? 'Fanxiang S101, choix favori pour un budget serré' : 'SSD SATA retenu pour un budget serré';
        notes.push(`Stockage : ${components.storage.p.name} (${favorite}).`);
    }
    notes.push('Garantie : les composants neufs achetés chez un marchand professionnel sont couverts par la garantie légale de conformité de 2 ans ; les garanties fabricant peuvent dépasser 2 ans (alimentation, RAM, SSD). Sur une bonne alimentation, la garantie fabricant peut atteindre 10 ans, ce qui est rare dans un PC pré-monté. HelPConfig ne relève pas la durée de garantie affichée par chaque boutique : vérifie-la sur la fiche avant l\'achat.');

    return {
        profile: meta.discordUsage,
        profileLabel: meta.label,
        noGpu: !!meta.noGpu,
        budget: prefs.budget,
        pcBudget: prefs.pcBudget,
        periphBudget: prefs.periphBudget,
        total,
        marge: Math.max(0, prefs.pcBudget - total),
        overBudget: overBudgetFinal,
        autoNoGpu: !!extra.autoNoGpu,
        gpuMinTotal: extra.gpuMinTotal || null,
        cheapestTotal: res.cheapestTotal,
        parts,
        checks: budgetCompatibilityChecks(components),
        estimatedCats,
        merchants,
        notes,
        meta,
        prefs,
        shopMode: extra.shopMode,
        singleMerchant: extra.singleMerchant || ''
    };
}

function buildBudgetConfig() {
    const prefs = readBudgetForm();
    if (!Number.isFinite(prefs.budget) || prefs.budget < 200) {
        return { inputError: 'Indique un budget valide (200 € minimum).' };
    }
    if (prefs.budget > 15000) {
        return { inputError: 'Budget trop élevé : reste sous 15 000 €.' };
    }
    let periphBudget = 0;
    if (prefs.periphMode === 'included') {
        if (!Number.isFinite(prefs.periphAmount) || prefs.periphAmount < 0) {
            return { inputError: 'Indique un montant valide pour la part réservée aux périphériques.' };
        }
        periphBudget = Math.min(prefs.periphAmount, prefs.budget);
    }
    const pcBudget = prefs.budget - periphBudget;
    if (pcBudget < 200) {
        return { inputError: `Avec ${formatPrice(periphBudget)} réservés aux périphériques, il reste ${formatPrice(pcBudget)} pour le PC : il faut au moins 200 € pour le PC. Réduis la part périphériques ou augmente le budget total.` };
    }
    prefs.pcBudget = pcBudget;
    prefs.periphBudget = periphBudget;
    const meta = computeBudgetMeta(prefs);

    if (prefs.shopMode === 'single') {
        let singleRes = null;
        let singlePools = null;
        let singleMerchant = '';
        for (const merchant of candidateSingleMerchants(meta.noGpu)) {
            const { pools, missing } = buildBudgetPools(merchant, meta.noGpu, meta);
            if (missing.length) continue;
            const res = solveBudget(pcBudget, pools, meta);
            if (res.none || res.overBudget) continue;
            if (!singleRes || res.score > singleRes.score + 0.0001 || (Math.abs(res.score - singleRes.score) < 0.0001 && res.total < singleRes.total)) {
                singleRes = res;
                singlePools = pools;
                singleMerchant = merchant;
            }
        }
        if (singleRes) {
            return finalizeBudgetBuild(singleRes, singlePools, meta, prefs, { shopMode: 'single', singleMerchant });
        }
        return buildBudgetMulti(pcBudget, meta, prefs, 'single-fallback');
    }

    return buildBudgetMulti(pcBudget, meta, prefs, 'multi');
}

// Configuration multi-boutiques. En jeu, si aucune config avec une carte neuve correcte (RX 7600, RTX 3060 12 Go
// AliExpress, RTX 5050/5060/5060 Ti, RX 9060...) ne rentre dans le budget, propose une base sans carte graphique
// et garde une marge pour une carte d'occasion ou une offre AliExpress.
function buildBudgetMulti(pcBudget, meta, prefs, shopMode) {
    const { pools, missing } = buildBudgetPools(null, meta.noGpu, meta);
    if (missing.length) {
        return { none: true, message: `Impossible de composer une configuration complète : aucun composant disponible pour ${missing.join(', ')}.` };
    }
    const res = solveBudgetWithFallback(pcBudget, pools, meta);
    if (res.none) {
        return { none: true, message: 'Aucune combinaison compatible trouvée avec les offres actuelles. Vérifie les composants ou réessaie après la prochaine actualisation.' };
    }
    if (res.overBudget && meta.gamingProfile && !meta.noGpu) {
        // Aucune carte neuve correcte ne rentre : base sans carte graphique et marge pour une carte d'occasion.
        const reserve = budgetGpuReserve(pcBudget);
        const baseMeta = {
            ...meta, noGpu: true, autoNoGpu: true,
            ramMinGo: Math.min(meta.ramMinGo, 16), compact: false, silent: false,
            wantNvme: false, psuMinRank: Math.min(meta.psuMinRank || 2, 2), quietPsu: false, coolingMargin: 1.15,
            storageMinGo: 500, noUpgrades: true
        };
        const baseBuilt = buildBudgetPools(null, true, meta);
        const baseRes = baseBuilt.missing.length ? { none: true } : solveBudgetWithFallback(pcBudget - reserve, baseBuilt.pools, baseMeta);
        if (!baseRes.none) {
            return finalizeBudgetBuild(baseRes, baseBuilt.pools, baseMeta, prefs, { shopMode, relaxed: baseRes.relaxed, autoNoGpu: true, gpuMinTotal: res.cheapestTotal });
        }
    }
    return finalizeBudgetBuild(res, pools, meta, prefs, { shopMode, relaxed: res.relaxed });
}

function generateBudgetBuild() {
    const input = document.getElementById('budget-amount');
    const box = document.getElementById('budget-result');
    if (!input || !box) return;
    saveBudgetPrefs();
    state.budgetBuild = buildBudgetConfig();
    renderBudgetResult();
    if (!box.hidden) {
        requestAnimationFrame(() => {
            box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
    }
}

function renderBudgetBrief(build) {
    const prefs = build.prefs;
    const tags = [];
    tags.push(`Usage : ${BUDGET_USAGES[prefs.usage] || 'Gaming'}`);
    tags.push(`Écran : ${prefs.resolution === 'unknown' ? 'résolution à définir' : BUDGET_RES_LABELS[prefs.resolution]}`);
    const gameLabels = prefs.games.map(g => BUDGET_GAME_LABELS[g] || g);
    if (prefs.gamesOther) gameLabels.push(prefs.gamesOther);
    if (gameLabels.length) tags.push(`Jeux : ${gameLabels.join(', ')}`);
    if (prefs.software.length) tags.push(`Logiciels : ${prefs.software.map(s => BUDGET_SOFTWARE_LABELS[s] || s).join(', ')}`);
    tags.push(prefs.network === 'wifi' ? 'Réseau : Wi-Fi' : 'Réseau : Ethernet');
    const shopTag = build.shopMode === 'single'
        ? `Commande : ${build.singleMerchant} uniquement`
        : (build.shopMode === 'single-fallback' ? 'Commande : 1 boutique impossible, plusieurs' : 'Commande : plusieurs boutiques');
    tags.push(shopTag);
    if (build.noGpu) tags.push(build.autoNoGpu ? 'Sans carte graphique : carte d\'occasion ou AliExpress conseillée' : 'Sans carte graphique (la tienne)');
    if (prefs.aesthetic.length) tags.push(`Style : ${prefs.aesthetic.map(a => BUDGET_AESTHETIC_LABELS[a]).join(', ')}`);
    if (build.periphBudget > 0) tags.push(`Périphériques : ${formatPrice(build.periphBudget)} inclus`);
    return `<div class="budget-brief">${tags.map(tag => `<span class="budget-tag">${escapeHtml(tag)}</span>`).join('')}</div>`;
}

function renderBudgetResult() {
    const box = document.getElementById('budget-result');
    const build = state.budgetBuild;
    if (!box) return;
    box.hidden = false;
    if (!build || build.inputError) {
        box.innerHTML = `<p class="budget-error">${escapeHtml((build && build.inputError) || 'Aucune configuration trouvée.')}</p>`;
        return;
    }
    if (build.none) {
        box.innerHTML = `<p class="budget-error">${escapeHtml(build.message || 'Aucune configuration trouvée.')}</p>`;
        return;
    }
    const partsHtml = build.parts.map(part => {
        let shipText = '';
        if (part.live && part.ship != null) {
            if (part.shipOwner === false) shipText = 'port groupé (même boutique)';
            else if (part.shipEstimated) shipText = `port estimé ${escapeHtml(formatPrice(part.ship))}`;
            else shipText = part.ship === 0 ? 'port inclus' : `port ${escapeHtml(formatPrice(part.ship))}`;
        }
        const deliveryText = part.live && part.delivery ? `livraison ${part.delivery.min}-${part.delivery.max} j` : '';
        const ageText = part.ageH != null ? (part.ageH < 1 ? 'relevé < 1 h' : `relevé il y a ${part.ageH} h`) : '';
        const metaText = [escapeHtml(budgetPartMeta(part)), shipText, deliveryText, ageText].filter(Boolean).join(' · ');
        return `<li class="budget-part">
            <span class="budget-part-cat">${escapeHtml(part.label)}</span>
            <span class="budget-part-name">${escapeHtml(part.product.name)}</span>
            <span class="budget-part-meta">${metaText}</span>
            <span class="budget-part-price">${part.url ? `<a href="${escapeHtml(part.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part.merchant)}</a> · ` : ''}${escapeHtml(formatPrice(part.price))}${part.live ? '' : ' <em>indicatif</em>'}</span>
        </li>`;
    }).join('');
    const overHtml = build.overBudget
        ? `<p class="budget-warn">Budget trop bas : la configuration complète la moins chère coûte actuellement ${escapeHtml(formatPrice(build.cheapestTotal))}${build.periphBudget > 0 ? ` (hors ${escapeHtml(formatPrice(build.periphBudget))} de périphériques)` : ''}. Voici cette configuration au plus juste.</p>`
        : '';
    const byCategory = {};
    build.parts.forEach(part => { byCategory[part.category] = part; });
    const cpuProduct = byCategory.cpu && byCategory.cpu.product;
    const gpuProduct = byCategory.gpu && byCategory.gpu.product;
    const psuProduct = byCategory.psu && byCategory.psu.product;
    const estPower = cpuProduct && gpuProduct ? psuEstimate(cpuProduct, gpuProduct) : null;
    const overAmount = Math.max(0, build.total - build.pcBudget);
    const totalSub = build.periphBudget > 0
        ? `sur ${escapeHtml(formatPrice(build.pcBudget))} + ${escapeHtml(formatPrice(build.periphBudget))} de périphériques`
        : `sur ${escapeHtml(formatPrice(build.pcBudget))}`;
    const marginSub = build.overBudget
        ? 'budget trop juste'
        : (build.marge >= 1 ? 'non dépensée' : 'budget utilisé au maximum');
    const shopsSub = build.merchants.length
        ? escapeHtml(build.merchants.slice(0, 2).join(', ')) + (build.merchants.length > 2 ? ` +${build.merchants.length - 2}` : '')
        : 'prix indicatifs';
    const statsHtml = `<div class="budget-stats">
            <div class="budget-stat"><span>Total PC</span><strong>${escapeHtml(formatPrice(build.total))}</strong><small>${totalSub}</small></div>
            <div class="budget-stat ${build.overBudget ? 'over' : 'ok'}"><span>${build.overBudget ? 'Dépassement' : 'Marge restante'}</span><strong>${build.overBudget ? '+' + escapeHtml(formatPrice(overAmount)) : escapeHtml(formatPrice(build.marge))}</strong><small>${marginSub}</small></div>
            <div class="budget-stat"><span>Conso estimée</span><strong>${estPower ? estPower.gameWatts + ' W' : (cpuProduct && !gpuProduct ? 'Sans GPU' : '—')}</strong><small>${estPower ? `pic ${estPower.peakWatts} W · alim ${psuProduct.wattage} W` : (cpuProduct && !gpuProduct ? (psuProduct ? `alim ${psuProduct.wattage} W prévue pour une GPU à venir` : 'carte graphique non incluse') : 'CPU ou GPU manquant')}</small></div>
            <div class="budget-stat"><span>Boutiques</span><strong>${build.merchants.length || '—'}</strong><small>${shopsSub}</small></div>
        </div>`;
    const shareHtml = build.total > 0 ? `<div class="budget-share">
            <div class="budget-share-bar" aria-hidden="true">${build.parts.map((part, index) => {
                const pct = part.price / build.total * 100;
                return `<span class="budget-share-seg s${index}" style="width:${pct.toFixed(2)}%" title="${escapeHtml(part.label)} : ${Math.round(pct)} %"></span>`;
            }).join('')}</div>
            <div class="budget-share-legend">${build.parts.map(part => `<span>${escapeHtml(part.label.split(' (')[0])} <b>${Math.round(part.price / build.total * 100)} %</b></span>`).join('')}</div>
        </div>` : '';
    const checks = build.checks || [];
    const checksOk = checks.filter(check => check.state === 'ok').length;
    const checksHtml = checks.length ? `<div class="budget-checks">
            <h4 class="budget-checks-title"><span>Dimensions et compatibilité</span><span class="budget-checks-count">${checksOk}/${checks.length} OK</span></h4>
            <ul class="budget-checks-list">${checks.map(check => `<li class="budget-check ${check.state}">
                <span class="budget-check-icon" aria-hidden="true">${check.state === 'ok' ? '✓' : (check.state === 'warn' ? '!' : '✕')}</span>
                <span class="budget-check-body"><span class="budget-check-label">${escapeHtml(check.label)}</span><span class="budget-check-detail">${escapeHtml(check.detail)}</span></span>
            </li>`).join('')}</ul>
        </div>` : '';
    const notesHtml = build.notes && build.notes.length
        ? `<ul class="budget-notes">${build.notes.map(note => `<li>${escapeHtml(note)}</li>`).join('')}</ul>`
        : '';
    const estimatedHtml = build.estimatedCats.length
        ? `<p class="budget-note">Prix indicatif pour : ${escapeHtml(build.estimatedCats.map(c => CATEGORY_LABELS[c]).join(', '))} (aucune offre en direct en stock pour l'instant).</p>`
        : `<p class="budget-note">Prix issus des offres en direct en stock, relevées depuis moins de ${BUDGET_MAX_OFFER_AGE_H} h, vendeurs tiers des places de marché exclus (sauf les SSD Fanxiang S880 et S101 sur Amazon.fr). Frais de port : un seul envoi par boutique, port publié par la boutique sinon ${escapeHtml(formatPrice(BUDGET_SHIPPING_FALLBACK))} estimés. Délais de livraison indicatifs en jours ouvrés, à confirmer chez le marchand.</p>`;
    const totalLine = build.periphBudget > 0
        ? `Total ${escapeHtml(formatPrice(build.total + build.periphBudget))} sur ${escapeHtml(formatPrice(build.budget))} (dont ${escapeHtml(formatPrice(build.periphBudget))} de périphériques)`
        : `Total ${escapeHtml(formatPrice(build.total))} sur ${escapeHtml(formatPrice(build.pcBudget))}`;
    box.innerHTML = `<div class="budget-result-head">
            <div>
                <strong>Configuration ${escapeHtml(build.profileLabel)}</strong>
                <span>${totalLine}</span>
            </div>
            <button type="button" class="btn btn-select budget-apply" data-apply-build="1">Appliquer cette configuration</button>
        </div>
        ${overHtml}
        ${statsHtml}
        ${checksHtml}
        <ul class="budget-parts">${partsHtml}</ul>
        ${shareHtml}
        ${notesHtml}
        ${renderBudgetBrief(build)}
        ${estimatedHtml}`;
}

function applyBudgetBuild(btn) {
    const build = state.budgetBuild;
    if (!build || build.none || build.inputError) return;
    document.querySelectorAll('.component-row[data-category]').forEach(row => { clearRowSelection(row); });
    MULTI_CATEGORIES.forEach(category => {
        const slots = document.getElementById(category + '-slots');
        if (slots) slots.innerHTML = '';
    });
    build.parts.forEach(part => {
        const rows = getRows(part.category);
        if (rows[0]) rows[0].dataset.productId = part.product.id;
    });
    if (build.profile && DISCORD_USAGES[build.profile]) state.discordUsage = build.profile;
    updateUI();
    setBudgetPanel(false);
    if (btn) {
        const old = btn.textContent;
        btn.textContent = 'Configuration appliquée ✓';
        setTimeout(() => { btn.textContent = old; }, 2200);
    }
    const list = document.querySelector('.component-list');
    if (list) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ============================================
   PANIER MALIN
   ============================================ */

function todayIso() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
}

function promosForMerchant(merchant) {
    const today = todayIso();
    return (state.promos || []).filter(p => p && p.code && p.merchant === merchant && (!p.expires || String(p.expires) >= today));
}

// Codes promo affichables sur une offre : uniquement ceux dont les conditions connues concernent ce produit
// (marque, catégorie, référence) et dont le vendeur est direct quand le code l'exige.
function offerPromoCodes(offer, product) {
    if (!offer || !product) return [];
    return promosForMerchant(offer.merchant)
        .filter(promo => promoMatchesProduct(promo, product)
            && (!promoRequiresDirect(promo) || offerSellerIsDirect(offer)))
        .map(promo => ({ code: promo.code, label: promo.label || '' }));
}

function formatShortDate(iso) {
    const parts = String(iso || '').slice(0, 10).split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : '';
}

function promosHtmlFor(allProducts) {
    // Regroupe les composants par marchand choisi, avec prix et vendeur direct, pour tester les conditions.
    const entriesByMerchant = new Map();
    allProducts.forEach(p => {
        if (p.manual) return;
        const best = getBestOffer(p.id);
        if (!best) return;
        const entries = entriesByMerchant.get(best.merchant) || [];
        entries.push({
            product: p,
            price: Number(best.price) || 0,
            total: Number(best.total) || 0,
            direct: offerSellerIsDirect(best)
        });
        entriesByMerchant.set(best.merchant, entries);
    });
    const promos = [];
    entriesByMerchant.forEach((entries, merchant) => {
        promosForMerchant(merchant).forEach(promo => {
            if (!promoMatchesBasket(promo, entries)) return;
            if (!promos.some(x => x.merchant === promo.merchant && x.code === promo.code)) promos.push(promo);
        });
    });
    if (!promos.length) return '';
    const items = promos.map(promo => {
        const details = [promo.label, promo.conditions, promo.expires ? `fin le ${formatShortDate(promo.expires)}` : ''].filter(Boolean).join(' · ');
        return `<li class="promo-item">
            <button type="button" class="promo-code" data-promo="${escapeHtml(promo.code)}" title="Copier le code ${escapeHtml(promo.code)}">${escapeHtml(promo.code)}</button>
            <span class="promo-info"><strong>${escapeHtml(promo.merchant)}</strong> — ${escapeHtml(details)}</span>
        </li>`;
    }).join('');
    const updated = formatShortDate(state.promoUpdatedAt);
    return `<div class="basket-promos">
        <h4>Codes promo</h4>
        <ul class="promo-list">${items}</ul>
        <p class="promo-note">Codes ${updated ? `relevés le ${updated}` : 'en cours'} : à tester et à saisir dans le panier du marchand. Non déduits des prix affichés.</p>
    </div>`;
}

function copyPromo(btn) {
    const code = btn.getAttribute('data-promo') || '';
    if (!code) return;
    const done = () => {
        const old = btn.textContent;
        btn.textContent = 'Copié !';
        btn.classList.add('copied');
        setTimeout(() => { btn.textContent = old; btn.classList.remove('copied'); }, 1600);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done, () => window.prompt('Copie le code promo :', code));
    } else {
        window.prompt('Copie le code promo :', code);
    }
}

/* ---------- Prix suivis (stockage local au navigateur) ---------- */

function loadWatchlist() {
    try {
        const raw = JSON.parse(localStorage.getItem(WATCHLIST_STORAGE_KEY) || '[]');
        state.watchlist = (Array.isArray(raw) ? raw : [])
            .filter(item => item && typeof item.id === 'string' && item.id)
            .slice(0, WATCHLIST_MAX)
            .map(item => {
                const ref = Number(item.refPrice);
                const target = Number(item.targetPrice);
                return {
                    id: item.id,
                    refPrice: Number.isFinite(ref) && ref > 0 ? Math.round(ref * 100) / 100 : null,
                    targetPrice: Number.isFinite(target) && target > 0 ? Math.round(target * 100) / 100 : null,
                    addedAt: typeof item.addedAt === 'string' ? item.addedAt : null
                };
            });
    } catch (e) {
        state.watchlist = [];
    }
}

function saveWatchlist() {
    try {
        localStorage.setItem(WATCHLIST_STORAGE_KEY, JSON.stringify(state.watchlist));
    } catch (e) { /* stockage local indisponible */ }
}

function isWatched(id) {
    return state.watchlist.some(item => item.id === id);
}

function toggleWatch(id) {
    const product = state.productById.get(id);
    if (!product) return false;
    const index = state.watchlist.findIndex(item => item.id === id);
    if (index >= 0) {
        state.watchlist.splice(index, 1);
        saveWatchlist();
        renderWatchlist();
        return false;
    }
    if (state.watchlist.length >= WATCHLIST_MAX) {
        window.alert(`Tu peux suivre jusqu'à ${WATCHLIST_MAX} composants. Retire-en un pour en ajouter un autre.`);
        return false;
    }
    const best = getBestOffer(id);
    const catalogPrice = Number(product.price);
    const ref = best ? best.total : (Number.isFinite(catalogPrice) && catalogPrice > 0 ? catalogPrice : null);
    state.watchlist.unshift({
        id,
        refPrice: ref == null ? null : Math.round(ref * 100) / 100,
        targetPrice: null,
        addedAt: new Date().toISOString()
    });
    saveWatchlist();
    renderWatchlist();
    return true;
}

function setWatchButton(btn, active) {
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.textContent = active ? '★ Suivi' : '☆ Suivre le prix';
    btn.title = active ? 'Retirer ce composant des prix suivis' : 'Suivre l’évolution du prix de ce composant';
}

function syncWatchButtons(id, active) {
    document.querySelectorAll('[data-watch]').forEach(btn => {
        if (btn.getAttribute('data-watch') === id) setWatchButton(btn, active);
    });
}

function watchCurrentPrice(product) {
    const best = getBestOffer(product.id);
    if (best) return { price: best.total, merchant: best.merchant, url: best.url, stale: best.stale, ageH: best.ageH };
    const catalogPrice = Number(product.price);
    if (Number.isFinite(catalogPrice) && catalogPrice > 0) return { price: catalogPrice, merchant: '', url: '', stale: false, ageH: null };
    return null;
}

function renderWatchlist() {
    const box = document.getElementById('watchlist-box');
    const content = document.getElementById('watchlist-content');
    const count = document.getElementById('watchlist-count');
    if (!box || !content) return;
    const entries = state.watchlist.filter(item => state.productById.has(item.id));
    if (!entries.length) {
        box.hidden = true;
        content.innerHTML = '';
        if (count) count.textContent = '';
        return;
    }
    box.hidden = false;
    if (count) count.textContent = `(${entries.length})`;
    content.innerHTML = entries.map(item => {
        const product = state.productById.get(item.id);
        const current = watchCurrentPrice(product);
        const currentPrice = current ? current.price : null;
        const diff = currentPrice != null && item.refPrice != null ? Math.round((currentPrice - item.refPrice) * 100) / 100 : null;
        const drop = diff != null && diff < -0.005;
        const target = item.targetPrice;
        const targetReached = target != null && currentPrice != null && currentPrice <= target + 0.005;
        let trend = '';
        if (currentPrice == null) {
            trend = '<span class="watch-trend flat">Prix indisponible pour l’instant</span>';
        } else if (diff == null) {
            trend = '<span class="watch-trend flat">Prix de référence non renseigné</span>';
        } else if (drop) {
            trend = `<span class="watch-trend down">↓ ${escapeHtml(formatPrice(Math.abs(diff)))} de moins depuis le suivi</span>`;
        } else if (diff > 0.005) {
            trend = `<span class="watch-trend up">↑ ${escapeHtml(formatPrice(diff))} de plus depuis le suivi</span>`;
        } else {
            trend = '<span class="watch-trend flat">Prix stable depuis le suivi</span>';
        }
        const merchant = current && current.merchant
            ? (current.url
                ? `<a class="watch-merchant" href="${escapeHtml(current.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(current.merchant)}</a>`
                : `<span class="watch-merchant">${escapeHtml(current.merchant)}</span>`)
            : (currentPrice != null ? '<span class="watch-merchant">Prix indicatif</span>' : '');
        const stale = current && current.stale ? `<span class="watch-ref">Prix périmé (${escapeHtml(formatOfferAge(current.ageH))})</span>` : '';
        const badge = targetReached ? '<span class="watch-badge">Objectif atteint</span>' : (drop ? '<span class="watch-badge">Baisse</span>' : '');
        let targetStatus = '';
        if (target != null) {
            if (targetReached) targetStatus = `<span class="watch-target-status hit">Objectif de ${escapeHtml(formatPrice(target))} atteint</span>`;
            else if (currentPrice != null) targetStatus = `<span class="watch-target-status">Objectif ${escapeHtml(formatPrice(target))} · encore ${escapeHtml(formatPrice(Math.max(0, currentPrice - target)))} à baisser</span>`;
            else targetStatus = `<span class="watch-target-status">Objectif ${escapeHtml(formatPrice(target))}</span>`;
        }
        const targetForm = `<form class="watch-target-form" data-target-form="${escapeHtml(item.id)}">
                <label>Objectif ≤ <input type="number" inputmode="decimal" min="0.01" step="0.01" name="target" value="${target != null ? escapeHtml(String(target)) : ''}" placeholder="—" aria-label="Objectif de prix en euros pour ${escapeHtml(product.name)}"> €</label>
                <button type="submit">OK</button>
            </form>`;
        return `<div class="watch-item${drop || targetReached ? ' watch-drop' : ''}">
            <div class="watch-item-head"><span class="watch-cat">${escapeHtml(CATEGORY_LABELS[product.category] || '')}</span>${badge}</div>
            <span class="watch-name">${escapeHtml(product.name)}</span>
            <div class="watch-prices"><strong>${currentPrice != null ? escapeHtml(formatPrice(currentPrice)) : '--'}</strong>${merchant}${item.refPrice != null ? `<span class="watch-ref">suivi à ${escapeHtml(formatPrice(item.refPrice))}</span>` : ''}</div>
            ${trend}${stale}${targetStatus}${targetForm}
            <button type="button" class="watch-remove" data-unwatch="${escapeHtml(item.id)}">Retirer le suivi</button>
        </div>`;
    }).join('');
}

function renderBasket(allProducts) {
    const box = document.getElementById('basket-content');
    if (!box) return;
    if (!allProducts.length) {
        box.innerHTML = '<p class="basket-empty">Sélectionne des composants : le meilleur marchand et le lien d\'achat s\'affichent ici.</p>';
        renderDiscordExport([]);
        return;
    }
    const costs = basketCostSummary(allProducts);
    const rows = allProducts.map(p => {
        const best = p.manual ? null : getBasketOffer(p.id);
        const offersForRow = p.manual ? [] : getOffers(p.id);
        const outOnly = offersForRow.length > 0 && !offersForRow.some(o => o.stock);
        let buy;
        if (p.manual) {
            const url = safeHttpUrl(p.url);
            const link = url
                ? `<a class="basket-merchant" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Voir le lien ↗</a>`
                : '';
            const store = p.store ? `<span class="basket-seller">${escapeHtml(p.store)}</span>` : '';
            const price = Number(p.price) > 0
                ? `<span class="basket-price">${escapeHtml(formatPrice(p.price))}</span>`
                : '<span class="basket-indic">prix non renseigné</span>';
            buy = `<span class="basket-manual-tag">Ajout manuel</span>${link}${price}${store}`;
        } else if (best) {
            const merchant = best.url
                ? `<a class="basket-merchant" href="${escapeHtml(best.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(best.merchant)}</a>`
                : `<span class="basket-merchant">${escapeHtml(best.merchant)}</span>`;
            const seller = !offerSellerIsDirect(best)
                ? `<span class="basket-seller">Vendeur tiers : ${escapeHtml(best.seller || best.merchant)}</span>` : '';
            const stale = best.stale
                ? `<span class="basket-seller basket-stale">Prix périmé (${escapeHtml(formatOfferAge(best.ageH))})</span>` : '';
            const chosen = state.basketOverrides[p.id] && offerIdentity(best) === state.basketOverrides[p.id]
                ? '<span class="basket-seller basket-choice-tag">Répartition choisie</span>' : '';
            buy = `${merchant}${seller}${stale}${chosen}<span class="basket-price">${escapeHtml(formatPrice(best.price))}</span>`;
        } else if (outOnly) {
            buy = '<span class="basket-indic">Rupture</span>';
        } else if (p.price == null) {
            buy = '<span class="basket-indic">Prix à vérifier en boutique</span>';
        } else {
            buy = `<span class="basket-indic">≈ ${escapeHtml(formatPrice(p.price))}</span>`;
        }
        return `<div class="basket-item">
            <div class="basket-item-info">
                <span class="basket-cat">${escapeHtml(CATEGORY_LABELS[p.category] || '')}</span>
                <span class="basket-name">${escapeHtml(p.name)}</span>
            </div>
            <div class="basket-item-buy">${buy}</div>
        </div>`;
    }).join('');
    const total = costs.total;
    const optimizationHtml = basketOptimizationHtml(allProducts, total);
    const resetHtml = Object.keys(state.basketOverrides).length
        ? '<button type="button" class="btn-reset-basket" id="reset-basket-choices">Revenir aux meilleurs prix par composant</button>' : '';
    const shippingHtml = costs.shipping.length ? `<div class="basket-shipping-summary">
            <span class="basket-shipping-title">Frais de port (un seul envoi par boutique)</span>
            <ul>${costs.shipping.map(info => {
                const text = info.shipping === 0 && !info.estimated
                    ? 'port inclus'
                    : (info.estimated ? `port estimé ${escapeHtml(formatPrice(info.shipping))}` : `port ${escapeHtml(formatPrice(info.shipping))}`);
                return `<li><strong>${escapeHtml(info.merchant)}</strong> · ${text}</li>`;
            }).join('')}</ul>
        </div>` : '';
    const catalogProducts = allProducts.filter(p => !p.manual);
    const manualCount = allProducts.length - catalogProducts.length;
    const indicCount = catalogProducts.filter(p => !getBestOffer(p.id)).length;
    const noPriceCount = catalogProducts.filter(p => !getBestOffer(p.id) && p.price == null).length;
    let baseNote = indicCount
        ? `${indicCount} composant${indicCount > 1 ? 's' : ''} sans offre en stock : prix indicatif ou rupture, à vérifier via les boutiques.${noPriceCount ? ` ${noPriceCount} sans prix relevé, non compté${noPriceCount > 1 ? 's' : ''} dans le total.` : ''}`
        : 'Le marchand le moins cher en stock est proposé pour chaque composant.';
    if (manualCount) {
        baseNote += ` ${manualCount} composant${manualCount > 1 ? 's' : ''} ajouté${manualCount > 1 ? 's' : ''} manuellement : prix et lien fournis par toi, non vérifiés par HelPConfig.`;
    }
    box.innerHTML = `<div class="basket-list">${rows}</div>
        ${optimizationHtml}
        ${resetHtml}
        ${shippingHtml}
        ${promosHtmlFor(allProducts)}
        <div class="basket-total"><span>Total chez les marchands</span><strong>${escapeHtml(formatPrice(total))}</strong></div>
        <button type="button" class="btn-copy-basket" id="copy-basket">Copier la liste d'achat</button>
        <p class="basket-note">${baseNote} Frais de port : un seul envoi par boutique, publié par la boutique ou estimé à ${escapeHtml(formatPrice(BUDGET_SHIPPING_FALLBACK))} quand elle ne le publie pas, déjà ajouté au total. Vendeur et code promo affichés quand connus.</p>`;
    renderDiscordExport(allProducts);
}

function copyBasket() {
    const allProducts = Object.values(getSelectionFromRows()).flat();
    if (!allProducts.length) return;
    const costs = basketCostSummary(allProducts);
    const lines = allProducts.map(p => {
        const best = p.manual ? null : getBasketOffer(p.id);
        const label = CATEGORY_LABELS[p.category] || 'Composant';
        if (p.manual) {
            const price = Number(p.price) > 0 ? ` — ${formatPrice(p.price)} (prix indiqué)` : ' — prix non renseigné';
            return `- ${label} : ${p.name} — ajout manuel${price}${p.url ? ' ' + p.url : ''}`;
        }
        if (best) {
            const seller = !offerSellerIsDirect(best) ? ` (vendeur tiers : ${best.seller || best.merchant})` : '';
            const stale = best.stale ? ` — prix périmé (${formatOfferAge(best.ageH)})` : '';
            return `- ${label} : ${p.name} — ${best.merchant}${seller} ${formatPrice(best.price)}${stale}${best.url ? ' ' + best.url : ''}`;
        }
        if (p.price == null) return `- ${label} : ${p.name} — prix à vérifier en boutique`;
        return `- ${label} : ${p.name} — prix indicatif ${formatPrice(p.price)}`;
    });
    const shippingLine = costs.shipping.length
        ? `\nFrais de port (un envoi par boutique) : ${costs.shipping.map(info => info.estimated ? `${info.merchant} port estimé ${formatPrice(info.shipping)}` : `${info.merchant} ${info.shipping === 0 ? 'port inclus' : `port ${formatPrice(info.shipping)}`}`).join(', ')}`
        : '';
    const text = `Ma configuration PC HelPConfig (total estimé ${formatPrice(costs.total)}, un envoi par boutique)\n${lines.join('\n')}${shippingLine}`;
    const btn = document.getElementById('copy-basket');
    const done = () => {
        if (!btn) return;
        const old = btn.textContent;
        btn.textContent = 'Liste copiée !';
        setTimeout(() => { btn.textContent = old; }, 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, () => window.prompt('Copie ta liste d\'achat :', text));
    } else {
        window.prompt('Copie ta liste d\'achat :', text);
    }
}

/* ============================================
   EXPORT DISCORD
   ============================================ */

const DISCORD_ORDER = ['cpu', 'cooling', 'motherboard', 'ram', 'storage', 'gpu', 'case', 'psu'];

const DISCORD_USAGES = {
    'gaming-1080': { title: 'Gaming 1080p', query: 'benchmark 1080p gaming', label: 'en 1080p' },
    'gaming-1440': { title: 'Gaming 1440p', query: 'benchmark 1440p gaming', label: 'en 1440p' },
    'gaming-4k': { title: 'Gaming 4K', query: 'benchmark 4K gaming', label: 'en 4K' },
    'creation': { title: 'Création', query: 'benchmark montage vidéo', label: 'en création' },
    'office': { title: 'Bureautique', query: null, label: '' }
};

const MERCHANT_FLAGS = {
    'LDLC': '🇫🇷', 'Materiel.net': '🇫🇷', 'Rue du Commerce': '🇫🇷', 'Infomax': '🇫🇷',
    'Grosbill': '🇫🇷', '1FODiscount': '🇫🇷', 'Cybertek': '🇫🇷', 'Alternate': '🇫🇷',
    'Compumsa': '🇧🇪', 'Caseking': '🇩🇪', 'Reichelt': '🇩🇪',
    'Amazon.fr': '🇫🇷', 'Amazon.de': '🇩🇪', 'Amazon.es': '🇪🇸', 'Amazon.it': '🇮🇹', 'PcComponentes': '🇪🇸',
    'AliExpress': '🇫🇷', 'TopAchat': '🇫🇷', 'Cdiscount': '🇫🇷', 'Fnac': '🇫🇷',
    'Boulanger': '🇫🇷', 'Darty': '🇫🇷', 'E.Leclerc': '🇫🇷', 'Carrefour': '🇫🇷',
    'Auchan': '🇫🇷', 'eBay.fr': '🇫🇷'
};

function discordCategoryLabel(product) {
    switch (product.category) {
        case 'cpu': return 'CPU';
        case 'gpu': return 'GPU';
        case 'motherboard': return 'Carte mère';
        case 'ram': return 'RAM';
        case 'storage': return 'SSD';
        case 'psu': return 'Alimentation';
        case 'case': return 'Boîtier';
        case 'cooling': return product.coolerType === 'aio' ? 'Watercooling' : 'Ventirad';
        default: return CATEGORY_LABELS[product.category] || 'Composant';
    }
}

function merchantFlag(merchant, url) {
    if (MERCHANT_FLAGS[merchant]) return MERCHANT_FLAGS[merchant];
    let host = '';
    try { host = new URL(url || '').hostname.toLowerCase(); } catch (e) { host = ''; }
    if (host.endsWith('.fr')) return '🇫🇷';
    if (host.endsWith('.de')) return '🇩🇪';
    if (host.endsWith('.be')) return '🇧🇪';
    if (host.endsWith('.es')) return '🇪🇸';
    return '';
}

function safeDiscordUrl(url) {
    return String(url).replaceAll(' ', '%20').replaceAll('(', '%28').replaceAll(')', '%29');
}

function shortCpuName(product) {
    return String(product.name || '')
        .replace(/^AMD\s+/i, '')
        .replace(/^Intel\s+Core\s+/i, '')
        .replace(/^Intel\s+/i, '')
        .trim();
}

function shortGpuName(product) {
    const name = String(product.name || '');
    const match = name.match(/\b(RTX|RX|Arc)\s+[A-Z]?\d{3,4}(?:\s+(?:Ti|XTX|XT|Super|GRE))?\b/i);
    return match ? match[0] : name;
}

function buildDiscordText(allProducts) {
    const usage = DISCORD_USAGES[state.discordUsage] || DISCORD_USAGES['gaming-1440'];
    const ordered = [];
    DISCORD_ORDER.forEach(category => {
        allProducts.filter(p => p.category === category).forEach(p => ordered.push(p));
    });
    allProducts.filter(p => !DISCORD_ORDER.includes(p.category)).forEach(p => ordered.push(p));

    const costs = basketCostSummary(allProducts);
    let total = 0;
    const lines = ordered.map(product => {
        const best = product.manual ? null : getBasketOffer(product.id);
        const rounded = Math.round(best ? best.price : (Number(product.price) || 0));
        total += rounded;
        const name = String(product.name || '').replaceAll('[', '(').replaceAll(']', ')');
        const linkUrl = (best && best.url) || (product.manual ? safeHttpUrl(product.url) : '');
        const linked = linkUrl ? `[${name}](${safeDiscordUrl(linkUrl)})` : name;
        const parts = [`**${discordCategoryLabel(product)}:** ${linked}`, `${rounded}€`];
        if (best) {
            const flag = merchantFlag(best.merchant, best.url);
            const seller = !offerSellerIsDirect(best) ? ` (vendeur tiers : ${best.seller || best.merchant})` : '';
            parts.push(`${best.merchant}${seller}${flag ? ' ' + flag : ''}`);
            if (best.stale) parts.push(`prix périmé (${formatOfferAge(best.ageH)})`);
        } else if (product.manual) {
            parts.push(`${product.store ? product.store + ' ' : ''}(ajout manuel)`);
        } else {
            parts.push('prix indicatif');
        }
        return parts.join(' | ');
    });

    const shippingRounded = costs.shipping.map(info => ({ ...info, rounded: Math.round(info.shipping) }));
    const totalWithShipping = total + shippingRounded.reduce((sum, info) => sum + info.rounded, 0);
    let text = `**Configuration ${usage.title} | ${totalWithShipping}€**\n\n${lines.join('\n\n')}`;
    if (shippingRounded.length) {
        text += `\n\nFrais de port (un seul envoi par boutique) : ${shippingRounded.map(info => {
            if (info.rounded === 0 && !info.estimated) return `${info.merchant} port inclus`;
            return `${info.merchant} ${info.rounded}€${info.estimated ? ' (estimé)' : ''}`;
        }).join(', ')}`;
    }

    const cpu = allProducts.find(p => p.category === 'cpu');
    const gpu = allProducts.find(p => p.category === 'gpu');
    if (usage.query && (cpu || gpu)) {
        const query = [cpu ? shortCpuName(cpu) : '', gpu ? shortGpuName(gpu) : '', usage.query].filter(Boolean).join(' ');
        const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query).replaceAll('%20', '+');
        text += `\n\nLes performances que tu peux attendre de ce PC ${usage.label}:\n${url}`;
    }
    return text;
}

function renderDiscordExport(allProducts) {
    const box = document.getElementById('discord-export');
    if (!box) return;
    const hasSelection = allProducts.length > 0;
    box.hidden = !hasSelection;
    if (!hasSelection) return;
    const select = document.getElementById('discord-usage');
    if (select && select.value !== state.discordUsage) select.value = state.discordUsage;
    const preview = document.getElementById('discord-preview');
    if (preview) preview.textContent = buildDiscordText(allProducts);
}

function selectDiscordPreview(btn) {
    const details = document.querySelector('.discord-preview');
    if (details) details.open = true;
    const preview = document.getElementById('discord-preview');
    if (preview) {
        const range = document.createRange();
        range.selectNodeContents(preview);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
    }
    if (btn) {
        const old = btn.textContent;
        btn.textContent = 'Texte sélectionné : Ctrl+C';
        setTimeout(() => { btn.textContent = old; }, 2500);
    }
}

function copyDiscordText() {
    const allProducts = Object.values(getSelectionFromRows()).flat();
    if (!allProducts.length) return;
    const text = buildDiscordText(allProducts);
    const btn = document.getElementById('copy-discord');
    const done = () => {
        if (!btn) return;
        const old = btn.textContent;
        btn.textContent = 'Texte Discord copié !';
        setTimeout(() => { btn.textContent = old; }, 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, () => selectDiscordPreview(btn));
    } else {
        selectDiscordPreview(btn);
    }
}

/* ============================================
   ANALYSE : PERFORMANCES YOUTUBE & ALIMENTATION
   ============================================ */

const PERF_RESOLUTIONS = [
    { value: '1080p', label: '1080p' },
    { value: '1440p', label: '1440p' },
    { value: '4K', label: '4K' }
];

const PERF_GAMES = [
    'Fortnite', 'Valorant', 'Counter-Strike 2', 'League of Legends', 'GTA V', 'Minecraft',
    'Cyberpunk 2077', 'Call of Duty Warzone', 'EA Sports FC 26', 'Red Dead Redemption 2', 'Elden Ring', 'Forza Horizon 5'
];

function youtubeSearchUrl(query) {
    return 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query).replaceAll('%20', '+');
}

function setAnalyzerTab(tab) {
    state.analyzerTab = tab === 'psu' ? 'psu' : 'perf';
    document.querySelectorAll('[data-analyzer-tab]').forEach(btn => {
        const active = btn.getAttribute('data-analyzer-tab') === state.analyzerTab;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll('[data-analyzer-panel]').forEach(panel => {
        const active = panel.getAttribute('data-analyzer-panel') === state.analyzerTab;
        panel.classList.toggle('active', active);
        panel.hidden = !active;
    });
}

function renderAnalyzer(selection) {
    renderPerformancePanel(selection);
    renderPsuPanel(selection);
}

function renderPerformancePanel(selection) {
    const box = document.getElementById('perf-content');
    if (!box) return;
    const cpu = selection.cpu && selection.cpu[0];
    const gpu = selection.gpu && selection.gpu[0];
    if (!cpu || !gpu) {
        const missing = [];
        if (!cpu) missing.push('un processeur');
        if (!gpu) missing.push('une carte graphique');
        box.innerHTML = `<div class="analyzer-empty">
            <div class="analyzer-empty-icon" aria-hidden="true">▶</div>
            <div><strong>Les performances en jeu arrivent ici.</strong>
            <p>Choisis ${missing.join(' et ')} : HelPConfig prépare les recherches YouTube pour voir les FPS réels de ta configuration dans les jeux.</p></div>
        </div>`;
        return;
    }

    const res = state.perfRes;
    const cpuShort = shortCpuName(cpu);
    const gpuShort = shortGpuName(gpu);
    const resButtons = PERF_RESOLUTIONS.map(r => `<button type="button" class="perf-res-btn${r.value === res ? ' active' : ''}" data-perf-res="${r.value}" aria-pressed="${r.value === res ? 'true' : 'false'}">${r.label}</button>`).join('');
    const mainQuery = `${cpuShort} ${gpuShort} ${res} gaming benchmark test`;
    const gamesHtml = PERF_GAMES.map(game => {
        const query = `${cpuShort} ${gpuShort} ${game} ${res} benchmark fps`;
        return `<a class="perf-game" href="${escapeHtml(youtubeSearchUrl(query))}" target="_blank" rel="noopener noreferrer">
            <span class="perf-game-play" aria-hidden="true">▶</span>
            <span class="perf-game-body"><strong>${escapeHtml(game)}</strong><small>FPS et tests en ${escapeHtml(res)}</small></span>
            <span class="perf-game-go">YouTube ↗</span>
        </a>`;
    }).join('');

    box.innerHTML = `<div class="perf-head">
            <div class="perf-pair">
                <span class="perf-chip"><small>Processeur</small><strong>${escapeHtml(cpuShort)}</strong></span>
                <span class="perf-plus" aria-hidden="true">+</span>
                <span class="perf-chip"><small>Carte graphique</small><strong>${escapeHtml(gpuShort)}</strong></span>
            </div>
            <div class="perf-res" role="group" aria-label="Résolution de jeu">
                <span class="perf-res-label">Résolution</span>
                ${resButtons}
            </div>
        </div>
        <a class="perf-main-link" href="${escapeHtml(youtubeSearchUrl(mainQuery))}" target="_blank" rel="noopener noreferrer">
            <span class="perf-main-icon" aria-hidden="true">▶</span>
            <span><strong>Voir les benchmarks de cette config en ${escapeHtml(res)} sur YouTube</strong><small>Recherche : ${escapeHtml(cpuShort)} + ${escapeHtml(gpuShort)} + ${escapeHtml(res)}</small></span>
        </a>
        <p class="analyzer-note">Choisis un jeu pour ouvrir YouTube avec ton processeur, ta carte graphique et la résolution. HelPConfig n'invente aucun chiffre de FPS : les valeurs réelles dépendent du jeu, des réglages et des pilotes.</p>
        <div class="perf-games">${gamesHtml}</div>`;
}

function renderPsuPanel(selection) {
    const box = document.getElementById('psu-content');
    if (!box) return;
    const cpu = catalogOnly(selection.cpu)[0];
    const gpu = catalogOnly(selection.gpu)[0];
    const psu = catalogOnly(selection.psu)[0];
    if (!cpu || !gpu) {
        const hasManualCpuOrGpu = [...(selection.cpu || []), ...(selection.gpu || [])].some(p => p && p.manual);
        if (hasManualCpuOrGpu) {
            box.innerHTML = `<div class="analyzer-empty">
                <div class="analyzer-empty-icon" aria-hidden="true">⚡</div>
                <div><strong>Estimation d'alimentation indisponible.</strong>
                <p>Le processeur ou la carte graphique a été ajouté manuellement : sa fiche technique n'est pas reconnue, HelPConfig ne peut donc pas estimer sa consommation.</p></div>
            </div>`;
            return;
        }
        const missing = [];
        if (!cpu) missing.push('un processeur');
        if (!gpu) missing.push('une carte graphique');
        box.innerHTML = `<div class="analyzer-empty">
            <div class="analyzer-empty-icon" aria-hidden="true">⚡</div>
            <div><strong>Calcule l'alimentation dont ta config a besoin.</strong>
            <p>Choisis ${missing.join(' et ')} : HelPConfig estime la consommation en jeu et au pic, puis l'alimentation conseillée pour un usage modéré et pour un usage intensif.</p></div>
        </div>`;
        return;
    }

    const est = psuEstimate(cpu, gpu);
    let currentHtml = '';
    if (psu) {
        const w = Number(psu.wattage) || 0;
        let cls = 'ok';
        let icon = '✓';
        let msg;
        if (w >= est.intensiveWatts) {
            msg = `Ton alimentation de ${w} W couvre l'usage modéré (${est.moderateWatts} W conseillés) et l'usage intensif (${est.intensiveWatts} W conseillés).`;
        } else if (w >= est.moderateWatts) {
            cls = 'warn';
            icon = '!';
            msg = `Ton alimentation de ${w} W couvre l'usage modéré (${est.moderateWatts} W conseillés). Pour un usage intensif, préfère ${est.intensiveWatts} W.`;
        } else if (w >= est.minimumWatts) {
            cls = 'warn';
            icon = '!';
            msg = `Ton alimentation de ${w} W est juste : ${est.moderateWatts} W sont conseillés pour un usage modéré et ${est.intensiveWatts} W pour un usage intensif.`;
        } else {
            cls = 'bad';
            icon = '✕';
            msg = `Ton alimentation de ${w} W est insuffisante : il faut au moins ${est.minimumWatts} W pour cette configuration (pic estimé à ${est.peakWatts} W).`;
        }
        currentHtml = `<p class="psu-current ${cls}"><span class="psu-current-icon">${icon}</span><span>${msg}</span></p>`;
    }

    box.innerHTML = `<div class="psu-grid">
            <div class="psu-card moderate">
                <span class="psu-card-badge">Usage modéré</span>
                <h4>Jeu et bureautique</h4>
                <div class="psu-rec">${est.moderateWatts} W</div>
                <p>Conso estimée en jeu : <strong>${est.gameWatts} W</strong>, soit environ 50 % de charge. L'alim reste efficace et silencieuse.</p>
            </div>
            <div class="psu-card intensive">
                <span class="psu-card-badge">Usage intensif</span>
                <h4>Rendu, streaming, tout à fond</h4>
                <div class="psu-rec">${est.intensiveWatts} W</div>
                <p>Conso estimée au pic : <strong>${est.peakWatts} W</strong> (CPU et GPU à 100 %), soit environ 50 % de charge même au maximum.</p>
            </div>
        </div>
        <div class="psu-breakdown">
            <div class="psu-breakdown-row">
                <span class="psu-part"><small>CPU en jeu</small><strong>${est.cpuGameWatts} W</strong></span>
                <span class="psu-part"><small>CPU au pic</small><strong>${est.cpuPeakWatts} W</strong></span>
                <span class="psu-part"><small>Carte graphique</small><strong>${est.gpuWatts} W</strong></span>
                <span class="psu-part"><small>Reste du PC</small><strong>${est.restWatts} W</strong></span>
                <span class="psu-part total"><small>Total en jeu</small><strong>${est.gameWatts} W</strong></span>
                <span class="psu-part total peak"><small>Total au pic</small><strong>${est.peakWatts} W</strong></span>
            </div>
            <p class="psu-detail">En jeu : ${est.gameWatts} W = ${String(est.gameAmps).replace('.', ',')} A sur le 12 V et environ ${est.wallGameWatts} W à la prise (rendement 93 %). Au pic : ${est.peakWatts} W = ${String(est.peakAmps).replace('.', ',')} A et environ ${est.wallPeakWatts} W à la prise.</p>
        </div>
        ${currentHtml}
        <p class="analyzer-note">Estimation prudente : CPU en jeu / au pic selon la gamme (i5/R5 : 65/125 W, i7/R7 : 100/190 W, i9/R9 : 130/250 W), GPU au TDP constructeur, reste du PC 60 W, tout sur le 12 V. L'alim conseillée est la capacité standard la plus proche pour rester autour de 50 % de charge. <a href="/documentation.html#alimentation">Méthode détaillée dans la documentation</a>.</p>`;
}

/* ============================================
   UTILITAIRES
   ============================================ */

function getOffers(productId) {
    const list = (state.offers && Array.isArray(state.offers[productId]) ? state.offers[productId] : [])
        .filter(o => o && Number.isFinite(Number(o.price)) && Number(o.price) > 0)
        .map(o => {
            const price = Number(o.price);
            const shipRaw = (o.shipping === null || o.shipping === undefined || o.shipping === '') ? null : Number(o.shipping);
            const shipping = shipRaw != null && Number.isFinite(shipRaw) && shipRaw >= 0 ? shipRaw : null;
            const nowMs = Date.now();
            const updatedAt = o.updatedAt || null;
            const ageH = updatedAt && Number.isFinite(new Date(updatedAt).getTime()) ? Math.max(0, (nowMs - new Date(updatedAt).getTime()) / 36e5) : Infinity;
            return {
                merchant: String(o.merchant || 'Marchand'),
                seller: o.seller ? String(o.seller) : '',
                sellerType: o.sellerType === 'direct' || o.sellerType === 'marketplace' ? o.sellerType : null,
                ageH,
                stale: offerIsStale({ updatedAt }, nowMs),
                price,
                shipping,
                shippingEstimated: !!o.shippingEstimated && shipping != null,
                promos: Array.isArray(o.promos) ? o.promos.filter(code => typeof code === 'string' && code) : [],
                total: Math.round((price + (shipping || 0)) * 100) / 100,
                url: o.url || '',
                stock: o.stock !== false,
                updatedAt
            };
        });
    return sortOffers(list, Date.now());
}


function getBestOffer(productId) {
    return pickBestOffer(getOffers(productId), Date.now());
}

function effectivePrice(product) {
    if (!product) return 0;
    const best = getBestOffer(product.id);
    return best ? best.total : (Number(product.price) || 0);
}

// Identifie une offre pour un choix de répartition (marchand, page d'offre, vendeur).
function offerIdentity(offer) {
    if (!offer) return '';
    return [offer.merchant || '', offer.url || '', offer.seller || ''].join('|');
}

// Offre retenue pour le panier : le choix de répartition appliqué s'il est toujours valable
// (en stock et frais), sinon la meilleure offre habituelle.
function getBasketOffer(product) {
    if (!product || product.manual) return null;
    const id = typeof product === 'string' ? product : product.id;
    const key = state.basketOverrides[id];
    if (key) {
        const chosen = getOffers(id).find(o => o.stock && !o.stale && offerIdentity(o) === key);
        if (chosen) return chosen;
        delete state.basketOverrides[id];
    }
    return getBestOffer(id);
}

function applyBasketOptimization() {
    if (!Array.isArray(state.basketProposal) || !state.basketProposal.length) return;
    state.basketProposal.forEach(swap => {
        if (swap && swap.id && swap.key) state.basketOverrides[swap.id] = swap.key;
    });
    updateUI();
}

// Autre répartition moins chère du panier : compare les offres fraîches en stock des composants
// sélectionnés et signale les changements de marchand qui réduisent le total, frais de port partagés compris.
function basketOptimizationHtml(allProducts, basketTotal) {
    state.basketProposal = [];
    const entries = [];
    for (const product of allProducts) {
        if (!product || product.manual) continue;
        const best = getBasketOffer(product);
        if (!best) continue;
        if (best.stale) return '';
        const fresh = getOffers(product.id).filter(o => o.stock && !o.stale);
        const direct = fresh.filter(o => offerSellerIsDirect(o));
        const candidates = direct.length ? direct : fresh;
        if (!candidates.length) continue;
        entries.push({ product, current: best, candidates });
    }
    if (!entries.length) return '';
    const result = optimizeBasketOffers(entries.map(e => e.current), entries.map(e => e.candidates), BUDGET_SHIPPING_FALLBACK);
    if (!result.changed || result.savings < 0.5) return '';
    const sameOffer = (a, b) => !!a && !!b && a.merchant === b.merchant && a.url === b.url && a.price === b.price
        && a.total === b.total && (a.seller || '') === (b.seller || '');
    const swaps = [];
    entries.forEach((entry, index) => {
        const next = result.selection[index];
        if (!sameOffer(next, entry.current)) swaps.push({ product: entry.product, from: entry.current, to: next });
    });
    if (!swaps.length) return '';
    state.basketProposal = swaps.map(swap => ({ id: swap.product.id, key: offerIdentity(swap.to) }));
    const round = value => Math.round(value * 100) / 100;
    const optimizedTotal = round(basketTotal - result.savings);
    const lines = swaps.map(({ product, from, to }) => {
        const merchant = to.url
            ? `<a class="basket-merchant" href="${escapeHtml(to.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(to.merchant)}</a>`
            : `<strong>${escapeHtml(to.merchant)}</strong>`;
        return `<li><span class="basket-opt-product">${escapeHtml(product.name)}</span> : ${merchant} à ${escapeHtml(formatPrice(to.price))} au lieu de ${escapeHtml(from.merchant)} (${escapeHtml(formatPrice(from.price))})</li>`;
    }).join('');
    return `<div class="basket-optimization">
        <span class="basket-optimization-title">Autre répartition possible : ${escapeHtml(formatPrice(result.savings))} d'économie</span>
        <ul>${lines}</ul>
        <button type="button" class="btn-apply-optimization" data-apply-optimization>Appliquer cette répartition</button>
        <p>Prix article affichés ; le total compte un seul envoi par boutique. Total avec cette répartition : <strong>${escapeHtml(formatPrice(optimizedTotal))}</strong> au lieu de ${escapeHtml(formatPrice(basketTotal))}. Applique-la au panier pour recalculer les totaux, ou ouvre le lien du marchand pour vérifier l'offre.</p>
    </div>`;
}

// Total du panier malin : prix des articles + un seul frais de port par boutique
// (port publié le plus élevé de la boutique, sinon estimé à 8,90 €).
function basketCostSummary(allProducts) {
    const byMerchant = new Map();
    let itemsTotal = 0;
    allProducts.forEach(product => {
        if (!product) return;
        const best = product.manual ? null : getBasketOffer(product);
        if (!best) {
            itemsTotal += Number(product.price) || 0;
            return;
        }
        itemsTotal += Number(best.price) || 0;
        const cur = byMerchant.get(best.merchant) || { known: null };
        if (best.shipping != null && !best.shippingEstimated) {
            cur.known = Math.max(cur.known == null ? 0 : cur.known, Number(best.shipping) || 0);
        }
        byMerchant.set(best.merchant, cur);
    });
    let shippingTotal = 0;
    const shipping = [];
    byMerchant.forEach((info, merchant) => {
        const known = info.known != null;
        const ship = known ? info.known : BUDGET_SHIPPING_FALLBACK;
        shippingTotal += ship;
        shipping.push({ merchant, shipping: Math.round(ship * 100) / 100, estimated: !known });
    });
    const round = value => Math.round(value * 100) / 100;
    const items = round(itemsTotal);
    const shippingRounded = round(shippingTotal);
    return { items, shippingTotal: shippingRounded, shipping, total: round(items + shippingRounded) };
}

function specsText(p) {
    switch (p.category) {
        case 'cpu':
            return `${p.socket} · ${p.tdp} W · RAM ${p.ramTypes.join(' / ')}`;
        case 'gpu':
            return `${p.tdp} W · ${p.length} mm de long`;
        case 'motherboard':
            return `${p.socket} · ${p.ramType} · ${p.formFactor}`;
        case 'ram':
            return `${String(p.formFactor || 'DIMM').toUpperCase() === 'SODIMM' ? 'SODIMM (portable)' : 'DIMM (PC fixe)'} · ${p.type} · ${p.capacityGo} Go (${p.modules}×${p.capacityGo / p.modules} Go) · ${p.speed} MT/s`;
        case 'storage':
            return `${p.interface} · ${p.capacityGo >= 1000 ? (p.capacityGo / 1000) + ' To' : p.capacityGo + ' Go'}`;
        case 'psu':
            return `${p.wattage} W · 80+ ${p.efficiency}`;
        case 'case': {
            const formats = Array.isArray(p.formFactors) && p.formFactors.length ? p.formFactors.join(' / ') : 'format de carte mère inconnu';
            const dims = [];
            if (dimValue(p.maxGpuLength) != null) dims.push(`GPU ≤ ${p.maxGpuLength} mm`);
            if (dimValue(p.maxCoolerHeight) != null) dims.push(`Ventirad ≤ ${p.maxCoolerHeight} mm`);
            if (dimValue(p.maxRadiator) != null) dims.push(`AIO ≤ ${p.maxRadiator} mm`);
            return `${formats} · ${dims.length ? dims.join(' · ') : 'dimensions non vérifiées'}`;
        }
        case 'cooling':
            return p.coolerType === 'air'
                ? `Ventirad · ${p.heightMm} mm · jusqu'à ${p.tdpRating} W`
                : `Watercooling ${p.radiatorMm} mm · jusqu'à ${p.tdpRating} W`;
        default:
            return '';
    }
}

function formatPrice(value) {
    const number = Number(value) || 0;
    return number.toLocaleString('fr-FR', {
        minimumFractionDigits: Number.isInteger(number) ? 0 : 2,
        maximumFractionDigits: 2
    }) + ' €';
}

function formatDateTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function updatePriceNote() {
    const note = document.getElementById('price-note');
    if (!note) return;

    const latest = [state.updatedAt, state.offersUpdatedAt].filter(Boolean).sort().pop();
    const merchantCounts = new Map();
    Object.values(state.offers || {}).forEach(list => {
        if (!Array.isArray(list)) return;
        list.forEach(offer => {
            if (offer && offer.merchant) merchantCounts.set(offer.merchant, (merchantCounts.get(offer.merchant) || 0) + 1);
        });
    });
    const merchants = [...merchantCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(([name]) => name);
    if (latest && merchants.length) {
        const names = merchants.length > 1 ? `${merchants.slice(0, -1).join(', ')} et ${merchants[merchants.length - 1]}` : merchants[0];
        note.textContent = `Prix relevés automatiquement le ${formatDateTime(latest)} chez ${merchants.length} boutique${merchants.length > 1 ? 's' : ''} : ${names}. Vendeur et frais de port affichés quand la boutique les publie ; vérifie toujours le prix chez le marchand avant achat. Les codes promo sont dans le panier malin, non déduits des prix.`;
        note.classList.add('live');
    } else if (latest) {
        note.textContent = `Prix relevés automatiquement le ${formatDateTime(latest)}. Vendeur et frais de port affichés quand la boutique les publie ; vérifie toujours le prix chez le marchand avant achat. Les codes promo sont dans le panier malin, non déduits des prix.`;
        note.classList.add('live');
    } else {
        note.textContent = 'Prix relevés chez les boutiques suivies. Vendeur et frais de port affichés quand la boutique les publie ; vérifie toujours le prix chez le marchand avant achat. Les codes promo sont dans le panier malin, non déduits des prix.';
        note.classList.remove('live');
    }
    updateFreshnessBanner();
}

// État des marchands (public/data/health.json, écrit par le relevé) : silencieux si absent.
function loadHealth() {
    fetch('/data/health.json', { cache: 'no-cache' })
        .then(r => (r.ok ? r.json() : null))
        .then(data => { state.health = data && typeof data === 'object' ? data : null; renderMerchantHealth(); })
        .catch(() => { renderMerchantHealth(); });
}

function renderMerchantHealth() {
    const box = document.getElementById('merchant-health');
    if (!box) return;
    const health = state.health;
    const merchants = health && health.merchants && typeof health.merchants === 'object' ? health.merchants : null;
    if (!health || !merchants) { box.hidden = true; box.innerHTML = ''; return; }
    const updated = health.updatedAt ? formatDateTime(health.updatedAt) : '';
    const paused = Object.entries(merchants).filter(([, v]) => v && v.paused);
    const names = paused.map(([name, v]) => `${escapeHtml(name)} (${escapeHtml(String(v.paused).slice(0, 60))})`).join(', ');
    box.hidden = false;
    box.innerHTML = `<details class="merchant-health-details"><summary>État des marchands${paused.length ? ` · ${paused.length} en pause` : ''}</summary><p>${updated ? `Dernier passage : ${escapeHtml(updated)}. ` : ''}${paused.length ? `Boutiques en pause : ${names}.` : 'Aucune boutique en pause au dernier passage.'}</p></details>`;
}

// Bandeau discret quand le dernier relevé a plus de 2 h.
function updateFreshnessBanner() {
    const banner = document.getElementById('freshness-banner');
    if (!banner) return;
    const latest = [state.updatedAt, state.offersUpdatedAt].filter(Boolean).sort().pop();
    const t = latest ? new Date(latest).getTime() : NaN;
    if (!Number.isFinite(t)) { banner.hidden = true; return; }
    const ageH = (Date.now() - t) / 36e5;
    if (ageH > 2) {
        banner.hidden = false;
        banner.textContent = `Relevé des prix en pause — derniers prix connus au ${formatDateTime(latest)} (relevé il y a ${Math.max(1, Math.round(ageH))} h).`;
    } else {
        banner.hidden = true;
    }
}

function normalizeText(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

function escapeHtml(str) {
    return String(str)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

/* ============================================
   AJOUT PAR LIEN : RECONNAISSANCE DU PRODUIT
   ============================================ */

const LINK_STOPWORDS = new Set([
    'carte', 'graphique', 'processeur', 'memoire', 'ssd', 'disque', 'dur', 'stockage', 'alimentation',
    'boitier', 'ventirad', 'watercooling', 'refroidissement', 'dissipateur', 'kit', 'pc', 'gamer', 'gaming',
    'pour', 'avec', 'sans', 'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux', 'un', 'une',
    'sur', 'chez', 'par', 'dans', 'ce', 'cette', 'ces', 'son', 'sa', 'ses', 'compatible', 'edition',
    'version', 'serie', 'series', 'box', 'boite', 'retail', 'oem', 'neuf', 'prix', 'achat', 'ligne',
    'site', 'officiel', 'boutique', 'magasin', 'promo', 'promotion', 'vente', 'flash', 'livraison',
    'gratuite', 'garantie', 'ans', 'meilleur', 'meilleure', 'top', 'ventes', 'avis', 'comparatif',
    'fiche', 'produit', 'ref', 'reference', 'html', 'htm', 'php', 'www', 'com', 'fr', 'go', 'to', 'gb', 'tb',
    'mo', 'mb', 'noir', 'blanc'
]);

const LINK_STORE_NAMES = {
    'ldlc.com': 'LDLC',
    'amazon.fr': 'Amazon.fr',
    'amazon.de': 'Amazon.de',
    'amazon.es': 'Amazon.es',
    'amazon.it': 'Amazon.it',
    'pccomponentes.fr': 'PcComponentes',
    'pccomponentes.com': 'PcComponentes',
    'materiel.net': 'Materiel.net',
    'rueducommerce.fr': 'Rue du Commerce',
    'cybertek.fr': 'Cybertek',
    'grosbill.com': 'Grosbill',
    '1fodiscount.com': '1FODiscount',
    'alternate.fr': 'Alternate',
    'alternate.de': 'Alternate',
    'caseking.de': 'Caseking',
    'reichelt.com': 'Reichelt',
    'reichelt.de': 'Reichelt',
    'infomaxparis.com': 'Infomax',
    'compumsa.eu': 'Compumsa',
    'topachat.com': 'TopAchat',
    'fnac.com': 'Fnac',
    'cdiscount.com': 'Cdiscount',
    'boulanger.com': 'Boulanger',
    'darty.com': 'Darty',
    'leclerc.fr': 'E.Leclerc',
    'carrefour.fr': 'Carrefour',
    'auchan.fr': 'Auchan',
    'ebay.fr': 'eBay.fr',
    'aliexpress.com': 'AliExpress'
};

function parseProductLink(raw) {
    let value = String(raw || '').trim();
    if (!value) return null;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) value = 'https://' + value;
    let url;
    try {
        url = new URL(value);
    } catch (e) {
        return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname || !url.hostname.includes('.')) return null;
    return url;
}

function safeHttpUrl(raw) {
    const url = parseProductLink(raw);
    return url ? url.href : '';
}

function safeImageUrl(raw) {
    const value = String(raw || '').trim();
    if (!value || value.length > 600) return '';
    try {
        const url = new URL(value);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
        return url.href;
    } catch (e) {
        return '';
    }
}

function storeNameFromUrl(url) {
    if (!url) return '';
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (LINK_STORE_NAMES[host]) return LINK_STORE_NAMES[host];
    for (const domain of Object.keys(LINK_STORE_NAMES)) {
        if (host.endsWith('.' + domain)) return LINK_STORE_NAMES[domain];
    }
    return host;
}

function canonicalUrlKey(rawUrl) {
    try {
        const url = new URL(rawUrl);
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        const rawPath = decodeURIComponent(url.pathname || '').toLowerCase();
        const asin = rawPath.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/);
        if (host.includes('amazon') && asin) return 'amazon:' + asin[1];
        const path = rawPath.replace(/\/+$/, '').replace(/\.(?:html?|php|aspx?)$/, '');
        return host + path;
    } catch (e) {
        return '';
    }
}

function refTokensFromUrl(rawUrl) {
    try {
        const url = new URL(rawUrl);
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        const path = decodeURIComponent(url.pathname || '').toLowerCase().replace(/\.(?:html?|php|aspx?)$/, '');
        const out = [];
        // Code court type HPIT-756
        (path.match(/[a-z]{2,5}-\d{2,}/g) || []).forEach(token => out.push(host + ':' + token));
        // Codes alphanumériques contenant au moins 3 chiffres (PB00696914, r25088940946, p179356, 1831263, 328170…)
        path.split(/[^a-z0-9]+/).forEach(token => {
            if (token.length >= 4 && (token.match(/\d/g) || []).length >= 3 && !/^\d{4}$/.test(token)) {
                out.push(host + ':' + token);
            }
        });
        return [...new Set(out)];
    } catch (e) {
        return [];
    }
}

function getLinkIndex() {
    if (state.linkIndex) return state.linkIndex;
    const exact = new Map();
    const refs = new Map();
    Object.entries(state.offers || {}).forEach(([productId, list]) => {
        if (!Array.isArray(list)) return;
        list.forEach(offer => {
            if (!offer || !offer.url) return;
            const key = canonicalUrlKey(offer.url);
            if (key && !exact.has(key)) exact.set(key, productId);
            refTokensFromUrl(offer.url).forEach(ref => {
                if (!refs.has(ref)) refs.set(ref, new Set());
                refs.get(ref).add(productId);
            });
        });
    });
    state.linkIndex = { exact, refs };
    return state.linkIndex;
}

function lookupProductByOfferUrl(rawUrl) {
    const index = getLinkIndex();
    const key = canonicalUrlKey(rawUrl);
    if (key && index.exact.has(key)) return index.exact.get(key);
    for (const ref of refTokensFromUrl(rawUrl)) {
        const set = index.refs.get(ref);
        if (set && set.size === 1) return [...set][0];
    }
    return null;
}

function linkTextTokens(text) {
    const raw = normalizeText(text)
        .replace(/(\d+)\s*(go|gb|to|tb)\b/g, '$1 $2')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    if (!raw) return [];
    const out = [];
    raw.split(/\s+/).forEach(token => {
        if (!token || LINK_STOPWORDS.has(token)) return;
        if (/^[a-z]+$/.test(token) && token.length < 2) return;
        out.push(token);
    });
    return out;
}

function linkTokenWeight(token) {
    return /\d/.test(token) ? 2.2 : 1;
}

function linkSlugTokens(rawUrl) {
    let path = '';
    try {
        path = decodeURIComponent(new URL(rawUrl).pathname || '');
    } catch (e) {
        path = '';
    }
    path = path.replace(/\.(html?|php|aspx?)$/i, '');
    // Prendre le segment qui ressemble le plus au nom du produit
    // (le dernier n'est pas toujours le bon : /nom-produit/a123.aspx).
    let bestTokens = [];
    path.split('/').filter(Boolean).forEach(chunk => {
        const cleaned = chunk.replace(/^(?:p\d{4,}|\d{4,})[-_]+/i, '').replace(/[-_]+/g, ' ');
        const tokens = linkTextTokens(cleaned);
        if (tokens.length > bestTokens.length) bestTokens = tokens;
    });
    return [...new Set(bestTokens)];
}

function matchProductsByLink(rawUrl) {
    const urlTokens = linkSlugTokens(rawUrl);
    if (!urlTokens.length) return [];
    const urlSet = new Set(urlTokens);
    let urlWeight = 0;
    urlTokens.forEach(token => { urlWeight += linkTokenWeight(token); });
    const results = [];
    state.products.forEach(product => {
        const tokens = [...new Set(linkTextTokens(product.name))];
        if (!tokens.length) return;
        let productWeight = 0;
        let matchedWeight = 0;
        let matchedCount = 0;
        tokens.forEach(token => {
            const weight = linkTokenWeight(token);
            productWeight += weight;
            if (urlSet.has(token)) {
                matchedWeight += weight;
                matchedCount++;
            }
        });
        if (!matchedCount) return;
        const score = (2 * matchedWeight) / (productWeight + urlWeight);
        if (score >= 0.45) results.push({ product, score, matched: matchedCount });
    });
    results.sort((a, b) => b.score - a.score || b.matched - a.matched || a.product.name.localeCompare(b.product.name, 'fr'));
    return results.slice(0, 5);
}

const LINK_CATEGORY_HINTS = [
    ['motherboard', /carte[-_ ]?mere|motherboard|\b(?:b650|b550|b760|b860|x670|x870|z790|z890|a620|a520|x570|b450)\b/],
    ['gpu', /carte[-_ ]?graphique|geforce|\bradeon\b|\brtx\b|\brx[-_ ]?\d{3,4}\b|\bgpu\b|\barc[-_ ]?a\d{3}\b/],
    ['cpu', /processeur|\bryzen\b|\bcore[-_ ]?i[3579]\b|\bultra[-_ ]?[579]\b|\bcpu\b|threadripper/],
    ['ram', /memoire|\bram\b|\bddr[345]\b|dimm|barrette/],
    ['storage', /\bssd\b|nvme|\bdisque\b|stockage/],
    ['psu', /alimentation|\bpsu\b|\b\d{3,4}\s?w\b|80[-_ ]?plus/],
    ['case', /boitier|\bcase\b/],
    ['cooling', /ventirad|watercooling|\baio\b|refroidissement|dissipateur|cooler/]
];

function guessCategoryFromLink(rawUrl) {
    let text = '';
    try {
        text = normalizeText(decodeURIComponent(new URL(rawUrl).pathname || ''));
    } catch (e) {
        text = normalizeText(String(rawUrl || ''));
    }
    text = text.replace(/\//g, ' ');
    for (const [category, regex] of LINK_CATEGORY_HINTS) {
        if (regex.test(text)) return category;
    }
    return '';
}

function manualNameFromLink(rawUrl) {
    let path = '';
    try {
        path = decodeURIComponent(new URL(rawUrl).pathname || '');
    } catch (e) {
        path = '';
    }
    path = path.replace(/\.(html?|php|aspx?)$/i, '');
    let best = '';
    let bestCount = 0;
    path.split('/').filter(Boolean).forEach(chunk => {
        const cleaned = chunk.replace(/^(?:p\d{4,}|\d{4,})[-_]+/i, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim();
        const count = linkTextTokens(cleaned).length;
        if (count > bestCount) {
            best = cleaned;
            bestCount = count;
        }
    });
    if (!best) {
        try { best = new URL(rawUrl).hostname.replace(/^www\./, ''); } catch (e) { best = ''; }
    }
    if (best.length > 90) best = best.slice(0, 87).trim() + '…';
    return best ? best.charAt(0).toUpperCase() + best.slice(1) : '';
}

function recognizeProductFromLink(raw) {
    const url = parseProductLink(raw);
    if (!url) return { error: 'Lien invalide. Colle une adresse complète, par exemple https://www.ldlc.com/fiche/PB00696914.html' };
    const href = url.href;
    const base = {
        url: href,
        store: storeNameFromUrl(url),
        guessCategory: guessCategoryFromLink(href),
        suggestedName: manualNameFromLink(href)
    };

    // 1. Lien direct d'une boutique suivie (offres du catalogue)
    const directId = lookupProductByOfferUrl(href);
    if (directId && state.productById.has(directId)) {
        return { ...base, kind: 'catalog', product: state.productById.get(directId), matches: [] };
    }

    // 2. Lien d'une autre boutique : comparaison du nom du produit dans l'adresse
    const matches = matchProductsByLink(href);
    if (matches.length) {
        const best = matches[0];
        const gap = matches.length > 1 ? best.score - matches[1].score : 1;
        if (best.score >= 0.80 && gap >= 0.06) {
            return { ...base, kind: 'catalog', product: best.product, matches };
        }
        return { ...base, kind: 'ambiguous', product: null, matches };
    }

    return { ...base, kind: 'none', product: null, matches: [] };
}

function linkImageAsin(rawUrl) {
    try {
        const url = new URL(rawUrl);
        if (!/(^|\.)amazon\./i.test(url.hostname)) return '';
        const path = decodeURIComponent(url.pathname || '');
        const match = path.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([a-z0-9]{10})(?:\/|$)/i);
        return match ? match[1].toUpperCase() : '';
    } catch (e) {
        return '';
    }
}

function directLinkImage(rawUrl) {
    const asin = linkImageAsin(rawUrl);
    return asin ? `https://images-na.ssl-images-amazon.com/images/P/${asin}.09._SX300_.jpg` : '';
}

async function fetchLinkImage(rawUrl) {
    const url = parseProductLink(rawUrl);
    if (!url) return '';
    try {
        const res = await fetch('/api/link-image?url=' + encodeURIComponent(url.href), { signal: AbortSignal.timeout(9000) });
        if (!res.ok) return '';
        const data = await res.json();
        return safeImageUrl(data && data.image);
    } catch (e) {
        return '';
    }
}

function linkVisualInnerHtml(ctx) {
    if (ctx.image) {
        return `<img class="link-match-thumb" src="${escapeHtml(ctx.image)}" alt="Visuel du produit" loading="lazy" decoding="async">`;
    }
    if (ctx.imageState === 'pending') return '<span class="link-manual-visual-text">Recherche du visuel…</span>';
    if (ctx.imageState === 'failed') return '<span class="link-manual-visual-text">Visuel indisponible pour ce lien</span>';
    return '';
}

function linkPriceText(product) {
    const best = getBestOffer(product.id);
    if (best) return `meilleure offre en stock : ${formatPrice(best.total)} (${best.merchant})`;
    if (Number(product.price) > 0) return `prix indicatif : ${formatPrice(product.price)}`;
    return 'prix à vérifier en boutique';
}

function linkManualFormHtml(ctx) {
    const options = ['<option value="">Choisir une catégorie…</option>'];
    CATEGORY_ORDER.forEach(category => {
        options.push(`<option value="${category}"${category === ctx.guessCategory ? ' selected' : ''}>${escapeHtml(CATEGORY_LABELS[category])}</option>`);
    });
    return `<div class="link-manual-head">
            <div class="link-manual-visual" data-link-visual>${linkVisualInnerHtml(ctx)}</div>
            <p class="link-manual-source">Lien : <a class="link-match-link" href="${escapeHtml(ctx.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(ctx.store || ctx.url)} ↗</a></p>
        </div>
        <form class="link-manual-form" id="link-manual-form">
            <label>Catégorie<select name="category" required>${options.join('')}</select></label>
            <label>Prix en € (facultatif, indicatif)<input type="number" name="price" min="0" step="0.01" inputmode="decimal" placeholder="Ex. 299"></label>
            <label class="link-manual-full">Nom du composant<input type="text" name="name" value="${escapeHtml(ctx.suggestedName || '')}" maxlength="140" required></label>
            <div class="link-manual-full"><button type="submit" class="btn btn-select link-manual-submit">Ajouter ce composant manuellement</button></div>
        </form>`;
}

function renderLinkResult(ctx) {
    const box = document.getElementById('link-add-result');
    if (!box) return;
    if (!ctx) {
        box.innerHTML = '';
        return;
    }
    if (ctx.error) {
        box.innerHTML = `<p class="link-add-msg error">${escapeHtml(ctx.error)}</p>`;
        return;
    }
    if (ctx.kind === 'catalog') {
        const p = ctx.product;
        box.innerHTML = `<div class="link-match-card">
            ${p.image ? `<img class="link-match-thumb" src="${escapeHtml(p.image)}" alt="" loading="lazy" decoding="async">` : ''}
            <div class="link-match-info">
                <span class="link-match-badge">Produit reconnu</span>
                <p class="link-match-name">${escapeHtml(p.name)}</p>
                <p class="link-match-meta">${escapeHtml(CATEGORY_LABELS[p.category] || 'Composant')} · ${escapeHtml(linkPriceText(p))}</p>
            </div>
            <div class="link-match-actions">
                <button type="button" class="btn btn-select" data-add-catalog="${escapeHtml(p.id)}">Ajouter à la configuration</button>
                <a class="link-match-link" href="${escapeHtml(ctx.url)}" target="_blank" rel="noopener noreferrer">Ouvrir le lien ↗</a>
            </div>
        </div>`;
        return;
    }
    if (ctx.kind === 'ambiguous') {
        const items = ctx.matches.map(match => {
            const p = match.product;
            const percent = Math.round(match.score * 100);
            return `<button type="button" class="link-suggest-item" data-add-catalog="${escapeHtml(p.id)}">
                ${p.image ? `<img src="${escapeHtml(p.image)}" alt="" loading="lazy" decoding="async">` : ''}
                <span><strong>${escapeHtml(p.name)}</strong><br><small>${escapeHtml(CATEGORY_LABELS[p.category] || 'Composant')} · ${escapeHtml(linkPriceText(p))} · correspondance ${percent} %</small></span>
            </button>`;
        }).join('');
        box.innerHTML = `<p class="link-add-msg">Plusieurs produits du catalogue correspondent à ce lien. Choisis le bon :</p>
            <div class="link-suggest-list">${items}</div>
            <p class="link-suggest-title">Ce n'est aucun de ces produits ? Ajoute-le à la main :</p>
            ${linkManualFormHtml(ctx)}`;
        return;
    }
    box.innerHTML = `<p class="link-add-msg">Produit non reconnu automatiquement. Vérifie le lien ou ajoute-le à la main :</p>
        ${linkManualFormHtml(ctx)}`;
}

function setupLinkAdd() {
    const panel = document.getElementById('link-add-panel');
    const toggle = document.getElementById('btn-add-link');
    if (!panel || !toggle) return;
    const closeBtn = document.getElementById('link-add-close');
    const form = document.getElementById('link-add-form');
    const input = document.getElementById('link-add-url');
    const resultBox = document.getElementById('link-add-result');
    let timer = null;
    let current = null;
    let imagePromise = null;
    const linkImageCache = new Map();

    const bindLinkVisual = (ctx) => {
        if (!resultBox || !ctx || ctx !== current) return;
        const holder = resultBox.querySelector('[data-link-visual]');
        const img = holder && holder.querySelector('img');
        if (!img) return;
        img.addEventListener('error', () => {
            if (current !== ctx) return;
            ctx.image = '';
            ctx.imageState = 'failed';
            holder.innerHTML = linkVisualInnerHtml(ctx);
        });
    };

    const updateLinkVisual = (ctx) => {
        if (!resultBox || ctx !== current) return;
        const holder = resultBox.querySelector('[data-link-visual]');
        if (!holder) return;
        holder.innerHTML = linkVisualInnerHtml(ctx);
        bindLinkVisual(ctx);
    };

    const startLinkVisual = (ctx) => {
        if (!ctx || ctx.error || (ctx.kind !== 'none' && ctx.kind !== 'ambiguous')) return;
        ctx.image = '';
        ctx.imagePromise = null;
        if (linkImageCache.has(ctx.url)) {
            const cached = linkImageCache.get(ctx.url);
            ctx.image = cached;
            ctx.imageState = cached ? 'done' : 'failed';
            return;
        }
        const immediate = directLinkImage(ctx.url);
        if (immediate) {
            ctx.image = immediate;
            ctx.imageState = 'done';
            return;
        }
        ctx.imageState = 'pending';
        const pending = fetchLinkImage(ctx.url).then(img => {
            linkImageCache.set(ctx.url, img);
            if (current === ctx) {
                ctx.image = img || '';
                ctx.imageState = img ? 'done' : 'failed';
                updateLinkVisual(ctx);
            }
            return img || '';
        });
        ctx.imagePromise = pending;
        imagePromise = pending;
    };

    const openPanel = (open) => {
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
            if (input && input.value.trim()) runRecognize(input.value);
            if (input) input.focus();
        } else {
            if (timer) clearTimeout(timer);
            current = null;
            imagePromise = null;
            if (resultBox) resultBox.innerHTML = '';
            if (input) input.value = '';
        }
    };

    const runRecognize = (raw) => {
        const value = String(raw || '').trim();
        if (!value) {
            current = null;
            imagePromise = null;
            if (resultBox) resultBox.innerHTML = '';
            return;
        }
        current = recognizeProductFromLink(value);
        startLinkVisual(current);
        renderLinkResult(current);
        bindLinkVisual(current);
    };

    toggle.addEventListener('click', () => openPanel(panel.hidden));
    if (closeBtn) closeBtn.addEventListener('click', () => openPanel(false));
    if (form) {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            runRecognize(input ? input.value : '');
        });
    }
    if (input) {
        input.addEventListener('input', () => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(() => {
                if (input.value.trim().length >= 6) runRecognize(input.value);
                else if (!input.value.trim() && resultBox) {
                    current = null;
                    resultBox.innerHTML = '';
                }
            }, 450);
        });
    }
    if (resultBox) {
        resultBox.addEventListener('click', (e) => {
            const addBtn = e.target.closest('[data-add-catalog]');
            if (!addBtn) return;
            const id = addBtn.getAttribute('data-add-catalog');
            if (!id || !state.loaded) return;
            const result = applyCatalogProductToBuild(id);
            if (!result) return;
            const label = CATEGORY_LABELS[result.product.category] || 'Composant';
            if (result.already) {
                resultBox.innerHTML = `<p class="link-add-msg">${escapeHtml(result.product.name)} est déjà dans la configuration (${escapeHtml(label)}).</p>`;
                return;
            }
            openPanel(false);
            if (result.row) result.row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
        resultBox.addEventListener('submit', async (e) => {
            const manualForm = e.target.closest('#link-manual-form');
            if (!manualForm) return;
            e.preventDefault();
            const ctx = current;
            if (!ctx || !state.loaded) return;
            if (manualForm.dataset.busy === '1') return;
            const data = new FormData(manualForm);
            const category = String(data.get('category') || '');
            const name = String(data.get('name') || '').trim();
            const priceRaw = String(data.get('price') || '').replace(',', '.').trim();
            const price = priceRaw ? Number(priceRaw) : 0;
            const msg = resultBox.querySelector('.link-add-msg');
            if (!CATEGORY_LABELS[category] || !name) {
                if (msg) msg.textContent = 'Choisis une catégorie et indique le nom du composant.';
                return;
            }
            if (priceRaw && (!Number.isFinite(price) || price < 0)) {
                if (msg) msg.textContent = 'Le prix doit être un nombre positif (ou reste vide).';
                return;
            }
            // Attendre le visuel s'il est en cours de recherche (au plus 2,5 s).
            if (ctx.imageState === 'pending' && ctx.imagePromise) {
                const submitBtn = manualForm.querySelector('.link-manual-submit');
                manualForm.dataset.busy = '1';
                if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Recherche du visuel…'; }
                await Promise.race([ctx.imagePromise, new Promise(resolve => setTimeout(resolve, 2500))]);
                delete manualForm.dataset.busy;
                if (panel.hidden || !manualForm.isConnected) return;
                if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Ajouter ce composant manuellement'; }
            }
            const result = applyManualItemToBuild({
                category,
                name,
                price: Number.isFinite(price) && price > 0 ? price : null,
                url: ctx.url || '',
                store: ctx.store || '',
                image: ctx.image || ''
            });
            if (!result) return;
            openPanel(false);
            if (result.row) result.row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !panel.hidden) openPanel(false);
    });
}
