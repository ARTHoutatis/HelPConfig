/**
 * Récupère un fichier JSON avec un nouvel essai en cas d'échec passager
 * (fichier en cours d'écriture, coupure réseau, erreur serveur temporaire, 429…).
 * Le dernier essai échoué renvoie l'erreur d'origine.
 *
 * Options :
 * - attempts : nombre total d'essais (1 minimum, 3 par défaut) ;
 * - delayMs : attente de base entre deux essais (300 ms par défaut), doublée à chaque essai plafonnée ;
 * - timeoutMs : délai maximal par essai (désactivé par défaut) ;
 * - signal : signal d'annulation externe (AbortSignal), qui arrête aussi les attentes ;
 * - fetchImpl : fonction de récupération injectable (utile pour les tests).
 * Les erreurs 4xx (sauf 408 et 429) ne sont pas réessayées : inutile de redemander un fichier absent.
 */

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const MAX_BACKOFF_MS = 5000;

function statusError(status) {
    const error = new Error('HTTP ' + (status == null ? '?' : status));
    error.status = status == null ? 0 : status;
    return error;
}

function wait(ms, signal) {
    if (!(ms > 0)) return Promise.resolve();
    return new Promise((resolve, reject) => {
        if (signal && signal.aborted) {
            reject(signal.reason || new DOMException('Aborted', 'AbortError'));
            return;
        }
        const timer = setTimeout(() => {
            if (signal) signal.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(signal.reason || new DOMException('Aborted', 'AbortError'));
        };
        if (signal) signal.addEventListener('abort', onAbort, { once: true });
    });
}

function shouldRetry(error, externalSignal, hasTimeout) {
    if (!error) return false;
    // Annulation demandée par l'appelant : inutile de réessayer.
    if (externalSignal && externalSignal.aborted) return false;
    if (error.name === 'TimeoutError') return true;
    if (error.name === 'AbortError' || error.code === 20) return hasTimeout;
    // Erreur HTTP : on ne réessaie que les statuts temporaires.
    if (Number.isInteger(error.status) && error.status > 0) return RETRYABLE_STATUS.has(error.status);
    // Erreur réseau ou JSON tronqué pendant une écriture : nouvel essai.
    return true;
}

export async function fetchJson(url, {
    attempts = 3,
    delayMs = 300,
    timeoutMs = 0,
    signal = null,
    fetchImpl = globalThis.fetch
} = {}) {
    const tries = Math.max(1, Math.trunc(Number(attempts)) || 1);
    const baseDelay = Math.max(0, Number(delayMs) || 0);
    const attemptTimeout = Math.max(0, Number(timeoutMs) || 0);
    let lastError;

    for (let i = 0; i < tries; i++) {
        if (signal && signal.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
        let attemptSignal = signal;
        let timer = null;
        if (attemptTimeout > 0 && typeof AbortController === 'function') {
            const controller = new AbortController();
            const forwardAbort = () => controller.abort(signal && signal.reason);
            if (signal) {
                if (signal.aborted) controller.abort(signal.reason);
                else signal.addEventListener('abort', forwardAbort, { once: true });
            }
            timer = setTimeout(() => {
                const timeout = new Error('Délai dépassé');
                timeout.name = 'TimeoutError';
                controller.abort(timeout);
            }, attemptTimeout);
            attemptSignal = controller.signal;
        }
        try {
            const init = { cache: 'no-cache' };
            if (attemptSignal) init.signal = attemptSignal;
            const response = await fetchImpl(url, init);
            if (!response || !response.ok) throw statusError(response ? response.status : null);
            return await response.json();
        } catch (error) {
            lastError = error;
            if (signal && signal.aborted) throw signal.reason || error;
            if (i >= tries - 1 || !shouldRetry(error, signal, attemptTimeout > 0)) throw error;
            const backoff = Math.min(MAX_BACKOFF_MS, baseDelay * Math.pow(2, i));
            await wait(backoff, signal);
        } finally {
            if (timer) clearTimeout(timer);
        }
    }
    throw lastError;
}
