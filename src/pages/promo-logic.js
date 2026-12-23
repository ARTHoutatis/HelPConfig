// Règles d'éligibilité des codes promo (module partagé, sans dépendance au DOM).
// Un code n'est affiché que si ses conditions connues correspondent au produit ou à la sélection.
// Sans règle d'éligibilité (ou règle incertaine sur une fiche produit), il n'est pas affiché sur la carte.

function fold(text) {
    return String(text || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

// Vrai si le texte contient le motif comme mots entiers (évite les faux positifs de sous-chaîne).
function containsWords(foldedText, foldedNeedle) {
    if (!foldedNeedle) return false;
    return ` ${foldedText} `.includes(` ${foldedNeedle} `);
}

function stringList(value) {
    return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.trim()) : [];
}

function finiteNumber(value) {
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function positiveAmount(value) {
    const n = finiteNumber(value);
    return n != null && n > 0 ? n : 0;
}

export function promoRule(promo) {
    return promo && promo.applies && typeof promo.applies === 'object' && !Array.isArray(promo.applies) ? promo.applies : null;
}

export function promoRequiresDirect(promo) {
    const rule = promoRule(promo);
    return !!(rule && rule.directOnly);
}

// Le code est-il encore valable à la date `now` ? Une date de fin illisible ne permet pas d'afficher le code.
export function promoIsActive(promo, now = new Date()) {
    if (!promo || typeof promo.code !== 'string' || !promo.code.trim()) return false;
    if (promo.expires == null || promo.expires === '') return true;
    const end = new Date(promo.expires);
    if (Number.isNaN(end.getTime())) return false;
    const ref = now instanceof Date ? now : new Date(now);
    if (Number.isNaN(ref.getTime())) return false;
    // Une date seule (AAAA-MM-JJ) reste valable toute la journée indiquée.
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(promo.expires).trim())) end.setHours(23, 59, 59, 999);
    return ref.getTime() <= end.getTime();
}

function productMatchesRule(rule, product) {
    if (!rule || !product) return false;
    const category = typeof product.category === 'string' ? product.category : '';
    const name = fold(product.name);
    let constrained = false;
    const categories = stringList(rule.categories);
    if (categories.length) {
        constrained = true;
        if (!categories.includes(category)) return false;
    }
    const brands = stringList(rule.brands);
    if (brands.length) {
        constrained = true;
        if (!brands.some(brand => containsWords(name, fold(brand)))) return false;
    }
    const nameIncludes = stringList(rule.nameIncludes);
    if (nameIncludes.length) {
        constrained = true;
        if (!nameIncludes.every(part => containsWords(name, fold(part)))) return false;
    }
    return constrained;
}

// Le code peut-il être affiché sur la carte d'un produit (offre de ce marchand) ?
export function promoMatchesProduct(promo, product) {
    const rule = promoRule(promo);
    if (!rule || rule.scope === 'basket' || rule.uncertain) return false;
    return productMatchesRule(rule, product);
}

function entryAmount(entry) {
    const price = finiteNumber(entry.price != null ? entry.price : entry.total);
    return positiveAmount(price);
}

// Le code est-il utile pour la sélection achetée chez ce marchand ?
// entries : [{ product, price, total, direct }], une entrée par composant pris chez ce marchand.
export function promoMatchesBasket(promo, entries) {
    const rule = promoRule(promo);
    const list = Array.isArray(entries) ? entries.filter(entry => entry && typeof entry === 'object' && entry.product) : [];
    if (!rule || !list.length) return false;
    const pool = rule.directOnly ? list.filter(entry => entry.direct !== false) : list;
    if (!pool.length) return false;

    const minTotal = finiteNumber(rule.minMerchantTotal);
    const amount = pool.reduce((sum, entry) => sum + entryAmount(entry), 0);
    if (minTotal != null && minTotal > 0 && amount < minTotal) return false;

    if (rule.scope === 'basket') {
        const categoriesAll = stringList(rule.categoriesAll);
        if (categoriesAll.length) {
            if (!categoriesAll.every(category => pool.some(entry => entry.product.category === category))) return false;
        }
        return true;
    }

    const matching = pool.filter(entry => productMatchesRule(rule, entry.product));
    if (!matching.length) return false;
    const categoriesAll = stringList(rule.categoriesAll);
    if (categoriesAll.length) {
        if (!categoriesAll.every(category => matching.some(entry => entry.product.category === category))) return false;
    }
    return true;
}
