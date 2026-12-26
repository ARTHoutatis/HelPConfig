/**
 * Règles de compatibilité pures, testables sans navigateur.
 * Les fonctions existantes (boîtier : dimensions et GPU) gardent leur comportement et leurs messages.
 */
function mm(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

// Quelques dizaines de noms différents, relus sans arrêt par l'assistant : la réponse est gardée.
const CONNUS = new Map();
function norm(value) {
    const texte = String(value || '');
    let net = CONNUS.get(texte);
    if (net === undefined) {
        net = texte.trim().toUpperCase().replace(/[\s_-]+/g, '');
        if (CONNUS.size > 5000) CONNUS.clear();
        CONNUS.set(texte, net);
    }
    return net;
}

// Liste des dimensions manquantes qui empêchent de conclure pour la configuration choisie.
export function caseMissingDims(pcCase, gpu, cooling) {
    const missing = [];
    if (!pcCase) return missing;
    if (gpu && mm(pcCase.maxGpuLength) == null) missing.push('longueur max de carte graphique');
    if (cooling && cooling.coolerType === 'air' && mm(pcCase.maxCoolerHeight) == null) missing.push('hauteur max de ventirad');
    if (cooling && cooling.coolerType === 'aio' && mm(pcCase.maxRadiator) == null) missing.push('taille max de radiateur');
    return missing;
}

export function caseDimensionWarning(pcCase, gpu, cooling) {
    const missing = caseMissingDims(pcCase, gpu, cooling);
    if (!missing.length) return '';
    return `Dimensions du boîtier non vérifiées (${missing.join(', ')} absent de la fiche) : vérifie la longueur de la carte graphique et la hauteur du refroidisseur chez le fabricant.`;
}

export function gpuTooLong(pcCase, gpu) {
    const len = gpu ? mm(gpu.length) : null;
    const max = pcCase ? mm(pcCase.maxGpuLength) : null;
    return len != null && max != null && len > max;
}

// Ventirad trop haut pour le boîtier (hauteur publiée des deux côtés).
export function coolerTooHigh(pcCase, cooling) {
    if (!pcCase || !cooling || cooling.coolerType !== 'air') return false;
    const h = mm(cooling.heightMm);
    const max = mm(pcCase.maxCoolerHeight);
    return h != null && max != null && h > max;
}

// Radiateur AIO trop grand pour le boîtier (taille publiée des deux côtés).
export function radiatorTooLarge(pcCase, cooling) {
    if (!pcCase || !cooling || cooling.coolerType !== 'aio') return false;
    const r = mm(cooling.radiatorMm);
    const max = mm(pcCase.maxRadiator);
    return r != null && max != null && r > max;
}

// Format de carte mère accepté par le boîtier. Renvoie false seulement quand les deux listes sont connues.
export function caseFormFactorMismatch(pcCase, motherboard) {
    if (!pcCase || !motherboard) return false;
    const accepted = Array.isArray(pcCase.formFactors) ? pcCase.formFactors.map(norm).filter(Boolean) : [];
    const ff = norm(motherboard.formFactor);
    if (!accepted.length || !ff) return false;
    return !accepted.includes(ff);
}

// Socket processeur / carte mère. Renvoie false seulement si les deux sockets sont connus et différents.
export function socketMismatch(cpu, motherboard) {
    const a = norm(cpu && cpu.socket);
    const b = norm(motherboard && motherboard.socket);
    if (!a || !b) return false;
    return a !== b;
}

// Type de mémoire (DDR4/DDR5) entre la barrette et la carte mère.
export function ramTypeMismatch(ram, motherboard) {
    const a = norm(ram && ram.type);
    const b = norm(motherboard && motherboard.ramType);
    if (!a || !b) return false;
    return a !== b;
}

// Capacité totale de RAM au-delà du maximum publié par la carte mère. Renvoie 0 si inconnu ou conforme.
export function ramCapacityOverflow(motherboard, ramList) {
    const max = motherboard ? mm(motherboard.maxMemoryGo) : null;
    if (max == null || !Array.isArray(ramList)) return 0;
    const total = ramList.reduce((sum, ram) => sum + (mm(ram && ram.capacityGo) || 0), 0);
    return total > max ? total - max : 0;
}

// Marge de l'alimentation : marge conseillée de 20 % au-dessus du pic estimé.
// Renvoie { ok, known, headroom } ; known vaut false si la puissance ou la charge ne sont pas connues.
export function psuMargin(psu, peakWatts) {
    const w = psu ? mm(psu.wattage) : null;
    const load = mm(peakWatts);
    if (w == null || load == null) return { ok: true, known: false, headroom: 0 };
    const headroom = Math.round(w - load);
    return { ok: w >= load * 1.20, known: true, headroom };
}
