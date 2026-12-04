// Local, rule-based sorting: no network, no AI. Each rule scores a tweet from its words
// and from the domains of its links; the best score above the threshold wins.

const RULES = [
  {
    folder: "Dev",
    words: ["code", "github", "javascript", "typescript", "python", "rust", "react", "api", "bug", "commit", "npm", "framework", "backend", "frontend", "devops", "docker", "sql", "open source", "opensource", "repo", "programming", "developer", "développeur", "dev"],
    domains: ["github.com", "gitlab.com", "stackoverflow.com", "npmjs.com", "dev.to", "vercel.com"],
  },
  {
    folder: "IA",
    words: ["ia", "llm", "gpt", "claude", "gemini", "openai", "anthropic", "prompt", "modèle", "model", "agent", "machine learning", "neural", "diffusion", "midjourney", "chatgpt"],
    domains: ["huggingface.co", "openai.com", "anthropic.com", "arxiv.org", "replicate.com"],
  },
  {
    folder: "Design",
    words: ["design", "ui", "ux", "figma", "typography", "typographie", "font", "police", "palette", "couleur", "color", "logo", "illustration", "branding"],
    domains: ["figma.com", "dribbble.com", "behance.net"],
  },
  {
    folder: "Vidéo & montage",
    words: ["montage", "edit", "editing", "davinci", "premiere", "after effects", "amv", "vfx", "motion", "video", "vidéo", "rendu", "render", "blender"],
    domains: ["youtube.com", "youtu.be", "vimeo.com", "blackmagicdesign.com"],
  },
  {
    folder: "Jeux",
    words: ["jeu", "jeux", "game", "gaming", "gamedev", "steam", "nintendo", "playstation", "xbox", "unity", "unreal", "godot", "indie"],
    domains: ["store.steampowered.com", "itch.io"],
  },
  {
    folder: "Anime & manga",
    words: ["anime", "manga", "animé", "episode", "épisode", "crunchyroll", "studio ghibli", "shonen", "webtoon"],
    domains: ["crunchyroll.com", "myanimelist.net", "anilist.co"],
  },
  {
    folder: "Musique",
    words: ["music", "musique", "album", "song", "chanson", "spotify", "beat", "playlist", "concert"],
    domains: ["spotify.com", "soundcloud.com", "music.apple.com", "bandcamp.com"],
  },
  {
    folder: "Actu",
    words: ["breaking", "news", "actu", "actualité", "gouvernement", "élection", "election", "président", "president", "guerre", "war", "loi"],
    domains: ["lemonde.fr", "bbc.com", "reuters.com", "nytimes.com", "franceinfo.fr", "theguardian.com"],
  },
];

const THRESHOLD = 2;

function normalize(text) {
  return String(text ?? "").toLowerCase().normalize("NFC");
}

function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function countWord(text, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = text.match(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, "gu"));
  return matches ? matches.length : 0;
}

export function suggestFolder(tweet) {
  const text = normalize(tweet.text);
  const domains = (tweet.links ?? []).map((l) => domainOf(l.url));
  let best = null;
  for (const rule of RULES) {
    let score = 0;
    for (const word of rule.words) score += Math.min(countWord(text, word), 2);
    for (const domain of domains) {
      if (rule.domains.some((d) => domain === d || domain.endsWith(`.${d}`))) score += 3;
    }
    if (score >= THRESHOLD && (!best || score > best.score)) best = { folder: rule.folder, score };
  }
  return best?.folder ?? null;
}
