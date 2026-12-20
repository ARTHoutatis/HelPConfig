/**
 * HelPConfig - Main JavaScript
 * Gestion de la navigation et interactions
 */
import { fetchJson } from './fetch-retry.js';

document.addEventListener('DOMContentLoaded', function() {
    initMobileNav();
    initDocNavigation();
    initBackToTop();
    initReveal();
    initNews();
    initHomeStats();
    // Le configurateur (code et données) n'est chargé que sur sa page
    if (document.getElementById('component-modal')) {
        import('./configurateur.js')
            .then(m => m.initConfigurateur())
            .catch(() => {});
    }
});

/**
 * Apparition douce des blocs au defilement
 */
function initReveal() {
    if (!('IntersectionObserver' in window)) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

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

    const scan = () => {
        document.querySelectorAll('.feature-card, .news-card, .creator-card, .creators-footer, .cta-section .container, .doc-figure, .doc-callout, .doc-table, .doc-steps li, .config-section, .config-summary, .config-warnings, .config-basket').forEach(register);
    };

    scan();
    window.hpRevealScan = scan;
}

/**
 * Navigation Mobile - Menu Burger
 */
function initMobileNav() {
    const toggle = document.querySelector('.nav-toggle');
    const menu = document.querySelector('.nav-menu');
    
    if (!toggle || !menu) return;
    
    const setMenu = (open) => {
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
        menu.classList.toggle('active', open);
    };

    toggle.addEventListener('click', function() {
        setMenu(toggle.getAttribute('aria-expanded') !== 'true');
    });
    
    // Fermer le menu quand on clique sur un lien
    const links = menu.querySelectorAll('.nav-link');
    links.forEach(function(link) {
        link.addEventListener('click', function() {
            setMenu(false);
        });
    });

    // Fermer le menu avec Échap ou un clic en dehors de l'en-tête
    document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
            setMenu(false);
            toggle.focus();
        }
    });
    document.addEventListener('click', function(e) {
        if (toggle.getAttribute('aria-expanded') !== 'true') return;
        const header = toggle.closest('.header');
        if (header && !header.contains(e.target)) setMenu(false);
    });
}

/**
 * Navigation Documentation - Onglets
 */
function initDocNavigation() {
    const navLinks = document.querySelectorAll('.doc-nav-link');
    const sections = document.querySelectorAll('.doc-section');
    
    if (navLinks.length === 0) return;

    function activateSection(targetSection) {
        if (!targetSection || !sections.length) return;
        // Mettre à jour les liens actifs
        navLinks.forEach(l => l.classList.toggle('active', l.getAttribute('data-section') === targetSection));
        // Afficher la section correspondante
        sections.forEach(section => {
            section.classList.toggle('active', section.id === targetSection);
        });
        // Garder la section dans l'URL pour pouvoir la partager ou recharger la page
        if (location.hash !== '#' + targetSection && history.replaceState) {
            history.replaceState(null, '', '#' + targetSection);
        }
        // Scroll vers le haut sur mobile
        if (window.innerWidth <= 1024) {
            const content = document.querySelector('.doc-content');
            if (content) content.scrollIntoView({ behavior: 'smooth' });
        }
    }

    navLinks.forEach(link => {
        link.addEventListener('click', function(e) {
            e.preventDefault();
            activateSection(this.getAttribute('data-section'));
        });
    });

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
                e.preventDefault();
                activateSection(link.getAttribute('data-section'));
                window.scrollTo({ top: 0, behavior: 'smooth' });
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
            e.preventDefault();
            activateSection(target);
            window.scrollTo({ top: 0, behavior: 'smooth' });
        });
    });

    // Ouvrir directement la section demandée dans l'URL (/documentation.html#alimentation)
    const openFromHash = () => {
        const target = (location.hash || '').replace('#', '');
        if (target && document.getElementById(target) && document.querySelector(`.doc-nav-link[data-section="${target}"]`)) {
            activateSection(target);
            return true;
        }
        return false;
    };
    if (openFromHash()) {
        window.scrollTo({ top: 0 });
    }
    window.addEventListener('hashchange', openFromHash);

    // Recherche dans les guides : filtre les catégories et cherche aussi dans le texte
    const docSearch = document.getElementById('doc-search-input');
    const docSearchNote = document.getElementById('doc-search-note');
    if (docSearch) {
        const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const entries = [...navLinks].map(link => {
            const id = link.getAttribute('data-section');
            const section = document.getElementById(id);
            return { link, haystack: fold(link.textContent + ' ' + (section ? section.textContent : '')) };
        });
        const applyDocSearch = () => {
            const raw = docSearch.value.trim();
            const q = fold(raw);
            let count = 0;
            entries.forEach(entry => {
                const match = !q || entry.haystack.includes(q);
                entry.link.hidden = !match;
                if (match) count++;
            });
            if (!docSearchNote) return;
            if (!q) {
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
        docSearch.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const first = entries.find(entry => !entry.link.hidden);
            if (!first) return;
            activateSection(first.link.getAttribute('data-section'));
            if (window.innerWidth <= 1024) {
                const content = document.querySelector('.doc-content');
                if (content) content.scrollIntoView({ behavior: 'smooth' });
            }
        });
        applyDocSearch();
    }
}

function initBackToTop() {
    const btn = document.getElementById('back-to-top');
    if (!btn) return;

    function updateVisibility() {
        if (window.scrollY > 240) {
            btn.classList.add('show');
        } else {
            btn.classList.remove('show');
        }
    }

    updateVisibility();
    window.addEventListener('scroll', updateVisibility, { passive: true });

    btn.addEventListener('click', function() {
        window.scrollTo({ top: 0, behavior: 'smooth' });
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
        load('/data/stats.json').then(stats => {
            if (!stats) return;
            if (compEl && Number.isFinite(stats.components)) compEl.textContent = String(stats.components);
            if (merchEl && Number.isFinite(stats.merchants)) merchEl.textContent = String(stats.merchants);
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

    if (list) {
        list.addEventListener('click', function (e) {
            const btn = e.target.closest('.news-more');
            if (!btn) return;
            const target = document.getElementById(btn.getAttribute('aria-controls'));
            if (!target) return;
            const open = btn.getAttribute('aria-expanded') === 'true';
            btn.setAttribute('aria-expanded', open ? 'false' : 'true');
            btn.textContent = open ? 'Lire la suite' : 'Réduire';
            target.hidden = open;
        });
        window.addEventListener('hashchange', () => openNewsFromHash(list));
    }

    fetchJson('/data/news.json', { attempts: 2, delayMs: 250 })
        .then(items => {
            const sorted = [...items].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

            if (homeGrid) {
                renderHomeNews(homeGrid, sorted.slice(0, 3));
            }

            if (list) {
                const fold = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
                const render = (query) => {
                    const q = fold(query).trim();
                    const filtered = q
                        ? sorted.filter(n =>
                            fold(n.title).includes(q) ||
                            fold(n.excerpt).includes(q) ||
                            fold(n.content).includes(q) ||
                            fold(Array.isArray(n.tags) ? n.tags.join(' ') : '').includes(q)
                        )
                        : sorted;

                    renderNewsList(list, filtered);

                    if (emptyEl) {
                        emptyEl.style.display = filtered.length ? 'none' : '';
                    }
                    if (countEl) {
                        countEl.textContent = filtered.length === 0
                            ? ''
                            : `${filtered.length} news affichée${filtered.length > 1 ? 's' : ''}${q ? ` sur ${sorted.length}` : ''}`;
                    }

                    if (window.hpRevealScan) window.hpRevealScan();
                };

                render('');
                openNewsFromHash(list);

                if (searchInput) {
                    searchInput.addEventListener('input', () => render(searchInput.value));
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
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const more = target.querySelector('.news-more');
    if (more && more.getAttribute('aria-expanded') !== 'true') more.click();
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
            <div>
                <div class="news-meta">
                    <span class="news-tag">${escapeHtml(tag)}</span>
                    <span>${escapeHtml(date)}</span>
                </div>
                <h3>${escapeHtml(n.title || '')}</h3>
                <p>${escapeHtml(n.excerpt || '')}</p>
            </div>
        `;

        const more = container.querySelector('.news-card-more');
        if (more) {
            container.insertBefore(a, more);
        } else {
            container.appendChild(a);
        }
    });

    if (window.hpRevealScan) window.hpRevealScan();
}

function renderNewsList(container, items) {
    container.innerHTML = items.map(n => {
        const tag = (Array.isArray(n.tags) && n.tags.length) ? n.tags[0] : 'news';
        const date = formatNewsDate(n.date);
        const content = typeof n.content === 'string' ? n.content.trim() : '';
        const hasMore = content.length > 0 && content !== (n.excerpt || '').trim();
        const contentId = `news-content-${n.id || date}`.replace(/[^a-zA-Z0-9_-]/g, '-');

        return `
            <article class="news-card" id="${escapeHtml(n.id || 'news-' + date)}">
                <div>
                    <div class="news-meta">
                        <span class="news-tag">${escapeHtml(tag)}</span>
                        <span>${escapeHtml(date)}</span>
                    </div>
                    <h3>${escapeHtml(n.title || '')}</h3>
                    <p>${escapeHtml(n.excerpt || '')}</p>
                    ${hasMore ? `<p class="news-content" id="${escapeHtml(contentId)}" hidden>${escapeHtml(content)}</p>
                    <button type="button" class="news-more" aria-expanded="false" aria-controls="${escapeHtml(contentId)}">Lire la suite</button>` : ''}
                </div>
            </article>
        `;
    }).join('');
}

function formatNewsDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('fr-FR', { year: 'numeric', month: 'short', day: '2-digit' });
}

function escapeHtml(str) {
    return String(str)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#039;');
}

