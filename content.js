// Hooks the Download buttons on YouTube Music (mp3) and YouTube (video, with a
// quality picker) and hands the work to the local yt-dlp server.

const IS_MUSIC = location.hostname === "music.youtube.com";
const MENU_ID = "ytdl-quality-menu";

function toast(text) {
  const t = document.createElement("div");
  t.textContent = text;
  Object.assign(t.style, {
    position: "fixed", bottom: IS_MUSIC ? "90px" : "24px", left: "24px",
    zIndex: 999999, background: "#222", color: "#fff", padding: "12px 18px",
    borderRadius: "8px", font: "14px Roboto, sans-serif",
    boxShadow: "0 2px 10px rgba(0,0,0,.4)",
  });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function send(path, body) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ path, body }, (res) => {
      resolve(chrome.runtime.lastError ? { ok: false } : res || { ok: false });
    });
  });
}

/* ───────────────────────── YouTube Music ───────────────────────── */

const MUSIC_ROW_SELECTOR = [
  "ytmusic-responsive-list-item-renderer",
  "ytmusic-player-queue-item",
  "ytmusic-two-row-item-renderer",
  "ytmusic-multi-row-list-item-renderer",
].join(",");

let lastWatchUrl = null; // most recent /watch URL (the currently playing song)
let musicPending = { fromRow: false, url: null };

function musicRowUrl(row) {
  const a = row.querySelector('a[href*="watch?v="]');
  return a ? new URL(a.getAttribute("href"), location.origin).href : null;
}

function musicCurrentUrl() {
  return location.pathname.startsWith("/watch") ? location.href : lastWatchUrl;
}

function onMusicClick(e) {
  const path = e.composedPath().filter((el) => el instanceof HTMLElement);

  // a "..." menu button was clicked: remember which song it belongs to
  if (path.some((el) => el.tagName === "YTMUSIC-MENU-RENDERER")) {
    const row = path.find((el) => el.matches(MUSIC_ROW_SELECTOR));
    musicPending = row
      ? { fromRow: true, url: musicRowUrl(row) }
      : { fromRow: false, url: null }; // player bar / player page -> current song
    return;
  }

  if (
    !path.some(
      (el) => el.tagName === "YTMUSIC-MENU-SERVICE-ITEM-DOWNLOAD-RENDERER"
    )
  ) {
    return;
  }

  e.preventDefault();
  e.stopImmediatePropagation();

  const url = musicPending.fromRow ? musicPending.url : musicCurrentUrl();
  if (!url) {
    toast("Couldn't identify the song for this menu.");
    return;
  }
  send("/download", { url }).then((res) => {
    toast(
      res.ok && res.status === "started"
        ? "Download started ✔"
        : "Download failed: is server.py running?"
    );
  });
}

function setupMusicExtras() {
  // Hide the Premium badge on the Download menu item
  const style = document.createElement("style");
  style.textContent = `
    ytmusic-menu-service-item-download-renderer .primary-entry-badge-icon {
      display: none !important;
    }
  `;
  document.documentElement.appendChild(style);

  // Hide the "Upgrade" entry in the sidebar
  function hideUpgrade() {
    document.querySelectorAll("ytmusic-guide-entry-renderer").forEach((el) => {
      const title = el.querySelector(".title");
      if (title && title.textContent.trim() === "Upgrade") {
        el.style.display = "none";
      }
    });
  }
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      hideUpgrade();
    });
  }).observe(document.documentElement, { childList: true, subtree: true });

  setInterval(() => {
    if (location.pathname.startsWith("/watch")) lastWatchUrl = location.href;
  }, 500);
}

/* ─────────────────────────── YouTube ─────────────────────────── */

const CARD_SELECTOR = [
  "yt-lockup-view-model",
  "ytd-compact-video-renderer",
  "ytd-video-renderer",
  "ytd-grid-video-renderer",
  "ytd-playlist-panel-video-renderer",
  "ytd-rich-grid-media", // older-style home cards
  "ytd-rich-item-renderer", // home grid wrapper (fallback)
].join(",");

let ytPending = { fromCard: false, url: null };

function cleanWatchUrl(id) {
  return `https://www.youtube.com/watch?v=${id}`;
}

// Find the video link in a card: href first, then the content-id-<id> class
function cardUrl(card) {
  const a = card.querySelector('a[href*="/watch?v="]');
  if (a) {
    const id = new URL(a.href, location.origin).searchParams.get("v");
    if (id) return cleanWatchUrl(id);
  }
  const s = card.querySelector('a[href^="/shorts/"]');
  if (s) return location.origin + s.getAttribute("href").split("?")[0];
  const marked = card.querySelector('[class*="content-id-"]');
  if (marked) {
    const m = (marked.getAttribute("class") || "").match(/content-id-([\w-]{11})/);
    if (m) return cleanWatchUrl(m[1]);
  }
  return null;
}

function ytCurrentUrl() {
  if (location.pathname.startsWith("/watch")) {
    const v = new URLSearchParams(location.search).get("v");
    return v ? cleanWatchUrl(v) : null;
  }
  if (location.pathname.startsWith("/shorts/")) {
    return location.origin + location.pathname;
  }
  return null;
}

function qualityLabel(h) {
  if (h >= 4320) return "8K (4320p)";
  if (h >= 2160) return "4K (2160p)";
  return h + "p";
}

function menuButton(text) {
  const b = document.createElement("button");
  b.textContent = text;
  Object.assign(b.style, {
    display: "block", width: "100%", textAlign: "left", background: "transparent",
    color: "#fff", border: "none", padding: "9px 12px", borderRadius: "6px",
    cursor: "pointer", font: "14px Roboto, sans-serif",
  });
  b.onmouseenter = () => (b.style.background = "rgba(255,255,255,.14)");
  b.onmouseleave = () => (b.style.background = "transparent");
  return b;
}

async function showQualityMenu(url, x, y) {
  const menu = document.createElement("div");
  menu.id = MENU_ID;
  Object.assign(menu.style, {
    position: "fixed", zIndex: 999999, width: "240px", maxHeight: "340px",
    overflowY: "auto", background: "#212121", color: "#fff", padding: "8px",
    borderRadius: "12px", boxShadow: "0 4px 24px rgba(0,0,0,.6)",
    font: "14px Roboto, sans-serif",
    left: Math.max(8, Math.min(x, innerWidth - 256)) + "px",
    top: Math.max(8, Math.min(y, innerHeight - 360)) + "px",
  });

  const heading = document.createElement("div");
  heading.textContent = "Download quality";
  Object.assign(heading.style, { fontWeight: "500", padding: "6px 12px 2px" });
  const sub = document.createElement("div");
  Object.assign(sub.style, {
    fontSize: "12px", color: "#aaa", padding: "0 12px 6px",
    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
  });
  const body = document.createElement("div");
  body.textContent = "Loading qualities…";
  body.style.padding = "6px 12px";
  menu.append(heading, sub, body);
  document.body.appendChild(menu);

  const res = await send("/formats", { url });
  if (!menu.isConnected) return; // closed while loading

  body.textContent = "";
  body.style.padding = "0";
  if (!res.ok || !res.heights || !res.heights.length) {
    body.textContent = "Couldn't load qualities. Is server.py running?";
    body.style.padding = "6px 12px";
    return;
  }
  sub.textContent = res.title || "";

  res.heights.forEach((h, i) => {
    const b = menuButton(qualityLabel(h) + (i === 0 ? "  (best)" : ""));
    b.onclick = async () => {
      menu.remove();
      const r = await send("/download", { url, height: h });
      toast(
        r.ok && r.status === "started"
          ? `Downloading ${qualityLabel(h)} (or best below) …`
          : "Download failed: is server.py running?"
      );
    };
    body.appendChild(b);
  });
}

function onYouTubeClick(e) {
  const path = e.composedPath().filter((el) => el instanceof HTMLElement);

  // clicking anywhere outside our menu closes it
  const open = document.getElementById(MENU_ID);
  if (open && !path.includes(open)) open.remove();

  // 1) a card's "More actions" button: remember which video it belongs to
  const isTrigger = path.some((el) => {
    const label = el.getAttribute("aria-label");
    return label === "More actions" || label === "Action menu";
  });
  if (isTrigger) {
    const card = path.find((el) => el.matches(CARD_SELECTOR));
    ytPending = card
      ? { fromCard: true, url: cardUrl(card) }
      : { fromCard: false, url: null }; // the watch page's own menu -> current video
    return;
  }

  // 2) a Download button (main button or menu item)
  const mainButton = path.some(
    (el) => el.tagName === "YTD-DOWNLOAD-BUTTON-RENDERER"
  );
  const menuItem = path.some(
    (el) =>
      el.tagName === "YT-DOWNLOAD-LIST-ITEM-VIEW-MODEL" ||
      el.tagName === "YTD-MENU-SERVICE-ITEM-DOWNLOAD-RENDERER"
  );
  if (!mainButton && !menuItem) return;

  e.preventDefault();
  e.stopImmediatePropagation();

  const url = !mainButton && ytPending.fromCard ? ytPending.url : ytCurrentUrl();
  if (!url) {
    toast("Couldn't identify the video for this menu.");
    return;
  }

  // dismiss YouTube's own popup (it stays open since we ate the click)
  if (menuItem && !mainButton) {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape", code: "Escape", keyCode: 27, which: 27, bubbles: true,
      })
    );
  }
  showQualityMenu(url, e.clientX, e.clientY);
}

/* ───────────────────────────── boot ───────────────────────────── */

document.addEventListener(
  "keydown",
  (e) => {
    if (e.isTrusted && e.key === "Escape") {
      const m = document.getElementById(MENU_ID);
      if (m) m.remove();
    }
  },
  true
);

if (IS_MUSIC) setupMusicExtras();
document.addEventListener("click", IS_MUSIC ? onMusicClick : onYouTubeClick, true);
