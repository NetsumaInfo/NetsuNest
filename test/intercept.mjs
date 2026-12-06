// Serves the copy of X to every tab of the test browser, the ones the extension opens itself
// included (Playwright's own routes do not reach those). Raw CDP over the browser's WebSocket,
// with Fetch enabled on the browser target itself, so every request of every tab is caught.
// `state.signedIn` decides whether x.com/i/bookmarks redirects to X's bookmarks (/i/history,
// as X does now) or to its login page.

const FX = {
  "1867000000000000003": { id: "1867000000000000003", text: "", media: { videos: [{ url: "https://video.twimg.com/ext_tw_video/1/pu/vid/720x720/clip.mp4", thumbnail_url: "https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/VIDTHUMB.jpg", duration: 12.5, type: "video" }] } },
  "1867000000000000004": {
    id: "1867000000000000004",
    url: "https://x.com/netsuforge/status/1867000000000000004",
    text: "Réponse à Ada : on a sorti un petit outil pour ça.\n\nCode : https://github.com/netsuma/forge\nDoc : https://developer.mozilla.org/fr/docs/Web/API/File_System_API",
    raw_text: {
      text: "Réponse à Ada : on a sorti un petit outil pour ça.\n\nCode : https://t.co/gh4\nDoc : https://t.co/doc4",
      facets: [
        { type: "url", indices: [58, 75], original: "https://t.co/gh4", replacement: "https://github.com/netsuma/forge", display: "github.com/netsuma/forge" },
        { type: "url", indices: [82, 100], original: "https://t.co/doc4", replacement: "https://developer.mozilla.org/fr/docs/Web/API/File_System_API", display: "developer.mozilla.org/fr/docs/We…" },
      ],
    },
    author: { name: "Netsu Forge", screen_name: "netsuforge", avatar_url: "https://pbs.twimg.com/profile_images/104/forge_200x200.png" },
    created_timestamp: 1796458500,
    quote: {
      id: "1866999999999999990",
      url: "https://x.com/ada_dev/status/1866999999999999990",
      text: "Quelqu'un connaît un outil pour ranger ses signets X dans des dossiers ? Les miens partent dans tous les sens.",
      author: { name: "Ada Dev", screen_name: "ada_dev", avatar_url: "https://pbs.twimg.com/profile_images/105/ada_200x200.png" },
      created_timestamp: 1796413200,
      media: { photos: [{ type: "photo", url: "https://pbs.twimg.com/media/QUOTEIMG.png", width: 1200, height: 675 }] },
    },
  },
  "1867000000000000005": {
    id: "1867000000000000005",
    url: "https://x.com/lecture/status/1867000000000000005",
    text: "",
    raw_text: { text: "https://t.co/art5", display_text_range: [0, 17], facets: [] },
    author: { name: "Carnet de lecture", screen_name: "lecture", avatar_url: null },
    created_timestamp: 1796281200,
    article: {
      id: "1867000000000000099",
      title: "Ranger ses lectures sans y passer sa vie",
      preview_text: "Trois habitudes simples pour garder ce qu'on lit sur X.\nLa première : un dossier par projet, pas par sujet.\n \n \nLa deuxième",
      created_at: "2026-12-03T07:00:00.000Z",
      cover_media: { id: "1", media_id: "1", media_key: "3_1", media_info: { __typename: "ApiImage", original_img_url: "https://pbs.twimg.com/media/ARTCOVER.jpg", original_img_width: 1600, original_img_height: 640 } },
      content: { blocks: [], entityMap: [] },
      media_entities: [],
    },
  },
};

// `imageFor(url)`, optional: { type, body } for a picture of pbs.twimg.com (the README shots draw
// their own), or null for the default `image`.
export async function interceptX({ port, fixture, image, imageFor }) {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const send = (method, params = {}, sessionId) => ws.send(JSON.stringify({ id: ++id, method, params, ...(sessionId ? { sessionId } : {}) }));
  const state = { signedIn: true, served: [] };
  const b64 = (buf) => Buffer.from(buf).toString("base64");

  function answer(url) {
    const { hostname, pathname } = new URL(url);
    // FxTwitter, shaped like api.fxtwitter.com/status/<id> (checked 2026-12-06): a video for post 3,
    // a quoted post and url facets for post 4, an X Article for post 5, nothing for the others.
    if (hostname === "api.fxtwitter.com") {
      const id = pathname.split("/").pop();
      const tweet = FX[id];
      const body = tweet ? { code: 200, message: "OK", tweet } : { code: 404, message: "NOT_FOUND" };
      return { responseCode: tweet ? 200 : 404, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: b64(JSON.stringify(body)) };
    }
    if (hostname === "video.twimg.com") return { responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "video/mp4" }], body: b64(Buffer.alloc(2048, 7)) };
    if (hostname === "pbs.twimg.com") {
      const own = imageFor?.(url);
      return { responseCode: 200, responseHeaders: [{ name: "Content-Type", value: own?.type ?? "image/png" }], body: b64(own?.body ?? image) };
    }
    if (pathname === "/i/bookmarks") {
      return { responseCode: 302, responseHeaders: [{ name: "Location", value: state.signedIn ? "https://x.com/i/history" : "https://x.com/i/flow/login" }], body: "" };
    }
    return { responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }], body: b64(fixture) };
  }

  // The extension's service worker fetches through its own target: attach to it and catch there too.
  const patterns = [{ urlPattern: "https://x.com/*", requestStage: "Request" }, { urlPattern: "https://pbs.twimg.com/*", requestStage: "Request" }, { urlPattern: "https://api.fxtwitter.com/*", requestStage: "Request" }, { urlPattern: "https://video.twimg.com/*", requestStage: "Request" }];
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === "Target.targetCreated" && msg.params.targetInfo.type === "service_worker") {
      send("Target.attachToTarget", { targetId: msg.params.targetInfo.targetId, flatten: true });
    }
    if (msg.method === "Target.attachedToTarget" && msg.params.targetInfo.type === "service_worker") {
      send("Fetch.enable", { patterns }, msg.params.sessionId);
    }
    if (msg.method !== "Fetch.requestPaused") return;
    const { requestId, request } = msg.params;
    state.served.push(request.url);
    send("Fetch.fulfillRequest", { requestId, ...answer(request.url) }, msg.sessionId);
  };
  send("Fetch.enable", { patterns });
  send("Target.setDiscoverTargets", { discover: true });
  return { state, close: () => ws.close() };
}
