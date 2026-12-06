// The toolbar popup: counts, the two main actions, and the settings changed most often.
// Everything is saved through the service worker, like in the library.
import { rootStatus } from "../lib/sync.js";

const $ = (id) => document.getElementById(id);
const { t } = NestI18n;

async function send(message) {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.ok) throw new Error(response?.error ?? t("picker.noReply"));
  return response.result;
}

const libraryUrl = (hash = "") => chrome.runtime.getURL(`library/library.html${hash}`);

async function openLibrary(hash) {
  await chrome.tabs.create({ url: libraryUrl(hash) });
  window.close();
}

function importText(last) {
  if (!last) return "";
  if (last.error === "login") return t("lib.needLogin");
  if (last.error === "noPage") return t("lib.fetchNoPage");
  if (last.error === "closed") return t("lib.fetchClosed");
  if (last.timeout) return t("lib.fetchTimeout");
  return t("lib.fetched", { added: last.added, seen: last.seen });
}

function renderThemes(current) {
  const box = $("theme-dots");
  box.replaceChildren(
    ...NestThemes.ORDER.map((name) => {
      const theme = NestThemes.THEMES[name];
      const halves = theme.fixed ? [theme.fixed] : [theme.light, theme.dark];
      const label = document.createElement("label");
      label.className = "dot";
      label.title = t(`theme.${name}`);
      const input = Object.assign(document.createElement("input"), { type: "radio", name: "theme", value: name, checked: name === current });
      input.setAttribute("aria-label", t(`theme.${name}`));
      input.addEventListener("change", () => send({ type: "setSettings", settings: { theme: name } }));
      label.append(input, ...halves.map((p) => Object.assign(document.createElement("i"), { style: `background:${NestThemes.PALETTES[p].bg};box-shadow:inset 0 -9px 0 ${NestThemes.PALETTES[p].accent}` })));
      return label;
    }),
  );
}

async function render() {
  const data = await chrome.storage.local.get(["tweets", "folders", "settings", "syncStatus", "syncProgress", "lastImport"]);
  const settings = { media: "images", autoSort: false, lang: "auto", theme: NestThemes.DEFAULT, ...(data.settings ?? {}) };
  NestI18n.setLanguage(settings.lang);
  NestI18n.translatePage();
  localStorage.setItem("netsunest-theme", settings.theme);
  NestThemes.apply(document.documentElement, NestThemes.pageMode(settings.theme, matchMedia("(prefers-color-scheme: dark)").matches));

  const tweets = Object.values(data.tweets ?? {});
  $("n-posts").textContent = String(tweets.length);
  $("n-inbox").textContent = String(tweets.filter((x) => x.folderIds.length === 0).length);
  $("n-folders").textContent = String(Object.values(data.folders ?? {}).filter((f) => !f.auto).length);

  for (const input of document.querySelectorAll("[data-every]")) input.setAttribute("aria-label", t("set.autoFetchEvery", { n: t(input.dataset.every) }));
  for (const input of document.querySelectorAll("input[name=lang]")) input.checked = input.value === settings.lang;
  for (const input of document.querySelectorAll("input[name=media]")) input.checked = input.value === settings.media;
  for (const input of document.querySelectorAll("input[name=autoFetch]")) input.checked = input.value === (settings.autoFetch ?? "off");
  $("auto-sort").setAttribute("aria-checked", String(Boolean(settings.autoSort)));
  if (!document.activeElement?.closest?.("#theme-dots")) renderThemes(settings.theme);

  const sync = data.syncStatus;
  const disk = await rootStatus();
  const pill = $("sync-pill");
  const ok = disk.state === "ready" && sync?.ok !== false;
  const busy = disk.state === "ready" ? NestI18n.syncBusy(data.syncProgress) : null;
  pill.className = `pill ${busy ? "busy" : ok ? "ok" : "warn"}`;
  pill.textContent = busy ?? (disk.state === "none" ? t("popup.noDisk") : disk.state === "needs-permission" ? t("pill.permission") : ok ? t("pill.ok") : t("pill.error"));
  // The pill leads to the fix: the folder settings in the library.
  const action = disk.state === "ready" && ok ? t("pill.openHint") : t("pill.fixHint");
  const hint = disk.name ? `${t("disk.ready", { name: disk.name })} ${action}` : action;
  pill.title = sync?.message && !ok ? `${hint} — ${sync.message}` : hint;
  pill.setAttribute("aria-label", `${pill.textContent}. ${hint}`);
  $("last-import").textContent = importText(data.lastImport);
}

$("open-library").addEventListener("click", () => openLibrary());
$("all-settings").addEventListener("click", () => openLibrary("#settings"));
$("sync-pill").addEventListener("click", () => openLibrary("#settings-disk"));
$("fetch-bookmarks").addEventListener("click", async (e) => {
  e.currentTarget.setAttribute("aria-busy", "true");
  $("last-import").textContent = t("lib.fetching");
  // The popup closes when X's window opens; the service worker keeps going and saves the result.
  send({ type: "fetchBookmarks" }).catch((error) => ($("last-import").textContent = error.message));
});
for (const input of document.querySelectorAll("input[name=lang], input[name=media], input[name=autoFetch]")) {
  input.addEventListener("change", () => send({ type: "setSettings", settings: { [input.name]: input.value } }));
}
$("auto-sort").addEventListener("click", (e) => {
  const on = e.currentTarget.getAttribute("aria-checked") !== "true";
  e.currentTarget.setAttribute("aria-checked", String(on));
  send({ type: "setSettings", settings: { autoSort: on } });
});

chrome.action.setBadgeText({ text: "" });
chrome.storage.onChanged.addListener(render);
render();
