/**
 * HelPConfig - Enregistre les variantes AliExpress saisies à la main (serveur privé seulement).
 *
 * Route /api/variantes-aliexpress, branchée dans vite.config.js.
 * GET : dit que le service existe. POST { annonce, nouvelle } : enregistre. POST { supprimer: id } : retire une annonce.
 * Ce script ne lit jamais AliExpress. Il écrit seulement public/data/variantes-aliexpress.json (et sa copie dans dist/data).
 *
 * Test : bun scripts/test-variantes.mjs
 */
import { readFile, writeFile, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FICHIER_VARIANTES, nettoyerAnnonce, rangerAnnonce } from '../src/pages/variantes-logic.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DIST_DATA_DIR = path.join(ROOT, 'dist', 'data');
const NOTE = 'Annonces AliExpress saisies à la main depuis le configurateur. Un prix null = prix pas encore vu. Aucune lecture automatique.';

class Refus extends Error {}

async function lireDonnees(fichier) {
    if (!existsSync(fichier)) return { annonces: [] };
    const donnees = JSON.parse(await readFile(fichier, 'utf8')); // fichier abîmé : erreur, on n'écrase rien
    if (!Array.isArray(donnees.annonces)) throw new Error('fichier des variantes illisible');
    return donnees;
}

export async function ecrire(fichier, texte) {
    const tmp = `${fichier}.tmp`;
    await writeFile(tmp, texte, 'utf8');
    try { await rename(tmp, fichier); } catch {
        // Windows refuse de remplacer un fichier ouvert ailleurs : on écrit alors dedans.
        try { await writeFile(fichier, texte, 'utf8'); } finally { await rm(tmp, { force: true }).catch(() => {}); }
    }
}

let file = Promise.resolve();

/** Applique une demande. Une seule écriture à la fois. */
export function enregistrer(demande, { dossier = DATA_DIR, miroir = DIST_DATA_DIR } = {}) {
    const tour = file.then(async () => {
        const fichier = path.join(dossier, FICHIER_VARIANTES);
        const donnees = await lireDonnees(fichier);
        let annonces, annonce = null;
        if (demande && typeof demande.supprimer === 'string') {
            annonces = donnees.annonces.filter(a => a.id !== demande.supprimer);
            if (annonces.length === donnees.annonces.length) throw new Refus('Cette annonce n\'existe plus.');
        } else {
            const r = nettoyerAnnonce(demande && demande.annonce);
            if (r.erreur) throw new Refus(r.erreur);
            ({ annonces, annonce } = rangerAnnonce(donnees, r.annonce, { nouvelle: demande.nouvelle === true }));
        }
        const texte = JSON.stringify({ note: NOTE, updatedAt: new Date().toISOString(), annonces }, null, 2) + '\n';
        await ecrire(fichier, texte);
        if (miroir && existsSync(miroir)) await writeFile(path.join(miroir, FICHIER_VARIANTES), texte, 'utf8').catch(() => {});
        return { ok: true, id: annonce ? annonce.id : null };
    });
    file = tour.catch(() => {});
    return tour;
}

function corps(req) {
    return new Promise((resolve, reject) => {
        const morceaux = [];
        let taille = 0;
        req.on('data', m => {
            taille += m.length;
            if (taille > 60000) reject(new Refus('Demande trop longue.'));
            else morceaux.push(Buffer.from(m));
        });
        req.on('end', () => resolve(Buffer.concat(morceaux).toString('utf8')));
        req.on('error', reject);
    });
}

export async function routeVariantes(req, res, dossiers) {
    const repondre = (code, objet) => {
        res.statusCode = code;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(JSON.stringify(objet));
    };
    if (req.method === 'GET') return repondre(200, { disponible: true });
    if (req.method !== 'POST') return repondre(405, { erreur: 'Méthode refusée.' });
    // Seules les pages de ce site peuvent écrire.
    let origine = '';
    try { origine = new URL(req.headers.origin || '').host; } catch { /* origine absente */ }
    if (!origine || origine !== req.headers.host) return repondre(403, { erreur: 'Origine refusée.' });
    try {
        let demande;
        const texte = await corps(req);
        try { demande = JSON.parse(texte); } catch { throw new Refus('Demande illisible.'); }
        return repondre(200, await enregistrer(demande, dossiers));
    } catch (error) {
        if (error instanceof Refus) return repondre(400, { erreur: error.message });
        console.log('Variantes AliExpress : ' + error.message);
        return repondre(500, { erreur: 'Enregistrement impossible. Rien n\'a été changé.' });
    }
}
