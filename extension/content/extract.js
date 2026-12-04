// Reads a tweet out of X's page. X changes its markup often: every selector lives here,
// keyed on data-testid attributes, which are the most stable part of the page.
(() => {
  const STATUS_RE = /^\/([^/]+)\/status\/(\d+)/;

  function statusLink(article) {
    // The permalink is the link wrapping the tweet's <time>.
    const timeLink = article.querySelector("a[href*='/status/'] time")?.closest("a");
    const match = timeLink && new URL(timeLink.href).pathname.match(STATUS_RE);
    if (match) return { handle: match[1], id: match[2], date: timeLink.querySelector("time")?.dateTime ?? null };
    const page = location.pathname.match(STATUS_RE);
    return page ? { handle: page[1], id: page[2], date: article.querySelector("time")?.dateTime ?? null } : null;
  }

  // Keeps emoji (rendered as <img alt>) and line breaks, which innerText alone loses.
  function readText(node) {
    if (!node) return "";
    let out = "";
    const walk = (n) => {
      if (n.nodeType === Node.TEXT_NODE) out += n.textContent;
      else if (n.nodeName === "IMG") out += n.alt ?? "";
      else if (n.nodeName === "BR") out += "\n";
      else n.childNodes.forEach(walk);
    };
    walk(node);
    return out.replace(/…$/, "").trim();
  }

  function readLinks(textNode, article) {
    const links = [];
    const seen = new Set();
    const add = (url, label) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      links.push({ url, label: label || url });
    };
    for (const a of textNode?.querySelectorAll("a[href]") ?? []) {
      const label = a.textContent.replace(/…$/, "").trim();
      if (label.startsWith("@") || label.startsWith("#") || label.startsWith("$")) continue;
      // X shows the real address as the link text; the href is a t.co redirect.
      const expanded = /^https?:\/\//.test(label) ? label : null;
      add(expanded ?? a.href, label);
    }
    for (const a of article.querySelectorAll("[data-testid='card.wrapper'] a[href]")) {
      const label = a.textContent.trim().split("\n")[0];
      add(a.href, label);
    }
    return links;
  }

  function bestImageUrl(src) {
    try {
      const url = new URL(src);
      if (url.hostname !== "pbs.twimg.com") return src;
      url.searchParams.set("name", "orig");
      return url.toString();
    } catch {
      return src;
    }
  }

  function readAuthor(article, fallbackHandle) {
    const block = article.querySelector("[data-testid='User-Name']");
    const handle = block?.textContent.match(/@([A-Za-z0-9_]{1,15})/)?.[1] ?? fallbackHandle;
    const name = block ? readText(block.querySelector("span")) || handle : handle;
    return { name, handle };
  }

  // The first tweetText in the article is the tweet itself; a quoted tweet comes after.
  function extractTweet(article) {
    const link = statusLink(article);
    if (!link) return null;
    const textNode = article.querySelector("[data-testid='tweetText']");
    const images = [...article.querySelectorAll("[data-testid='tweetPhoto'] img")]
      .map((img) => bestImageUrl(img.src))
      .filter((src) => src.startsWith("https://pbs.twimg.com/media/"));
    const video = article.querySelector("[data-testid='videoPlayer'] video, [data-testid='tweetPhoto'] video");
    const author = readAuthor(article, link.handle);
    return {
      id: link.id,
      url: `https://x.com/${author.handle}/status/${link.id}`,
      author,
      text: readText(textNode),
      links: readLinks(textNode, article),
      images: [...new Set(images)],
      video: video ? { poster: video.poster || null } : null,
      date: link.date,
    };
  }

  globalThis.NestExtract = { extractTweet };
})();
