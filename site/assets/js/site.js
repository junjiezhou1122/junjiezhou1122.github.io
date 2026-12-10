const menuButton = document.querySelector(".menu-toggle");
const menu = document.getElementById("site-nav");
menuButton.addEventListener("click", () => {
  const open = menuButton.getAttribute("aria-expanded") !== "true";
  menuButton.setAttribute("aria-expanded", String(open));
  menu.toggleAttribute("data-open", open);
  menuButton.focus();
});
document.querySelector(".site-header").addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
    menuButton.setAttribute("aria-expanded", "false");
    menu.removeAttribute("data-open");
    menuButton.focus();
  }
});

const dialog = document.getElementById("wechat-qr-dialog");
if (dialog) {
  const closeButton = document.getElementById("wechat-dialog-close");
  const trigger = document.querySelector('.contact-icons a[href="#wechat-qr-dialog"]');
  const qrCode = dialog.querySelector("img[data-src]");

  if (
    !(dialog instanceof HTMLDialogElement) ||
    !(closeButton instanceof HTMLButtonElement) ||
    !(trigger instanceof HTMLAnchorElement) ||
    !(qrCode instanceof HTMLImageElement) ||
    !qrCode.dataset.src
  ) {
    throw new Error("WeChat dialog initialization failed: required elements are missing.");
  }

  trigger.addEventListener("click", (event) => {
    event.preventDefault();
    if (!qrCode.getAttribute("src")) qrCode.src = qrCode.dataset.src;
    dialog.showModal();
  });

  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => trigger.focus());

  dialog.addEventListener("click", (event) => {
    const bounds = dialog.getBoundingClientRect();
    const clickedInside =
      event.clientX >= bounds.left && event.clientX <= bounds.right && event.clientY >= bounds.top && event.clientY <= bounds.bottom;
    if (!clickedInside) dialog.close();
  });
}

const giscusHost = document.getElementById("giscus_thread");
const giscusStub = giscusHost?.querySelector("script[data-src]");
if (giscusHost && giscusStub) {
  let loaded = false;
  const loadGiscus = () => {
    if (loaded) return;
    loaded = true;
    const script = document.createElement("script");
    script.src = giscusStub.dataset.src;
    script.async = true;
    script.crossOrigin = "anonymous";
    for (const attr of giscusStub.attributes) {
      if (attr.name.startsWith("data-") && attr.name !== "data-src") script.setAttribute(attr.name, attr.value);
    }
    giscusStub.replaceWith(script);
  };
  if (location.hash === "#giscus_thread" || !("IntersectionObserver" in window)) {
    loadGiscus();
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          loadGiscus();
        }
      },
      { rootMargin: "600px 0px" }
    );
    observer.observe(giscusHost);
  }
}
