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
      margin: 0 14px 8px; height: 36px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line-strong);
      background: transparent; color: var(--fg); font: inherit; outline: 2px solid transparent; transition: border-color .12s;
    }
    input[type=search]::placeholder { color: var(--muted); }
    input[type=search]:hover { border-color: var(--muted); }
    input[type=search]:focus-visible { border-color: var(--focus); outline: 2px solid color-mix(in srgb, var(--focus) 35%, transparent); outline-offset: 0; }
    input[type=search]::-webkit-search-cancel-button {
      -webkit-appearance: none; appearance: none; width: 14px; height: 14px; cursor: pointer; background: var(--muted);
      -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 4l8 8M12 4l-8 8' stroke='black' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E") center / 14px no-repeat;
    }
    button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
    .head, input[type=search], .foot, .error { flex: none; }
    .list { min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 6px 6px; scrollbar-width: thin; scrollbar-color: var(--scroll) transparent; }
    .group { color: var(--muted); font-size: 12px; font-weight: 600; padding: 10px 8px 4px; }
    .row-wrap { position: relative; display: flex; align-items: center; border-radius: 8px; }
    .row-wrap:hover { background: var(--hover); }
    label.row { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 8px; cursor: pointer; transition: background-color .12s; }
    .row-wrap:not(:has(.sub)) label.row:hover { background: var(--hover); }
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
    .parent { color: var(--muted); font-weight: 400; }
    .sub {
      all: unset; box-sizing: border-box; flex: none; width: 28px; height: 28px; margin-right: 4px; display: grid; place-items: center; cursor: pointer;
      border-radius: 6px; color: var(--muted); opacity: 0; transition: opacity .12s, background-color .12s, color .12s;
    }
    .row-wrap:hover .sub, .sub:focus-visible { opacity: 1; }
    @media (hover: none) { .sub { opacity: 1; } }
    .sub:hover { background: var(--press); color: var(--fg); }
    .sub svg { display: block; }
    .sub-field { display: grid; gap: 2px; padding: 4px 8px 6px 30px; }
    .sub-field input {
      height: 32px; padding: 0 8px; border-radius: 8px; border: 1px solid var(--focus); background: transparent; color: var(--fg); font: inherit;
      outline: 2px solid color-mix(in srgb, var(--focus) 35%, transparent); outline-offset: 0;
    }
    .sub-field input::placeholder { color: var(--muted); }
    .sub-hint { color: var(--muted); font-size: 12px; }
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
  // onClose hears it too: the library page re-draws the post, and focuses its new button.
  function close(returnFocus = false) {
    if (!current) return;
    const { anchorEl, onClose } = current;
    current.cleanup();
    current = null;
    if (returnFocus && anchorEl?.isConnected) anchorEl.focus({ preventScroll: true });
    onClose?.(returnFocus);
  }

  // Palette as custom properties on the panel, plus the check mark drawn in the colour that sits on the accent.
  function paint(panel, themeName, dark) {
    const palette = globalThis.NestThemes.apply(panel, globalThis.NestThemes.forMode(themeName ?? globalThis.NestThemes.DEFAULT, dark));
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path d='M3.5 8.5l3 3 6-7' fill='none' stroke='${palette["on-accent"]}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/></svg>`;
    panel.style.setProperty("--check", `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
  }

  // options: { tweetId, anchor: DOMRect, anchorEl?, dark: boolean, title?: string,
  //            onChange?: () => void, onClose?: (byKeyboard) => void }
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

    // The anchor may be re-drawn while the picker is open (library page): keep its last place.
    let lastAnchor = options.anchor;
    const anchorRect = () => {
      if (options.anchorEl?.isConnected) lastAnchor = options.anchorEl.getBoundingClientRect();
      return lastAnchor;
    };
    place(panel, anchorRect());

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

    // A sub-folder being named under its parent, in the list: { parentId }.
    let naming = null;

    function render() {
      const folders = state.folders ?? {};
      const query = search.value.trim().toLowerCase();
      const selected = new Set(selectedIds());
      const matches = (f) => !query || fullName(folders, f).toLowerCase().includes(query);
      const rows = sortedFolders(folders).filter(({ folder }) => matches(folder));
      const keep = list.scrollTop;
      list.replaceChildren();

      const mine = rows.filter(({ folder }) => !folder.auto);
      const auto = rows.filter(({ folder }) => folder.auto);
      // While searching, a sub-folder shows its parent in front of its name: "Dev / Outils".
      const row = ({ folder, depth }) => {
        const parent = folder.parentId && folders[folder.parentId];
        const name = el("span", { class: "name", title: fullName(folders, folder) }, query && parent ? [el("span", { class: "parent", textContent: parent.name + " / " }), folder.name] : [folder.name]);
        const wrap = el("div", { class: "row-wrap" }, [
          el("label", { class: `row${depth && !query ? " child" : ""}` }, [
            el("input", { type: "checkbox", checked: selected.has(folder.id), onchange: (e) => toggle(folder, e.target.checked) }),
            name,
          ]),
        ]);
        if (!folder.parentId && !folder.auto) {
          const label = t("picker.newSub", { name: folder.name });
          const plus = el("button", { class: "sub", type: "button", "aria-label": label, title: label, onclick: () => startNaming(folder.id) });
          plus.innerHTML = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
          wrap.append(plus);
        }
        return wrap;
      };
      for (const entry of mine) {
        list.append(row(entry));
        // The name field goes after the parent's last sub-folder.
        const next = mine[mine.indexOf(entry) + 1];
        const lastOfParent = naming && (entry.folder.id === naming.parentId || entry.folder.parentId === naming.parentId) && next?.folder.parentId !== naming.parentId;
        if (lastOfParent) list.append(namingField());
      }
      if (auto.length) list.append(el("div", { class: "group", textContent: t("picker.suggestions") }), ...auto.map(row));
      if (!rows.length && !query) list.append(el("div", { class: "empty", textContent: t("picker.empty") }));

      const typed = search.value.trim();
      const exact = rows.some(({ folder }) => fullName(folders, folder).toLowerCase() === query.replace(/\s*\/\s*/g, " / "));
      if (query && !exact) {
        const [parentName, childName] = typed.split("/").map((part) => part.trim());
        const label = childName ? t("picker.createSub", { name: childName, parent: parentName }) : t("picker.create", { name: typed });
        list.append(el("button", { class: "create", type: "button", textContent: label, title: label, onclick: createFromSearch }));
      }
      list.scrollTop = keep;
      // The list changed height: keep the whole panel on screen.
      place(panel, anchorRect());
    }

    function namingField() {
      const parent = state.folders?.[naming.parentId];
      const input = el("input", { type: "text", maxLength: 80, placeholder: t("picker.subName"), "aria-label": t("picker.newSub", { name: parent?.name ?? "" }), "aria-describedby": "nest-sub-hint" });
      const done = (save) => {
        const name = input.value.trim();
        const parentId = naming?.parentId;
        naming = null;
        if (save && name && parentId) return run(() => send({ type: "createFolder", parentId, name, tweetId: options.tweetId }));
        render();
        search.focus({ preventScroll: true });
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          done(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          done(false);
        }
      });
      setTimeout(() => input.focus({ preventScroll: true }), 0);
      return el("div", { class: "sub-field" }, [input, el("span", { class: "sub-hint", id: "nest-sub-hint", textContent: t("picker.subHint") })]);
    }

    function startNaming(parentId) {
      naming = { parentId };
      render();
      list.querySelector(".sub-field")?.scrollIntoView({ block: "nearest" });
    }

    function createFromSearch() {
      const path = search.value.trim();
      if (!path) return;
      search.value = "";
      return run(() => send({ type: "createFolder", path, tweetId: options.tweetId }));
    }

    search.addEventListener("input", render);
    // Up and Down move between the folders, from the search field and back to it.
    panel.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const stops = [search, ...list.querySelectorAll("label.row input, .create")];
      const at = stops.indexOf(shadow.activeElement);
      if (at < 0) return;
      e.preventDefault();
      stops[Math.min(Math.max(at + (e.key === "ArrowDown" ? 1 : -1), 0), stops.length - 1)].focus();
    });
    search.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const first = list.querySelector("label.row input");
        const onlyOne = list.querySelectorAll("label.row").length === 1;
        if (onlyOne && first && !first.checked) first.click();
        else createFromSearch();
      }
    });

    const onKey = (e) => e.key === "Escape" && !e.composedPath().some((n) => n.classList?.contains("sub-field")) && close(true);
    const onPointer = (e) => current?.host === host && !e.composedPath().includes(host) && close();
    const onScroll = () => place(panel, anchorRect());
    document.addEventListener("keydown", onKey, true);
    // Added after the click that opened the picker; never once it is closed.
    const armTimer = setTimeout(() => document.addEventListener("pointerdown", onPointer, true), 0);
    window.addEventListener("scroll", onScroll, { passive: true });

    current = {
      host,
      anchorEl: options.anchorEl,
      onClose: options.onClose,
      cleanup() {
        clearTimeout(armTimer);
        document.removeEventListener("keydown", onKey, true);
        document.removeEventListener("pointerdown", onPointer, true);
        window.removeEventListener("scroll", onScroll);
        host.remove();
      },
    };

    render();
    search.focus({ preventScroll: true });
  }

  function closeButton(onclick = () => close(true)) {
    const button = el("button", { class: "close", type: "button", "aria-label": t("picker.close"), title: t("picker.close"), onclick });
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

  // A message on X (an error to act on, or the bookmarks fetch), in the colours of the theme and
  // of X's light or dark. One per place, updated in place. Without `closable` it stays until
  // replaced or removed by the caller; with it, a close button removes it.
  const NOTICE_STYLE = `
    :host { all: initial; }
    .notice {
      position: fixed; z-index: 2147483647; left: 50%; transform: translateX(-50%); box-sizing: border-box;
      display: flex; align-items: center; gap: 8px; max-width: min(480px, calc(100vw - 32px)); min-height: 44px; padding: 8px 16px;
      background: var(--panel); color: var(--fg); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow);
      font: 600 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; animation: in .14s ease-out;
    }
    .notice.bottom { bottom: 24px; }
    .notice.top { top: 12px; }
    .notice.closable { padding-right: 6px; }
    .notice.error { border-color: color-mix(in srgb, var(--danger) 60%, var(--line)); }
    .text { flex: 1; min-width: 0; }
    @keyframes in { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .notice { animation: none; } }
    .close {
      all: unset; box-sizing: border-box; cursor: pointer; width: 28px; height: 28px; flex: none; display: grid; place-items: center;
      color: var(--muted); border-radius: 8px; transition: background-color .12s, color .12s;
    }
    .close:hover { background: var(--hover); color: var(--fg); }
    .close:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
    .close svg { display: block; }
  `;

  async function notice(text, { dark = true, place = "bottom", tone, closable = false } = {}) {
    let themeName = globalThis.NestThemes.DEFAULT;
    try {
      themeName = (await chrome.storage.local.get("settings")).settings?.theme ?? themeName;
    } catch {
      // The extension was reloaded: this tab runs the old script, whose storage is gone.
    }
    const id = "notice-" + place;
    let host = document.querySelector(`[data-netsunest="${id}"]`);
    if (!host) {
      host = el("div", { "data-netsunest": id });
      const shadow = host.attachShadow({ mode: "open" });
      shadow.append(el("style", { textContent: NOTICE_STYLE }));
      document.documentElement.append(host);
    }
    const shadow = host.shadowRoot;
    const kind = `notice ${place}${tone ? " " + tone : ""}${closable ? " closable" : ""}`;
    const same = shadow.querySelector(".notice");
    // Same kind of message (the fetch counting up): only its text changes, nothing moves.
    if (same?.className === kind) {
      same.querySelector(".text").textContent = text;
      return { remove: () => host.remove() };
    }
    same?.remove();
    const box = el("div", { class: kind, role: tone === "error" ? "alert" : "status" });
    globalThis.NestThemes.apply(box, globalThis.NestThemes.forMode(themeName, dark));
    box.append(el("span", { class: "text", textContent: text }));
    if (closable) {
      box.append(closeButton(() => host.remove()));
    }
    shadow.append(box);
    return { remove: () => host.remove() };
  }

  globalThis.NestPicker = { open, close, send, notice, isOpen: () => Boolean(current) };
})();
