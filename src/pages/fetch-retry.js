/**
 * Récupère un fichier JSON avec un nouvel essai en cas d'échec passager
 * (fichier en cours d'écriture, coupure réseau, erreur serveur temporaire).
 * Le dernier essai échoué renvoie l'erreur d'origine.
 */
export async function fetchJson(url, { attempts = 3, delayMs = 300, fetchImpl = globalThis.fetch } = {}) {
    const tries = Math.max(1, Number(attempts) || 1);
    let lastError;
    for (let i = 0; i < tries; i++) {
        try {
            const response = await fetchImpl(url, { cache: 'no-cache' });
            if (!response || !response.ok) throw new Error('HTTP ' + (response ? response.status : '?'));
            return await response.json();
        } catch (error) {
            lastError = error;
            if (i < tries - 1) await new Promise(resolve => setTimeout(resolve, delayMs * (i + 1)));
        }
    }
    throw lastError;
}
