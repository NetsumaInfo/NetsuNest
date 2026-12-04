// Runs only in the tab NetsuNest opens on x.com/i/bookmarks#netsunest-import. Scrolls the
// bookmarks list and sends every post it reads. X lists bookmarks newest first, so once a long
// run of posts is already known, the older ones are too, and it stops.
(() => {
  if (location.pathname !== "/i/bookmarks" || location.hash !== "#netsunest-import") return;

  const KNOWN_RUN_TO_STOP = 25; // posts in a row already in the library
  const IDLE_ROUNDS_TO_STOP = 6; // scrolls in a row with nothing new on the page
  const PAUSE_MS = 1200;
  const MAX_ROUNDS = 400;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = new Set();

  function badge(text) {
    let box = document.querySelector("[data-netsunest=import]");
    if (!box) {
      box = document.createElement("div");
      box.setAttribute("data-netsunest", "import");
      box.setAttribute("role", "status");
      Object.assign(box.style, {
        position: "fixed", top: "12px", left: "50%", transform: "translateX(-50%)", zIndex: 2147483647,
        background: "#c9822b", color: "#fff", padding: "8px 14px", borderRadius: "999px", font: "600 14px system-ui, sans-serif",
      });
      document.documentElement.append(box);
    }
    box.textContent = text;
  }

  async function run() {
    const { settings } = await chrome.storage.local.get("settings");
    NestI18n.setLanguage(settings?.lang);
    await sleep(2500); // let X draw the first posts
    let added = 0;
    let knownRun = 0;
    let idle = 0;
    for (let round = 0; round < MAX_ROUNDS && idle < IDLE_ROUNDS_TO_STOP && knownRun < KNOWN_RUN_TO_STOP; round++) {
      const fresh = [];
      for (const article of document.querySelectorAll("article")) {
        const tweet = NestExtract.extractTweet(article);
        if (tweet && !seen.has(tweet.id)) {
          seen.add(tweet.id);
          fresh.push(tweet);
        }
      }
      if (fresh.length) {
        idle = 0;
        const response = await chrome.runtime.sendMessage({ type: "saveTweets", tweets: fresh });
        const result = response?.result ?? { added: 0 };
        added += result.added;
        knownRun = result.added > 0 ? 0 : knownRun + fresh.length;
      } else {
        idle++;
      }
      badge(NestI18n.t("content.import", { count: seen.size }));
      window.scrollBy(0, window.innerHeight * 0.9);
      await sleep(PAUSE_MS);
    }
    badge(NestI18n.t("content.importDone", { added }));
    await chrome.runtime.sendMessage({ type: "importDone", added, seen: seen.size });
  }

  run().catch((error) => chrome.runtime.sendMessage({ type: "importDone", added: 0, seen: seen.size, error: error.message }));
})();
