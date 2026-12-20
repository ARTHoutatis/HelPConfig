// Teste l'accès HTTP et l'extraction JSON-LD sur 2-3 marchands réels, sans écrire de données.
// Usage : node scripts/cloud-access-check.mjs [--only=Infomax,Caseking] [--json] [--strict]
// À lancer une fois en local puis dans GitHub Actions (IP datacenter) avant d'activer un relevé cloud.
import { readFileSync } from 'node:fs';
import { extractOfferFromHtml } from './extract-offer.mjs';

const TARGETS_URL = new URL('./cloud-access-targets.json', import.meta.url);
const targets = JSON.parse(readFileSync(TARGETS_URL, 'utf8')).merchants || [];
const args = process.argv.slice(2);
const jsonOut = args.includes('--json');
const strict = args.includes('--strict');
const onlyArg = args.find(a => a.startsWith('--only='));
const only = onlyArg ? new Set(onlyArg.slice('--only='.length).split(',').map(s => s.trim().toLowerCase()).filter(Boolean)) : null;

const UA = 'HelPConfigBot/1.0 (+https://helpconfig.netlify.app; test acces cloud)';
const TIMEOUT_MS = 15000;
const BLOCK_RE = /(just a moment|cf-chl-|attention required!\s*\|\s*cloudflare|checking your browser|verify you are human|v[ée]rifiez que vous [êe]tes humain|access denied|request blocked|captcha-delivery)/i;

function summarizeOffer(o) {
    return {
        name: String(o.name || '').slice(0, 90),
        price: o.price,
        currency: o.currency,
        availability: o.availability,
        stock: o.stock,
        condition: o.condition,
        seller: o.seller || '',
        shipping: o.shipping,
        freeShipping: !!o.freeShipping,
        image: !!o.image,
        url: o.url || ''
    };
}

async function checkSample(merchant, sample) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(sample.url, {
            redirect: 'follow',
            signal: controller.signal,
            headers: {
                'User-Agent': UA,
                'Accept': 'text/html,application/xhtml+xml',
                'Accept-Language': 'fr-FR,fr;q=0.9'
            }
        });
        const html = await res.text();
        const head = html.slice(0, 12000);
        const challenge = BLOCK_RE.test(head);
        const httpBlocked = [403, 407, 429, 503].includes(res.status);
        const blocked = httpBlocked || challenge;
        let extraction = { source: 'none', offers: [] };
        if (!blocked && res.ok) extraction = extractOfferFromHtml(html, res.url || sample.url);
        const status = blocked ? 'blocked' : (extraction.offers.length ? 'ok' : (res.ok ? 'no_offer' : 'http_error'));
        return {
            merchant: merchant.name,
            domain: merchant.domain,
            productId: sample.productId,
            url: sample.url,
            finalUrl: res.url || sample.url,
            httpStatus: res.status,
            elapsedMs: Date.now() - started,
            bytes: Buffer.byteLength(html),
            blocked,
            blockReason: httpBlocked ? `HTTP ${res.status}` : (challenge ? 'page de défi anti-robot' : ''),
            source: extraction.source,
            offerCount: extraction.offers.length,
            offers: extraction.offers.slice(0, 2).map(summarizeOffer),
            status
        };
    } catch (error) {
        return {
            merchant: merchant.name,
            domain: merchant.domain,
            productId: sample.productId,
            url: sample.url,
            elapsedMs: Date.now() - started,
            error: error.name === 'AbortError' ? `timeout ${TIMEOUT_MS} ms` : error.message,
            blocked: false,
            source: 'none',
            offerCount: 0,
            offers: [],
            status: 'error'
        };
    } finally {
        clearTimeout(timer);
    }
}

const results = [];
for (const merchant of targets) {
    if (only && !only.has(merchant.name.toLowerCase())) continue;
    for (const sample of merchant.samples || []) {
        // 1 requête par domaine dans ce test ; aucune rafale.
        const result = await checkSample(merchant, sample);
        results.push(result);
        if (!jsonOut) {
            const detail = result.error
                ? `erreur : ${result.error}`
                : `HTTP ${result.httpStatus} · ${result.bytes} octets · ${result.source} · ${result.offerCount} offre(s)${result.blockReason ? ' · ' + result.blockReason : ''}`;
            console.log(`[${result.status}] ${result.merchant} (${result.productId}) : ${detail}`);
            for (const o of result.offers) {
                console.log(`    ${o.price} ${o.currency} · stock=${o.stock} (${o.availability}) · port=${o.shipping ?? 'inconnu'} · ${o.name}`);
            }
        }
    }
}

const summary = {
    checkedAt: new Date().toISOString(),
    userAgent: UA,
    total: results.length,
    ok: results.filter(r => r.status === 'ok').length,
    blocked: results.filter(r => r.status === 'blocked').length,
    noOffer: results.filter(r => r.status === 'no_offer').length,
    errors: results.filter(r => r.status === 'error').length,
    results
};

if (jsonOut) console.log(JSON.stringify(summary, null, 2));
else console.log(`Résumé : ${summary.ok}/${summary.total} OK, ${summary.blocked} bloqué(s), ${summary.noOffer} sans offre, ${summary.errors} erreur(s).`);

if (strict && summary.ok === 0) process.exitCode = 1;
