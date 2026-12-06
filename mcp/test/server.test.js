// Starts the MCP server on a sample library and files posts through netsu_code, as an agent would.
// NETSUGATE_PATH may point to a local NetsuGate checkout; otherwise the installed package is used.
const { test } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function sample() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netsunest-mcp-'));
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({
    app: 'NetsuNest', version: 1, exportedAt: '2026-12-04T10:00:00.000Z', settings: {},
    folders: { f1: { id: 'f1', name: 'Dev', parentId: null }, f2: { id: 'f2', name: 'Outils', parentId: 'f1' }, f3: { id: 'f3', name: 'Cuisine', parentId: null } },
    tweets: {
      1: { id: '1', url: 'u1', author: { handle: 'devfr' }, text: 'framework TypeScript', links: [], folderIds: ['f2'], savedAt: '1' },
      2: { id: '2', url: 'u2', author: { handle: 'chef' }, text: 'recette de crêpes', links: [], folderIds: [], savedAt: '2' },
      3: { id: '3', url: 'u3', author: { handle: 'ainews' }, text: 'nouveau modèle de langage', links: [], folderIds: [], savedAt: '3' },
    },
  }));
  return dir;
}

function client(dir) {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js'), dir], { env: process.env });
  child.stdout.setEncoding('utf8');
  let buffer = '';
  const waiting = new Map();
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      waiting.get(message.id)?.(message);
    }
  });
  let next = 1;
  const request = (method, params) => new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  return { request, close: () => { child.stdin.end(); setTimeout(() => child.kill(), 3000).unref(); } };
}

const code = async (c, script) => {
  const reply = await c.request('tools/call', { name: 'netsu_code', arguments: { code: script } });
  return reply.result.content.map((p) => p.text).join('\n');
};

test('an agent sorts unsorted posts in one script', async () => {
  const dir = sample();
  const c = client(dir);
  await c.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  const out = await code(c, `
    const before = await nr.status({});
    const { posts } = await nr.list_posts({ unsorted: true });
    await nr.file_posts({ items: [
      { tweetId: '2', folders: ['Cuisine'] },
      { tweetId: '3', folders: ['IA'] },
    ] });
    const after = await nr.list_posts({});
    return { before, unsorted: posts.map((p) => p.id), after: after.posts.map((p) => [p.id, p.folders, !!p.pending]) };
  `);
  console.log(out);
  assert.match(out, /"unsorted":\s*\[\s*"3",\s*"2"\s*\]|"3".*"2"/s);
  const ops = fs.readdirSync(path.join(dir, '.netsunest-agent', 'ops'));
  assert.strictEqual(ops.filter((n) => n.endsWith('.json')).length, 2);
  assert.strictEqual(ops.filter((n) => n.endsWith('.tmp')).length, 0);
  const op = JSON.parse(fs.readFileSync(path.join(dir, '.netsunest-agent', 'ops', ops.sort()[0]), 'utf8'));
  assert.deepStrictEqual([op.op, op.tweetId, op.folders, op.mode], ['file', '2', ['Cuisine'], 'replace']);
  c.close();
});

test('an unknown post queues nothing', async () => {
  const dir = sample();
  const c = client(dir);
  await c.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  const out = await code(c, `
    try { await nr.file_posts({ items: [{ tweetId: '2', folders: ['A'] }, { tweetId: '999', folders: ['B'] }] }); return 'queued'; }
    catch (e) { return 'refused: ' + e.message; }
  `);
  console.log(out);
  assert.match(out, /refused: .*No post 999/);
  assert.ok(!fs.existsSync(path.join(dir, '.netsunest-agent', 'ops')) || fs.readdirSync(path.join(dir, '.netsunest-agent', 'ops')).length === 0);
  c.close();
});

test('an agent sees the pictures and the video thumbnail of a post', async () => {
  const dir = sample();
  fs.mkdirSync(path.join(dir, 'media'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  fs.writeFileSync(path.join(dir, 'media', '3-1.png'), png);
  fs.writeFileSync(path.join(dir, 'media', '3-video.jpg'), png);
  const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
  Object.assign(index.tweets['3'], { mediaFiles: ['3-1.png', '3-video.jpg'], video: { poster: 'x' } });
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));
  const c = client(dir);
  await c.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  const reply = await c.request('tools/call', { name: 'netsu_code', arguments: { code: `const m = await nr.get_media({ ids: ['3'] }); nr.show(m); return m.posts;` } });
  const kinds = reply.result.content.map((p) => p.type);
  console.log(kinds, reply.result.content.find((p) => p.type === 'text').text);
  assert.strictEqual(kinds.filter((k) => k === 'image').length, 2);
  c.close();
});

test('an agent creates folders of the user and files into them', async () => {
  const dir = sample();
  const c = client(dir);
  await c.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  const out = await code(c, `
    await nr.create_folders({ paths: ['Blender', 'Jeux vidéo / Inspiration'] });
    await nr.file_posts({ items: [{ tweetId: '2', folders: ['Jeux vidéo / Inspiration'] }] });
    return (await nr.list_folders({})).folders.filter((f) => f.pending);
  `);
  console.log(out);
  assert.match(out, /Blender[^}]*"mine":s*true/);
  const ops = fs.readdirSync(path.join(dir, '.netsunest-agent', 'ops')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(dir, '.netsunest-agent', 'ops', n), 'utf8')).op);
  assert.deepStrictEqual(ops, ['folders', 'file']);
  c.close();
});
