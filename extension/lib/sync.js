// Copies the library to the folder chosen on disk (File System Access API).
// Runs in the service worker and in the library page; a Web Lock keeps it to one at a time.
// It never writes to chrome.storage itself: it returns what it did, and the caller
// hands that to the service worker, which applies it.

import { MEDIA_DIR, desiredPaths, mediaFileName, tweetMarkdown } from "./files.js";
import { OPS_DIR } from "./agent.js";

// Reads and removes the agent's change files. Removed only once read: a file the agent
// is still writing has a .tmp name and is left for the next sync.
async function takeAgentOps(root) {
  let dir;
  try {
    dir = await dirAt(root, OPS_DIR, false);
  } catch {
    return [];
  }
  const ops = [];
  const names = [];
  for await (const [name, handle] of dir.entries()) if (handle.kind === "file" && name.endsWith(".json")) names.push(name);
  for (const name of names.sort()) {
    try {
      const file = await (await dir.getFileHandle(name)).getFile();
      ops.push(JSON.parse(await file.text()));
    } catch {
      ops.push({ op: "invalid", file: name });
    }
    await dir.removeEntry(name);
  }
  return ops;
}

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

// A file a stopped sync already wrote (Chrome may end the service worker mid-run).
async function onDisk(root, segments) {
  try {
    const dir = await dirAt(root, segments.slice(0, -1), false);
    const file = await (await dir.getFileHandle(segments.at(-1))).getFile();
    return file.size > 0;
  } catch {
    return false;
  }
}

async function downloadMedia(root, tweet, level) {
  if (level !== "images" && level !== "videos") return tweet.mediaFiles ?? [];
  const poster = tweet.video?.poster;
  // The video's thumbnail is kept too: it gives the context of a post that is only a video.
  // The video file itself (from FxTwitter) only at the "videos" level: it can weigh megabytes.
  const urls = [
    ...(tweet.images ?? []).map((url, index) => [url, mediaFileName(tweet, index, url)]),
    ...(poster ? [[poster, `${tweet.id}-video.jpg`]] : []),
    ...(level === "videos" ? (tweet.videos ?? []).map((v, i) => [v.url, `${tweet.id}-video${i ? i + 1 : ""}.mp4`]) : []),
  ];
  // Already written files stay; only the missing ones are fetched (a video may arrive later).
  const files = [...(tweet.mediaFiles ?? [])];
  for (const [url, name] of urls) {
    if (files.includes(name)) continue;
    if (await onDisk(root, [MEDIA_DIR, name])) {
      files.push(name);
      continue;
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    await writeFile(root, [MEDIA_DIR, name], await response.blob());
    files.push(name);
  }
  return files;
}

// Chrome ends a service worker whose work runs for minutes: one sync does at most this much,
// keeps what it did, and asks for the next one.
const RUN_BUDGET_MS = 40_000;

// `root` is optional: tests pass a directory handle directly.
export async function syncToDisk(state, root, { onProgress } = {}) {
  root ??= await loadRootHandle();
  if (!root) return { skipped: "sync.noFolder" };
  if ((await root.queryPermission({ mode: "readwrite" })) !== "granted") {
    return { skipped: "sync.permission" };
  }
  return navigator.locks.request("netsunest-sync", async () => {
    const results = {};
    const errors = [];
    const agentOps = await takeAgentOps(root);
    for (const segments of state.pendingDeletes) await removeFile(root, segments);

    const started = Date.now();
    let more = false;
    const all = Object.values(state.tweets);
    let done = 0;
    for (const tweet of all) {
      onProgress?.(done++, all.length);
      if (Date.now() - started > RUN_BUDGET_MS) {
        more = true;
        break;
      }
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
    return { results, more, agentOps, clearedDeletes: state.pendingDeletes.length, errors, at: new Date().toISOString() };
  });
}
