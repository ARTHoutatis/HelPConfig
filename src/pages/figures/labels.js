/* ============================================================
   Étiquettes collées sur les pièces : un seul modèle, simple et lisible.
   Peu de texte, gros caractères, aucune marque inventée.
   ============================================================ */
const FONT = '"Segoe UI", Arial, Helvetica, sans-serif';

// Écrit un texte en réduisant sa taille s'il dépasse la largeur donnée.
function write(ctx, text, x, y, size, color, weight, maxW, align) {
    let s = size;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `${weight} ${s}px ${FONT}`;
    const w = ctx.measureText(text).width;
    if (w > maxW) { s = Math.floor(s * maxW / w); ctx.font = `${weight} ${s}px ${FONT}`; }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
}

// o = { title, big, rows: [[nom, valeur], …] }
export function sticker(ctx, W, H, o) {
    const m = Math.min(W, H) * 0.09, rows = o.rows || [];
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    const table = (x, y, w, h) => {
        const rh = h / rows.length, size = Math.min(rh * 0.50, w * 0.095);
        rows.forEach(([name, value], i) => {
            if (i) { ctx.fillStyle = '#CBD5E1'; ctx.fillRect(x, y + i * rh, w, Math.max(2, H * 0.006)); }
            write(ctx, name, x, y + (i + 0.52) * rh, size, '#64748B', 600, w * 0.42);
            write(ctx, value, x + w, y + (i + 0.52) * rh, size, '#0F2557', 700, w * 0.55, 'right');
        });
    };
    if (W > H * 1.4) {
        // Format large : bloc bleu à gauche avec la valeur clé, détails à droite.
        const bw = W * 0.36;
        ctx.fillStyle = '#1D4ED8';
        ctx.fillRect(0, 0, bw, H);
        write(ctx, o.title, m, H * 0.27, H * 0.15, '#DBEAFE', 700, bw - m * 2);
        write(ctx, o.big, m, H * 0.62, H * 0.38, '#FFFFFF', 800, bw - m * 2);
        table(bw + m, m * 0.7, W - bw - m * 2, H - m * 1.4);
    } else {
        // Format haut : bandeau bleu, puis les détails en dessous.
        const bh = H * 0.42;
        ctx.fillStyle = '#1D4ED8';
        ctx.fillRect(0, 0, W, bh);
        write(ctx, o.title, m, bh * 0.25, bh * 0.15, '#DBEAFE', 700, W - m * 2);
        write(ctx, o.big, m, bh * 0.64, bh * 0.46, '#FFFFFF', 800, W - m * 2);
        table(m, bh + m * 0.6, W - m * 2, H - bh - m * 1.2);
    }
}
