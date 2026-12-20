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

export function promoRule(promo) {
    return promo && promo.applies && typeof promo.applies === 'object' ? promo.applies : null;
}

export function promoRequiresDirect(promo) {
    const rule = promoRule(promo);
    return !!(rule && rule.directOnly);
}

function productMatchesRule(rule, product) {
    if (!rule || !product) return false;
    const category = product.category || '';
    const name = fold(product.name);
    let constrained = false;
    if (Array.isArray(rule.categories) && rule.categories.length) {
        constrained = true;
        if (!rule.categories.includes(category)) return false;
    }
    if (Array.isArray(rule.brands) && rule.brands.length) {
        constrained = true;
        if (!rule.brands.some(brand => name.includes(fold(brand)))) return false;
    }
    if (Array.isArray(rule.nameIncludes) && rule.nameIncludes.length) {
        constrained = true;
        if (!rule.nameIncludes.every(part => name.includes(fold(part)))) return false;
    }
    return constrained;
}

// Le code peut-il être affiché sur la carte d'un produit (offre de ce marchand) ?
export function promoMatchesProduct(promo, product) {
    const rule = promoRule(promo);
    if (!rule || rule.scope === 'basket' || rule.uncertain) return false;
    return productMatchesRule(rule, product);
}

// Le code est-il utile pour la sélection achetée chez ce marchand ?
// entries : [{ product, price, total, direct }], une entrée par composant pris chez ce marchand.
export function promoMatchesBasket(promo, entries) {
    const rule = promoRule(promo);
    const list = Array.isArray(entries) ? entries.filter(entry => entry && entry.product) : [];
    if (!rule || !list.length) return false;
    const pool = rule.directOnly ? list.filter(entry => entry.direct !== false) : list;
    if (!pool.length) return false;

    if (rule.scope === 'basket') {
        if (Array.isArray(rule.categoriesAll) && rule.categoriesAll.length) {
            if (!rule.categoriesAll.every(category => pool.some(entry => entry.product.category === category))) return false;
        }
        if (rule.minMerchantTotal != null) {
            const amount = pool.reduce((sum, entry) => sum + (Number(entry.price != null ? entry.price : entry.total) || 0), 0);
            if (amount < Number(rule.minMerchantTotal)) return false;
        }
        return true;
    }

    const matching = pool.filter(entry => productMatchesRule(rule, entry.product));
    if (!matching.length) return false;
    if (Array.isArray(rule.categoriesAll) && rule.categoriesAll.length) {
        if (!rule.categoriesAll.every(category => matching.some(entry => entry.product.category === category))) return false;
    }
    return true;
}
