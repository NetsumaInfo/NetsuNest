// Fills a saved post from FxTwitter's open API (api.fxtwitter.com, github.com/FxEmbed/FxEmbed):
// the real video files (X's page only exposes a blob), the full text of long posts, and the
// photos at full size. X's page stays the first source; this only adds what it lacks.

const API = "https://api.fxtwitter.com/status/";

function bestVariant(video) {
  // FxTwitter gives `url` (best mp4) and sometimes `variants`; keep the mp4 with the highest bitrate.
  const mp4s = (video.variants ?? []).filter((v) => (v.content_type ?? v.type ?? "").includes("mp4") && v.url);
  mp4s.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
  return video.url ?? mp4s[0]?.url ?? null;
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
  return { text: tweet.raw_text?.text ?? tweet.text ?? "", photos, videos, author: tweet.author };
}

// What to change on a saved post. Never removes what X's page gave.
export function mergeFx(tweet, fx) {
  const patch = { fx: { at: new Date().toISOString() } };
  if (fx.text && fx.text.length > (tweet.text ?? "").length) patch.text = fx.text;
  if (fx.videos.length) {
    patch.videos = fx.videos;
    patch.video = { poster: fx.videos[0].poster ?? tweet.video?.poster ?? null, url: fx.videos[0].url, duration: fx.videos[0].duration };
  }
  if (fx.photos.length && !(tweet.images ?? []).length) patch.images = fx.photos;
  return patch;
}
