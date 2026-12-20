import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { findProductImage } from './netlify/functions/link-image.js';

// Adresse publique du site pour canonical, og:url, sitemap et robots.txt.
// Surchargeable au build : VITE_SITE_URL=https://mon-domaine.fr npm run build
const SITE_URL = String(process.env.VITE_SITE_URL || 'https://helpconfig.netlify.app').replace(/\/+$/, '');
const PAGES = [
    { path: '/', changefreq: 'weekly', priority: '1.0' },
    { path: '/configurateur.html', changefreq: 'weekly', priority: '0.9' },
    { path: '/documentation.html', changefreq: 'weekly', priority: '0.8' },
    { path: '/news.html', changefreq: 'weekly', priority: '0.5' }
];

function robotsTxt() {
    return `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
}

function sitemapXml() {
    let lastmod = new Date().toISOString().slice(0, 10);
    try {
        const stats = JSON.parse(readFileSync(resolve(__dirname, 'public/data/stats.json'), 'utf8'));
        if (stats.updatedAt) lastmod = String(stats.updatedAt).slice(0, 10);
    } catch { /* date du jour */ }
    const urls = PAGES.map(p => `  <url>\n    <loc>${SITE_URL}${p.path}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${p.changefreq}</changefreq>\n    <priority>${p.priority}</priority>\n  </url>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

// Même route que la fonction Netlify /api/link-image, disponible en dev et en preview.
function linkImageMiddleware() {
    return async (req, res) => {
        let image = null;
        try {
            const target = new URL(req.url || '/', 'http://localhost').searchParams.get('url') || '';
            if (target) ({ image } = await findProductImage(target));
        } catch (e) {
            image = null;
        }
        res.statusCode = 200;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('cache-control', 'public, max-age=3600');
        res.end(JSON.stringify({ image }));
    };
}

export default defineConfig({
    root: resolve(__dirname, 'src/pages'),
    publicDir: resolve(__dirname, 'public'),
    plugins: [
        {
            name: 'helpconfig-seo',
            transformIndexHtml(html) {
                return html.replaceAll('__SITE_URL__', SITE_URL);
            },
            configureServer(server) {
                server.middlewares.use('/api/link-image', linkImageMiddleware());
                server.middlewares.use('/robots.txt', (req, res) => {
                    res.statusCode = 200;
                    res.setHeader('content-type', 'text/plain; charset=utf-8');
                    res.end(robotsTxt());
                });
                server.middlewares.use('/sitemap.xml', (req, res) => {
                    res.statusCode = 200;
                    res.setHeader('content-type', 'application/xml; charset=utf-8');
                    res.end(sitemapXml());
                });
            },
            configurePreviewServer(server) {
                server.middlewares.use('/api/link-image', linkImageMiddleware());
            },
            closeBundle() {
                try {
                    const dist = resolve(__dirname, 'dist');
                    mkdirSync(dist, { recursive: true });
                    writeFileSync(resolve(dist, 'robots.txt'), robotsTxt(), 'utf8');
                    writeFileSync(resolve(dist, 'sitemap.xml'), sitemapXml(), 'utf8');
                } catch { /* génération facultative */ }
            }
        }
    ],
    build: {
        outDir: resolve(__dirname, 'dist'),
        emptyOutDir: true,
        rollupOptions: {
            input: {
                index: resolve(__dirname, 'src/pages/index.html'),
                documentation: resolve(__dirname, 'src/pages/documentation.html'),
                configurateur: resolve(__dirname, 'src/pages/configurateur.html'),
                news: resolve(__dirname, 'src/pages/news.html'),
                mentions: resolve(__dirname, 'src/pages/mentions-legales.html'),
                confidentialite: resolve(__dirname, 'src/pages/confidentialite.html'),
                aPropos: resolve(__dirname, 'src/pages/a-propos.html')
            }
        }
    }
});
