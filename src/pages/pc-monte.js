/* Le PC du récapitulatif : chaque pièce choisie vient se poser dans le boîtier.
   Huit images calculées d'avance, posées l'une sur l'autre. */
import { imageDuTheme } from './theme.js';

const PIECES = [['case', 'boitier'], ['motherboard', 'carte'], ['cpu', 'cpu'], ['storage', 'ssd'], ['ram', 'ram'], ['cooling', 'ventirad'], ['psu', 'alim'], ['gpu', 'gpu']];

// « data-image » : theme.js change l'image quand on passe du mode sombre au mode clair.
function charger(img, fichier) {
    img.dataset.image = `${import.meta.env.BASE_URL}rendu/pieces/${fichier}.webp`;
    img.src = imageDuTheme(img.dataset.image);
}

export function creerPcMonte(cadre) {
    if (!cadre) return () => {};
    const images = new Map();
    for (const [categorie, fichier] of PIECES) {
        const img = new Image(640, 640);
        img.alt = '';
        img.decoding = 'async';
        img.className = 'pc-piece pc-' + fichier;
        cadre.append(img);
        images.set(categorie, img);
        if (categorie === 'case') charger(img, fichier);
    }
    // présentes : liste des catégories déjà choisies.
    return presentes => {
        for (const [categorie, img] of images) {
            const la = presentes.includes(categorie);
            if (la && !img.src) charger(img, PIECES.find(p => p[0] === categorie)[1]);
            if (la) img.decode().catch(() => {}).then(() => img.classList.add('la'));
            else img.classList.remove('la');
        }
        cadre.classList.toggle('complet', presentes.length === PIECES.length);
    };
}
