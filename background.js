chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  fetch("http://127.0.0.1:9595/download", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: msg.url }),
  })
    .then((r) => r.json())
    .then((d) => sendResponse({ ok: true, ...d }))
    .catch((e) => sendResponse({ ok: false, error: String(e) }));
  return true; // keep the channel open for the async response
});
