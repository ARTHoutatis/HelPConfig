/* ============================================================
   HelPConfig - Puissance d'alimentation
   Une seule règle pour la documentation, le configurateur et l'assistant.
   ============================================================ */

// Tailles vendues en boutique.
const TAILLES = [450, 550, 650, 750, 850, 1000, 1200, 1300, 1600];

// [minimum recommandé par Nvidia ou AMD sur la page officielle de la carte, puissance que HelPConfig conseille].
// Demande d'ARTH (26/12/2026) : RTX 5070 = 750 W pour la sécurité, 850 W en usage intensif.
// Même marge pour les cartes de 180 W et plus : une taille au-dessus du minimum de la marque.
// Les petites cartes ont déjà cette marge avec 550 W.
const CARTES = {
    'RTX 5050': [550, 550],
    'RTX 5060': [550, 550],
    'RTX 5060 TI': [600, 650],
    'RTX 5070': [650, 750],
    'RTX 5070 TI': [750, 850],
    'RTX 5080': [850, 1000],
    'RTX 5090': [1000, 1200],
    'RX 9060 XT': [450, 550],
    'RX 9070 GRE': [650, 750],
    'RX 9070': [650, 750],
    'RX 9070 XT': [750, 850],
    'RTX 3070': [650, 750]
};

// Taille vendue la plus proche, avec 3 % de tolérance.
export function tailleAlim(watts) {
    return TAILLES.find(t => t >= watts * 0.97) || Math.ceil(watts / 100) * 100;
}

// puce : « RTX 5070 ». pic : consommation de tout le PC quand tout tourne à fond, en watts.
export function choisirAlim(puce, pic) {
    const [marque, conseil] = CARTES[String(puce || '').toUpperCase()] || [0, 0];
    // En dessous, l'alimentation est trop faible. Le minimum de la marque suffit si le pic reste sous 90 %.
    let minimum = tailleAlim(pic / 0.8);
    if (marque) minimum = pic <= marque * 0.9 ? marque : Math.max(minimum, marque);
    // Carte absente de la liste : environ 65 % de charge au pic.
    const conseillee = Math.max(minimum, conseil ? Math.max(conseil, tailleAlim(pic / 0.75)) : tailleAlim(pic / 0.65));
    // Rendu, export vidéo, streaming, PC à fond pendant des heures : une taille de plus.
    const intensive = TAILLES.find(t => t > conseillee) || conseillee;
    return { marque, minimum, conseillee, intensive };
}
