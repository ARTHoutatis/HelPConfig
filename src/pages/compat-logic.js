/**
 * Règles de compatibilité boîtier (pures, testables sans navigateur).
 */
function mm(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : null;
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
