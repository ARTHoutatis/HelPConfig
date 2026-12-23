/**
 * HelPConfig - Lecture polie des boutiques (module commun à tous les collecteurs)
 *
 * Règles appliquées à CHAQUE requête vers une boutique :
 * - le robot dit qui il est (HelPConfigBot), il ne se fait jamais passer pour un navigateur ;
 * - robots.txt est lu une fois par site puis respecté ; s'il est illisible, on ne lit pas le site ;
 * - une seule requête à la fois par site, avec une pause entre deux requêtes ;
 * - au premier refus (401, 403, 429, page de vérification), le site est laissé tranquille
 *   pendant 6 h. Aucun second essai par un autre moyen (curl, page mobile, API interne...).
 *
 * Test : bun scripts/test-politesse.mjs
 */

export const UA = 'HelPConfigBot/1.0 (+https://arthoutatis.github.io/HelPConfig/)';
const JETON = 'helpconfigbot';
// Pause plus longue pour un site qui a déjà répondu « trop de demandes » (Alternate, 23/12, à une page toutes les 2,5 s).
const PAUSES_SITES = [[/(^|\.)alternate\.[a-z]+$/, 8000]];
const PAUSE_MS = 1000;                      // pause minimale entre deux requêtes au même site
const PAUSE_MAX_MS = 60000;                 // plafond du Crawl-delay
const ARRET_MS = 6 * 60 * 60 * 1000;        // durée d'arrêt après un refus
const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000;  // robots.txt relu une fois par jour
const ROBOTS_ECHEC_MS = 10 * 60 * 1000;     // robots.txt illisible : nouvel essai après 10 min

// Boutiques lues avant par un contournement (page mobile pour éviter la vérification anti-robot,
// API interne signée). Le relevé automatique est coupé. Leurs offres gardent leur dernière date connue.
const BOUTIQUES_COUPEES = [
    [/^amazon\./i, 'Amazon : lecture automatique coupée (passait par la page mobile pour éviter la vérification)'],
    [/^aliexpress$/i, 'AliExpress : lecture automatique coupée (attend une voie officielle, voir PASSATION section 8)']
];
export function boutiqueCoupee(nom) {
    const ligne = BOUTIQUES_COUPEES.find(([re]) => re.test(String(nom || '')));
    return ligne ? ligne[1] : null;
}

/** Refus de lire : boutique arrêtée, page interdite par robots.txt ou robots.txt illisible. */
export class LectureRefusee extends Error {
    constructor(message, { robots = false, arret = false } = {}) {
        super(message);
        this.name = 'LectureRefusee';
        this.robots = robots; // page interdite par robots.txt
        this.arret = arret;   // boutique arrêtée (refus ou robots.txt illisible)
    }
}

/* ---------- robots.txt ---------- */

export function parseRobots(txt) {
    const groups = [];
    let current = null;
    for (const rawLine of String(txt || '').split(/\r?\n/)) {
        const line = rawLine.replace(/#.*$/, '').trim();
        const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
        if (!m) continue;
        const key = m[1].toLowerCase();
        const val = m[2].trim();
        if (key === 'user-agent') {
            if (!current || current.rules.length || current.delay != null) {
                current = { agents: [], rules: [], delay: null };
                groups.push(current);
            }
            current.agents.push(val.toLowerCase());
        } else if (current && (key === 'allow' || key === 'disallow')) {
            if (val) current.rules.push({ allow: key === 'allow', pattern: val });
        } else if (current && key === 'crawl-delay') {
            const n = Number(val.replace(',', '.'));
            if (Number.isFinite(n) && n >= 0) current.delay = n;
        }
    }
    return groups;
}

function groupesPour(groups) {
    const precis = groups.filter(g => g.agents.some(a => a && a !== '*' && a.split('/')[0].trim() === JETON));
    return precis.length ? precis : groups.filter(g => g.agents.includes('*'));
}

export function robotsFor(groups) {
    return groupesPour(groups).flatMap(g => g.rules);
}

function ruleMatches(pattern, pathname) {
    const anchored = pattern.endsWith('$');
    const p = anchored ? pattern.slice(0, -1) : pattern;
    const re = new RegExp('^' + p.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
    return re.test(pathname);
}

// La règle la plus longue gagne ; à longueur égale, « Allow » gagne (RFC 9309).
export function robotsAllows(rules, urlStr) {
    let u;
    try { u = new URL(urlStr); } catch { return false; }
    const p = u.pathname + u.search;
    let best = null;
    for (const r of rules) {
        if (!ruleMatches(r.pattern, p)) continue;
        if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
    }
    return best ? best.allow : true;
}

const robotsCache = new Map(); // origine -> { promesse, fin }

async function lireRobots(origin) {
    try {
        const res = await fetch(`${origin}/robots.txt`, {
            redirect: 'follow', signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA, accept: 'text/plain,*/*;q=0.5' }
        });
        const txt = await res.text();
        if (res.ok) {
            const groups = parseRobots(txt);
            const delais = groupesPour(groups).map(g => g.delay).filter(d => d != null);
            return { rules: robotsFor(groups), delayMs: delais.length ? Math.max(...delais) * 1000 : 0, lisible: true };
        }
        // Pas de robots.txt (404, 410...) : tout est permis. Refus (401, 403, 429) ou panne (5xx) : on ne lit pas.
        if (res.status < 500 && ![401, 403, 429].includes(res.status)) return { rules: [], delayMs: 0, lisible: true };
        return { rules: [], delayMs: 0, lisible: false, raison: `robots.txt illisible (HTTP ${res.status})` };
    } catch (error) {
        return { rules: [], delayMs: 0, lisible: false, raison: `robots.txt illisible (${error.message})` };
    }
}

export async function robotsDe(url) {
    const { origin } = new URL(url);
    const garde = robotsCache.get(origin);
    if (garde && garde.fin > Date.now()) return garde.promesse;
    const entree = { promesse: lireRobots(origin), fin: Date.now() + ROBOTS_TTL_MS };
    robotsCache.set(origin, entree);
    const robots = await entree.promesse;
    if (!robots.lisible) entree.fin = Date.now() + ROBOTS_ECHEC_MS;
    return robots;
}

/* ---------- Refus et pages de vérification ---------- */

const DEFI_RE = /(just a moment|cf-chl-|attention required!|checking your browser|verify you are human|v[ée]rifiez que vous [êe]tes humain|access denied|request blocked|acc[èe]s refus[ée]|captcha-delivery)/i;
const DEFI_PETITE_PAGE_RE = /(px-captcha|datadome|awswaf|x5sec|_____tmd_____)/i;

// Les noms d'outils anti-robot sont aussi cités dans de vraies fiches : ils ne comptent que sur une page courte.
export function pageDeVerification(html) {
    const texte = String(html || '');
    return DEFI_RE.test(texte.slice(0, 12000)) || (texte.length < 30000 && DEFI_PETITE_PAGE_RE.test(texte));
}

const arrets = new Map(); // hôte -> { fin, raison }

function arretDe(host) {
    const a = arrets.get(host);
    if (!a) return null;
    if (a.fin > Date.now()) return a;
    arrets.delete(host);
    return null;
}

function arreter(host, raison) {
    if (!arretDe(host)) console.log(`   ⏹ ${host} : ${raison}. On n'insiste pas, nouvel essai dans 6 h.`);
    arrets.set(host, { fin: Date.now() + ARRET_MS, raison });
    return new LectureRefusee(`${host} arrêté : ${raison}`, { arret: true });
}

/* ---------- Lecture ---------- */

const files = new Map(); // hôte -> { suite, prochain }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Lit une adresse en respectant les règles ci-dessus.
 * Réponse : { status, ok, url, headers, bytes, text }. Lance LectureRefusee si la lecture n'est pas permise.
 */
export async function lire(url, { accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', method = 'GET', body = null, headers = {}, timeoutMs = 25000, pauseMs = PAUSE_MS } = {}) {
    const { host } = new URL(url);
    const file = files.get(host) || { suite: Promise.resolve(), prochain: 0 };
    files.set(host, file);
    const tour = file.suite.then(async () => {
        const arret = arretDe(host);
        if (arret) throw new LectureRefusee(`${host} arrêté : ${arret.raison}`, { arret: true });
        const robots = await robotsDe(url);
        if (!robots.lisible) throw new LectureRefusee(`${host} : ${robots.raison}`, { arret: true });
        if (!robotsAllows(robots.rules, url)) throw new LectureRefusee(`robots.txt interdit cette page (${host})`, { robots: true });
        const attente = file.prochain - Date.now();
        if (attente > 0) await sleep(attente);
        try {
            const res = await fetch(url, {
                method, body, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs),
                headers: { accept, 'accept-language': 'fr-FR,fr;q=0.9,en;q=0.6', ...headers, 'user-agent': UA }
            });
            const bytes = new Uint8Array(await res.arrayBuffer());
            if ([401, 403, 429].includes(res.status)) throw arreter(host, `refus HTTP ${res.status}`);
            const estTexte = !/^(image|video|audio|font)\//i.test(res.headers.get('content-type') || '');
            const text = estTexte ? new TextDecoder('utf-8').decode(bytes) : '';
            if (estTexte && pageDeVerification(text)) throw arreter(host, 'page de vérification anti-robot');
            return { status: res.status, ok: res.ok, url: res.url || url, headers: res.headers, bytes, text };
        } finally {
            const pauseSite = (PAUSES_SITES.find(([re]) => re.test(host)) || [0, 0])[1];
            file.prochain = Date.now() + Math.max(pauseMs, pauseSite, Math.min(robots.delayMs, PAUSE_MAX_MS));
        }
    });
    file.suite = tour.catch(() => {});
    return tour;
}

/** Page HTML : { html, url }, ou null si elle est illisible, refusée ou vide (jamais d'exception). */
export async function lirePage(url, options = {}) {
    try {
        const page = await lire(url, options);
        return page.ok && page.text.length > 500 ? { html: page.text, url: page.url } : null;
    } catch {
        return null;
    }
}

/** Pour les tests : oublie robots.txt, arrêts et files. */
export function __remiseAZero() {
    robotsCache.clear();
    arrets.clear();
    files.clear();
}
