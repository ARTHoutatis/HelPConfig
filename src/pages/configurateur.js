import { offerSellerIsDirect, offerHasDirectBuyLink, offerIsStale, formatOfferAge, sortOffers, pickBestOffer, optimizeBasketOffers } from './offer-logic.js';
import {
    CATEGORY_LABELS, CATEGORY_ORDER, BUDGET_USAGES, BUDGET_GAMES, BUDGET_RES_LABELS, BUDGET_SHIPPING_FALLBACK, BUDGET_LOW_END_STORAGE_RE,
    PSU_EFFICIENCY_RANK, WIFI_BOARD_RE, SILENT_CASE_RE, dimValue, cpuPowerProfile, psuEstimate, shortName, gpuChip,
    budgetOfferIsDirect, budgetUsableOffers, budgetOfferCost, budgetShippingFor, buildAssistantConfigs, alternativesFor, swapPart, ramSticks, storageSizes
} from './assistant-logic.js';
import { ssdLevel, psuCertification } from './pieces-verifiees.js';
import { creerVerificateur, piecesNonConfirmees, stockDirectDisponible } from './stock-direct.js';
import { caseDimensionWarning, gpuTooLong } from './compat-logic.js';
import { promoMatchesProduct, promoMatchesBasket, promoRequiresDirect } from './promo-logic.js';
import { fetchJson } from './fetch-retry.js';
import { lireDonnees, EN_LIGNE } from './source-donnees.js';
import { initPrixDirect, prixDirectSelection, prixDirectCarte, prixDirectVisibles, prixDirectActif } from './prix-direct.js';
import { construireVariantes, estLienAliexpress, lireLienAnnonce, FICHIER_VARIANTES, FICHIER_VARIANTES_API } from './variantes-logic.js';
import { initVariantes, ouvrirVariantes, variantesDisponibles } from './variantes-aliexpress.js';
import { creerPcMonte } from './pc-monte.js';
import { animations } from './mouvement.js';

let montrerPc = null;

/**
 * HelPConfig - Configurateur PC
 * Les composants, prix et liens marchands viennent de public/data/components.json.
 * Le fichier est relu automatiquement (toutes les 5 min et au retour sur l'onglet) :
 * si scripts/update-prices.mjs a actualisé les prix, l'affichage se met à jour sans recharger la page.
 */

const MULTI_CATEGORIES = ['ram', 'storage'];

const state = {
    products: [],
    productById: new Map(),
    variantes: { annonces: [] }, // annonces AliExpress saisies à la main
    retailers: [],
    offers: {},
    offersUpdatedAt: null,
    history: {},
    historyLoaded: false,
    historyLoading: false,
    historyUpdatedAt: null,
    promos: [],
    promoUpdatedAt: null,
    updatedAt: null,
    healthStamp: null,
    pricesSignature: '',
    loaded: false,
    loadError: false,
    linkIndex: null,
    budgetBuilds: [],
    budgetIndex: 0,
    budgetSwap: '',
    discordUsage: 'gaming-1440',
    analyzerTab: 'perf',
    perfRes: '1440p',
    modal: { category: null, row: null, search: '', filterCompatible: true, filters: {}, sort: 'price-asc', includeThirdParty: false, limit: 40, opened: new Set() },
    health: null,
    watchlist: [],
    budgetMode: 'auto',
    guide: null, // choix guidé : pièces déjà passées, ou null
    ownPrices: {},
    basketOverrides: {},
    basketProposal: []
};

// Les prix sont actualisés en continu par le script de relevé : on recharge les données toutes les 30 s
const REFRESH_INTERVAL_MS = EN_LIGNE ? 15 * 60 * 1000 : 30000; // en ligne, un relevé toutes les 6 h : inutile de demander plus souvent
const BUILD_STORAGE_KEY = 'helpconfig_build_v1';
const WATCHLIST_STORAGE_KEY = 'helpconfig_watchlist_v1';
const WATCHLIST_MAX = 30;

// Garde le focus dans une fenêtre tant qu'elle est ouverte.
function garderFocus(e, fenetre) {
    const focusables = [...fenetre.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])')]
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
}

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
    loadOwnPrices();
    setupLinkAdd();
    setupParcours(modal);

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
            const clearPieceBtn = e.target.closest('[data-clear-piece]');
            if (clearPieceBtn) {
                const row = clearPieceBtn.closest('.component-row');
                if (!row) return;
                const category = row.dataset.category;
                if (row.classList.contains('extra-slot')) row.remove();
                else clearRowSelection(row);
                renumberExtras(category);
                updateUI();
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
                return;
            }
            // Ligne encore vide : toute la ligne ouvre le choix, pas seulement le bouton.
            const emptyRow = e.target.closest('.component-row[data-category]:not(.has-selection)');
            if (emptyRow && !e.target.closest('a, button, input, select, label')) openModal(modal, emptyRow.dataset.category, emptyRow);
        });
    }

    const optionsBtn = document.getElementById('modal-options-toggle');
    if (optionsBtn) optionsBtn.addEventListener('click', () => setModalOptions(optionsBtn.getAttribute('aria-expanded') !== 'true'));
    setupConfigBar();

    if (productList) {
        // La liste est redessinée quand un prix change : on garde ouverts les détails déjà ouverts.
        productList.addEventListener('toggle', function (e) {
            const id = e.target.dataset ? e.target.dataset.offers : '';
            if (!id) return;
            if (e.target.open) {
                state.modal.opened.add(id);
                const produit = state.productById.get(id);
                if (produit && e.target.children.length < 2) e.target.insertAdjacentHTML('beforeend', detailsCarte(produit));
            } else state.modal.opened.delete(id);
        }, true);
        productList.addEventListener('click', function (e) {
            const watchBtn = e.target.closest('[data-watch]');
            if (watchBtn) {
                const id = watchBtn.getAttribute('data-watch');
                const before = isWatched(id);
                const now = toggleWatch(id);
                if (before !== now) syncWatchButtons(id, now);
                return;
            }
            if (e.target.closest('[data-more-products]')) {
                const from = state.modal.limit;
                state.modal.limit += 40;
                renderModalList();
                const next = productList.querySelectorAll('.product-card')[from];
                if (next) next.querySelector('.product-pick:not([disabled]), summary')?.focus({ preventScroll: true });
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
            const guide = state.guide;
            closeModal(modal);
            updateUI();
            if (guide) pieceSuivante(modal, guide);
        });
    }

    if (searchInput) {
        searchInput.addEventListener('input', function () {
            state.modal.search = searchInput.value;
            state.modal.limit = 40;
            renderModalList();
        });
    }

    if (filterInput) {
        filterInput.addEventListener('change', function () {
            state.modal.filterCompatible = filterInput.checked;
            state.modal.limit = 40;
            renderModalList();
        });
    }

    if (thirdPartyInput) {
        thirdPartyInput.checked = !!state.modal.includeThirdParty;
        thirdPartyInput.addEventListener('change', function () {
            state.modal.includeThirdParty = thirdPartyInput.checked;
            state.modal.limit = 40;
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
            state.modal.limit = 40;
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
            state.modal.limit = 40;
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
        garderFocus(e, modal);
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
            if (!confirm('Effacer toutes les pièces choisies et recommencer ?')) return;
            document.querySelectorAll('.component-row[data-category]').forEach(row => {
                clearRowSelection(row);
            });
            ['ram', 'storage'].forEach(category => {
                const slots = document.getElementById(category + '-slots');
                if (slots) slots.innerHTML = '';
            });
            state.basketOverrides = {};
            state.basketProposal = [];
            const placee = document.getElementById('cfg-applied');
            if (placee) placee.hidden = true;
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
            const modeBtn = e.target.closest('.budget-mode');
            if (modeBtn) {
                setBudgetMode(modeBtn.dataset.budgetMode);
                return;
            }
            if (e.target.closest('#budget-mine-goto')) {
                setBudgetPanel(false);
                const list = document.querySelector('.component-list');
                if (list) list.scrollIntoView({ behavior: 'smooth', block: 'start' });
                return;
            }
            const applyAlt = e.target.closest('[data-mine-apply]');
            if (applyAlt) {
                applyMineAlternative(applyAlt);
                return;
            }
            const preset = e.target.closest('[data-budget-preset]');
            if (preset) {
                const amount = document.getElementById('budget-amount');
                if (amount) amount.value = preset.dataset.budgetPreset;
                montrerErreur('');
                syncBudgetForm();
                saveBudgetPrefs();
                return;
            }
            if (e.target.closest('#budget-back')) {
                montrerErreur('');
                setBudgetView('result');
                focusResultat();
                return;
            }
            if (e.target.closest('#budget-skip')) {
                // On arrête d'attendre : la config s'affiche, avec les pièces au stock non confirmé.
                if (stockRecherche) stockRecherche.abort();
                return;
            }
            const chip = e.target.closest('.budget-chip');
            if (!chip) return;
            const pressed = chip.getAttribute('aria-pressed') === 'true';
            chip.setAttribute('aria-pressed', pressed ? 'false' : 'true');
            syncBudgetForm();
            saveBudgetPrefs();
        });
        budgetAssistant.addEventListener('input', function (e) {
            const amount = document.getElementById('budget-amount');
            if (e.target && e.target.id === 'budget-range' && amount) amount.value = e.target.value;
            if (e.target && (e.target.id === 'budget-amount' || e.target.id === 'budget-range')) {
                montrerErreur('');
                syncBudgetForm();
            }
        });
        budgetAssistant.addEventListener('change', function (e) {
            if (e.target && e.target.dataset && e.target.dataset.minePrice) { setOwnPrice(e.target); return; }
            if (e.target && e.target.name === 'budget-game') accorderJeux(e.target);
            syncBudgetForm();
            saveBudgetPrefs();
        });
    }
    const budgetClose = document.getElementById('budget-close');
    if (budgetClose) budgetClose.addEventListener('click', function () { setBudgetPanel(false); });
    const budgetMineRun = document.getElementById('budget-mine-run');
    if (budgetMineRun) budgetMineRun.addEventListener('click', function () { analyzeOwnBuild(); });
    document.querySelectorAll('[data-ouvre-assistant]').forEach(btn => btn.addEventListener('click', function () {
        const panel = document.getElementById('budget-assistant');
        // La bulle ouvre et ferme. Les autres boutons ouvrent toujours.
        const bulle = btn.dataset.ouvreAssistant === 'bulle';
        const ouvrir = !bulle || !!(panel && panel.hidden);
        setBudgetPanel(ouvrir, btn);
        if (ouvrir) setBudgetMode(bulle ? state.budgetMode : btn.dataset.ouvreAssistant);
    }));
    document.addEventListener('keydown', function (e) {
        const panel = document.getElementById('budget-assistant');
        if (e.key === 'Escape' && panel && !panel.hidden) setBudgetPanel(false);
    });
    document.addEventListener('click', function (e) {
        const panel = document.getElementById('budget-assistant');
        if (!panel || panel.hidden) return;
        if (e.target.closest('#component-modal')) return;
        if (e.target.closest('[data-ouvre-assistant]')) return;
        // Un clic peut redessiner le panneau : on regarde le chemin du clic, pas la page.
        if (!e.composedPath().includes(panel)) setBudgetPanel(false);
    });
    restoreBudgetPrefs();
    const budgetResult = document.getElementById('budget-result');
    if (budgetResult) {
        budgetResult.addEventListener('click', handleBudgetResultClick);
        budgetResult.addEventListener('keydown', handleBudgetResultKey);
    }
    const budgetApply = document.getElementById('budget-apply');
    if (budgetApply) budgetApply.addEventListener('click', applyBudgetBuild);
    const applied = document.getElementById('cfg-applied');
    if (applied) applied.addEventListener('click', handleAppliedClick);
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
    const componentsPromise = lireDonnees('components');
    // Un fichier secondaire indisponible ne doit pas effacer les données déjà affichées :
    // on transmet null et applyData conserve les dernières valeurs valides.
    const offersPromise = lireDonnees('offers').catch(() => null);
    // L'historique des prix (fichier lourd) n'est pas attendu pour le premier affichage :
    // il est chargé juste après (scheduleHistoryLoad), puis avec les mises à jour.
    const historyPromise = state.loaded ? lireDonnees('price-history').catch(() => null) : Promise.resolve(null);
    const promosPromise = fetchJson('/data/promo-codes.json').catch(() => null);
    const variantesPromise = Promise.all([FICHIER_VARIANTES, FICHIER_VARIANTES_API].map(f => fetchJson('/data/' + f).catch(() => null)));

    return Promise.all([componentsPromise, offersPromise, historyPromise, promosPromise, variantesPromise])
        .then(([data, offersData, historyData, promosData, [variantesData, variantesApi]]) => {
            if (!data || !Array.isArray(data.components)) throw new Error('Données composants invalides');
            const initial = !state.loaded;
            const changed = applyData(data, offersData, historyData, promosData, variantesData, variantesApi);
            if (initial) {
                state.loaded = true;
                demanderApercu();
                restoreFromUrl();
            }
            if (initial || changed) {
                updateUI();
                if (!initial && modal && modal.classList.contains('active')) {
                    renderModalList();
                }
            }
            if (initial) {
                scheduleHistoryLoad(modal);
                branchementPrixDirect(modal);
                branchementVariantes(modal);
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

function applyData(data, offersData, historyData, promosData, variantesData, variantesApi) {
    if (variantesData && Array.isArray(variantesData.annonces)) state.variantes = variantesData;
    // Chaque variante AliExpress saisie à la main devient une pièce à part, à côté du catalogue.
    const variantes = construireVariantes(state.variantes);
    // Annonces lues par l'API AliExpress. Une annonce déjà saisie à la main (même lien) garde la version de la personne.
    if (variantesApi && Array.isArray(variantesApi.annonces)) state.variantesApi = variantesApi;
    const liensMain = new Set(state.variantes.annonces.map(a => a.url).filter(Boolean));
    const parApi = construireVariantes({ annonces: ((state.variantesApi || {}).annonces || []).filter(a => a && !liensMain.has(a.url)) }, { auto: true });
    const products = (Array.isArray(data.components) ? data.components : []).concat(variantes.products, parApi.products);
    const freshOffers = !!(offersData && offersData.offers && typeof offersData.offers === 'object');
    const offers = { ...(freshOffers ? offersData.offers : (state.loaded ? state.offers : {})), ...variantes.offers, ...parApi.offers };
    const offersUpdatedAt = freshOffers ? (offersData.updatedAt || null) : (state.loaded ? state.offersUpdatedAt : null);
    const freshHistory = !!(historyData && historyData.products && typeof historyData.products === 'object');
    const history = freshHistory ? historyData.products : (state.loaded ? state.history : {});
    const historyUpdatedAt = freshHistory ? (historyData.updatedAt || '') : (state.historyUpdatedAt || '');
    const freshPromos = !!(promosData && Array.isArray(promosData.codes));
    const promos = freshPromos ? promosData.codes : (state.loaded ? state.promos : []);
    // Empreinte des prix : dit si un nouveau relevé a changé quelque chose. Longue à calculer,
    // elle attend un moment calme au premier affichage.
    const empreinte = () => products.map(p => `${p.id}:${p.price}:${p.priceUpdatedAt || ''}`).join('|')
        + '|' + (data.updatedAt || '')
        + '|' + JSON.stringify(offers)
        + '|' + (offersUpdatedAt || '')
        + '|' + historyUpdatedAt
        + '|' + JSON.stringify(promos);
    let changed = true;
    if (state.loaded) {
        const nouvelle = empreinte();
        changed = nouvelle !== state.pricesSignature;
        state.pricesSignature = nouvelle;
    } else {
        const noter = () => { if (!state.pricesSignature) state.pricesSignature = empreinte(); };
        setTimeout(() => { if (typeof requestIdleCallback === 'function') requestIdleCallback(noter); else noter(); }, 3000);
    }

    state.products = products;
    state.retailers = Array.isArray(data.retailers) ? data.retailers : [];
    state.offers = offers;
    state.offersUpdatedAt = offersUpdatedAt;
    state.history = history;
    state.historyUpdatedAt = historyUpdatedAt || null;
    state.promos = promos;
    state.promoUpdatedAt = freshPromos ? (promosData.updatedAt || null) : (state.loaded ? state.promoUpdatedAt : null);
    state.updatedAt = data.updatedAt || null;
    state.productById = new Map(products.map(p => [p.id, p]));
    state.linkIndex = null;
    state.loadError = false;
    return changed;
}

// Une offre relue remplace l'ancienne en mémoire.
function appliquerOffreLue(id, offre) {
    const liste = state.offers[id];
    const i = Array.isArray(liste) ? liste.findIndex(o => o && o.merchant === offre.merchant && o.url === offre.url) : -1;
    if (i >= 0) liste[i] = offre;
    oublierOffres();
}

// Prix en direct : une offre relue remplace l'ancienne tout de suite, sans recharger les fichiers.
function branchementPrixDirect(modal) {
    initPrixDirect({
        echapper: escapeHtml,
        idsChoisis: () => [...new Set(Object.values(getSelectionFromRows()).flat().filter(p => p && !p.manual && !p.annonce).map(p => p.id))],
        // Une variante AliExpress est saisie à la main : aucune boutique à relire.
        offresBrutes: id => (Array.isArray(state.offers[id]) ? state.offers[id].filter(o => o && !o.aLaMain) : []),
        appliquer: appliquerOffreLue,
        recharger: () => loadData(modal),
        redessiner: ids => {
            // Tout redessiner seulement si une pièce de la config ou suivie a changé.
            const suivies = new Set(state.watchlist.map(w => w.id));
            const choisies = new Set(Object.values(getSelectionFromRows()).flat().map(p => p.id));
            const saisie = document.activeElement && document.activeElement.closest('#watchlist-box');
            if (!ids.length || (!saisie && ids.some(id => suivies.has(id) || choisies.has(id)))) updateUI();
            else updateFreshnessBanner();
            if (modal && modal.classList.contains('active')) redessinerCartes(ids);
        }
    });
}

// Remplace seulement les cartes dont le prix vient d'être lu : la liste ne bouge pas sous la souris.
function redessinerCartes(ids) {
    const liste = document.getElementById('product-list');
    const { category, row } = state.modal;
    if (!liste || !category || !row) return;
    const visees = new Set(ids);
    liste.querySelectorAll('.product-card').forEach(carte => {
        const bouton = carte.querySelector('[data-pick]');
        const produit = bouton && visees.has(bouton.dataset.pick) ? state.productById.get(bouton.dataset.pick) : null;
        if (!produit) return;
        // Le bouton choisi au clavier garde sa place après le remplacement.
        const actif = carte.contains(document.activeElement) ? document.activeElement : null;
        const repere = actif && ['data-pick', 'data-watch', 'data-prix-direct', 'data-prix-saisi'].find(nom => actif.hasAttribute(nom));
        const modele = document.createElement('template');
        modele.innerHTML = renderCard(produit, candidateErrors(category, produit, row), row).trim();
        const neuve = modele.content.firstElementChild;
        carte.replaceWith(neuve);
        if (actif) (repere ? neuve.querySelector(`[${repere}]`) : neuve.querySelector('summary'))?.focus({ preventScroll: true });
    });
    prixDirectVisibles();
}

// Panneau « Variantes AliExpress » (serveur privé seulement) et boutons qui l'ouvrent.
function branchementVariantes(modal) {
    initVariantes({
        echapper: escapeHtml,
        prix: formatPrice,
        annonces: () => state.variantes.annonces,
        recharger: () => loadData(modal),
        redessiner: () => { if (modal && modal.classList.contains('active')) renderModalList(); }
    });
    document.addEventListener('click', e => {
        const btn = e.target.closest('[data-variantes-ouvrir]');
        if (!btn) return;
        if (modal && modal.classList.contains('active')) closeModal(modal);
        const panneauLien = document.getElementById('link-add-panel');
        if (panneauLien && !panneauLien.hidden) document.getElementById('link-add-close').click();
        ouvrirVariantes({ id: btn.getAttribute('data-variantes-ouvrir'), url: btn.getAttribute('data-variantes-url') || '' });
    });
}

function scheduleHistoryLoad(modal) {
    if (state.historyLoaded || state.historyLoading) return;
    state.historyLoading = true;
    const run = () => {
        lireDonnees('price-history', { attempts: 2 })
            .catch(() => null)
            .then(historyData => {
                state.historyLoading = false;
                if (!historyData || !historyData.products || typeof historyData.products !== 'object') return;
                state.historyLoaded = true;
                state.history = historyData.products;
                state.historyUpdatedAt = historyData.updatedAt || null;
                if (modal && modal.classList.contains('active')) renderModalList();
                updateUI();
            });
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 2500 });
    else setTimeout(run, 600);
}

function startAutoRefresh(modal) {
    let refreshing = false;
    let derniere = Date.now();
    const refresh = () => {
        if (document.hidden || refreshing) return;
        if (EN_LIGNE && Date.now() - derniere < REFRESH_INTERVAL_MS - 1000) return;
        derniere = Date.now();
        refreshing = true;
        // Petit fichier d'état (2 Ko) : on ne relit les gros fichiers de données que
        // lorsque le relevé a tourné depuis le dernier chargement.
        lireDonnees('health')
            .then(health => {
                const stamp = health && health.updatedAt ? health.updatedAt : null;
                if (health && typeof health === 'object') { state.health = health; renderMerchantHealth(); }
                if (stamp && stamp === state.healthStamp) return null;
                if (stamp) state.healthStamp = stamp;
                return loadData(modal);
            })
            .catch(() => loadData(modal))
            .finally(() => { refreshing = false; });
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
    state.modal.limit = 40;
    state.modal.opened.clear();
    setModalOptions(false);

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
    const conseil = document.getElementById('modal-conseil');
    if (conseil) conseil.textContent = CONSEILS[category] || '';
    montrerGuide();
    renderModalFilters(category);

    renderModalList();
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
    const body = modal.querySelector('.modal-body');
    if (body) body.scrollTop = 0;
    // Sur écran tactile, pas de curseur automatique : le clavier cacherait la liste.
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const target = touch ? modal.querySelector('.modal-content') : searchInput;
    if (target) setTimeout(() => target.focus({ preventScroll: true }), 60);
}

// Sur mobile, les filtres et le tri sont repliés derrière un bouton.
function setModalOptions(open) {
    const btn = document.getElementById('modal-options-toggle');
    const box = document.getElementById('modal-options');
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (box) box.classList.toggle('open', open);
}

// Barre du total : visible quand des pièces sont choisies et que le récapitulatif est hors de l'écran.
function setupConfigBar() {
    const bar = document.getElementById('config-bar');
    const recap = document.getElementById('config-recap');
    if (!bar || !recap) return;
    bar.addEventListener('click', function (e) {
        e.preventDefault();
        recap.scrollIntoView({ behavior: animations() ? 'smooth' : 'auto', block: 'start' });
        recap.focus({ preventScroll: true });
    });
    if (!('IntersectionObserver' in window)) return;
    new IntersectionObserver(entries => {
        bar.classList.toggle('recap-visible', entries[entries.length - 1].isIntersecting);
    }).observe(recap);
}

function updateConfigBar(filled, total, selection) {
    const bar = document.getElementById('config-bar');
    if (!bar) return;
    bar.hidden = filled === 0;
    const problems = filled ? computeErrors(selection).length : 0;
    bar.classList.toggle('has-problem', problems > 0);
    document.getElementById('config-bar-count').textContent = problems
        ? `${problems} problème${problems > 1 ? 's' : ''} à régler`
        : `${filled}/${CATEGORY_ORDER.length} pièces`;
    document.getElementById('config-bar-total').textContent = formatPrice(total);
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
    state.guide = null;
    modal.classList.remove('active');
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function' && document.contains(lastFocus)) {
        lastFocus.focus({ preventScroll: true });
    }
}

function chipsetOf(name) {
    const text = String(name || '');
    const m = text.match(/\b([ABHXZ]\d{3})(E)?\b/i) || text.match(/\b(TRX\d{2}|WRX\d{2})\b/i);
    return m ? (m[1] + (m[2] ? 'E' : '')).toUpperCase() : '';
}

function modalFilterDefs(category) {
    const defs = [];
    if (category === 'cpu') {
        defs.push({ key: 'cpu-brand', label: 'Marque', get: p => (/ryzen|amd/i.test(p.name) ? 'AMD' : (/intel|core|ultra/i.test(p.name) ? 'Intel' : '')) });
        defs.push({ key: 'socket', label: 'Socket', get: p => p.socket || '' });
        defs.push({ key: 'cpu-ram', label: 'Mémoire', get: p => (Array.isArray(p.ramTypes) ? p.ramTypes.join(' / ') : '') });
    } else if (category === 'gpu') {
        defs.push({ key: 'gpu-brand', label: 'Marque', get: p => (/geforce|rtx|gtx/i.test(p.name) ? 'NVIDIA' : (/radeon|\brx\b/i.test(p.name) ? 'AMD' : (/\barc\b/i.test(p.name) ? 'Intel' : ''))) });
        defs.push({ key: 'gpu-vram', label: 'Mémoire vidéo', numeric: true, format: v => `${v} Go`, get: p => { if (Number(p.vramGo) > 0) return String(p.vramGo); const m = String(p.name).match(/(\d+)\s*Go\b/); return m ? m[1] : ''; } });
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
        defs.push({ key: 'ram-modules', label: 'Barrettes', numeric: true, format: v => (Number(v) ? `${v} barrette${Number(v) > 1 ? 's' : ''}` : 'Non précisé'), get: p => String(p.modules || 0) });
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
    // Une pièce sans prix connu va toujours à la fin : elle n'est pas « la moins chère ».
    if (mode !== 'name-asc' && mode !== 'perf-desc' && !pa !== !pb) return pa ? -1 : 1;
    // Tri par prix : les pièces en rupture ou sans prix passent à la fin.
    if (mode === 'price-asc' || mode === 'price-desc') {
        // Les prix de plus de 24 h passent après les prix récents.
        const last = (p, price) => {
            const best = getBestOffer(p.id);
            if (!(price > 0) || (!best && getOffers(p.id).length > 0)) return 2;
            return best && best.stale ? 1 : 0;
        };
        const order = last(a, pa) - last(b, pb);
        if (order) return order;
    }
    if (mode === 'price-desc') return pb - pa || ordreNoms(a.name, b.name);
    if (mode === 'perf-desc') return (Number(b.perfScore) || 0) - (Number(a.perfScore) || 0) || pa - pb;
    if (mode === 'name-asc') return ordreNoms(a.name, b.name);
    return pa - pb || ordreNoms(a.name, b.name);
}

// Découpe une recherche en jetons normalisés : unités (Go/GB, To/TB), modèles collés (rtx5060) et accents.
function searchTokens(query) {
    const raw = normalizeText(query)
        .replace(/×/g, 'x')
        .replace(/(\d+)\s*(go|gb|to|tb)\b/g, '$1 $2')
        .replace(/(\d+)(go|gb|to|tb)\b/g, '$1 $2')
        .replace(/\b(rtx|gtx|rx|arc|ddr|pcie|wifi)(\d[0-9a-z]*)\b/g, '$1 $2')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    if (!raw) return [];
    const out = [];
    raw.split(/\s+/).forEach(token => {
        if (!token) return;
        if (token === 'gb' || token === 'g') token = 'go';
        else if (token === 'tb' || token === 't') token = 'to';
        if (token === 'mhz' || token === 'mt' || token === 's') return;
        if (!out.includes(token)) out.push(token);
    });
    return out;
}

function searchHaystack(product) {
    return normalizeText([product.name, specsText(product), CATEGORY_LABELS[product.category] || '', product.category || '', product.annonce ? 'aliexpress' : ''].join(' '))
        .replace(/×/g, 'x')
        .replace(/(\d+)\s*(go|gb|to|tb)\b/g, '$1 $2')
        .replace(/(\d+)(go|gb|to|tb)\b/g, '$1 $2')
        .replace(/\b(rtx|gtx|rx|arc|ddr|pcie|wifi)(\d[0-9a-z]*)\b/g, '$1 $2')
        .replace(/[^a-z0-9]+/g, ' ');
}

// Tous les jetons de la recherche doivent être présents (dans n'importe quel ordre).
// Retourne -1 si le produit ne correspond pas, sinon un score de pertinence.
function productSearchScore(product, tokens) {
    if (!tokens.length) return 0;
    const hay = searchHaystack(product);
    const hayTokens = hay.split(/\s+/).filter(Boolean);
    let score = 0;
    for (const token of tokens) {
        const found = hayTokens.some(hayToken => hayToken === token || hayToken.startsWith(token));
        if (!found) return -1;
        score += hayTokens.includes(token) ? (/^\d/.test(token) ? 3 : 2) : 1;
    }
    const phrase = tokens.join(' ');
    if (hay.includes(phrase)) score += 4;
    return score;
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
    const qRaw = normalizeText(state.modal.search);
    const qTokens = searchTokens(state.modal.search);
    const sortMode = state.modal.sort || 'price-asc';
    const evaluated = state.products
        .filter(p => p.category === category)
        .map(p => ({ p, errs: candidateErrors(category, p, row), searchScore: qTokens.length ? productSearchScore(p, qTokens) : 0 }))
        .sort((a, b) => (a.errs.length ? 1 : 0) - (b.errs.length ? 1 : 0)
            || (qTokens.length ? b.searchScore - a.searchScore : 0)
            || compareModalProducts(a.p, b.p, sortMode));

    let hidden = 0;
    let hiddenByFilter = 0;
    let shown = 0;
    const cards = [];
    const RENDER_CAP = state.modal.limit;
    const triPrix = sortMode === 'price-asc' || sortMode === 'price-desc';
    let anciens = false; // la note « plus de 24 h » est déjà écrite
    let rendues = 0;

    // RAM portable (SODIMM) : montrée sur demande (filtre Format ou recherche), même si elle est incompatible avec un PC fixe.
    const sodimmAsked = category === 'ram' && (String(filters['ram-format'] || '').toUpperCase().includes('SODIMM') || qRaw.includes('sodimm'));

    evaluated.forEach(({ p, errs, searchScore }) => {
        const incompatible = errs.length > 0;
        if (incompatible && state.modal.filterCompatible && !sodimmAsked) {
            hidden++;
            return;
        }
        if (qTokens.length && searchScore < 0) return;
        if (activeDefs.some(def => !modalProductMatchesFilter(def, p, filters[def.key]))) {
            hiddenByFilter++;
            return;
        }
        if (rendues < RENDER_CAP) {
            const best = triPrix && !qTokens.length && !anciens ? getBestOffer(p.id) : null;
            if (best && best.stale) {
                anciens = true;
                cards.push('<p class="modal-result-note">Prix de plus de 24 h : pas encore relus, ou boutique qui refuse la lecture automatique. À vérifier chez le marchand.</p>');
            }
            cards.push(renderCard(p, errs, row));
            rendues++;
        }
        shown++;
    });

    let html = '';
    if (hidden > 0) {
        html += `<p class="product-hidden-note">${hidden} composant${hidden > 1 ? 's' : ''} incompatible${hidden > 1 ? 's' : ''} masqué${hidden > 1 ? 's' : ''}.</p>`;
    }
    if (shown > 0 && (activeDefs.length > 0 || hiddenByFilter > 0 || qTokens.length)) {
        html += `<p class="modal-result-note">${shown} composant${shown > 1 ? 's' : ''} affiché${shown > 1 ? 's' : ''}${activeDefs.length ? ` · ${activeDefs.length} filtre${activeDefs.length > 1 ? 's' : ''} actif${activeDefs.length > 1 ? 's' : ''}` : ''}${hiddenByFilter ? ` · ${hiddenByFilter} masqué${hiddenByFilter > 1 ? 's' : ''} par les filtres` : ''}</p>`;
    }
    if (shown > rendues) {
        html += `<p class="modal-result-note">${rendues} premiers résultats sur ${shown}. Utilise la recherche ou les filtres pour aller plus vite.</p>`;
    }
    if (shown === 0) {
        html += `<p class="product-empty">Aucun composant ne correspond${qTokens.length ? ' à ta recherche' : ''}${activeDefs.length ? ' avec ces filtres' : ''}${hidden > 0 ? ' (les composants incompatibles sont masqués)' : ''}.</p>`;
    } else {
        html += cards.join('');
        if (shown > rendues) html += `<button type="button" class="btn btn-secondary btn-more-products" data-more-products>Afficher plus de résultats (${shown - rendues} restants)</button>`;
    }
    listEl.innerHTML = html;
    prixDirectVisibles();
}

// Libellé de la variante AliExpress (capacité, fréquence, kit) stocké sur l'offre
function offerVariantNote(o) {
    return o && (o.variant || o.variantLabel) ? String(o.variant || o.variantLabel).trim() : '';
}

// Capacité lisible déduite du libellé de variante (ex. « D4 3200 8GBx2 1.35V » → « 16 Go (2×8) »)
function variantCapacityLabel(o) {
    const v = offerVariantNote(o);
    if (!v) return '';
    const kit = v.match(/(\d{1,2})\s*(?:GB|Go|G)\s*[x×*]\s*(\d)\b/i);
    if (kit) { const per = Number(kit[1]), n = Number(kit[2]); if (per > 0 && n > 0) return `${n * per} Go (${n}×${per})`; }
    const kit2 = v.match(/(\d)\s*[x×*]\s*(\d{1,2})\s*(?:GB|Go|G)\b/i);
    if (kit2) { const n = Number(kit2[1]), per = Number(kit2[2]); if (per > 0 && n > 0) return `${n * per} Go (${n}×${per})`; }
    const tb = v.match(/(\d{1,2})\s*(?:TB|To|T)\b/i);
    if (tb) return `${tb[1]} To`;
    const gb = v.match(/(\d{1,3})\s*(?:GB|Go|G)\b/i);
    if (gb) return `${gb[1]} Go`;
    return '';
}

// Carte d'une variante AliExpress : les autres variantes de la même annonce, et ce que le prix ne compte pas.
function variantesHtml(p, row) {
    if (!p.annonce) return '';
    const soeurs = state.products.filter(x => x.annonce && x.annonce.id === p.annonce.id && x.id !== p.id);
    const choix = soeurs.map(x => {
        const prix = effectivePrice(x);
        const bloque = row.dataset.productId === x.id || candidateErrors(x.category, x, row).length > 0;
        return `<button type="button" class="variante-choix" data-pick="${escapeHtml(x.id)}"${bloque ? ' disabled' : ''}>${escapeHtml(x.annonce.libelle)} · ${prix ? escapeHtml(formatPrice(prix)) : 'prix pas vu'}</button>`;
    }).join('');
    const vu = p.annonce.prixLe ? `${p.annonce.auto ? 'Prix donné par AliExpress' : 'Prix noté à la main'} le ${escapeHtml(formatDateTime(p.annonce.prixLe))}.${p.annonce.auto ? ' Stock à vérifier sur la page.' : ''}` : 'Le prix de cette variante n\'a pas encore été vu.';
    const modifier = variantesDisponibles() && !p.annonce.auto
        ? `<button type="button" class="link-match-link" data-variantes-ouvrir="${escapeHtml(p.annonce.id)}">${p.annonce.prixLe && p.annonce.url ? 'Mettre à jour cette annonce' : 'Compléter cette annonce'}</button>` : '';
    return `<div class="variantes-soeurs">
            ${choix ? `<span>Autres variantes de cette annonce AliExpress :</span>${choix}` : ''}
            <p class="variantes-note">${vu} Il peut changer avec les promos et les coupons. Droits de douane calculés au paiement, non comptés ici.${p.annonce.url ? '' : ' Lien de l\'annonce pas encore ajouté.'} ${modifier}</p>
        </div>`;
}

// Offres montrées sur une carte, selon la case « Inclure les vendeurs tiers ».
function offresAffichees(id) {
    const bestOffer = getBestOffer(id);
    const offers = getOffers(id);
    const includeThirdParty = !!state.modal.includeThirdParty;
    const directStockOffers = offers.filter(o => o.stock && offerSellerIsDirect(o));
    // Case « Inclure les vendeurs tiers » décochée : les offres tierces sont masquées, sauf s'il n'y a aucune offre directe en stock.
    const displayOffers = includeThirdParty
        ? offers
        : offers.filter(o => offerSellerIsDirect(o) || (!directStockOffers.length && bestOffer && offerIdentity(o) === offerIdentity(bestOffer)));
    const hiddenThirdParty = offers.length - displayOffers.length;
    return { bestOffer, displayOffers, hiddenThirdParty };
}

// Boutiques, historique et recherche : écrits seulement quand la personne ouvre la carte.
// Une liste de 40 pièces est ainsi 5 fois plus légère.
function detailsCarte(p) {
    const { bestOffer, displayOffers, hiddenThirdParty } = offresAffichees(p.id);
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

    const estimatedMerchants = new Set(displayOffers.filter(o => o.stock && o.shippingEstimated).map(o => o.merchant)).size;
    const offersHtml = displayOffers.length ? `<div class="product-offers">
            <span class="product-offers-label">Prix chez les marchands (port inclus ou estimé, vendeur et code promo quand connus)${estimatedMerchants ? ` · totaux avec port estimé pour ${estimatedMerchants} marchand${estimatedMerchants > 1 ? 's' : ''}` : ''} :</span>
            ${displayOffers.map(o => {
                const isBest = bestOffer && o.merchant === bestOffer.merchant && o.price === bestOffer.price && o.total === bestOffer.total;
                const meta = [];
                const variant = offerVariantNote(o);
                if (variant) {
                    const cap = variantCapacityLabel(o);
                    meta.push(`variante : ${escapeHtml(variant)}${cap ? ` (${escapeHtml(cap)})` : ''}`);
                }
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
    return `${offersHtml}
            ${historyChartHtml(p)}
            <div class="product-links">
                <span class="product-links-label">Chercher ce modèle dans une autre boutique :</span>${links}
            </div>`;
}

function renderCard(p, errs, row) {
    const incompatible = errs.length > 0;
    const current = row.dataset.productId === p.id;
    const watched = isWatched(p.id);
    const bestOffer = getBestOffer(p.id);
    const offers = getOffers(p.id);
    const outOfStock = offers.length > 0 && !offers.some(o => o.stock);
    const { displayOffers } = offresAffichees(p.id);
    const bestIsThirdParty = !!(bestOffer && !offerSellerIsDirect(bestOffer));
    const priceMain = bestOffer
        ? (bestOffer.stale ? 'ancien prix ' : (bestIsThirdParty ? 'prix vendeur tiers ' : 'dès ')) + escapeHtml(formatPrice(bestOffer.total))
        : (outOfStock ? 'Rupture' : (p.price != null ? '≈ ' + escapeHtml(formatPrice(p.price)) : (p.annonce ? 'Prix pas vu' : '--')));
    const bestPromos = bestOffer ? offerPromoCodes(bestOffer, p) : [];
    const bestSellerTier = bestOffer && bestOffer.seller && !offerSellerIsDirect(bestOffer) ? ` · vendeur tiers : ${escapeHtml(bestOffer.seller)}` : '';
    const bestVariant = offerVariantNote(bestOffer);
    const bestVariantCap = variantCapacityLabel(bestOffer);
    const priceSub = bestOffer
        ? (bestOffer.stale ? 'chez ' + escapeHtml(bestOffer.merchant) : (bestIsThirdParty ? 'vendeur tiers : ' + escapeHtml(bestOffer.merchant) : 'meilleur prix : ' + escapeHtml(bestOffer.merchant)))
            + (bestVariant ? ` · variante : ${escapeHtml(bestVariant)}${bestVariantCap ? ` (${escapeHtml(bestVariantCap)})` : ''}` : '')
            + (bestOffer.shippingEstimated ? ' · port estimé' : '')
            + ` · ${escapeHtml(formatOfferAge(bestOffer.ageH))}`
            + bestSellerTier
            + (bestPromos.length ? ` · code promo ${escapeHtml(bestPromos[0].code)}` : '')
        : (outOfStock ? 'aucune offre en stock' : p.annonce ? 'AliExpress' + (p.price != null ? ' · lien à ajouter' : '') : (p.priceUpdatedAt ? 'prix actualisé' : 'prix indicatif'));
    const caseNoDims = p.category === 'case' && (p.specsPartial || dimValue(p.maxGpuLength) == null || dimValue(p.maxCoolerHeight) == null);

    const direct = prixDirectCarte(p.id);
    const shopCount = new Set(displayOffers.map(o => o.merchant)).size;
    return `<article class="product-card${current ? ' selected' : ''}${incompatible ? ' incompatible' : ''}${outOfStock ? ' out-of-stock' : ''}">
        <div class="product-main">
            ${productMediaHtml(p)}
            <div class="product-info">
                <h4 class="product-name">${escapeHtml(p.name)}</h4>
                <p class="product-specs">${escapeHtml(specsText(p))}</p>
                ${incompatible ? `<p class="product-incompat">Incompatible : ${escapeHtml(errs[0])}</p>` : ''}
                ${outOfStock ? `<p class="product-stock-out">Rupture chez les marchands : aucune offre en stock pour l'instant.</p>` : ''}
                ${caseNoDims ? `<p class="product-stock-out">À vérifier chez le fabricant : longueur de carte graphique et hauteur de ventirad acceptées.</p>` : ''}
            </div>
            <div class="product-buy">
                <span class="product-price${outOfStock ? ' is-out' : ''}">${priceMain}<small>${priceSub}</small></span>
                <div class="product-buy-actions">
                    <button type="button" class="btn btn-select product-pick" data-pick="${escapeHtml(p.id)}"${incompatible && !current ? ' disabled' : ''}>${current ? 'Retirer' : 'Choisir'}</button>
                    <button type="button" class="btn-watch${watched ? ' active' : ''}" data-watch="${escapeHtml(p.id)}" aria-pressed="${watched ? 'true' : 'false'}" title="${watched ? 'Retirer ce composant des prix suivis' : 'Suivre l’évolution du prix de ce composant'}">${watched ? '★ Suivi' : '☆ Suivre le prix'}</button>
                    ${direct.bouton}
                </div>
            </div>
        </div>
        ${direct.note}
        ${variantesHtml(p, row)}
        <details class="product-more" data-offers="${escapeHtml(p.id)}"${state.modal.opened.has(p.id) ? ' open' : ''}>
            <summary>${shopCount ? `Comparer ${shopCount > 1 ? `les ${shopCount} boutiques` : 'le prix'} et voir l'historique` : "Voir l'historique et chercher en boutique"}</summary>
            ${state.modal.opened.has(p.id) ? detailsCarte(p) : ''}
        </details>
    </article>`;
}

function formatDateShort(ts) {
    const date = new Date(ts);
    if (Number.isNaN(date.getTime())) return '';
    return JOUR_MOIS.format(date);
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
                <p class="component-desc">Clique sur « Choisir ».</p>
            </div>
        </div>
        <div class="component-actions">
            <button type="button" class="btn btn-select" data-component="${category}">Choisir</button>
            <span class="action-slot">
                <button type="button" class="btn btn-remove" title="Supprimer cet emplacement" aria-label="Supprimer cet emplacement">×</button>
            </span>
            <span class="component-price"></span>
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
            priceEl.textContent = '';
        } else if (product.manual) {
            const price = Number(product.price);
            priceEl.innerHTML = Number.isFinite(price) && price > 0
                ? `${escapeHtml(formatPrice(price))}<small class="price-merchant">Manuel</small>`
                : '<span class="price-manual">Prix non indiqué</span>';
        } else {
            const best = getBasketOffer(product);
            if (best) {
                priceEl.innerHTML = `${escapeHtml(formatPrice(best.total))}<small class="price-merchant">${escapeHtml(best.merchant)}</small>`;
            } else if (Number(product.price) > 0) {
                priceEl.textContent = formatPrice(product.price);
            } else {
                priceEl.innerHTML = '<span class="price-manual">Prix pas vu</span>';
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
            row.classList.remove('out-of-stock');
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
        } else {
            // Offres du catalogue : signaler la rupture et donner le lien vers la page du marchand.
            const offers = getOffers(product.id);
            const outOfStock = offers.length > 0 && !offers.some(o => o.stock);
            row.classList.toggle('out-of-stock', outOfStock);
            const bestOffer = getBasketOffer(product);
            const linkOffer = (bestOffer && bestOffer.url) ? bestOffer : offers.find(o => o.url);
            const stockBadge = outOfStock ? '<span class="picked-stock-out">Rupture de stock</span>' : '';
            const offerLink = linkOffer
                ? `<a class="picked-offer-link" href="${escapeHtml(linkOffer.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(`Voir le produit chez ${linkOffer.merchant || 'le marchand'}`)}">Voir chez ${escapeHtml(linkOffer.merchant || 'le marchand')}</a>`
                : '';
            const barrettes = product.category === 'ram' ? barrettesDe(product) : 0;
            const kit = barrettes ? `<span class="picked-kit">${escapeHtml(barrettes === 1 ? `1 seule barrette de ${product.capacityGo} Go` : `${barrettes} barrettes de ${product.capacityGo / barrettes} Go`)}</span>` : '';
            const clearBtn = `<button type="button" class="picked-remove picked-cross" data-clear-piece title="Retirer ce composant" aria-label="Retirer ${escapeHtml(product.name)} de la configuration">×</button>`;
            if (product.image) {
                picked.innerHTML = `<img class="picked-thumb" src="${escapeHtml(product.image)}" alt="" loading="lazy" decoding="async"><span>${escapeHtml(product.name)}</span>${kit}${stockBadge}${offerLink}${clearBtn}`;
            } else {
                picked.innerHTML = `<span>${escapeHtml(product.name)}</span>${kit}${stockBadge}${offerLink}${clearBtn}`;
            }
        }
    } else {
        row.classList.remove('out-of-stock');
        if (picked) picked.remove();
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
    if (ramCount) ramCount.textContent = selection.ram.length ? `(${selection.ram.length} choisie${selection.ram.length > 1 ? 's' : ''})` : '';
    const storageCount = document.getElementById('storage-count');
    if (storageCount) storageCount.textContent = selection.storage.length ? `(${selection.storage.length} choisi${selection.storage.length > 1 ? 's' : ''})` : '';

    const allProducts = Object.values(selection).flat();
    const selectedIds = new Set(allProducts.map(p => p.id));
    Object.keys(state.basketOverrides).forEach(id => { if (!selectedIds.has(id)) delete state.basketOverrides[id]; });
    const selectedCountEl = document.getElementById('selected-count');
    const filled = CATEGORY_ORDER.filter(category => selection[category] && selection[category].length).length;
    if (selectedCountEl) selectedCountEl.textContent = `${filled}/${CATEGORY_ORDER.length}`;
    // PC en 3D du récapitulatif : montre les pièces déjà choisies.
    if (!montrerPc) montrerPc = creerPcMonte(document.getElementById('pc-monte'));
    montrerPc(CATEGORY_ORDER.filter(category => selection[category] && selection[category].length));
    const total = basketCostSummary(allProducts).total;
    const totalEl = document.getElementById('total-price');
    if (totalEl) totalEl.textContent = formatPrice(total);
    updateConfigBar(filled, total, selection);

    updatePriceNote();
    renderWarnings(selection);
    renderBasket(allProducts);
    renderWatchlist();
    renderAnalyzer(selection);
    syncUrl(allProducts);
    updateMineStatus();
    updateSelectionProgress(selection);
    updateParcours(selection, filled);
    prixDirectSelection();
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
    if (mb && dimValue(mb.maxMemoryGo) != null) {
        const totalGo = rams.reduce((sum, ram) => sum + (Number(ram.capacityGo) || 0), 0);
        if (totalGo > mb.maxMemoryGo) {
            push(`Mémoire RAM trop importante pour cette carte mère : ${totalGo} Go sélectionnés pour ${mb.maxMemoryGo} Go maximum.`);
        }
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
        if (psu.wattage >= est.minimumWatts && psu.wattage < est.adviseWatts) {
            warnings.push(`Alimentation au minimum (${psu.wattage} W) : pour la sécurité, prends plutôt ${est.adviseWatts} W.`);
        }
    }

    const cooling = catalogOnly(selection.cooling)[0];
    if (cpu && cooling && Number(cooling.tdpRating) > 0) {
        const peak = Math.max(Number(cpu.tdp) || 0, cpuPowerProfile(cpu).peak);
        if (cooling.tdpRating < peak) {
            warnings.push(`Refroidissement juste : ${cooling.tdpRating} W annoncés pour un processeur qui peut atteindre ${peak} W au pic. Prévois une marge (ventirad plus gros ou watercooling).`);
        }
    }

    if (cooling && cooling.coolerType === 'air') {
        const inconnu = [];
        if (!(Number(cooling.tdpRating) > 0)) inconnu.push('sa puissance');
        if (dimValue(cooling.heightMm) == null) inconnu.push('sa hauteur');
        if (inconnu.length) warnings.push(`Ventirad à vérifier : la boutique ne donne pas ${inconnu.join(' ni ')}. Regarde la fiche du fabricant.`);
    }

    // On prévient seulement quand la boutique écrit qu'il y a une seule barrette.
    if (rams.length === 1 && barrettesDe(rams[0]) === 1) {
        warnings.push(cpu && /x3d/i.test(cpu.name || '')
            ? 'Une seule barrette de RAM : avec un processeur X3D, la perte est faible en jeu. Un kit de 2 barrettes reste mieux pour le montage et les gros fichiers.'
            : 'Une seule barrette de RAM : prends plutôt un kit de 2 barrettes, elles vont plus vite ensemble (double canal).');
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
    const aliexpress = selected.filter(product => product.annonce || (!product.manual && (getBasketOffer(product) || {}).merchant === 'AliExpress'));
    if (aliexpress.length) {
        warnings.push(`AliExpress (${aliexpress.map(product => product.name).join(', ')}) : le prix peut changer avec les promos, et les droits de douane sont calculés au paiement. Ils ne sont pas dans le total.`);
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
        box.innerHTML = '<p class="warning-empty">Choisis des pièces : le site vérifie ici qu\'elles vont ensemble.</p>';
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
        parts.push(`<div class="warning-item success"><span class="warning-icon">✓</span><span>${manualProducts.length ? 'Aucun problème trouvé sur les pièces du catalogue.' : 'Oui, aucun problème trouvé.'}</span></div>`);
    }
    if (manualProducts.length) {
        parts.push(`<div class="warning-item info"><span class="warning-icon">i</span><span>Composant${manualProducts.length > 1 ? 's' : ''} ajouté${manualProducts.length > 1 ? 's' : ''} manuellement (${escapeHtml(manualProducts.map(p => p.name).join(', '))}) : compatibilité non vérifiée automatiquement.</span></div>`);
    }
    const cpu = catalogOnly(selection.cpu)[0];
    const gpu = catalogOnly(selection.gpu)[0];
    if (cpu && gpu) {
        const est = psuEstimate(cpu, gpu);
        parts.push(`<div class="warning-item info"><span class="warning-icon">i</span><span>Consommation estimée : ${est.gameWatts} W en jeu, jusqu'à ${est.peakWatts} W au pic. Alimentation conseillée : ${est.adviseWatts} W, ou ${est.intensiveWatts} W pour un usage intensif.</span></div>`);
    }
    warnings.forEach(message => {
        parts.push(`<div class="warning-item warning"><span class="warning-icon">!</span><span>${escapeHtml(message)}</span></div>`);
    });

    box.innerHTML = parts.join('');
}

/* ============================================
   ASSISTANT DE CONFIGS
   Le choix des pièces est dans assistant-logic.js. Ici : le formulaire et l'affichage.
   ============================================ */

const BUDGET_STORAGE_KEY = 'helpconfig_budget_prefs_v1';
const BUDGET_RANGE_MIN = 400;
const BUDGET_RANGE_MAX = 4000;

function syncBudgetPeriphField() {
    const select = document.getElementById('budget-periphs');
    const field = document.getElementById('budget-periph-field');
    if (!select || !field) return;
    field.hidden = select.value !== 'included';
}

let boutonAssistant = null; // bouton qui a ouvert l'assistant : il reprend le focus à la fermeture

function setBudgetPanel(open, bouton) {
    const panel = document.getElementById('budget-assistant');
    if (!panel) return;
    if (bouton) boutonAssistant = bouton;
    panel.hidden = !open;
    const bulle = document.getElementById('budget-launcher');
    if (bulle) bulle.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.classList.toggle('budget-open', open);
    demanderApercu();
    if (!open) {
        // Rendre le focus au bouton si le focus etait dans le panneau
        const active = document.activeElement;
        if (active && (panel.contains(active) || active === document.body)) {
            const retour = [boutonAssistant, document.getElementById('budget-launcher')].find(el => el && el.offsetParent !== null);
            if (retour) retour.focus({ preventScroll: true });
        }
        return;
    }
    const form = document.getElementById('budget-form');
    const amount = document.getElementById('budget-amount');
    // Sur un écran tactile, le focus ouvrirait le clavier par-dessus les questions : on va sur la croix.
    const tactile = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const cible = tactile ? document.getElementById('budget-close') : amount;
    if (form && !form.hidden && cible && state.budgetMode !== 'mine') setTimeout(() => cible.focus({ preventScroll: true }), 80);
}

function getBudgetChips(groupId) {
    return [...document.querySelectorAll(`#${groupId} .budget-chip[aria-pressed="true"]`)]
        .map(chip => chip.dataset.value);
}

// Types de jeux cochés. « Un peu de tout », ou un usage sans jeu : liste vide.
function lireJeux(usage) {
    if (usage === 'office' || usage === 'creation') return [];
    return [...document.querySelectorAll('#budget-games input:checked')].map(input => input.value).filter(v => v !== 'tout');
}

// « Un peu de tout » et les types précis ne se cochent pas ensemble. Il reste toujours une réponse.
function accorderJeux(change) {
    const cases = [...document.querySelectorAll('#budget-games input')];
    const tout = cases.find(c => c.value === 'tout');
    if (change === tout && tout.checked) cases.forEach(c => { c.checked = c === tout; });
    else tout.checked = !cases.some(c => c !== tout && c.checked);
}

function getBudgetChoice(name, fallback) {
    const input = document.querySelector(`#budget-form input[name="${name}"]:checked`);
    return input ? input.value : fallback;
}

function setBudgetChoice(name, value) {
    document.querySelectorAll(`#budget-form input[name="${name}"]`).forEach(input => {
        if (input.value === value) input.checked = true;
    });
}

function setSelectSafe(id, value) {
    const el = document.getElementById(id);
    if (!el || value == null) return;
    if ([...el.options].some(option => option.value === value)) el.value = value;
}

function readBudgetForm() {
    const get = id => document.getElementById(id);
    const valueOf = id => (get(id) ? get(id).value : '');
    const usage = getBudgetChoice('budget-usage', 'gaming');
    const resolution = getBudgetChoice('budget-res', '1440p');
    return {
        budget: Math.round(Number(valueOf('budget-amount'))),
        periphMode: valueOf('budget-periphs') || 'part',
        periphAmount: Math.round(Number(valueOf('budget-periph-amount'))),
        shopMode: valueOf('budget-shop-mode') || 'multi',
        noGpu: valueOf('budget-gpu-mode') === 'without',
        usage: BUDGET_USAGES[usage] ? usage : 'gaming',
        resolution: BUDGET_RES_LABELS[resolution] ? resolution : 'unknown',
        games: lireJeux(usage),
        software: getBudgetChips('budget-software'),
        network: valueOf('budget-network') === 'wifi' ? 'wifi' : 'ethernet',
        aesthetic: getBudgetChips('budget-aesthetic'),
        priceAge: valueOf('budget-price-age') === 'fresh' ? 'fresh' : 'week',
        storageGo: Number(getBudgetChoice('budget-storage', 'auto')) || 0,
        allowMarketplace: !!(get('budget-third') && get('budget-third').checked)
    };
}

function saveBudgetPrefs() {
    if (!document.getElementById('budget-form')) return;
    const prefs = readBudgetForm();
    try {
        localStorage.setItem(BUDGET_STORAGE_KEY, JSON.stringify({
            budget: document.getElementById('budget-amount').value,
            periphs: prefs.periphMode,
            periphAmount: document.getElementById('budget-periph-amount').value,
            shopMode: prefs.shopMode,
            gpuMode: prefs.noGpu ? 'without' : 'with',
            profile: prefs.usage,
            resolution: prefs.resolution,
            storage: prefs.storageGo ? String(prefs.storageGo) : 'auto',
            network: prefs.network,
            games: prefs.games,
            software: prefs.software,
            aesthetic: prefs.aesthetic,
            priceAge: prefs.priceAge,
            thirdParty: prefs.allowMarketplace
        }));
    } catch (e) { /* stockage local indisponible */ }
}

function restoreBudgetPrefs() {
    let data = null;
    try { data = JSON.parse(localStorage.getItem(BUDGET_STORAGE_KEY) || 'null'); } catch (e) { data = null; }
    if (data && typeof data === 'object') {
        const setInput = (id, value) => {
            const el = document.getElementById(id);
            if (el && value != null && value !== '') el.value = value;
        };
        setInput('budget-amount', data.budget);
        setInput('budget-periph-amount', data.periphAmount);
        setSelectSafe('budget-periphs', data.periphs);
        setSelectSafe('budget-shop-mode', data.shopMode);
        setSelectSafe('budget-gpu-mode', data.gpuMode);
        setSelectSafe('budget-network', data.network);
        setSelectSafe('budget-price-age', data.priceAge);
        setBudgetChoice('budget-usage', data.profile);
        setBudgetChoice('budget-res', data.resolution);
        setBudgetChoice('budget-storage', data.storage);
        const third = document.getElementById('budget-third');
        if (third) third.checked = data.thirdParty === true;
        const press = (groupId, values) => {
            if (!Array.isArray(values)) return;
            document.querySelectorAll(`#${groupId} .budget-chip`).forEach(chip => {
                chip.setAttribute('aria-pressed', values.includes(chip.dataset.value) ? 'true' : 'false');
            });
        };
        if (Array.isArray(data.games)) {
            const cases = [...document.querySelectorAll('#budget-games input')];
            cases.forEach(c => { c.checked = data.games.includes(c.value); });
            const tout = cases.find(c => c.value === 'tout');
            if (tout) tout.checked = !cases.some(c => c !== tout && c.checked);
        }
        press('budget-software', data.software);
        press('budget-aesthetic', data.aesthetic);
    }
    syncBudgetForm();
}

// Met le formulaire en accord avec les réponses : curseur, questions utiles, nombre de réglages actifs.
function syncBudgetForm() {
    const form = document.getElementById('budget-form');
    if (!form) return;
    syncBudgetPeriphField();
    const amount = document.getElementById('budget-amount');
    const range = document.getElementById('budget-range');
    if (amount && range && Number(amount.value) > 0) range.value = String(Math.min(BUDGET_RANGE_MAX, Math.max(BUDGET_RANGE_MIN, Number(amount.value))));
    const prefs = readBudgetForm();
    document.querySelectorAll('[data-budget-preset]').forEach(btn => {
        btn.setAttribute('aria-pressed', Number(btn.dataset.budgetPreset) === prefs.budget ? 'true' : 'false');
    });
    const plays = prefs.usage !== 'office' && prefs.usage !== 'creation';
    const resBlock = document.getElementById('budget-res-block');
    const gamesBlock = document.getElementById('budget-games-block');
    if (resBlock) resBlock.hidden = !plays;
    if (gamesBlock) gamesBlock.hidden = !plays;
    const hint = document.getElementById('budget-hint');
    if (hint) hint.textContent = prefs.periphMode === 'included'
        ? 'Pour la tour, et une part gardée pour l\'écran, le clavier et la souris.'
        : 'Pour la tour seule, livraison comprise. Écran, clavier et souris sont en plus.';
    demanderApercu();
    const count = prefs.software.length + prefs.aesthetic.length
        + (prefs.periphMode === 'included') + (prefs.shopMode === 'single') + prefs.noGpu
        + (prefs.network === 'wifi') + (prefs.priceAge === 'fresh') + prefs.allowMarketplace;
    const badge = document.getElementById('budget-more-count');
    if (badge) {
        badge.hidden = count === 0;
        badge.textContent = `${count} choisi${count > 1 ? 's' : ''}`;
    }
}

/* --- Aperçu pendant les questions : la personne voit tout de suite l'effet de ses réponses --- */

const APERCU_ATTENTE_MS = 350;
let apercuMinuteur = 0;

function demanderApercu() {
    clearTimeout(apercuMinuteur);
    apercuMinuteur = setTimeout(montrerApercu, APERCU_ATTENTE_MS);
}

function montrerApercu() {
    const box = document.getElementById('budget-apercu');
    const panel = document.getElementById('budget-assistant');
    const form = document.getElementById('budget-form');
    const bouton = document.getElementById('budget-generate');
    if (!box || !panel || !form) return;
    const utile = !panel.hidden && !form.hidden && state.budgetMode !== 'mine' && state.loaded && !(bouton && bouton.disabled);
    if (!utile) { box.hidden = true; return; }
    const res = buildBudgetConfigs({ ...readBudgetForm(), preview: true });
    const build = res && res.builds && res.builds[0];
    box.hidden = !build;
    const prix = {};
    if (build) {
        storageSizes(build).forEach(s => { prix[s.size] = s.price; });
        box.innerHTML = apercuTexte(build);
    }
    form.querySelectorAll('[data-storage-price]').forEach(el => {
        const p = prix[el.dataset.storagePrice];
        el.textContent = p ? `environ ${Math.round(p)} €` : '';
    });
}

function apercuTexte(build) {
    const de = category => { const part = build.parts.find(p => p.category === category); return part && part.product; };
    const gpu = de('gpu');
    const ssd = de('storage');
    const noms = [gpu ? gpuChip(gpu) : '', shortName(de('cpu')), `SSD ${tailleSsd(ssd.capacityGo)}`].filter(Boolean).map(escapeHtml).join(', ');
    const total = `environ ${Math.round(build.total).toLocaleString('fr-FR')} € livré`;
    if (build.autoNoGpu) return `<strong>Budget serré :</strong> pas de carte graphique neuve à ce prix. Il faut au moins ${escapeHtml(formatPrice(build.gpuMinTotal))}.`;
    if (build.overBudget) return `<strong>Budget trop petit :</strong> il faut ${total}.`;
    return `<strong>Aperçu, avant vérification du stock :</strong> ${noms}. ${total.charAt(0).toUpperCase()}${total.slice(1)}.`;
}

function tailleSsd(go) {
    const n = Number(go) || 0;
    return n >= 1000 ? `${String(Math.round(n / 100) / 10).replace('.', ',')} To` : `${n} Go`;
}

// Deux vues : les questions, ou les configs proposées.
function setBudgetView(view) {
    const showResult = view === 'result';
    const form = document.getElementById('budget-form');
    const result = document.getElementById('budget-result');
    const generate = document.getElementById('budget-generate');
    const apply = document.getElementById('budget-apply');
    if (form) form.hidden = showResult;
    if (result) result.hidden = !showResult;
    const auto = state.budgetMode !== 'mine';
    if (generate) generate.hidden = !auto || showResult;
    if (apply) apply.hidden = !auto || !showResult || !currentBudgetBuild();
    const back = document.getElementById('budget-back');
    if (back) back.hidden = showResult || !currentBudgetBuild();
    const panel = document.getElementById('budget-assistant');
    if (panel) panel.classList.toggle('resultat', auto && showResult);
    const body = document.getElementById('budget-panel-body');
    if (body) body.scrollTop = 0;
    const apercu = document.getElementById('budget-apercu');
    if (apercu && showResult) apercu.hidden = true;
    demanderApercu();
    updateBudgetFootNote();
}

function updateBudgetFootNote() {
    const note = document.getElementById('budget-go-note');
    if (!note) return;
    const form = document.getElementById('budget-form');
    if (state.budgetMode === 'mine') note.textContent = 'On cherche mieux pour les pièces que tu as déjà choisies. Rien ne change sans ton accord.';
    else if (form && form.hidden) {
        const build = currentBudgetBuild();
        note.textContent = `${build ? `Total livré : ${formatPrice(build.total)}. ` : ''}Tu pourras changer chaque pièce, ou annuler.`;
    }
    else note.textContent = 'Gratuit et sans inscription. Tu pourras changer chaque pièce ensuite.';
}

// Message d'erreur juste au-dessus du bouton, toujours visible.
function montrerErreur(texte) {
    const error = document.getElementById('budget-form-error');
    if (!error) return;
    error.hidden = !texte;
    error.textContent = texte || '';
}

// Place le focus sur la phrase de résultat : le clavier et le lecteur d'écran suivent.
function focusResultat() {
    const phrase = document.querySelector('#budget-result .cfg-summary');
    const panel = document.getElementById('budget-assistant');
    if (phrase && panel && !panel.hidden) phrase.focus({ preventScroll: true });
}

function currentBudgetBuild() {
    const builds = Array.isArray(state.budgetBuilds) ? state.budgetBuilds : [];
    return builds[state.budgetIndex] || builds[0] || null;
}

// Configs de l'assistant à partir des données déjà chargées (utilisé aussi par les tests).
function buildBudgetConfigs(presetPrefs) {
    return buildAssistantConfigs({ products: state.products, offersFor: getOffers }, presetPrefs || readBudgetForm());
}

function buildBudgetConfig(presetPrefs) {
    const res = buildBudgetConfigs(presetPrefs);
    return res && res.builds ? res.builds[0] : res;
}

/* --- Stock vérifié avant l'affichage --- */

const STOCK_ATTENTE_MS = 60 * 1000;     // au-delà, on montre la config avec ce qui a été vérifié
const stockVerif = creerVerificateur({ offresDe: getOffers, appliquer: appliquerOffreLue });
let stockRecherche = null;              // recherche en cours : une nouvelle arrête l'ancienne
let stockDirect = false;                // le serveur privé peut relire le stock
let stockSuite = '';                    // message pendant la vérification des autres configs

function stockOccupe(texte) {
    const bouton = document.getElementById('budget-generate');
    const note = document.getElementById('budget-go-note');
    const apercu = document.getElementById('budget-apercu');
    if (apercu && texte) apercu.hidden = true;
    if (bouton) {
        bouton.disabled = !!texte;
        bouton.textContent = texte || 'Trouver ma config';
    }
    const passer = document.getElementById('budget-skip');
    if (passer) passer.hidden = !texte || !stockRecherche || stockRecherche.signal.aborted || state.budgetMode === 'mine';
    if (texte && note && state.budgetMode !== 'mine') note.textContent = 'On relit le stock dans les boutiques. Les pièces en rupture sont remplacées.';
    else updateBudgetFootNote();
}

function montrerConfigs(builds, index = 0) {
    state.budgetBuilds = builds;
    state.budgetIndex = index;
    renderBudgetResult();
}

// Phrase sur le stock de la config affichée.
function stockPhrase(build) {
    if (!stockDirect) return { ok: false, texte: 'Stock du dernier relevé, pas vérifié en direct. Ouvre la page de chaque boutique avant d\'acheter.' };
    const doute = piecesNonConfirmees(stockVerif, build);
    if (!doute.length) return { ok: true, texte: `En stock : les ${build.parts.length} pièces ont été vérifiées dans les boutiques.` };
    if (doute.length > 2) return { ok: false, texte: `Stock non confirmé pour ${doute.length} pièces sur ${build.parts.length}. Ouvre leur page avant d'acheter.` };
    return { ok: false, texte: `Stock non confirmé : ${doute.map(p => `${p.product.name} (${p.shop})`).join(', ')}. Ouvre la page avant d'acheter.` };
}

// Vérifie d'abord la config recommandée, l'affiche, puis vérifie les autres.
async function chercherAvecStock(prefs) {
    if (stockRecherche) stockRecherche.abort();
    const recherche = stockRecherche = new AbortController();
    const actuelle = () => stockRecherche === recherche;
    const construire = offersFor => buildAssistantConfigs({ products: state.products, offersFor }, prefs);
    // Vendeurs tiers acceptés par la personne : gardés même si leur stock ne se lit pas, avec un avertissement.
    const commun = { construire, garderRefus: o => !!prefs.allowMarketplace && !budgetOfferIsDirect(o), sansSouplesse: prefs.priceAge === 'fresh', signal: recherche.signal };
    stockOccupe('Vérification du stock…');
    const fin = setTimeout(() => recherche.abort(), STOCK_ATTENTE_MS);
    let premier;
    try {
        premier = await stockVerif.converger({ ...commun, viser: res => [res.builds[0]], surAvance: (fait, total) => { if (actuelle()) stockOccupe(total ? `Vérification du stock… ${fait}/${total}` : 'Vérification du stock…'); } });
    } finally {
        clearTimeout(fin);
        if (actuelle()) stockOccupe('');
    }
    if (!actuelle()) return;
    if (!premier.res || !premier.res.builds) {
        state.budgetBuilds = [];
        montrerErreur((premier.res && premier.res.message) || 'Aucune config trouvée avec des pièces en stock.');
        setBudgetView('form');
        return;
    }
    state.budgetSwap = '';
    const choisie = premier.res.builds[0];
    const autres = premier.res.builds.length > 1 && premier.sur;
    stockSuite = autres ? 'On vérifie aussi le stock des autres configs…' : '';
    montrerConfigs([choisie]);
    if (state.budgetMode !== 'mine') { setBudgetView('result'); focusResultat(); }
    if (!autres) return;

    const arret = setTimeout(() => recherche.abort(), STOCK_ATTENTE_MS);
    const suite = await stockVerif.converger({ ...commun, souple: premier.souple, viser: res => res.builds }).catch(() => null);
    clearTimeout(arret);
    if (!actuelle()) return;
    stockSuite = '';
    const nouvelles = (suite && suite.res && suite.res.builds) || [];
    // Une config où il reste une pièce jamais lue n'est pas montrée.
    const lues = nouvelles.filter(b => b.parts.every(p => stockVerif.etat(p.product.id, p.offer)));
    const signature = b => b.parts.map(p => p.product.id).join('|');
    const affichee = state.budgetBuilds[0] || choisie;
    const garder = affichee.custom || state.budgetSwap || !lues.length || lues[0] !== nouvelles[0] || signature(lues[0]) === signature(affichee);
    const premiere = garder ? affichee : lues[0];
    montrerConfigs([premiere, ...lues.filter(b => b.variantId !== 'best' && signature(b) !== signature(premiere))]);
}

// Attend les prix si la page vient de s'ouvrir (30 s au plus).
async function attendreDonnees() {
    const limite = Date.now() + 30 * 1000;
    while (!state.loaded && !state.loadError && Date.now() < limite) await new Promise(r => setTimeout(r, 120));
    return state.loaded;
}

async function generateBudgetBuild() {
    const box = document.getElementById('budget-result');
    if (!box) return;
    saveBudgetPrefs();
    const bouton = document.getElementById('budget-generate');
    if (bouton && bouton.disabled) return;
    montrerErreur('');
    if (bouton) bouton.disabled = true;
    if (!state.loaded) {
        // Pas besoin de cliquer deux fois : la recherche part dès que les prix sont là.
        if (bouton) bouton.textContent = 'Chargement des prix…';
        const pret = await attendreDonnees();
        if (bouton) bouton.textContent = 'Trouver ma config';
        if (!pret) {
            if (bouton) bouton.disabled = false;
            montrerErreur('Les prix n\'ont pas pu être chargés. Recharge la page.');
            return;
        }
    }
    stockDirect = await stockDirectDisponible();
    if (bouton) bouton.disabled = false;
    const prefs = readBudgetForm();
    const res = buildBudgetConfigs(prefs);
    if (stockDirect && res && res.builds) {
        await chercherAvecStock(prefs);
        return;
    }
    if (!res || !res.builds) {
        state.budgetBuilds = [];
        montrerErreur((res && (res.inputError || res.message)) || 'Aucune config trouvée.');
        setBudgetView('form');
        const amount = document.getElementById('budget-amount');
        if (res && res.inputError && amount) amount.focus();
        return;
    }
    state.budgetBuilds = res.builds;
    state.budgetIndex = 0;
    state.budgetSwap = '';
    renderBudgetResult();
    if (state.budgetMode === 'mine') return;
    setBudgetView('result');
    focusResultat();
}

function budgetPartMeta(part) {
    const p = part.product || {};
    const bits = [];
    switch (part.category) {
        case 'cpu': bits.push(p.socket); break;
        case 'gpu': bits.push(p.vramGo ? `${p.vramGo} Go` : '', dimValue(p.length) ? `${p.length} mm` : ''); break;
        case 'motherboard': bits.push(p.socket, p.formFactor, p.ramType); break;
        case 'ram': bits.push(barrettesTexte(p.capacityGo, part.sticks) || (p.capacityGo ? `${p.capacityGo} Go` : ''), p.type, p.speed ? `${p.speed} MHz` : ''); break;
        case 'storage': {
            const cap = Number(p.capacityGo) || 0;
            bits.push(cap ? tailleSsd(cap) : '', p.interface, { top: 'TLC + cache DRAM', tlc: 'TLC', qlc: 'QLC' }[ssdLevel(p)]);
            break;
        }
        case 'psu': bits.push(p.wattage ? `${p.wattage} W` : '', p.efficiency ? (String(p.efficiency).includes('80') ? p.efficiency : `80+ ${p.efficiency}`) : '', psuCertification(p) ? 'certification vérifiée' : 'certification non vérifiée'); break;
        case 'case': bits.push({ black: 'Noir', white: 'Blanc' }[part.color] || '', Array.isArray(p.formFactors) ? p.formFactors.join(' / ') : ''); break;
        case 'cooling': bits.push(p.coolerType === 'aio' ? 'Watercooling' : 'Ventirad', p.tdpRating ? `${p.tdpRating} W` : ''); break;
    }
    return bits.filter(Boolean).join(' · ');
}

function budgetPriceAge(part) {
    if (part.old) {
        const days = Math.max(1, Math.round(part.ageH / 24));
        return `<span class="cfg-age old">Prix et stock d'il y a ${days} jour${days > 1 ? 's' : ''}</span>`;
    }
    const hours = Math.round(part.ageH);
    return `<span class="cfg-age">En stock il y a ${hours < 1 ? 'moins d\'1 h' : `${hours} h`}</span>`;
}

function signedPrice(value) {
    if (Math.abs(value) < 0.5) return 'même prix';
    return `${value > 0 ? '+' : '−'} ${formatPrice(Math.abs(value))}`;
}

function renderBudgetSwap(build, category) {
    const options = alternativesFor(build, category);
    const info = state.budgetSwapInfo ? `<p class="cfg-swap-empty" role="status">${escapeHtml(state.budgetSwapInfo)}</p>` : '';
    if (!options.length) return info + '<p class="cfg-swap-empty">Pas d\'autre pièce compatible avec cette config pour l\'instant.</p>';
    return info + `<ul class="cfg-swap">${options.map(option => `<li>
        <button type="button" class="cfg-swap-btn" data-cfg-pick="${escapeHtml(option.id)}" data-cfg-cat="${escapeHtml(category)}">
            <span class="cfg-swap-tag">${escapeHtml(option.tag)}</span>
            <span class="cfg-swap-name">${escapeHtml(option.product.name)}<small>${escapeHtml(budgetPartMeta({ ...option, category }))} · ${escapeHtml(formatPrice(option.price))} chez ${escapeHtml(option.merchant)}${option.old ? ' · prix à revérifier' : ''}</small></span>
            <span class="cfg-swap-delta ${option.delta < 0 ? 'less' : ''}">${escapeHtml(signedPrice(option.delta))}</span>
        </button>
    </li>`).join('')}</ul>`;
}

// Prix plus bas chez un vendeur tiers : montré à part, jamais compté dans le total.
function budgetThirdTip(part) {
    const tip = part.tip;
    if (!tip) return '';
    const jours = Math.round(tip.ageH / 24);
    const age = jours < 1 ? 'prix vu il y a moins d\'un jour' : `prix d'il y a ${jours} jour${jours > 1 ? 's' : ''}`;
    const vendeur = tip.seller && tip.seller !== tip.merchant ? `, vendeur ${tip.seller}` : '';
    return `<p class="cfg-part-tip">Moins cher chez un vendeur tiers : ${tip.name ? `${escapeHtml(tip.name)}, ` : ''}<a href="${escapeHtml(tip.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(formatPrice(tip.total))} sur ${escapeHtml(tip.merchant)} ↗</a> (port compris${escapeHtml(vendeur)}, ${age}). Garantie à vérifier.</p>`;
}

function renderBudgetPart(build, part) {
    const open = state.budgetSwap === part.category;
    const undo = !open && state.budgetUndo && state.budgetUndo.apres === build && state.budgetUndo.category === part.category ? state.budgetUndo : null;
    const image = part.product.image
        ? `<img src="${escapeHtml(part.product.image)}" alt="" data-cat="${escapeHtml(part.category)}" loading="lazy" decoding="async">`
        : (CATEGORY_ICONS[part.category] || '');
    const shop = part.url
        ? `<a href="${escapeHtml(part.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(part.merchant)} ↗</a>`
        : escapeHtml(part.merchant);
    return `<li class="cfg-part">
        <div class="cfg-part-img" aria-hidden="true">${image}</div>
        <div class="cfg-part-main">
            <span class="cfg-part-cat">${escapeHtml(part.label)}</span>
            <span class="cfg-part-name">${escapeHtml(part.product.name)}</span>
            <span class="cfg-part-specs">${escapeHtml(budgetPartMeta(part))}</span>
            <p class="cfg-part-why">${escapeHtml(part.why)}</p>
            <span class="cfg-part-shop">${shop}${part.thirdParty ? '<span class="cfg-third">vendeur tiers</span>' : ''} ${budgetPriceAge(part)}</span>
            ${budgetThirdTip(part)}
        </div>
        <div class="cfg-part-side">
            <strong>${escapeHtml(formatPrice(part.price))}</strong>
            <button type="button" class="cfg-change" data-cfg-change="${escapeHtml(part.category)}" aria-expanded="${open ? 'true' : 'false'}" aria-label="${open ? 'Fermer' : 'Changer'} : ${escapeHtml(part.label)}">${open ? 'Fermer' : 'Changer'}</button>
        </div>
        ${open ? renderBudgetSwap(build, part.category) : ''}
        ${undo ? `<p class="cfg-undo" role="status">Pièce changée (${escapeHtml(signedPrice(undo.delta))}). <button type="button" class="cfg-edit" data-cfg-undo>Annuler</button></p>` : ''}
    </li>`;
}

// Codes promo connus chez les boutiques de la config. Ils ne sont jamais déduits du total.
function budgetPromoCodes(build) {
    const codes = [];
    build.merchants.forEach(merchant => {
        const entries = build.parts.filter(part => part.shop === merchant).map(part => ({
            merchant, product: part.product, price: part.price, total: part.price, direct: !part.thirdParty
        }));
        promosForMerchant(merchant).filter(promo => promoMatchesBasket(promo, entries)).slice(0, 2)
            .forEach(promo => codes.push(`${merchant} : ${promo.code}${promo.label ? ` (${promo.label})` : ''}`));
    });
    return codes;
}

// Taille du SSD : un clic la change, avec l'effet sur le prix total.
function renderBudgetSizes(build) {
    const sizes = storageSizes(build);
    if (sizes.length < 2) return '';
    return `<div class="cfg-sizes" role="group" aria-label="Place pour tes jeux et tes fichiers"><strong>Place pour tes jeux et tes fichiers</strong><div>${sizes.map(s => s.current
        ? `<button type="button" aria-pressed="true" data-cfg-size>${tailleSsd(s.size)}<small>choisi</small></button>`
        : `<button type="button" aria-pressed="false" data-cfg-size data-cfg-pick="${escapeHtml(s.id)}" data-cfg-cat="storage">${tailleSsd(s.size)}<small class="cfg-swap-delta">${escapeHtml(signedPrice(Math.round(s.delta)))}</small></button>`).join('')}</div></div>`;
}

function renderBudgetTab(build, index) {
    const active = index === state.budgetIndex;
    const cpu = build.parts.find(part => part.category === 'cpu');
    const gpu = build.parts.find(part => part.category === 'gpu');
    const gap = build.powerGap;
    const gapText = gap ? `≈ ${gap > 0 ? '+' : '−'}${Math.abs(gap)} % de puissance` : '';
    const gpuText = gpu ? `${gpuChip(gpu.product)}${gpu.product.vramGo ? ` ${gpu.product.vramGo} Go` : ''}` : (build.integrated ? 'Image par le processeur' : 'Sans carte graphique');
    return `<button type="button" role="tab" class="cfg-tab${active ? ' active' : ''}" id="cfg-tab-${index}" aria-selected="${active ? 'true' : 'false'}" aria-controls="cfg-view" tabindex="${active ? '0' : '-1'}" data-cfg-tab="${index}">
        <span class="cfg-tab-label">${escapeHtml(build.variantLabel)}</span>
        <strong>${escapeHtml(formatPrice(build.total))}</strong>
        <small>${escapeHtml(shortName(cpu.product))}</small>
        <small>${escapeHtml(gpuText)}</small>
        ${gapText ? `<em>${escapeHtml(gapText)}</em>` : ''}
    </button>`;
}

function renderBudgetResult() {
    const box = document.getElementById('budget-result');
    const build = currentBudgetBuild();
    if (!box || !build) return;
    const builds = state.budgetBuilds;
    const prefs = build.prefs;
    const plays = prefs.usage !== 'office' && prefs.usage !== 'creation';
    const recap = [formatPrice(prefs.budget), BUDGET_USAGES[prefs.usage]];
    if (plays && BUDGET_RES_LABELS[prefs.resolution]) recap.push(BUDGET_RES_LABELS[prefs.resolution]);
    if (plays) (prefs.games || []).forEach(jeu => { if (BUDGET_GAMES[jeu]) recap.push(BUDGET_GAMES[jeu]); });
    if (build.periphBudget > 0) recap.push(`dont ${formatPrice(build.periphBudget)} pour l'écran et le reste`);

    const asked = build.askedBudget || build.pcBudget;
    const left = Math.round((asked - build.total) * 100) / 100;
    const shares = [...build.parts].sort((a, b) => b.price - a.price);
    const ok = build.checks.filter(check => check.state === 'ok').length;
    const allOk = ok === build.checks.length;
    const stock = stockPhrase(build);
    const promoCodes = budgetPromoCodes(build);
    const tips = promoCodes.length ? [...build.tips, `Codes promo à essayer (pas déduits du total) : ${promoCodes.join(' ; ')}.`] : build.tips;

    box.innerHTML = `<div class="cfg-recap">
            <span>${escapeHtml(recap.join(' · '))}</span>
            <button type="button" class="cfg-edit" data-cfg-edit>Modifier mes choix</button>
        </div>
        ${builds.length > 1 ? `<div class="cfg-tabs" role="tablist" aria-label="Configs proposées">${builds.map(renderBudgetTab).join('')}</div>` : ''}
        <div class="cfg-view" id="cfg-view"${builds.length > 1 ? ` role="tabpanel" aria-labelledby="cfg-tab-${state.budgetIndex}"` : ''}>
            <p class="cfg-note">${escapeHtml(build.variantNote || '')}</p>
            <p class="cfg-summary" tabindex="-1">${escapeHtml(build.summary)}</p>
            <p class="cfg-stock${stock.ok ? '' : ' doute'}" role="status">${escapeHtml(stock.texte)}${stockSuite ? ` ${escapeHtml(stockSuite)}` : ''}</p>
            <div class="cfg-numbers">
                <div><span>Total livré</span><strong>${escapeHtml(formatPrice(build.total))}</strong></div>
                <div class="${left < 0 ? 'over' : ''}"><span>${left < 0 ? 'Au-dessus du budget' : 'Il te reste'}</span><strong>${escapeHtml(formatPrice(Math.abs(left)))}</strong></div>
                <div><span>Boutiques</span><strong>${build.merchants.length}</strong></div>
            </div>
            ${build.alerts.length ? `<div class="cfg-alerts" role="note"><strong>À savoir</strong><ul>${build.alerts.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul></div>` : ''}
            ${renderBudgetSizes(build)}
            <ul class="cfg-parts">${build.parts.map(part => renderBudgetPart(build, part)).join('')}</ul>
            <details class="cfg-more">
                <summary>Où va l'argent</summary>
                <ul class="cfg-share">${shares.map(part => {
                    const pct = Math.round(part.price / build.total * 100);
                    return `<li><span>${escapeHtml(part.label.split(' (')[0])}</span><i aria-hidden="true"><b style="width:${pct}%"></b></i><strong>${pct} %</strong></li>`;
                }).join('')}</ul>
            </details>
            <details class="cfg-more"${allOk ? '' : ' open'}>
                <summary>Compatibilité : ${allOk ? 'tout est bon' : `${build.checks.length - ok} point${build.checks.length - ok > 1 ? 's' : ''} à vérifier`} <span class="cfg-count">${ok}/${build.checks.length}</span></summary>
                <ul class="budget-checks-list">${build.checks.map(check => `<li class="budget-check ${check.state}">
                    <span class="budget-check-icon" aria-hidden="true">${check.state === 'ok' ? '✓' : (check.state === 'warn' ? '!' : '✕')}</span>
                    <span class="budget-check-body"><span class="budget-check-label">${escapeHtml(check.label)}</span><span class="budget-check-detail">${escapeHtml(check.detail)}</span></span>
                </li>`).join('')}</ul>
            </details>
            <details class="cfg-more">
                <summary>Livraison, délais et garantie</summary>
                <ul class="cfg-tips">${tips.map(text => `<li>${escapeHtml(text)}</li>`).join('')}</ul>
            </details>
            <p class="cfg-foot">La date à côté de chaque boutique est celle de la dernière lecture du prix et du stock. La puissance est une estimation du site pour comparer les configs, pas une mesure d'images par seconde.</p>
        </div>`;
    box.querySelectorAll('.cfg-part-img img').forEach(img => {
        // Photo absente : on montre le petit dessin de la catégorie à la place.
        img.addEventListener('error', () => { img.parentElement.innerHTML = CATEGORY_ICONS[img.dataset.cat] || ''; }, { once: true });
    });
    const bouton = document.getElementById('budget-generate');
    if (!bouton || !bouton.disabled) updateBudgetFootNote();
}

// Clics dans les résultats : onglets, changer une pièce, revenir aux questions.
async function handleBudgetResultClick(e) {
    const box = document.getElementById('budget-result');
    const focusOn = selector => { const el = box && box.querySelector(selector); if (el) el.focus({ preventScroll: true }); };
    if (e.target.closest('[data-cfg-edit]')) {
        setBudgetView('form');
        const back = document.getElementById('budget-back');
        if (back) back.focus({ preventScroll: true });
        return;
    }
    if (e.target.closest('[data-cfg-undo]')) {
        const undo = state.budgetUndo;
        const place = undo ? state.budgetBuilds.indexOf(undo.apres) : -1;
        state.budgetUndo = null;
        if (place < 0) return;
        state.budgetBuilds[place] = undo.avant;
        renderBudgetResult();
        focusOn(`[data-cfg-change="${undo.category}"]`);
        return;
    }
    const tab = e.target.closest('[data-cfg-tab]');
    if (tab) {
        state.budgetIndex = Number(tab.dataset.cfgTab) || 0;
        state.budgetSwap = '';
        renderBudgetResult();
        focusOn(`[data-cfg-tab="${state.budgetIndex}"]`);
        return;
    }
    const change = e.target.closest('[data-cfg-change]');
    if (change) {
        const category = change.dataset.cfgChange;
        state.budgetSwap = state.budgetSwap === category ? '' : category;
        state.budgetSwapInfo = '';
        renderBudgetResult();
        focusOn(`[data-cfg-change="${category}"]`);
        return;
    }
    const pick = e.target.closest('[data-cfg-pick]');
    if (pick) {
        const category = pick.dataset.cfgCat;
        const id = pick.dataset.cfgPick;
        const build = currentBudgetBuild();
        if (stockDirect) {
            // Le stock de la nouvelle pièce est relu avant de la mettre dans la config.
            box.querySelectorAll('[data-cfg-pick]').forEach(b => { b.disabled = true; });
            const nom = pick.querySelector('.cfg-swap-delta');
            if (nom) nom.textContent = 'Stock…';
            try { await stockVerif.relire([id]); } catch { /* le serveur ne répond pas : la date du relevé reste affichée */ }
            build.engine.ctx.forget(id);
        }
        const index = state.budgetBuilds.indexOf(build);
        if (index < 0) return;
        const next = swapPart(build, category, id);
        if (next === build) {
            state.budgetSwap = category;
            state.budgetSwapInfo = 'Cette pièce n\'est plus en stock, ou son stock ne peut pas être vérifié. Choisis-en une autre.';
            renderBudgetResult();
            return;
        }
        state.budgetBuilds[index] = next;
        state.budgetUndo = { avant: build, apres: next, category, delta: Math.round((next.total - build.total) * 100) / 100 };
        state.budgetSwap = '';
        renderBudgetResult();
        focusOn(pick.hasAttribute('data-cfg-size') ? '[data-cfg-size][aria-pressed="true"]' : `[data-cfg-change="${category}"]`);
    }
}

// Flèches gauche / droite pour passer d'une config à l'autre au clavier.
function handleBudgetResultKey(e) {
    const tab = e.target.closest && e.target.closest('[data-cfg-tab]');
    if (!tab || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    e.preventDefault();
    const count = state.budgetBuilds.length;
    const next = (Number(tab.dataset.cfgTab) + (e.key === 'ArrowRight' ? 1 : count - 1)) % count;
    const target = document.querySelector(`#budget-result [data-cfg-tab="${next}"]`);
    if (target) target.click();
}

function applyBudgetBuild() {
    const build = currentBudgetBuild();
    if (!build) return;
    const avant = lireSelection();
    viderSelection();
    build.parts.forEach(part => {
        const rows = getRows(part.category);
        if (rows[0]) rows[0].dataset.productId = part.product.id;
        // Garde la boutique choisie par l'assistant : le total reste le même dans le panier.
        state.basketOverrides[part.product.id] = offerIdentity(part.offer);
    });
    if (build.profile && DISCORD_USAGES[build.profile]) state.discordUsage = build.profile;
    updateUI();
    setBudgetPanel(false);
    montrerConfigPlacee(build, avant);
}

// Garde la sélection de la page pour pouvoir la remettre.
function lireSelection() {
    const lignes = [...document.querySelectorAll('.component-row[data-category]')]
        .filter(row => row.dataset.productId || row.dataset.manual)
        .map(row => ({ category: row.dataset.category, productId: row.dataset.productId || '', manual: row.dataset.manual || '' }));
    return { lignes, overrides: { ...state.basketOverrides }, usage: state.discordUsage };
}

function viderSelection() {
    document.querySelectorAll('.component-row[data-category]').forEach(row => { clearRowSelection(row); });
    MULTI_CATEGORIES.forEach(category => {
        const slots = document.getElementById(category + '-slots');
        if (slots) slots.innerHTML = '';
    });
    state.basketOverrides = {};
}

function remettreSelection(selection) {
    viderSelection();
    selection.lignes.forEach(ligne => {
        const row = getRows(ligne.category).find(r => !r.dataset.productId && !r.dataset.manual) || addExtraRow(ligne.category);
        if (!row) return;
        if (ligne.productId) row.dataset.productId = ligne.productId;
        if (ligne.manual) row.dataset.manual = ligne.manual;
    });
    MULTI_CATEGORIES.forEach(renumberExtras);
    state.basketOverrides = { ...selection.overrides };
    state.discordUsage = selection.usage;
    updateUI();
}

// Après « Utiliser cette config » : on dit ce qui s'est passé et quoi faire ensuite.
function montrerConfigPlacee(build, avant) {
    const box = document.getElementById('cfg-applied');
    if (!box) return;
    state.avantAssistant = avant;
    const etape = document.getElementById('etape');
    if (etape && !etape.classList.contains('probleme')) etape.hidden = true;
    box.innerHTML = `<p><strong>Ta config est en place : ${build.parts.length} pièces, ${escapeHtml(formatPrice(build.total))} livré.</strong> Dernière étape : ouvre les liens et achète les pièces. Tu peux encore changer chaque pièce ci-dessous.</p>
        <div class="cfg-applied-actions">
            <button type="button" class="btn btn-select" data-applied="acheter">Voir où acheter</button>
            <button type="button" class="cfg-edit" data-applied="assistant">Revoir les configs</button>
            <button type="button" class="cfg-edit" data-applied="annuler">${avant.lignes.length ? 'Remettre mes pièces d\'avant' : 'Annuler'}</button>
        </div>`;
    box.hidden = false;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function handleAppliedClick(e) {
    const btn = e.target.closest('[data-applied]');
    if (!btn) return;
    if (btn.dataset.applied === 'acheter') {
        allerVers(document.getElementById('ou-acheter'));
        return;
    }
    if (btn.dataset.applied === 'assistant') {
        // Le clic ferme l'assistant s'il vient d'ailleurs : on l'ouvre juste après.
        setTimeout(() => { setBudgetPanel(true); setBudgetMode('auto'); focusResultat(); }, 0);
        return;
    }
    if (state.avantAssistant) remettreSelection(state.avantAssistant);
    state.avantAssistant = null;
    const box = document.getElementById('cfg-applied');
    if (box) box.hidden = true;
}
/* ============================================
   ASSISTANT : ANALYSER MA CONFIG
   ============================================ */

const OWN_PRICES_STORAGE_KEY = 'helpconfig_own_prices_v1';

function loadOwnPrices() {
    try {
        const raw = localStorage.getItem(OWN_PRICES_STORAGE_KEY);
        const data = raw ? JSON.parse(raw) : null;
        state.ownPrices = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch (e) {
        state.ownPrices = {};
    }
}

function saveOwnPrices() {
    try {
        localStorage.setItem(OWN_PRICES_STORAGE_KEY, JSON.stringify(state.ownPrices));
    } catch (e) {
        // Stockage local indisponible : les prix repérés restent en mémoire.
    }
}

// Bascule entre « Un PC complet » et « Améliorer ma config » dans l'assistant.
function setBudgetMode(mode) {
    const next = mode === 'mine' ? 'mine' : 'auto';
    if (next !== state.budgetMode) montrerErreur('');
    state.budgetMode = next;
    document.querySelectorAll('.budget-mode').forEach(btn => {
        const active = btn.dataset.budgetMode === next;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.tabIndex = active ? 0 : -1;
    });
    document.querySelectorAll('[data-budget-mode-panel]').forEach(panel => {
        panel.hidden = panel.dataset.budgetModePanel !== next;
    });
    const mineRun = document.getElementById('budget-mine-run');
    if (mineRun) mineRun.hidden = next !== 'mine';
    setBudgetView(next === 'auto' && currentBudgetBuild() ? 'result' : 'form');
    if (next === 'mine') {
        updateMineStatus();
        const selection = getSelectionFromRows();
        const hasItems = Object.values(selection).some(list => list && list.length);
        const result = document.getElementById('budget-mine-result');
        if (hasItems && result && result.hidden) analyzeOwnBuild();
    }
}

function updateSelectionProgress(selection) {
    const bar = document.getElementById('config-progress-bar');
    const text = document.getElementById('config-progress-text');
    if (!bar && !text) return;
    const sel = selection || getSelectionFromRows();
    const filled = CATEGORY_ORDER.filter(category => sel[category] && sel[category].length).length;
    if (bar) bar.style.width = `${Math.round(filled / CATEGORY_ORDER.length * 100)}%`;
    if (text) {
        text.textContent = filled === 0
            ? 'Aucune pièce choisie pour le moment.'
            : `${filled} pièce${filled > 1 ? 's' : ''} sur ${CATEGORY_ORDER.length}`;
    }
}

/* ============================================
   PARCOURS : par où commencer, et quoi faire ensuite
   ============================================ */

const PIECES_SIMPLES = {
    cpu: 'le processeur', gpu: 'la carte graphique', motherboard: 'la carte mère', ram: 'la mémoire',
    storage: 'le SSD', psu: 'l\'alimentation', case: 'le boîtier', cooling: 'le refroidissement'
};

// Une phrase d'aide en haut de la fenêtre de choix.
const CONSEILS = {
    cpu: 'Le cerveau du PC. Commence par lui : la carte mère et la mémoire en dépendent. Pour jouer, garde surtout du budget pour la carte graphique.',
    gpu: 'Elle affiche les images. Pour jouer, mets ici la plus grosse part de ton budget. Pour Internet et les documents, tu peux souvent t\'en passer.',
    motherboard: 'Elle relie toutes les pièces. Un modèle simple suffit souvent. Regarde s\'il y a le Wi-Fi si tu n\'as pas de câble.',
    ram: 'Prends 16 Go au minimum, 32 Go pour être tranquille. Un kit de 2 barrettes est plus rapide qu\'une seule.',
    storage: 'Il garde Windows, tes jeux et tes fichiers. 1 To est le choix le plus courant. Un gros jeu prend souvent autour de 100 Go.',
    psu: 'Elle donne le courant. Choisis d\'abord la carte graphique : le site calcule ensuite la puissance conseillée.',
    case: 'La boîte du PC. Prends celle qui te plaît, avec une façade qui laisse passer l\'air.',
    cooling: 'Il refroidit le processeur. Certains processeurs sont vendus avec un ventilateur : regarde leur fiche avant d\'en acheter un.'
};

// Pièces dont on peut parfois se passer.
const FACULTATIF = {
    gpu: 'Tu peux t\'en passer seulement si ton processeur sait afficher l\'image tout seul : regarde sa fiche.',
    cooling: 'Tu peux t\'en passer seulement si ton processeur est vendu avec son ventilateur : regarde sa fiche.'
};

function setupParcours(modal) {
    // Une config déjà commencée : on n'affiche pas l'accueil le temps du chargement.
    const sauvee = readSavedBuild();
    const lien = new URLSearchParams(location.search);
    const vide = !sauvee.ids.length && !sauvee.manual.length && !lien.get('config') && !lien.get('custom');
    document.body.classList.toggle('config-vide', vide);

    const pieces = document.getElementById('depart-pieces');
    if (pieces) pieces.addEventListener('click', () => pieceSuivante(modal, new Set()));
    const passer = document.getElementById('guide-passer');
    if (passer) passer.addEventListener('click', () => {
        const guide = state.guide;
        if (!guide) return;
        guide.add(state.modal.category);
        closeModal(modal);
        pieceSuivante(modal, guide);
    });
    const etape = document.getElementById('etape');
    if (etape) etape.addEventListener('click', e => {
        if (e.target.closest('[data-etape="choisir"]')) pieceSuivante(modal, new Set());
        if (e.target.closest('[data-etape="acheter"]')) allerVers(document.getElementById('ou-acheter'));
        if (e.target.closest('[data-etape="probleme"]')) allerVers(document.getElementById('warning-list').parentElement);
    });
    const autres = document.getElementById('autres-actions');
    if (autres) {
        autres.addEventListener('click', e => { if (e.target.closest('button')) autres.open = false; });
        document.addEventListener('click', e => { if (autres.open && !autres.contains(e.target)) autres.open = false; });
        autres.addEventListener('keydown', e => {
            if (e.key !== 'Escape' || !autres.open) return;
            autres.open = false;
            autres.querySelector('summary').focus();
        });
    }
    // Lien direct depuis une autre page : configurateur.html#assistant
    if (location.hash === '#assistant') {
        setTimeout(() => { setBudgetPanel(true); setBudgetMode('auto'); }, 0);
    }
}

function allerVers(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: animations() ? 'smooth' : 'auto', block: 'start' });
    el.focus({ preventScroll: true });
}

// Choix guidé : ouvre la prochaine pièce vide. « guide » contient les pièces passées.
function pieceSuivante(modal, guide) {
    const selection = getSelectionFromRows();
    const category = CATEGORY_ORDER.find(c => !guide.has(c) && !(selection[c] && selection[c].length));
    const row = category && getRows(category)[0];
    if (!row) {
        allerVers(document.getElementById('etape'));
        return;
    }
    state.guide = guide;
    openModal(modal, category, row);
}

function montrerGuide() {
    const barre = document.getElementById('guide-barre');
    if (!barre) return;
    barre.hidden = !state.guide;
    if (!state.guide) return;
    const selection = getSelectionFromRows();
    const total = basketCostSummary(Object.values(selection).flat()).total;
    document.getElementById('guide-texte').textContent = `Pièce ${CATEGORY_ORDER.indexOf(state.modal.category) + 1} sur ${CATEGORY_ORDER.length}${total > 0 ? ` · ${formatPrice(total)} déjà choisis` : ''}`;
}

// Dit toujours quoi faire ensuite, au-dessus de la liste.
function updateParcours(selection, filled) {
    document.body.classList.toggle('config-vide', filled === 0);
    const box = document.getElementById('etape');
    if (!box) return;
    const placee = document.getElementById('cfg-applied');
    if (filled === 0 && placee) placee.hidden = true;
    const erreurs = filled ? computeErrors(selection).length : 0;
    const manque = CATEGORY_ORDER.find(c => !(selection[c] && selection[c].length));
    let html = '';
    if (erreurs) {
        html = `<p><strong>Attention : ${erreurs > 1 ? `${erreurs} problèmes` : 'des pièces ne vont pas ensemble'}.</strong> Change une pièce avant d'acheter.</p>
            <button type="button" class="btn btn-select" data-etape="probleme">Voir le problème</button>`;
    } else if (placee && !placee.hidden) {
        html = ''; // l'encadré « Ta config est en place » dit déjà quoi faire
    } else if (filled === CATEGORY_ORDER.length - 1 && FACULTATIF[manque]) {
        html = `<p><strong>Presque fini : il reste ${PIECES_SIMPLES[manque]}.</strong> ${FACULTATIF[manque]}</p>
            <div class="etape-boutons"><button type="button" class="btn btn-select" data-etape="choisir">Choisir ${PIECES_SIMPLES[manque]}</button>
            <button type="button" class="cfg-edit" data-etape="acheter">Je n'en ai pas besoin</button></div>`;
    } else if (filled && manque) {
        html = `<p><strong>Étape suivante : ${PIECES_SIMPLES[manque]}.</strong> Il reste ${CATEGORY_ORDER.length - filled} pièce${CATEGORY_ORDER.length - filled > 1 ? 's' : ''} à choisir.</p>
            <button type="button" class="btn btn-select" data-etape="choisir">Choisir ${PIECES_SIMPLES[manque]}</button>`;
    } else if (filled) {
        html = `<p><strong>Ton PC est complet.</strong> Les pièces vont ensemble. Il te reste à les acheter.</p>
            <button type="button" class="btn btn-select" data-etape="acheter">Voir où acheter</button>`;
    }
    box.hidden = !html;
    box.classList.toggle('probleme', erreurs > 0);
    // Les prix se relisent tout seuls : on ne redessine que si le texte change, pour garder le focus.
    if (box.dataset.vu !== html) { box.dataset.vu = html; box.innerHTML = html; }
    document.querySelectorAll('.component-row[data-category]').forEach(row => {
        row.classList.toggle('suivante', filled > 0 && !erreurs && row.dataset.category === manque && !row.classList.contains('extra-slot'));
    });
}

function updateMineStatus() {
    const el = document.getElementById('budget-mine-status');
    if (!el) return;
    const selection = getSelectionFromRows();
    const items = Object.values(selection).flat();
    const categories = CATEGORY_ORDER.filter(category => selection[category] && selection[category].length).length;
    el.textContent = items.length
        ? `${categories}/8 catégories choisies (${items.length} pièce${items.length > 1 ? 's' : ''}). Clique sur « Chercher mieux ».`
        : 'Tu n\'as pas encore choisi de pièce.';
}

// Indicateur de performance par catégorie pour comparer deux pièces (remplacement).
function ownPerfScore(product) {
    const p = product || {};
    switch (p.category) {
        case 'cpu': return Number(p.perfScore) || 0;
        case 'gpu': return Number(p.perfScore) || 0;
        case 'ram': return (Number(p.capacityGo) || 0) * 1000 + ((Number(p.modules) || 1) >= 2 ? 500 : 0) + Math.min(Number(p.speed) || 0, 6400) / 100;
        case 'storage': return (Number(p.capacityGo) || 0) * 1000 + (p.interface === 'NVMe' ? 600000 : 0);
        case 'motherboard': return 1000 + (WIFI_BOARD_RE.test(String(p.name || '')) ? 300 : 0) + (Number(p.maxMemoryGo) || 0) / 10 + (String(p.formFactor || '') === 'ATX' ? 50 : 0);
        case 'psu': return (Number(p.wattage) || 0) * 10 + (PSU_EFFICIENCY_RANK[p.efficiency] || 1) * 100;
        case 'case': return (Number(p.maxGpuLength) || 0) + (Number(p.maxCoolerHeight) || 0) / 2 + (SILENT_CASE_RE.test(String(p.name || '')) ? 60 : 0);
        case 'cooling': return (Number(p.tdpRating) || 0) * 10 + (p.coolerType === 'aio' ? 5 : 0);
        default: return 0;
    }
}

// Offres en stock d'un produit (7 jours au plus), une par marchand, les mieux classées d'abord.
function ownBestOffersFor(product, nowMs) {
    const third = document.getElementById('budget-third');
    const byMerchant = new Map();
    budgetUsableOffers(getOffers(product.id), nowMs, { allowMarketplace: !!(third && third.checked) })
        .forEach(({ o }) => { if (!byMerchant.has(o.merchant)) byMerchant.set(o.merchant, o); });
    return [...byMerchant.values()];
}

function ownCheapestOfferFor(product, nowMs) {
    const list = ownBestOffersFor(product, nowMs);
    if (!list.length) return null;
    let best = list[0];
    let bestCost = budgetOfferCost(best);
    list.forEach(offer => {
        const cost = budgetOfferCost(offer);
        if (cost.rank < bestCost.rank) { best = offer; bestCost = cost; }
    });
    return { offer: best, cost: bestCost };
}

// Meilleur plan d'achat pour la sélection : un seul port par boutique, port partagé compris.
function ownOffersPlan(allProducts) {
    const nowMs = Date.now();
    const originals = new Map();
    const synth = offer => {
        // Petit malus (vendeur tiers, attente, prix ancien) pour comparer. Il n'est jamais affiché.
        const cost = budgetOfferCost(offer, nowMs);
        const copy = { ...offer, price: Math.round((cost.rank - cost.ship) * 100) / 100 };
        originals.set(copy, offer);
        return copy;
    };
    const entries = [];
    allProducts.forEach(product => {
        if (!product || product.manual) return;
        const candidates = ownBestOffersFor(product, nowMs).map(synth);
        if (!candidates.length) return;
        entries.push({ product, base: candidates[0], candidates });
    });
    if (!entries.length) return { chosen: new Map(), items: 0, shipping: 0, total: 0, savings: 0, detail: new Map() };
    const result = optimizeBasketOffers(entries.map(e => e.base), entries.map(e => e.candidates), BUDGET_SHIPPING_FALLBACK);
    const chosen = new Map();
    const shipEntries = [];
    let items = 0;
    entries.forEach((entry, index) => {
        const offer = originals.get(result.selection[index]) || originals.get(entry.base) || null;
        if (!offer) return;
        const cost = budgetOfferCost(offer);
        chosen.set(entry.product.id, { offer, cost });
        items += Number(offer.price) || 0;
        shipEntries.push({ live: true, offer });
    });
    const shipping = budgetShippingFor(shipEntries);
    return {
        chosen,
        items: Math.round(items * 100) / 100,
        shipping: shipping.total,
        total: Math.round((items + shipping.total) * 100) / 100,
        savings: Math.round((Number(result.savings) || 0) * 100) / 100,
        detail: shipping.detail
    };
}

// Alternatives compatibles avec le reste de la sélection : une moins chère, une plus performante.
function ownAlternativesFor(product, selection, baseErrors, nowMs, plan) {
    const category = product.category;
    const current = plan.chosen.get(product.id) || null;
    const currentCompare = current ? current.cost.total : (Number(product.price) || 0);
    const curPerf = ownPerfScore(product);
    const selectedIds = new Set(Object.values(selection).flat().map(p => p && p.id));
    const base = {};
    CATEGORY_ORDER.forEach(key => { base[key] = [...(selection[key] || [])]; });
    const pool = [];
    state.products.forEach(candidate => {
        if (!candidate || candidate.category !== category || candidate.id === product.id || selectedIds.has(candidate.id)) return;
        if (category === 'ram' && String(candidate.formFactor || '').toUpperCase() === 'SODIMM') return;
        if (category === 'storage' && BUDGET_LOW_END_STORAGE_RE.test(String(candidate.name || ''))) return;
        if (category === 'case' && candidate.specsPartial) return;
        const found = ownCheapestOfferFor(candidate, nowMs);
        const price = found ? Number(found.offer.price) || 0 : (Number(candidate.price) || 0);
        if (!(price > 0)) return;
        pool.push({ product: candidate, offer: found ? found.offer : null, price, compare: found ? found.cost.total : price, perf: ownPerfScore(candidate) });
    });
    const compatibleCache = new Map();
    const isCompatible = item => {
        if (!compatibleCache.has(item.product.id)) {
            const test = {};
            CATEGORY_ORDER.forEach(key => { test[key] = [...base[key]]; });
            let replaced = false;
            test[category] = test[category].map(p => {
                if (!replaced && p && p.id === product.id) { replaced = true; return item.product; }
                return p;
            });
            compatibleCache.set(item.product.id, replaced && computeErrors(test).every(message => baseErrors.includes(message)));
        }
        return compatibleCache.get(item.product.id);
    };
    // Moins cher : au moins 5 % (et 1 €) d'économie, avec des performances au moins égales à la pièce actuelle.
    // Une alternative moins chère ne doit jamais faire perdre en performance.
    let cheaper = null;
    pool.filter(item => !(curPerf > 0) || item.perf >= curPerf)
        .sort((a, b) => a.compare - b.compare).slice(0, 200).forEach(item => {
        if (!(item.compare <= currentCompare * 0.95 - 1)) return;
        const saving = Math.round((currentCompare - item.compare) * 100) / 100;
        if (saving < 1) return;
        if (!cheaper || saving > cheaper.saving - 0.001 || (Math.abs(saving - cheaper.saving) <= 0.001 && item.perf > cheaper.perf)) {
            if (isCompatible(item)) cheaper = { ...item, saving };
        }
    });
    // Plus performant : au moins 8 % de mieux, pour au plus 10 % (et 5 €) de plus.
    let better = null;
    const maxCompare = ['psu', 'case', 'cooling'].includes(category) ? currentCompare * 1.15 + 10 : currentCompare * 1.10 + 5;
    pool.slice().sort((a, b) => b.perf - a.perf || a.compare - b.compare).slice(0, 120).forEach(item => {
        if (!(item.perf >= curPerf * 1.08 + (curPerf > 0 ? 0 : 1))) return;
        if (!(item.compare <= maxCompare)) return;
        if (!better || item.perf > better.perf + 0.001 || (Math.abs(item.perf - better.perf) <= 0.001 && item.compare < better.compare)) {
            if (isCompatible(item)) better = item;
        }
    });
    return { cheaper, better };
}

function analyzeOwnBuild(opts) {
    const box = document.getElementById('budget-mine-result');
    if (!box) return;
    const selection = getSelectionFromRows();
    const allProducts = Object.values(selection).flat();
    updateMineStatus();
    box.hidden = false;
    if (!allProducts.length) {
        box.innerHTML = '<p class="mine-empty">Aucune pièce choisie. Choisis tes pièces dans la page (boutons « Choisir » ou « Ajouter par lien »), puis clique sur « Améliorer ma config ».</p>';
        return;
    }
    const nowMs = Date.now();
    const errors = computeErrors(selection);
    const warnings = computeWarnings(selection);
    const plan = ownOffersPlan(allProducts);
    const ordered = allProducts.slice().sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category));
    const partsHtml = ordered.map(product => {
        const planned = plan.chosen.get(product.id) || null;
        const bestTotal = planned ? planned.cost.total : (Number(product.price) || 0);
        const shipText = !planned ? '' : (planned.cost.shipEstimated ? `port estimé ${formatPrice(planned.cost.ship)}` : (planned.cost.ship === 0 ? 'port inclus' : `port ${formatPrice(planned.cost.ship)}`));
        const offer = planned ? planned.offer : null;
        const merchantLabel = offer ? offer.merchant + (offerSellerIsDirect(offer) ? '' : ` (${offer.seller || 'vendeur tiers'})`) : '';
        const merchantHtml = offer
            ? (offer.url ? `<a href="${escapeHtml(offer.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(merchantLabel)}</a>` : escapeHtml(merchantLabel))
            : '';
        const bestLine = product.manual
            ? '<span class="mine-best-none">Composant ajouté à la main : pas de relevé automatique.</span>'
            : (planned
                ? `<span class="mine-best-label">Meilleur prix relevé :</span> ${merchantHtml} à <strong>${escapeHtml(formatPrice(planned.offer.price))}</strong>${shipText ? ` <span class="mine-ship">(${escapeHtml(shipText)})</span>` : ''}${planned.offer.stale ? ` <span class="cfg-age old">prix ${escapeHtml(formatOfferAge(planned.offer.ageH))}, à revérifier</span>` : ''}`
                : `<span class="mine-best-none">Aucune offre en stock relevée depuis moins de 7 jours : prix indicatif ${escapeHtml(formatPrice(bestTotal))}.</span>`);
        const ownPrice = Number(state.ownPrices[product.id]);
        let ownLine = '';
        if (Number.isFinite(ownPrice) && ownPrice > 0) {
            const diff = Math.round((ownPrice - bestTotal) * 100) / 100;
            if (diff > 0.5) ownLine = `<p class="mine-own-note mine-own-good">Tu peux économiser ${escapeHtml(formatPrice(diff))} en passant par le meilleur relevé ci-dessus.</p>`;
            else if (diff < -0.5) ownLine = `<p class="mine-own-note mine-own-low">Ton prix est ${escapeHtml(formatPrice(Math.abs(diff)))} sous notre meilleur relevé : vérifie le vendeur, la garantie et la date du prix.</p>`;
            else ownLine = '<p class="mine-own-note">Ton prix correspond à notre meilleur relevé.</p>';
        }
        const value = state.ownPrices[product.id] != null ? escapeHtml(String(state.ownPrices[product.id])) : '';
        const alts = product.manual ? { cheaper: null, better: null } : ownAlternativesFor(product, selection, errors, nowMs, plan);
        const referenceCompare = planned ? planned.cost.total : (Number(product.price) || 0);
        const altItems = [];
        if (alts.cheaper) altItems.push({ ...alts.cheaper, kind: 'Moins cher', tag: `− ${formatPrice(alts.cheaper.saving)}`, cls: 'cheaper' });
        if (alts.better) {
            const extra = Math.round((alts.better.compare - referenceCompare) * 100) / 100;
            altItems.push({ ...alts.better, kind: 'Plus performant', tag: extra > 0.5 ? `+ ${formatPrice(extra)}` : 'même prix', cls: 'better' });
        }
        const altHtml = altItems.map(alt => `<div class="mine-alt ${alt.cls}">
                <span class="mine-alt-kind">${alt.kind}</span>
                <span class="mine-alt-name">${escapeHtml(alt.product.name)}</span>
                <span class="mine-alt-price">${escapeHtml(formatPrice(alt.price))}${alt.offer ? ` chez ${escapeHtml(alt.offer.merchant)}` : ' (prix indicatif)'}${alt.offer && alt.offer.stale ? ', à revérifier' : ''} <span class="mine-alt-tag">${escapeHtml(alt.tag)}</span></span>
                <button type="button" class="btn mine-alt-apply" data-mine-apply="${escapeHtml(alt.product.id)}" data-mine-from="${escapeHtml(product.id)}">Remplacer</button>
            </div>`).join('');
        return `<li class="mine-part">
            <div class="mine-part-head">
                <span class="mine-part-cat">${escapeHtml(CATEGORY_LABELS[product.category] || product.category)}</span>
                <span class="mine-part-name">${escapeHtml(product.name)}</span>
            </div>
            <p class="mine-best">${bestLine}</p>
            <label class="mine-price-field">Ton prix repéré (facultatif)
                <input type="number" inputmode="decimal" min="0" step="1" placeholder="${bestTotal ? Math.round(bestTotal) : ''}" value="${value}" data-mine-price="${escapeHtml(product.id)}">
            </label>
            ${ownLine}
            ${altHtml ? `<div class="mine-alts">${altHtml}</div>` : ''}
        </li>`;
    }).join('');
    const shopNames = [...plan.detail.keys()];
    const compatHtml = errors.length || warnings.length
        ? `<div class="mine-compat ${errors.length ? 'has-errors' : ''}">
            <h4 class="mine-section-title">Compatibilité de ta config</h4>
            ${errors.length ? `<ul class="mine-errors">${errors.map(e => `<li>${escapeHtml(e)}</li>`).join('')}</ul>` : ''}
            ${warnings.length ? `<ul class="mine-warnings">${warnings.map(w => `<li>${escapeHtml(w)}</li>`).join('')}</ul>` : ''}
        </div>`
        : '<p class="mine-compat-ok">✓ Aucune erreur de compatibilité détectée sur les pièces du catalogue.</p>';
    const covered = plan.chosen.size;
    box.innerHTML = `<div class="mine-plan">
            <div class="mine-plan-head"><strong>Meilleurs prix pour ta config</strong><span>${covered} pièce${covered > 1 ? 's' : ''} avec un prix relevé${plan.total > 0 ? ` · total ${escapeHtml(formatPrice(plan.total))} port compris (articles ${escapeHtml(formatPrice(plan.items))} + port ${escapeHtml(formatPrice(plan.shipping))})` : ''}</span></div>
            ${plan.savings >= 0.5 ? `<p class="mine-plan-savings">En optimisant les boutiques (port partagé compris) chez ${escapeHtml(String(shopNames.length))} boutique${shopNames.length > 1 ? 's' : ''} (${escapeHtml(shopNames.join(', '))}), tu économises ${escapeHtml(formatPrice(plan.savings))}.</p>` : (shopNames.length ? `<p class="mine-plan-shops">Boutiques : ${escapeHtml(shopNames.join(', '))}.</p>` : '')}
        </div>
        ${compatHtml}
        <ul class="mine-parts">${partsHtml}</ul>
        <p class="mine-footnote">Prix issus des offres en stock relevées depuis moins de 7 jours. Au-delà de 24 h, le prix est marqué « à revérifier ». Vendeurs directs, sauf si tu acceptes les vendeurs tiers dans les réglages. Les alternatives sont compatibles avec le reste de ta sélection ; une alternative « Moins cher » garde des performances au moins égales à la pièce actuelle, et « Remplacer » l'applique directement à ta configuration. Vérifie toujours le prix et la fiche chez le marchand avant d'acheter.</p>`;
    if (!opts || !opts.keepScroll) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

function applyMineAlternative(btn) {
    const newId = btn && btn.dataset ? btn.dataset.mineApply : '';
    const oldId = btn && btn.dataset ? btn.dataset.mineFrom : '';
    const alt = state.productById.get(newId);
    if (!alt) return;
    const row = getRows(alt.category).find(r => r.dataset.productId === oldId);
    if (!row) return;
    row.dataset.productId = newId;
    delete row.dataset.manual;
    updateUI();
    analyzeOwnBuild({ keepScroll: true });
}

function setOwnPrice(input) {
    if (!input) return;
    const id = input.dataset.minePrice;
    const raw = String(input.value || '').trim().replace(',', '.');
    const value = Math.round(Number(raw) * 100) / 100;
    if (!raw || !Number.isFinite(value) || value <= 0) delete state.ownPrices[id];
    else state.ownPrices[id] = value;
    saveOwnPrices();
    analyzeOwnBuild({ keepScroll: true });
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
        box.innerHTML = '<p class="basket-empty">Choisis des pièces : les boutiques et les liens d\'achat s\'affichent ici.</p>';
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
                ? `<a class="basket-merchant" href="${escapeHtml(best.url)}" target="_blank" rel="noopener noreferrer">Voir chez ${escapeHtml(best.merchant)}</a>`
                : `<span class="basket-merchant">${escapeHtml(best.merchant)}</span>`;
            const seller = !offerSellerIsDirect(best)
                ? `<span class="basket-seller">Vendeur tiers : ${escapeHtml(best.seller || best.merchant)}</span>` : '';
            const stale = best.stale
                ? `<span class="basket-seller basket-stale">Prix périmé (${escapeHtml(formatOfferAge(best.ageH))})</span>` : '';
            buy = `${merchant}${seller}${stale}<span class="basket-price">${escapeHtml(formatPrice(best.price))}</span>`;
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
        ? '<button type="button" class="btn-reset-basket" id="reset-basket-choices">Prendre le prix le plus bas pour chaque pièce</button>' : '';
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
        <div class="basket-total"><span>Total avec la livraison</span><strong>${escapeHtml(formatPrice(total))}</strong></div>
        <button type="button" class="btn-copy-basket" id="copy-basket">Copier la liste d'achat</button>
        <details class="basket-detail"><summary>Comment c'est calculé ?</summary><p class="basket-note">${baseNote} Frais de port : un seul envoi par boutique, publié par la boutique ou estimé à ${escapeHtml(formatPrice(BUDGET_SHIPPING_FALLBACK))} quand elle ne le publie pas, déjà ajouté au total. Vendeur et code promo affichés quand connus.</p></details>`;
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
    'AliExpress': '🇫🇷', 'TopAchat': '🇫🇷', 'Galaxus': '🇫🇷', 'Cdiscount': '🇫🇷', 'Fnac': '🇫🇷',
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
        const parts = [`**${discordCategoryLabel(product)}:** ${linked}`, rounded ? `${rounded}€` : 'prix à vérifier'];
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
            <p>Choisis ${missing.join(' et ')} : HelPConfig estime la consommation en jeu et au pic, puis l'alimentation conseillée, pour jouer et pour un usage intensif.</p></div>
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
            msg = `Ton alimentation de ${w} W est à l'aise, même pour un usage intensif.`;
        } else if (w >= est.adviseWatts) {
            msg = `Ton alimentation de ${w} W est bien pour jouer. Pour un usage intensif, prends plutôt ${est.intensiveWatts} W.`;
        } else if (w >= est.minimumWatts) {
            cls = 'warn';
            icon = '!';
            msg = `Ton alimentation de ${w} W est au minimum. Pour la sécurité, prends plutôt ${est.adviseWatts} W.`;
        } else {
            cls = 'bad';
            icon = '✕';
            msg = `Ton alimentation de ${w} W est insuffisante : il faut au moins ${est.minimumWatts} W pour cette configuration (pic estimé à ${est.peakWatts} W).`;
        }
        currentHtml = `<p class="psu-current ${cls}"><span class="psu-current-icon">${icon}</span><span>${msg}</span></p>`;
    }

    const charge = (watts, alim) => Math.round(watts / alim * 100);
    box.innerHTML = `<div class="psu-grid">
            <div class="psu-card moderate">
                <span class="psu-card-badge">Conseillé</span>
                <h4>Pour jouer en sécurité</h4>
                <div class="psu-rec">${est.adviseWatts} W</div>
                <p>Au pic, le PC demande <strong>${est.peakWatts} W</strong> : ${charge(est.peakWatts, est.adviseWatts)} % de charge.${est.brandWatts ? ` Le minimum donné par la marque de la carte graphique est ${est.brandWatts} W.` : ''}</p>
            </div>
            <div class="psu-card intensive">
                <span class="psu-card-badge">Usage intensif</span>
                <h4>Rendu, streaming, PC à fond</h4>
                <div class="psu-rec">${est.intensiveWatts} W</div>
                <p>Au pic : ${charge(est.peakWatts, est.intensiveWatts)} % de charge. L'alimentation chauffe moins, et il reste de la place pour une plus grosse carte plus tard.</p>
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
        <p class="analyzer-note">Estimation : le processeur compte pour ce que ce modèle consomme en jeu (mesures de tests indépendants) et au maximum (limite d'AMD ou d'Intel, ou mesure de test quand elle est plus juste). Carte graphique : valeur de la marque. Reste du PC : 60 W. La puissance conseillée est en général une taille au-dessus du minimum de Nvidia ou d'AMD, et une taille de plus pour un usage intensif. <a href="/documentation.html#alimentation">Méthode détaillée dans la documentation</a>.</p>`;
}

/* ============================================
   UTILITAIRES
   ============================================ */

// Trier une liste demande plusieurs fois les mêmes offres : elles sont gardées le temps du calcul en cours,
// puis oubliées (petits PC et téléphones : la liste s'ouvre bien plus vite).
let offresLues = null;
const oublierOffres = () => { offresLues = null; };

function getOffers(productId) {
    const brutes = state.offers && Array.isArray(state.offers[productId]) ? state.offers[productId] : null;
    if (!brutes) return [];
    if (!offresLues) { offresLues = new Map(); setTimeout(oublierOffres, 0); }
    let lu = offresLues.get(productId);
    if (!lu || lu.brutes !== brutes) {
        lu = { brutes, offres: lireOffres(brutes), meilleure: undefined };
        offresLues.set(productId, lu);
    }
    return lu.offres;
}

function lireOffres(brutes) {
    const list = brutes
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
                variant: offerVariantNote(o),
                aLaMain: !!o.aLaMain,
                stock: o.stock !== false,
                updatedAt
            };
        })
        // Offres sans lien direct vers la page d'achat (ex. vendeur tiers E.Leclerc) : jamais affichées.
        .filter(o => offerHasDirectBuyLink(o));
    return sortOffers(list, Date.now());
}


function getBestOffer(productId) {
    const offres = getOffers(productId);
    const lu = offresLues && offresLues.get(productId);
    if (!lu) return pickBestOffer(offres, Date.now());
    if (lu.meilleure === undefined) lu.meilleure = pickBestOffer(offres, Date.now());
    return lu.meilleure;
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
// (en stock), sinon la meilleure offre habituelle. Un prix ancien reste marqué « périmé » dans le panier.
function getBasketOffer(product) {
    if (!product || product.manual) return null;
    const id = typeof product === 'string' ? product : product.id;
    const key = state.basketOverrides[id];
    if (key) {
        const chosen = getOffers(id).find(o => o.stock && offerIdentity(o) === key);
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

// Total du panier : prix des articles + un seul frais de port par boutique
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

// Nombre de barrettes : d'abord ce qu'écrit la boutique choisie, sinon le catalogue. 0 = inconnu.
function barrettesDe(product) {
    if (!product || product.manual) return 0;
    return ramSticks(getBasketOffer(product)) || Number(product.modules) || 0;
}

function barrettesTexte(capacite, nombre) {
    const go = Number(capacite) || 0;
    const n = Number(nombre) || 0;
    return go && n ? `${n} × ${go / n} Go` : '';
}

function specsText(p) {
    switch (p.category) {
        case 'cpu':
            return `${p.socket} · ${p.tdp} W · RAM ${p.ramTypes.join(' / ')}`;
        case 'gpu':
            return `${p.tdp} W · ${p.length} mm de long${Number(p.vramGo) > 0 ? ` · ${p.vramGo} Go` : ''}`;
        case 'motherboard':
            return `${p.socket} · ${p.ramType} · ${p.formFactor}`;
        case 'ram':
            return `${String(p.formFactor || 'DIMM').toUpperCase() === 'SODIMM' ? 'SODIMM (portable)' : 'DIMM (PC fixe)'} · ${p.type} · ${p.capacityGo} Go (${barrettesTexte(p.capacityGo, p.modules) || 'nombre de barrettes non précisé'}) · ${p.speed} MT/s`;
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
                ? ['Ventirad', dimValue(p.heightMm) != null ? `${p.heightMm} mm` : 'hauteur non publiée', Number(p.tdpRating) > 0 ? `jusqu'à ${p.tdpRating} W` : 'puissance non publiée'].join(' · ')
                : `Watercooling ${p.radiatorMm} mm · jusqu'à ${p.tdpRating} W`;
        default:
            return '';
    }
}

// Formats préparés une seule fois : en créer un par prix est très lent.
const PRIX_ROND = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const PRIX_CENTIMES = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const JOUR_MOIS = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit' });
const ordreNoms = new Intl.Collator('fr').compare;

function formatPrice(value) {
    const number = Number(value) || 0;
    return (Number.isInteger(number) ? PRIX_ROND : PRIX_CENTIMES).format(number) + ' €';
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
            if (offer && offer.merchant && !offer.aLaMain) merchantCounts.set(offer.merchant, (merchantCounts.get(offer.merchant) || 0) + 1);
        });
    });
    const merchants = [...merchantCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')).map(([name]) => name);
    if (latest && merchants.length) {
        const names = merchants.length > 1 ? `${merchants.slice(0, -1).join(', ')} et ${merchants[merchants.length - 1]}` : merchants[0];
        note.textContent = `Prix relevés automatiquement le ${formatDateTime(latest)} chez ${merchants.length} boutique${merchants.length > 1 ? 's' : ''} : ${names}. Vendeur et frais de port affichés quand la boutique les publie ; vérifie toujours le prix chez le marchand avant achat. Les codes promo sont dans « Où acheter », non déduits des prix.`;
        note.classList.add('live');
    } else if (latest) {
        note.textContent = `Prix relevés automatiquement le ${formatDateTime(latest)}. Vendeur et frais de port affichés quand la boutique les publie ; vérifie toujours le prix chez le marchand avant achat. Les codes promo sont dans « Où acheter », non déduits des prix.`;
        note.classList.add('live');
    } else {
        note.textContent = 'Prix relevés chez les boutiques suivies. Vendeur et frais de port affichés quand la boutique les publie ; vérifie toujours le prix chez le marchand avant achat. Les codes promo sont dans « Où acheter », non déduits des prix.';
        note.classList.remove('live');
    }
    updateFreshnessBanner();
}

// État des marchands (public/data/health.json, écrit par le relevé) : silencieux si absent.
function loadHealth() {
    return lireDonnees('health')
        .then(data => {
            state.health = data && typeof data === 'object' ? data : null;
            if (state.health && state.health.updatedAt) state.healthStamp = state.health.updatedAt;
            renderMerchantHealth();
        })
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
    box.innerHTML = `<details class="merchant-health-details"><summary>État des boutiques</summary><p>${updated ? `Dernier passage : ${escapeHtml(updated)}. ` : ''}${paused.length ? `Boutiques en pause : ${names}.` : 'Aucune boutique en pause au dernier passage.'}</p></details>`;
}

// Bandeau discret quand le dernier relevé a plus de 2 h.
function updateFreshnessBanner() {
    const banner = document.getElementById('freshness-banner');
    if (!banner) return;
    // Serveur privé : les prix sont relus en continu, on dit où on en est.
    if (prixDirectActif()) {
        const total = { recents: 0, tous: 0 };
        Object.values(state.offers).flat().forEach(o => { if (o && !o.aLaMain) { total.tous++; if (!offerIsStale(o)) total.recents++; } });
        banner.hidden = false;
        banner.textContent = `Prix relus en continu : ${total.recents.toLocaleString('fr-FR')} sur ${total.tous.toLocaleString('fr-FR')} ont moins de 24 h. Les autres viennent surtout de boutiques qui refusent la lecture automatique, ou seront relus bientôt.`;
        return;
    }
    const latest = [state.updatedAt, state.offersUpdatedAt].filter(Boolean).sort().pop();
    const t = latest ? new Date(latest).getTime() : NaN;
    if (!Number.isFinite(t)) { banner.hidden = true; return; }
    const ageH = (Date.now() - t) / 36e5;
    // Le relevé en ligne tourne toutes les 6 h, parfois avec un peu de retard.
    if (ageH > 12) {
        banner.hidden = false;
        banner.textContent = `Relevé des prix en pause. Derniers prix connus au ${formatDateTime(latest)} (relevé il y a ${Math.max(1, Math.round(ageH))} h).`;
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
    'mo', 'mb', 'noir', 'blanc',
    // Termes multilingues (espagnol, allemand, anglais) et qualificatifs fréquents dans les URL de boutiques
    'tarjeta', 'grafica', 'grafico', 'placa', 'base', 'madre', 'fuente', 'alimentacion', 'caja', 'torre',
    'refrigeracion', 'liquida', 'liquido', 'disipador', 'ventilador', 'memoria', 'procesador', 'ordenador',
    'grafikkarte', 'mainboard', 'motherboard', 'netzteil', 'gehause', 'gehaeuse', 'kuhler', 'kuehler',
    'kuhlung', 'kuehlung', 'arbeitsspeicher', 'festplatte', 'prozessor', 'geforce', 'radeon', 'nvidia',
    'amd', 'intel', 'graphics', 'card', 'power', 'supply', 'cpu', 'gpu', 'ram', 'case', 'cooler', 'fan',
    'fans', 'aio', 'nvme', 'sata', 'pcie', 'ddr', 'ddr4', 'ddr5', 'wifi', 'wi', 'fi', 'rgb', 'argb', 'bluetooth',
    'negro', 'negra', 'blanco', 'blanca', 'schwarz', 'weiss', 'white', 'black', 'red', 'rouge', 'rot',
    'silver', 'silber', 'argent', 'grey', 'gray', 'grau', 'gris', 'color', 'couleur', 'farbe', 'edicion',
    'neu', 'new', 'nuevo', 'nueva', 'original', 'genuine', 'officiel', 'official', 'comprar', 'buy', 'kaufen',
    'shop', 'store', 'tienda', 'boutique', 'online', 'en', 'ligne', 'livraison', 'envio', 'versand',
    'gratis', 'gratuit', 'free', 'stock', 'disponible', 'dispo', 'promo', 'offer', 'angebot', 'oferta',
    'meilleur', 'mejor', 'beste', 'best', 'top', 'vente', 'venta', 'verkauf', 'sale', 'pas', 'cher', 'barato',
    'billig', 'cheap', 'prix', 'precio', 'preis', 'price', 'euro', 'eur', 'ttc', 'ht', 'tva', 'iva', 'mws',
    'ans', 'jahre', 'years', 'anos', 'garantie', 'garantia', 'garantie', 'warranty', 'ref', 'reference',
    'referencia', 'artikel', 'art', 'article', 'item', 'product', 'producto', 'produkt', 'detail', 'details',
    'fiche', 'page', 'pages', 'index', 'catalog', 'catalogue', 'katalog', 'search', 'recherche', 'busqueda',
    'suche', 'results', 'resultats', 'resultados', 'ergebnisse', 'p', 'id', 'sku', 'ean', 'upc', 'mpn',
    'modele', 'model', 'modelo', 'modell', 'type', 'typ', 'tipo', 'taille', 'size', 'grosse', 'gross', 'grande',
    'petit', 'petite', 'small', 'large', 'grand', 'mini', 'micro', 'max', 'pro', 'plus', 'ultra', 'super',
    'v2', 'v3', 'rev', 'revision', 'gen', 'generation', 'generacion', 'neuf', 'occasion', 'used', 'refurb',
    'reconditionne', 'reacondicionado', 'gebraucht', 'pack', 'lot', 'set', 'bundle', 'combo', 'trio', 'duo',
    'solo', 'single', 'double', 'dual', 'quad', 'channel', 'canal', 'kanal', 'x2', 'x3', 'x4', '2x', '3x', '4x'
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
    'galaxus.fr': 'Galaxus',
    'fnac.com': 'Fnac',
    'cdiscount.com': 'Cdiscount',
    'boulanger.com': 'Boulanger',
    'darty.com': 'Darty',
    'leclerc.fr': 'E.Leclerc',
    'carrefour.fr': 'Carrefour',
    'auchan.fr': 'Auchan',
    'ebay.fr': 'eBay.fr',
    'rakuten.com': 'Rakuten',
    'rakuten.fr': 'Rakuten',
    'coolmod.com': 'Coolmod',
    'neobyte.es': 'Neobyte',
    'wipoid.com': 'Wipoid',
    'pc21.fr': 'PC21',
    'amazon.com': 'Amazon.com',
    'amazon.co.uk': 'Amazon.co.uk',
    'amazon.be': 'Amazon.be',
    'amazon.nl': 'Amazon.nl',
    'amazon.pl': 'Amazon.pl',
    'amazon.se': 'Amazon.se',
    'pccomponentes.pt': 'PcComponentes',
    'aliexpress.com': 'AliExpress',
    'aliexpress.us': 'AliExpress'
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

// Paramètres d'URL qui identifient le produit chez certaines boutiques (le reste est du suivi ou du filtre).
const LINK_PRODUCT_PARAMS = ['sku', 'id', 'product_id', 'productid', 'p', 'pid', 'art', 'artid', 'artikel', 'item', 'itemid', 'item_id', 'code', 'reference', 'ean', 'asin', 'model', 'mpn'];

function canonicalUrlKey(rawUrl) {
    try {
        const url = new URL(rawUrl);
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        const rawPath = decodeURIComponent(url.pathname || '').toLowerCase();
        const asin = rawPath.match(/\/(?:dp|gp\/product|gp\/aw\/d|product|item)\/([a-z0-9]{10})(?:\/|$)/);
        if (host.includes('amazon') && asin) return 'amazon:' + asin[1];
        const path = rawPath.replace(/\/+$/, '').replace(/\.(?:html?|xhtml|shtml|php|aspx?)$/, '');
        // Identifiant produit passé en paramètre (ex. /fiche-produit?sku=12345) : plus fiable que le chemin.
        const params = url.searchParams;
        for (const name of LINK_PRODUCT_PARAMS) {
            const value = params.get(name);
            if (value && /^[a-z0-9_-]{2,40}$/i.test(value.trim())) {
                return `${host}${path}:${name}:${value.trim().toLowerCase()}`;
            }
        }
        return host + path;
    } catch (e) {
        return '';
    }
}

function refTokensFromUrl(rawUrl) {
    try {
        const url = new URL(rawUrl);
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        const path = decodeURIComponent(url.pathname || '').toLowerCase().replace(/\.(?:html?|xhtml|shtml|php|aspx?)$/, '');
        const out = [];
        // Code court type HPIT-756
        (path.match(/[a-z]{2,5}-\d{2,}/g) || []).forEach(token => out.push(host + ':' + token));
        // Codes alphanumériques contenant au moins 3 chiffres (PB00696914, r25088940946, p179356, 1831263, 328170…)
        path.split(/[^a-z0-9]+/).forEach(token => {
            if (token.length >= 4 && (token.match(/\d/g) || []).length >= 3 && !/^\d{4}$/.test(token)) {
                out.push(host + ':' + token);
            }
        });
        // ASIN Amazon (B0… ou ISBN) présent dans le chemin
        const asin = path.match(/\/(?:dp|gp\/product|gp\/aw\/d|product|item)\/([a-z0-9]{10})(?:\/|$)/);
        if (host.includes('amazon') && asin) out.push('amazon:' + asin[1]);
        // Identifiants produit passés en paramètre de requête
        for (const name of LINK_PRODUCT_PARAMS) {
            const value = url.searchParams.get(name);
            if (value && /^[a-z0-9_-]{3,40}$/i.test(value.trim())) out.push(`${host}:${name}:${value.trim().toLowerCase()}`);
        }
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
    const candidates = new Set();
    for (const ref of refTokensFromUrl(rawUrl)) {
        const set = index.refs.get(ref);
        if (!set) continue;
        if (set.size === 1) return [...set][0];
        set.forEach(id => candidates.add(id));
    }
    if (!candidates.size) return null;
    // Plusieurs produits partagent le même code : on garde celui dont le nom ressemble le plus au lien.
    const urlTokens = linkSlugTokens(rawUrl);
    if (!urlTokens.length) return null;
    const scored = [...candidates]
        .map(id => ({ id, score: linkMatchScore(state.productById.get(id), urlTokens) }))
        .filter(item => item.score > 0)
        .sort((a, b) => b.score - a.score);
    if (!scored.length) return null;
    if (scored.length > 1 && scored[0].score - scored[1].score < 0.05) return null;
    return scored[0].id;
}

function linkTextTokens(text) {
    const raw = normalizeText(text)
        .replace(/×/g, 'x')
        .replace(/(\d+)\s*(go|gb|to|tb)\b/g, '$1 $2')
        .replace(/(\d+)(go|gb|to|tb)\b/g, '$1 $2')
        .replace(/\b(rtx|gtx|rx|arc|ddr|pcie|wifi)(\d[0-9a-z]*)\b/g, '$1 $2')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    if (!raw) return [];
    const out = [];
    raw.split(/\s+/).forEach(token => {
        if (!token || LINK_STOPWORDS.has(token)) return;
        if (/^[a-z]+$/.test(token) && token.length < 2) return;
        // Unités et fréquences : « 16 go » et « 16 gb » deviennent le même jeton.
        if (token === 'gb') token = 'go';
        else if (token === 'tb') token = 'to';
        else if (token === 'g' && /^\d+$/.test(out[out.length - 1] || '')) token = 'go';
        else if (token === 't' && /^\d+$/.test(out[out.length - 1] || '')) token = 'to';
        if (token === 'mhz' || token === 'mt' || token === 's') return;
        if (!out.includes(token)) out.push(token);
    });
    return out;
}

function linkTokenWeight(token) {
    return /\d/.test(token) ? 2.2 : 1;
}

// Score de ressemblance entre un produit et les jetons d'un lien (0 à 1).
function linkMatchScore(product, urlTokens) {
    if (!product || !Array.isArray(urlTokens) || !urlTokens.length) return 0;
    const urlSet = new Set(urlTokens);
    let urlWeight = 0;
    urlTokens.forEach(token => { urlWeight += linkTokenWeight(token); });
    const tokens = [...new Set(linkTextTokens(product.name))];
    if (!tokens.length) return 0;
    let productWeight = 0;
    let matchedWeight = 0;
    let matchedCount = 0;
    let matchedNumeric = 0;
    let urlNumeric = 0;
    urlTokens.forEach(token => { if (/\d/.test(token)) urlNumeric++; });
    tokens.forEach(token => {
        const weight = linkTokenWeight(token);
        productWeight += weight;
        if (urlSet.has(token)) {
            matchedWeight += weight;
            matchedCount++;
            if (/\d/.test(token)) matchedNumeric++;
        }
    });
    if (!matchedCount) return 0;
    // Un lien qui contient une référence chiffrée (5060, 7600, 12400…) doit retrouver ce chiffre dans le produit.
    if (urlNumeric > 0 && matchedNumeric === 0) return 0;
    let score = (2 * matchedWeight) / (productWeight + urlWeight);
    if (urlNumeric > 0) score += 0.06 * (matchedNumeric / urlNumeric);
    return Math.min(1, score);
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
    const results = [];
    state.products.forEach(product => {
        const score = linkMatchScore(product, urlTokens);
        if (score < 0.45) return;
        const matched = linkTextTokens(product.name).filter(token => urlTokens.includes(token)).length;
        results.push({ product, score, matched });
    });
    results.sort((a, b) => b.score - a.score || b.matched - a.matched || a.product.name.localeCompare(b.product.name, 'fr'));
    return results.slice(0, 5);
}

const LINK_CATEGORY_HINTS = [
    ['motherboard', /carte[-_ ]?mere|carte[-_ ]?mère|motherboard|mainboard|placa[-_ ]?(?:base|madre)|tarjeta[-_ ]?madre|\b(?:b650e?|b550|b760|b860|b840|x670e?|x870e?|z790|z890|z690|b660|h610|h810|a620|a520|x570|b450|trx40|trx50|wrx80|wrx90)\b/],
    ['gpu', /carte[-_ ]?graphique|tarjeta[-_ ]?grafica|grafikkarte|graphics[-_ ]?card|geforce|\bradeon\b|\brtx[-_ ]?\d{3,4}\b|\bgtx[-_ ]?\d{3,4}\b|\brx[-_ ]?\d{3,4}\b|\bgpu\b|\barc[-_ ]?[ab]\d{3}\b/],
    ['cpu', /processeur|procesador|prozessor|\bryzen\b|\bcore[-_ ]?i[3579]\b|\bcore[-_ ]?ultra\b|\bultra[-_ ]?[579]\b|\bcpu\b|threadripper/],
    ['ram', /memoire|memoria|arbeitsspeicher|\bram\b|\bddr[345]\b|dimm|barrette/],
    ['storage', /\bssd\b|nvme|\bdisque\b|disco[-_ ]?duro|festplatte|stockage|\bm\.?2\b/],
    ['psu', /alimentation|alimentacion|fuente[-_ ]?de[-_ ]?alimentacion|netzteil|power[-_ ]?supply|\bpsu\b|\b\d{3,4}\s?w\b|80[-_ ]?plus/],
    ['case', /boitier|boîtier|\bcase\b|caja[-_ ]?pc|torre|gehause|gehäuse|chassis/],
    ['cooling', /ventirad|watercooling|refrigeracion|refroidissement|dissipateur|disipador|kuhler|kühler|cooler|\baio\b/]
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

    // Annonce AliExpress déjà saisie : une seule adresse pour plusieurs variantes, la personne choisit.
    const annonceAli = lireLienAnnonce(href);
    const variantes = annonceAli ? state.products.filter(p => p.annonce && p.annonce.url === annonceAli.url) : [];
    if (variantes.length) return { ...base, kind: 'ambiguous', product: null, matches: variantes.map(product => ({ product, score: 1 })) };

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

// Lien AliExpress : propose de séparer les variantes au lieu d'ajouter une seule pièce.
function linkVariantesHtml(ctx) {
    if (!variantesDisponibles() || !estLienAliexpress(ctx.url)) return '';
    return `<p class="link-add-msg">Cette annonce a plusieurs capacités ou kits ?</p>
        <button type="button" class="btn btn-select" data-variantes-ouvrir="" data-variantes-url="${escapeHtml(ctx.url)}">Séparer les variantes AliExpress</button>`;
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
        box.innerHTML = `${linkVariantesHtml(ctx)}<p class="link-add-msg">Plusieurs produits du catalogue correspondent à ce lien. Choisis le bon :</p>
            <div class="link-suggest-list">${items}</div>
            <p class="link-suggest-title">Ce n'est aucun de ces produits ? Ajoute-le à la main :</p>
            ${linkManualFormHtml(ctx)}`;
        return;
    }
    box.innerHTML = `${linkVariantesHtml(ctx)}<p class="link-add-msg">Produit non reconnu automatiquement. Vérifie le lien ou ajoute-le à la main :</p>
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

// Point d'entrée des tests hors navigateur (scripts/test-assistant.mjs) :
// charge les composants et offres en mémoire, puis buildBudgetConfigs(prefs) calcule les variantes sans DOM.
export function __setBudgetTestData(products, offers) {
    state.products = Array.isArray(products) ? products : [];
    state.productById = new Map(state.products.map(p => [p.id, p]));
    state.offers = offers && typeof offers === 'object' ? offers : {};
    oublierOffres();
}

export { buildBudgetConfigs, buildBudgetConfig };
