# AGENTS.md — NetsuNest

Extension Chrome (Manifest V3) pour X/Twitter : au clic sur le signet, le tweet est gardé dans `chrome.storage` et rangé dans des dossiers à soi, puis recopié dans un dossier du disque (`.md` par tweet, `index.json`, `media/`).

## Structure
| Chemin | Rôle |
|---|---|
| `extension/manifest.json` | Manifest MV3 |
| `extension/background.js` | Service worker : **seul** endroit qui écrit dans `chrome.storage` (messages `saveTweet`, `setTweetFolders`…) |
| `extension/lib/store.js` | État, file d'écriture, dossiers |
| `extension/lib/sync.js` | Copie vers le disque (File System Access API), handle gardé dans IndexedDB |
| `extension/lib/files.js` | Chemins et contenu Markdown |
| `extension/lib/autosort.js` | Tri auto local par mots-clés et domaines |
| `extension/content/extract.js` | Lecture d'un tweet dans le DOM de X : **tous** les sélecteurs X sont ici |
| `extension/content/content.js` | Écoute le clic sur `[data-testid=bookmark]` |
| `extension/content/importer.js` | Récupère **tous** les signets dans la fenêtre que le service worker ouvre (`/i/bookmarks` redirige vers `/i/history`) ; tourne seulement si le service worker répond `importHello` |
| `extension/lib/fx.js` | Complète un post via l'API FxTwitter (fichier vidéo, texte long) |
| `extension/popup/` | Petite fenêtre au clic sur l'icône |
| `test/intercept.mjs` | Faux X pour le test (CDP) : sert aussi les onglets ouverts par l'extension et son service worker |
| `extension/shared/i18n.js` | Tous les textes, en français (source) et en anglais |
| `extension/lib/agent.js` | Applique les changements de l'agent (`.netsunest-agent/ops/*.json` dans le dossier du disque) |
| `mcp/` | Serveur MCP (NetsuGate code mode) : lit `index.json`, écrit les changements de l'agent |
| `extension/shared/themes.js` | Thèmes de couleur (seule source des valeurs), appliqués à la bibliothèque et au menu sur X |
| `extension/shared/picker.js` | Menu de rangement (script classique, partagé par X et la bibliothèque) |
| `extension/library/` | Page bibliothèque et réglages |
| `extension/library/ui.js` | Menu d'actions et toast (Annuler) de la bibliothèque |
| `test/e2e.mjs`, `test/fixture-x.html` | Test de bout en bout sur une copie du DOM de X |
| `test/e2e-ux.mjs` | Partie du test sur la bibliothèque (arbre, menu, glisser, Annuler) : chaque `FAIL` met le code de sortie à 1 |

## Commandes
| Tâche | Commande |
|---|---|
| Test de bout en bout (Chrome réel, extension chargée) | `node test/e2e.mjs <chemin vers playwright-core> [dossier de sortie]` |
| Tests du serveur MCP | `cd mcp && NETSUGATE_PATH=<NetsuGate local> node --test test/server.test.js` (sans la variable : `npm install` d'abord) |
| Lancer le serveur MCP | `node mcp/server.js <dossier NetsuNest>` |

Pas de build, pas de dépendances : charger `extension/` via `chrome://extensions` → « Charger l'extension non empaquetée ».

## Règles
- UI et textes suivent [`DESIGN.md`](DESIGN.md). Le lire avant d'écrire un écran, un composant ou un texte visible.
- Toute écriture de données passe par un message au service worker ; `sync.js` n'écrit jamais dans `chrome.storage`.
- Chaque modification d'un tweet appelle `touch(tweet)` (incrémente `rev`) pour que la synchro réécrive son fichier.
- Retirer un signet sur X ne supprime rien dans NetsuNest (décision produit).
- Un seul niveau de sous-dossier (`folder.parentId`) : les fichiers du disque, le MCP et les changements de l'agent en dépendent. Déplacer ou renommer un dossier passe par `moveFolder` / `renameFolder`, qui marquent ses tweets (`markFoldersDirty`) pour que leurs fichiers changent de place.
- Les content scripts ne peuvent pas importer de modules : `picker.js`, `extract.js` et `i18n.js` restent des scripts classiques.
- Aucun texte visible en dur : ajouter la clé dans `shared/i18n.js`, en `fr` et en `en`.
- Le serveur MCP n'écrit jamais `index.json` ni les `.md` : il ne dépose que des fichiers dans `.netsunest-agent/ops/` (nom `.tmp` puis renommé).
