// Where each tweet lives on disk, and what its Markdown file says.

export const INBOX_DIR = "À trier";
export const SUGGESTIONS_DIR = "Suggestions";
export const MEDIA_DIR = "media";

export function safeSegment(name) {
  const cleaned = String(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-")
    .replace(/[. ]+$/, "")
    .trim();
  return cleaned || "sans-nom";
}

export function folderSegments(state, folderId) {
  const folder = state.folders[folderId];
  if (!folder) return null;
  const parent = folder.parentId ? state.folders[folder.parentId] : null;
  const segments = parent ? [parent.name, folder.name] : [folder.name];
  return [...(folder.auto ? [SUGGESTIONS_DIR] : []), ...segments.map(safeSegment)];
}

export function tweetFileName(tweet) {
  const day = (tweet.date ?? tweet.savedAt ?? "").slice(0, 10) || "sans-date";
  return `${day}-${safeSegment(tweet.author?.handle ?? "inconnu")}-${tweet.id}.md`;
}

// Paths are arrays of segments relative to the chosen root folder.
export function desiredPaths(state, tweet) {
  const dirs = tweet.folderIds.map((id) => folderSegments(state, id)).filter(Boolean);
  const all = dirs.length > 0 ? dirs : [[INBOX_DIR]];
  return all.map((dir) => [...dir, tweetFileName(tweet)]);
}

export function mediaFileName(tweet, index, url, kind) {
  const ext = kind === "video" ? "mp4" : /format=png/.test(url) ? "png" : "jpg";
  return `${tweet.id}-${index + 1}.${ext}`;
}

function frontMatterValue(value) {
  return JSON.stringify(String(value ?? ""));
}

export function tweetMarkdown(state, tweet, pathSegments) {
  const level = state.settings.media;
  const depth = pathSegments.length - 1;
  const toRoot = "../".repeat(depth);
  const folders = tweet.folderIds.map((id) => folderSegments(state, id)?.join("/")).filter(Boolean);
  const lines = [
    "---",
    `id: ${frontMatterValue(tweet.id)}`,
    `url: ${frontMatterValue(tweet.url)}`,
    `auteur: ${frontMatterValue(tweet.author?.name)}`,
    `compte: ${frontMatterValue(`@${tweet.author?.handle ?? ""}`)}`,
    `date: ${frontMatterValue(tweet.date)}`,
    `enregistre: ${frontMatterValue(tweet.savedAt)}`,
    `dossiers: [${folders.map(frontMatterValue).join(", ")}]`,
    "---",
    "",
    `# ${tweet.author?.name ?? "Inconnu"} (@${tweet.author?.handle ?? "?"})`,
    "",
  ];
  if (level !== "link" && tweet.text) lines.push(tweet.text, "");
  if (level !== "link" && tweet.links?.length) {
    lines.push("## Liens", "");
    for (const link of tweet.links) lines.push(`- [${link.label || link.url}](${link.url})`);
    lines.push("");
  }
  const media = tweet.mediaFiles ?? [];
  if ((level === "images" || level === "all") && (tweet.images?.length || media.length)) {
    lines.push("## Médias", "");
    if (media.length) for (const file of media) lines.push(file.endsWith(".mp4") ? `- [Vidéo](${toRoot}${MEDIA_DIR}/${file})` : `![](${toRoot}${MEDIA_DIR}/${file})`);
    else for (const url of tweet.images) lines.push(`![](${url})`);
    lines.push("");
  }
  if (tweet.video && level !== "link" && !media.some((f) => f.endsWith(".mp4"))) {
    lines.push("Ce tweet contient une vidéo : elle reste sur X.", "");
  }
  lines.push(`[Voir sur X](${tweet.url})`, "");
  return lines.join("\n");
}
