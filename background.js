const ALLOWED_PATHS = ["/download", "/formats"];

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!ALLOWED_PATHS.includes(msg.path)) {
    sendResponse({ ok: false, error: "bad path" });
    return;
  }
  fetch("http://127.0.0.1:9595" + msg.path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(msg.body),
  })
    .then(async (r) => ({ ok: r.ok, ...(await r.json()) }))
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: String(e) }));
  return true; // keep the channel open for the async response
});
