// Intercepts the "Download" item in YouTube Music's "..." menu and sends the
// song's URL to the local yt-dlp server.
//
// The menu popup is detached from the song row, so we remember which row's
// "..." button was clicked last and read the song link from that row.

// Hide the Premium badge on the Download menu item
const style = document.createElement("style");
style.textContent = `
ytmusic-menu-service-item-download-renderer .primary-entry-badge-icon {
  display: none !important;
}
`;
document.documentElement.appendChild(style);

const ROW_SELECTOR = [
  "ytmusic-responsive-list-item-renderer",
  "ytmusic-player-queue-item",
  "ytmusic-two-row-item-renderer",
  "ytmusic-multi-row-list-item-renderer",
].join(",");

let lastWatchUrl = null; // most recent /watch URL (the currently playing song)
let pending = { fromRow: false, url: null };

setInterval(() => {
  if (location.pathname.startsWith("/watch")) lastWatchUrl = location.href;
}, 500);

function toast(text) {
  const t = document.createElement("div");
  t.textContent = text;
  Object.assign(t.style, {
    position: "fixed", bottom: "90px", left: "24px", zIndex: 999999,
    background: "#222", color: "#fff", padding: "12px 18px",
    borderRadius: "8px", font: "14px Roboto, sans-serif",
    boxShadow: "0 2px 10px rgba(0,0,0,.4)",
  });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function rowWatchUrl(row) {
  const a = row.querySelector('a[href*="watch?v="]');
  return a ? new URL(a.getAttribute("href"), location.origin).href : null;
}

function currentSongUrl() {
  return location.pathname.startsWith("/watch") ? location.href : lastWatchUrl;
}

document.addEventListener(
  "click",
  (e) => {
    const path = e.composedPath().filter((el) => el instanceof HTMLElement);

    // 1) A "..." menu button was clicked: remember which song it belongs to
    if (path.some((el) => el.tagName === "YTMUSIC-MENU-RENDERER")) {
      const row = path.find((el) => el.matches(ROW_SELECTOR));
      pending = row
        ? { fromRow: true, url: rowWatchUrl(row) }
        : { fromRow: false, url: null }; // player bar / player page -> current song
      return;
    }

    // 2) The Download menu item was clicked: hijack it
    if (
      !path.some(
        (el) => el.tagName === "YTMUSIC-MENU-SERVICE-ITEM-DOWNLOAD-RENDERER"
      )
    ) {
      return;
    }

    e.preventDefault();
    e.stopImmediatePropagation();

    const url = pending.fromRow ? pending.url : currentSongUrl();
    if (!url) {
      toast("Couldn't identify the song for this menu.");
      return;
    }

    chrome.runtime.sendMessage({ url }, (res) => {
      if (res && res.ok && res.status === "started") {
        toast("Download started ✔");
      } else {
        toast("Download failed: is server.py running?");
      }
    });
  },
  true // capture phase, so we run before YouTube Music's handlers
);

// Hide the "Upgrade" entry in the sidebar
function hideUpgrade() {
  document.querySelectorAll("ytmusic-guide-entry-renderer").forEach((el) => {
    const title = el.querySelector(".title");
    if (title && title.textContent.trim() === "Upgrade") {
      el.style.display = "none";
    }
  });
}

let hideScheduled = false;
new MutationObserver(() => {
  if (hideScheduled) return;
  hideScheduled = true;
  requestAnimationFrame(() => {
    hideScheduled = false;
    hideUpgrade();
  });
}).observe(document.documentElement, { childList: true, subtree: true });
