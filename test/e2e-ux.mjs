// Library page: folder tree, actions menu, moving folders (and their files on disk), drag to
// file, Undo, the picker in the library, empty states, narrow window. Called by e2e.mjs with its
// Chrome; each check prints OK or FAIL, and the failed ones are returned.
import path from "node:path";

export async function run({ library, sendMsg, out }) {
  const failed = [];
  const check = (name, ok, detail = "") => {
    console.log(`${ok ? "OK  " : "FAIL"} ${name}${detail !== "" ? ` — ${detail}` : ""}`);
    if (!ok) failed.push(name);
  };
  const shot = (name, options = {}) => library.screenshot({ path: path.join(out, name), ...options });
  const wait = (ms = 250) => library.waitForTimeout(ms);
  const store = () => library.evaluate(() => chrome.storage.local.get(["tweets", "folders"]));
  const byPath = (st, p) => {
    const [a, b] = p.split(" / ");
    const top = Object.values(st.folders).find((f) => !f.parentId && !f.auto && f.name === a);
    return b ? Object.values(st.folders).find((f) => f.parentId === top?.id && f.name === b) : top;
  };
  const item = (id) => library.locator(`[role=treeitem][data-id="${id}"]`);
  const row = (id) => library.locator(`[role=treeitem][data-id="${id}"] > .tree-row`);
  const focusKey = () => library.evaluate(() => document.activeElement?.dataset?.focusKey ?? document.activeElement?.className ?? document.activeElement?.tagName);
  const norm = (text) => String(text ?? "").replace(/ /g, " ");
  const menuItems = async () => (await library.locator(".menu [role=menuitem]").allTextContents()).map(norm);
  const pickMenu = (label) => library.locator(".menu [role=menuitem]", { hasText: label }).first().click();
  const toastText = async () => norm(await library.locator("#toasts .toast-text").textContent().catch(() => ""));
  const syncOpfs = () => library.evaluate(async () => {
    const { syncToDisk } = await import("../lib/sync.js");
    const root = await navigator.storage.getDirectory();
    const go = async () => {
      const st = await chrome.storage.local.get(["folders", "tweets", "pendingDeletes", "settings"]);
      const outcome = await syncToDisk({ ...st, pendingDeletes: st.pendingDeletes ?? [] }, root);
      await chrome.runtime.sendMessage({ type: "applySyncOutcome", outcome });
    };
    await go();
    const list = [];
    async function walk(dir, prefix) { for await (const [n, h] of dir.entries()) h.kind === "directory" ? await walk(h, prefix + n + "/") : list.push(prefix + n); }
    await walk(root, "");
    return list;
  });

  // A library shaped like the real one: 11 folders, posts in parents and in sub-folders.
  // In front: Chrome does not draw a background tab, and its dialogs and screenshots then stall.
  await library.bringToFront();
  await library.setViewportSize({ width: 1280, height: 860 });
  await library.evaluate(() => localStorage.removeItem("netsunest-collapsed"));
  await sendMsg({ type: "setSettings", settings: { lang: "fr", theme: "netsu", sort: "recent" } });
  const PATHS = ["Blender", "Vidéo / Montage & motion design", "Vidéo / Modèles de génération", "Jeux vidéo / Inspiration", "Jeux vidéo / Créer avec l'IA", "Jeux vidéo / Astuces", "Inspiration anime / MAD · AMV · MMV", "IA / Skills & prompts", "Dev / Outils & dépôts GitHub", "Articles", "À lire plus tard"];
  for (const p of PATHS) await sendMsg({ type: "createFolder", path: p });
  const TEXTS = [
    "Un level design tout en verticalité, à garder pour plus tard.",
    "Direction artistique incroyable pour un jeu indé en pixel art.",
    "La palette de ce jeu est parfaite, regardez les ombres.",
    "Astuce : désactive le motion blur, le jeu tourne deux fois mieux.",
    "Mon setup de nœuds pour des matériaux procéduraux propres.",
    "Geometry nodes : une ville entière en 20 minutes.",
    "Transition match cut, tout se joue sur le son.",
    "Ma liste de prompts pour écrire des skills qui marchent.",
    "Thread sur la typographie des génériques de séries.",
    "Ce montage MAD sur un vieux classique, le rythme est fou.",
    "Comment j'organise mes signets depuis trois ans.",
    "Petite carte pour comprendre les licences open source.",
  ];
  const seed = TEXTS.map((text, i) => {
    const id = "18680000000000001" + String(i).padStart(2, "0");
    const handle = ["pixelnid", "blendfr", "cutcut", "promptlab", "lecture"][i % 5];
    return { id, url: `https://x.com/${handle}/status/${id}`, author: { name: handle.replace(/^./, (c) => c.toUpperCase()), handle }, text, date: new Date(Date.UTC(2026, 10, 20 + i)).toISOString(), images: [], links: [] };
  });
  await sendMsg({ type: "saveTweets", tweets: seed });
  let st = await store();
  const F = Object.fromEntries(PATHS.map((p) => [p, byPath(st, p).id]));
  const S = seed.map((tw) => tw.id);
  const fileIn = (i, ...paths) => sendMsg({ type: "setTweetFolders", tweetId: S[i], folderIds: paths.map((p) => F[p]) });
  await fileIn(0, "Jeux vidéo / Inspiration");
  await fileIn(1, "Jeux vidéo / Inspiration");
  await fileIn(2, "Jeux vidéo / Inspiration");
  await fileIn(3, "Jeux vidéo / Astuces");
  await fileIn(4, "Blender");
  await fileIn(5, "Blender");
  await fileIn(6, "Vidéo / Montage & motion design");
  await fileIn(7, "IA / Skills & prompts");
  await fileIn(9, "Inspiration anime / MAD · AMV · MMV");
  await library.reload();
  await wait(600);
  st = await store();
  const JV = byPath(st, "Jeux vidéo").id;
  const VID = byPath(st, "Vidéo").id;

  // ---------- tree, counts, folding ----------
  check("parent shows its total, sub-folders included", (await row(JV).locator(".count").textContent()) === "4", await row(JV).locator(".count").textContent());
  check("parents start unfolded", (await item(JV).getAttribute("aria-expanded")) === "true");
  await shot("20-sidebar-expanded.png");
  await row(JV).locator(".twisty").click();
  await row(VID).locator(".twisty").click();
  await wait();
  check("chevron folds a parent", (await item(JV).getAttribute("aria-expanded")) === "false" && !(await item(F["Jeux vidéo / Inspiration"]).isVisible()));
  await library.locator("#auto-toggle").click().catch(() => {});
  await wait();
  await shot("21-sidebar-collapsed.png");
  await library.reload();
  await wait(600);
  check("folded parents stay folded after reload", (await item(JV).getAttribute("aria-expanded")) === "false" && (await item(VID).getAttribute("aria-expanded")) === "false");
  await library.locator("#mine-toggle").click();
  await wait();
  check("Mes dossiers folds", (await library.locator("#mine-toggle").getAttribute("aria-expanded")) === "false" && !(await library.locator("#my-folders").isVisible()));
  await library.reload();
  await wait(600);
  check("Mes dossiers stays folded after reload", !(await library.locator("#my-folders").isVisible()));
  await library.locator("#mine-toggle").click();
  await wait();

  // ---------- keyboard in the tree ----------
  await library.locator("#my-folders [role=treeitem][tabindex='0']").focus();
  await library.keyboard.press("j");
  check("a letter jumps to the folder", (await focusKey()) === `tree:${JV}`, await focusKey());
  await library.keyboard.press("ArrowRight");
  await wait();
  check("Right unfolds", (await item(JV).getAttribute("aria-expanded")) === "true" && (await focusKey()) === `tree:${JV}`);
  await library.keyboard.press("ArrowRight");
  const firstChild = await focusKey();
  check("Right again goes to the first sub-folder", firstChild.startsWith("tree:") && firstChild !== `tree:${JV}`, firstChild);
  await library.keyboard.press("ArrowLeft");
  check("Left goes back to the parent", (await focusKey()) === `tree:${JV}`);
  await library.keyboard.press("Shift+F10");
  await wait();
  const jvMenu = await menuItems();
  check("Shift+F10 opens the actions menu", jvMenu.join("|") === "Nouveau sous-dossier|Renommer|Déplacer dans…Impossible : il a des sous-dossiers.|Supprimer le dossier", jvMenu.join("|"));
  check("menu: focus on its first item", (await library.evaluate(() => document.activeElement?.textContent)) === "Nouveau sous-dossier");
  await library.keyboard.press("ArrowDown");
  check("menu: Down moves", (await library.evaluate(() => document.activeElement?.textContent)) === "Renommer");
  await library.keyboard.press("Escape");
  await wait();
  check("menu: Escape closes and gives focus back", (await library.locator(".menu").count()) === 0 && (await focusKey()) === `tree:${JV}`);
  await library.keyboard.press("Enter");
  await wait();
  check("Enter opens the folder", (await library.locator("#view-title").textContent()) === "Jeux vidéo");
  check("folder view lists the sub-folders' posts", (await library.locator(".card.post").count()) === 4);

  // ---------- new sub-folder, rename, name already taken ----------
  await row(F.Blender).click({ button: "right" });
  await wait();
  await shot("22-menu-open.png");
  await pickMenu("Nouveau sous-dossier");
  await wait();
  check("new sub-folder: a field opens under the parent", await library.locator(`[data-id="${F.Blender}"] .inline-field input`).isVisible());
  await library.keyboard.type("Rendus");
  await shot("22b-new-subfolder-field.png", { clip: { x: 0, y: 60, width: 300, height: 500 } });
  await library.keyboard.press("Enter");
  await wait(400);
  st = await store();
  const rendus = byPath(st, "Blender / Rendus");
  check("sub-folder created inside Blender", Boolean(rendus), JSON.stringify(rendus));
  check("focus on the new sub-folder", (await focusKey()) === `tree:${rendus?.id}`, await focusKey());
  await sendMsg({ type: "setTweetFolders", tweetId: S[10], folderIds: [rendus.id] });
  const revBefore = (await store()).tweets[S[10]].rev;
  await library.keyboard.press("F2");
  await wait();
  await library.keyboard.press("Control+A");
  await library.keyboard.type("Rendus Cycles");
  await library.keyboard.press("Enter");
  await wait(400);
  st = await store();
  check("F2 renames", st.folders[rendus.id].name === "Rendus Cycles");
  check("rename marks its posts for the disk", st.tweets[S[10]].rev > revBefore, `${revBefore} -> ${st.tweets[S[10]].rev}`);
  check("rename toast with Undo", (await toastText()) === "Renommé en « Rendus Cycles »." && (await library.locator("#toasts .toast-action").count()) === 1, await toastText());
  await row(F.Blender).click({ button: "right" });
  await pickMenu("Nouveau sous-dossier");
  await library.keyboard.type("rendus cycles");
  await library.keyboard.press("Enter");
  await wait();
  check("a name already used is refused in the field", (await library.locator(".inline-field input").getAttribute("aria-invalid")) === "true" && (await library.locator(".inline-hint").textContent()).includes("déjà"), await library.locator(".inline-hint").textContent());
  await library.keyboard.press("Escape");
  await wait();
  check("Escape leaves the field, focus back on the parent", (await library.locator(".inline-field").count()) === 0 && (await focusKey()) === `tree:${F.Blender}`, await focusKey());
  const dup = await sendMsg({ type: "renameFolder", folderId: F["Jeux vidéo / Astuces"], name: "Inspiration" });
  check("renameFolder refuses a sibling's name", dup.ok === false, dup.error);

  // ---------- move: to the top, back, merge, and what stays forbidden ----------
  let files = await syncOpfs();
  const astucesFile = (p) => files.some((f) => f.startsWith(p) && f.endsWith(`${S[3]}.md`));
  check("before the move, the post file is in Jeux vidéo/Astuces", astucesFile("Jeux vidéo/Astuces/"));
  const astuces = F["Jeux vidéo / Astuces"];
  await row(astuces).click({ button: "right" });
  await pickMenu("Déplacer dans…");
  await wait();
  check("move: the destinations", (await menuItems()).join("|").includes("Dans « Mes dossiers »|À lire plus tard|Articles|Blender"), (await menuItems()).join("|"));
  await shot("23-menu-move.png");
  const rev3 = (await store()).tweets[S[3]].rev;
  await pickMenu("Dans « Mes dossiers »");
  await wait(400);
  st = await store();
  check("moved to the top level", st.folders[astuces].parentId === null);
  check("move marks its posts for the disk", st.tweets[S[3]].rev > rev3);
  files = await syncOpfs();
  check("on disk the file moved to Astuces/", astucesFile("Astuces/") && !astucesFile("Jeux vidéo/Astuces/"), files.filter((f) => f.includes(S[3])).join(", "));
  check("move toast", (await toastText()).includes("déplacé dans « Mes dossiers »"), await toastText());
  await library.locator("#toasts .toast-action").click();
  await wait(400);
  st = await store();
  check("Undo puts it back in Jeux vidéo", st.folders[astuces].parentId === JV);
  files = await syncOpfs();
  check("on disk the file is back in Jeux vidéo/Astuces", astucesFile("Jeux vidéo/Astuces/"));
  await row(VID).click({ button: "right" });
  check("a parent with sub-folders cannot move into another", (await library.locator(".menu [role=menuitem]", { hasText: "Déplacer" }).getAttribute("aria-disabled")) === "true");
  await library.keyboard.press("Escape");
  const nested = await sendMsg({ type: "moveFolder", folderId: VID, parentId: F.Blender });
  check("moveFolder refuses a second level", nested.ok === false, nested.error);
  const intoChild = await sendMsg({ type: "moveFolder", folderId: F.Articles, parentId: F["Jeux vidéo / Inspiration"] });
  check("moveFolder refuses a sub-folder as parent", intoChild.ok === false, intoChild.error);
  await sendMsg({ type: "createFolder", path: "IA / Lecture" });
  await sendMsg({ type: "createFolder", path: "Lecture" });
  await sendMsg({ type: "setTweetFolders", tweetId: S[11], folderIds: [byPath(await store(), "Lecture").id] });
  const merged = await sendMsg({ type: "moveFolder", folderId: byPath(await store(), "Lecture").id, parentId: byPath(await store(), "IA").id });
  st = await store();
  check("same name at the destination: the two merge", merged.result?.merged === true && !byPath(st, "Lecture") && st.tweets[S[11]].folderIds.includes(byPath(st, "IA / Lecture").id));

  // ---------- drag a post onto a folder ----------
  await library.locator("[data-focus-key='view:all']").click();
  await wait(300);
  const card = (i) => library.locator(`.card.post[data-id="${S[i]}"]`);
  await card(8).scrollIntoViewIfNeeded();
  // Chrome's own drag loop cannot be driven over CDP here: the drag events are sent by the page,
  // with a real DataTransfer, to the same handlers the mouse reaches.
  const drag = (tweetId, targetSelector, phase) => library.evaluate(({ tweetId, targetSelector, phase }) => {
    const card = document.querySelector(`.card.post[data-id="${tweetId}"]`);
    const target = document.querySelector(targetSelector);
    const rect = target.getBoundingClientRect();
    const at = { clientX: rect.left + 40, clientY: rect.top + rect.height / 2, bubbles: true, cancelable: true };
    if (phase !== "drop") {
      window.__dt = new DataTransfer();
      card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      card.dispatchEvent(new DragEvent("dragstart", { dataTransfer: window.__dt, bubbles: true }));
      target.dispatchEvent(new DragEvent("dragenter", { ...at, dataTransfer: window.__dt }));
      const over = new DragEvent("dragover", { ...at, dataTransfer: window.__dt });
      target.dispatchEvent(over);
      return { accepted: over.defaultPrevented, lit: Boolean(target.closest(".drop-target") ?? target.querySelector(".drop-target")) };
    }
    target.dispatchEvent(new DragEvent("drop", { ...at, dataTransfer: window.__dt }));
    card.dispatchEvent(new DragEvent("dragend", { dataTransfer: window.__dt, bubbles: true }));
    return { left: document.querySelectorAll(".drop-target, .card.dragging").length };
  }, { tweetId, targetSelector, phase });
  const over = await drag(S[8], `[data-id="${F.Articles}"] > .tree-row`, "over");
  check("dragging over a folder lights it up and accepts the drop", over.lit && over.accepted, JSON.stringify(over));
  check("while dragging, the card fades and the sidebar says what to do", await library.evaluate(() => document.querySelector(".card.dragging") !== null && getComputedStyle(document.querySelector(".drop-hint")).display !== "none"));
  await shot("24-drag-highlight.png");
  const dropped = await drag(S[8], `[data-id="${F.Articles}"] > .tree-row`, "drop");
  check("drag ends clean", dropped.left === 0);
  await wait(400);
  st = await store();
  check("drop files the post in the folder", st.tweets[S[8]].folderIds.includes(F.Articles), JSON.stringify(st.tweets[S[8]].folderIds));
  check("drop toast", (await toastText()) === "Rangé dans « Articles ».", await toastText());
  await shot("24b-toast-filed.png");
  await library.locator("#toasts .toast-action").click();
  await wait(400);
  check("Undo takes it out again", (await store()).tweets[S[8]].folderIds.length === 0);
  await drag(S[4], "[data-drop=inbox]", "over");
  await drag(S[4], "[data-drop=inbox]", "drop");
  await wait(400);
  check("drop on À trier takes the post out of its folders", (await store()).tweets[S[4]].folderIds.length === 0, await toastText());
  await library.locator("#toasts .toast-action").click();
  await wait(300);

  // ---------- re-render keeps focus and cards ----------
  await card(5).locator("[data-action=arrange]").focus();
  await library.evaluate((id) => (document.querySelector(`.card.post[data-id="${id}"]`).dataset.mark = "kept"), S[5]);
  await library.evaluate(() => chrome.storage.local.set({ syncStatus: { ok: true, message: "À jour", at: new Date().toISOString() } }));
  await sendMsg({ type: "setTweetFolders", tweetId: S[11], folderIds: [] });
  await wait(400);
  check("a change elsewhere keeps the focus", (await focusKey()) === `arrange:${S[5]}`, await focusKey());
  check("a change elsewhere keeps the other cards", (await card(5).getAttribute("data-mark")) === "kept");

  // ---------- remove with Undo, no confirm ----------
  await card(10).locator(".btn.danger").click();
  await wait(400);
  check("Retirer removes at once", !(await store()).tweets[S[10]] && (await library.locator("#confirm").evaluate((d) => d.open)) === false);
  check("focus goes to the next post", (await focusKey())?.startsWith("arrange:"), await focusKey());
  check("remove toast", (await toastText()) === "Tweet retiré.", await toastText());
  await library.locator("#view-title").focus();
  await library.keyboard.press("Control+z");
  await wait(500);
  st = await store();
  check("Ctrl+Z brings the post back, in its folder", Boolean(st.tweets[S[10]]) && st.tweets[S[10]].folderIds.includes(rendus.id));

  // ---------- picker in the library ----------
  await card(9).locator("[data-action=arrange]").click();
  await wait(300);
  const pick = library.locator("[data-netsunest=picker]");
  await library.keyboard.type("insp");
  await wait(200);
  check("picker search shows the parent of a sub-folder", (await pick.evaluate((h) => [...h.shadowRoot.querySelectorAll(".name")].map((n) => n.textContent).join("|"))).includes("Jeux vidéo / Inspiration"));
  await library.keyboard.press("ArrowDown");
  check("picker: Down goes from the search to the list", await pick.evaluate((h) => h.shadowRoot.activeElement?.type === "checkbox"));
  await pick.evaluate((h) => { const s = h.shadowRoot.querySelector("input[type=search]"); s.value = ""; s.dispatchEvent(new Event("input")); });
  await pick.evaluate((h) => [...h.shadowRoot.querySelectorAll(".row-wrap")].find((r) => r.textContent.trim() === "Blender").querySelector(".sub").click());
  await wait(200);
  await library.keyboard.type("Matériaux");
  await shot("25-picker-subfolder.png");
  await library.keyboard.press("Enter");
  await wait(400);
  st = await store();
  const mat = byPath(st, "Blender / Matériaux");
  check("picker creates a sub-folder in place and files the post", Boolean(mat) && st.tweets[S[9]].folderIds.includes(mat.id));
  await library.keyboard.press("Escape");
  await wait(300);
  check("picker closed, focus back on Ranger", (await focusKey()) === `arrange:${S[9]}`, await focusKey());

  await row(F.Blender).click();
  await wait(300);
  await card(5).locator("[data-action=arrange]").click();
  await wait(300);
  await pick.evaluate((h) => [...h.shadowRoot.querySelectorAll("label.row")].find((r) => r.textContent.trim() === "Blender").querySelector("input").click());
  await wait(400);
  check("unticked post stays in view while its picker is open", await card(5).isVisible());
  await library.keyboard.press("Escape");
  await wait(300);
  check("and leaves the folder view once closed", (await card(5).count()) === 0);

  // ---------- titles, empty states ----------
  await row(JV).click();
  await row(F["Jeux vidéo / Inspiration"]).click();
  await wait(300);
  check("sub-folder title has its parent as a link", (await library.locator("#view-title .crumb").textContent()) === "Jeux vidéo");
  await library.locator("#view-title .crumb").click();
  await wait(200);
  check("the parent link opens the parent", (await library.locator("#view-title").textContent()) === "Jeux vidéo");
  await row(F["À lire plus tard"]).click();
  await wait(300);
  check("empty folder says how to fill it", (await library.locator(".empty").textContent()).includes("Glisse un tweet"));
  await shot("26-empty-folder.png");
  await library.locator("#search").fill("zzz");
  await row(F.Blender).click();
  await wait(200);
  check("search with no match in a folder offers to search everywhere", (await library.locator(".empty").textContent()).includes("Chercher dans tous les tweets"));
  await library.locator("#search").fill("");
  await library.keyboard.press("Escape");

  // ---------- suggestions: keep, merged into my folder of the same name ----------
  await sendMsg({ type: "saveTweets", tweets: [{ id: "1868000000000000199", url: "https://x.com/llm/status/1868000000000000199", author: { name: "LLM", handle: "llm" }, text: "Un nouveau modèle llm et un prompt claude", images: [], links: [] }] });
  await sendMsg({ type: "autoSortInbox" });
  await wait(500);
  st = await store();
  const autoIA = Object.values(st.folders).find((f) => f.auto && !f.parentId && f.name === "IA");
  check("auto-sort made an « IA » suggestion", Boolean(autoIA));
  if (autoIA) {
    if ((await library.locator("#auto-toggle").getAttribute("aria-expanded")) === "false") await library.locator("#auto-toggle").click();
    await row(autoIA.id).click({ button: "right" });
    check("suggestion menu", (await menuItems()).join("|") === "Garder ce dossier|Supprimer le dossier", (await menuItems()).join("|"));
    await pickMenu("Garder ce dossier");
    await wait(400);
    st = await store();
    check("kept suggestion joins my « IA »", !st.folders[autoIA.id] && st.tweets["1868000000000000199"].folderIds.includes(byPath(st, "IA").id));
  }

  // ---------- delete with the confirm ----------
  await row(F["À lire plus tard"]).click({ button: "right" });
  await pickMenu("Supprimer le dossier");
  await wait(250);
  check("delete asks first, focus on Annuler", (await library.locator("#confirm").evaluate((d) => d.open)) && (await library.evaluate(() => document.activeElement?.id)) === "confirm-cancel");
  await library.locator("#confirm-ok").click();
  await wait(400);
  check("folder deleted", !(await store()).folders[F["À lire plus tard"]]);

  // ---------- Settings › X bookmarks: check the whole list again ----------
  await library.evaluate(() => {
    window.__sent = [];
    const send = NestPicker.send;
    NestPicker.send = (message) => (window.__sent.push(message), send(message));
  });
  const lastBefore = (await library.evaluate(() => chrome.storage.local.get("lastImport"))).lastImport?.at;
  await library.locator("#open-settings").click();
  await wait(300);
  check("settings: the sync note says it reads only the new bookmarks", (await library.locator("[data-i18n='set.autoFetchNote']").textContent()).includes("seulement les nouveaux signets X"));
  check("settings: « Tout revérifier » with its hint", (await library.locator("#fetch-all").textContent()) === "Tout revérifier" && (await library.locator("#fetch-all-note").textContent()) === "Relit toute la liste de signets X, plus long. Utile si un ancien signet manque.");
  await library.locator("#fetch-all").scrollIntoViewIfNeeded();
  await wait(200);
  await shot("30-settings-fetch-all.png");
  await library.locator("#fetch-all").click();
  await library.waitForFunction(() => !document.querySelector("#fetch-all[aria-busy]"), null, { timeout: 120_000 });
  const sent = await library.evaluate(() => window.__sent.filter((m) => m.type === "fetchBookmarks"));
  const lastAfter = (await library.evaluate(() => chrome.storage.local.get("lastImport"))).lastImport;
  check("« Tout revérifier » asks for the full list", sent.length === 1 && sent[0].full === true, JSON.stringify(sent));
  check("the full fetch ran to its end", lastAfter?.at !== lastBefore && !lastAfter?.error, JSON.stringify(lastAfter));
  await library.bringToFront(); // the fetch window took the focus
  await library.keyboard.press("Escape");
  await wait(200);
  await library.evaluate(() => document.querySelector("#settings").open && document.querySelector("#settings").close());

  // ---------- video player, search count, labels shared with the popup ----------
  await library.locator("[data-focus-key='view:all']").click();
  await wait(300);
  const wrap = library.locator(".player-wrap").first();
  check("video uses the page's own controls", (await wrap.count()) === 1 && (await wrap.locator("video.player").getAttribute("controls")) === null && (await wrap.locator(".player-big").getAttribute("aria-label")) === "Lire la vidéo");
  // A real (if short) video, recorded from a canvas, in place of the test file.
  await wrap.locator("video").evaluate(async (video) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 180 });
    const ctx = canvas.getContext("2d");
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm" });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.start();
    let hue = 190;
    const timer = setInterval(() => { ctx.fillStyle = `hsl(${(hue += 4)} 60% 40%)`; ctx.fillRect(0, 0, 320, 180); }, 33);
    await new Promise((r) => setTimeout(r, 2500));
    recorder.stop();
    await new Promise((r) => (recorder.onstop = r));
    clearInterval(timer);
    video.dataset.testSrc = video.src;
    video.src = URL.createObjectURL(new Blob(chunks, { type: "video/webm" }));
  });
  await wrap.scrollIntoViewIfNeeded();
  await wrap.locator(".player-big").focus();
  await library.keyboard.press("Enter");
  await wait(600);
  check("Enter on the big button plays, focus on Pause", (await wrap.getAttribute("data-state")) === "playing" && (await library.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Mettre en pause", await wrap.getAttribute("data-state"));
  await library.keyboard.press("Space");
  await wait(300);
  check("Space pauses, the bar stays with the time", (await wrap.getAttribute("data-state")) === "paused" && (await wrap.locator(".play-pause").getAttribute("aria-label")) === "Lire la vidéo" && (await wrap.locator(".player-time").textContent()) !== "0:00", await wrap.locator(".player-time").textContent());
  await wrap.locator(".player-seek").focus();
  await shot("31-player.png", { clip: await wrap.boundingBox() });
  check("position bar is a named slider", (await wrap.locator(".player-seek").getAttribute("role")) === "slider" && (await wrap.locator(".player-seek").getAttribute("aria-label")) === "Position dans la vidéo");
  await wrap.locator("video").evaluate((video) => { video.src = video.dataset.testSrc; video.play().catch(() => {}); });
  await wait(800);
  check("a video that does not load falls back to its link on X", (await library.locator(".player-wrap").count()) === 0 && (await library.locator(".video-thumb .video-badge").first().textContent()) === "Vidéo à voir sur X");
  await library.locator("#search").fill("palette");
  await wait(900);
  check("search count is announced", norm(await library.locator("#search-status").textContent()) === "1 tweet", await library.locator("#search-status").textContent());
  await library.locator("#search").fill("");
  await wait(200);
  check("settings name the switch as the popup does", (await library.locator("label[for=auto-sort]").textContent()) === "Tri automatique");

  // ---------- light theme, narrow window ----------
  await sendMsg({ type: "setSettings", settings: { theme: "netsu-light" } });
  await library.locator("[data-focus-key='view:all']").click();
  await wait(300);
  await row(F["Jeux vidéo / Inspiration"]).click({ button: "right" });
  await pickMenu("Déplacer dans…");
  await wait(200);
  await shot("27-light-menu-move.png");
  await library.keyboard.press("Escape");
  await library.keyboard.press("Escape");
  await library.locator("#toasts .icon-btn").click().catch(() => {});
  await sendMsg({ type: "setSettings", settings: { theme: "netsu" } });
  await library.setViewportSize({ width: 600, height: 860 });
  await wait(400);
  check("narrow: the folders hide behind a button", (await library.locator("#side-toggle").isVisible()) && !(await library.locator("#side").isVisible()));
  await shot("28-narrow-list.png");
  await library.locator("#side-toggle").click();
  await wait(300);
  check("narrow: the button opens the folders", await library.locator("#side").isVisible());
  await shot("29-narrow-drawer.png");
  await library.keyboard.press("Escape");
  await wait(300);
  check("narrow: Escape closes them, focus back on the button", !(await library.locator("#side").isVisible()) && (await library.evaluate(() => document.activeElement?.id)) === "side-toggle");
  await library.locator("#side-toggle").click();
  await row(F.Blender).click();
  await wait(300);
  check("narrow: choosing a folder closes the drawer", !(await library.locator("#side").isVisible()) && (await library.locator("#view-title").textContent()) === "Blender");
  await library.setViewportSize({ width: 1280, height: 860 });

  console.log(`library UX: ${failed.length ? `${failed.length} FAILED: ${failed.join(", ")}` : "all checks OK"}`);
  return failed;
}
