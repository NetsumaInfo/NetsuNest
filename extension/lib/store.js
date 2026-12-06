// All writes to chrome.storage go through this module, inside the service worker,
// one at a time, so two tabs can never overwrite each other's changes.

const DEFAULT_STATE = {
  folders: {},
  tweets: {},
  pendingDeletes: [],
  settings: { media: "images", autoSort: false, lang: "auto" },
};

export const MEDIA_LEVELS = ["link", "text", "images", "videos"];

let queue = Promise.resolve();

export async function readState() {
  const raw = await chrome.storage.local.get(Object.keys(DEFAULT_STATE));
  return {
    folders: raw.folders ?? {},
    tweets: raw.tweets ?? {},
    pendingDeletes: raw.pendingDeletes ?? [],
    // "all" was a fourth level, merged into "images" when video thumbnails joined it.
    settings: { ...DEFAULT_STATE.settings, ...(raw.settings ?? {}), ...(raw.settings?.media === "all" ? { media: "images" } : {}) },
  };
}

// Runs `change(state)` alone; whatever it mutates is saved.
export function update(change) {
  const run = queue.then(async () => {
    const state = await readState();
    const result = await change(state);
    await chrome.storage.local.set(state);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

export function newId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function touch(tweet) {
  tweet.rev = (tweet.rev ?? 0) + 1;
}

export function cleanName(name) {
  return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
}

// "Dev / IA" creates (or finds) "Dev" then "IA" under it. One level of nesting only.
export function ensureFolderPath(state, path, { auto = false } = {}) {
  const parts = String(path).split("/").map(cleanName).filter(Boolean).slice(0, 2);
  if (parts.length === 0) return null;
  let parentId = null;
  for (const name of parts) {
    const existing = Object.values(state.folders).find(
      (f) => f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase() && Boolean(f.auto) === auto,
    );
    if (existing) {
      parentId = existing.id;
      continue;
    }
    const folder = { id: newId("f"), name, parentId, auto, createdAt: new Date().toISOString() };
    state.folders[folder.id] = folder;
    parentId = folder.id;
  }
  return parentId;
}

// Every file a tweet wrote must be removed when its folder disappears or is renamed.
export function markFoldersDirty(state, folderIds) {
  const ids = new Set(folderIds);
  for (const tweet of Object.values(state.tweets)) {
    if (tweet.folderIds.some((id) => ids.has(id))) touch(tweet);
  }
}

export function folderAndChildren(state, folderId) {
  return [folderId, ...Object.values(state.folders).filter((f) => f.parentId === folderId).map((f) => f.id)];
}

// The folder named `name` next to which a folder would sit (same parent, same kind), if any.
export function siblingNamed(state, parentId, name, auto, exceptId = null) {
  const wanted = cleanName(name).toLowerCase();
  return Object.values(state.folders).find(
    (f) => f.id !== exceptId && (f.parentId ?? null) === (parentId ?? null) && Boolean(f.auto) === Boolean(auto) && f.name.toLowerCase() === wanted,
  );
}

// Puts everything in folder `fromId` into folder `toId`, then removes `fromId`. Sub-folders with
// the same name are merged too; the others move under `toId` and take its kind.
export function mergeFolderInto(state, fromId, toId) {
  const from = state.folders[fromId];
  const to = state.folders[toId];
  if (!from || !to || fromId === toId) return;
  for (const child of Object.values(state.folders).filter((f) => f.parentId === fromId)) {
    const twin = siblingNamed(state, toId, child.name, to.auto);
    if (twin) mergeFolderInto(state, child.id, twin.id);
    else {
      child.parentId = toId;
      child.auto = Boolean(to.auto);
      markFoldersDirty(state, [child.id]);
    }
  }
  for (const tweet of Object.values(state.tweets)) {
    if (!tweet.folderIds.includes(fromId)) continue;
    tweet.folderIds = [...new Set(tweet.folderIds.map((id) => (id === fromId ? toId : id)))];
    touch(tweet);
  }
  delete state.folders[fromId];
}
