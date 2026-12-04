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
await context.route("https://x.com/**", (r) => r.fulfill({ contentType: "text/html", body: readFileSync(path.join(here, "fixture-x.html")) }));
await context.route("https://pbs.twimg.com/**", (r) => r.fulfill({ contentType: "image/png", body: readFileSync(path.join(here, "..", "extension", "icons", "128.png")) }));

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

// Bookmarks made elsewhere (phone): fetched from X's bookmarks page in a background tab.
// Signed out (real x.com): the extension must say so quickly.
const t0 = Date.now();
const signedOut = await sendMsg({ type: "fetchBookmarks" });
console.log("fetch while signed out:", JSON.stringify(signedOut.result), `after ${Math.round((Date.now() - t0) / 1000)} s`);
// Signed in: the importer on X's bookmarks page (the copy of X) scrolls and saves what is missing.
// The tab the extension opens itself escapes Playwright's routing, so the test opens the page.
const bm = await context.newPage();
const done = new Promise((resolve) => setTimeout(resolve, 12000));
await bm.goto("https://x.com/i/bookmarks#netsunest-import");
await done;
const fetched = { result: { badge: await bm.locator("[data-netsunest=import]").textContent() } };
await bm.close();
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
await browser.close();
chrome.kill();
