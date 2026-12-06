// Fills a saved post from FxTwitter's open API (api.fxtwitter.com, github.com/FxEmbed/FxEmbed):
// the real video files (X's page only exposes a blob), the full text of long posts, the photos at
// full size, the quoted post, X Articles and the author's picture. X's page stays the first
// source; this only adds what it lacks. Field names checked against api.fxtwitter.com/status/<id>
// and FxEmbed's packages/atmosphere/src/types/api-schemas.ts (2026-12-06).

const API = "https://api.fxtwitter.com/status/";

// Bump when mergeFx learns a new field: posts enriched by an older version are asked again.
export const FX_VERSION = 2;

function bestVariant(video) {
  // FxTwitter gives `url` (best mp4) and sometimes `variants`; keep the mp4 with the highest bitrate.
  const mp4s = (video.variants ?? []).filter((v) => (v.content_type ?? v.type ?? "").includes("mp4") && v.url);
  mp4s.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  return video.url ?? mp4s[0]?.url ?? null;
}

const isoDate = (status) =>
  status.created_timestamp ? new Date(status.created_timestamp * 1000).toISOString() : status.created_at ? new Date(status.created_at).toISOString() : null;

// `raw_text` keeps t.co links; its url facets give the real address and how X shows it.
function linksOf(status) {
  return (status.raw_text?.facets ?? [])
    .filter((f) => f.type === "url" && f.replacement)
    .map((f) => ({ url: f.replacement, label: f.replacement }));
}

// A quoted post, or null when FxTwitter has none or only a tombstone (deleted, private…).
function quoteOf(quote) {
  if (!quote || quote.type === "tombstone" || !quote.id) return null;
  return {
    id: quote.id,
    url: quote.url ?? null,
    author: { name: quote.author?.name ?? null, handle: quote.author?.screen_name ?? null, avatar: quote.author?.avatar_url ?? null },
    text: quote.text ?? "",
    date: isoDate(quote),
    images: (quote.media?.photos ?? []).map((p) => p.url).filter(Boolean),
    video: quote.media?.videos?.[0] ? { poster: quote.media.videos[0].thumbnail_url ?? null } : null,
  };
}

// An X Article (long-form post): its title, the start of its text and its cover.
function articleOf(article) {
  if (!article?.title) return null;
  const excerpt = String(article.preview_text ?? "").replace(/\s+/g, " ").trim();
  return { id: article.id ?? null, title: article.title, excerpt, cover: article.cover_media?.media_info?.original_img_url ?? null };
}

export async function fetchFx(id) {
  const response = await fetch(`${API}${encodeURIComponent(id)}`);
  if (!response.ok) throw new Error(`FxTwitter ${response.status}`);
  const { tweet } = await response.json();
  if (!tweet) throw new Error("FxTwitter: no post");
  const media = tweet.media ?? {};
  const videos = (media.videos ?? []).map((v) => ({
    url: bestVariant(v),
    poster: v.thumbnail_url ?? null,
    duration: v.duration ?? null,
    gif: v.type === "gif",
  })).filter((v) => v.url);
  const photos = (media.photos ?? []).map((p) => p.url).filter(Boolean);
  // `text` has the real addresses; `raw_text.text` still has t.co links (an Article post is only one).
  return {
    text: tweet.text ?? "",
    photos,
    videos,
    author: tweet.author,
    links: linksOf(tweet),
    quote: quoteOf(tweet.quote),
    article: articleOf(tweet.article),
    date: isoDate(tweet),
  };
}

// What to change on a saved post. Never removes what X's page gave.
export function mergeFx(tweet, fx) {
  const patch = { fx: { at: new Date().toISOString(), v: FX_VERSION } };
  if (fx.text && fx.text.length > (tweet.text ?? "").length) patch.text = fx.text;
  if (fx.videos.length) {
    patch.videos = fx.videos;
    patch.video = { poster: fx.videos[0].poster ?? tweet.video?.poster ?? null, url: fx.videos[0].url, duration: fx.videos[0].duration };
  }
  if (fx.photos.length && !(tweet.images ?? []).length) patch.images = fx.photos;
  const known = new Set((tweet.links ?? []).map((l) => l.url));
  const newLinks = (fx.links ?? []).filter((l) => !known.has(l.url));
  if (newLinks.length) patch.links = [...(tweet.links ?? []), ...newLinks];
  // X's page reads the quote without its address: FxTwitter's copy wins, the page fills its gaps.
  if (fx.quote) patch.quote = { ...pick(tweet.quote), ...pick(fx.quote), author: { ...pick(tweet.quote?.author), ...pick(fx.quote.author) } };
  if (fx.article) patch.article = fx.article;
  if (fx.author?.avatar_url && !tweet.author?.avatar) patch.author = { ...tweet.author, avatar: fx.author.avatar_url };
  if (!tweet.date && fx.date) patch.date = fx.date;
  return patch;
}

// The non-empty fields of an object (empty strings and empty lists count as missing).
function pick(object) {
  return Object.fromEntries(Object.entries(object ?? {}).filter(([, v]) => v != null && v !== "" && !(Array.isArray(v) && !v.length)));
}
