// Folder picker shown next to X's bookmark button, and reused by the library page.
// Plain script (no modules) because content scripts cannot import ES modules.
(() => {
  const STYLE = `
    :host { all: initial; }
    .panel {
      --bg: #ffffff; --fg: #0f1419; --muted: #536471; --line: #eff3f4; --hover: #f7f9f9;
      --accent: #c9822b; --accent-fg: #ffffff; --focus: #c9822b;
      position: fixed; z-index: 2147483647; width: 288px; max-height: min(420px, 80vh);
      display: flex; flex-direction: column; box-sizing: border-box;
      background: var(--bg); color: var(--fg); border: 1px solid var(--line); border-radius: 14px;
      box-shadow: 0 8px 28px rgba(0,0,0,.22); font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
      animation: in .14s ease-out;
    }
    .panel.dark { --bg: #16181c; --fg: #e7e9ea; --muted: #8b98a5; --line: #2f3336; --hover: #1d1f23; }
    @keyframes in { from { opacity: 0; transform: translateY(-4px); } }
    @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
    .head { display: flex; align-items: center; gap: 8px; padding: 12px 14px 8px; }
    .title { font-weight: 700; flex: 1; }
    .close { all: unset; cursor: pointer; color: var(--muted); padding: 2px 6px; border-radius: 6px; font-size: 18px; line-height: 1; }
    .close:hover { background: var(--hover); color: var(--fg); }
    input[type=search] {
      margin: 0 14px 8px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line);
      background: transparent; color: var(--fg); font: inherit; outline: none;
    }
    input[type=search]:focus-visible, button:focus-visible, label:focus-within { outline: 2px solid var(--focus); outline-offset: 1px; }
    .list { overflow-y: auto; padding: 0 6px 6px; }
    .group { color: var(--muted); font-size: 12px; font-weight: 600; padding: 8px 8px 4px; }
    label.row { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 8px; cursor: pointer; }
    label.row:hover { background: var(--hover); }
    label.row.child { padding-left: 30px; }
    label.row input { accent-color: var(--accent); width: 16px; height: 16px; margin: 0; }
    .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .create { all: unset; box-sizing: border-box; width: 100%; display: block; cursor: pointer; padding: 8px; border-radius: 8px; color: var(--accent); font-weight: 600; }
    .create:hover { background: var(--hover); }
    .foot { border-top: 1px solid var(--line); padding: 8px 14px 10px; color: var(--muted); font-size: 12px; }
    .empty { color: var(--muted); padding: 8px; }
    .error { color: #e0245e; padding: 4px 14px; font-size: 12px; }
  `;

  const t = (key, vars) => globalThis.NestI18n.t(key, vars);

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") node.className = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    }
    for (const child of [].concat(children)) if (child != null) node.append(child);
    return node;
  }

  async function send(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error ?? t("picker.noReply"));
    return response.result;
  }

  function sortedFolders(folders) {
    const byName = (a, b) => a.name.localeCompare(b.name, globalThis.NestI18n.lang, { sensitivity: "base" });
    const all = Object.values(folders);
    const out = [];
    for (const top of all.filter((f) => !f.parentId).sort(byName)) {
      out.push({ folder: top, depth: 0 });
      for (const child of all.filter((f) => f.parentId === top.id).sort(byName)) out.push({ folder: child, depth: 1 });
    }
    return out;
  }

  function fullName(folders, folder) {
    const parent = folder.parentId && folders[folder.parentId];
    return parent ? `${parent.name} / ${folder.name}` : folder.name;
  }

  let current = null;

  function close() {
    if (!current) return;
    current.cleanup();
    current = null;
  }

  // options: { tweetId, anchor: DOMRect, dark: boolean, title?: string, onChange?: () => void }
  async function open(options) {
    close();
    const host = el("div", { "data-netsunest": "picker" });
    const shadow = host.attachShadow({ mode: "open" });
    shadow.append(el("style", { textContent: STYLE }));
    const panel = el("div", { class: `panel${options.dark ? " dark" : ""}`, role: "dialog", "aria-label": t("picker.dialog") });
    shadow.append(panel);
    document.documentElement.append(host);

    const search = el("input", { type: "search", placeholder: t("picker.search"), "aria-label": t("picker.searchLabel") });
    const list = el("div", { class: "list" });
    const error = el("div", { class: "error", role: "alert" });
    panel.append(
      el("div", { class: "head" }, [
        el("span", { class: "title", textContent: options.title ?? t("picker.title") }),
        el("button", { class: "close", type: "button", "aria-label": t("picker.close"), textContent: "×", onclick: close }),
      ]),
      search,
      list,
      error,
      el("div", { class: "foot", textContent: t("picker.foot") }),
    );

    place(panel, options.anchor);

    let state = await chrome.storage.local.get(["folders", "tweets"]);

    async function refresh() {
      state = await chrome.storage.local.get(["folders", "tweets"]);
      render();
      options.onChange?.();
    }

    async function run(action) {
      error.textContent = "";
      try {
        await action();
        await refresh();
      } catch (e) {
        error.textContent = e.message;
      }
    }

    function selectedIds() {
      return state.tweets?.[options.tweetId]?.folderIds ?? [];
    }

    function toggle(folder, checked) {
      const folders = state.folders ?? {};
      let ids = selectedIds().filter((id) => id !== folder.id);
      // Picking one of my folders replaces the automatic suggestion.
      if (checked) ids = [...ids.filter((id) => !folders[id]?.auto || folder.auto), folder.id];
      return run(() => send({ type: "setTweetFolders", tweetId: options.tweetId, folderIds: ids }));
    }

    function render() {
      const folders = state.folders ?? {};
      const query = search.value.trim().toLowerCase();
      const selected = new Set(selectedIds());
      const matches = (f) => !query || fullName(folders, f).toLowerCase().includes(query);
      const rows = sortedFolders(folders).filter(({ folder }) => matches(folder));
      list.replaceChildren();

      const mine = rows.filter(({ folder }) => !folder.auto);
      const auto = rows.filter(({ folder }) => folder.auto);
      const row = ({ folder, depth }) =>
        el("label", { class: `row${depth ? " child" : ""}` }, [
          el("input", { type: "checkbox", checked: selected.has(folder.id), onchange: (e) => toggle(folder, e.target.checked) }),
          el("span", { class: "name", textContent: folder.name, title: fullName(folders, folder) }),
        ]);

      if (mine.length) list.append(...mine.map(row));
      if (auto.length) list.append(el("div", { class: "group", textContent: t("picker.suggestions") }), ...auto.map(row));
      if (!rows.length && !query) list.append(el("div", { class: "empty", textContent: t("picker.empty") }));

      const exact = rows.some(({ folder }) => fullName(folders, folder).toLowerCase() === query.replace(/\s*\/\s*/g, " / "));
      if (query && !exact) {
        list.append(
          el("button", { class: "create", type: "button", textContent: t("picker.create", { name: search.value.trim() }), onclick: createFromSearch }),
        );
      }
    }

    function createFromSearch() {
      const path = search.value.trim();
      if (!path) return;
      search.value = "";
      return run(() => send({ type: "createFolder", path, tweetId: options.tweetId }));
    }

    search.addEventListener("input", render);
    search.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const first = list.querySelector("label.row input");
        const onlyOne = list.querySelectorAll("label.row").length === 1;
        if (onlyOne && first && !first.checked) first.click();
        else createFromSearch();
      }
    });

    const onKey = (e) => e.key === "Escape" && close();
    const onPointer = (e) => !e.composedPath().includes(host) && close();
    const onScroll = () => place(panel, options.anchorEl?.getBoundingClientRect() ?? options.anchor);
    document.addEventListener("keydown", onKey, true);
    setTimeout(() => document.addEventListener("pointerdown", onPointer, true), 0);
    window.addEventListener("scroll", onScroll, { passive: true });

    current = {
      host,
      cleanup() {
        document.removeEventListener("keydown", onKey, true);
        document.removeEventListener("pointerdown", onPointer, true);
        window.removeEventListener("scroll", onScroll);
        host.remove();
      },
    };

    render();
    search.focus({ preventScroll: true });
  }

  function place(panel, anchor) {
    const width = 288;
    const margin = 8;
    const left = Math.min(Math.max(margin, anchor.right - width), window.innerWidth - width - margin);
    const below = anchor.bottom + margin;
    const height = panel.offsetHeight || 320;
    const top = below + height > window.innerHeight - margin ? Math.max(margin, anchor.top - height - margin) : below;
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  globalThis.NestPicker = { open, close, send, isOpen: () => Boolean(current) };
})();
