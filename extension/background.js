import "./shared/i18n.js";
import { applyAgentOp } from "./lib/agent.js";
import { FX_VERSION, fetchFx, mergeFx } from "./lib/fx.js";
import { suggestFolder } from "./lib/autosort.js";
import {
  MEDIA_LEVELS,
  cleanName,
  ensureFolderPath,
  folderAndChildren,
  markFoldersDirty,
  mergeFolderInto,
  newId,
  readState,
  siblingNamed,
  touch,
  update,
} from "./lib/store.js";
import { desiredPaths } from "./lib/files.js";
import { syncToDisk } from "./lib/sync.js";

async function tr(key, vars) {
  const { settings } = await chrome.storage.local.get("settings");
  return NestI18n.t(key, vars, NestI18n.resolve(settings?.lang));
}

// Picks up the agent's changes even when nothing happens in the browser.
chrome.alarms.create("netsunest-sync", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "netsunest-sync") runSync();
  if (alarm.name === "netsunest-fetch") fetchBookmarks({ background: true });
});

// Automatic fetch of every X bookmark: off, or every 30 min to 24 h.
const FETCH_EVERY = { "30m": 30, "1h": 60, "3h": 3 * 60, "6h": 6 * 60, "12h": 12 * 60, "24h": 24 * 60 };
async function scheduleFetch() {
  const { settings } = await chrome.storage.local.get("settings");
  const minutes = FETCH_EVERY[settings?.autoFetch];
  const current = await chrome.alarms.get("netsunest-fetch");
  if (!minutes) return chrome.alarms.clear("netsunest-fetch");
  if (current?.periodInMinutes !== minutes) chrome.alarms.create("netsunest-fetch", { delayInMinutes: 1, periodInMinutes: minutes });
}
scheduleFetch();
chrome.storage.onChanged.addListener((changes) => changes.settings && scheduleFetch());



let syncTimer = null;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 800);
}

// A sync that takes more than a moment (media to download) shows its progress in the pill.
function progressReporter() {
  let last = Date.now();
  return (done, total) => {
    if (Date.now() - last < 1500) return;
    last = Date.now();
    chrome.storage.local.set({ syncProgress: { done, total, at: new Date().toISOString() } });
  };
}

async function runSync() {
  let outcome;
  try {
    outcome = await syncToDisk(await readState(), undefined, { onProgress: progressReporter() });
    await applySyncOutcome(outcome);
    return outcome;
  } catch (error) {
    await chrome.storage.local.set({ syncStatus: { ok: false, message: error.message, at: new Date().toISOString() } });
    return { errors: [error.message] };
  } finally {
    if (!outcome?.more) await chrome.storage.local.remove("syncProgress");
  }
}

async function applySyncOutcome(outcome) {
  if (outcome.skipped) {
    await chrome.storage.local.set({ syncStatus: { ok: false, message: await tr(outcome.skipped), at: new Date().toISOString() } });
    return;
  }
  const agentErrors = [];
  await update((state) => {
    for (const op of outcome.agentOps ?? []) {
      const problem = applyAgentOp(state, op);
      if (problem) agentErrors.push(problem);
    }
    if (outcome.agentOps?.length) pruneEmptyAutoFolders(state);
    for (const [id, result] of Object.entries(outcome.results)) {
      const tweet = state.tweets[id];
      if (!tweet) continue;
      tweet.writtenPaths = result.writtenPaths;
      tweet.mediaFiles = result.mediaFiles;
      // Edited during the sync: keep it dirty so the next sync writes the new version.
      if (tweet.rev === result.rev) tweet.syncedRev = result.rev;
    }
    state.pendingDeletes = state.pendingDeletes.slice(outcome.clearedDeletes);
  });
  const errors = [...outcome.errors, ...agentErrors];
  const message = errors.length ? NestI18n.tn("sync.errors", errors.length, { first: errors[0] }, NestI18n.resolve((await chrome.storage.local.get("settings")).settings?.lang)) : await tr("sync.ok");
  await chrome.storage.local.set({ syncStatus: { ok: errors.length === 0, message, at: outcome.at } });
  // The agent's changes must reach the disk too, and a sync cut short goes on.
  if (outcome.agentOps?.length || outcome.more) scheduleSync();
}

function autoSort(state, tweet) {
  if (!state.settings.autoSort || tweet.folderIds.length > 0) return false;
  const name = suggestFolder(tweet);
  if (!name) return false;
  tweet.folderIds = [ensureFolderPath(state, name, { auto: true })];
  return true;
}

// Suggested folders exist only while they hold tweets.
function pruneEmptyAutoFolders(state) {
  const used = new Set(Object.values(state.tweets).flatMap((t) => t.folderIds));
  for (const folder of Object.values(state.folders)) {
    const hasChild = Object.values(state.folders).some((f) => f.parentId === folder.id);
    if (folder.auto && !used.has(folder.id) && !hasChild) delete state.folders[folder.id];
  }
}

// FxTwitter fills what X's page lacks (video files, full text). One request at a time, in the
// background, after the post is saved; a failure leaves the post as X's page gave it.
const fxQueue = [];
let fxRunning = false;
function enrichLater(ids) {
  fxQueue.push(...ids);
  if (!fxRunning) runFx();
}
async function runFx() {
  fxRunning = true;
  while (fxQueue.length) {
    const id = fxQueue.shift();
    const { settings } = await chrome.storage.local.get("settings");
    if (settings?.useFx === false) continue;
    try {
      const fx = await fetchFx(id);
      await update((state) => {
        const tweet = state.tweets[id];
        if (!tweet) return;
        const patch = mergeFx(tweet, fx);
        Object.assign(tweet, patch);
        // Rewrite the file on disk only when what it holds changed (quote, article and picture are not in it).
        if (["text", "video", "images", "links", "date"].some((key) => key in patch)) touch(tweet);
      });
      scheduleSync();
    } catch {
      // Deleted or private post, or FxTwitter down: keep what X's page gave.
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  fxRunning = false;
}
// Posts saved before FxTwitter was used, while it failed, or by an older version of mergeFx.
chrome.storage.local.get("tweets").then(({ tweets }) => enrichLater(Object.values(tweets ?? {}).filter((t) => t.fx?.v !== FX_VERSION).map((t) => t.id)));

function addTweet(state, tweet) {
  const existing = state.tweets[tweet.id];
  if (existing) return { tweet: existing, created: false };
  const saved = { ...tweet, folderIds: [], savedAt: tweet.savedAt ?? new Date().toISOString(), rev: 1, syncedRev: 0, writtenPaths: [] };
  autoSort(state, saved);
  state.tweets[saved.id] = saved;
  return { tweet: saved, created: true };
}

// Opens X's bookmarks page in a small window of its own; the content script there scrolls it
// and sends what it finds (see content/importer.js), then reports here. A window, not a
// background tab: Chrome stops drawing hidden tabs, and X then loads no more posts.
// X now serves bookmarks at /i/history (tab "Bookmarks"); /i/bookmarks redirects there.
const BOOKMARKS_URL = "https://x.com/i/bookmarks";
const LOGIN_PATH = /^\/(login|logout|i\/flow\/|i\/jf\/onboarding)/;
const HELLO_MS = 45 * 1000;
const IDLE_MS = 3 * 60 * 1000; // no batch from X for this long: give up. A full fetch has no time limit.
let importJob = null;
// A quick fetch (the default) stops once it reaches posts already saved: X lists bookmarks
// newest first, so what follows is known. A full one reads the whole list.
function fetchBookmarks({ background = false, full = false } = {}) {
  if (importJob) return importJob.promise;
  let finish;
  const promise = new Promise((resolve) => (finish = resolve));
  importJob = { promise, tabId: null, startedAt: Date.now(), rank: 0, full };
  importJob.finish = (result, tabId) => {
    clearTimeout(importJob?.timer);
    clearTimeout(importJob?.helloTimer);
    const windowId = importJob?.windowId;
    importJob = null;
    if (windowId) chrome.windows.remove(windowId).catch(() => {});
    // The popup that asked is closed by then: the result waits in storage, and on the icon.
    chrome.storage.local.set({ lastImport: { ...result, at: new Date().toISOString() } });
    chrome.action.setBadgeBackgroundColor({ color: "#f0a53c" });
    chrome.action.setBadgeText({ text: result.added ? `+${result.added}` : result.error ? "!" : "" });
    finish(result);
  };
  importJob.idle = () => {
    clearTimeout(importJob.timer);
    importJob.timer = setTimeout(() => importJob?.finish({ added: 0, seen: 0, timeout: true }), IDLE_MS);
  };
  importJob.idle();
  importJob.helloTimer = setTimeout(() => importJob?.finish({ added: 0, seen: 0, error: "noPage" }), HELLO_MS);
  chrome.windows.create({ url: BOOKMARKS_URL, type: "popup", width: 520, height: 760, focused: !background }).then((win) => {
    if (!importJob) return chrome.windows.remove(win.id).catch(() => {});
    importJob.windowId = win.id;
    importJob.tabId = win.tabs?.[0]?.id ?? null;
  });
  return promise;
}

// X sends a signed-out visitor to its login page: say so at once instead of waiting.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!importJob || tabId !== importJob.tabId || !tab.url) return;
  if (LOGIN_PATH.test(new URL(tab.url).pathname)) importJob.finish({ added: 0, seen: 0, error: "login" });
});
chrome.windows.onRemoved.addListener((windowId) => {
  if (importJob && windowId === importJob.windowId) importJob.finish({ added: 0, seen: 0, error: "closed" });
});

function dropTweetFiles(state, tweet) {
  state.pendingDeletes.push(...(tweet.writtenPaths ?? []));
}

const handlers = {
  async saveTweet({ tweet }) {
    const result = await update((state) => addTweet(state, tweet));
    if (result.created) enrichLater([tweet.id]);
    return result;
  },

  // From the bookmarks page, in batches: tells how many were new.
  async saveTweets({ tweets }, sender) {
    if (importJob && sender.tab?.id === importJob.tabId) importJob.idle();
    return update(async (state) => {
      let added = 0;
      const fresh = [];
      // X lists bookmarks newest first: the first read gets the latest time, so "most recent
      // first" in the library follows the order of X's bookmarks.
      const job = importJob && sender.tab?.id === importJob.tabId ? importJob : null;
      for (const tweet of tweets) {
        const savedAt = job ? new Date(job.startedAt - job.rank++ * 1000).toISOString() : undefined;
        if (addTweet(state, { ...tweet, source: "x-bookmarks", ...(savedAt ? { savedAt } : {}) }).created) { added++; fresh.push(tweet.id); }
      }
      enrichLater(fresh);
      return { added, known: tweets.length - added };
    });
  },

  async fetchBookmarks({ full } = {}) {
    return fetchBookmarks({ full: Boolean(full) });
  },

  // The importer runs only in the tab NetsuNest opened, whatever address X gives it.
  async importHello(_message, sender) {
    const mine = Boolean(importJob) && sender.tab?.id === importJob.tabId;
    if (mine) clearTimeout(importJob.helloTimer);
    return { run: mine, full: mine && importJob.full };
  },

  async importDone({ added, seen }, sender) {
    importJob?.finish({ added, seen }, sender.tab?.id);
    return true;
  },

  async setTweetFolders({ tweetId, folderIds }) {
    return update(async (state) => {
      const tweet = state.tweets[tweetId];
      if (!tweet) throw new Error(await tr("err.tweetMissing"));
      tweet.folderIds = [...new Set(folderIds)].filter((id) => state.folders[id]);
      touch(tweet);
      pruneEmptyAutoFolders(state);
      return tweet;
    });
  },

  // `path` may be "Parent / Child"; with `parentId`, `name` is created inside that folder.
  async createFolder({ path, name, parentId, tweetId }) {
    return update(async (state) => {
      let id;
      if (parentId) {
        const parent = state.folders[parentId];
        if (!parent || parent.parentId) throw new Error(await tr("err.noNesting"));
        const clean = cleanName(String(name ?? "").replace(/\//g, "-"));
        if (!clean) throw new Error(await tr("err.folderName"));
        id = siblingNamed(state, parentId, clean, parent.auto)?.id;
        if (!id) {
          id = newId("f");
          state.folders[id] = { id, name: clean, parentId, auto: Boolean(parent.auto), createdAt: new Date().toISOString() };
        }
      } else {
        id = ensureFolderPath(state, path);
      }
      if (!id) throw new Error(await tr("err.folderName"));
      const tweet = tweetId && state.tweets[tweetId];
      if (tweet && !tweet.folderIds.includes(id)) {
        tweet.folderIds = [...tweet.folderIds.filter((f) => !state.folders[f]?.auto), id];
        touch(tweet);
      }
      pruneEmptyAutoFolders(state);
      return state.folders[id];
    });
  },

  async renameFolder({ folderId, name }) {
    return update(async (state) => {
      const folder = state.folders[folderId];
      const clean = cleanName(String(name ?? "").replace(/\//g, "-"));
      if (!folder || !clean) throw new Error(await tr("err.badName"));
      if (siblingNamed(state, folder.parentId, clean, folder.auto, folderId)) throw new Error(await tr("err.nameTaken", { name: clean }));
      const previous = folder.name;
      folder.name = clean;
      markFoldersDirty(state, folderAndChildren(state, folderId));
      return { folder, previous };
    });
  },

  // One level of sub-folders only: a folder moves to the top level or into a top-level folder,
  // and a folder that has sub-folders stays at the top level. Same name there: the two merge.
  async moveFolder({ folderId, parentId = null }) {
    return update(async (state) => {
      const folder = state.folders[folderId];
      if (!folder || folder.auto) throw new Error(await tr("err.folderMissing"));
      const previousParentId = folder.parentId ?? null;
      if ((parentId ?? null) === previousParentId) return { folderId, previousParentId, merged: false };
      if (parentId) {
        const parent = state.folders[parentId];
        if (!parent || parent.auto || parent.parentId || parentId === folderId) throw new Error(await tr("err.noNesting"));
        if (folderAndChildren(state, folderId).length > 1) throw new Error(await tr("err.hasChildren", { name: folder.name }));
      }
      const twin = siblingNamed(state, parentId, folder.name, false, folderId);
      if (twin) {
        mergeFolderInto(state, folderId, twin.id);
        return { folderId: twin.id, previousParentId, merged: true };
      }
      folder.parentId = parentId ?? null;
      markFoldersDirty(state, folderAndChildren(state, folderId));
      return { folderId, previousParentId, merged: false };
    });
  },

  // Tweets inside stay in the library; those left with no folder go back to "À trier".
  async deleteFolder({ folderId }) {
    return update(async (state) => {
      const ids = new Set(folderAndChildren(state, folderId));
      for (const tweet of Object.values(state.tweets)) {
        if (!tweet.folderIds.some((id) => ids.has(id))) continue;
        tweet.folderIds = tweet.folderIds.filter((id) => !ids.has(id));
        touch(tweet);
      }
      for (const id of ids) delete state.folders[id];
    });
  },

  // A suggested folder becomes one of mine. If I already have a folder with that name, the
  // suggestion goes into it; a suggested sub-folder takes its parent along.
  async adoptFolder({ folderId }) {
    return update(async (state) => {
      const folder = state.folders[folderId];
      if (!folder?.auto) return { folderId };
      let parentId = null;
      if (folder.parentId) {
        const parent = state.folders[folder.parentId];
        parentId = siblingNamed(state, null, parent.name, false)?.id ?? null;
        if (!parentId) {
          parentId = newId("f");
          state.folders[parentId] = { id: parentId, name: parent.name, parentId: null, auto: false, createdAt: new Date().toISOString() };
        }
      }
      const twin = siblingNamed(state, parentId, folder.name, false);
      if (twin) {
        mergeFolderInto(state, folderId, twin.id);
        pruneEmptyAutoFolders(state);
        return { folderId: twin.id };
      }
      folder.parentId = parentId;
      const ids = folderAndChildren(state, folderId);
      for (const id of ids) state.folders[id].auto = false;
      markFoldersDirty(state, ids);
      pruneEmptyAutoFolders(state);
      return { folderId };
    });
  },

  async deleteTweet({ tweetId }) {
    return update(async (state) => {
      const tweet = state.tweets[tweetId];
      if (!tweet) return;
      dropTweetFiles(state, tweet);
      delete state.tweets[tweetId];
      pruneEmptyAutoFolders(state);
      return tweet;
    });
  },

  // Undo of deleteTweet: the post comes back with its folders that still exist, and the next
  // sync writes its file again.
  async restoreTweet({ tweet }) {
    return update(async (state) => {
      if (!tweet?.id || state.tweets[tweet.id]) return state.tweets[tweet?.id] ?? null;
      const paths = new Set((tweet.writtenPaths ?? []).map((p) => p.join("/")));
      state.pendingDeletes = state.pendingDeletes.filter((p) => !paths.has(p.join("/")));
      const restored = { ...tweet, folderIds: (tweet.folderIds ?? []).filter((id) => state.folders[id]), writtenPaths: [], syncedRev: 0 };
      touch(restored);
      state.tweets[tweet.id] = restored;
      return restored;
    });
  },

  async setSettings({ settings }) {
    return update(async (state) => {
      if (settings.media && !MEDIA_LEVELS.includes(settings.media)) throw new Error(await tr("err.badMedia"));
      // Media level and language change what every file says, and where it lives.
      const mediaChanged = (settings.media && settings.media !== state.settings.media) || (settings.lang && settings.lang !== state.settings.lang);
      state.settings = { ...state.settings, ...settings };
      if (mediaChanged) for (const tweet of Object.values(state.tweets)) touch(tweet);
      return state.settings;
    });
  },

  async autoSortInbox() {
    return update(async (state) => {
      let sorted = 0;
      const enabled = state.settings.autoSort;
      state.settings.autoSort = true;
      for (const tweet of Object.values(state.tweets)) {
        if (autoSort(state, tweet)) {
          touch(tweet);
          sorted++;
        }
      }
      state.settings.autoSort = enabled;
      return { sorted };
    });
  },

  async importLibrary({ data }) {
    if (data?.app !== "NetsuNest" || typeof data.tweets !== "object") throw new Error(await tr("err.notNest"));
    return update(async (state) => {
      let added = 0;
      Object.assign(state.folders, data.folders);
      for (const [id, tweet] of Object.entries(data.tweets)) {
        if (state.tweets[id]) continue;
        state.tweets[id] = { ...tweet, rev: 1, syncedRev: 0, writtenPaths: [], mediaFiles: [] };
        added++;
      }
      return { added };
    });
  },

  async syncNow() {
    return runSync();
  },

  async applySyncOutcome({ outcome }) {
    return applySyncOutcome(outcome);
  },

  async pathsOf({ tweetId }) {
    const state = await readState();
    return desiredPaths(state, state.tweets[tweetId]);
  },
};

const WRITES = new Set(["saveTweet", "saveTweets", "setTweetFolders", "createFolder", "renameFolder", "moveFolder", "deleteFolder", "adoptFolder", "deleteTweet", "restoreTweet", "setSettings", "autoSortInbox", "importLibrary"]);

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const handler = handlers[message?.type];
  if (!handler) return false;
  handler(message, sender)
    .then((result) => {
      reply({ ok: true, result });
      if (WRITES.has(message.type)) scheduleSync();
    })
    .catch((error) => reply({ ok: false, error: error.message }));
  return true;
});
