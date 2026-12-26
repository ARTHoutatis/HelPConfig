/* ============================================================
   HelPConfig - Textes de la documentation : quiz et mots expliqués.
   Chaque réponse doit déjà être écrite et sourcée dans le guide concerné.
   ============================================================ */

// Quiz par guide : [question, choix, numéro du bon choix (à partir de 0), explication]
export const QUIZ = {
    'pourquoi-monter': [
        ['Qui doit respecter la garantie légale de 2 ans ?', ['Le fabricant', 'Le vendeur professionnel', 'Personne si tu montes le PC'], 1, 'C\'est le vendeur, et monter le PC toi-même ne change rien.'],
        ['Une fiche dit seulement « alimentation 600 W ». Que faire ?', ['C\'est suffisant', 'Demander la marque et le modèle exact', 'Regarder la couleur'], 1, 'Sans modèle exact, tu ne peux pas vérifier la qualité.'],
        ['Quel chiffre montre le mieux la fluidité ?', ['Le FPS maximum', 'Les 1 % lows', 'Le nombre de ventilateurs'], 1, 'Ils mesurent les images les plus lentes, celles qui font les saccades.']
    ],
    cpu: [
        ['Combien de cœurs suffisent pour la plupart des jeux ?', ['4 cœurs', '6 à 8 cœurs rapides', '16 cœurs ou plus'], 1, 'Au-delà, le gain en jeu devient mince.'],
        ['Que veut dire le « F » dans i5-12400F ?', ['Plus rapide', 'Sans graphique intégré', 'Livré avec un ventirad'], 1, 'Il faut donc une carte graphique pour avoir une image.'],
        ['Tu as un Core i9 de 14e génération. Que faire en premier ?', ['Mettre le BIOS à jour', 'Retirer le ventirad', 'Désactiver la RAM'], 0, 'La mise à jour corrige un problème de stabilité connu.']
    ],
    'carte-mere': [
        ['Qu\'est-ce qui doit être identique sur le processeur et la carte mère ?', ['La marque', 'Le socket', 'La couleur'], 1, 'Un processeur AM5 ne va que sur une carte AM5.'],
        ['À quoi servent les VRM ?', ['À donner une tension stable au processeur', 'À afficher l\'image', 'À stocker les fichiers'], 0, 'S\'ils sont trop faibles, le processeur ralentit.'],
        ['Que permet une carte B850 et pas une B840 ?', ['Utiliser de la DDR4', 'Overclocker le processeur', 'Monter un Core Ultra'], 1, 'La B840 bloque l\'overclocking du processeur, malgré son nom proche.']
    ],
    ram: [
        ['Pour 32 Go, quel est le meilleur choix ?', ['1 × 32 Go', '2 × 16 Go', '4 × 8 Go'], 1, 'Deux barrettes activent le dual channel et restent faciles à stabiliser.'],
        ['Quel kit répond le plus vite ?', ['DDR5-6000 CL30', 'DDR5-6000 CL36', 'Ils sont pareils'], 0, 'À fréquence égale, un CL plus bas répond plus vite : 10 ns contre 12 ns.'],
        ['Ta DDR5-6000 tourne à 4800. Pourquoi ?', ['Elle est cassée', 'EXPO ou XMP n\'est pas activé', 'Il faut plus de RAM'], 1, 'Active le profil dans le BIOS.']
    ],
    gpu: [
        ['Combien de mémoire vidéo suffit pour jouer en 1080p ?', ['4 Go', '8 Go', '24 Go'], 1, '8 Go suffisent en 1080p et en compétitif. Dans quelques gros jeux, baisse les textures d\'un cran.'],
        ['La génération d\'images rend-elle le jeu plus réactif ?', ['Oui, toujours', 'Non, la latence peut même augmenter', 'Seulement en 4K'], 1, 'Elle ajoute des images à l\'écran, mais le jeu ne répond pas plus vite.'],
        ['Que faut-il mesurer avant d\'acheter ?', ['La place dans le boîtier', 'La taille du clavier', 'La longueur du câble réseau'], 0, 'Compare la longueur de la carte et le maximum du boîtier.']
    ],
    stockage: [
        ['Quel changement se sent le plus ?', ['Passer d\'un disque dur à un SSD', 'Passer du PCIe 4.0 au 5.0', 'Changer de marque'], 0, 'En jeu, le PCIe 5.0 n\'apporte presque rien de plus.'],
        ['Que veut dire M.2 ?', ['Une vitesse', 'Une forme de carte', 'Une marque'], 1, 'Un SSD M.2 peut être en NVMe, rapide, ou en SATA, plus lent.'],
        ['Quelle mémoire choisir pour le disque de Windows ?', ['TLC', 'QLC', 'Aucune différence'], 0, 'La TLC écrit plus vite sur la durée et supporte plus d\'écritures.']
    ],
    alimentation: [
        ['Que mesure le label 80 Plus Gold ?', ['La sécurité', 'Le rendement', 'Le bruit'], 1, 'Une alimentation Gold peut être moyenne : regarde aussi les tests.'],
        ['Peux-tu ouvrir une alimentation débranchée ?', ['Oui, sans danger', 'Non, jamais', 'Oui, après 5 minutes'], 1, 'Les condensateurs peuvent garder une charge dangereuse.'],
        ['Que choisir pour une RTX 5070 ?', ['Une 1000 W sans marque', 'Une bonne 750 W', 'Une 450 W'], 1, 'Nvidia demande 650 W au minimum : 750 W donnent une marge de sécurité.']
    ],
    boitiers: [
        ['Une carte mère ATX rentre-t-elle dans un boîtier Micro-ATX ?', ['Oui', 'Non', 'Seulement sans carte graphique'], 1, 'L\'inverse marche : une carte Micro-ATX va dans un boîtier ATX.'],
        ['Où entre l\'air frais, en général ?', ['Par l\'arrière', 'Par l\'avant et le bas', 'Par le haut'], 1, 'L\'air chaud sort par l\'arrière et le haut.'],
        ['Que faut-il vérifier dans un boîtier Mini-ITX ?', ['Le format de l\'alimentation', 'La marque de la RAM', 'La version de Windows'], 0, 'Beaucoup demandent une alimentation SFX, plus petite.']
    ],
    refroidissement: [
        ['Dans un AIO, où la pompe ne doit-elle pas être ?', ['Au point le plus haut du circuit', 'Sur le processeur', 'Plus bas que le radiateur'], 0, 'L\'air monte dans la pompe : elle fait du bruit et s\'use.'],
        ['Où brancher le ventilateur du ventirad ?', ['Sur un port USB', 'Sur CPU_FAN', 'Sur la carte graphique'], 1, 'La carte mère peut alors régler sa vitesse.'],
        ['Que faire avant de poser le ventirad ?', ['Retirer le film plastique', 'Mouiller le processeur', 'Enlever la pile'], 0, 'Avec le film, la chaleur ne passe plus.']
    ],
    ecrans: [
        ['Quel écran a l\'image la plus fine ?', ['27 pouces 1080p', '27 pouces 1440p', '27 pouces 4K'], 2, 'À taille égale, plus de pixels donne une image plus fine.'],
        ['Tu joues à 70 images par seconde. Un écran 240 Hz aide-t-il beaucoup ?', ['Oui, énormément', 'Peu : la carte graphique ne suit pas', 'Il double les images'], 1, 'L\'écran affiche seulement ce que la carte graphique produit.'],
        ['« 1 ms MPRT », est-ce le temps de changement d\'un pixel ?', ['Oui', 'Non, c\'est une autre mesure'], 1, 'Le temps de changement s\'appelle GtG.']
    ],
    'souris-clavier': [
        ['Comment mesurer sa main ?', ['Du poignet au bout du majeur', 'Du pouce au petit doigt', 'Le tour du poignet'], 0, 'Mesure aussi la largeur de la paume.'],
        ['Quel format garde les flèches, mais pas le pavé numérique ?', ['100 %', 'TKL', '60 %'], 1, 'Le TKL est un clavier complet sans pavé numérique.'],
        ['Que permet un clavier hot-swap ?', ['Changer les switchs sans soudure', 'Jouer sans fil', 'Changer la langue'], 0, 'Vérifie s\'il accepte 3 ou 5 broches.']
    ],
    'windows-11': [
        ['Que devient le contenu de la clé USB ?', ['Il est gardé', 'Il est effacé', 'Il est envoyé en ligne'], 1, 'Copie tes fichiers ailleurs avant de commencer.'],
        ['Où télécharger l\'outil d\'installation ?', ['Sur le site de Microsoft', 'Sur un forum', 'Dans un e-mail'], 0, 'C\'est la seule source sûre.'],
        ['Que faire juste après l\'installation ?', ['Mises à jour et pilotes', 'Ouvrir l\'alimentation', 'Retirer la RAM'], 0, 'Pense aussi au profil EXPO ou XMP et à la fréquence de l\'écran.']
    ],
    'prix-offres': [
        ['Pièce A : 100 € et 9 € de port. Pièce B : 105 €, port gratuit. Laquelle choisir ?', ['La pièce A', 'La pièce B', 'C\'est pareil'], 1, 'La A revient à 109 €, la B à 105 €.'],
        ['Que veut dire « périmé » à côté d\'un prix ?', ['Le produit est cassé', 'Le prix a été lu il y a plus de 24 h', 'La boutique a fermé'], 1, 'Vérifie le prix sur le site de la boutique.'],
        ['Les codes promo sont-ils déjà déduits ?', ['Oui', 'Non, il faut les saisir chez le marchand'], 1, 'Chaque code a ses conditions.']
    ]
};

// Mots expliqués : [titre, explication, façon dont le mot est écrit dans les guides]
export const MOTS = [
    ['BIOS', 'Le petit programme de la carte mère. Il démarre avant Windows et garde les réglages du matériel.', 'BIOS'],
    ['VRM', 'Les pièces de la carte mère qui donnent une tension stable au processeur.', 'VRM'],
    ['Overclocking', 'Faire tourner une pièce plus vite que prévu. Elle chauffe et consomme plus.', 'overclocking'],
    ['TDP', 'Un repère de chaleur et de consommation, en watts. Il aide à choisir le refroidissement.', 'TDP'],
    ['Dual channel', 'Deux barrettes travaillent en même temps. La mémoire peut échanger deux fois plus de données.', 'dual channel'],
    ['EXPO et XMP', 'Un réglage tout prêt dans le BIOS. Il fait tourner la RAM à la vitesse annoncée.', 'EXPO/XMP|EXPO|XMP'],
    ['QVL', 'La liste des barrettes testées par le fabricant de la carte mère.', 'QVL'],
    ['MT/s', 'Millions de transferts par seconde : la vitesse de la RAM.', 'MT/s'],
    ['NVMe', 'La façon rapide de parler à un SSD, par les lignes PCIe.', 'NVMe'],
    ['PCIe', 'La liaison rapide entre la carte mère, la carte graphique et le SSD. Chaque version double le débit.', 'PCIe'],
    ['Cache DRAM', 'Une petite mémoire rapide dans le SSD. Elle l\'aide à retrouver les fichiers.', 'cache DRAM|DRAM dédiée'],
    ['HMB', 'Le SSD emprunte un peu de RAM au PC, car il n\'a pas sa propre mémoire rapide.', 'HMB'],
    ['TBW', 'La quantité de données que tu peux écrire avant la fin de la garantie, en téraoctets.', 'TBW'],
    ['Socket', 'L\'emplacement du processeur sur la carte mère. Les deux doivent avoir le même.', 'sockets?'],
    ['Chipset', 'La puce qui fixe ce que la carte mère sait faire : ports, SSD, overclocking.', 'chipsets?'],
    ['iGPU', 'Une petite puce graphique dans le processeur. Elle suffit pour afficher Windows.', 'iGPU|graphique intégré'],
    ['VRAM', 'La mémoire de la carte graphique. Elle garde les textures du jeu.', 'VRAM|mémoire vidéo'],
    ['Upscaling', 'Le jeu est calculé en plus petit, puis agrandi. On gagne des images par seconde.', 'upscaling|upscaler'],
    ['Ray tracing', 'Des lumières et des reflets plus vrais, mais très lourds à calculer.', 'ray tracing'],
    ['FPS', 'Le nombre d\'images par seconde produites par le PC.', 'FPS'],
    ['Latence', 'Le temps d\'attente entre une demande et sa réponse.', 'latence'],
    ['AIO', 'Un watercooling tout prêt : pompe, tuyaux et radiateur, déjà remplis.', 'AIO'],
    ['Caloduc', 'Un tube de cuivre qui emporte la chaleur vers les ailettes.', 'caloducs?'],
    ['Rendement', 'La part de l\'électricité de la prise qui arrive aux pièces. Le reste devient de la chaleur.', 'rendement'],
    ['12V-2x6', 'Le connecteur à 16 broches de beaucoup de cartes graphiques récentes.', '12V-2x6'],
    ['ppp', 'Le nombre de pixels sur 2,54 cm. Plus il est haut, plus l\'image est fine.', 'ppp'],
    ['Ghosting', 'Une traînée derrière les objets qui bougent vite.', 'ghosting(?:/smearing)?'],
    ['TPM', 'Une puce de sécurité demandée par Windows 11.', 'TPM 2\\.0'],
    ['Switch', 'Le mécanisme sous chaque touche du clavier.', 'switchs?'],
    ['Pilote', 'Le programme qui permet à Windows d\'utiliser une pièce.', 'pilotes?']
];
