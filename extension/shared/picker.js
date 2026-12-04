// Folder picker shown next to X's bookmark button, and reused by the library page.
// Plain script (no modules) because content scripts cannot import ES modules.
(() => {
  // Colours come from the user's theme (shared/themes.js), in X's own light or dark mode.
  const STYLE = `
    :host { all: initial; }
    .panel {
      position: fixed; z-index: 2147483647; width: 288px; max-height: min(420px, calc(100vh - 16px));
      display: flex; flex-direction: column; box-sizing: border-box;
      background: var(--panel); color: var(--fg); border: 1px solid var(--line); border-radius: 14px;
      box-shadow: var(--shadow); font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif;
      animation: in .14s ease-out;
    }
    @keyframes in { from { opacity: 0; transform: translateY(-4px); } }
    @media (prefers-reduced-motion: reduce) { .panel { animation: none; } * { transition: none !important; } }
    .head { display: flex; align-items: center; gap: 8px; padding: 10px 8px 8px 14px; }
    .title { font-weight: 700; flex: 1; }
    .close {
      all: unset; box-sizing: border-box; cursor: pointer; width: 28px; height: 28px; display: grid; place-items: center;
      color: var(--muted); border-radius: 8px; transition: background-color .12s, color .12s;
    }
    .close:hover { background: var(--hover); color: var(--fg); }
    .close:active { background: var(--press); }
    .close svg { display: block; }
    input[type=search] {
      margin: 0 14px 8px; height: 36px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line);
      background: transparent; color: var(--fg); font: inherit; outline: 2px solid transparent; transition: border-color .12s;
    }
    input[type=search]::placeholder { color: var(--muted); }
    input[type=search]:focus-visible { border-color: var(--focus); outline: 2px solid color-mix(in srgb, var(--focus) 35%, transparent); outline-offset: 0; }
    input[type=search]::-webkit-search-cancel-button {
      -webkit-appearance: none; appearance: none; width: 14px; height: 14px; cursor: pointer; background: var(--muted);
      -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 4l8 8M12 4l-8 8' stroke='black' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E") center / 14px no-repeat;
    }
    button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
    .list { overflow-y: auto; overscroll-behavior: contain; padding: 0 6px 6px; scrollbar-width: thin; scrollbar-color: var(--scroll) transparent; }
    .group { color: var(--muted); font-size: 12px; font-weight: 600; padding: 10px 8px 4px; }
    label.row { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 8px; cursor: pointer; transition: background-color .12s; }
    label.row:hover { background: var(--hover); }
    label.row:active { background: var(--press); }
    label.row.child { padding-left: 30px; }
    label.row:has(input:focus-visible) { outline: 2px solid var(--focus); outline-offset: -2px; }
    label.row input {
      appearance: none; -webkit-appearance: none; flex: none; width: 18px; height: 18px; margin: 0; cursor: pointer;
      border: 1.5px solid var(--muted); border-radius: 5px; background: transparent center / 14px no-repeat; outline: none;
      transition: background-color .12s, border-color .12s;
    }
    label.row:hover input:not(:checked) { border-color: var(--fg); }
    label.row input:checked { background-color: var(--accent); background-image: var(--check); border-color: var(--accent); }
    label.row:has(input:checked) .name { font-weight: 600; }
    @media (forced-colors: active) { label.row input { appearance: auto; -webkit-appearance: auto; } }
    .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .create {
      all: unset; box-sizing: border-box; width: 100%; display: block; cursor: pointer; padding: 8px; border-radius: 8px;
      color: var(--accent-strong); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; transition: background-color .12s;
    }
    .create:hover { background: var(--hover); }
    .create:active { background: var(--press); }
    .foot { border-top: 1px solid var(--line); padding: 8px 14px 10px; color: var(--muted); font-size: 12px; }
    .empty { color: var(--muted); padding: 8px; }
    .error { color: var(--danger); padding: 0 14px; font-size: 12px; }
    .error:not(:empty) { padding: 4px 14px; }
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

  // returnFocus: the keyboard closed it (Escape, close button), so focus goes back to the anchor.
  function close(returnFocus = false) {
    if (!current) return;
    const { anchorEl } = current;
    current.cleanup();
    current = null;
    if (returnFocus && anchorEl?.isConnected) anchorEl.focus({ preventScroll: true });
  }

  // Palette as custom properties on the panel, plus the check mark drawn in the colour that sits on the accent.
  function paint(panel, themeName, dark) {
    const palette = globalThis.NestThemes.apply(panel, globalThis.NestThemes.forMode(themeName ?? globalThis.NestThemes.DEFAULT, dark));
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path d='M3.5 8.5l3 3 6-7' fill='none' stroke='${palette["on-accent"]}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
    panel.style.setProperty("--check", `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  }

  // options: { tweetId, anchor: DOMRect, dark: boolean, title?: string, onChange?: () => void }
  async function open(options) {
    close();
    const { settings } = await chrome.storage.local.get("settings");
    close(); // another open() may have finished while storage was read
    const host = el("div", { "data-netsunest": "picker" });
    const shadow = host.attachShadow({ mode: "open" });
    shadow.append(el("style", { textContent: STYLE }));
    const panel = el("div", { class: "panel", role: "dialog", "aria-label": t("picker.dialog") });
    paint(panel, settings?.theme, options.dark);
    shadow.append(panel);
    document.documentElement.append(host);

    const search = el("input", { type: "search", placeholder: t("picker.search"), "aria-label": t("picker.searchLabel") });
    const list = el("div", { class: "list" });
    const error = el("div", { class: "error", role: "alert" });
    panel.append(
      el("div", { class: "head" }, [
        el("span", { class: "title", textContent: options.title ?? t("picker.title") }),
        closeButton(),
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
        const label = t("picker.create", { name: search.value.trim() });
        list.append(el("button", { class: "create", type: "button", textContent: label, title: label, onclick: createFromSearch }));
      }
      // The list changed height: keep the whole panel on screen.
      place(panel, options.anchorEl?.getBoundingClientRect() ?? options.anchor);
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

    const onKey = (e) => e.key === "Escape" && close(true);
    const onPointer = (e) => !e.composedPath().includes(host) && close();
    const onScroll = () => place(panel, options.anchorEl?.getBoundingClientRect() ?? options.anchor);
    document.addEventListener("keydown", onKey, true);
    setTimeout(() => document.addEventListener("pointerdown", onPointer, true), 0);
    window.addEventListener("scroll", onScroll, { passive: true });

    current = {
      host,
      anchorEl: options.anchorEl,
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

  function closeButton() {
    const button = el("button", { class: "close", type: "button", "aria-label": t("picker.close"), title: t("picker.close"), onclick: () => close(true) });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M4 4l8 8M12 4l-8 8");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.6");
    path.setAttribute("stroke-linecap", "round");
    svg.append(path);
    button.append(svg);
    return button;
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
