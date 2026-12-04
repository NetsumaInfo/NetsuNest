import { loadRootHandle, rootStatus, saveRootHandle, syncToDisk } from "../lib/sync.js";

const $ = (id) => document.getElementById(id);
const send = (message) => NestPicker.send(message);
const { t } = NestI18n;

let state = { folders: {}, tweets: {}, settings: {}, syncStatus: null };
let view = { kind: "all" }; // all | inbox | folder

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const child of [].concat(children)) if (child != null && child !== false) node.append(child);
  return node;
}

async function load() {
  state = await chrome.storage.local.get(["folders", "tweets", "settings", "syncStatus"]);
  state.folders ??= {};
  state.tweets ??= {};
  state.settings = { media: "images", autoSort: false, lang: "auto", ...(state.settings ?? {}) };
  NestI18n.setLanguage(state.settings.lang);
  NestI18n.translatePage();
  document.title = t("lib.title");
  if (view.kind === "folder" && !state.folders[view.id]) view = { kind: "all" };
  render();
}

function showError(error) {
  const banner = $("banner");
  banner.textContent = error.message ?? String(error);
  banner.hidden = false;
}

async function act(message) {
  try {
    return await send(message);
  } catch (error) {
    showError(error);
    return null;
  }
}

// ---------- sidebar ----------

const tweetList = () => Object.values(state.tweets).sort((a, b) => (b.savedAt ?? "").localeCompare(a.savedAt ?? ""));
const inFolder = (tweet, id) => tweet.folderIds.includes(id) || tweet.folderIds.some((f) => state.folders[f]?.parentId === id);

function childrenOf(parentId, auto) {
  return Object.values(state.folders)
    .filter((f) => (f.parentId ?? null) === parentId && Boolean(f.auto) === auto)
    .sort((a, b) => a.name.localeCompare(b.name, NestI18n.lang, { sensitivity: "base" }));
}

function navItem(label, count, isActive, onSelect, depth = 0) {
  return el("li", {}, [
    el("button", { class: `nav${isActive ? " active" : ""}${depth ? " child" : ""}`, type: "button", onclick: onSelect, "aria-current": isActive ? "page" : "false" }, [
      el("span", { class: "nav-name", textContent: label }),
      el("span", { class: "count", textContent: String(count) }),
    ]),
  ]);
}

function folderItems(auto) {
  const items = [];
  const tweets = Object.values(state.tweets);
  for (const top of childrenOf(null, auto)) {
    const select = (folder) => () => {
      view = { kind: "folder", id: folder.id };
      render();
    };
    items.push(navItem(top.name, tweets.filter((t) => inFolder(t, top.id)).length, view.id === top.id, select(top)));
    for (const child of childrenOf(top.id, auto)) {
      items.push(navItem(child.name, tweets.filter((t) => t.folderIds.includes(child.id)).length, view.id === child.id, select(child), 1));
    }
  }
  return items;
}

function renderSidebar() {
  const tweets = Object.values(state.tweets);
  $("views").replaceChildren(
    navItem(t("lib.all"), tweets.length, view.kind === "all", () => { view = { kind: "all" }; render(); }),
    navItem(t("lib.inbox"), tweets.filter((t) => t.folderIds.length === 0).length, view.kind === "inbox", () => { view = { kind: "inbox" }; render(); }),
  );
  const mine = folderItems(false);
  $("my-folders").replaceChildren(...(mine.length ? mine : [el("li", { class: "muted small pad", textContent: t("lib.noFolder") })]));
  const auto = folderItems(true);
  $("auto-head").hidden = auto.length === 0;
  $("auto-folders").replaceChildren(...auto);
}

function inlineInput({ placeholder, value = "", onSubmit, anchor }) {
  const input = el("input", { class: "inline-input", type: "text", placeholder, value, "aria-label": placeholder });
  const finish = async (save) => {
    input.remove();
    if (save && input.value.trim()) await onSubmit(input.value.trim());
    await load();
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") finish(true);
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => input.isConnected && finish(true));
  anchor.after(input);
  input.focus();
  input.select();
}

// ---------- main column ----------

function currentTitle() {
  if (view.kind === "inbox") return t("lib.inbox");
  if (view.kind === "folder") {
    const folder = state.folders[view.id];
    const parent = folder.parentId && state.folders[folder.parentId];
    return parent ? `${parent.name} / ${folder.name}` : folder.name;
  }
  return t("lib.all");
}

function renderFolderActions() {
  const box = $("folder-actions");
  box.replaceChildren();
  if (view.kind !== "folder") return;
  const folder = state.folders[view.id];
  if (folder.auto) {
    box.append(el("button", { class: "btn primary", type: "button", textContent: t("lib.keep"), title: t("lib.keepHint"), onclick: async () => { await act({ type: "adoptFolder", folderId: folder.id }); load(); } }));
  }
  if (!folder.parentId && !folder.auto) {
    box.append(el("button", { class: "btn", type: "button", textContent: t("lib.subfolder"), onclick: (e) => inlineInput({ placeholder: t("lib.subfolderName"), anchor: e.currentTarget, onSubmit: (name) => act({ type: "createFolder", path: `${folder.name} / ${name}` }) }) }));
  }
  box.append(
    el("button", { class: "btn", type: "button", textContent: t("lib.rename"), onclick: (e) => inlineInput({ placeholder: t("lib.newName"), value: folder.name, anchor: e.currentTarget, onSubmit: (name) => act({ type: "renameFolder", folderId: folder.id, name }) }) }),
    el("button", {
      class: "btn danger",
      type: "button",
      textContent: t("lib.deleteFolder"),
      onclick: async () => {
        if (!confirm(t("lib.deleteFolderConfirm", { name: folder.name }))) return;
        await act({ type: "deleteFolder", folderId: folder.id });
        view = { kind: "all" };
        load();
      },
    }),
  );
}

function matchesSearch(tweet, query) {
  if (!query) return true;
  const hay = `${tweet.text} ${tweet.author?.name} @${tweet.author?.handle} ${(tweet.links ?? []).map((l) => l.url).join(" ")}`.toLowerCase();
  return query.split(/\s+/).every((word) => hay.includes(word));
}

function visibleTweets() {
  const query = $("search").value.trim().toLowerCase();
  return tweetList().filter((tweet) => {
    if (view.kind === "inbox" && tweet.folderIds.length) return false;
    if (view.kind === "folder" && !inFolder(tweet, view.id)) return false;
    return matchesSearch(tweet, query);
  });
}

function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString(NestI18n.lang, { day: "numeric", month: "short", year: "numeric" });
}

function tweetCard(tweet) {
  const chips = tweet.folderIds.map((id) => state.folders[id]).filter(Boolean).map((f) =>
    el("span", { class: `chip${f.auto ? " auto" : ""}`, textContent: f.auto ? t("lib.suggestion", { name: f.name }) : f.name }),
  );
  const media = [...(tweet.images ?? []), ...(tweet.video?.poster ? [tweet.video.poster] : [])].slice(0, 4).map((src) => el("img", { src: src.replace("name=orig", "name=small"), alt: "", loading: "lazy" }));
  const arrange = el("button", { class: "btn", type: "button", textContent: t("lib.arrange") });
  arrange.addEventListener("click", () =>
    NestPicker.open({ tweetId: tweet.id, anchor: arrange.getBoundingClientRect(), anchorEl: arrange, dark: matchMedia("(prefers-color-scheme: dark)").matches, onChange: load }),
  );
  return el("article", { class: "card" }, [
    el("div", { class: "card-head" }, [
      el("strong", { textContent: tweet.author?.name ?? t("lib.unknown") }),
      el("span", { class: "muted", textContent: `@${tweet.author?.handle ?? "?"} · ${formatDate(tweet.date)}` }),
    ]),
    tweet.text ? el("p", { class: "text", textContent: tweet.text }) : null,
    media.length ? el("div", { class: `media n${media.length}` }, media) : null,
    tweet.video ? el("p", { class: "muted small", textContent: t("lib.video") }) : null,
    tweet.links?.length
      ? el("ul", { class: "links" }, tweet.links.map((l) => el("li", {}, el("a", { href: l.url, target: "_blank", rel: "noopener noreferrer", textContent: l.label || l.url }))))
      : null,
    el("div", { class: "card-foot" }, [
      el("div", { class: "chips" }, chips.length ? chips : [el("span", { class: "chip muted", textContent: t("lib.inbox") })]),
      el("div", { class: "row-actions" }, [
        arrange,
        el("a", { class: "btn", href: tweet.url, target: "_blank", rel: "noopener noreferrer", textContent: t("lib.openX") }),
        el("button", {
          class: "btn danger",
          type: "button",
          textContent: t("lib.remove"),
          onclick: async () => {
            if (!confirm(t("lib.removeConfirm"))) return;
            await act({ type: "deleteTweet", tweetId: tweet.id });
            load();
          },
        }),
      ]),
    ]),
  ]);
}

function emptyState() {
  const total = Object.keys(state.tweets).length;
  if (!total) return el("div", { class: "empty" }, [el("h2", { textContent: t("lib.emptyTitle") }), el("p", { textContent: t("lib.emptyText") })]);
  if ($("search").value.trim()) return el("div", { class: "empty" }, el("p", { textContent: t("lib.noMatch") }));
  if (view.kind === "inbox") return el("div", { class: "empty" }, el("p", { textContent: t("lib.inboxEmpty") }));
  return el("div", { class: "empty" }, el("p", { textContent: t("lib.folderEmpty") }));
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
        : `${t("disk.ready", { name: status.name })}${sync ? ` ${t("disk.last", { date: new Date(sync.at).toLocaleString(NestI18n.lang), message: sync.message })}` : ""}`;
  const pill = $("sync-pill");
  pill.className = `pill ${status.state === "ready" && sync?.ok !== false ? "ok" : "warn"}`;
  pill.textContent = status.state === "none" ? t("pill.none") : status.state === "needs-permission" ? t("pill.permission") : sync?.ok === false ? t("pill.error") : t("pill.ok", { name: status.name });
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
  $("auto-sort").checked = Boolean(state.settings.autoSort);
  $("lang").value = state.settings.lang;
}

function render() {
  renderSidebar();
  $("view-title").textContent = currentTitle();
  renderFolderActions();
  const tweets = visibleTweets();
  $("tweets").replaceChildren(...(tweets.length ? tweets.map(tweetCard) : [emptyState()]));
  renderSettings();
  renderDisk();
}

// ---------- events ----------

$("search").addEventListener("input", render);
$("open-settings").addEventListener("click", () => $("settings").showModal());
$("new-folder").addEventListener("click", (e) =>
  inlineInput({ placeholder: t("lib.folderNameHint"), anchor: e.currentTarget.parentElement, onSubmit: (path) => act({ type: "createFolder", path }) }),
);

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
$("grant-dir").addEventListener("click", async () => {
  const handle = await loadRootHandle();
  if ((await handle?.requestPermission({ mode: "readwrite" })) === "granted") await syncHere();
  load();
});
$("sync-now").addEventListener("click", async () => {
  await syncHere();
  load();
});
for (const radio of document.querySelectorAll("input[name=media]")) {
  radio.addEventListener("change", () => act({ type: "setSettings", settings: { media: radio.value } }));
}
$("lang").addEventListener("change", (e) => act({ type: "setSettings", settings: { lang: e.target.value } }));
$("fetch-bookmarks").addEventListener("click", async () => {
  const button = $("fetch-bookmarks");
  button.disabled = true;
  $("banner").textContent = t("lib.fetching");
  $("banner").hidden = false;
  const result = await act({ type: "fetchBookmarks" });
  button.disabled = false;
  if (result) $("banner").textContent = result.error === "login" ? t("lib.needLogin") : result.timeout ? t("lib.fetchTimeout") : t("lib.fetched", { added: result.added, seen: result.seen });
});
$("auto-sort").addEventListener("change", (e) => act({ type: "setSettings", settings: { autoSort: e.target.checked } }));
$("sort-inbox").addEventListener("click", async () => {
  const result = await act({ type: "autoSortInbox" });
  if (result) {
    $("settings").close();
    $("banner").textContent = result.sorted ? t("lib.sorted", { count: result.sorted }) : t("lib.sortedNone");
    $("banner").hidden = false;
  }
});
$("export").addEventListener("click", async () => {
  const data = await chrome.storage.local.get(["folders", "tweets", "settings"]);
  const blob = new Blob([JSON.stringify({ app: "NetsuNest", version: 1, exportedAt: new Date().toISOString(), ...data }, null, 2)], { type: "application/json" });
  const link = el("a", { href: URL.createObjectURL(blob), download: `netsunest-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  URL.revokeObjectURL(link.href);
});
$("import").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const result = await act({ type: "importLibrary", data: JSON.parse(await file.text()) });
    if (result) {
      $("banner").textContent = t("lib.imported", { count: result.added });
      $("banner").hidden = false;
    }
  } catch {
    showError(new Error(t("lib.badJson")));
  }
  e.target.value = "";
});

chrome.storage.onChanged.addListener(() => load());

load().then(syncHere);
