// Copies the library to the folder chosen on disk (File System Access API).
// Runs in the service worker and in the library page; a Web Lock keeps it to one at a time.
// It never writes to chrome.storage itself: it returns what it did, and the caller
// hands that to the service worker, which applies it.

import { MEDIA_DIR, desiredPaths, mediaFileName, tweetMarkdown } from "./files.js";

const DB_NAME = "netsunest";
const STORE = "handles";
const ROOT_KEY = "root";

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, action) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const saveRootHandle = (handle) => withStore("readwrite", (s) => s.put(handle, ROOT_KEY));
export const loadRootHandle = () => withStore("readonly", (s) => s.get(ROOT_KEY));
export const forgetRootHandle = () => withStore("readwrite", (s) => s.delete(ROOT_KEY));

export async function rootStatus() {
  const handle = await loadRootHandle();
  if (!handle) return { state: "none" };
  const permission = await handle.queryPermission({ mode: "readwrite" });
  return { state: permission === "granted" ? "ready" : "needs-permission", name: handle.name };
}

async function dirAt(root, segments, create) {
  let dir = root;
  for (const segment of segments) dir = await dir.getDirectoryHandle(segment, { create });
  return dir;
}

async function writeFile(root, segments, data) {
  const dir = await dirAt(root, segments.slice(0, -1), true);
  const file = await dir.getFileHandle(segments.at(-1), { create: true });
  const writable = await file.createWritable();
  await writable.write(data);
  await writable.close();
}

async function removeFile(root, segments) {
  try {
    const dir = await dirAt(root, segments.slice(0, -1), false);
    await dir.removeEntry(segments.at(-1));
  } catch (error) {
    if (error?.name !== "NotFoundError") throw error;
  }
  await removeEmptyParents(root, segments.slice(0, -1));
}

async function removeEmptyParents(root, dirSegments) {
  for (let depth = dirSegments.length; depth > 0; depth--) {
    try {
      const parent = await dirAt(root, dirSegments.slice(0, depth - 1), false);
      await parent.removeEntry(dirSegments[depth - 1]); // fails when not empty: that is the stop
    } catch {
      return;
    }
  }
}

const key = (segments) => segments.join("/");

async function downloadMedia(root, tweet, level) {
  const wanted = level === "images" || level === "all";
  if (!wanted || tweet.mediaFiles?.length) return tweet.mediaFiles ?? [];
  const urls = [...(tweet.images ?? []), ...(level === "all" && tweet.video?.poster ? [tweet.video.poster] : [])];
  const files = [];
  for (const [index, url] of urls.entries()) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Image introuvable (${response.status}) : ${url}`);
    const name = mediaFileName(tweet, index, url, "image");
    await writeFile(root, [MEDIA_DIR, name], await response.blob());
    files.push(name);
  }
  return files;
}

// `root` is optional: tests pass a directory handle directly.
export async function syncToDisk(state, root) {
  root ??= await loadRootHandle();
  if (!root) return { skipped: "Aucun dossier choisi." };
  if ((await root.queryPermission({ mode: "readwrite" })) !== "granted") {
    return { skipped: "Accès au dossier à autoriser de nouveau." };
  }
  return navigator.locks.request("netsunest-sync", async () => {
    const results = {};
    const errors = [];
    for (const segments of state.pendingDeletes) await removeFile(root, segments);

    for (const tweet of Object.values(state.tweets)) {
      try {
        const mediaFiles = await downloadMedia(root, tweet, state.settings.media);
        const withMedia = { ...tweet, mediaFiles };
        const desired = desiredPaths(state, tweet);
        const desiredKeys = new Set(desired.map(key));
        const written = tweet.writtenPaths ?? [];
        const changed = tweet.syncedRev !== tweet.rev || (tweet.mediaFiles?.length ?? 0) !== mediaFiles.length;
        for (const segments of written) if (!desiredKeys.has(key(segments))) await removeFile(root, segments);
        const writtenKeys = new Set(written.map(key));
        for (const segments of desired) {
          if (changed || !writtenKeys.has(key(segments))) {
            await writeFile(root, segments, tweetMarkdown(state, withMedia, segments));
          }
        }
        results[tweet.id] = { rev: tweet.rev, writtenPaths: desired, mediaFiles };
      } catch (error) {
        errors.push(`${tweet.id} : ${error.message}`);
      }
    }

    const index = {
      app: "NetsuNest",
      version: 1,
      exportedAt: new Date().toISOString(),
      folders: state.folders,
      tweets: state.tweets,
      settings: state.settings,
    };
    await writeFile(root, ["index.json"], JSON.stringify(index, null, 2));
    return { results, clearedDeletes: state.pendingDeletes.length, errors, at: new Date().toISOString() };
  });
}
