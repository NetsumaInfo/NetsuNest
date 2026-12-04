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
| `extension/shared/picker.js` | Menu de rangement (script classique, partagé par X et la bibliothèque) |
| `extension/library/` | Page bibliothèque et réglages |
| `test/e2e.mjs`, `test/fixture-x.html` | Test de bout en bout sur une copie du DOM de X |

## Commandes
| Tâche | Commande |
|---|---|
| Test de bout en bout (Chrome réel, extension chargée) | `node test/e2e.mjs <chemin vers playwright-core> [dossier de sortie]` |
| Redessiner les icônes provisoires | `node scripts/make-icons.mjs` |

Pas de build, pas de dépendances : charger `extension/` via `chrome://extensions` → « Charger l'extension non empaquetée ».

## Règles
- UI et textes suivent [`DESIGN.md`](DESIGN.md). Le lire avant d'écrire un écran, un composant ou un texte visible.
- Toute écriture de données passe par un message au service worker ; `sync.js` n'écrit jamais dans `chrome.storage`.
- Chaque modification d'un tweet appelle `touch(tweet)` (incrémente `rev`) pour que la synchro réécrive son fichier.
- Retirer un signet sur X ne supprime rien dans NetsuNest (décision produit).
- Les content scripts ne peuvent pas importer de modules : `picker.js` et `extract.js` restent des scripts classiques.
