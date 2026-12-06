// README screenshots: a library filled with invented French demo posts, at 1280×800 and device
// scale 1, in the Netsu theme. Pictures and avatars are drawn here (SVG); every handle is made up.
// Usage: node test/readme-shots.mjs <path to playwright-core> [out dir, default docs/images]
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { interceptX } from "./intercept.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)(process.argv[2]);
const out = process.argv[3] ?? path.join(here, "..", "docs", "images");
mkdirSync(out, { recursive: true });
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9335;

// ---------- pictures ----------

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;

function avatar(hue, initials) {
  return svg(96, 96, `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 62% 52%)"/><stop offset="1" stop-color="hsl(${hue + 35} 58% 34%)"/></linearGradient></defs>
    <rect width="96" height="96" fill="url(#g)"/><text x="48" y="61" font-family="Segoe UI, system-ui, sans-serif" font-size="36" font-weight="700" fill="#fff" text-anchor="middle">${initials}</text>`);
}

function city() {
  seed = 11;
  let towers = "";
  for (let layer = 0; layer < 3; layer++) {
    const shade = [28, 20, 12][layer];
    for (let x = -20; x < 1200; x += 34 + rand() * 40) {
      const w = 30 + rand() * 46;
      const h = 120 + rand() * (260 - layer * 50) + layer * 40;
      const y = 560 - h + layer * 40;
      towers += `<rect x="${x.toFixed(0)}" y="${y.toFixed(0)}" width="${w.toFixed(0)}" height="${h.toFixed(0)}" fill="hsl(212 40% ${shade}%)"/>`;
      if (layer === 2) {
        for (let wy = y + 12; wy < 560; wy += 16) for (let wx = x + 6; wx < x + w - 6; wx += 11) if (rand() > 0.62) towers += `<rect x="${wx.toFixed(0)}" y="${wy.toFixed(0)}" width="5" height="7" fill="hsl(38 95% ${60 + rand() * 20}%)" opacity=".9"/>`;
      }
    }
  }
  return svg(1200, 675, `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c1c2e"/><stop offset=".55" stop-color="#1f4a63"/><stop offset="1" stop-color="#f0a53c"/></linearGradient>
    <linearGradient id="fog" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1722" stop-opacity="0"/><stop offset="1" stop-color="#0b1722"/></linearGradient></defs>
    <rect width="1200" height="675" fill="url(#sky)"/><circle cx="880" cy="430" r="90" fill="#ffd28a" opacity=".55"/>${towers}<rect y="520" width="1200" height="155" fill="url(#fog)"/>`);
}

function spheres() {
  const ball = (cx, hue, light, gloss) => `<defs><radialGradient id="b${hue}" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="hsl(${hue} 70% ${light + 30}%)"/><stop offset=".5" stop-color="hsl(${hue} 60% ${light}%)"/><stop offset="1" stop-color="hsl(${hue} 50% ${light - 22}%)"/></radialGradient></defs>
    <ellipse cx="${cx}" cy="520" rx="150" ry="26" fill="#000" opacity=".45"/><circle cx="${cx}" cy="370" r="150" fill="url(#b${hue})"/><ellipse cx="${cx - 52}" cy="300" rx="42" ry="26" fill="#fff" opacity="${gloss}"/>`;
  return svg(1200, 675, `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2f36"/><stop offset="1" stop-color="#101317"/></linearGradient></defs>
    <rect width="1200" height="675" fill="url(#bg)"/>${ball(240, 24, 45, 0.35)}${ball(600, 186, 38, 0.5)}${ball(960, 40, 70, 0.25)}`);
}

function pixelScene(variant) {
  const px = 25;
  const W = 48;
  const H = 27;
  seed = variant ? 23 : 5;
  let cells = "";
  const sky = variant ? ["#1b1838", "#2d2457", "#58307a"] : ["#16324a", "#2c6e8a", "#f2b05e"];
  for (let y = 0; y < H; y++) cells += `<rect x="0" y="${y * px}" width="${W * px}" height="${px}" fill="${sky[Math.min(2, Math.floor((y / H) * 3.4))]}"/>`;
  const hill = (base, amp, color, phase) => {
    for (let x = 0; x < W; x++) {
      const top = Math.round(base - amp * Math.sin((x + phase) / 5) - rand() * 1.4);
      cells += `<rect x="${x * px}" y="${top * px}" width="${px}" height="${(H - top) * px}" fill="${color}"/>`;
    }
  };
  hill(15, 3, variant ? "#2a2045" : "#24465a", 0);
  hill(19, 2, variant ? "#1a1430" : "#173244", 7);
  hill(23, 1, variant ? "#0e0b1c" : "#0e1f2c", 3);
  for (let i = 0; i < 9; i++) {
    const x = Math.floor(rand() * W);
    cells += `<rect x="${x * px}" y="${(variant ? 3 : 2) * px + Math.floor(rand() * 5) * px}" width="${px}" height="${px}" fill="${variant ? "#f5e6a8" : "#ffffff"}" opacity=".8"/>`;
  }
  // a small hero, in the amber of the theme
  cells += `<rect x="${20 * px}" y="${20 * px}" width="${2 * px}" height="${3 * px}" fill="#f0a53c"/><rect x="${20 * px}" y="${19 * px}" width="${2 * px}" height="${px}" fill="#ffd9a8"/>`;
  return svg(W * px, H * px, cells);
}

function motionPoster() {
  let bars = "";
  for (let i = 0; i < 7; i++) bars += `<rect x="${140 + i * 120}" y="${200 + (i % 3) * 40}" width="70" height="${280 - (i % 3) * 80}" rx="35" fill="hsl(${188 + i * 6} 80% ${45 + i * 3}%)" opacity="${0.35 + i * 0.09}"/>`;
  return svg(1200, 675, `<rect width="1200" height="675" fill="#0a1119"/><circle cx="600" cy="340" r="230" fill="none" stroke="#22d3e6" stroke-width="3" opacity=".35"/>${bars}<circle cx="600" cy="340" r="64" fill="#f0a53c"/>`);
}

function articleCover() {
  let tiles = "";
  seed = 3;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 20; x++) tiles += `<rect x="${x * 80 + 4}" y="${y * 80 + 4}" width="72" height="72" rx="10" fill="hsl(${28 + rand() * 18} ${50 + rand() * 30}% ${18 + rand() * 30}%)"/>`;
  return svg(1600, 640, `<rect width="1600" height="640" fill="#1a120b"/>${tiles}<rect width="1600" height="640" fill="#0b1722" opacity=".25"/>`);
}

const PICS = {
  city: city(),
  spheres: spheres(),
  pixelA: pixelScene(0),
  pixelB: pixelScene(1),
  poster: motionPoster(),
  cover: articleCover(),
};
const PEOPLE = {
  blendernid: { name: "Nid de Blender", hue: 24, initials: "NB" },
  lina_motion: { name: "Lina Motion", hue: 188, initials: "LM" },
  atelier_prompt: { name: "Atelier Prompt", hue: 150, initials: "AP" },
  outils_dev: { name: "Outils Dev", hue: 210, initials: "OD" },
  carnet_ludique: { name: "Carnet ludique", hue: 340, initials: "CL" },
  pixelforge_fr: { name: "PixelForge", hue: 265, initials: "PF" },
  coupe_franche: { name: "Coupe franche", hue: 5, initials: "CF" },
  ia_en_clair: { name: "L'IA en clair", hue: 120, initials: "IC" },
  sam_codeur: { name: "Sam code", hue: 45, initials: "SC" },
  generiques_fr: { name: "Génériques", hue: 300, initials: "GÉ" },
};

function imageFor(url) {
  const { pathname } = new URL(url);
  const pic = pathname.match(/\/media\/demo-(\w+)/)?.[1];
  if (pic && PICS[pic]) return { type: "image/svg+xml", body: Buffer.from(PICS[pic]) };
  const who = pathname.match(/\/profile_images\/demo\/([a-z_]+?)_(normal|bigger)/)?.[1];
  if (who && PEOPLE[who]) return { type: "image/svg+xml", body: Buffer.from(avatar(PEOPLE[who].hue, PEOPLE[who].initials)) };
  return { type: "image/svg+xml", body: Buffer.from(PICS.city) };
}

// ---------- posts ----------

const media = (name) => `https://pbs.twimg.com/media/demo-${name}?format=png`;
const author = (handle) => ({ name: PEOPLE[handle].name, handle, avatar: `https://pbs.twimg.com/profile_images/demo/${handle}_normal.png` });
const HOUR = 3600e3;
const now = Date.now();
const ago = (hours) => new Date(now - hours * HOUR).toISOString();
let n = 0;
const post = (handle, fields, folder, savedHours, postedHours) => {
  const id = String(1869000000000000000n + BigInt(++n));
  return { tweet: { id, url: `https://x.com/${handle}/status/${id}`, author: author(handle), images: [], links: [], date: ago(postedHours), savedAt: ago(savedHours), ...fields }, folder };
};

const POSTS = [
  post("blendernid", {
    text: "Geometry nodes : une ville entière générée en 20 minutes, éclairage compris.\nLe fichier .blend et les nœuds sont dans le dépôt 👇",
    images: [media("city")],
    links: [{ url: "https://github.com/blendernid/ville-procedurale" }],
  }, "Blender", 0.4, 5),
  post("lina_motion", {
    text: "Transition match cut : tout se joue sur le son. Le breakdown complet en 40 secondes.",
    video: { url: "https://video.twimg.com/ext_tw_video/demo/match-cut.mp4", poster: media("poster") },
  }, "Vidéo / Montage & motion design", 1.5, 9),
  post("atelier_prompt", {
    text: "Ma liste de prompts pour écrire des skills d'agent qui tiennent la route, triée par cas d'usage.",
    links: [{ url: "https://github.com/atelier-prompt/skills-fr/tree/main/exemples" }],
    quote: { url: "https://x.com/sam_codeur/status/1868999999999999001", author: author("sam_codeur"), date: ago(30), text: "Quelqu'un a une méthode pour écrire des skills qui ne partent pas dans tous les sens ? Les miens font tout sauf ce que je demande." },
  }, "IA / Skills & prompts", 3, 20),
  post("carnet_ludique", {
    text: "",
    article: { title: "Ce que les jeux indés font mieux que les gros studios", excerpt: "Des règles simples, une direction artistique assumée, et des niveaux qu'on lit d'un coup d'œil. Petit tour de cinq jeux qui le montrent.", cover: media("cover") },
  }, "Jeux vidéo / Inspiration", 6, 26),
  post("outils_dev", {
    text: "Un petit CLI pour ranger ses dépôts GitHub par sujet, en local. Open source, licence MIT.",
    links: [{ url: "https://github.com/outils-dev/range-depots" }, { url: "https://outils-dev.fr/blog/ranger-ses-depots" }],
  }, "Dev / Outils & dépôts GitHub", 9, 40),
  post("pixelforge_fr", {
    text: "Deux ambiances pour notre jeu en pixel art. Les ombres font tout le travail.",
    images: [media("pixelA"), media("pixelB")],
  }, "Jeux vidéo / Inspiration", 20, 48),
  post("blendernid", {
    text: "Mon setup de nœuds pour des matériaux procéduraux propres : cuivre, céramique, or brossé.",
    images: [media("spheres")],
  }, "Blender", 30, 70),
  post("coupe_franche", { text: "Astuce montage : coupe sur le mouvement, jamais sur l'arrêt. Le raccord disparaît." }, "Vidéo / Montage & motion design", 44, 90),
  post("ia_en_clair", {
    text: "Comparatif des modèles de génération vidéo, mis à jour chaque semaine : durée, prix, qualité du mouvement.",
    links: [{ url: "https://iaenclair.fr/comparatif-video" }],
  }, "Vidéo / Modèles de génération", 60, 110),
  post("generiques_fr", { text: "Thread sur la typographie des génériques de séries. Commencez par celui de la 3e saison, il est parfait." }, null, 2, 12),
  post("pixelforge_fr", { text: "Un level design tout en verticalité, à garder pour plus tard." }, null, 12, 60),
];
const FOLDERS = ["Blender", "Vidéo / Montage & motion design", "Vidéo / Modèles de génération", "Jeux vidéo / Inspiration", "Jeux vidéo / Astuces", "IA / Skills & prompts", "Dev / Outils & dépôts GitHub", "Articles", "À lire plus tard"];

// A stand-in for a post on X, for the shot of the folder menu: it only has what the content script reads.
const X_PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Accueil</title><style>
body{margin:0;background:#000;color:#e7e9ea;font:15px/1.35 system-ui,"Segoe UI",sans-serif}main{width:600px;margin:0 auto;min-height:100vh;border-inline:1px solid #2f3336}
header{position:sticky;top:0;padding:16px;font-size:20px;font-weight:700;background:rgb(0 0 0/.85);border-bottom:1px solid #2f3336}
article{display:grid;grid-template-columns:40px 1fr;gap:12px;padding:12px 16px;border-bottom:1px solid #2f3336}
.av img{width:40px;height:40px;border-radius:50%}a{color:inherit;text-decoration:none}.muted{color:#71767b}
[data-testid=tweetText]{margin:2px 0 10px;white-space:pre-wrap}[data-testid=tweetPhoto] img{width:100%;border-radius:16px;border:1px solid #2f3336;display:block}
.bar{display:flex;justify-content:space-between;margin-top:10px;color:#71767b;max-width:425px}.bar button{background:none;border:0;color:inherit;padding:6px;border-radius:50%;cursor:pointer}
.bar svg{width:19px;height:19px;display:block}</style></head><body><main><header>Accueil</header>
<article data-testid="tweet"><div class="av" data-testid="Tweet-User-Avatar"><img alt="" src="https://pbs.twimg.com/profile_images/demo/blendernid_normal.png"></div><div>
<div data-testid="User-Name"><a href="/blendernid"><b>Nid de Blender</b></a> <a href="/blendernid" class="muted">@blendernid</a> <span class="muted">·</span> <a href="/blendernid/status/1869000000000000099" class="muted"><time datetime="${ago(2)}">2 h</time></a></div>
<div data-testid="tweetText"><span>Geometry nodes : une ville entière générée en 20 minutes, éclairage compris.</span></div>
<div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/demo-city?format=png&name=small"></div>
<div class="bar"><button data-testid="reply" aria-label="Répondre"><svg viewBox="0 0 24 24"><path d="M4 12a8 8 0 118 8H6l-2 2z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></button><button data-testid="like" aria-label="J'aime"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.5-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.5-7 10-7 10z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></button><button data-testid="bookmark" aria-label="Signet"><svg viewBox="0 0 24 24"><path d="M6 3h12v18l-6-4-6 4z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg></button></div>
</div></article>
<article data-testid="tweet"><div class="av"><img alt="" src="https://pbs.twimg.com/profile_images/demo/lina_motion_normal.png"></div><div><div><b>Lina Motion</b> <span class="muted">@lina_motion · 5 h</span></div><div data-testid="tweetText">Le son fait 80 % d'un match cut. La preuve en 40 secondes.</div></div></article>
</main></body></html>`;

// ---------- run ----------

const profile = path.join(os.tmpdir(), "netsunest-shots-" + Date.now());
const chrome = spawn(CHROME, [`--remote-debugging-port=${PORT}`, "--enable-unsafe-extension-debugging", "--user-data-dir=" + profile, "--no-first-run", "--no-default-browser-check", "--window-size=1300,950", "--lang=fr", "about:blank"], { stdio: "ignore" });
let browser;
for (let i = 0; i < 40 && !browser; i++) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`); } catch { await new Promise((r) => setTimeout(r, 250)); } }
let fakeX;
try {
  const cdp = await browser.newBrowserCDPSession();
  const { id: extId } = await cdp.send("Extensions.loadUnpacked", { path: path.join(here, "..", "extension") });
  const context = browser.contexts()[0];
  fakeX = await interceptX({ port: PORT, fixture: Buffer.from(X_PAGE), image: readFileSync(path.join(here, "..", "extension", "icons", "128.png")), imageFor });
  const size = (page, width, height) => page.setViewportSize({ width, height });
  // Device scale 1 whatever the screen: the shot is taken in CSS pixels.
  const shoot = (page, name, options = {}) => page.screenshot({ path: path.join(out, name), scale: "css", ...options });

  const library = await context.newPage();
  await size(library, 1280, 800);
  await library.goto(`chrome-extension://${extId}/library/library.html`);
  const send = (m) => library.evaluate((msg) => chrome.runtime.sendMessage(msg), m);
  await send({ type: "setSettings", settings: { lang: "fr", theme: "netsu", sort: "recent", media: "images" } });
  for (const p of FOLDERS) await send({ type: "createFolder", path: p });
  await send({ type: "saveTweets", tweets: POSTS.map((p) => p.tweet) });
  const { folders } = await library.evaluate(() => chrome.storage.local.get("folders"));
  const byPath = (p) => {
    const [a, b] = p.split(" / ");
    const top = Object.values(folders).find((f) => !f.parentId && f.name === a);
    return b ? Object.values(folders).find((f) => f.parentId === top.id && f.name === b) : top;
  };
  for (const p of POSTS) if (p.folder) await send({ type: "setTweetFolders", tweetId: p.tweet.id, folderIds: [byPath(p.folder).id] });
  // The disk folder: the page's private test folder, synced once, so the pill says "Synchro OK".
  await library.evaluate(async () => {
    const { syncToDisk, saveRootHandle } = await import("../lib/sync.js");
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("NetsuNest", { create: true });
    await saveRootHandle(root);
    const st = await chrome.storage.local.get(["folders", "tweets", "settings"]);
    const outcome = await syncToDisk({ folders: st.folders, tweets: st.tweets, pendingDeletes: [], settings: st.settings }, root);
    await chrome.runtime.sendMessage({ type: "applySyncOutcome", outcome });
  });
  await library.evaluate(() => localStorage.removeItem("netsunest-collapsed"));
  await library.reload();
  await library.waitForTimeout(1500); // pictures
  await library.mouse.move(1270, 790);
  await shoot(library, "library.png");
  console.log("library.png");

  // Folder menu: in the « Jeux vidéo » view, right-click on another folder of the tree.
  await library.locator(`[role=treeitem][data-id="${byPath("Jeux vidéo").id}"] > .tree-row`).click({ position: { x: 60, y: 14 } });
  await library.waitForTimeout(800);
  await library.locator(`[role=treeitem][data-id="${byPath("Blender").id}"] > .tree-row`).click({ button: "right", position: { x: 50, y: 14 } });
  await library.waitForTimeout(300);
  await shoot(library, "folder-menu.png");
  console.log("folder-menu.png");
  await library.keyboard.press("Escape");
  await library.locator("[data-focus-key='view:all']").click();

  // Settings, from the top.
  await library.locator("#open-settings").click();
  await library.waitForTimeout(400);
  await shoot(library, "settings.png");
  console.log("settings.png");
  await library.keyboard.press("Escape");

  // The folder menu next to the bookmark button on X.
  const x = await context.newPage();
  await size(x, 1280, 800);
  await x.goto("https://x.com/home");
  await x.waitForTimeout(800);
  await x.locator("[data-testid=bookmark]").first().click();
  await x.locator("[data-netsunest=picker] .panel").waitFor();
  await x.locator("[data-netsunest=picker]").evaluate((h) => {
    const row = [...h.shadowRoot.querySelectorAll("label.row")].find((r) => r.textContent.trim() === "Blender");
    row?.querySelector("input").click();
  });
  await x.waitForTimeout(500);
  await x.mouse.move(100, 700);
  await shoot(x, "picker.png");
  console.log("picker.png");
  await x.keyboard.press("Escape");

  // The toolbar popup, at the size Chrome gives it.
  const popup = await context.newPage();
  await size(popup, 340, 600);
  await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
  await popup.waitForTimeout(600);
  const height = await popup.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height));
  await shoot(popup, "popup.png", { clip: { x: 0, y: 0, width: 340, height } });
  console.log(`popup.png (340×${height})`);
} finally {
  fakeX?.close();
  await browser?.close().catch(() => {});
  chrome.kill();
}
