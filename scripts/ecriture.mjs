/**
 * HelPConfig - Une seule écriture des données à la fois dans ce programme.
 * La relecture des prix et la recherche de nouveautés tournent ensemble : sans file, l'une pourrait effacer l'autre.
 */
export function chacunSonTour(action) {
    const tour = (globalThis.__helpconfigEcriture || Promise.resolve()).then(action);
    globalThis.__helpconfigEcriture = tour.catch(() => {});
    return tour;
}
