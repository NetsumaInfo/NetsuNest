// Colour themes, the single source for the library page and the folder picker on X.
// Plain script: content scripts cannot import modules. Values and their origin: DESIGN.md, ## Look.
(() => {
  const PALETTES = {
    // Navy of the icon tile (#0b1722, gradient #132838 → #060c13), amber of its bookmark (#f0a53c),
    // cyan of the mascot (#00d2e5) for focus and links.
    netsu: {
      scheme: "dark",
      bg: "#0b1722", panel: "#0f1e2e", hover: "#162a3d", press: "#1c3348", line: "#1e3347", "line-strong": "#607589",
      fg: "#e4edf4", muted: "#8fa5b8",
      accent: "#f0a53c", "accent-strong": "#f5b65a", "on-accent": "#0b1722",
      focus: "#22d3e6", link: "#4fd8e6",
      danger: "#ff7a6b", "on-danger": "#0b1722", ok: "#4fd18b",
      scroll: "#29445c", backdrop: "rgb(3 8 14 / .65)", shadow: "0 12px 32px rgb(0 0 0 / .5)",
    },
    "netsu-light": {
      scheme: "light",
      bg: "#f3f6f9", panel: "#ffffff", hover: "#eaf0f5", press: "#dfe7ee", line: "#dbe3ea", "line-strong": "#798a9a",
      fg: "#0f1e2e", muted: "#53687b",
      accent: "#c97d12", "accent-strong": "#94570a", "on-accent": "#0f1e2e",
      focus: "#0890a1", link: "#0a7686",
      danger: "#c23a2b", "on-danger": "#ffffff", ok: "#217a4b",
      scroll: "#c3cfda", backdrop: "rgb(15 30 46 / .45)", shadow: "0 12px 32px rgb(15 30 46 / .18)",
    },
    // The first NetsuNest look ("nid"): cream and warm brown, amber #c9822b.
    cream: {
      scheme: "light",
      bg: "#fbfaf8", panel: "#ffffff", hover: "#f3efe9", press: "#ebe5dc", line: "#ebe6df", "line-strong": "#8e877f",
      fg: "#1d1a16", muted: "#6b645b",
      accent: "#c9822b", "accent-strong": "#935916", "on-accent": "#1d1a16",
      focus: "#a96619", link: "#a96619",
      danger: "#c23a2b", "on-danger": "#ffffff", ok: "#2c764a",
      scroll: "#d9d1c6", backdrop: "rgb(29 26 22 / .45)", shadow: "0 12px 32px rgb(29 26 22 / .18)",
    },
    brown: {
      scheme: "dark",
      bg: "#121110", panel: "#1b1917", hover: "#24211e", press: "#2d2925", line: "#2c2925", "line-strong": "#726c64",
      fg: "#ece7e0", muted: "#a39b90",
      accent: "#c9822b", "accent-strong": "#e09a43", "on-accent": "#1d1a16",
      focus: "#e09a43", link: "#e09a43",
      danger: "#ef6b5b", "on-danger": "#1d1a16", ok: "#5cc28a",
      scroll: "#3a3530", backdrop: "rgb(0 0 0 / .6)", shadow: "0 12px 32px rgb(0 0 0 / .5)",
    },
    // Pure black, as NetsuRush's "Minuit", for OLED screens and dark rooms.
    black: {
      scheme: "dark",
      bg: "#000000", panel: "#0c0c0d", hover: "#18181a", press: "#202023", line: "#26262a", "line-strong": "#65656a",
      fg: "#f2f2f2", muted: "#a0a0a6",
      accent: "#f0a53c", "accent-strong": "#f5b65a", "on-accent": "#000000",
      focus: "#f5b65a", link: "#f5b65a",
      danger: "#ff6b5b", "on-danger": "#000000", ok: "#4fd18b",
      scroll: "#333336", backdrop: "rgb(0 0 0 / .7)", shadow: "0 12px 32px rgb(0 0 0 / .7)",
    },
  };

  // Each choice gives a palette for a light page and for a dark one: "system" follows the system
  // on the library page, and the picker on X follows X's own light or dark.
  const THEMES = {
    system: { light: "netsu-light", dark: "netsu" },
    netsu: { light: "netsu-light", dark: "netsu", fixed: "netsu" },
    "netsu-light": { light: "netsu-light", dark: "netsu", fixed: "netsu-light" },
    cream: { light: "cream", dark: "brown", fixed: "cream" },
    brown: { light: "cream", dark: "brown", fixed: "brown" },
    black: { light: "netsu-light", dark: "black", fixed: "black" },
  };
  const DEFAULT = "netsu";
  const ORDER = ["netsu", "netsu-light", "cream", "brown", "black", "system"];

  const themeOf = (name) => THEMES[name] ?? THEMES[DEFAULT];

  // Palette name for the library page.
  function pageMode(name, systemDark) {
    const theme = themeOf(name);
    return theme.fixed ?? (systemDark ? theme.dark : theme.light);
  }

  // Palette name for a page whose own mode is known (the picker on X).
  const forMode = (name, dark) => themeOf(name)[dark ? "dark" : "light"];

  // Sets the palette as CSS custom properties on an element (html, or the picker panel).
  function apply(node, paletteName) {
    const palette = PALETTES[paletteName] ?? PALETTES[themeOf(DEFAULT).fixed];
    for (const [key, value] of Object.entries(palette)) {
      if (key !== "scheme") node.style.setProperty(`--${key}`, value);
    }
    node.style.setProperty("color-scheme", palette.scheme);
    node.dataset.theme = paletteName;
    return palette;
  }

  globalThis.NestThemes = { PALETTES, THEMES, ORDER, DEFAULT, pageMode, forMode, apply };
})();
