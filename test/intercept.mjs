// Serves the copy of X to every tab of the test browser, the ones the extension opens itself
// included (Playwright's own routes do not reach those). Raw CDP over the browser's WebSocket,
// with Fetch enabled on the browser target itself, so every request of every tab is caught.
// `state.signedIn` decides whether x.com/i/bookmarks redirects to X's bookmarks (/i/history,
// as X does now) or to its login page.

export async function interceptX({ port, fixture, image }) {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const send = (method, params = {}, sessionId) => ws.send(JSON.stringify({ id: ++id, method, params, ...(sessionId ? { sessionId } : {}) }));
  const state = { signedIn: true, served: [] };
  const b64 = (buf) => Buffer.from(buf).toString("base64");

  function answer(url) {
    const { hostname, pathname } = new URL(url);
    // FxTwitter: a real video for the video post of the fixture, nothing for the others.
    if (hostname === "api.fxtwitter.com") {
      const video = pathname.endsWith("/1867000000000000003");
      const body = video
        ? { code: 200, tweet: { id: "1867000000000000003", text: "", media: { videos: [{ url: "https://video.twimg.com/ext_tw_video/1/pu/vid/720x720/clip.mp4", thumbnail_url: "https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/VIDTHUMB.jpg", duration: 12.5, type: "video" }] } } }
        : { code: 404, message: "NOT_FOUND" };
      return { responseCode: video ? 200 : 404, responseHeaders: [{ name: "Content-Type", value: "application/json" }], body: b64(JSON.stringify(body)) };
    }
    if (hostname === "video.twimg.com") return { responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "video/mp4" }], body: b64(Buffer.alloc(2048, 7)) };
    if (hostname === "pbs.twimg.com") return { responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "image/png" }], body: b64(image) };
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
