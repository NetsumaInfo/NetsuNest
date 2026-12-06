// End-to-end check: loads the extension into real Chrome, bookmarks tweets on a copy of X's
// markup, then syncs to a private test folder (OPFS) and prints what was written.
// Usage: node test/e2e.mjs <path to playwright-core> [out dir]
import { readFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)(process.argv[2]);
const out = process.argv[3] ?? path.join(here, "out");
mkdirSync(out, { recursive: true });
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";

import { spawn } from "node:child_process";
import os from "node:os";
const profile = path.join(os.tmpdir(), "netsunest-e2e-" + Date.now());
const chrome = spawn(CHROME, ["--remote-debugging-port=9333", "--enable-unsafe-extension-debugging", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--window-size=1300,950", "about:blank"], { stdio: "ignore" });
let browser;
for (let i = 0; i < 40 && !browser; i++) { try { browser = await chromium.connectOverCDP("http://127.0.0.1:9333"); } catch { await new Promise((r) => setTimeout(r, 250)); } }
const cdp = await browser.newBrowserCDPSession();
const { id: extId } = await cdp.send("Extensions.loadUnpacked", { path: path.join(here, "..", "extension") });
console.log("extension id:", extId);

const context = browser.contexts()[0];
const { interceptX } = await import("./intercept.mjs");
const fakeX = await interceptX({ port: 9333, fixture: readFileSync(path.join(here, "fixture-x.html")), image: readFileSync(path.join(here, "..", "extension", "icons", "128.png")) });

const library = await context.newPage();
await library.setViewportSize({ width: 1280, height: 860 });
await library.goto(`chrome-extension://${extId}/library/library.html`);
const sendMsg = (m) => library.evaluate((msg) => chrome.runtime.sendMessage(msg), m);
console.log("autoSort on:", (await sendMsg({ type: "setSettings", settings: { autoSort: true } })).ok);

const x = await context.newPage();
await x.setViewportSize({ width: 1280, height: 860 });
await x.goto("https://x.com/home");
await x.locator("[data-testid=bookmark]").first().click();
await x.locator("[data-netsunest=picker] .panel").waitFor();
await x.waitForTimeout(300);
await x.screenshot({ path: path.join(out, "1-picker-suggestion.png") });
let s = await library.evaluate(() => chrome.storage.local.get(["tweets", "folders"]));
const t1 = s.tweets["1867000000000000001"];
console.log("tweet 1 saved:", JSON.stringify({ author: t1.author, text: t1.text, links: t1.links, images: t1.images, date: t1.date }));
console.log("tweet 1 auto folder:", t1.folderIds.map((id) => `${s.folders[id].name} auto=${s.folders[id].auto}`));

await x.locator("[data-netsunest=picker] input[type=search]").fill("Dev / Outils");
await x.keyboard.press("Enter");
await x.waitForTimeout(400);
await x.screenshot({ path: path.join(out, "2-picker-own-folder.png") });
console.log("picker on dark X page uses:", await x.locator("[data-netsunest=picker]").evaluate((h) => h.shadowRoot.querySelector(".panel").dataset.theme));
await x.keyboard.press("Escape");
console.log("picker closed on Escape:", (await x.locator("[data-netsunest=picker]").count()) === 0);

await x.locator("[data-testid=bookmark]").nth(1).click();
await x.locator("[data-netsunest=picker] .panel").waitFor();
await x.mouse.click(40, 600); // click outside: leave it unsorted
s = await library.evaluate(() => chrome.storage.local.get(["tweets", "folders"]));
const name = (id) => { const f = s.folders[id]; const p = f.parentId && s.folders[f.parentId]; return (p ? p.name + " / " : "") + f.name + (f.auto ? " (auto)" : ""); };
console.log("folders:", Object.values(s.folders).map((f) => f.name + (f.auto ? " (auto)" : "")));
for (const t of Object.values(s.tweets)) console.log(`folders of ${t.id}:`, t.folderIds.map(name));

// Disk: sync into the origin-private test folder, as the library page does with a real folder.
const files = await library.evaluate(async () => {
  const { syncToDisk } = await import("../lib/sync.js");
  const root = await navigator.storage.getDirectory();
  const st = await chrome.storage.local.get(["folders", "tweets", "pendingDeletes", "settings"]);
  const outcome = await syncToDisk({ folders: st.folders, tweets: st.tweets, pendingDeletes: st.pendingDeletes ?? [], settings: { media: "images", autoSort: false, ...st.settings } }, root);
  await chrome.runtime.sendMessage({ type: "applySyncOutcome", outcome });
  const list = [];
  async function walk(dir, prefix) {
    for await (const [n, h] of dir.entries()) {
      if (h.kind === "directory") await walk(h, prefix + n + "/");
      else list.push({ path: prefix + n, size: (await h.getFile()).size, text: n.endsWith(".md") ? await (await h.getFile()).text() : null });
    }
  }
  await walk(root, "");
  return { errors: outcome.errors, list };
});
console.log("sync errors:", files.errors);
for (const f of files.list) console.log(`FILE ${f.path} (${f.size} o)`);
const md = files.list.find((f) => f.path.startsWith("Dev/Outils/"));
console.log("----- " + md.path + " -----\n" + md.text);

// Move tweet 1 out of its folder: the old file must disappear.
await sendMsg({ type: "setTweetFolders", tweetId: "1867000000000000001", folderIds: [] });
const after = await library.evaluate(async () => {
  const { syncToDisk } = await import("../lib/sync.js");
  const root = await navigator.storage.getDirectory();
  const st = await chrome.storage.local.get(["folders", "tweets", "pendingDeletes", "settings"]);
  const outcome = await syncToDisk({ ...st, pendingDeletes: st.pendingDeletes ?? [] }, root);
  await chrome.runtime.sendMessage({ type: "applySyncOutcome", outcome });
  const list = [];
  async function walk(dir, prefix) { for await (const [n, h] of dir.entries()) h.kind === "directory" ? await walk(h, prefix + n + "/") : list.push(prefix + n); }
  await walk(root, "");
  return list;
});
console.log("after moving tweet 1 to À trier:", after);

// Bookmarks made elsewhere (phone): the extension opens X's bookmarks in a window of its own.
// X redirects /i/bookmarks to /i/history when signed in, to its login page when not.
fakeX.state.signedIn = false;
const t0 = Date.now();
const signedOut = await sendMsg({ type: "fetchBookmarks" });
console.log("fetch while signed out:", JSON.stringify(signedOut.result), `after ${Math.round((Date.now() - t0) / 1000)} s`);
fakeX.state.signedIn = true;
const fetched = await sendMsg({ type: "fetchBookmarks" });
await new Promise((r) => setTimeout(r, 3000)); // FxTwitter runs after the save
const vid = (await library.evaluate(() => chrome.storage.local.get("tweets"))).tweets["1867000000000000003"];
console.log("video from FxTwitter:", JSON.stringify({ video: vid?.video, fx: Boolean(vid?.fx) }));
const withVideo = await library.evaluate(async () => {
  await chrome.runtime.sendMessage({ type: "setSettings", settings: { media: "videos" } });
  const { syncToDisk } = await import("../lib/sync.js");
  const root = await navigator.storage.getDirectory();
  const st = await chrome.storage.local.get(["folders", "tweets", "pendingDeletes", "settings"]);
  const outcome = await syncToDisk({ ...st, pendingDeletes: st.pendingDeletes ?? [] }, root);
  await chrome.runtime.sendMessage({ type: "applySyncOutcome", outcome });
  const media = await root.getDirectoryHandle("media");
  const names = []; for await (const [n] of media.entries()) names.push(n);
  await chrome.runtime.sendMessage({ type: "setSettings", settings: { media: "images" } });
  return { errors: outcome.errors, media: names.sort() };
});
console.log("disk with videos:", JSON.stringify(withVideo));
console.log("served for the import:", fakeX.state.served.filter((u) => u.includes("/i/")).join(" , "));
console.log("fx from the library page:", JSON.stringify(await library.evaluate(async () => { try { const { fetchFx } = await import("../lib/fx.js"); return await fetchFx("1867000000000000003"); } catch (e) { return e.message; } })));
console.log("fxtwitter calls:", fakeX.state.served.filter((u) => u.includes("fxtwitter")).length);
console.log("windows left open by the import:", context.pages().filter((p) => p.url().includes("x.com/i/")).length);
const popup = await context.newPage();
await popup.setViewportSize({ width: 340, height: 640 });
await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
await popup.waitForTimeout(500);
await popup.screenshot({ path: path.join(out, "popup.png"), fullPage: true });
console.log("popup:", (await popup.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300));
await popup.close();
console.log("fetch bookmarks:", JSON.stringify(fetched.result));
s = await library.evaluate(() => chrome.storage.local.get(["tweets"]));
const v = s.tweets["1867000000000000003"];
console.log("fetched video post:", JSON.stringify({ source: v?.source, video: v?.video }));

// An agent's change, as the MCP server writes it, picked up by the next sync.
const agent = await library.evaluate(async () => {
  const { syncToDisk } = await import("../lib/sync.js");
  const root = await navigator.storage.getDirectory();
  const ops = await (await root.getDirectoryHandle(".netsunest-agent", { create: true })).getDirectoryHandle("ops", { create: true });
  const w = await (await ops.getFileHandle("1-a.json", { create: true })).createWritable();
  await w.write(JSON.stringify({ op: "file", tweetId: "1867000000000000002", folders: ["Cuisine"], mode: "replace" }));
  await w.close();
  const sync = async () => {
    const st = await chrome.storage.local.get(["folders", "tweets", "pendingDeletes", "settings"]);
    const outcome = await syncToDisk({ ...st, pendingDeletes: st.pendingDeletes ?? [] }, root);
    await chrome.runtime.sendMessage({ type: "applySyncOutcome", outcome });
    return outcome;
  };
  const first = await sync();
  await sync(); // writes the moved file
  const st = await chrome.storage.local.get(["folders", "tweets"]);
  const t = st.tweets["1867000000000000002"];
  const list = [];
  async function walk(dir, prefix) { for await (const [n, h] of dir.entries()) h.kind === "directory" ? await walk(h, prefix + n + "/") : list.push(prefix + n); }
  await walk(root, "");
  return { opsRead: first.agentOps, folders: t.folderIds.map((id) => st.folders[id].name + (st.folders[id].auto ? " (suggestion)" : "")), sortedBy: t.sortedBy, files: list };
});
console.log("agent op:", JSON.stringify(agent, null, 1));

await sendMsg({ type: "setSettings", settings: { lang: "en" } });
await library.bringToFront();
await library.reload();
await library.waitForTimeout(500);
await library.screenshot({ path: path.join(out, "3-library.png") });
await library.locator("#open-settings").click();
await library.waitForTimeout(300);
await library.screenshot({ path: path.join(out, "4-settings-en.png") });

// Look and keyboard of the custom controls (settings, confirm, picker on a light X page).
const focused = () => library.evaluate(() => { const a = document.activeElement; return a.id || a.getAttribute("value") || a.textContent.trim().slice(0, 30) || a.tagName; });
console.log("settings focus on open:", await focused());
await library.keyboard.press("Shift+Tab");
console.log("settings Shift+Tab wraps to:", await focused());
await library.keyboard.press("Tab");
console.log("settings Tab wraps to:", await focused());
await library.locator("#auto-sort").click();
console.log("switch toggles autoSort:", await library.locator("#auto-sort").getAttribute("aria-checked"), (await library.evaluate(() => chrome.storage.local.get("settings"))).settings.autoSort);
await library.locator("input[name=lang][value=en]").focus();
await library.keyboard.press("ArrowLeft");
await library.waitForTimeout(300);
console.log("language radios move with arrows:", (await library.evaluate(() => chrome.storage.local.get("settings"))).settings.lang);
await library.screenshot({ path: path.join(out, "4b-settings-fr.png") });
await library.locator("#auto-sort").click();
await library.locator("input[name=lang][value=en]").check();
await library.waitForTimeout(300);
// Each theme, with the settings open; "system" in a dark then a light system.
const pageTheme = () => library.evaluate(async () => `${(await chrome.storage.local.get("settings")).settings.theme} -> ${document.documentElement.dataset.theme}`);
for (const name of ["netsu-light", "cream", "brown", "black", "system"]) {
  await library.locator(`input[name=theme][value="${name}"]`).locator("..").click();
  await library.waitForTimeout(300);
  if (name === "system") {
    await library.emulateMedia({ colorScheme: "dark" });
    await library.waitForTimeout(200);
    console.log("theme:", await pageTheme());
    await library.screenshot({ path: path.join(out, "theme-system-dark.png") });
    await library.emulateMedia({ colorScheme: "light" });
    await library.waitForTimeout(200);
  }
  console.log("theme:", await pageTheme());
  await library.screenshot({ path: path.join(out, `theme-${name}${name === "system" ? "-light" : ""}.png`) });
}
await library.locator('input[name=theme][value="netsu"]').locator("..").click();
await library.waitForTimeout(300);
console.log("theme:", await pageTheme());
await library.locator("#settings-title").focus();
await library.keyboard.press("Escape");
console.log("settings closed on Escape, focus back on:", await focused());
await library.screenshot({ path: path.join(out, "6-library-dark.png") });
// Deleting a folder asks first (Delete on a folder of the tree); removing a post does not (Undo).
const askDelete = async () => {
  await library.locator("#my-folders [role=treeitem][tabindex='0']").focus();
  await library.keyboard.press("Delete");
  await library.waitForTimeout(250);
};
await askDelete();
console.log("confirm focus on open:", await focused());
await library.screenshot({ path: path.join(out, "7-confirm-dark.png") });
await library.keyboard.press("Escape");
console.log("confirm cancelled on Escape, folders kept:", Object.keys((await library.evaluate(() => chrome.storage.local.get("folders"))).folders).length, "focus back on:", await focused());
await sendMsg({ type: "setSettings", settings: { theme: "cream" } });
await library.waitForTimeout(300);
await askDelete();
await library.screenshot({ path: path.join(out, "8-confirm-light.png") });
await library.keyboard.press("Escape");
await library.locator("#search").fill("zzz");
await library.waitForTimeout(200);
await library.screenshot({ path: path.join(out, "9-empty-search.png") });
await library.locator(".empty .btn").click();
await library.locator("#new-folder").click();
await library.keyboard.type("Lecture / Romans");
await library.screenshot({ path: path.join(out, "11-inline-field.png") });
await library.keyboard.press("Escape");
await library.waitForTimeout(200);
console.log("inline field Escape: no folder created:", !Object.values((await library.evaluate(() => chrome.storage.local.get("folders"))).folders).some((f) => f.name === "Romans"), "focus back on:", await focused());

// Posts as X shows them (GitHub chip, quote, article, video), the sort control, the status pill.
await sendMsg({ type: "setSettings", settings: { theme: "netsu", lang: "fr" } });
await library.reload();
await library.waitForTimeout(600);
const cards = () => library.evaluate(async () => { const { tweets } = await chrome.storage.local.get("tweets"); return [...document.querySelectorAll(".card.post")].map((c) => { const t = tweets[c.getAttribute("aria-labelledby").slice(5)]; return `${t.author.handle} saved=${t.savedAt.slice(11, 19)} posted=${(t.date ?? "").slice(0, 10)}`; }); });
console.log("sort default:", (await library.evaluate(() => chrome.storage.local.get("settings"))).settings.sort ?? "(none: recent)", await cards());
const post4 = (await library.evaluate(() => chrome.storage.local.get("tweets"))).tweets["1867000000000000004"];
const post5 = (await library.evaluate(() => chrome.storage.local.get("tweets"))).tweets["1867000000000000005"];
console.log("quote post:", JSON.stringify({ links: post4?.links?.map((l) => l.url), quote: post4?.quote && { url: post4.quote.url, author: post4.quote.author?.handle, images: post4.quote.images?.length }, avatar: Boolean(post4?.author?.avatar) }));
console.log("article post:", JSON.stringify({ text: post5?.text, article: post5?.article && { title: post5.article.title, cover: Boolean(post5.article.cover) } }));
console.log("rendered:", JSON.stringify(await library.evaluate(() => ({
  github: [...document.querySelectorAll(".gh-chip .gh-repo")].map((n) => n.textContent),
  links: [...document.querySelectorAll(".link-chip")].map((n) => n.textContent),
  quotes: document.querySelectorAll(".quote").length,
  articles: [...document.querySelectorAll(".article-title")].map((n) => n.textContent),
  players: document.querySelectorAll("video.player").length,
  avatars: document.querySelectorAll(".post > .avatar-link img, .post > .avatar img").length,
}))));
await library.screenshot({ path: path.join(out, "12-library-posts.png"), fullPage: true });

// A long sync shows its progress in the pill; a stale one (Chrome stopped the worker) does not.
const progressCalls = await library.evaluate(async () => {
  const { syncToDisk, saveRootHandle } = await import("../lib/sync.js");
  const root = await navigator.storage.getDirectory();
  await saveRootHandle(root);
  const st = await chrome.storage.local.get(["folders", "tweets", "settings"]);
  const calls = [];
  await syncToDisk({ folders: st.folders, tweets: st.tweets, pendingDeletes: [], settings: { media: "images", ...st.settings } }, root, { onProgress: (d, t) => calls.push(`${d}/${t}`) });
  await chrome.storage.local.set({ syncProgress: { done: 12, total: 76, at: new Date().toISOString() } });
  return calls;
});
console.log("sync progress calls:", progressCalls.join(" "));
await library.waitForFunction(() => document.querySelector("#sync-pill").classList.contains("busy"));
console.log("pill while syncing:", await library.locator("#sync-pill").textContent());
await library.screenshot({ path: path.join(out, "16-pill-syncing.png"), clip: { x: 0, y: 0, width: 1280, height: 70 } });
await library.evaluate(() => chrome.storage.local.set({ syncProgress: { done: 12, total: 76, at: new Date(Date.now() - 120_000).toISOString() } }));
await library.waitForFunction(() => !document.querySelector("#sync-pill").classList.contains("busy"));
console.log("pill with stale progress:", await library.locator("#sync-pill").textContent());
await library.evaluate(async () => {
  const { forgetRootHandle } = await import("../lib/sync.js");
  await forgetRootHandle();
  await chrome.storage.local.remove("syncProgress");
});
for (const sort of ["oldest", "recent", "posted"]) {
  await library.locator(`input[name=sort][value=${sort}]`).locator("..").click();
  await library.waitForTimeout(300);
  console.log(`sort ${sort}:`, (await library.evaluate(() => chrome.storage.local.get("settings"))).settings.sort, await cards());
}
await library.reload();
await library.waitForTimeout(500);
console.log("sort kept after reload:", await library.locator("input[name=sort]:checked").getAttribute("value"), (await cards())[0]);
await library.locator("input[name=sort][value=recent]").locator("..").click();
await library.locator("#sync-pill").click();
await library.waitForTimeout(400);
console.log("pill opens settings on:", await focused(), "dialog open:", await library.locator("#settings").evaluate((d) => d.open));
await library.screenshot({ path: path.join(out, "13-settings-disk-fr.png") });
await library.locator("#settings .dialog-body").evaluate((b) => (b.scrollTop = 0));
await library.locator("input[name=autoFetch][value='3h']").locator("..").click();
await library.waitForTimeout(300);
console.log("interval chooser saves:", (await library.evaluate(() => chrome.storage.local.get("settings"))).settings.autoFetch, "aria-label:", await library.locator("input[name=autoFetch][value='3h']").getAttribute("aria-label"));
await library.screenshot({ path: path.join(out, "14-settings-top-fr.png") });
await library.locator("#settings .dialog-body").evaluate((b) => (b.scrollTop = b.scrollHeight));
await library.waitForTimeout(200);
await library.screenshot({ path: path.join(out, "15-settings-bottom-fr.png") });
await library.locator("input[name=autoFetch][value=off]").locator("..").click();
await library.keyboard.press("Escape");
const popup2 = await context.newPage();
await popup2.setViewportSize({ width: 340, height: 600 });
await popup2.goto(`chrome-extension://${extId}/popup/popup.html`);
await popup2.waitForTimeout(500);
console.log("popup content height (Chrome max 600):", await popup2.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height)));
await popup2.screenshot({ path: path.join(out, "popup-fr.png"), fullPage: true });
const opened = context.waitForEvent("page");
await popup2.locator("#sync-pill").click();
const fromPill = await opened;
await fromPill.waitForTimeout(800);
console.log("popup pill opens:", new URL(fromPill.url()).hash, "focus:", await fromPill.evaluate(() => document.activeElement?.id), "dialog open:", await fromPill.locator("#settings").evaluate((d) => d.open));
await fromPill.close();
if (!popup2.isClosed()) await popup2.close();
await sendMsg({ type: "setSettings", settings: { lang: "en" } });

await sendMsg({ type: "setSettings", settings: { theme: "netsu" } });
await x.bringToFront();
await x.evaluate(() => { document.body.style.background = "#fff"; document.body.style.color = "#0f1419"; });
await x.locator("[data-testid=bookmark]").nth(1).click();
await x.locator("[data-netsunest=picker] .panel").waitFor();
await x.waitForTimeout(300);
console.log("picker on light X page uses:", await x.locator("[data-netsunest=picker]").evaluate((h) => h.shadowRoot.querySelector(".panel").dataset.theme));
await x.keyboard.press("Tab");
await x.keyboard.press("Tab");
await x.screenshot({ path: path.join(out, "10-picker-light.png") });
await x.keyboard.press("Escape");
console.log("picker Escape returns focus to the bookmark button:", await x.evaluate(() => document.activeElement?.dataset.testid));
// A message on X (here the one after an update), drawn by the content script in its own world.
{
  const session = await context.newCDPSession(x);
  const worlds = [];
  session.on("Runtime.executionContextCreated", ({ context: c }) => worlds.push(c));
  await session.send("Runtime.enable");
  const world = worlds.find((c) => c.auxData?.type === "isolated" && c.origin === `chrome-extension://${extId}`) ?? worlds.find((c) => c.auxData?.type === "isolated");
  await session.send("Runtime.evaluate", { contextId: world.id, expression: `NestPicker.notice(NestI18n.t("content.reload"), { dark: false, tone: "error", closable: true })`, awaitPromise: true });
  await x.waitForTimeout(300);
  const notice = await x.locator("[data-netsunest=notice-bottom]").evaluate((h) => { const b = h.shadowRoot.querySelector(".notice"); const s = getComputedStyle(b); return { theme: b.dataset.theme, bg: s.backgroundColor, color: s.color, role: b.getAttribute("role"), close: Boolean(b.querySelector(".close")) }; });
  await x.screenshot({ path: path.join(out, "10b-x-notice.png") });
  console.log("notice on X:", JSON.stringify(notice));
  if (notice.theme !== "netsu-light" || notice.role !== "alert" || !notice.close) { console.log("FAIL notice on X is not themed or cannot be closed"); process.exitCode = 1; }
  await x.locator("[data-netsunest=notice-bottom]").evaluate((h) => h.shadowRoot.querySelector(".close").click());
  const closed = (await x.locator("[data-netsunest=notice-bottom]").count()) === 0;
  console.log("notice closes with its button:", closed);
  if (!closed) process.exitCode = 1;
  await session.detach();
}
// The library's folder tree, actions menu, drag to file and Undo: checks that fail set the exit code.
try {
  const { run } = await import("./e2e-ux.mjs");
  const failed = await run({ library, context, extId, sendMsg, out });
  if (failed.length) process.exitCode = 1;
} catch (error) {
  console.log("FAIL library UX checks stopped:", error);
  process.exitCode = 1;
}
fakeX.close();
await browser.close();
chrome.kill();
