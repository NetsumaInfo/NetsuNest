<p align="center"><img src="extension/icons/icon.svg" width="96" alt=""></p>

# NetsuNest

A Chrome extension for X (Twitter): when you bookmark a post, NetsuNest also files it into folders you make yourself and keeps a copy on your own disk, as one Markdown file per post plus an `index.json`.

X's bookmarks are one long list you cannot search well or take with you. NetsuNest keeps X's bookmark working as before and adds your own folders, a library you can search, and files you own. An AI agent can sort them for you through an MCP server.

![The NetsuNest library in the Netsu theme](docs/images/library.png)

> [!NOTE]
> Version 0.1. It is not on the Chrome Web Store: you load it unpacked. It reads X's page, so a change in X's markup can break it until the selectors in `extension/content/extract.js` are updated.

## Install

1. Download or clone this repository.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the `extension` folder.
3. Open a post on x.com and press its bookmark button.

No build step and no dependencies for the extension itself.

## What it does

**On X.** Pressing the bookmark button saves the bookmark on X as usual. NetsuNest also stores the post (author, date, text, real links instead of `t.co`, images, video thumbnail) and opens a small menu next to the button. Tick one or more folders, or type a name to create one. `Dev / AI` creates a sub-folder; one level of nesting is the limit. A post you do not file goes to **To sort**.

![The folder menu next to X's bookmark button](docs/images/picker.png)

**The toolbar popup.** Click the icon: counts, **Open the library**, **Fetch my X bookmarks**, and quick settings (theme, language, what to keep, bookmark sync, auto-sort).

**The library.** It has all posts, **To sort**, your folders and the suggested ones, with search, filing, rename, delete, and a link back to X. Removing a post here never removes the bookmark on X, and removing a bookmark on X never removes anything here.

**Fetch my X bookmarks.** Fetches every bookmark, those made in the X app on a phone too. NetsuNest opens your X bookmarks (X now serves them at `/i/history`) in a small window, scrolls to the end of the list, saves what is missing, and closes the window. Chrome does not draw hidden tabs, so the window has to be visible while it runs. You must be signed in to X in Chrome; if you are not, it says so at once. **X bookmarks sync** in the settings runs it by itself, every 30 minutes up to every 24 hours.

**Videos.** X's page only exposes a video as a stream, so NetsuNest asks [FxTwitter](https://github.com/FxEmbed/FxEmbed)'s open API (`api.fxtwitter.com`) for the post's video file, its thumbnail and the full text of long posts. Videos then play in the library.

**Folder on disk.** In Settings, choose a folder. NetsuNest writes there and keeps it in step:

```
<your folder>/
  index.json                         every folder and post, read by the MCP server
  To sort/2026-11-28-chef-1867….md
  Dev/Tools/2026-12-01-devfr-1867….md
  Suggestions/Cooking/…               folders made by auto-sort or by an agent
  media/1867…-1.jpg, 1867…-video.jpg
```

Each `.md` has front matter (`id`, `url`, `author`, `account`, `date`, `saved`, `folders`), the text, the links, and the pictures by relative path, so the folder opens as is in Obsidian. A post in two folders has a file in each. Moving or removing a post deletes its old file. Without a folder, posts live only in Chrome's storage.

## Settings

![Settings](docs/images/settings.png)

- **Theme**: Netsu (dark navy, the default), Netsu light, Cream, Brown, Black, or same as the system.
- **Language**: English or French, or the same as Chrome. Folder names on disk (`To sort`, `Suggestions`) follow it.
- **What to keep from each post**: the link only; text and links; text, links, images and video thumbnails; or everything, video files included.
- **X bookmarks sync**: off, or every 30 min, 1 h, 3 h, 6 h, 12 h or 24 h.
- **Auto-sort**, off by default: files posts you leave unsorted by matching words and link domains against eight built-in topics, whose folder names are in French for now (Dev, IA, Design, Vidéo & montage, Jeux, Anime & manga, Musique, Actu). It runs on your computer, without a model, and only writes to **Suggestions**. **Keep this folder** moves a suggestion into your own folders.
- **Backup**: export everything as JSON, or import such a file.

> [!WARNING]
> Uninstalling the extension erases the copy kept in Chrome. The folder on disk is never touched. Export first if you have not chosen a folder.

## Let an AI agent sort your posts

`mcp/` is an MCP server over stdio, built on [NetsuGate](https://github.com/NetsumaInfo/NetsuGate) code mode: the agent writes a short script that calls the tools, instead of calling them one by one.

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
| `file_posts` | Files many posts in one call, all or none |

The server reads `index.json` and never edits your files. A change is written as a small file in `.netsunest-agent/ops/`, and the extension applies it at its next sync, within a minute while Chrome is open. An agent may use your existing folders; a folder it invents becomes a suggestion. It needs Node.js 22 or later.

## Privacy

The extension talks to x.com, to X's media servers (`pbs.twimg.com`, `video.twimg.com`), and to FxTwitter's API (`api.fxtwitter.com`), which receives the id of each saved post. Nothing else. Your library stays in Chrome's storage and in the folder you choose.

## Development

| Task | Command |
|---|---|
| End-to-end test: loads the extension in Chrome and uses a copy of X's markup (`test/fixture-x.html`) | `node test/e2e.mjs <path to playwright-core> [screenshot folder]` |
| MCP server tests | `cd mcp && node --test test/server.test.js` |

Agent instructions and the layout of the code are in [`AGENTS.md`](AGENTS.md); the look and the wording in [`DESIGN.md`](DESIGN.md).

## License

[MIT](LICENSE)
