// Where each tweet lives on disk, and what its Markdown file says.

export const MEDIA_DIR = "media";

const t = (state, key) => globalThis.NestI18n.t(key, {}, globalThis.NestI18n.resolve(state.settings?.lang));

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
  return [...(folder.auto ? [t(state, "dir.suggestions")] : []), ...segments.map(safeSegment)];
}

export function tweetFileName(tweet) {
  const day = (tweet.date ?? tweet.savedAt ?? "").slice(0, 10) || "sans-date";
  return `${day}-${safeSegment(tweet.author?.handle ?? "inconnu")}-${tweet.id}.md`;
}

// Paths are arrays of segments relative to the chosen root folder.
export function desiredPaths(state, tweet) {
  const dirs = tweet.folderIds.map((id) => folderSegments(state, id)).filter(Boolean);
  const all = dirs.length > 0 ? dirs : [[t(state, "dir.inbox")]];
  return all.map((dir) => [...dir, tweetFileName(tweet)]);
}

export function mediaFileName(tweet, index, url) {
  const ext = /format=png/.test(url) ? "png" : "jpg";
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
    `author: ${frontMatterValue(tweet.author?.name)}`,
    `account: ${frontMatterValue(`@${tweet.author?.handle ?? ""}`)}`,
    `date: ${frontMatterValue(tweet.date)}`,
    `saved: ${frontMatterValue(tweet.savedAt)}`,
    `folders: [${folders.map(frontMatterValue).join(", ")}]`,
    "---",
    "",
    `# ${tweet.author?.name ?? "?"} (@${tweet.author?.handle ?? "?"})`,
    "",
  ];
  if (level !== "link" && tweet.text) lines.push(tweet.text, "");
  if (level !== "link" && tweet.links?.length) {
    lines.push(`## ${t(state, "md.links")}`, "");
    for (const link of tweet.links) lines.push(`- [${link.label || link.url}](${link.url})`);
    lines.push("");
  }
  const media = tweet.mediaFiles ?? [];
  if ((level === "images" || level === "videos") && (tweet.images?.length || tweet.video?.poster || media.length)) {
    lines.push(`## ${t(state, "md.media")}`, "");
    if (media.length) for (const file of media) lines.push(file.endsWith(".mp4") ? `- [${t(state, "md.videoFile")}](${toRoot}${MEDIA_DIR}/${file})` : `![${file.endsWith("-video.jpg") ? t(state, "md.video") : ""}](${toRoot}${MEDIA_DIR}/${file})`);
    else for (const url of tweet.images) lines.push(`![](${url})`);
    lines.push("");
  }
  if (tweet.video && level !== "link" && !media.some((f) => f.endsWith(".mp4"))) {
    lines.push(t(state, "md.videoOnX"), "");
  }
  lines.push(`[${t(state, "md.openX")}](${tweet.url})`, "");
  return lines.join("\n");
}
