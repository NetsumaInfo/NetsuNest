# AGENTS.md — NetsuNest

Extension Chrome MV3 pour X. Pas de build, pas de dépendances : charger `extension/` dans Chrome (« Charger l'extension non empaquetée »).

## Commandes
| Tâche | Commande |
|---|---|
| Test de bout en bout (Chrome réel, extension chargée, faux X) | `node test/e2e.mjs <chemin vers playwright-core> [dossier de sortie]` |
| Captures du README (`docs/images/`) | `node test/readme-shots.mjs <chemin vers playwright-core>` |
| Tests du serveur MCP | `cd mcp && npm install && node --test test/server.test.js` |
| Lancer le serveur MCP | `node mcp/server.js <dossier NetsuNest>` |

- `test/e2e-ux.mjs` fait partie de `test/e2e.mjs` : chaque `FAIL` met le code de sortie à 1.
- Le faux X (`test/intercept.mjs`) passe par CDP au niveau du navigateur : `context.route` de Playwright n'atteint ni les onglets ouverts par l'extension ni son service worker.
- `NETSUGATE_PATH=<NetsuGate local>` remplace la dépendance `netsugate` du MCP.

## Règles
- UI et textes suivent `DESIGN.md`. Le lire avant d'écrire un écran, un composant ou un texte visible.
- Seul `extension/background.js` écrit dans `chrome.storage` (file `update()`). Tout le reste envoie un message ; `extension/lib/sync.js` n'y écrit jamais.
- Chaque modification d'un tweet appelle `touch(tweet)` (incrémente `rev`), sinon son fichier sur le disque n'est pas réécrit.
- Un seul niveau de sous-dossier (`folder.parentId`) : fichiers du disque, MCP et changements de l'agent en dépendent. Déplacer ou renommer passe par `moveFolder` / `renameFolder`, qui marquent les tweets (`markFoldersDirty`).
- Tous les sélecteurs de X sont dans `extension/content/extract.js`. X sert les signets sous /i/history (/i/bookmarks y redirige).
- `extension/content/importer.js` ne tourne que si le service worker répond `importHello` (la fenêtre qu'il a ouverte). Récupération rapide par défaut : arrêt après 30 tweets connus d'affilée ; `full: true` lit tout.
- Une synchro vers le disque dure au plus 40 s puis se relance (`more`) : Chrome arrête un service worker occupé plusieurs minutes.
- Les content scripts ne peuvent pas importer de modules : `extension/shared/picker.js`, `extension/content/extract.js` et `extension/shared/i18n.js` restent des scripts classiques.
- Aucun texte visible en dur : ajouter la clé dans `extension/shared/i18n.js`, en `fr` et en `en`.
- Le serveur MCP n'écrit jamais `index.json` ni les `.md` : il dépose un fichier par changement dans .netsunest-agent/ops du dossier du disque (`.tmp` puis renommé), appliqué par `extension/lib/agent.js`.
- Retirer un signet sur X ne supprime rien dans NetsuNest (décision produit).
- Couleurs : seule source `extension/shared/themes.js`.
