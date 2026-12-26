/**
 * HelPConfig - Main JavaScript
 * Gestion de la navigation et interactions
 */
import { fetchJson } from './fetch-retry.js';
import { lireDonnees } from './source-donnees.js';
import { initAmbiance } from './ambiance.js';
import { animations, initBoutonsAnimations, quandAnimationsChangent } from './mouvement.js';
import { initTheme } from './theme.js';

const MOBILE_NAV_QUERY = '(max-width: 820px)';

document.addEventListener('DOMContentLoaded', function() {
    initTheme();
    initAmbiance();
    initBoutonsAnimations();
    initSkipLink();
    initActiveNavLink();
    initMobileNav();
    initDocNavigation();
    initBackToTop();
    initReveal();
    initSommaire();
    initNews();
    initHomeStats();
    initSearchShortcut();
    // Le configurateur (code et données) n'est chargé que sur sa page
    if (document.getElementById('component-modal')) {
        import('./configurateur.js')
            .then(m => m.initConfigurateur())
            .catch(() => {});
    }
});

// Défilement doux seulement si les animations sont en marche.
function scrollBehavior() {
    return animations() ? 'smooth' : 'auto';
}

/**
 * Texte comparable : sans accents, sans majuscules, espaces normalisés.
 */
function foldText(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Lien d'évitement : donne le focus au contenu principal après le saut.
 */
function initSkipLink() {
    document.querySelectorAll('.skip-link').forEach(link => {
        link.addEventListener('click', function() {
            const id = (this.getAttribute('href') || '').replace(/^#/, '');
            const target = id ? document.getElementById(id) : null;
            if (!target) return;
            setTimeout(() => {
                try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
            }, 0);
        });
    });
}

/**
 * Marque le lien de navigation correspondant à la page courante
 * (utile pour les pages qui n'ont pas de lien actif dans le HTML).
 */
function initActiveNavLink() {
    const links = [...document.querySelectorAll('.nav-menu .nav-link')];
    if (!links.length) return;
    const pageOf = url => {
        try {
            const path = new URL(url, location.href).pathname.replace(/\/+$/, '');
            return path.split('/').pop() || 'index.html';
        } catch (e) {
            return '';
        }
    };
    const current = pageOf(location.href);
    const matched = links.find(link => pageOf(link.getAttribute('href')) === current);
    if (!matched) return;
    links.forEach(link => {
        const active = link === matched;
        link.classList.toggle('active', active);
        if (active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    });
}

/**
 * Apparition douce des blocs au défilement (accueil, news et documentation).
 * Le configurateur est un outil : tout y est visible tout de suite.
 */
const A_REVELER = '.section-title, .section-intro, .news-card:not(.news-card-skeleton), .faq-list details, .creator-card, .cta-section .container > *, .doc-table, .doc-steps li';

function initReveal() {
    if (!('IntersectionObserver' in window) || !animations()) return;

    const io = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) {
                entry.target.classList.add('hp-visible');
                io.unobserve(entry.target);
            }
        });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });

    const register = (el) => {
        if (!el || el.dataset.hpReveal) return;
        el.dataset.hpReveal = '1';
        el.classList.add('hp-reveal');
        io.observe(el);
    };

    const scan = () => document.querySelectorAll(A_REVELER).forEach(register);
    scan();
    window.hpRevealScan = scan;
    // Animations coupées en cours de route : tout devient visible.
    const retirer = quandAnimationsChangent(oui => {
        if (oui) return;
        io.disconnect();
        window.hpRevealScan = null;
        document.querySelectorAll('.hp-reveal').forEach(el => el.classList.add('hp-visible'));
        retirer();
    });
}

/**
 * Sommaire des pages de texte : la partie lue est marquée.
 */
function initSommaire() {
    const liens = [...document.querySelectorAll('.sommaire a[href^="#"]')];
    if (!liens.length || !('IntersectionObserver' in window)) return;
    const titres = liens.map(a => document.getElementById(a.getAttribute('href').slice(1)));
    let ici = null;
    const marquer = () => {
        let n = -1;
        titres.forEach((t, i) => { if (t && t.getBoundingClientRect().top < innerHeight * 0.35) n = i; });
        // Tout en bas de page, le dernier titre peut rester trop bas : on le prend quand même.
        if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) n = titres.length - 1;
        const lien = liens[Math.max(0, n)];
        if (lien === ici) return;
        if (ici) ici.removeAttribute('aria-current');
        ici = lien;
        ici.setAttribute('aria-current', 'location');
    };
    let attente = 0;
    addEventListener('scroll', () => { if (!attente) attente = requestAnimationFrame(() => { attente = 0; marquer(); }); }, { passive: true });
    marquer();
}

/**
 * Navigation Mobile - Menu Burger
 */
function initMobileNav() {
    const toggle = document.querySelector('.nav-toggle');
    const menu = document.querySelector('.nav-menu');

    if (!toggle || !menu) return;

    const header = toggle.closest('.header');
    const mq = window.matchMedia ? window.matchMedia(MOBILE_NAV_QUERY) : null;
    const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';

    const focusableItems = () => {
        const items = [toggle, ...menu.querySelectorAll('a[href], button:not([disabled])')];
        return items.filter(el => !el.hidden && el.getClientRects().length > 0);
    };

    const setMenu = (open, opts = {}) => {
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
        menu.classList.toggle('active', open);
        // Empêche la page de défiler derrière le menu plein écran sur mobile.
        document.body.style.overflow = open ? 'hidden' : '';
        if (!open && opts.restoreFocus) toggle.focus();
    };

    toggle.addEventListener('click', function() {
        setMenu(!isOpen());
    });

    // Fermer le menu quand on clique sur un lien
    menu.querySelectorAll('.nav-link').forEach(function(link) {
        link.addEventListener('click', function() {
            setMenu(false);
        });
    });

    // Échap ferme le menu, Tab reste piégé dans le menu ouvert
    document.addEventListener('keydown', function(e) {
        if (!isOpen()) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            setMenu(false, { restoreFocus: true });
            return;
        }
        if (e.key !== 'Tab') return;
        const items = focusableItems();
        if (!items.length) return;
        const index = items.indexOf(document.activeElement);
        if (index === -1) {
            e.preventDefault();
            items[0].focus();
        } else if (e.shiftKey && index === 0) {
            e.preventDefault();
            items[items.length - 1].focus();
        } else if (!e.shiftKey && index === items.length - 1) {
            e.preventDefault();
            items[0].focus();
        }
    });

    // Fermer le menu avec un clic en dehors de l'en-tête
    document.addEventListener('click', function(e) {
        if (!isOpen()) return;
        if (header && !header.contains(e.target)) setMenu(false);
    });

    // Repasser en affichage bureau ferme le menu et libère le défilement.
    const onViewportChange = () => {
        if (isOpen() && mq && !mq.matches) setMenu(false);
    };
    if (mq) {
        if (mq.addEventListener) mq.addEventListener('change', onViewportChange);
        else if (mq.addListener) mq.addListener(onViewportChange);
    }
    window.addEventListener('resize', onViewportChange, { passive: true });
}

/**
 * Navigation Documentation - Onglets
 */
function initDocNavigation() {
    const navLinks = [...document.querySelectorAll('.doc-nav-link')];
    const sections = [...document.querySelectorAll('.doc-section')];

    if (navLinks.length === 0) return;

    const nav = navLinks[0].closest('.doc-nav');
    const initialSection = (navLinks.find(l => l.classList.contains('active')) || navLinks[0]).getAttribute('data-section');

    const writeHash = (targetSection, mode) => {
        if (!history || typeof history[mode + 'State'] !== 'function') return;
        const url = '#' + targetSection;
        if (location.hash === url) return;
        try {
            history[mode + 'State'](mode === 'push' ? { docSection: targetSection } : null, '', url);
        } catch (e) { /* historique indisponible : la section reste affichée */ }
    };

    function activateSection(targetSection, opts = {}) {
        if (!targetSection || !sections.length) return;
        if (!document.getElementById(targetSection)) return;
        // Mettre à jour les liens actifs
        navLinks.forEach(l => {
            const active = l.getAttribute('data-section') === targetSection;
            l.classList.toggle('active', active);
            if (active) l.setAttribute('aria-current', 'true');
            else l.removeAttribute('aria-current');
        });
        // Afficher la section correspondante
        sections.forEach(section => {
            section.classList.toggle('active', section.id === targetSection);
        });
        // Garder la section dans l'URL pour pouvoir la partager, recharger la page ou revenir en arrière
        const mode = opts.history || 'none';
        if (mode === 'push' || mode === 'replace') writeHash(targetSection, mode);
        // Scroll vers le haut sur mobile
        if (opts.scroll !== false && window.innerWidth <= 1024) {
            const content = document.querySelector('.doc-content');
            if (content) content.scrollIntoView({ behavior: scrollBehavior() });
        }
    }

    navLinks.forEach(link => {
        link.addEventListener('click', function(e) {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            activateSection(this.getAttribute('data-section'), { history: 'push' });
        });
    });

    // Flèches haut/bas, Début/Fin dans le sommaire des guides
    if (nav) {
        nav.addEventListener('keydown', function(e) {
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
            const visible = navLinks.filter(link => !link.hidden);
            if (!visible.length) return;
            const index = visible.indexOf(document.activeElement);
            if (index === -1) return;
            let next = index;
            if (e.key === 'ArrowDown') next = (index + 1) % visible.length;
            else if (e.key === 'ArrowUp') next = (index - 1 + visible.length) % visible.length;
            else if (e.key === 'Home') next = 0;
            else if (e.key === 'End') next = visible.length - 1;
            e.preventDefault();
            visible[next].focus();
        });
    }

    // Liens Guide précédent / suivant en bas de chaque section
    const pagerIndex = new Map();
    navLinks.forEach((link, index) => {
        const section = document.getElementById(link.getAttribute('data-section'));
        if (section) pagerIndex.set(section, index);
    });
    pagerIndex.forEach((index, section) => {
        if (section.querySelector('.doc-pager')) return;
        const prevLink = navLinks[index - 1];
        const nextLink = navLinks[index + 1];
        if (!prevLink && !nextLink) return;
        const pager = document.createElement('nav');
        pager.className = 'doc-pager';
        pager.setAttribute('aria-label', 'Guides voisins');
        const makeLink = (link, dir) => {
            const a = document.createElement('a');
            a.href = '#' + link.getAttribute('data-section');
            a.className = 'doc-pager-link doc-pager-' + dir;
            a.innerHTML = '<span class="doc-pager-label">' + (dir === 'prev' ? 'Guide précédent' : 'Guide suivant') + '</span><span class="doc-pager-title">' + escapeHtml(link.textContent.trim()) + '</span>';
            a.addEventListener('click', function(e) {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                activateSection(link.getAttribute('data-section'), { history: 'push' });
                window.scrollTo({ top: 0, behavior: scrollBehavior() });
            });
            return a;
        };
        if (prevLink) pager.appendChild(makeLink(prevLink, 'prev'));
        if (nextLink) pager.appendChild(makeLink(nextLink, 'next'));
        section.appendChild(pager);
    });

    // Liens internes (légendes des schémas) qui changent d'onglet
    document.querySelectorAll('.doc-jump').forEach(link => {
        link.addEventListener('click', function(e) {
            const target = this.getAttribute('data-section');
            if (!target || !document.getElementById(target)) return;
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            activateSection(target, { history: 'push' });
            window.scrollTo({ top: 0, behavior: scrollBehavior() });
        });
    });

    // Ouvrir directement la section demandée dans l'URL (/documentation.html#alimentation)
    const openFromHash = (opts = {}) => {
        const raw = (location.hash || '').replace(/^#/, '');
        let target = raw;
        try { target = decodeURIComponent(raw); } catch (e) { target = raw; }
        const valid = target && document.getElementById(target) && navLinks.some(l => l.getAttribute('data-section') === target);
        if (valid) {
            activateSection(target, { history: opts.replace ? 'replace' : 'none', scroll: opts.scroll });
            return true;
        }
        // Retour à l'adresse sans ancre : on réaffiche le premier guide.
        if (opts.fallback !== false) activateSection(initialSection, { history: 'none', scroll: false });
        return false;
    };
    if (openFromHash({ replace: true, scroll: false })) {
        window.scrollTo({ top: 0 });
    }
    window.addEventListener('hashchange', () => openFromHash());
    window.addEventListener('popstate', () => openFromHash());

    // Recherche dans les guides : filtre les catégories et cherche aussi dans le texte
    const docSearch = document.getElementById('doc-search-input');
    const docSearchNote = document.getElementById('doc-search-note');
    if (docSearch) {
        const entries = navLinks.map(link => {
            const id = link.getAttribute('data-section');
            const section = document.getElementById(id);
            return { link, haystack: foldText(link.textContent + ' ' + (section ? section.textContent : '')) };
        });
        const applyDocSearch = () => {
            const raw = docSearch.value.trim();
            const terms = foldText(raw).split(/\s+/).filter(Boolean);
            let count = 0;
            entries.forEach(entry => {
                const match = !terms.length || terms.every(term => entry.haystack.includes(term));
                entry.link.hidden = !match;
                if (match) count++;
            });
            if (!docSearchNote) return;
            if (!terms.length) {
                docSearchNote.hidden = true;
                docSearchNote.textContent = '';
            } else if (count === 0) {
                docSearchNote.hidden = false;
                docSearchNote.textContent = `Aucun guide ne parle de « ${raw} ».`;
            } else {
                docSearchNote.hidden = false;
                docSearchNote.textContent = `${count} guide${count > 1 ? 's' : ''} trouvé${count > 1 ? 's' : ''}`;
            }
        };
        docSearch.addEventListener('input', applyDocSearch);
        docSearch.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') {
                if (docSearch.value) {
                    e.preventDefault();
                    docSearch.value = '';
                    applyDocSearch();
                }
                return;
            }
            if (e.key === 'ArrowDown') {
                const first = entries.find(entry => !entry.link.hidden);
                if (first) {
                    e.preventDefault();
                    first.link.focus();
                }
                return;
            }
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const first = entries.find(entry => !entry.link.hidden);
            if (!first) return;
            activateSection(first.link.getAttribute('data-section'), { history: 'push' });
        });
        applyDocSearch();
    }
}

function initBackToTop() {
    const btn = document.getElementById('back-to-top');
    if (!btn) return;

    function updateVisibility() {
        const show = window.scrollY > 240;
        btn.classList.toggle('show', show);
        btn.setAttribute('aria-hidden', show ? 'false' : 'true');
        btn.tabIndex = show ? 0 : -1;
    }

    // Au prochain affichage : lire la position tout de suite obligerait à calculer la page deux fois.
    requestAnimationFrame(updateVisibility);
    window.addEventListener('scroll', updateVisibility, { passive: true });
    window.addEventListener('resize', updateVisibility, { passive: true });

    btn.addEventListener('click', function() {
        window.scrollTo({ top: 0, behavior: scrollBehavior() });
        const main = document.getElementById('main-content');
        if (main) {
            try { main.focus({ preventScroll: true }); } catch (e) { /* focus facultatif */ }
        }
    });
}

/**
 * Raccourci « / » : place le curseur dans la recherche de la page (guides ou news).
 */
function initSearchShortcut() {
    const fields = [];
    const docSearch = document.getElementById('doc-search-input');
    const newsSearch = document.querySelector('[data-news-search]');
    if (docSearch) fields.push(docSearch);
    if (newsSearch) fields.push(newsSearch);
    if (!fields.length) return;
    fields.forEach(field => {
        if (!field.getAttribute('aria-keyshortcuts')) field.setAttribute('aria-keyshortcuts', '/');
    });
    document.addEventListener('keydown', function(e) {
        if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
        const active = document.activeElement;
        const tag = active && active.tagName ? active.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || (active && active.isContentEditable)) return;
        const field = fields.find(f => f.getClientRects().length > 0);
        if (!field) return;
        e.preventDefault();
        field.focus();
        if (typeof field.select === 'function') field.select();
    });
}

function initHomeStats() {
    const compEl = document.querySelector('[data-stat="components"]');
    const merchEl = document.querySelector('[data-stat="merchants"]');
    const dateEl = document.querySelector('[data-stat-date]');
    if (!compEl && !merchEl && !dateEl) return;
    const load = url => fetchJson(url, { attempts: 2, delayMs: 250 }).catch(() => null);
    const refresh = () => {
        if (document.hidden) return;
        lireDonnees('stats', { attempts: 2, delayMs: 250 }).catch(() => null).then(stats => {
            if (!stats) return;
            if (compEl && Number.isFinite(stats.components)) compEl.textContent = stats.components.toLocaleString('fr-FR');
            if (merchEl && Number.isFinite(stats.merchants)) merchEl.textContent = stats.merchants.toLocaleString('fr-FR');
            if (dateEl && stats.updatedAt) {
                const d = new Date(stats.updatedAt);
                if (!Number.isNaN(d.getTime())) {
                    dateEl.dateTime = stats.updatedAt.slice(0, 10);
                    dateEl.textContent = d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
                }
            }
            const banner = document.getElementById('freshness-banner');
            if (banner) {
                const t = stats.updatedAt ? new Date(stats.updatedAt).getTime() : NaN;
                const ageH = Number.isFinite(t) ? (Date.now() - t) / 36e5 : NaN;
                if (ageH > 2) {
                    const d = new Date(stats.updatedAt);
                    const label = Number.isNaN(d.getTime()) ? '' : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
                    banner.hidden = false;
                    banner.textContent = `Relevé des prix en pause — derniers prix connus au ${label}.`;
                } else {
                    banner.hidden = true;
                }
            }
        });
    };
    refresh();
    // Les prix sont actualisés en continu : on garde la date et les chiffres à jour
    setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}

function initNews() {
    const homeGrid = document.querySelector('[data-news-home-grid]');
    const list = document.querySelector('[data-news-list]');
    const searchInput = document.querySelector('[data-news-search]');
    const emptyEl = document.querySelector('[data-news-empty]');
    const countEl = document.querySelector('[data-news-count]');

    if (!homeGrid && !list) return;

    fetchJson('/data/news.json', { attempts: 2, delayMs: 250 })
        .then(items => {
            const sorted = [...items].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            if (homeGrid) {
                renderHomeNews(homeGrid, sorted.slice(0, 3));
            }

            if (list) {
                const render = (query) => {
                    const terms = foldText(query).trim().split(/\s+/).filter(Boolean);
                    const filtered = terms.length
                        ? sorted.filter(n => {
                            const haystack = foldText([
                                n.title,
                                n.excerpt,
                                n.content,
                                Array.isArray(n.tags) ? n.tags.join(' ') : ''
                            ].join(' '));
                            return terms.every(term => haystack.includes(term));
                        })
                        : sorted;

                    renderNewsList(list, filtered);

                    if (emptyEl) {
                        emptyEl.style.display = filtered.length ? 'none' : '';
                    }
                    if (countEl) {
                        countEl.textContent = filtered.length === 0
                            ? ''
                            : `${filtered.length} news affichée${filtered.length > 1 ? 's' : ''}${terms.length ? ` sur ${sorted.length}` : ''}`;
                    }

                    if (window.hpRevealScan) window.hpRevealScan();
                };

                const openFromHash = () => {
                    const raw = (location.hash || '').replace(/^#/, '');
                    if (!raw) return;
                    let id = raw;
                    try { id = decodeURIComponent(raw); } catch (e) { id = raw; }
                    if (!/^news-/.test(id)) return;
                    // Une recherche active peut masquer la news demandée : on l'efface d'abord.
                    if (searchInput && searchInput.value) searchInput.value = '';
                    render('');
                    openNewsFromHash(list);
                };

                list.addEventListener('click', function(e) {
                    const btn = e.target.closest('.news-more');
                    if (!btn) return;
                    const target = document.getElementById(btn.getAttribute('aria-controls'));
                    if (!target) return;
                    const open = btn.getAttribute('aria-expanded') === 'true';
                    btn.setAttribute('aria-expanded', open ? 'false' : 'true');
                    btn.textContent = open ? 'Lire la suite' : 'Réduire';
                    const titleEl = btn.closest('.news-card') ? btn.closest('.news-card').querySelector('h3') : null;
                    const title = titleEl ? titleEl.textContent.trim() : '';
                    btn.setAttribute('aria-label', (open ? 'Lire la suite' : 'Réduire') + (title ? ' : ' + title : ''));
                    target.hidden = open;
                });
                window.addEventListener('hashchange', openFromHash);

                render('');
                openFromHash();

                if (searchInput) {
                    searchInput.addEventListener('input', () => render(searchInput.value));
                    searchInput.addEventListener('keydown', function(e) {
                        if (e.key === 'Escape' && searchInput.value) {
                            e.preventDefault();
                            searchInput.value = '';
                            render('');
                        }
                    });
                }
            }
        })
        .catch(() => {
            if (homeGrid) {
                homeGrid.querySelectorAll('.news-card-skeleton').forEach(el => el.remove());
            }
            if (list && emptyEl) {
                emptyEl.textContent = 'Impossible de charger les news pour le moment.';
                emptyEl.style.display = '';
            }
        });
}

function openNewsFromHash(list) {
    if (!list) return;
    const raw = (location.hash || '').replace(/^#/, '');
    if (!raw) return;
    let id = raw;
    try { id = decodeURIComponent(raw); } catch (e) { id = raw; }
    if (!/^news-/.test(id)) return;
    const target = document.getElementById(id);
    if (!target) return;
    document.querySelectorAll('.news-card-target').forEach(card => card.classList.remove('news-card-target'));
    target.classList.add('news-card-target');
    target.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    const more = target.querySelector('.news-more');
    if (more && more.getAttribute('aria-expanded') !== 'true') more.click();
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    try { target.focus({ preventScroll: true }); } catch (e) { /* focus facultatif */ }
}

function renderHomeNews(container, items) {
    const skeletons = container.querySelectorAll('.news-card-skeleton');
    skeletons.forEach(el => el.remove());

    items.forEach(n => {
        const a = document.createElement('a');
        a.className = 'news-card';
        a.href = n.id ? `/news.html#${encodeURIComponent(n.id)}` : '/news.html';

        const tag = (Array.isArray(n.tags) && n.tags.length) ? n.tags[0] : 'news';
        const date = formatNewsDate(n.date);

        a.innerHTML = `
            <div class="news-meta">
                <span class="news-tag">${escapeHtml(tag)}</span>
                <time datetime="${escapeHtml(n.date || '')}">${escapeHtml(date)}</time>
            </div>
            <div>
                <h3>${escapeHtml(n.title || '')}</h3>
                <p>${escapeHtml(n.excerpt || '')}</p>
            </div>
        `;
        container.appendChild(a);
    });

    if (window.hpRevealScan) window.hpRevealScan();
}

function renderNewsList(container, items) {
    container.innerHTML = items.map((n, index) => {
        const tag = (Array.isArray(n.tags) && n.tags.length) ? n.tags[0] : 'news';
        const date = formatNewsDate(n.date);
        const content = typeof n.content === 'string' ? n.content.trim() : '';
        const hasMore = content.length > 0 && content !== (n.excerpt || '').trim();
        const contentId = `news-content-${n.id || date || index}-${index}`.replace(/[^a-zA-Z0-9_-]/g, '-');
        const title = n.title || '';

        return `
            <article class="news-card" id="${escapeHtml(n.id || 'news-' + date)}">
                <div class="news-meta">
                    <span class="news-tag">${escapeHtml(tag)}</span>
                    <time datetime="${escapeHtml(n.date || '')}">${escapeHtml(date)}</time>
                </div>
                <div>
                    <h3>${escapeHtml(title)}</h3>
                    <p>${escapeHtml(n.excerpt || '')}</p>
                    ${hasMore ? `<p class="news-content" id="${escapeHtml(contentId)}" hidden>${escapeHtml(content)}</p>
                    <button type="button" class="news-more" aria-expanded="false" aria-controls="${escapeHtml(contentId)}" aria-label="Lire la suite${title ? ' : ' + escapeHtml(title) : ''}">Lire la suite</button>` : ''}
                </div>
            </article>
        `;
    }).join('');
}

function formatNewsDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' });
}

function escapeHtml(str) {
    return String(str)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}
