// Listens for clicks on X's own bookmark button. X still saves the bookmark as usual;
// NetsuNest keeps its own copy and opens the folder picker next to the button.
(() => {
  const { t } = NestI18n;
  chrome.storage.local.get("settings").then(({ settings }) => NestI18n.setLanguage(settings?.lang));
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.settings) NestI18n.setLanguage(changes.settings.newValue?.lang);
  });

  function isDarkPage() {
    const [r, g, b] = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? [255, 255, 255]).map(Number);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
  }

  function toast(text) {
    const box = document.createElement("div");
    box.setAttribute("data-netsunest", "toast");
    box.setAttribute("role", "status");
    box.textContent = text;
    Object.assign(box.style, {
      position: "fixed", bottom: "24px", left: "50%", transform: "translateX(-50%)", zIndex: 2147483647,
      background: "#c9822b", color: "#fff", padding: "10px 16px", borderRadius: "999px",
      font: "600 14px system-ui, sans-serif", boxShadow: "0 4px 16px rgba(0,0,0,.25)",
    });
    document.documentElement.append(box);
    setTimeout(() => box.remove(), 3500);
  }

  async function onBookmark(button) {
    const article = button.closest("article");
    const tweet = article && NestExtract.extractTweet(article);
    if (!tweet) {
      toast(t("content.unreadable"));
      return;
    }
    try {
      await NestPicker.send({ type: "saveTweet", tweet });
      await NestPicker.open({ tweetId: tweet.id, anchor: button.getBoundingClientRect(), anchorEl: button, dark: isDarkPage() });
    } catch (error) {
      // Happens after the extension is reloaded: this tab still runs the old script.
      toast(/context invalidated/i.test(error.message) ? t("content.reload") : `NetsuNest: ${error.message}`);
    }
  }

  document.addEventListener(
    "click",
    (event) => {
      const button = event.target.closest?.("[data-testid='bookmark']");
      if (button) onBookmark(button);
    },
    true,
  );
})();
