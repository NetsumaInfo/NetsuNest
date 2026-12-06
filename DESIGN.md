# DESIGN.md — NetsuNest

## Product
Extension Chrome pour X/Twitter. Quand on met un tweet en signet, on le range aussi dans ses propres dossiers, sauvegardés en local. Utilisateur : son auteur, sur ordinateur, en pleine lecture de son fil ; le menu doit se faire oublier en une seconde.

## Voice
- Langue : français seulement (fr-FR), tutoiement.
- Ton : direct, simple, calme. Jamais : technique, enthousiaste, publicitaire.
- Phrases courtes, comme on parle.

### Words we use
| Concept | Mot | Never say |
|---|---|---|
| L'endroit où tout est gardé | bibliothèque | collection, base |
| Un rangement | dossier | catégorie, tag, étiquette |
| Les tweets sans dossier | À trier | inbox, non classés |
| Dossiers créés par le tri auto | Suggestions | IA, smart folders |
| Copier vers le disque | synchroniser, synchro | exporter (réservé au fichier JSON) |
| Enlever un tweet de la bibliothèque | retirer | supprimer (réservé aux dossiers) |

### Examples
- « Sans dossier, le tweet reste dans « À trier ». »
- « Sur X, clique sur le bouton signet d'un tweet : il arrive ici, et tu choisis son dossier. »
- « NetsuNest a été mis à jour : recharge la page. »

## Look
- Direction : « nid » sur bleu nuit. Thème par défaut **Netsu**, tiré de l'icône : fond bleu nuit, accent ambre du signet, cyan de la mascotte pour le focus et les liens. Choisi le 2026-12-04, pour reprendre les couleurs des autres apps Netsu.
- Thèmes : valeurs dans `extension/shared/themes.js` (seule source, appliquée en variables CSS à la page et au menu sur X).

| Thème | Fond / panneau | Texte / atténué | Accent (texte dessus) | Focus | D'où ça vient |
|---|---|---|---|---|---|
| Netsu (défaut) | `#0b1722` / `#0f1e2e` | `#e4edf4` / `#8fa5b8` | `#f0a53c` (`#0b1722`) | cyan `#22d3e6` | Icône : tuile `#0b1722`, dégradé `#132838 → #060c13`, signet `#f0a53c`, mascotte `#00d2e5` |
| Netsu clair | `#f3f6f9` / `#ffffff` | `#0f1e2e` / `#53687b` | `#c97d12` (`#0f1e2e`) | `#0890a1` | Netsu en clair ; neutres bleutés comme le thème « Clair » de NetsuRush (`#f4f6f9`) |
| Crème | `#fbfaf8` / `#ffffff` | `#1d1a16` / `#6b645b` | `#c9822b` (`#1d1a16`) | `#a96619` | Premier look de NetsuNest |
| Brun | `#121110` / `#1b1917` | `#ece7e0` / `#a39b90` | `#c9822b` (`#1d1a16`) | `#e09a43` | Premier look de NetsuNest, en sombre ; proche de « Braise » de NetsuRush |
| Noir | `#000000` / `#0c0c0d` | `#f2f2f2` / `#a0a0a6` | `#f0a53c` (`#000000`) | `#f5b65a` | Noir pur, comme « Minuit » de NetsuRush (écrans OLED, pièce sombre) |
| Comme le système | Netsu clair ou Netsu | | | | Suit le réglage clair/sombre du système |

- Texte sur l'accent : toujours foncé (contraste ≥ 4,5:1 ; le blanc sur `#c9822b` ne fait que 3,1:1). Danger plein : texte blanc en clair, foncé en sombre.
- Le menu sur X suit le clair ou sombre de la page X, pas celui du système, avec les couleurs du thème choisi : Netsu ↔ Netsu clair, Crème ↔ Brun, Noir ↔ Netsu clair.
- Police : celle du système (`system-ui`), comme X, pour que le menu ne détonne pas.
- Rayons : 8 px (boutons, champs), 10 px (cartes), 14 px (menus, fenêtres). Ombre : une seule, sur les menus et fenêtres.
- Contrôles : jamais ceux du navigateur. Radios, cases, interrupteur et barres de défilement dessinés avec les variables du thème ; en mode contraste élevé de Windows, radios et cases reviennent au natif.
- Actions réversibles (ranger, retirer un tweet, déplacer ou renommer un dossier) : pas de confirmation, un toast avec « Annuler » (et Ctrl+Z). Seule la suppression d'un dossier demande confirmation. Décidé le 2026-12-06 : ranger vite sans fenêtre à chaque geste.
- Dossiers : un arbre dans la barre de gauche, actions dans un menu ⋯ (aussi clic droit et Maj+F10), glisser un tweet sur un dossier pour l'y ranger ; le bouton « Ranger » reste l'autre chemin.
- Mouvement : 120 à 160 ms sur couleur, opacité et position ; rien avec `prefers-reduced-motion`.
