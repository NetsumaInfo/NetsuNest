<p align="center"><img src="extension/icons/icon.svg" width="96" alt=""></p>

# NetsuNest

A Chrome extension for X (Twitter): when you bookmark a post, NetsuNest also files it into folders you make yourself and keeps a copy on your own disk, as one Markdown file per post plus an `index.json`.

X's bookmarks are one long list you cannot search well or take with you. NetsuNest keeps X's bookmark working as before and adds your own folders, a library you can search, and files you own. An AI agent can sort them for you through an MCP server.

![The NetsuNest library in the Netsu theme](docs/images/library.png)

> [!NOTE]
> Version 0.2. It is not on the Chrome Web Store: you load it unpacked. It reads X's page, so a change in X's markup can break it until the selectors in `extension/content/extract.js` are updated. The screenshots show the French interface; English is built in.

## Install

1. Download `NetsuNest-<version>.zip` from the [latest release](https://github.com/NetsumaInfo/NetsuNest/releases/latest) and unzip it, or clone this repository.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the unzipped `NetsuNest-<version>` folder (or `extension` in a clone).
3. Open a post on x.com and press its bookmark button.

No build step and no dependencies for the extension itself.

## What it does

### On X

Pressing the bookmark button saves the bookmark on X as usual. NetsuNest also stores the post (author, date, text, real links instead of `t.co`, images, video thumbnail) and opens a small menu next to the button. Tick one or more folders, search them, or type a name to create one: `Dev / AI` creates a sub-folder. One level of sub-folder is the limit. A post you do not file goes to **To sort**.

![The folder menu next to X's bookmark button](docs/images/picker.png)

### The library

All posts, **To sort**, your folders as a tree, and the suggested folders. Posts look like they do on X: avatar, text with clickable links, a chip for each GitHub repository, images, a video player, the quoted post, and X Articles as a card. Sort by newest bookmark, oldest bookmark, or post date.

![The folder menu in the library](docs/images/folder-menu.png)

- Parent folders and the sidebar sections fold away; NetsuNest remembers which.
- Each folder has a menu (the ⋯ button or a right-click): new sub-folder, rename, move into another folder, delete. On a suggestion: keep this folder.
- Drag a post onto a folder to file it. A toast offers **Undo**, and so does Ctrl+Z.
- Removing a post here never removes the bookmark on X, and removing a bookmark on X never removes anything here.

### The toolbar popup

Counts, **Open the library**, **Fetch my X bookmarks**, and quick settings.

<p align="center"><img src="docs/images/popup.png" width="340" alt="The toolbar popup"></p>

### Fetch my X bookmarks

Brings in the bookmarks you made without the extension, in the X app on a phone too. NetsuNest opens your X bookmarks in a small window, scrolls, saves what is missing, and closes the window. X lists bookmarks newest first, so a fetch stops once it meets 30 posts in a row it already has; **Check all again** in the settings reads the whole list. You must be signed in to X in Chrome; if you are not, it says so at once. **Automatic fetch** runs it by itself, every 30 minutes up to every 24 hours.

### Videos, long posts, quotes and articles

X's page only exposes a video as a stream, so NetsuNest asks [FxTwitter](https://github.com/FxEmbed/FxEmbed)'s open API (`api.fxtwitter.com`) for the video file, its thumbnail, the full text of long posts, the quoted post and X Articles.

### Folder on disk

In the settings, choose a folder. NetsuNest writes there and keeps it in step. A large first copy runs in short steps, and the status pill shows its progress (`Copying… 12/76`).

```
<your folder>/
  index.json                              every folder and post, read by the MCP server
  To sort/2026-11-28-chef-1867….md
  Blender/2026-12-04-blendernid-2128….md
  Video/Editing & motion design/….md
  Suggestions/…                           folders made by auto-sort or by an agent
  media/1867…-1.jpg, 1867…-video.jpg, 1867…-video.mp4
```

Each `.md` has front matter (`id`, `url`, `author`, `account`, `date`, `saved`, `folders`), the text, the links, and the pictures by relative path, so the folder opens as is in Obsidian. A post in two folders has a file in each. Moving, renaming or removing a folder or a post moves or deletes its files. Without a folder, posts live only in Chrome's storage.

## Settings

![Settings](docs/images/settings.png)

| Setting | Choices |
|---|---|
| Automatic fetch | Off, every 30 min, 1 h, 3 h, 6 h, 12 h or 24 h |
| Older bookmarks | **Check all again**: reads your whole X bookmark list |
| Auto-sort | Off by default. Files new posts by matching words and link domains against eight built-in topics, whose names are in French for now (Dev, IA, Design, Vidéo & montage, Jeux, Anime & manga, Musique, Actu). It runs on your computer, without a model, and only writes to **Suggestions** |
| What to keep from each post | Link; Text; Images (the default: text, images and video thumbnails); Videos (everything, video files included) |
| Theme | Netsu (dark navy, the default), Netsu light, Cream, Brown, Black, or same as the system |
| Language | English or French, or the same as Chrome. The `To sort` and `Suggestions` folders on disk follow it |
| Backup | Export everything as JSON, or import such a file |

> [!WARNING]
> Uninstalling the extension erases the copy kept in Chrome. The folder on disk is never touched. Export first if you have not chosen a folder.

## Let an AI agent sort your posts

`mcp/` is an MCP server over stdio, built on [NetsuGate](https://github.com/NetsumaInfo/NetsuGate) code mode: the agent writes a short script that calls the tools, instead of calling them one by one. It needs Node.js 22 or later.

```bash
cd mcp
npm install
node server.js "<your NetsuNest folder>"
```

In an MCP client's config:

```json
{ "mcpServers": { "netsunest": { "command": "node", "args": ["<repo>/mcp/server.js", "<your NetsuNest folder>"] } } }
```

| Tool | What it does |
|---|---|
| `status` | Posts saved, unsorted, last sync, changes waiting |
| `list_folders` | Every folder path, yours or suggested, with its count |
| `list_posts` | Posts filtered by folder, unsorted, or words; pages of up to 200 |
| `get_post` | One post in full |
| `get_media` | The images and video thumbnail of up to 8 posts, so the agent can look at them |
| `create_folders` | Creates folders of your own, when you asked for them |
| `file_posts` | Files many posts in one call, all or none |

A script the agent might run:

```js
const posts = await nr.list_posts({ unsorted: true, limit: 50 });
nr.show(await nr.get_media({ ids: posts.posts.slice(0, 4).map((p) => p.id) }));
await nr.file_posts({ items: [
  { tweetId: "2128922991576986012", folders: ["IA / Skills & prompts"] },
  { tweetId: "2128888160260444404", folders: ["Blender", "Articles"] },
] });
```

Then ask it, for example: *"File my unsorted bookmarks. Blender posts go in Blender; anything with a GitHub link in Dev / Tools."*

The server reads `index.json` and never edits your files. A change is written as a small file in `.netsunest-agent/ops/`, and the extension applies it at its next sync, within a minute while Chrome is open. An agent files into your existing folders; a folder it invents becomes a suggestion, unless you asked it to create that folder.

## Privacy

The extension talks to x.com, to X's media servers (`pbs.twimg.com`, `video.twimg.com`), and to FxTwitter's API (`api.fxtwitter.com`), which receives the id of each saved post. Nothing else. Your library stays in Chrome's storage and in the folder you choose.

## Development

| Task | Command |
|---|---|
| End-to-end test: loads the extension in Chrome against a copy of X's markup (`test/fixture-x.html`) | `node test/e2e.mjs <path to playwright-core> [screenshot folder]` |
| README screenshots | `node test/readme-shots.mjs <path to playwright-core>` |
| MCP server tests | `cd mcp && node --test test/server.test.js` |

Agent instructions are in [`AGENTS.md`](AGENTS.md); the look and the wording in [`DESIGN.md`](DESIGN.md).

## License

[MIT](LICENSE)
