import "./shared/i18n.js";
import { applyAgentOp } from "./lib/agent.js";
import { suggestFolder } from "./lib/autosort.js";
import {
  MEDIA_LEVELS,
  cleanName,
  ensureFolderPath,
  folderAndChildren,
  markFoldersDirty,
  readState,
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
chrome.alarms.onAlarm.addListener((alarm) => alarm.name === "netsunest-sync" && runSync());

chrome.action.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL("library/library.html") });
});

let syncTimer = null;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 800);
}

async function runSync() {
  try {
    const outcome = await syncToDisk(await readState());
    await applySyncOutcome(outcome);
    return outcome;
  } catch (error) {
    await chrome.storage.local.set({ syncStatus: { ok: false, message: error.message, at: new Date().toISOString() } });
    return { errors: [error.message] };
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
  const message = errors.length ? await tr("sync.errors", { count: errors.length, first: errors[0] }) : await tr("sync.ok");
  await chrome.storage.local.set({ syncStatus: { ok: errors.length === 0, message, at: outcome.at } });
  // The agent's changes must reach the disk too.
  if (outcome.agentOps?.length) scheduleSync();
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

function addTweet(state, tweet) {
  const existing = state.tweets[tweet.id];
  if (existing) return { tweet: existing, created: false };
  const saved = { ...tweet, folderIds: [], savedAt: new Date().toISOString(), rev: 1, syncedRev: 0, writtenPaths: [] };
  autoSort(state, saved);
  state.tweets[saved.id] = saved;
  return { tweet: saved, created: true };
}

// Opens X's bookmarks page in a background tab; the content script scrolls it and sends
// what it finds (see content/importer.js), then reports here.
let importJob = null;
function fetchBookmarks() {
  if (importJob) return importJob.promise;
  let finish;
  const promise = new Promise((resolve) => (finish = resolve));
  importJob = { promise, tabId: null };
  importJob.finish = (result, tabId) => {
    clearTimeout(importJob?.timer);
    const id = tabId ?? importJob?.tabId;
    importJob = null;
    if (id) chrome.tabs.remove(id).catch(() => {});
    finish(result);
  };
  importJob.timer = setTimeout(() => importJob?.finish({ added: 0, seen: 0, timeout: true }), 5 * 60 * 1000);
  chrome.tabs.create({ url: "https://x.com/i/bookmarks#netsunest-import", active: false }).then((tab) => {
    if (importJob) importJob.tabId = tab.id;
  });
  return promise;
}

// X sends a signed-out visitor to its login page: say so at once instead of waiting.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!importJob || tabId !== importJob.tabId || change.status !== "complete" || !tab.url) return;
  const { pathname } = new URL(tab.url);
  if (pathname !== "/i/bookmarks") importJob.finish({ added: 0, seen: 0, error: "login" });
});

function dropTweetFiles(state, tweet) {
  state.pendingDeletes.push(...(tweet.writtenPaths ?? []));
}

const handlers = {
  async saveTweet({ tweet }) {
    return update((state) => addTweet(state, tweet));
  },

  // From the bookmarks page, in batches: tells how many were new.
  async saveTweets({ tweets }) {
    return update(async (state) => {
      let added = 0;
      for (const tweet of tweets) if (addTweet(state, { ...tweet, source: "x-bookmarks" }).created) added++;
      return { added, known: tweets.length - added };
    });
  },

  async fetchBookmarks() {
    return fetchBookmarks();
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

  async createFolder({ path, tweetId }) {
    return update(async (state) => {
      const id = ensureFolderPath(state, path);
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
      const clean = cleanName(name.replace(/\//g, "-"));
      if (!folder || !clean) throw new Error(await tr("err.badName"));
      folder.name = clean;
      markFoldersDirty(state, folderAndChildren(state, folderId));
      return folder;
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

  // A suggested folder becomes one of mine.
  async adoptFolder({ folderId }) {
    return update(async (state) => {
      const ids = folderAndChildren(state, folderId);
      for (const id of ids) state.folders[id].auto = false;
      markFoldersDirty(state, ids);
    });
  },

  async deleteTweet({ tweetId }) {
    return update(async (state) => {
      const tweet = state.tweets[tweetId];
      if (!tweet) return;
      dropTweetFiles(state, tweet);
      delete state.tweets[tweetId];
      pruneEmptyAutoFolders(state);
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

const WRITES = new Set(["saveTweet", "saveTweets", "setTweetFolders", "createFolder", "renameFolder", "deleteFolder", "adoptFolder", "deleteTweet", "setSettings", "autoSortInbox", "importLibrary"]);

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
