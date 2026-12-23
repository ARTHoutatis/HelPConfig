/**
 * HelPConfig - Stock en direct pour l'assistant de configs.
 * Avant d'afficher une config, on demande au serveur privé de relire le stock des pièces choisies.
 * Une pièce en rupture, introuvable ou impossible à vérifier est mise de côté, puis l'assistant refait la config sans elle.
 * Sans serveur privé (site en ligne), rien n'est relu : la page affiche l'âge du dernier relevé.
 * Test : bun scripts/test-stock-direct.mjs
 */

const ROUTE = '/api/prix-direct';
const MAX_PIECES = 20;                  // même limite que le serveur
const MEMOIRE_MS = 10 * 60 * 1000;      // une lecture sert pendant 10 minutes, comme sur le serveur

export const cleOffre = (id, offre) => [id, offre.merchant, offre.url].join('|');

/** Le serveur privé est-il là ? */
export async function stockDirectDisponible() {
    try {
        const r = await fetch(ROUTE, { cache: 'no-store' });
        return r.ok && (await r.json()).disponible === true;
    } catch { return false; }
}

/** Demande la relecture et passe chaque ligne reçue à surLigne. */
export async function demanderLecture(ids, surLigne, signal) {
    const reponse = await fetch(ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids }), signal });
    if (!reponse.ok || !reponse.body) throw new Error('HTTP ' + reponse.status);
    const lecteur = reponse.body.getReader();
    const decodeur = new TextDecoder();
    let reste = '';
    for (;;) {
        const { value, done } = await lecteur.read();
        reste += decodeur.decode(value || new Uint8Array(), { stream: !done });
        const lignes = reste.split('\n');
        reste = lignes.pop();
        lignes.filter(Boolean).forEach(l => surLigne(JSON.parse(l)));
        if (done) return;
    }
}

/** Fichier des offres du serveur : utile quand il a relu une offre que la page n'a pas encore. */
export async function relireFichierOffres() {
    const r = await fetch('/data/offers.json', { cache: 'no-store' });
    return r.ok ? (await r.json()).offers || {} : {};
}

/**
 * Garde en mémoire ce qui a été lu : offres confirmées et offres mises de côté.
 * offresDe(id) : offres connues de la page. garderRefus(offre) : true si la personne accepte cette offre sans stock vérifié.
 * demander, fichier : remplaçables pour les tests.
 */
export function creerVerificateur({ offresDe, appliquer = () => {}, demander = demanderLecture, fichier = relireFichierOffres, maintenant = Date.now }) {
    const lues = new Map();      // clé -> { t, offre }
    const ecartees = new Map();  // clé -> { t, refus, raison }
    const fermees = new Map();   // boutique qui refuse la lecture -> { t } : ses autres fiches ne sont pas essayées

    const valide = x => !!x && maintenant() - x.t < MEMOIRE_MS;

    // « confirme », « refus » (la boutique ne se laisse pas lire), « echec » (fiche absente ou douteuse), ou '' si pas encore lu.
    function etat(id, offre) {
        const cle = cleOffre(id, offre);
        if (valide(lues.get(cle))) return 'confirme';
        const e = ecartees.get(cle);
        if (valide(e)) return e.refus ? 'refus' : 'echec';
        return valide(fermees.get(offre.merchant)) ? 'refus' : '';
    }

    // Offres données à l'assistant : valeurs relues, sans celles mises de côté.
    function offres(id, { souple = false, garderRefus = () => false } = {}) {
        return offresDe(id).map(o => {
            const lue = lues.get(cleOffre(id, o));
            return lue && Date.parse(lue.offre.updatedAt) > Date.parse(o.updatedAt) ? { ...o, ...lue.offre } : o;
        }).filter(o => {
            const e = etat(id, o);
            return e !== 'echec' && (e !== 'refus' || souple || garderRefus(o));
        });
    }

    async function relire(ids, { surAvance = () => {}, signal } = {}) {
        const liste = [...new Set(ids)].slice(0, MAX_PIECES);
        const dejaLues = [];
        let total = 0;
        let fait = 0;
        // Toutes les fiches sont lues : on n'attend pas que le serveur ait fini d'enregistrer les fichiers.
        let toutLu;
        const complet = new Promise(resolve => { toutLu = resolve; });
        const lecture = demander(liste, ligne => {
            if (ligne.type === 'erreur') throw new Error('lecture');
            if (ligne.type === 'debut') { total = ligne.total; fait = 0; surAvance(0, total); if (!total) toutLu(); return; }
            if (ligne.type !== 'offre') return;
            const offre = { merchant: ligne.marchand, url: ligne.url };
            const cle = cleOffre(ligne.id, offre);
            if (ligne.etat === 'recent') { dejaLues.push({ id: ligne.id, cle }); return; }
            if (ligne.offre) {
                lues.set(cle, { t: maintenant(), offre: ligne.offre });
                ecartees.delete(cle);
                appliquer(ligne.id, ligne.offre);
            } else {
                lues.delete(cle);
                if (ligne.etat === 'arret') fermees.set(ligne.marchand, { t: maintenant() });
                ecartees.set(cle, { t: maintenant(), refus: ligne.etat === 'arret', raison: ligne.raison || '' });
            }
            fait++;
            if (!total) return; // boutique fermée, annoncée avant le début de la lecture
            surAvance(Math.min(total, fait), total);
            if (fait >= total) toutLu();
        }, signal);
        await Promise.race([lecture, complet]);
        lecture.catch(() => {});
        // Offres lues par le serveur il y a peu : la page a peut-être encore l'ancienne valeur.
        const connues = dejaLues.map(({ id, cle }) => ({ id, cle, offre: offresDe(id).find(o => cleOffre(id, o) === cle) }));
        const vieilles = connues.filter(x => !x.offre || maintenant() - Date.parse(x.offre.updatedAt) > MEMOIRE_MS);
        const tout = vieilles.some(x => !valide(lues.get(x.cle))) ? await fichier() : {};
        for (const x of connues) {
            if (valide(lues.get(x.cle))) continue;
            const offre = vieilles.includes(x) ? (tout[x.id] || []).find(o => cleOffre(x.id, o) === x.cle) : x.offre;
            if (!offre) continue;
            lues.set(x.cle, { t: maintenant(), offre });
            appliquer(x.id, offre);
        }
    }

    /**
     * Refait la config jusqu'à ce que toutes les pièces visées aient un stock vérifié.
     * construire(offersFor) : renvoie le résultat de l'assistant. viser(res) : configs à vérifier.
     * Réponse : { res, sur, souple }. « souple » : sans les boutiques illisibles, aucune bonne config n'était possible.
     */
    async function converger({ construire, viser, garderRefus, sansSouplesse = false, souple = false, tours = 6, surAvance, signal }) {
        const faible = res => !res || !res.builds || res.builds[0].overBudget || res.builds[0].autoNoGpu;
        const refaire = () => construire(id => offres(id, { souple, garderRefus }));
        const possible = !faible(construire(offresDe));
        let res = refaire();
        for (let tour = 0; ; tour++) {
            if (possible && !souple && !sansSouplesse && faible(res)) { souple = true; res = refaire(); }
            if (!res || !res.builds) return { res, sur: false, souple };
            const aLire = viser(res).flatMap(b => b.parts).filter(p => !etat(p.product.id, p.offer)).map(p => p.product.id);
            if (!aLire.length) return { res, sur: true, souple };
            if (tour >= tours || (signal && signal.aborted)) return { res, sur: false, souple };
            try { await relire(aLire, { surAvance, signal }); } catch { return { res: refaire(), sur: false, souple }; }
            res = refaire();
        }
    }

    return { etat, offres, relire, converger };
}

/** Pièces d'une config dont le stock n'est pas confirmé. */
export function piecesNonConfirmees(verificateur, build) {
    return build.parts.filter(p => verificateur.etat(p.product.id, p.offer) !== 'confirme');
}
