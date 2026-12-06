import { loadRootHandle, rootStatus, saveRootHandle, syncToDisk } from "../lib/sync.js";
import { ICON_PATHS, el, menuIsOpen, openMenu, svg, toast, undoLast } from "./ui.js";

const $ = (id) => document.getElementById(id);
const send = (message) => NestPicker.send(message);
const { t, tn } = NestI18n;

let state = { folders: {}, tweets: {}, settings: {}, syncStatus: null, syncProgress: null };
let view = { kind: "all" }; // all | inbox | folder

async function load() {
  state = await chrome.storage.local.get(["folders", "tweets", "settings", "syncStatus", "syncProgress", "lastImport"]);
  state.folders ??= {};
  state.tweets ??= {};
  state.settings = { media: "images", autoSort: false, lang: "auto", theme: NestThemes.DEFAULT, sort: "recent", autoFetch: "off", ...(state.settings ?? {}) };
  applyTheme();
  NestI18n.setLanguage(state.settings.lang);
  NestI18n.translatePage();
  // Each interval says it in full to a screen reader: "Toutes les 6 h".
  for (const input of document.querySelectorAll("[data-every]")) input.setAttribute("aria-label", t("set.autoFetchEvery", { n: t(input.dataset.every) }));
  document.title = t("lib.title");
  if (view.kind === "folder" && !state.folders[view.id]) view = { kind: "all" };
  render();
}

// A lasting message above the posts (a fetch running, an error to fix), closed by its button.
function showBanner(text) {
  $("banner").hidden = false;
  requestAnimationFrame(() => ($("banner-text").textContent = text));
}
const showError = (error) => showBanner(error.message ?? String(error));

async function act(message) {
  try {
    return await send(message);
  } catch (error) {
    toast(error.message ?? String(error), { tone: "error" });
    return null;
  }
}

// Re-rendering replaces nodes: focus goes back to the new copy of the focused one (data-focus-key).
function keepFocus(run) {
  const key = document.activeElement?.dataset?.focusKey;
  run();
  if (key && (document.activeElement === document.body || !document.activeElement?.isConnected)) {
    document.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }
}

// ---------- theme ----------

const systemDark = matchMedia("(prefers-color-scheme: dark)");

function applyTheme() {
  const theme = state.settings.theme;
  localStorage.setItem("netsunest-theme", theme);
  return NestThemes.apply(document.documentElement, NestThemes.pageMode(theme, systemDark.matches));
}
systemDark.addEventListener("change", () => state.settings.theme === "system" && applyTheme());

// One radio per theme, with a preview of its light and dark palettes ("system") or of its own.
function renderThemeOptions() {
  const box = $("theme-options");
  if (box.childElementCount) {
    for (const label of box.querySelectorAll(".theme-name-text")) label.textContent = t(`theme.${label.dataset.theme}`);
    return;
  }
  const half = (name) => {
    const p = NestThemes.PALETTES[name];
    return el("span", { class: "swatch-half", style: `background:${p.bg}` }, [el("i", { style: `background:${p.fg};opacity:.75` }), el("i", { style: `background:${p.accent}` })]);
  };
  const check = '<svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  for (const name of NestThemes.ORDER) {
    const theme = NestThemes.THEMES[name];
    const radio = el("input", { type: "radio", name: "theme", value: name });
    radio.addEventListener("change", () => {
      state.settings.theme = name;
      applyTheme();
      act({ type: "setSettings", settings: { theme: name } });
    });
    const mark = el("span", { class: "theme-check" });
    mark.innerHTML = check;
    box.append(
      el("label", { class: "theme" }, [
        radio,
        el("span", { class: "swatch", "aria-hidden": "true" }, theme.fixed ? [half(theme.fixed)] : [half(theme.light), half(theme.dark)]),
        el("span", { class: "theme-name" }, [el("span", { class: "theme-name-text", "data-theme": name, textContent: t(`theme.${name}`) }), mark]),
      ]),
    );
  }
}

// ---------- dialogs ----------

const TABBABLE = "button, [href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex='-1'])";

// Elements Tab can reach inside root, in order: one radio per group, nothing hidden or disabled.
function tabbables(root) {
  return [...root.querySelectorAll(TABBABLE)].filter((node) => {
    if (node.disabled || node.closest("[hidden]") || !node.getClientRects().length) return false;
    if (node.type === "radio" && !node.checked) return !root.querySelector(`input[type=radio][name="${node.name}"]:checked`);
    return true;
  });
}

// Modal dialog: focus starts on `focus`, Tab and Shift+Tab stay inside, Escape closes (native),
// and focus goes back to the element that opened it. A re-render may have replaced that element
// meanwhile: its data-focus-key finds the new copy.
function openDialog(dialog, focus) {
  const opener = document.activeElement;
  const key = opener?.dataset?.focusKey;
  dialog.showModal();
  (focus ?? dialog.querySelector("h2[tabindex]") ?? tabbables(dialog)[0])?.focus();
  dialog.addEventListener("close", () => {
    const target = opener?.isConnected ? opener : key && document.querySelector(`[data-focus-key="${CSS.escape(key)}"]`);
    target?.focus({ preventScroll: true });
  }, { once: true });
}

for (const dialog of document.querySelectorAll("dialog.modal")) {
  dialog.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const items = tabbables(dialog);
    if (!items.length) return;
    const index = items.indexOf(document.activeElement);
    if (e.shiftKey && index <= 0) {
      e.preventDefault();
      items.at(-1).focus();
    } else if (!e.shiftKey && index === items.length - 1) {
      e.preventDefault();
      items[0].focus();
    }
  });
}

// Destructive confirm: focus starts on Cancel; resolves true only on the confirm button.
function confirmAction({ title, body, confirm }) {
  const dialog = $("confirm");
  $("confirm-title").textContent = title;
  $("confirm-body").textContent = body;
  $("confirm-ok").textContent = confirm;
  dialog.returnValue = "";
  openDialog(dialog, $("confirm-cancel"));
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true }));
}

// After the focused element is removed, keep keyboard users on the page heading, not on body.
function focusHeading() {
  if (document.activeElement === document.body || !document.activeElement?.isConnected) $("view-title").focus({ preventScroll: true });
}

// ---------- folders ----------

// "recent": newest bookmark first (savedAt follows the order of X's bookmarks), "oldest": the
// reverse, "posted": newest post first, by the date X shows on it.
const SORTS = {
  recent: (a, b) => (b.savedAt ?? "").localeCompare(a.savedAt ?? ""),
  oldest: (a, b) => (a.savedAt ?? "").localeCompare(b.savedAt ?? ""),
  posted: (a, b) => (b.date ?? b.savedAt ?? "").localeCompare(a.date ?? a.savedAt ?? ""),
};
const tweetList = () => Object.values(state.tweets).sort(SORTS[state.settings.sort] ?? SORTS.recent);
const inFolder = (tweet, id) => tweet.folderIds.includes(id) || tweet.folderIds.some((f) => state.folders[f]?.parentId === id);
const countIn = (id) => Object.values(state.tweets).filter((tweet) => inFolder(tweet, id)).length;
const countText = (n) => tn("lib.count", n, { count: new Intl.NumberFormat(NestI18n.lang).format(n) });

function childrenOf(parentId, auto) {
  return Object.values(state.folders)
    .filter((f) => (f.parentId ?? null) === parentId && Boolean(f.auto) === auto)
    .sort((a, b) => a.name.localeCompare(b.name, NestI18n.lang, { sensitivity: "base" }));
}

function fullName(folder) {
  const parent = folder.parentId && state.folders[folder.parentId];
  return parent ? `${parent.name} / ${folder.name}` : folder.name;
}

const nameTaken = (parentId, name, auto, exceptId) =>
  Object.values(state.folders).some((f) => f.id !== exceptId && (f.parentId ?? null) === (parentId ?? null) && Boolean(f.auto) === Boolean(auto) && f.name.toLowerCase() === name.replace(/\s+/g, " ").trim().toLowerCase());

function selectView(next) {
  view = next;
  setDrawer(false);
  render();
}

async function moveFolder(folder, parentId) {
  const result = await act({ type: "moveFolder", folderId: folder.id, parentId });
  if (!result) return;
  if (parentId) setCollapsed(parentId, false);
  if (view.kind === "folder" && view.id === folder.id) view = { kind: "folder", id: result.folderId };
  await load();
  if (result.merged) return toast(t("lib.merged", { name: folder.name }));
  const where = parentId ? state.folders[parentId]?.name : t("lib.myFolders");
  toast(t("lib.moved", { name: folder.name, where }), { undo: () => send({ type: "moveFolder", folderId: folder.id, parentId: result.previousParentId }) });
}

async function deleteFolder(folder) {
  const children = childrenOf(folder.id, Boolean(folder.auto));
  const ok = await confirmAction({ title: t("lib.deleteFolderTitle", { name: folder.name }), body: t(children.length ? "lib.deleteFolderBodyChildren" : "lib.deleteFolderBody"), confirm: t("lib.deleteFolder") });
  if (!ok) return;
  const gone = new Set([folder.id, ...children.map((f) => f.id)]);
  await act({ type: "deleteFolder", folderId: folder.id });
  if (view.kind === "folder" && gone.has(view.id)) view = { kind: "all" };
  await load();
  focusHeading();
}

async function keepFolder(folder) {
  const result = await act({ type: "adoptFolder", folderId: folder.id });
  if (!result) return;
  setCollapsed("section:mine", false);
  if (view.kind === "folder" && view.id === folder.id) view = { kind: "folder", id: result.folderId };
  await load();
  toast(t("lib.kept", { name: folder.name }));
}

// The actions of a folder, shared by its ⋯ button, a right-click, Shift+F10 and the page header.
function folderMenuItems(folder) {
  const remove = { label: t("lib.deleteFolder"), danger: true, onSelect: () => deleteFolder(folder) };
  if (folder.auto) return [{ label: t("lib.keep"), title: t("lib.keepHint"), onSelect: () => keepFolder(folder) }, "sep", remove];
  const items = [];
  if (!folder.parentId) items.push({ label: t("lib.newSubfolder"), onSelect: () => startEdit({ kind: "sub", parentId: folder.id }) });
  items.push({ label: t("lib.rename"), onSelect: () => startEdit({ kind: "rename", folderId: folder.id }) });
  const hasChildren = childrenOf(folder.id, false).length > 0;
  const parents = childrenOf(null, false).filter((f) => f.id !== folder.id && f.id !== folder.parentId);
  const toTop = Boolean(folder.parentId);
  const nowhere = !parents.length && !toTop;
  items.push({
    label: t("lib.move"),
    childLabel: t("lib.moveTitle", { name: folder.name }),
    disabled: hasChildren || nowhere,
    note: hasChildren ? t("lib.moveHasChildren") : nowhere ? t("lib.moveNowhere") : undefined,
    children: () => [
      ...(toTop ? [{ label: t("lib.moveTop"), onSelect: () => moveFolder(folder, null) }] : []),
      ...(toTop && parents.length ? ["sep"] : []),
      ...parents.map((p) => ({ label: p.name, onSelect: () => moveFolder(folder, p.id) })),
    ],
  });
  items.push("sep", remove);
  return items;
}

function openFolderMenu(folder, { anchor, at }) {
  openMenu({
    anchor,
    at,
    label: t("lib.folderActions", { name: folder.name }),
    items: folderMenuItems(folder),
    returnTo: () => document.querySelector(`[data-focus-key="tree:${folder.id}"]`) ?? (anchor?.isConnected ? anchor : null),
    onClose: () => renderSidebar(),
  });
}

// ---------- sidebar: views, then my folders and suggestions as trees ----------

// Folded parents and sections, kept in this browser only (a look preference, not data).
const COLLAPSE_KEY = "netsunest-collapsed";
const collapsed = new Set((() => {
  try {
    return JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? "[]");
  } catch {
    return [];
  }
})());
function setCollapsed(key, on) {
  if (on) collapsed.add(key);
  else collapsed.delete(key);
  localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...collapsed]));
}

// The name field shown in the tree: a new folder, a new sub-folder, or a new name.
let editing = null; // { kind: "new" | "sub" | "rename", parentId?, folderId? }

function viewButton(label, count, kind) {
  const active = view.kind === kind;
  return el("li", {}, el("button", {
    class: `nav${active ? " active" : ""}`,
    type: "button",
    "data-focus-key": `view:${kind}`,
    "data-drop": kind === "inbox" ? "inbox" : undefined,
    "aria-current": active ? "page" : "false",
    onclick: () => selectView({ kind }),
  }, [el("span", { class: "nav-name", textContent: label }), el("span", { class: "count", textContent: String(count) })]));
}

function treeItem(folder, level) {
  const children = level === 1 ? childrenOf(folder.id, Boolean(folder.auto)) : [];
  const count = countIn(folder.id);
  const active = view.kind === "folder" && view.id === folder.id;
  const subEditing = editing?.kind === "sub" && editing.parentId === folder.id;
  const open = subEditing || (children.length > 0 && !collapsed.has(folder.id));
  const holdsActive = !open && children.some((c) => view.id === c.id);
  const li = el("li", {
    role: "treeitem",
    "aria-level": String(level),
    "aria-selected": String(active),
    "aria-current": active ? "page" : undefined,
    "aria-expanded": children.length ? String(open) : undefined,
    "aria-label": `${folder.name}, ${countText(count)}`,
    tabIndex: -1,
    "data-id": folder.id,
    "data-focus-key": `tree:${folder.id}`,
  });
  if (editing?.kind === "rename" && editing.folderId === folder.id) {
    li.append(editField(folder.name, level));
  } else {
    li.append(el("div", { class: `tree-row${active ? " active" : ""}${holdsActive ? " holds-active" : ""}`, title: fullName(folder) }, [
      children.length
        ? el("span", { class: "twisty", title: t(open ? "lib.collapse" : "lib.expand", { name: folder.name }) }, svg(ICON_PATHS.chevron, 14))
        : el("span", { class: "twisty-space" }),
      el("span", { class: "nav-name", textContent: folder.name }),
      el("span", { class: "count", textContent: String(count) }),
      el("button", { class: "row-more", type: "button", tabIndex: -1, "aria-hidden": "true", title: t("lib.folderActions", { name: folder.name }), onmousedown: (e) => e.preventDefault() }, svg(ICON_PATHS.more)),
    ]));
  }
  if (children.length || subEditing) {
    const group = el("ul", { role: "group", class: "folders", hidden: !open }, children.map((child) => treeItem(child, 2)));
    if (subEditing) group.append(editField("", 2));
    li.append(group);
  }
  return li;
}

function fillTree(tree, items) {
  tree.replaceChildren(...items);
  // One Tab stop per tree: the open folder, else the first one.
  const all = [...tree.querySelectorAll("[role=treeitem]")];
  const current = all.find((li) => li.getAttribute("aria-selected") === "true" && !li.parentElement.closest("[hidden]")) ?? all[0];
  if (current) current.tabIndex = 0;
}

function renderSidebar() {
  keepFocus(() => {
    const tweets = Object.values(state.tweets);
    $("views").replaceChildren(
      viewButton(t("lib.all"), tweets.length, "all"),
      viewButton(t("lib.inbox"), tweets.filter((tw) => tw.folderIds.length === 0).length, "inbox"),
    );
    const mine = childrenOf(null, false).map((f) => treeItem(f, 1));
    if (editing?.kind === "new") mine.unshift(editField("", 1));
    fillTree($("my-folders"), mine);
    const auto = childrenOf(null, true).map((f) => treeItem(f, 1));
    fillTree($("auto-folders"), auto);
    $("auto-section").hidden = auto.length === 0;
    for (const [section, list] of [["mine", "my-folders"], ["auto", "auto-folders"]]) {
      const open = !collapsed.has(`section:${section}`) || (section === "mine" && Boolean(editing));
      $(`${section}-toggle`).setAttribute("aria-expanded", String(open));
      $(list).hidden = !open || (section === "mine" && mine.length === 0);
    }
    $("mine-empty").hidden = mine.length > 0 || collapsed.has("section:mine");
  });
}

// ---------- name field in the tree ----------

let editInput = null;

function editField(value, level) {
  const spec = editing;
  const placeholder = t(spec.kind === "sub" ? "lib.subfolderName" : spec.kind === "rename" ? "lib.newName" : "lib.folderNameHint");
  const input = el("input", { class: "field-input", type: "text", value, placeholder, maxLength: 80, spellcheck: false, "aria-label": placeholder, "aria-describedby": "inline-hint" });
  const hint = el("span", { class: "inline-hint", id: "inline-hint", textContent: t("lib.inlineHint") });
  let done = false;

  const problem = (name) => {
    if (spec.kind === "new" && name.includes("/")) return null; // "Parent / Child": created or found as is
    const folder = spec.folderId && state.folders[spec.folderId];
    const parentId = spec.kind === "sub" ? spec.parentId : folder?.parentId ?? null;
    const auto = spec.kind === "sub" ? state.folders[spec.parentId]?.auto : folder?.auto;
    return nameTaken(parentId, name.replace(/\//g, "-"), auto, spec.folderId) ? t("err.nameTaken", { name }) : null;
  };

  const finish = async (save, byKeyboard) => {
    if (done) return;
    const name = input.value.trim();
    const unchanged = spec.kind === "rename" && name === state.folders[spec.folderId]?.name;
    const issue = save && name && !unchanged ? problem(name) : null;
    if (issue && byKeyboard) {
      hint.textContent = issue;
      hint.classList.add("error");
      input.setAttribute("aria-invalid", "true");
      return;
    }
    done = true;
    editing = null;
    editInput = null;
    let focusId = spec.kind === "rename" ? spec.folderId : spec.kind === "sub" ? spec.parentId : null;
    if (issue) toast(issue, { tone: "error" });
    else if (save && name && !unchanged) {
      const result =
        spec.kind === "rename"
          ? await act({ type: "renameFolder", folderId: spec.folderId, name })
          : await act({ type: "createFolder", ...(spec.kind === "sub" ? { parentId: spec.parentId, name } : { path: name }) });
      if (spec.kind !== "rename" && result?.id) focusId = result.id;
      if (spec.kind === "rename" && result) {
        toast(t("lib.renamed", { name: result.folder.name }), { undo: () => send({ type: "renameFolder", folderId: spec.folderId, name: result.previous }) });
      }
    }
    await load();
    if (byKeyboard) (focusId ? document.querySelector(`[data-focus-key="tree:${focusId}"]`) : $("new-folder"))?.focus();
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // the tree's arrow keys and letters stay out of the field
    if (e.key === "Enter") finish(true, true);
    if (e.key === "Escape") {
      e.preventDefault();
      finish(false, true);
    }
  });
  input.addEventListener("input", () => {
    if (!input.hasAttribute("aria-invalid")) return;
    input.removeAttribute("aria-invalid");
    hint.classList.remove("error");
    hint.textContent = t("lib.inlineHint");
  });
  input.addEventListener("blur", () => finish(true, false));
  input.addEventListener("click", (e) => e.stopPropagation());
  input.addEventListener("contextmenu", (e) => e.stopPropagation());
  editInput = input;
  return el("li", { role: "none", class: `inline-field level-${level}` }, [input, hint]);
}

function startEdit(spec) {
  editing = spec;
  if (spec.parentId) setCollapsed(spec.parentId, false);
  setCollapsed("section:mine", false);
  setDrawer(true, false);
  renderSidebar();
  editInput?.focus();
  editInput?.select();
}

// ---------- tree: mouse and keyboard ----------

const visibleItems = (tree) => [...tree.querySelectorAll("[role=treeitem]")].filter((li) => !li.parentElement.closest("[hidden]"));

function focusItem(tree, li) {
  if (!li) return;
  for (const item of tree.querySelectorAll("[role=treeitem]")) item.tabIndex = -1;
  li.tabIndex = 0;
  li.focus();
}

function toggleFolder(id, open) {
  setCollapsed(id, !open);
  renderSidebar();
}

for (const tree of [$("my-folders"), $("auto-folders")]) {
  tree.addEventListener("click", (e) => {
    const li = e.target.closest("[role=treeitem]");
    if (!li || e.target.closest(".inline-field")) return;
    const folder = state.folders[li.dataset.id];
    if (!folder) return;
    if (e.target.closest(".row-more")) return openFolderMenu(folder, { anchor: e.target.closest(".row-more") });
    if (e.target.closest(".twisty")) return toggleFolder(folder.id, li.getAttribute("aria-expanded") !== "true");
    selectView({ kind: "folder", id: folder.id });
  });
  tree.addEventListener("contextmenu", (e) => {
    const li = e.target.closest("[role=treeitem]");
    const folder = li && state.folders[li.dataset.id];
    if (!folder) return;
    e.preventDefault();
    focusItem(tree, li);
    openFolderMenu(folder, { anchor: li.querySelector(".tree-row"), at: { x: e.clientX, y: e.clientY } });
  });
  tree.addEventListener("keydown", (e) => {
    const li = e.target.closest?.("[role=treeitem]");
    if (!li || e.target !== li) return;
    const folder = state.folders[li.dataset.id];
    const items = visibleItems(tree);
    const index = items.indexOf(li);
    const expanded = li.getAttribute("aria-expanded");
    const parentLi = li.parentElement.closest("[role=treeitem]");
    const keys = {
      ArrowDown: () => focusItem(tree, items[index + 1]),
      ArrowUp: () => focusItem(tree, items[index - 1]),
      Home: () => focusItem(tree, items[0]),
      End: () => focusItem(tree, items.at(-1)),
      ArrowRight: () => (expanded === "false" ? toggleFolder(folder.id, true) : expanded === "true" ? focusItem(tree, li.querySelector("[role=treeitem]")) : null),
      ArrowLeft: () => (expanded === "true" ? toggleFolder(folder.id, false) : parentLi ? focusItem(tree, parentLi) : null),
      Enter: () => selectView({ kind: "folder", id: folder.id }),
      " ": () => selectView({ kind: "folder", id: folder.id }),
      ContextMenu: () => openFolderMenu(folder, { anchor: li.querySelector(".tree-row") }),
      F2: () => !folder.auto && startEdit({ kind: "rename", folderId: folder.id }),
      Delete: () => deleteFolder(folder),
    };
    const key = e.key === "F10" && e.shiftKey ? "ContextMenu" : e.key;
    if (keys[key]) {
      e.preventDefault();
      keys[key]();
      return;
    }
    // Typeahead: the next folder whose name starts with the letter.
    if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const letter = e.key.toLocaleLowerCase();
      for (let step = 1; step <= items.length; step++) {
        const candidate = items[(index + step) % items.length];
        if (state.folders[candidate.dataset.id]?.name.toLocaleLowerCase().startsWith(letter)) return focusItem(tree, candidate);
      }
    }
  });
}

for (const section of ["mine", "auto"]) {
  $(`${section}-toggle`).addEventListener("click", (e) => {
    setCollapsed(`section:${section}`, e.currentTarget.getAttribute("aria-expanded") === "true");
    renderSidebar();
  });
}

// ---------- drag a post onto a folder ----------

const DRAG_TYPE = "application/x-netsunest-tweet";
let dragged = null; // id of the post being dragged
let dropTarget = null;
let springTimer = null;

function setDropTarget(node) {
  if (node === dropTarget) return;
  dropTarget?.classList.remove("drop-target");
  clearTimeout(springTimer);
  dropTarget = node;
  if (!node) return;
  node.classList.add("drop-target");
  // Held over a folded parent or section, it opens.
  const li = node.closest("[role=treeitem]");
  const toggle = node.closest(".section-toggle");
  if (li?.getAttribute("aria-expanded") === "false" || toggle?.getAttribute("aria-expanded") === "false") {
    springTimer = setTimeout(() => {
      if (li) setCollapsed(li.dataset.id, false);
      else setCollapsed(`section:${toggle.id.replace("-toggle", "")}`, false);
      dropTarget = null;
      renderSidebar();
    }, 650);
  }
}

function dropNodeAt(target) {
  const li = target.closest?.("[role=treeitem]");
  if (li) return li.querySelector(":scope > .tree-row");
  return target.closest?.("[data-drop=inbox], .section-toggle[aria-expanded=false]") ?? null;
}

async function fileInto(tweetId, folderId) {
  const tweet = state.tweets[tweetId];
  const folder = state.folders[folderId];
  if (!tweet || !folder) return;
  if (tweet.folderIds.includes(folderId)) return toast(t("lib.alreadyIn", { name: fullName(folder) }));
  const before = [...tweet.folderIds];
  // Filing in one of my folders replaces a suggestion, as in the picker.
  const ids = [...before.filter((id) => !state.folders[id]?.auto || folder.auto), folderId];
  if (await act({ type: "setTweetFolders", tweetId, folderIds: ids })) {
    toast(t("lib.filed", { name: fullName(folder) }), { undo: () => send({ type: "setTweetFolders", tweetId, folderIds: before }) });
  }
}

async function unfile(tweetId) {
  const tweet = state.tweets[tweetId];
  if (!tweet) return;
  if (!tweet.folderIds.length) return toast(t("lib.alreadyInbox"));
  const before = [...tweet.folderIds];
  if (await act({ type: "setTweetFolders", tweetId, folderIds: [] })) {
    toast(t("lib.unfiled"), { undo: () => send({ type: "setTweetFolders", tweetId, folderIds: before }) });
  }
}

const side = $("side");
side.addEventListener("dragover", (e) => {
  if (!dragged && !e.dataTransfer.types.includes(DRAG_TYPE)) return;
  const node = dropNodeAt(e.target);
  setDropTarget(node);
  if (!node || node.classList.contains("section-toggle")) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});
side.addEventListener("dragleave", (e) => {
  if (!side.contains(e.relatedTarget)) setDropTarget(null);
});
side.addEventListener("drop", (e) => {
  const node = dropNodeAt(e.target);
  const id = e.dataTransfer.getData(DRAG_TYPE) || dragged;
  setDropTarget(null);
  if (!node || !id) return;
  e.preventDefault();
  const li = node.closest("[role=treeitem]");
  if (li) fileInto(id, li.dataset.id);
  else if (node.dataset.drop === "inbox") unfile(id);
});

function dragGhost(tweet) {
  const ghost = $("drag-ghost");
  ghost.textContent = tweet.author?.handle ? t("lib.dragPost", { handle: tweet.author.handle }) : t("lib.dragPostAnon");
  return ghost;
}

function makeDraggable(card, tweet) {
  card.draggable = true;
  // Text stays selectable: a press on it starts a selection, not a drag.
  card.addEventListener("pointerdown", (e) => {
    card.draggable = !e.target.closest(".text, .quote-text, .article-excerpt, .article-title, .player-wrap, input");
  });
  card.addEventListener("dragstart", (e) => {
    if (e.target !== card) return;
    dragged = tweet.id;
    e.dataTransfer.setData(DRAG_TYPE, tweet.id);
    e.dataTransfer.setData("text/uri-list", tweet.url);
    e.dataTransfer.setData("text/plain", tweet.url);
    e.dataTransfer.effectAllowed = "copyLink";
    e.dataTransfer.setDragImage(dragGhost(tweet), 14, 14);
    card.classList.add("dragging");
    document.body.classList.add("is-dragging");
  });
  card.addEventListener("dragend", () => {
    dragged = null;
    setDropTarget(null);
    card.classList.remove("dragging");
    document.body.classList.remove("is-dragging");
  });
}

// ---------- narrow window: the folders in a drawer ----------

const narrow = matchMedia("(max-width: 760px)");

function setDrawer(open, moveFocus = true) {
  if (open && !narrow.matches) return;
  const wasOpen = side.classList.contains("open");
  side.classList.toggle("open", open);
  $("side-backdrop").hidden = !open;
  $("side-toggle").setAttribute("aria-expanded", String(open));
  document.querySelector("main").inert = open;
  if (open && !wasOpen && moveFocus) (side.querySelector(".nav.active, [role=treeitem][tabindex='0']") ?? side.querySelector("button"))?.focus();
  if (!open && wasOpen && moveFocus && (side.contains(document.activeElement) || document.activeElement === document.body)) $("side-toggle").focus();
}
$("side-toggle").addEventListener("click", () => setDrawer(!side.classList.contains("open")));
$("side-backdrop").addEventListener("click", () => setDrawer(false));
side.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && side.classList.contains("open") && !menuIsOpen()) setDrawer(false);
});
narrow.addEventListener("change", () => !narrow.matches && setDrawer(false, false));

// ---------- main column ----------

function renderTitle() {
  const title = $("view-title");
  if (view.kind !== "folder") return title.replaceChildren(t(view.kind === "inbox" ? "lib.inbox" : "lib.all"));
  const folder = state.folders[view.id];
  const parent = folder.parentId && state.folders[folder.parentId];
  title.replaceChildren(
    ...(parent
      ? [el("button", { class: "crumb", type: "button", textContent: parent.name, title: t("lib.openFolder", { name: parent.name }), "data-focus-key": "crumb", onclick: () => selectView({ kind: "folder", id: parent.id }) }), el("span", { class: "crumb-sep", "aria-hidden": "true", textContent: "/" })]
      : []),
    el("span", { textContent: folder.name }),
    ...(folder.auto ? [el("span", { class: "tag", textContent: t("lib.suggestionTag") })] : []),
  );
}

function renderFolderActions() {
  const box = $("folder-actions");
  box.replaceChildren();
  if (view.kind !== "folder") return;
  const folder = state.folders[view.id];
  if (folder.auto) {
    box.append(el("button", { class: "btn primary", type: "button", textContent: t("lib.keep"), title: t("lib.keepHint"), "data-focus-key": "keep", onclick: () => keepFolder(folder) }));
  }
  const more = el("button", {
    class: "btn ghost icon-only",
    type: "button",
    "aria-haspopup": "menu",
    "aria-expanded": "false",
    "aria-label": t("lib.folderActions", { name: folder.name }),
    title: t("lib.folderActions", { name: folder.name }),
    "data-focus-key": "folder-menu",
  }, svg(ICON_PATHS.more));
  more.addEventListener("click", () => openMenu({ anchor: more, label: t("lib.folderActions", { name: folder.name }), items: folderMenuItems(folder), returnTo: () => document.querySelector('[data-focus-key="folder-menu"]'), onClose: () => renderSidebar() }));
  more.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      more.click();
    }
  });
  box.append(more);
}

function matchesSearch(tweet, query) {
  if (!query) return true;
  const hay = [tweet.text, tweet.author?.name, `@${tweet.author?.handle}`, ...(tweet.links ?? []).map((l) => l.url), tweet.quote?.text, tweet.quote?.author?.handle, tweet.article?.title]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query.split(/\s+/).every((word) => hay.includes(word));
}

// The post whose picker is open stays in the list until the picker closes, even when it no
// longer belongs to this view (unticked from this folder, filed out of "À trier").
let pinned = null;

function visibleTweets() {
  const query = $("search").value.trim().toLowerCase();
  return tweetList().filter((tweet) => {
    if (tweet.id === pinned) return true;
    if (view.kind === "inbox" && tweet.folderIds.length) return false;
    if (view.kind === "folder" && !inFolder(tweet, view.id)) return false;
    return matchesSearch(tweet, query);
  });
}

// ---------- posts ----------

const ICONS = {
  link: '<path d="M6.5 9.5l3-3M7 4.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 11.5l-1 1A2.5 2.5 0 014.5 9l1-1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  github: '<path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>',
  article: '<path d="M3.5 2.5h9v11h-9zM5.5 5.5h5M5.5 8h5M5.5 10.5h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  play: '<path d="M5 3.5v9l7.5-4.5z" fill="currentColor"/>',
  pause: '<path d="M5 3.5v9M11 3.5v9" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  volume: '<path d="M2.5 6v4h2.5l3.5 3V3L5 6z" fill="currentColor"/><path d="M11 5.5a3.5 3.5 0 010 5M12.8 3.5a6 6 0 010 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  muted: '<path d="M2.5 6v4h2.5l3.5 3V3L5 6z" fill="currentColor"/><path d="M11 6l3.5 4M14.5 6L11 10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  fullscreen: '<path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  exitFullscreen: '<path d="M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  folder: '<path d="M2 4.5A1.5 1.5 0 013.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0114 6v5.5a1.5 1.5 0 01-1.5 1.5h-9A1.5 1.5 0 012 11.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  external: '<path d="M9 3h4v4M13 3L7.5 8.5M11 9.5V12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1h2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
};

function icon(name, size = 16) {
  const span = el("span", { class: "icon", "aria-hidden": "true" });
  span.innerHTML = '<svg viewBox="0 0 16 16" width="' + size + '" height="' + size + '">' + ICONS[name] + "</svg>";
  return span;
}

const external = { target: "_blank", rel: "noopener noreferrer" };
const DAY = 24 * 60 * 60 * 1000;

// "3 h", "12 min" ("3h", "12m" in English), then "4 déc." (the year only when it is not this
// one), like X. Not Intl.RelativeTimeFormat: its narrow French style writes "-3 h".
function shortWhen(iso) {
  const date = new Date(iso);
  const ago = Date.now() - date;
  const unit = (n, name) => new Intl.NumberFormat(NestI18n.lang, { style: "unit", unit: name, unitDisplay: NestI18n.lang === "fr" ? "short" : "narrow" }).format(n);
  if (ago < 60 * 1000) return t("lib.justNow");
  if (ago < 60 * 60 * 1000) return unit(Math.floor(ago / 60000), "minute");
  if (ago < DAY) return unit(Math.floor(ago / 3600000), "hour");
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(NestI18n.lang, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

const fullWhen = (iso) => new Date(iso).toLocaleString(NestI18n.lang, { dateStyle: "full", timeStyle: "short" });

// "il y a 3 heures", "hier" within a week, then "le 4 déc.": for "Ajouté …", "Dernière récupération …".
function sinceText(iso) {
  const ago = Date.now() - new Date(iso);
  if (ago >= 7 * DAY) return t("lib.onDate", { date: shortWhen(iso) });
  const rel = new Intl.RelativeTimeFormat(NestI18n.lang, { numeric: "auto" });
  if (ago < 60 * 60 * 1000) return rel.format(-Math.max(1, Math.floor(ago / 60000)), "minute");
  if (ago < DAY) return rel.format(-Math.floor(ago / 3600000), "hour");
  return rel.format(-Math.floor(ago / DAY), "day");
}

// What the last fetch of X's bookmarks gave, in words.
function importText(last) {
  const errors = { login: "lib.needLogin", noPage: "lib.fetchNoPage", closed: "lib.fetchClosed" };
  if (errors[last.error]) return t(errors[last.error]);
  if (last.timeout) return t("lib.fetchTimeout");
  return t("lib.fetched", { added: last.added, seen: last.seen });
}

function timeLink(iso, href) {
  if (!iso) return null;
  const time = el("time", { dateTime: iso, textContent: shortWhen(iso), title: fullWhen(iso) });
  return href ? el("a", { class: "when", href, ...external }, time) : el("span", { class: "when" }, time);
}

// pbs.twimg.com serves several sizes of the same picture.
function sized(src, name) {
  try {
    const url = new URL(src);
    if (url.hostname !== "pbs.twimg.com" || !url.pathname.startsWith("/media/")) return src;
    url.searchParams.set("name", name);
    return url.toString();
  } catch {
    return src;
  }
}

function avatar(author, size = "") {
  const name = author?.name || author?.handle || "?";
  const src = author?.avatar?.replace(/_normal(\.\w+)$/, "_bigger$1");
  return el("span", { class: "avatar" + size, "aria-hidden": "true" }, src ? el("img", { src, alt: "", loading: "lazy" }) : el("span", { class: "avatar-letter", textContent: [...name][0].toUpperCase() }));
}

// "github.com/owner/repo/…" names a repository; anything else is shown as domain + path.
function parseLink(raw) {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^www\./, "");
    const parts = url.pathname.split("/").filter(Boolean);
    const repo = host === "github.com" && parts.length >= 2 && !["orgs", "settings", "features", "topics", "sponsors"].includes(parts[0]) ? parts.slice(0, 2).join("/") : null;
    const path = decodeURI(url.pathname + url.search).replace(/\/$/, "");
    return { url: url.href, host, path, repo, rest: repo ? parts.slice(2).join("/") : "" };
  } catch {
    return null;
  }
}

const clip = (text, max) => (text.length > max ? text.slice(0, max - 1) + "…" : text);

// Post text with its line breaks, and links, @accounts and #tags that open on X or the site.
const TOKEN = /(https?:\/\/[^\s]+)|(^|[^\w@])@(\w{1,15})|(^|[^\w&#])#([\p{L}\p{N}_]+)/gu;
function richText(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    let start = m.index;
    if (m[1]) {
      // X writes "…" after a cut address, and a sentence may end right after one.
      const href = m[1].replace(/…+$/, "").replace(/[.,;:!?)\]»"']+$/, "");
      out.push(text.slice(last, start));
      const link = parseLink(href);
      out.push(el("a", { class: "inline-link", href, ...external, title: href, textContent: link ? clip(link.host + link.path, 42) : href }));
      last = start + href.length;
      continue;
    }
    const lead = m[2] ?? m[4] ?? "";
    start += lead.length;
    out.push(text.slice(last, start));
    if (m[3]) out.push(el("a", { class: "inline-link", href: "https://x.com/" + m[3], ...external, textContent: "@" + m[3] }));
    else out.push(el("a", { class: "inline-link", href: "https://x.com/hashtag/" + encodeURIComponent(m[5]), ...external, textContent: "#" + m[5] }));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter((part) => part !== "");
}

function linkList(links) {
  const items = [];
  const seen = new Set();
  for (const raw of links) {
    const link = parseLink(raw.url);
    if (!link || seen.has(link.url) || link.host === "x.com" || link.host === "twitter.com") continue;
    seen.add(link.url);
    if (link.repo) {
      items.push(el("li", {}, el("a", { class: "gh-chip", href: link.url, ...external, "aria-label": t("lib.github", { repo: link.repo }) + (link.rest ? " /" + link.rest : ""), title: link.url }, [
        icon("github"),
        el("span", { class: "gh-repo", textContent: link.repo }),
        link.rest ? el("span", { class: "gh-rest", textContent: clip("/" + link.rest, 32) }) : null,
      ])));
      continue;
    }
    // A link X only gave as a t.co address keeps the title X showed for it.
    const title = raw.label && !/^https?:\/\//.test(raw.label) && link.host === "t.co" ? raw.label : null;
    items.push(el("li", {}, el("a", { class: "link-chip", href: link.url, ...external, title: link.url }, [
      icon("link"),
      el("span", { class: "link-host", textContent: title ?? link.host }),
      !title && link.path ? el("span", { class: "link-path", textContent: clip(link.path, 40) }) : null,
    ])));
  }
  return items.length ? el("ul", { class: "links", "aria-label": t("lib.links") }, items) : null;
}

function mediaGrid(images, small = false) {
  const list = images.slice(0, 4);
  if (!list.length) return null;
  return el("div", { class: "media n" + list.length + (small ? " small" : "") }, list.map((src, i) =>
    small
      ? el("img", { src: sized(src, "small"), alt: "", loading: "lazy" })
      : el("a", { href: sized(src, "orig"), ...external, "aria-label": t("lib.openImage", { n: i + 1 }) }, el("img", { src: sized(src, "medium"), alt: "", loading: "lazy" })),
  ));
}

// A video with its file (from FxTwitter) plays here, with the page's own controls; without the
// file, or when it does not load, its thumbnail links to X.
function videoBlock(tweet) {
  const video = tweet.video;
  if (!video) return null;
  const onX = () => el("a", { class: "video-thumb", href: tweet.url, ...external }, [
    video.poster ? el("img", { src: video.poster, alt: "", loading: "lazy" }) : null,
    el("span", { class: "video-badge" }, [icon("play", 14), el("span", { textContent: t("lib.videoOnX") })]),
  ]);
  if (!video.url) return onX();
  const wrap = player(video, Boolean(tweet.videos?.[0]?.gif));
  wrap.querySelector("video").addEventListener("error", () => wrap.replaceWith(onX()), { once: true });
  return wrap;
}

const clock = (s) => {
  const total = Math.max(0, Math.floor(Number.isFinite(s) ? s : 0));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

// Play and pause, a position bar (arrows move 5 s), sound and full screen. A GIF loops, muted.
function player(video, gif) {
  const media = el("video", { class: "player", src: video.url, poster: video.poster ?? "", preload: "none", playsInline: true, loop: gif, muted: gif });
  const iconButton = (cls, name) => el("button", { class: `player-btn ${cls}`, type: "button" }, icon(name));
  const big = el("button", { class: "player-big", type: "button", "aria-label": t("lib.play"), title: t("lib.play") }, icon("play", 22));
  const play = iconButton("play-pause", "play");
  const time = el("span", { class: "player-time", "aria-hidden": "true", textContent: "0:00" });
  const fill = el("span", { class: "player-fill" });
  const seek = el("div", { class: "player-seek", role: "slider", tabIndex: 0, "aria-label": t("lib.seek"), "aria-valuemin": "0", "aria-valuemax": "0", "aria-valuenow": "0" }, el("span", { class: "player-track" }, fill));
  const sound = gif ? null : iconButton("sound", "volume");
  const full = iconButton("full", "fullscreen");
  const wrap = el("div", { class: "player-wrap", "data-state": "idle" }, [media, big, el("div", { class: "player-bar" }, [play, time, seek, sound, full])]);

  const toggle = () => (media.paused ? media.play().catch(() => {}) : media.pause());
  const label = (button, name, text) => {
    button.replaceChildren(icon(name));
    button.setAttribute("aria-label", text);
    button.title = text;
  };
  const sync = () => {
    const playing = !media.paused;
    wrap.dataset.state = playing ? "playing" : media.currentTime > 0 ? "paused" : "idle";
    label(play, playing ? "pause" : "play", t(playing ? "lib.pause" : "lib.play"));
    if (sound) label(sound, media.muted ? "muted" : "volume", t(media.muted ? "lib.unmute" : "lib.mute"));
    const inFull = document.fullscreenElement === wrap;
    label(full, inFull ? "exitFullscreen" : "fullscreen", t(inFull ? "lib.exitFullscreen" : "lib.fullscreen"));
  };
  // A stream with no known length (duration Infinity) shows the time played only.
  const length = () => (Number.isFinite(media.duration) ? media.duration : 0);
  const progress = () => {
    const d = length();
    fill.style.transform = `scaleX(${d ? media.currentTime / d : 0})`;
    time.textContent = d ? `${clock(media.currentTime)} / ${clock(d)}` : clock(media.currentTime);
    seek.setAttribute("aria-valuemax", String(Math.floor(d)));
    seek.setAttribute("aria-valuenow", String(Math.floor(media.currentTime)));
    seek.setAttribute("aria-valuetext", d ? t("lib.timeOf", { now: clock(media.currentTime), total: clock(d) }) : clock(media.currentTime));
  };
  const seekTo = (x) => {
    const box = seek.getBoundingClientRect();
    if (length()) media.currentTime = Math.min(Math.max((x - box.left) / box.width, 0), 1) * length();
  };

  // The bar shows at once, so focus can move to Pause before the video starts.
  big.addEventListener("click", () => {
    wrap.dataset.state = "playing";
    play.focus({ preventScroll: true });
    media.play().catch(sync);
  });
  media.addEventListener("click", toggle);
  play.addEventListener("click", toggle);
  sound?.addEventListener("click", () => (media.muted = !media.muted));
  full.addEventListener("click", () => (document.fullscreenElement === wrap ? document.exitFullscreen() : wrap.requestFullscreen()).catch(() => {}));
  seek.addEventListener("pointerdown", (e) => {
    seek.setPointerCapture(e.pointerId);
    seekTo(e.clientX);
  });
  seek.addEventListener("pointermove", (e) => seek.hasPointerCapture(e.pointerId) && seekTo(e.clientX));
  seek.addEventListener("keydown", (e) => {
    const moves = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 };
    if (e.key in moves) media.currentTime = Math.max(0, media.currentTime + moves[e.key]);
    else if (e.key === "Home") media.currentTime = 0;
    else if (e.key === "End" && length()) media.currentTime = length();
    else return;
    e.preventDefault();
  });
  for (const name of ["play", "pause", "ended", "volumechange"]) media.addEventListener(name, sync);
  for (const name of ["timeupdate", "durationchange", "seeked"]) media.addEventListener(name, progress);
  wrap.addEventListener("fullscreenchange", sync);
  sync();
  progress();
  return wrap;
}

function articleBlock(tweet) {
  const article = tweet.article;
  if (!article?.title) return null;
  return el("a", { class: "article-card", href: tweet.url, ...external }, [
    article.cover ? el("img", { class: "article-cover", src: article.cover, alt: "", loading: "lazy" }) : null,
    el("span", { class: "article-body" }, [
      el("span", { class: "article-kind" }, [icon("article", 14), el("span", { textContent: t("lib.article") })]),
      el("strong", { class: "article-title", textContent: article.title }),
      article.excerpt ? el("span", { class: "article-excerpt", textContent: article.excerpt }) : null,
    ]),
  ]);
}

function quoteBlock(tweet) {
  const quote = tweet.quote;
  if (!quote || (!quote.text && !quote.author?.handle)) return null;
  const head = el("span", { class: "quote-head" }, [
    avatar(quote.author, " xs"),
    el("span", { class: "name", textContent: quote.author?.name ?? quote.author?.handle ?? t("lib.unknown") }),
    quote.author?.handle ? el("span", { class: "handle", textContent: "@" + quote.author.handle }) : null,
    quote.date ? el("span", { class: "dot", "aria-hidden": "true", textContent: "·" }) : null,
    quote.date ? el("time", { class: "when", dateTime: quote.date, textContent: shortWhen(quote.date), title: fullWhen(quote.date) }) : null,
  ]);
  const children = [head, quote.text ? el("span", { class: "quote-text", textContent: quote.text }) : null, mediaGrid(quote.images ?? [], true)];
  const props = { class: "quote", "aria-label": t("lib.quoted") };
  return quote.url ? el("a", { ...props, href: quote.url, ...external }, children) : el("div", { ...props, role: "group" }, children);
}

function folderChip(folder) {
  return el("button", {
    class: "chip" + (folder.auto ? " auto" : ""),
    type: "button",
    title: t("lib.openFolder", { name: fullName(folder) }),
    onclick: () => {
      selectView({ kind: "folder", id: folder.id });
      $("view-title").focus({ preventScroll: true });
      scrollTo({ top: 0 });
    },
  }, [icon("folder", 12), el("span", { textContent: folder.auto ? t("lib.suggestion", { name: fullName(folder) }) : fullName(folder) })]);
}

async function removeTweet(tweet, card) {
  // Focus moves to the next post (or the previous one), never to the top of the page.
  const neighbour = card.nextElementSibling ?? card.previousElementSibling;
  const nextKey = neighbour?.querySelector("[data-action=arrange]")?.dataset.focusKey;
  const removed = await act({ type: "deleteTweet", tweetId: tweet.id });
  if (!removed) return;
  await load();
  const next = nextKey && document.querySelector(`[data-focus-key="${CSS.escape(nextKey)}"]`);
  if (next) next.focus();
  else focusHeading();
  toast(t("lib.removed"), { undo: () => send({ type: "restoreTweet", tweet: removed }) });
}

function openPicker(tweet, arrange) {
  pinned = tweet.id;
  NestPicker.open({
    tweetId: tweet.id,
    anchor: arrange.getBoundingClientRect(),
    anchorEl: arrange,
    dark: document.documentElement.style.colorScheme === "dark",
    onChange: load,
    onClose: (byKeyboard) => {
      pinned = null;
      render();
      if (byKeyboard) document.querySelector(`[data-focus-key="arrange:${CSS.escape(tweet.id)}"]`)?.focus({ preventScroll: true });
    },
  });
}

// Cards are kept between renders while their post does not change: a sync or a change elsewhere
// does not restart a playing video, lose the focus, or rebuild 70 cards.
const cardCache = new Map();
const VOLATILE = new Set(["writtenPaths", "syncedRev", "mediaFiles", "sortedBy"]);

function cardFor(tweet, folderSig) {
  const key = JSON.stringify(tweet, (k, v) => (VOLATILE.has(k) ? undefined : v)) + folderSig + NestI18n.lang;
  const cached = cardCache.get(tweet.id);
  if (cached?.key === key) return cached.node;
  const node = tweetCard(tweet);
  cardCache.set(tweet.id, { key, node });
  return node;
}

function tweetCard(tweet) {
  const chips = tweet.folderIds.map((id) => state.folders[id]).filter(Boolean).map(folderChip);
  const handle = tweet.author?.handle;
  const profile = handle ? "https://x.com/" + handle : null;
  const arrange = el("button", { class: "btn ghost", type: "button", "data-action": "arrange", "data-focus-key": "arrange:" + tweet.id, "aria-haspopup": "dialog" }, [icon("folder"), el("span", { textContent: t("lib.arrange") })]);
  arrange.addEventListener("click", () => openPicker(tweet, arrange));
  // The image grid shows the photos; a video stands on its own below them.
  const images = tweet.images ?? [];
  const card = el("article", { class: "card post", "aria-labelledby": "name-" + tweet.id, "data-id": tweet.id }, [
    profile ? el("a", { class: "avatar-link", href: profile, ...external, tabIndex: -1, "aria-hidden": "true", draggable: false }, avatar(tweet.author)) : avatar(tweet.author),
    el("div", { class: "post-body" }, [
      el("div", { class: "post-head" }, [
        el(profile ? "a" : "span", { class: "name", id: "name-" + tweet.id, ...(profile ? { href: profile, ...external } : {}), textContent: tweet.author?.name || handle || t("lib.unknown") }),
        handle ? el("span", { class: "handle", textContent: "@" + handle }) : null,
        tweet.date ? el("span", { class: "dot", "aria-hidden": "true", textContent: "·" }) : null,
        timeLink(tweet.date, tweet.url),
      ]),
      tweet.text ? el("p", { class: "text", dir: "auto" }, richText(tweet.text)) : null,
      articleBlock(tweet),
      mediaGrid(images),
      videoBlock(tweet),
      quoteBlock(tweet),
      tweet.links?.length ? linkList(tweet.links) : null,
      el("div", { class: "post-foot" }, [
        el("div", { class: "chips" }, [...(chips.length ? chips : [el("span", { class: "chip inbox", textContent: t("lib.inbox") })]), tweet.savedAt ? el("span", { class: "added", title: fullWhen(tweet.savedAt), textContent: t("lib.added", { when: sinceText(tweet.savedAt) }) }) : null]),
        el("div", { class: "row-actions" }, [
          arrange,
          el("a", { class: "btn ghost", href: tweet.url, ...external }, [icon("external"), el("span", { textContent: t("lib.openX") })]),
          el("button", {
            class: "btn ghost danger",
            type: "button",
            "data-focus-key": "remove:" + tweet.id,
            title: t("lib.removeHint"),
            textContent: t("lib.remove"),
            onclick: (e) => removeTweet(tweet, e.currentTarget.closest(".card")),
          }),
        ]),
      ]),
    ]),
  ]);
  // Links and photos drag the whole post, not their address or picture.
  for (const node of card.querySelectorAll("a, img")) node.draggable = false;
  makeDraggable(card, tweet);
  return card;
}

function emptyBox(children) {
  return el("div", { class: "empty" }, children);
}

function emptyState() {
  const total = Object.keys(state.tweets).length;
  if (!total) {
    // Bookmarks already made on X come in with one click.
    const fetch = el("button", { class: "btn primary", type: "button", textContent: t("lib.fetch"), title: t("lib.fetchHint"), "data-focus-key": "empty-fetch" });
    fetch.addEventListener("click", () => fetchBookmarks(fetch, false));
    return emptyBox([el("h2", { textContent: t("lib.emptyTitle") }), el("p", { textContent: t("lib.emptyText") }), fetch]);
  }
  const query = $("search").value.trim();
  if (query) {
    const clear = () => {
      $("search").value = "";
      render();
      $("search").focus();
    };
    const scoped = view.kind !== "all";
    const where = view.kind === "inbox" ? t("lib.inbox") : view.kind === "folder" ? fullName(state.folders[view.id]) : "";
    return emptyBox([
      el("p", { textContent: scoped ? t("lib.noMatchIn", { query, where }) : t("lib.noMatch", { query }) }),
      el("div", { class: "row-actions" }, [
        el("button", { class: "btn", type: "button", textContent: t("lib.clearSearch"), onclick: clear }),
        scoped ? el("button", { class: "btn", type: "button", textContent: t("lib.searchAll"), onclick: () => { selectView({ kind: "all" }); $("search").focus(); } }) : null,
      ]),
    ]);
  }
  if (view.kind === "inbox") return emptyBox(el("p", { textContent: t("lib.inboxEmpty") }));
  const inbox = Object.values(state.tweets).filter((tw) => !tw.folderIds.length).length;
  return emptyBox([
    el("p", { class: "empty-lead", textContent: t("lib.folderEmpty") }),
    el("p", { textContent: t("lib.folderEmptyHint") }),
    inbox ? el("button", { class: "btn", type: "button", textContent: t("lib.showInbox", { count: inbox }), onclick: () => selectView({ kind: "inbox" }) }) : null,
  ]);
}

// Puts `nodes` in `parent` in order, moving only what is out of place: nodes that stay keep their
// focus, selection and playing video.
function reconcile(parent, nodes) {
  let ref = parent.firstChild;
  for (const node of nodes) {
    if (node === ref) {
      ref = ref.nextSibling;
      continue;
    }
    parent.insertBefore(node, ref);
  }
  while (ref) {
    const next = ref.nextSibling;
    ref.remove();
    ref = next;
  }
}

// ---------- disk + settings ----------

async function renderDisk() {
  const status = await rootStatus();
  const sync = state.syncStatus;
  $("grant-dir").hidden = status.state !== "needs-permission";
  $("sync-now").disabled = status.state === "none";
  $("pick-dir").textContent = t(status.state === "none" ? "disk.pick" : "disk.change");
  $("disk-status").textContent =
    status.state === "none"
      ? t("disk.none")
      : status.state === "needs-permission"
        ? t("disk.needsPermission", { name: status.name })
        : `${t("disk.ready", { name: status.name })}${sync ? ` ${t("disk.last", { date: sinceText(sync.at), message: sync.message })}` : ""}`;
  const pill = $("sync-pill");
  const busy = status.state === "ready" ? NestI18n.syncBusy(state.syncProgress) : null;
  pill.className = `pill ${busy ? "busy" : status.state === "ready" && sync?.ok !== false ? "ok" : "warn"}`;
  pill.textContent = busy ?? (status.state === "none" ? t("pill.none") : status.state === "needs-permission" ? t("pill.permission") : sync?.ok === false ? t("pill.error") : t("pill.ok"));
  // The pill leads to the fix: Chrome's permission prompt, or the folder settings.
  pill.dataset.state = status.state;
  const action = status.state === "needs-permission" ? t("pill.grantHint") : status.state === "ready" && sync?.ok !== false ? t("pill.openHint") : t("pill.fixHint");
  const hint = status.name ? `${t("disk.ready", { name: status.name })} ${action}` : action;
  pill.title = sync?.ok === false && sync.message ? `${hint} — ${sync.message}` : hint;
  pill.setAttribute("aria-label", `${pill.textContent}. ${hint}`);
}

async function syncHere() {
  const status = await rootStatus();
  if (status.state !== "ready") return;
  try {
    const full = await chrome.storage.local.get(["folders", "tweets", "pendingDeletes", "settings"]);
    const outcome = await syncToDisk({
      folders: full.folders ?? {},
      tweets: full.tweets ?? {},
      pendingDeletes: full.pendingDeletes ?? [],
      settings: { media: "images", autoSort: false, lang: "auto", ...(full.settings ?? {}) },
    });
    await act({ type: "applySyncOutcome", outcome });
  } catch (error) {
    showError(error);
  }
}

function renderSettings() {
  for (const radio of document.querySelectorAll("input[name=media]")) radio.checked = radio.value === state.settings.media;
  for (const radio of document.querySelectorAll("input[name=autoFetch]")) radio.checked = radio.value === state.settings.autoFetch;
  for (const radio of document.querySelectorAll("input[name=sort]")) radio.checked = radio.value === (SORTS[state.settings.sort] ? state.settings.sort : "recent");
  const last = state.lastImport;
  $("last-fetch").textContent = last?.at ? t("set.lastFetch", { when: sinceText(last.at), result: importText(last) }) : "";
  $("auto-sort").setAttribute("aria-checked", String(Boolean(state.settings.autoSort)));
  for (const radio of document.querySelectorAll("input[name=lang]")) radio.checked = radio.value === state.settings.lang;
  renderThemeOptions();
  for (const radio of document.querySelectorAll("input[name=theme]")) radio.checked = radio.value === state.settings.theme;
}

function render() {
  if (!editing) renderSidebar();
  keepFocus(() => {
    renderTitle();
    renderFolderActions();
    const tweets = visibleTweets();
    $("list-count").textContent = countText(tweets.length);
    $("list-count").parentElement.hidden = tweets.length === 0;
    const folderSig = JSON.stringify(Object.values(state.folders).map((f) => [f.id, f.name, f.parentId, f.auto]));
    reconcile($("tweets"), tweets.length ? tweets.map((tweet) => cardFor(tweet, folderSig)) : [emptyState()]);
    for (const id of cardCache.keys()) if (!state.tweets[id]) cardCache.delete(id);
  });
  renderSettings();
  renderDisk();
}

// ---------- events ----------

let searchTimer = null;
$("search").addEventListener("input", () => {
  render();
  clearTimeout(searchTimer);
  $("search-status").textContent = "";
  const query = $("search").value.trim();
  if (!query) return;
  searchTimer = setTimeout(() => {
    const n = visibleTweets().length;
    $("search-status").textContent = n ? countText(n) : t("lib.noMatch", { query });
  }, 600);
});

// Settings opened on the folder on disk: the section in view, focus on its first button.
async function openDiskSettings() {
  await renderDisk();
  const focus = [$("grant-dir"), $("pick-dir")].find((b) => !b.hidden);
  openDialog($("settings"), focus);
  $("group-disk").scrollIntoView({ block: "start" });
}

async function grantAccess() {
  const handle = await loadRootHandle();
  if ((await handle?.requestPermission({ mode: "readwrite" })) === "granted") await syncHere();
  load();
}

$("sync-pill").addEventListener("click", async (e) => {
  if (e.currentTarget.dataset.state === "needs-permission") await grantAccess();
  else openDiskSettings();
});
$("open-settings").addEventListener("click", () => openDialog($("settings")));
$("new-folder").addEventListener("click", () => startEdit({ kind: "new" }));
$("create-first").addEventListener("click", () => startEdit({ kind: "new" }));
$("banner-close").addEventListener("click", () => {
  $("banner").hidden = true;
  $("view-title").focus({ preventScroll: true });
});

$("pick-dir").addEventListener("click", async () => {
  try {
    const handle = await showDirectoryPicker({ id: "netsunest", mode: "readwrite" });
    await saveRootHandle(handle);
    await syncHere();
    load();
  } catch (error) {
    if (error.name !== "AbortError") showError(error);
  }
});
$("grant-dir").addEventListener("click", grantAccess);
$("sync-now").addEventListener("click", async (e) => {
  const button = e.currentTarget;
  if (button.getAttribute("aria-busy") === "true") return;
  button.setAttribute("aria-busy", "true");
  button.setAttribute("aria-disabled", "true");
  await syncHere();
  button.removeAttribute("aria-busy");
  button.removeAttribute("aria-disabled");
  load();
});
for (const radio of document.querySelectorAll("input[name=media]")) {
  radio.addEventListener("change", () => act({ type: "setSettings", settings: { media: radio.value } }));
}
for (const radio of document.querySelectorAll("input[name=autoFetch]")) {
  radio.addEventListener("change", () => act({ type: "setSettings", settings: { autoFetch: radio.value } }));
}
for (const radio of document.querySelectorAll("input[name=sort]")) {
  radio.addEventListener("change", () => {
    state.settings.sort = radio.value;
    render();
    act({ type: "setSettings", settings: { sort: radio.value } });
  });
}
for (const radio of document.querySelectorAll("input[name=lang]")) {
  radio.addEventListener("change", () => act({ type: "setSettings", settings: { lang: radio.value } }));
}
// Quick fetch (the new bookmarks, at the top of X's list) or full one (the whole list).
async function fetchBookmarks(button, full) {
  // aria-disabled, not disabled: the button keeps keyboard focus while it works.
  if ($("fetch-bookmarks").getAttribute("aria-busy") === "true" || $("fetch-all").getAttribute("aria-busy") === "true") return;
  button.setAttribute("aria-busy", "true");
  button.setAttribute("aria-disabled", "true");
  showBanner(t("lib.fetching"));
  const result = await act({ type: "fetchBookmarks", ...(full ? { full: true } : {}) });
  button.removeAttribute("aria-busy");
  button.removeAttribute("aria-disabled");
  $("banner").hidden = true;
  if (result) toast(importText(result), { tone: result.error || result.timeout ? "error" : undefined });
}
$("fetch-bookmarks").addEventListener("click", (e) => fetchBookmarks(e.currentTarget, false));
$("fetch-all").addEventListener("click", (e) => fetchBookmarks(e.currentTarget, true));
$("auto-sort").addEventListener("click", (e) => {
  const on = e.currentTarget.getAttribute("aria-checked") !== "true";
  e.currentTarget.setAttribute("aria-checked", String(on));
  act({ type: "setSettings", settings: { autoSort: on } });
});
$("sort-inbox").addEventListener("click", async () => {
  const result = await act({ type: "autoSortInbox" });
  if (result) {
    $("settings").close();
    toast(result.sorted ? tn("lib.sorted", result.sorted, { count: result.sorted }) : t("lib.sortedNone"));
  }
});
$("export").addEventListener("click", async () => {
  const data = await chrome.storage.local.get(["folders", "tweets", "settings"]);
  const blob = new Blob([JSON.stringify({ app: "NetsuNest", version: 1, exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: "application/json" });
  const link = el("a", { href: URL.createObjectURL(blob), download: `netsunest-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  URL.revokeObjectURL(link.href);
});
$("import-pick").addEventListener("click", () => $("import").click());
$("import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const result = await act({ type: "importLibrary", data: JSON.parse(await file.text()) });
    if (result) toast(tn("lib.imported", result.added, { count: result.added }));
  } catch {
    showError(new Error(t("lib.badJson")));
  }
  e.target.value = "";
});

// Posts, folders or settings changed: everything is drawn again (unchanged cards are kept).
// Only the sync state changed: only the pill and the settings follow.
chrome.storage.onChanged.addListener((changes) => {
  if (changes.tweets || changes.folders || changes.settings) return load();
  let disk = false;
  for (const key of ["syncStatus", "syncProgress", "lastImport"]) {
    if (!changes[key]) continue;
    state[key] = changes[key].newValue;
    disk = true;
  }
  if (disk) {
    renderSettings();
    renderDisk();
  }
});

// "/" goes to the search, as on X; Ctrl+Z undoes the last change the toast offers to undo.
const typing = (node) => node?.closest?.("input, textarea, [contenteditable=true]");
document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || document.querySelector("dialog[open]") || menuIsOpen()) return;
  if (e.key === "/" && !typing(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    $("search").focus();
    $("search").select();
  } else if (e.key.toLowerCase() === "z" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !typing(e.target)) {
    if (undoLast()) e.preventDefault();
  }
});

load().then(() => {
  // Opened from the popup: "All settings", or its pill (the folder on disk).
  if (location.hash === "#settings") openDialog($("settings"));
  if (location.hash === "#settings-disk") openDiskSettings();
  return syncHere();
});
