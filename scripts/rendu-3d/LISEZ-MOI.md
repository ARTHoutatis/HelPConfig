# Refaire les images et les modèles 3D du site

Le site n'utilise pas ces fichiers. Ils servent seulement à refaire `public/rendu/` et `public/3d/` avec Blender (gratuit).

Installer une fois, avec Python 3.13 : `pip install bpy pillow numpy shapely`.

Dossiers, à donner avant de lancer :
- `HC_RENDU` : dossier de travail pour les images brutes. Ne pas le publier.
- `HC_PUBLIC` : dossier `public` du site.

| Commande | Résultat |
| --- | --- |
| `python film.py` | 84 images du film de l'accueil (environ 15 min) |
| `python film.py tel` | version téléphone |
| `python scenes.py config,news,infos,donnees,fin` | images en tête de page et fin de l'accueil : une composition par page |
| `python images.py panne` | page 404 |
| `python noms.py` | place des noms de pièces sur le PC ouvert (`src/pages/film-noms.js`). À refaire si le film change |
| `python logo.py` | logo du site (`public/logo.svg`) |
| `python images.py bureau` puis `python zones.py` | le bureau de la documentation et ses zones à cliquer |
| `python visite.py` | visite du PC au doigt (téléphone) : la caméra va d'une pièce à l'autre. 11 arrêts et 70 images de passage (environ 20 min), et la carte des pièces à toucher (`src/pages/visite-zones.js`). `python visite.py essai 0 2 2.5` : petits essais |
| `python images.py pieces` | les couches du PC du configurateur |
| `python sortie.py film tel hero bandeaux bureau visite pieces` | halo, bords fondus et WebP dans `public/rendu/` |
| `python docs.py` | les modèles des 8 schémas, avec lumière calculée (`public/3d/`) |

**Mode clair** : les mêmes commandes, avec `HC_CLAIR=1` et un autre dossier de travail (`HC_RENDU`). Le studio devient blanc, le fond est transparent, puis `sortie.py` pose la couleur de la page et l'ombre. Résultat : `public/rendu/clair/`. Compter environ 1 heure pour tout. Les images d'attente des schémas (`public/3d/apercu/clair/`) sont des captures des vrais schémas.

- Une pièce = un fichier : `boitier.py`, `carte_mere.py`, `carte_graphique.py`, `memoire.py`, `stockage.py`, `alimentation.py`, `processeur.py`, `refroidissement.py`. `tour.py` assemble le PC, `bureau.py` ajoute l'écran, le clavier et la souris.
- `outils.py` : formes de base. `commun.py`, `circuit.py` : vis, câbles, circuits. `blend.py` : lumières et matières. `cuire.py` : calcul de la lumière dans une image.
- Aucun modèle de marque : les pièces sont inventées, aux vraies proportions.
- `studio.py` et `export.mjs` sont les anciens scripts. Ils ne servent plus.
