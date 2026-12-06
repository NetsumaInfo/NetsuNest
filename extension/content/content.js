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

  // Errors stay until closed: each one asks for something (reload the page, try again).
  const toast = (text) => NestPicker.notice(text, { dark: isDarkPage(), tone: "error", closable: true });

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
