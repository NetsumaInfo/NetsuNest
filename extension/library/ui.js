// Small custom controls of the library page: the actions menu and the toast.
// Colours, radius and shadow come from the theme variables (DESIGN.md, ## Look).

const { t } = NestI18n;

export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  for (const child of [].concat(children)) if (child != null && child !== false) node.append(child);
  return node;
}

export function svg(markup, size = 16) {
  const span = el("span", { class: "icon", "aria-hidden": "true" });
  span.innerHTML = `<svg viewBox="0 0 16 16" width="${size}" height="${size}">${markup}</svg>`;
  return span;
}

export const ICON_PATHS = {
  chevron: '<path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  back: '<path d="M10 4L6 8l4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  more: '<circle cx="3.5" cy="8" r="1.4" fill="currentColor"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/><circle cx="12.5" cy="8" r="1.4" fill="currentColor"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  plus: '<path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  menu: '<path d="M2.5 4h11M2.5 8h11M2.5 12h11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
};

// ---------- actions menu ----------
//
// openMenu({ anchor, at, label, items, onClose })
//   anchor: element the menu sits next to; at: {x, y} for a right-click; returnTo: element, or a
//   function giving it, that gets focus back on close (default: anchor).
//   items: [{ label, onSelect, danger, disabled, note, children: () => items, title }] or "sep".
// Keys (WAI-ARIA menu): Up/Down/Home/End move, Enter/Space choose, Right opens a sub-list,
// Left goes back, Escape and Tab close, a letter jumps to the next item starting with it.

let openMenuState = null;

export function closeMenu(returnFocus = true) {
  if (!openMenuState) return;
  const { node, anchor, returnTo, cleanup, onClose } = openMenuState;
  openMenuState = null;
  cleanup();
  node.remove();
  anchor?.setAttribute?.("aria-expanded", "false");
  const target = typeof returnTo === "function" ? returnTo() : returnTo ?? anchor;
  if (returnFocus && target?.isConnected) target.focus({ preventScroll: true });
  onClose?.();
}

export const menuIsOpen = () => Boolean(openMenuState);

export function openMenu({ anchor, at, returnTo, label, items, onClose }) {
  closeMenu(false);
  const node = el("div", { class: "menu", role: "menu", "aria-label": label });
  document.body.append(node);
  const stack = [];
  let current = { label, items };

  const entries = () => [...node.querySelectorAll("[role=menuitem]")];
  const focusAt = (index) => {
    const list = entries();
    if (!list.length) return;
    list[(index + list.length) % list.length].focus();
  };

  function show(page, focusIndex = 0) {
    current = page;
    node.setAttribute("aria-label", page.label);
    node.replaceChildren();
    if (stack.length) {
      node.append(
        el("button", { class: "menu-item menu-back", type: "button", role: "menuitem", tabIndex: -1, onclick: back }, [svg(ICON_PATHS.back), el("span", { textContent: t("lib.back") })]),
        el("div", { class: "menu-title", "aria-hidden": "true", textContent: page.label }),
      );
    }
    for (const item of page.items) {
      if (item === "sep") {
        node.append(el("div", { class: "menu-sep", role: "separator" }));
        continue;
      }
      const button = el("button", {
        class: `menu-item${item.danger ? " danger" : ""}${item.children ? " has-sub" : ""}`,
        type: "button",
        role: "menuitem",
        tabIndex: -1,
        title: item.title,
        "aria-disabled": item.disabled ? "true" : undefined,
        "aria-haspopup": item.children ? "menu" : undefined,
        onclick: () => choose(item),
      }, [
        el("span", { class: "menu-label" }, [el("span", { textContent: item.label }), item.note ? el("span", { class: "menu-note", textContent: item.note }) : null]),
        item.children ? svg(ICON_PATHS.chevron, 14) : null,
      ]);
      node.append(button);
    }
    place();
    focusAt(focusIndex);
  }

  function back() {
    const previous = stack.pop();
    if (previous) show(previous.page, previous.index);
  }

  function choose(item) {
    if (item.disabled) return;
    if (item.children) {
      stack.push({ page: current, index: entries().indexOf(document.activeElement) });
      show({ label: item.childLabel ?? item.label, items: item.children() }, stack.length ? 1 : 0);
      return;
    }
    // Close first, so the action may move focus (an inline field) without the menu taking it back.
    closeMenu(true);
    item.onSelect?.();
  }

  function place() {
    const margin = 8;
    const box = node.getBoundingClientRect();
    let x;
    let y;
    if (at) {
      x = at.x;
      y = at.y;
    } else {
      const r = anchor.getBoundingClientRect();
      x = r.right - box.width;
      y = r.bottom + 4;
      if (y + box.height > innerHeight - margin) y = r.top - box.height - 4;
      if (x < margin) x = r.left;
    }
    x = Math.min(Math.max(margin, x), innerWidth - box.width - margin);
    y = Math.min(Math.max(margin, y), innerHeight - box.height - margin);
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
  }

  node.addEventListener("keydown", (e) => {
    const list = entries();
    const index = list.indexOf(document.activeElement);
    const keys = {
      ArrowDown: () => focusAt(index + 1),
      ArrowUp: () => focusAt(index - 1),
      Home: () => focusAt(0),
      End: () => focusAt(list.length - 1),
      Escape: () => (stack.length ? back() : closeMenu(true)),
      ArrowLeft: () => stack.length && back(),
      ArrowRight: () => document.activeElement?.getAttribute("aria-haspopup") && document.activeElement.click(),
      Tab: () => closeMenu(true),
    };
    if (keys[e.key]) {
      e.preventDefault();
      e.stopPropagation();
      keys[e.key]();
      return;
    }
    // Typeahead: the next item whose label starts with the letter typed.
    if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const letter = e.key.toLocaleLowerCase();
      for (let step = 1; step <= list.length; step++) {
        const candidate = list[(index + step) % list.length];
        if (candidate.textContent.trim().toLocaleLowerCase().startsWith(letter)) {
          candidate.focus();
          break;
        }
      }
    }
  });

  const onPointer = (e) => {
    if (openMenuState?.node !== node) return;
    // A click elsewhere closes the menu and leaves focus where the click puts it.
    if (!node.contains(e.target)) closeMenu(false);
  };
  // Scrolling under the menu moves it with the button it belongs to (a right-click menu stays put).
  const onScroll = (e) => !node.contains(e.target) && !at && anchor?.isConnected && place();
  const onResize = () => closeMenu(false);
  // Added after the click that opened the menu; never if the menu closed meanwhile.
  const armTimer = setTimeout(() => document.addEventListener("pointerdown", onPointer, true), 0);
  document.addEventListener("scroll", onScroll, true);
  addEventListener("resize", onResize);
  anchor?.setAttribute?.("aria-expanded", "true");

  openMenuState = {
    node,
    anchor,
    returnTo,
    onClose,
    cleanup() {
      clearTimeout(armTimer);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("scroll", onScroll, true);
      removeEventListener("resize", onResize);
    },
  };
  show(current);
  return node;
}

// ---------- toast ----------
//
// One toast at a time, updated in place, in the region mounted once in library.html.
// With an action (Undo), it stays until closed or replaced; without one, it leaves after 6 s,
// and waits while the pointer or focus is on it.

let toastState = null;

export function toast(message, { undo, tone } = {}) {
  const region = document.getElementById("toasts");
  clearTimeout(toastState?.timer);
  const node = el("div", { class: `toast${tone ? ` ${tone}` : ""}` });
  const close = () => {
    if (toastState?.node !== node) return;
    clearTimeout(toastState.timer);
    toastState = null;
    node.remove();
  };
  const text = el("span", { class: "toast-text", textContent: message });
  node.append(text);
  if (undo) {
    const button = el("button", { class: "btn ghost toast-action", type: "button", textContent: t("lib.undo"), "aria-keyshortcuts": "Control+Z" });
    button.addEventListener("click", async () => {
      button.setAttribute("aria-busy", "true");
      button.setAttribute("aria-disabled", "true");
      try {
        await undo();
        toast(t("lib.undone"));
      } catch (error) {
        toast(error.message ?? String(error), { tone: "error" });
      }
    }, { once: true });
    node.append(button);
  }
  node.append(el("button", { class: "icon-btn toast-close", type: "button", "aria-label": t("lib.dismiss"), title: t("lib.dismiss"), onclick: close }, svg(ICON_PATHS.close)));
  node.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  });
  region.replaceChildren(node);
  toastState = { node, undo: undo ? () => node.querySelector(".toast-action")?.click() : null, timer: null };
  if (!undo && tone !== "error") {
    const arm = () => {
      clearTimeout(toastState?.timer);
      if (toastState?.node === node) toastState.timer = setTimeout(close, 6000);
    };
    const hold = () => clearTimeout(toastState?.timer);
    node.addEventListener("pointerenter", hold);
    node.addEventListener("pointerleave", arm);
    node.addEventListener("focusin", hold);
    node.addEventListener("focusout", arm);
    arm();
  }
  return { close };
}

// Ctrl+Z (outside a text field) runs the Undo of the toast on screen.
export function undoLast() {
  if (!toastState?.undo) return false;
  toastState.undo();
  return true;
}
