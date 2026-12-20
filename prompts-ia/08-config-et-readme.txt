PROMPT 08 - Coherence configuration, scripts npm, README et .env.example
=======================================================================

CONTEXTE
Projet HelPConfig, Vite + JS vanilla. Budget : 0 EUR.
Fichiers : package.json, .env.example, README.md, scripts/update-prices.mjs, netlify.toml.

PROBLEMES RELEVES
- package.json : "watch-prices": "node scripts/update-prices.mjs --live" alors que le script possede un vrai mode --watch. Le nom induit en erreur.
- .env.example : premiere ligne "[TEMPLATE]" ; "Intervalle du mode --watch (minimum 5)" et PRICE_REFRESH_MINUTES=30, alors que le code applique Math.max(10, ...) et un defaut de 60 minutes.
- README : ne parle pas de watch-prices, ni de la strategie de deploiement / automatisation, ni de la nouvelle logique de prix.
- netlify.toml : pas de version Node indiquee, pas de commande de verification, pas de redirections propres.

TACHE
1. package.json :
   - Renommer / corriger : "watch-prices": "node scripts/update-prices.mjs --watch".
   - Garder live-prices = --live.
   - Ajouter un script "check-data" qui execute un controle de coherence des donnees (voir prompt 09 / 10) si le fichier existe.
   - Ne pas ajouter de dependance payante. Vite reste la seule dependance.
2. .env.example :
   - Retirer "[TEMPLATE]".
   - Aligner les valeurs : minimum 10 minutes, defaut 60.
   - Documenter clairement que les cles eBay sont facultatives et gratuites ; retirer toute variable non utilisee.
3. README :
   - Lister toutes les commandes reelles.
   - Expliquer le fonctionnement des prix (port, vendeurs directs/tiers, codes promo eligibles, composants sans offre).
   - Ajouter une section "Automatisation gratuite" (voir prompt 09) : GitHub Actions ou Planificateur de taches Windows, avec les commandes exactes.
   - Ajouter une section "Deploiement" : Netlify (plan gratuit), build npm run build, dossier dist.
   - Ajouter une section "Verification" : npm run build, controle des donnees.
4. netlify.toml :
   - Ajouter [build.environment] NODE_VERSION = "20" (version a adapter a celle de la machine si besoin).
   - Verifier que la commande de build reste npm run build et le dossier publie dist.
   - Ne pas ajouter de plugin payant.
5. Creer un fichier CHANGELOG.md simple si absent (date + resume des modifications), tenu a jour par l'IA a chaque prompt.

CONTRAINTES
- Budget 0 EUR.
- Ne pas changer le comportement du script de releve en dehors des corrections demandees.
- Documentation en francais.

CRITERES DE VERIFICATION
- npm run build passe.
- npm run watch-prices lance bien le mode veille (tester avec Ctrl+C apres le message de demarrage).
- Le README correspond au comportement reel du code.
- .env.example ne contient plus de valeurs contradictoires.
