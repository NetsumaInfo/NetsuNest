#!/usr/bin/env node
// NetsuNest MCP server over stdio, in NetsuGate code mode: the agent writes short scripts that
// call these tools, and reads only their result.
// Usage: node server.js <NetsuNest folder on disk>   (or NETSUNEST_DIR=<folder>)

const readline = require('readline');
const { createLibrary } = require('./library');
const { createCodeMode } = require(process.env.NETSUGATE_PATH || 'netsugate');

const root = process.argv[2] || process.env.NETSUNEST_DIR;
if (!root) {
  process.stderr.write('Give the NetsuNest folder: node server.js <folder>\n');
  process.exit(2);
}
const library = createLibrary(root);

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const TOOLS = {
  status: {
    description: 'How many posts are saved, how many are unsorted, when NetsuNest last synced, and how many changes wait for it.',
    inputSchema: obj({}),
    readOnly: true,
    run: () => library.status(),
  },
  list_folders: {
    description: 'Every folder as a path ("Parent / Child"), whether it is the user\'s own (mine) or a suggestion, and its number of posts.',
    inputSchema: obj({}),
    readOnly: true,
    run: () => library.listFolders(),
  },
  list_posts: {
    description: 'Saved posts, newest first: id, author, date, text, links, folders. Filter by folder path, unsorted only, or words. Pages of up to 200.',
    inputSchema: obj({
      folder: { type: 'string', description: 'A folder path; includes its sub-folders.' },
      unsorted: { type: 'boolean', description: 'Only posts in no folder.' },
      query: { type: 'string', description: 'Words that must all appear.' },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      offset: { type: 'integer', minimum: 0 },
      textLength: { type: 'integer', minimum: 20, description: 'Cut each text to this length (default 280).' },
    }),
    readOnly: true,
    run: (args) => library.listPosts(args),
  },
  get_post: {
    description: 'One post in full, with its link labels and image addresses.',
    inputSchema: obj({ id: { type: 'string' } }, ['id']),
    readOnly: true,
    run: (args) => library.getPost(args),
  },
  get_media: {
    description: 'The pictures of some posts, so you can look at them before filing: their images, and the thumbnail of a video. Then pass the result to nr.show(). Up to 8 pictures per script.',
    inputSchema: obj({
      ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8 },
      perPost: { type: 'integer', minimum: 1, maximum: 4, description: 'Pictures per post (default 4).' },
    }, ['ids']),
    readOnly: true,
    run: (args) => library.getMedia(args),
  },
  create_folders: {
    description: 'Creates folders of the user\'s own (not suggestions), as paths "Parent / Child" (one level of sub-folder). Only when the user asked for them. Filing into them in the same script works.',
    inputSchema: obj({ paths: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 100 } }, ['paths']),
    run: (args) => library.createFolders(args),
  },
  file_posts: {
    description: 'Files several posts at once, all or none. Each item: tweetId, folders (paths, one level of sub-folder at most), mode "replace" (default) or "add". An existing folder of the user is used as is; a new path becomes a suggestion the user can keep.',
    inputSchema: obj({
      items: {
        type: 'array',
        minItems: 1,
        maxItems: 500,
        items: obj({
          tweetId: { type: 'string' },
          folders: { type: 'array', items: { type: 'string' } },
          mode: { type: 'string', enum: ['replace', 'add'] },
        }, ['tweetId', 'folders']),
      },
    }, ['items']),
    run: (args) => library.fileItems(args),
  },
};

const GUIDE = [
  'NetsuNest keeps the posts its user bookmarked on X, filed in folders.',
  'To sort: read list_folders, then list_posts({ unsorted: true }), then file_posts with every decision in one call.',
  'When the text is not enough (a post that is only a picture or a video), look at it: nr.show(await nr.get_media({ ids })).',
  'Prefer the user\'s own folders (mine: true). Invent a folder only when none fits: it becomes a suggestion.',
  'Changes reach the extension at its next sync; until then they show as pending.',
].join('\n');

const definitions = Object.entries(TOOLS).map(([name, t]) => ({
  name,
  description: t.description,
  inputSchema: t.inputSchema,
  annotations: { readOnlyHint: Boolean(t.readOnly) },
}));

const mode = createCodeMode({
  app: 'NetsuNest',
  listTools: () => definitions,
  guide: () => GUIDE,
  callTool: async (name, args) => {
    const tool = TOOLS[name];
    if (!tool) return { ok: false, error: `unknown tool ${name}` };
    try {
      return await tool.run(args ?? {});
    } catch (error) {
      // Every tool checks before it writes, so a failure changed nothing.
      return { ok: false, error: error.message };
    }
  },
});

// ---------- MCP over stdio (newline-delimited JSON-RPC) ----------

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const running = new Map();

async function handle(message) {
  const { id, method, params } = message;
  if (method === 'notifications/cancelled') {
    mode.cancelRequest(params?.requestId);
    return;
  }
  if (id === undefined) return; // other notifications
  try {
    let result;
    if (method === 'initialize') {
      result = {
        protocolVersion: params?.protocolVersion === '2025-11-25' ? '2025-11-25' : '2025-06-18',
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: 'netsunest', version: '0.2.0' },
        instructions: mode.instructions,
      };
    } else if (method === 'tools/list') {
      result = { tools: await mode.listTools() };
    } else if (method === 'tools/call') {
      const controller = new AbortController();
      running.set(id, controller);
      try {
        result = await mode.callTool(params.name, params.arguments ?? {}, id, controller.signal);
      } finally {
        running.delete(id);
      }
    } else if (method === 'ping') {
      result = {};
    } else {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
      return;
    }
    send({ jsonrpc: '2.0', id, result });
  } catch (error) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: error.message } });
  }
}

const MAX_LINE = 4 * 1024 * 1024;
const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on('line', (line) => {
  if (!line.trim()) return;
  if (line.length > MAX_LINE) return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Message too large' } });
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  handle(message);
});
lines.on('close', () => {
  Promise.resolve(mode.close?.()).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
});
