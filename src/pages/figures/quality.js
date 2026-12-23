/* ============================================================
   Niveau de rendu des schémas 3D.
   « leger » : par défaut pour tout le monde (sans reflets calculés ni ombre portée, plus fluide).
   « detaille » : reflets de studio, ombres, bords plus fins.
   La personne change de rendu avec le bouton « HD » ; son choix est gardé.
   ============================================================ */
const KEY = 'helpconfig-3d-rendu';

function saved() {
    try { return localStorage.getItem(KEY); } catch { return null; }
}

let level = null;
const listeners = new Set();

// Toujours léger au départ. Le rendu détaillé ne vient que si la personne l'a choisi avec « HD ».
export function startLevel() {
    if (!level) level = saved() === 'detaille' ? 'detaille' : 'leger';
    return level;
}

export function currentLevel() { return level || 'leger'; }

// remember : vrai si c'est la personne qui a choisi (gardé pour la prochaine visite).
export function setLevel(next, remember) {
    if (remember) { try { localStorage.setItem(KEY, next); } catch { /* stockage bloqué */ } }
    if (next === level) return;
    level = next;
    for (const fn of listeners) fn(next);
}

export function onLevel(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
}
