# DESIGN.md — NetsuNest

## Product
Extension Chrome pour X/Twitter. Quand on met un tweet en signet, on le range aussi dans ses propres dossiers, sauvegardés en local. Utilisateur : son auteur, sur ordinateur, en pleine lecture de son fil ; le menu doit se faire oublier en une seconde.

## Voice
- Langues : français (fr-FR, source, tutoiement) et anglais, mêmes clés dans `extension/shared/i18n.js`.
- Ton : direct, simple, calme. Jamais : technique, enthousiaste, publicitaire.
- Phrases courtes, comme on parle. Un seul mot par chose, le même sur X, dans le popup et dans la bibliothèque.

### Words we use
| Concept | Mot | Never say |
|---|---|---|
| Un message de X | tweet (en anglais : post) | publication |
| L'endroit où tout est gardé | bibliothèque | collection, base |
| Un rangement | dossier | catégorie, tag, étiquette |
| Les tweets sans dossier | À trier | inbox, non classés |
| Dossiers créés par le tri auto | Suggestions | IA, smart folders |
| Copier vers le disque | synchroniser, synchro (« Synchro OK ») | exporter (réservé au fichier JSON), copier |
| Le tri par mots-clés | Tri automatique | IA, magie |
| Ce qu'on garde de chaque tweet | Lien, Texte, Images, Vidéos (chacun garde aussi le précédent) | Tout, + Images |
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
| Crème | `#fbfaf8` / `#ffffff` | `#1d1a16` / `#6b645b` | `#c9822b` (`#1d1a16`) ; texte ambre `#935916` | `#a96619` | Premier look de NetsuNest. Texte ambre foncé le 2026-12-06 : `#a96619` sur fond teinté ne faisait que 3,7:1 |
| Brun | `#121110` / `#1b1917` | `#ece7e0` / `#a39b90` | `#c9822b` (`#1d1a16`) | `#e09a43` | Premier look de NetsuNest, en sombre ; proche de « Braise » de NetsuRush |
| Noir | `#000000` / `#0c0c0d` | `#f2f2f2` / `#a0a0a6` | `#f0a53c` (`#000000`) | `#f5b65a` | Noir pur, comme « Minuit » de NetsuRush (écrans OLED, pièce sombre) |
| Comme le système | Netsu clair ou Netsu | | | | Suit le réglage clair/sombre du système |

- Texte sur l'accent : toujours foncé (contraste ≥ 4,5:1 ; le blanc sur `#c9822b` ne fait que 3,1:1). Danger plein : texte blanc en clair, foncé en sombre.
- Le menu sur X suit le clair ou sombre de la page X, pas celui du système, avec les couleurs du thème choisi : Netsu ↔ Netsu clair, Crème ↔ Brun, Noir ↔ Netsu clair.
- Police : celle du système (`system-ui`), comme X, pour que le menu ne détonne pas.
- Rayons : 6 px (petits boutons-icônes dans une ligne : ⋯, chevron, fermer), 8 px (boutons, champs), 10 px (cartes), 14 px (menus, fenêtres, toasts). Ombre : une seule (`--shadow`), sur les menus, fenêtres et toasts ; rien d'autre n'a d'ombre.
- Texte : échelle `--text-xs` 12, `--text-sm` 13, `--text-md` 14, `--text-body` 15 (corps), `--text-lg` 17, `--text-xl` 20 (titres de fenêtre), `--text-2xl` 22 (titre de page). Rien sous 12 px. Chiffres qui changent en `tabular-nums`. Titres de section en casse de phrase, jamais en capitales espacées (comme le groupe « Suggestions » du menu sur X).
- Bordures : `--line` sépare ; `--line-strong` (≥ 3:1 sur fond et panneau) dessine le bord d'un champ de saisie, seul indice qui le fait voir. Décidé le 2026-12-06 (WCAG 1.4.11).
- Contrôles : jamais ceux du navigateur. Radios, cases, interrupteur et barres de défilement dessinés avec les variables du thème ; en mode contraste élevé de Windows, radios et cases reviennent au natif.
- Actions réversibles (ranger, retirer un tweet, déplacer ou renommer un dossier) : pas de confirmation, un toast avec « Annuler » (et Ctrl+Z). Seule la suppression d'un dossier demande confirmation. Décidé le 2026-12-06 : ranger vite sans fenêtre à chaque geste.
- Dossiers : un arbre dans la barre de gauche, actions dans un menu ⋯ (aussi clic droit et Maj+F10), glisser un tweet sur un dossier pour l'y ranger ; le bouton « Ranger » reste l'autre chemin.
- Lecteur vidéo : nos propres contrôles (lire, position, son, plein écran), blanc sur un voile noir comme sur X quel que soit le thème, parce qu'ils sont posés sur l'image. Barre visible à l'arrêt, au survol et au focus. Décidé le 2026-12-06 : pas de contrôles du navigateur.
- Messages sur X (erreur, récupération des signets) : panneau aux couleurs du thème, dans le clair ou sombre de X ; une erreur reste jusqu'à sa croix.
- Mouvement : 120 à 160 ms sur couleur, opacité et `transform` seulement ; rien avec `prefers-reduced-motion`.
- Liste : les tweets hors écran ne sont pas mis en page (`content-visibility: auto`) ; avec 2 000 tweets, la mise en page à l'ouverture passe de ~430 ms à ~30 ms.
