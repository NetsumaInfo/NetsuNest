// The NetsuNest folder on disk, as an agent sees it. Reads `index.json`, which the extension
// writes at each sync, and queues changes as files in `.netsunest-agent/ops/`, which the
// extension applies at its next sync (at most a minute later while Chrome is open).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OPS_DIR = path.join('.netsunest-agent', 'ops');

function createLibrary(root) {
  const opsDir = path.join(root, OPS_DIR);

  function readIndex() {
    const file = path.join(root, 'index.json');
    if (!fs.existsSync(file)) throw new Error(`No index.json in ${root}: choose this folder in NetsuNest's settings and sync once.`);
    const index = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (index.app !== 'NetsuNest') throw new Error('index.json does not come from NetsuNest.');
    return index;
  }

  function pendingOps() {
    if (!fs.existsSync(opsDir)) return [];
    return fs.readdirSync(opsDir).filter((n) => n.endsWith('.json')).sort()
      .map((n) => { try { return JSON.parse(fs.readFileSync(path.join(opsDir, n), 'utf8')); } catch { return null; } })
      .filter(Boolean);
  }

  const folderPath = (folders, id) => {
    const f = folders[id];
    if (!f) return null;
    const parent = f.parentId && folders[f.parentId];
    return parent ? `${parent.name} / ${f.name}` : f.name;
  };

  // Folder paths of every post, with the changes still waiting for the extension applied on top.
  function view() {
    const index = readIndex();
    const tweets = Object.values(index.tweets).map((t) => ({
      ...t,
      folders: t.folderIds.map((id) => folderPath(index.folders, id)).filter(Boolean),
    }));
    const byId = new Map(tweets.map((t) => [t.id, t]));
    const pending = pendingOps();
    for (const op of pending) {
      const t = byId.get(op.tweetId);
      if (!t || op.op !== 'file') continue;
      t.folders = op.mode === 'add' ? [...new Set([...t.folders, ...op.folders])] : [...op.folders];
      t.pending = true;
    }
    return { index, tweets, pending: pending.length };
  }

  function listFolders() {
    const { index, tweets } = view();
    const counts = new Map();
    for (const t of tweets) for (const p of t.folders) counts.set(p, (counts.get(p) ?? 0) + 1);
    const known = Object.keys(index.folders).map((id) => ({
      path: folderPath(index.folders, id),
      mine: !index.folders[id].auto,
    }));
    for (const op of pendingOps()) if (op.op === 'folders') for (const p of op.paths) if (!known.some((k) => k.path.toLowerCase() === p.toLowerCase())) known.push({ path: p, mine: true, pending: true });
    for (const p of counts.keys()) if (!known.some((k) => k.path === p)) known.push({ path: p, mine: false, pending: true });
    return { folders: known.map((f) => ({ ...f, posts: counts.get(f.path) ?? 0 })).sort((a, b) => a.path.localeCompare(b.path)) };
  }

  function summary(t, textLength) {
    return {
      id: t.id,
      author: `@${t.author?.handle ?? '?'}`,
      date: t.date,
      text: t.text && t.text.length > textLength ? `${t.text.slice(0, textLength)}…` : t.text,
      links: (t.links ?? []).map((l) => l.url),
      images: (t.images ?? []).length,
      folders: t.folders,
      ...(t.pending ? { pending: true } : {}),
    };
  }

  function listPosts({ folder, unsorted, query, limit = 50, offset = 0, textLength = 280 } = {}) {
    const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const wanted = folder && folder.toLowerCase();
    const posts = view().tweets
      .filter((t) => !unsorted || t.folders.length === 0)
      .filter((t) => !wanted || t.folders.some((p) => p.toLowerCase() === wanted || p.toLowerCase().startsWith(`${wanted} /`)))
      .filter((t) => {
        if (!words.length) return true;
        const hay = `${t.text} @${t.author?.handle} ${t.author?.name} ${(t.links ?? []).map((l) => l.url).join(' ')}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
    const size = Math.min(Math.max(1, limit), 200);
    return { total: posts.length, offset, posts: posts.slice(offset, offset + size).map((t) => summary(t, textLength)) };
  }

  function getPost({ id }) {
    const t = view().tweets.find((x) => x.id === id);
    if (!t) throw new Error(`No post ${id}.`);
    return { ...summary(t, Infinity), url: t.url, name: t.author?.name, links: t.links, imageUrls: t.images, video: Boolean(t.video) };
  }

  // One file per change, written under a temporary name then renamed, so the extension
  // never reads half a file.
  function fileItems({ items }) {
    const { tweets } = view();
    const ids = new Set(tweets.map((t) => t.id));
    const problems = items.filter((i) => !ids.has(i.tweetId)).map((i) => `No post ${i.tweetId}.`);
    if (problems.length) throw new Error(`Nothing was queued. ${problems.join(' ')}`);
    fs.mkdirSync(opsDir, { recursive: true });
    for (const item of items) {
      const folders = (item.folders ?? []).map((p) => String(p).split('/').map((s) => s.trim()).filter(Boolean).slice(0, 2).join(' / ')).filter(Boolean);
      const op = { op: 'file', tweetId: item.tweetId, folders, mode: item.mode === 'add' ? 'add' : 'replace', at: new Date().toISOString() };
      const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      fs.writeFileSync(path.join(opsDir, `${name}.tmp`), JSON.stringify(op));
      fs.renameSync(path.join(opsDir, `${name}.tmp`), path.join(opsDir, `${name}.json`));
    }
    return { queued: items.length, note: 'NetsuNest applies these at its next sync, within a minute while Chrome is open.' };
  }

  // Pictures of posts, for an agent that needs to see them to file them: the files saved in
  // media/ when there are some, otherwise downloaded small from X. A video gives its thumbnail.
  async function getMedia({ ids, perPost = 4 }) {
    const { index } = view();
    const images = [];
    const posts = [];
    for (const id of ids) {
      const t = index.tweets[id];
      if (!t) throw new Error(`No post ${id}.`);
      const local = (t.mediaFiles ?? []).map((name) => path.join(root, 'media', name)).filter((p) => fs.existsSync(p));
      const remote = [...(t.images ?? []).map((u) => u.replace('name=orig', 'name=small')), ...(t.video?.poster ? [t.video.poster] : [])];
      const picked = [];
      if (local.length) for (const p of local.slice(0, perPost)) picked.push({ path: p, kind: p.endsWith('-video.jpg') ? 'video thumbnail' : 'image' });
      else {
        for (const url of remote.slice(0, perPost)) {
          if (!url.startsWith("https://pbs.twimg.com/")) continue;
          const response = await fetch(url);
          if (!response.ok) continue;
          const data = Buffer.from(await response.arrayBuffer()).toString('base64');
          picked.push({ data, mimeType: response.headers.get('content-type') || 'image/jpeg', kind: url === t.video?.poster ? 'video thumbnail' : 'image' });
        }
      }
      posts.push({ id, pictures: picked.map((p) => p.kind), hasVideo: Boolean(t.video) });
      images.push(...picked.map(({ kind, ...image }) => image));
    }
    return { posts, __images: images };
  }

  // Folders of the user's own (not suggestions). Queued like the filing, applied first.
  function createFolders({ paths }) {
    const clean = paths.map((p) => String(p).split('/').map((s) => s.trim()).filter(Boolean).slice(0, 2).join(' / ')).filter(Boolean);
    if (!clean.length) throw new Error('No folder name given.');
    fs.mkdirSync(opsDir, { recursive: true });
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(path.join(opsDir, `${name}.tmp`), JSON.stringify({ op: 'folders', paths: clean, at: new Date().toISOString() }));
    fs.renameSync(path.join(opsDir, `${name}.tmp`), path.join(opsDir, `${name}.json`));
    return { queued: clean };
  }

  function status() {
    const { index, tweets, pending } = view();
    return { lastSync: index.exportedAt, posts: tweets.length, unsorted: tweets.filter((t) => t.folders.length === 0).length, pendingChanges: pending };
  }

  return { listFolders, listPosts, getPost, getMedia, fileItems, createFolders, status };
}

module.exports = { createLibrary, OPS_DIR };
