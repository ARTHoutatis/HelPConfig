#!/usr/bin/env bun
/**
 * Autopilote HelPConfig : garde le relevé de prix en direct toujours actif.
 * - lance scripts/update-prices.mjs --live (prix, stocks, frais de port, croissance du catalogue) ;
 * - relance le relevé automatiquement s'il s'arrête ou plante (attente 5 s) ;
 * - écrit tout dans logs/live.log (rotation à 5 Mo) ;
 * - les données et photos sont recopiées dans dist/ par update-prices, donc le site servi reste à jour.
 *
 * Utilisation : bun scripts/autopilot.mjs    (ou npm run autopilot)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, appendFileSync, renameSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOG_DIR = path.join(ROOT, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'live.log');
mkdirSync(LOG_DIR, { recursive: true });

function log(message) {
    const line = `[${new Date().toISOString()}] ${message}\n`;
    try { appendFileSync(LOG_FILE, line); } catch { /* journal facultatif */ }
    process.stdout.write(line);
}

function rotateLog() {
    try {
        if (existsSync(LOG_FILE) && statSync(LOG_FILE).size > 5 * 1024 * 1024) renameSync(LOG_FILE, `${LOG_FILE}.1`);
    } catch { /* rotation facultative */ }
}

let child = null;
let stopping = false;
let restarts = 0;

function start() {
    rotateLog();
    // Bun exécute ce fichier : process.execPath est le Bun courant. Sinon, on reprend le Bun de l'environnement.
    const bun = process.versions.bun ? process.execPath : (process.env.FREEBUFF_BUN || 'bun');
    const args = [path.join(ROOT, 'scripts', 'update-prices.mjs'), '--live', ...process.argv.slice(2)];
    child = spawn(bun, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    log(`Autopilote : relevé direct lancé (PID ${child.pid}).`);
    const forward = chunk => {
        const text = chunk.toString();
        try { appendFileSync(LOG_FILE, text); } catch { /* journal facultatif */ }
        process.stdout.write(text);
    };
    child.stdout.on('data', forward);
    child.stderr.on('data', forward);
    child.on('error', error => {
        log(`Autopilote : impossible de lancer le relevé (${error.message}) — nouvel essai dans 5 s.`);
    });
    child.on('exit', (code, signal) => {
        if (stopping) {
            log('Autopilote : relevé arrêté.');
            return;
        }
        restarts++;
        log(`Autopilote : relevé interrompu (${code ?? signal ?? '?'}) — relance dans 5 s (relance n°${restarts}).`);
        setTimeout(start, 5000);
    });
}

function stop() {
    stopping = true;
    if (child && !child.killed) child.kill();
    log('Autopilote : arrêt demandé.');
    setTimeout(() => process.exit(0), 1500);
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
start();
