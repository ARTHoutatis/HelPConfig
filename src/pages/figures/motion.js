/* ============================================================
   Petites séquences animées des schémas (montage d'une pièce, copie d'un fichier…).
   Une séquence = { dur, tracks: { couche: [[t, x, y, z, angle], …] }, say: [[t, texte], …] }
   t en secondes, x y z = décalage de la couche, angle en radians autour de son pivot.
   ============================================================ */
export function sampleTrack(keys, t, out) {
    let a = keys[0], b = a;
    for (const k of keys) {
        if (k[0] <= t) a = b = k;
        else { b = k; break; }
    }
    const span = b[0] - a[0];
    const u = span > 0 ? Math.max(0, Math.min(1, (t - a[0]) / span)) : 0;
    const e = u * u * (3 - 2 * u);
    for (let i = 0; i < 4; i++) out[i] = (a[i + 1] || 0) + ((b[i + 1] || 0) - (a[i + 1] || 0)) * e;
    return out;
}

export function captionAt(say, t) {
    let text = '';
    for (const [from, s] of say || []) if (t >= from) text = s;
    return text;
}
