# HelPConfig

Site statique d'aide au montage PC : documentation, configurateur avec vérification de compatibilité et news.
Construit avec Vite, sans framework.

## Commandes

```bash
npm install        # installe Vite
npm run dev        # serveur local (http://localhost:5173)
npm run build      # génère dist/ (robots.txt et sitemap.xml inclus)
npm run preview    # sert dist/
npm run update-prices   # met à jour prix, offres et stocks (scripts/update-prices.mjs)
npm run grow            # ajoute tout de suite de nouveaux modèles au catalogue (démon direct arrêté)
npm run live-prices     # actualise les prix en continu (le site se met à jour toutes les 30 s)
npm run validate        # vérifie public/data (scripts/validate-data.mjs)
npm run test            # tests offres, fraîcheur, inférence, compatibilité, refroidissement
npm run check-seo       # vérifie dist/ après build (scripts/check-seo.mjs)
npm run check-images    # images référencées manquantes, orphelines, couverture (scripts/check-images.mjs)
npm run check-links     # liens internes et ancres des pages (scripts/check-links.mjs)
```

Le mode direct (`--live`) relit en boucle les fiches produit des boutiques (prix et stock) et les recherchent pour les boutiques protégées par anti-bot. Chaque boutique a sa propre file à débit limité ; après 4 échecs consécutifs, elle est mise en pause jusqu'au passage suivant. Les fichiers de données sont réécrits au fil de l'eau, et le configurateur les recharge toutes les 30 s.

Le catalogue grandit tout seul : à chaque passage du mode direct, le script teste quelques recherches tournantes (cartes graphiques, mémoire, SSD, processeurs, cartes mères, alimentations, boîtiers, ventirads et watercoolings) portant sur des modèles encore absents. Un modèle réellement en stock est ajouté avec son prix et ses offres ; une photo n'est présente que si le script a pu la récupérer (beaucoup de références du catalogue de masse n'en ont pas encore). Le script `scripts/bulk-catalog.mjs` lit les pages catalogue de Caseking, Alternate.de, 1FODiscount, Infomax et E.Leclerc : ces références ont souvent des spécifications partielles (`specsPartial`), signalées dans l'interface. Un modèle dominé par un composant déjà suivi, ou très en dessous du meilleur rapport performance/prix, est écarté.

AliExpress a sa propre file : RAM DDR4/DDR5, SSD, processeurs et cartes graphiques, dont les marques valeur et les cartes SOYO de `scripts/aliexpress-value.json`. Les offres AliExpress existantes sont relues au plus une fois toutes les 6 h ; le prix retenu est celui de la variante exacte (cache 24 h dans `scripts/aliexpress-cache.json`). Si l'anti-robot bloque la recherche, la file s'arrête 30 min.

Les offres portent un champ `sellerType` (`direct` ou `marketplace`) calculé par `src/pages/offer-logic.js` : les vendeurs tiers des places de marché (E.Leclerc Topbiz, Stock e-commerce, ZOOMICI, vendeurs tiers Amazon, PcComponentes Leasi…) sont des vendeurs tiers. L'assistant budget les écarte par défaut. Une offre de plus de 24 h est marquée périmée et n'est présentée que comme « dernier prix connu ».

Options utiles : `--no-grow` (désactive la croissance), `--grow` (croissance seule : `--grow-seconds=240`, `--grow-max=25`), `--live-gap=800` (pause en millisecondes entre deux requêtes d'une même boutique), `--live-interval=45` (pause en secondes entre deux passages).

## Autonomie (autopilote)

`scripts/autopilot.mjs` garde le site à jour sans intervention : il lance le relevé direct (`scripts/update-prices.mjs --live`) et le relance tout seul après 5 s s'il s'arrête ou plante. Tout est journalisé dans `logs/live.log` (rotation à 5 Mo). Les fichiers de `public/data/` et les photos ajoutées sont recopiés au même instant dans `dist/`, donc un site servi depuis `dist/` affiche les nouveaux prix sans reconstruction. L'autopilote se lance avec `bun scripts/autopilot.mjs` (ou `npm run autopilot`). Le relevé écrit aussi `public/data/health.json` (dernier passage, boutiques en pause). Pour qu'il démarre tout seul à l'ouverture de session Windows, lancer une fois `powershell -ExecutionPolicy Bypass -File scripts/install-autostart.ps1` (raccourci dans le dossier Démarrage de l'utilisateur, sans droit administrateur) ; `scripts/uninstall-autostart.ps1` le retire.

Limite connue : le relevé tourne sur la machine où le site est hébergé/servi. Un site statique déployé ailleurs (Netlify, etc.) ne reçoit les nouveaux fichiers `public/` que si ce dossier est synchronisé ou reconstruit. Plusieurs boutiques (LDLC, Rue du Commerce, Materiel.net, Amazon.fr, Cybertek, Grosbill, AliExpress) bloquent régulièrement le relevé : leurs offres gardent leur dernière date connue et sont signalées périmées au-delà de 24 h.

## Dépôt GitHub, cloud et secrets

Le code est versionné sur GitHub (dépôt public `ARTHoutatis/HelPConfig`). Les gros dossiers locaux (`node_modules/`, `dist/`, `logs/`, `.backup-data/`) et les secrets (`.env`) ne sont pas commités.

### Méthodes de récupération (départ réaliste, budget 0 €)

1. **Flux / APIs officiels d'abord** : eBay Browse API (5 000 appels/jour gratuits), flux d'affiliation Awin quand un compte existe. Amazon attendra (10 ventes/30 jours).
2. **JSON-LD et API internes validés** : tester sur 2–3 marchands réels avant d'en faire le socle. `scripts/cloud-access-check.mjs` teste les marchands candidats (Infomax, Caseking, Alternate, E.Leclerc, Materiel.net, 1FODiscount, LDLC, Rue du Commerce, Cybertek, Grosbill, PcComponentes, Amazon.fr) sans écrire de données.
3. **Scraping HTTP / Playwright ciblé** : uniquement les sites qui répondent bien sans blocage ; Playwright réservé aux fiches sans JSON-LD ni API.
4. **Flux RSS / alertes** : pour les bons plans et une file prioritaire, sans relire toutes les fiches en boucle.
5. **Validation avant filtres** : une offre n'entre dans les filtres/compatibilité qu'avec référence exacte, prix EUR, stock, frais de port (ou `null` = inconnu/estimé) et date de relevé.

Pas d'outil local lourd type Octoparse PC : les traitements planifiés tournent dans GitHub Actions. Les IP des runners sont des datacenter : lancer le test d'accès cloud avant d'activer un relevé, et mettre un marchand en pause s'il bloque (sans contournement).

### Secrets GitHub Actions

Dans GitHub : Settings → Secrets and variables → Actions → New repository secret.

| Secret | Usage |
| --- | --- |
| `EBAY_CLIENT_ID` | App développeur eBay (https://developer.ebay.com/) — API Browse |
| `EBAY_CLIENT_SECRET` | Secret de la même app eBay |
| `SUPABASE_URL` | URL du projet Supabase (https://supabase.com/) |
| `SUPABASE_SERVICE_KEY` | Clé `service_role` Supabase, réservée au cloud (jamais côté site) |

Ne jamais écrire ces valeurs dans un fichier du dépôt ni dans `public/`. En local, copier `.env.example` en `.env`. Avant le keep-alive, exécuter `supabase/schema.sql` dans le SQL Editor Supabase.

### Workflows

- `.github/workflows/cloud-access.yml` : lancement manuel ; teste l'accès HTTP + JSON-LD depuis une IP GitHub et publie un artifact `access-report`.
- `.github/workflows/keepalive.yml` : ping REST quotidien Supabase (`merchants`) pour éviter la pause après 7 jours d'inactivité ; ignoré tant que les secrets sont absents.
- `.github/workflows/prices.yml` : relevé cloud toutes les 6 h (et lancement manuel) chez les marchands validés Infomax, Caseking, Alternate, E.Leclerc, Materiel.net, LDLC, Rue du Commerce, Cybertek et Grosbill. `scripts/cloud-sync.mjs` relit uniquement les fiches produit déjà suivies (offres existantes) en JSON-LD, 1 requête / 1,5 s par domaine, budget 20 min, valide chaque donnée brute (référence exacte, prix EUR dans la plage, stock publié, port, état neuf, domaine) avant d'écrire, puis met à jour prix/stock/port, le meilleur prix, l'historique, `stats.json` et `health.cloud`. Le workflow commite `public/data` seulement si au moins une offre a été relue ; le rapport est publié en artifact `cloud-report`. Options manuelles : `category`, `limit`, `max_minutes`, `dry_run`. Il ne lance pas le relevé complet local et ne contourne aucun blocage (un marchand bloqué est mis en pause pour le passage). `scripts/validate-data.mjs` garde des erreurs pré-existantes (doublons de produits, prix RAM > 2000 €) : la validation intégrée à `cloud-sync` contrôle les offres cloud avant écriture en attendant le nettoyage du catalogue.

Limites : cron GitHub parfois retardé, workflows planifiés coupés après 60 jours sans activité du dépôt (les commits du bot maintiennent le dépôt actif), pause Supabase Free après 7 jours sans activité (d'où le keep-alive), 500 Mo par projet Supabase, pas de contournement des CAPTCHA/Cloudflare.

## Structure

- `src/pages/` : pages HTML (accueil, documentation, configurateur, news), styles et scripts.
- `src/pages/offer-logic.js` : règles communes vendeur direct/tiers, âge et tri des offres (site et tests).
- `src/pages/doc-figures.js` : schémas 3D et modules interactifs de la documentation.
- `public/data/` : composants, offres, news, historique de prix, codes promo, `stats.json` (chiffres de l'accueil), `health.json` (état du relevé).
- `public/imgs/` : logo et images des composants (`products/`).
- `public/og-image.png`, `public/robots.txt`, `public/sitemap.xml` : SEO de base (sitemap et robots régénérés au build avec `VITE_SITE_URL`, défaut `https://helpconfig.netlify.app`).
- `public/404.html` : page introuvable.
- `scripts/` : veille prix (`update-prices.mjs`), catalogue de masse (`bulk-catalog.mjs`), boutiques (`retailers-extra.mjs`), autopilote (`autopilot.mjs`, `install-autostart.ps1`), validation (`validate-data.mjs`), tests (`test-*.mjs`), SEO (`check-seo.mjs`, `make-og-image.mjs`), caches.
- `src/pages/mentions-legales.html`, `confidentialite.html`, `a-propos.html` : pages légales et présentation (si présentes).
- `scripts/check-images.mjs`, `check-links.mjs`, `check-seo.mjs` : contrôles automatiques gratuits (images, liens internes, SEO).
- `netlify/functions/health.js` : route `/api/health` (Netlify uniquement, pas de middleware Vite en dev).
- `netlify/functions/link-image.js` : route `/api/link-image?url=…` (visuel d'un produit pour l'ajout par lien du configurateur ; même route en dev et en preview via `vite.config.js`).

## Données

Les prix et les offres viennent des boutiques suivies par `scripts/update-prices.mjs`. Ne pas saisir de prix à la main. Beaucoup de frais de port sont estimés (forfait 8,90 €) et signalés comme tels ; les spécifications du catalogue de masse peuvent être incomplètes.
