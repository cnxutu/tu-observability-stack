(() => {
  const fallbackCopy = (text) => {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    ta.remove();
    return ok;
  };

  document.querySelectorAll(".code-block").forEach((block) => {
    const pre = block.querySelector("pre");
    const btn = block.querySelector(".copy-btn");
    if (!pre || !btn) return;
    btn.addEventListener("click", async () => {
      const text = pre.innerText;
      let ok = false;
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          ok = true;
        }
      } catch {
        ok = false;
      }
      if (!ok) ok = fallbackCopy(text);
      const original = btn.textContent;
      btn.textContent = ok ? "已复制" : "复制失败";
      window.setTimeout(() => {
        btn.textContent = original;
      }, 1400);
    });
  });
})();
