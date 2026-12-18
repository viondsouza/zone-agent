// Zone Agent background worker: talks to the local analysis server and raises desktop alerts.
const DEFAULT_SERVER = "http://localhost:8000";
const COOLDOWN_MS = 15 * 60 * 1000;

async function serverBase() {
  const { serverUrl } = await chrome.storage.local.get("serverUrl");
  return (serverUrl || DEFAULT_SERVER).replace(/\/+$/, "");
}

async function getJSON(url, opts) {
  let r;
  try {
    r = await fetch(url, opts);
  } catch {
    return { error: "offline" };
  }
  let j = {};
  try { j = await r.json(); } catch { /* non-JSON */ }
  if (!r.ok) return { error: j.error || `Server error ${r.status}` };
  return j;
}

// Fire an alert only if it is new: different type, or > 0.5 ATR from the last one of that type,
// or older than the cooldown. The first analysis of a chart only primes the memory.
async function gate(ticker, analysis) {
  const key = "gate:" + ticker;
  const store = await chrome.storage.session.get(key);
  const primed = key in store;
  const now = Date.now();
  let sent = (store[key] || []).filter((s) => now - s.t < COOLDOWN_MS);
  const fresh = [];
  for (const a of analysis.alerts || []) {
    if (sent.some((s) => s.type === a.type && Math.abs(s.price - a.price) < 0.5 * analysis.atr)) continue;
    sent.push({ type: a.type, price: a.price, t: now });
    fresh.push(a);
  }
  await chrome.storage.session.set({ [key]: sent });
  return primed ? fresh : [];
}

async function notify(ticker, alerts) {
  const { notify = true } = await chrome.storage.local.get("notify");
  if (!notify) return;
  for (const a of alerts) {
    chrome.notifications.create({
      type: "basic",
      iconUrl: "icon128.png",
      title: `${ticker} · Zone Agent`,
      message: a.msg,
      priority: a.level === "high" ? 2 : 1,
    });
  }
}

async function handle(msg) {
  const base = await serverBase();
  if (msg.type === "analyze") {
    const { ticker, exchange, interval, price } = msg.ctx;
    const qs = new URLSearchParams({ ticker, exchange: exchange || "", interval: interval || "1h" });
    if (price) qs.set("price", String(price));
    const j = await getJSON(`${base}/api/tv?${qs}`);
    if (j.error) return j;
    j.newAlerts = await gate(ticker, j.analysis);
    if (j.newAlerts.length) notify(ticker, j.newAlerts);
    return j;
  }
  if (msg.type === "setups") {
    const { ticker, exchange, interval, price } = msg.ctx;
    const qs = new URLSearchParams({ ticker, exchange: exchange || "", interval: interval || "1h" });
    if (price) qs.set("price", String(price));
    return getJSON(`${base}/api/setups?${qs}`);
  }
  if (msg.type === "decide") {
    return getJSON(`${base}/api/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(msg.body),
    });
  }
  if (msg.type === "notify") {
    const { notify = true } = await chrome.storage.local.get("notify");
    if (notify) chrome.notifications.create({ type: "basic", iconUrl: "icon128.png", title: msg.title, message: msg.message, priority: 2 });
    return { ok: true };
  }
  if (msg.type === "ask") {
    return getJSON(`${base}/api/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(msg.body),
    });
  }
  return { error: "unknown message" };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handle(msg).then(sendResponse, (e) => sendResponse({ error: String(e?.message || e) }));
  return true; // async response
});

// Clicking the toolbar icon opens TradingView if you're not on it.
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.url || !tab.url.includes("tradingview.com/chart")) {
    chrome.tabs.create({ url: "https://www.tradingview.com/chart/" });
  }
});
