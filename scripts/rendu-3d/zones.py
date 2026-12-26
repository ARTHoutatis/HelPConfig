# Récrit les zones à cliquer de « Visite ton futur PC » d'après le contour des objets dans l'image.
# Lancer après images.py bureau :  python zones.py [zones.json] [documentation.html]
import sys, json, re, os
S = os.environ.get('HC_RENDU', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'travail')) + '/autres/zones.json'
P = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/pages/documentation.html')
Z = json.load(open(sys.argv[1] if len(sys.argv) > 1 else S)); P = sys.argv[2] if len(sys.argv) > 2 else P
L, H = 1600, 860

# id, nom, phrase d'aide, point visé dans l'image (rangé de haut en bas : les fils ne se croisent pas)
TOUR = [
    ('boitiers', 'Boîtier', "Il protège les pièces. Ses ventilateurs font entrer l'air frais.", (332, 166)),
    ('ram', 'RAM', 'La mémoire de travail du PC.', (552, 219)),
    ('cpu', 'Processeur', 'Le cerveau du PC. En vrai, il est caché sous le ventirad.', (511, 274)),
    ('refroidissement', 'Ventirad', 'Il garde le processeur au frais.', (408, 322)),
    ('stockage', 'SSD', 'Il garde Windows, tes jeux et tes fichiers.', (500, 337)),
    ('gpu', 'Carte graphique', 'Elle calcule les images du jeu.', (384, 402)),
    ('carte-mere', 'Carte mère', 'Elle relie toutes les pièces entre elles.', (470, 456)),
    ('alimentation', 'Alimentation', 'Elle donne du courant à toutes les pièces.', (362, 556)),
]
AUTOUR = [
    ('ecrans', 'Écran', 'Taille, résolution et fréquence : ce que tu regardes toute la journée.', (884, 158)),
    ('souris-clavier', 'Souris et clavier', 'La bonne taille pour ta main et pour ton bureau.', (950, 812)),
]
HAUT, PAS, FIN = 190, 64, 262      # première ligne, écart entre deux lignes, fin de la partie droite


def points(k): return ' '.join('%d,%d' % (round(x * L), round(y * H)) for x, y in Z[k])


def zone(k, nom, texte, dedans):
    t = ' ' * 32
    return f'''{t}<a href="#{k}" class="doc-jump visite-zone" data-section="{k}" data-nom="{nom}" data-texte="{texte}" aria-label="{nom} : ouvrir le guide">
{t}    <polygon class="v-zone" points="{points(k)}"/>
''' + ''.join(f'{t}    {d}\n' for d in dedans) + f'{t}</a>'


lignes = []
# Les grandes pièces d'abord : les petites restent au-dessus et gardent leur clic.
ordre = ['boitiers', 'carte-mere', 'refroidissement', 'cpu', 'gpu', 'ram', 'stockage', 'alimentation']
rang = {k: i for i, (k, *_) in enumerate(TOUR)}
for k in ordre:
    _, nom, texte, (x, y) = TOUR[rang[k]]; Y = HAUT + PAS * rang[k]
    lignes.append(zone(k, nom, texte, [f'<rect class="v-prise" x="0" y="{Y - 46}" width="{FIN}" height="{PAS - 2}"/>', f'<path class="v-fil" d="M0 {Y}H{FIN}L{x} {y}"/>', f'<circle class="v-point" cx="{x}" cy="{y}" r="4.5"/>', f'<text class="v-nom" x="0" y="{Y - 12}">{nom}</text>']))
autour = [zone(k, nom, texte, [f'<text class="v-nom" x="{x}" y="{y}">{nom}</text>']) for k, nom, texte, (x, y) in AUTOUR]
t = ' ' * 28
svg = f'''{t}<svg class="visite" viewBox="0 0 {L} {H}" role="group" aria-label="PC ouvert, avec son écran, son clavier et sa souris. Chaque pièce ouvre son guide.">
{t}    <image class="visite-image" data-image="/rendu/bureau.webp" width="{L}" height="{H}"/>
''' + '\n'.join(autour + lignes) + f'\n{t}</svg>'
s = open(P, encoding='utf-8').read()
a = s.index('<svg class="visite"'); b = s.index('</svg>', a) + 6
a = s.rindex('\n', 0, a) + 1
s = s[:a] + svg + s[b:]
open(P, 'w', encoding='utf-8', newline='').write(s)
print('zones écrites :', len(TOUR) + len(AUTOUR))
