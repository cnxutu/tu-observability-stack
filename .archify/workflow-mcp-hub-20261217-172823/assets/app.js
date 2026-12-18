(() => {
  const SCROLL_KEY = "tu-observability-diagram-index-scroll";
  const LAST_KEY = "tu-observability-diagram-last";
  const cards = Array.from(document.querySelectorAll("a[data-diagram]"));

  const read = (key) => {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  };

  const write = (key, value) => {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      // file:// or restricted storage: navigation still works without scroll memory.
    }
  };

  const restoreScroll = () => {
    const saved = read(SCROLL_KEY);
    if (saved === null) return;
    const top = Number(saved);
    if (!Number.isFinite(top) || top <= 0) return;
    window.requestAnimationFrame(() => window.scrollTo(0, top));
  };

  const last = read(LAST_KEY);
  if (last) {
    cards.forEach((card) => {
      if (card.dataset.diagram === last) card.classList.add("last-visited");
    });
  }

  cards.forEach((card) => {
    card.addEventListener("click", () => {
      write(SCROLL_KEY, String(window.scrollY));
      write(LAST_KEY, card.dataset.diagram || "");
    });
  });

  restoreScroll();
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) restoreScroll();
  });
})();
