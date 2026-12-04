# DESIGN.md — NetsuNest

## Product
Extension Chrome pour X/Twitter. Quand on met un tweet en signet, on le range aussi dans ses propres dossiers, sauvegardés en local. Utilisateur : Haim, sur ordinateur, en pleine lecture de son fil ; le menu doit se faire oublier en une seconde.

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
- Direction : chaud et discret, « nid » : fond crème clair ou brun très sombre, accent ambre. Choisi par Claude le 2026-12-04, à valider par Haim.
- Couleurs : accent `#c9822b`, accent fort `#a96619` (clair) / `#e09a43` (sombre), danger `#c23a2b`.
- Police : celle du système (`system-ui`), comme X, pour que le menu ne détonne pas.
- Le menu sur X suit le thème de la page X (clair ou sombre), pas celui du système.
- Rayons : 8 px (boutons), 10 px (cartes), 14 px (menus, fenêtres).
