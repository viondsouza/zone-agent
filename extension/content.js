// Zone Agent panel for TradingView. Reads the chart you're on (ticker, exchange, timeframe,
// live price) and shows a trade signal, zones, trend, alerts and an AI analyst. Uses no indicator slot.
(() => {
  if (window.__zoneAgent) return;
  window.__zoneAgent = true;

  const REFRESH_MS = 15000;
  const POLL_MS = 1500;
  let ctx = null;          // { ticker, exchange, interval, price }
  let data = null;         // last /api/tv response
  let override = null;     // manual ticker override
  let chat = [];           // [{role, content}] for the current ticker
  let lastFetch = 0;
  let seq = 0;             // newest request id; older responses are ignored
  let tab = "signal";      // signal | levels | ask | journal
  const openDetails = new Set(["why"]); // which collapsible sections are open
  // Trade plan
  const PLAN_MS = 60000;
  let plan = null;         // /api/setups response for the current chart
  let planKey = "", lastPlan = 0;
  let verdict = null;      // /api/decide response (AI decision) for the current chart
  let deciding = false, decideStart = 0;
  let prefs = { news: true, screen: true, onePerDay: false, balance: "", riskPct: "", dailyLossR: "2", cooldownMin: "60", maxTrades: "3" };
  let trade = null;        // tracked trade {date, ticker, interval, s, status, ...}
  let journal = [];        // closed trades (editable)
  let editingId = null;    // journal entry open in the editor
  let jFilter = "all";     // journal filter
  let asking = false;      // an AI question is in flight

  // ------------------------------------------------------------ read the chart
  const leafText = (root, sel) =>
    [...root.querySelectorAll(sel)].filter((e) => e.children.length === 0).map((e) => e.textContent.trim()).filter(Boolean);

  function readChart() {
    const title = document.title || "";
    const symBtn = document.querySelector("#header-toolbar-symbol-search");
    let ticker = (symBtn?.innerText || "").split("\n")[0].trim() || title.split(" ")[0] || "";
    let interval = (document.querySelector("#header-toolbar-intervals")?.innerText || "").split("\n")[0].trim();
    if (/^\d+M$/.test(interval)) interval = "1w"; // months -> weekly is the closest we have
    let exchange = "";
    const legend = document.querySelector('[class*="legendMainSourceWrapper"]');
    if (legend) {
      const titles = leafText(legend, '[class*="title-"]'); // [description, interval, exchange, ...]
      if (titles.length >= 3) exchange = titles[2];
    }
    const m = title.match(/\s([\d,]+(?:\.\d+)?)/);
    const price = m ? parseFloat(m[1].replace(/,/g, "")) : null;
    if (override) ticker = override;
    return ticker ? { ticker: ticker.toUpperCase(), exchange, interval: interval || "1h", price } : null;
  }

  // ------------------------------------------------------------ panel shell
  const host = document.createElement("div");
  host.id = "zone-agent-host";
  host.style.cssText = "position:fixed;top:88px;right:64px;z-index:2147483000;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
  <style>
    :host { all: initial; }
    .wrap {
      --bg: #12161d; --bg2: #191f28; --bg3: #212935; --line: #273140; --text: #e3e8ee; --sub: #9aa6b4; --mute: #6c7888;
      --green: #22ab94; --red: #f23645; --amber: #f5a524; --blue: #2962ff; --blue-soft: #2962ff22;
      --green-soft: #22ab941c; --red-soft: #f236451c; --shadow: 0 16px 48px rgba(0,0,0,.5);
    }
    .wrap.light {
      --bg: #ffffff; --bg2: #f4f6f9; --bg3: #e9edf2; --line: #e0e4ea; --text: #131722; --sub: #4c5566; --mute: #7d8795;
      --green: #089981; --red: #e5283a; --amber: #c77c00; --blue-soft: #2962ff14; --green-soft: #0899811a; --red-soft: #e5283a14;
      --shadow: 0 16px 48px rgba(20,30,50,.18);
    }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif; }
    .num { font-variant-numeric: tabular-nums; }
    .panel { width: var(--w, 360px); min-width: 320px; max-width: 560px; max-height: calc(100vh - 110px); display: flex; flex-direction: column;
      background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 14px; box-shadow: var(--shadow);
      font-size: 13px; line-height: 1.4; overflow: hidden; resize: horizontal; }

    /* header */
    .head { padding: 10px 12px 0; cursor: move; user-select: none; background: var(--bg); }
    .hrow { display: flex; align-items: center; gap: 8px; }
    .brand { width: 22px; height: 22px; border-radius: 6px; background: linear-gradient(135deg, #2962ff, #22ab94); color: #fff;
      display: grid; place-items: center; font-size: 12px; font-weight: 800; flex: none; }
    .sym { font-weight: 700; font-size: 14px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sym:hover { color: var(--blue); }
    .meta { color: var(--mute); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
    .ibtn { background: none; border: 0; color: var(--mute); cursor: pointer; width: 26px; height: 26px; border-radius: 6px; font-size: 15px; display: grid; place-items: center; flex: none; }
    .ibtn:hover { background: var(--bg3); color: var(--text); }
    .prow { display: flex; align-items: baseline; gap: 10px; margin: 6px 0 8px; }
    .bigprice { font-size: 24px; font-weight: 700; letter-spacing: -.3px; }
    .tpill { margin-left: auto; padding: 3px 9px; border-radius: 999px; font-size: 12px; font-weight: 650; white-space: nowrap; }
    .tpill.up { background: var(--green-soft); color: var(--green); } .tpill.down { background: var(--red-soft); color: var(--red); }
    .tpill.flat { background: var(--bg3); color: var(--sub); }
    .tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--line); margin: 0 -12px; padding: 0 8px; }
    .tab { flex: 1; background: none; border: 0; color: var(--mute); font-size: 12.5px; font-weight: 600; padding: 8px 4px 9px; cursor: pointer;
      border-bottom: 2px solid transparent; margin-bottom: -1px; position: relative; }
    .tab:hover { color: var(--text); }
    .tab.on { color: var(--text); border-bottom-color: var(--blue); }
    .tab .badge { position: absolute; top: 5px; margin-left: 3px; width: 7px; height: 7px; border-radius: 50%; background: var(--amber); }

    /* body */
    .body { overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 12px; scrollbar-width: thin; }
    .body > *, .sec > *, .verdict > *, .opt > *, .trade > *, .card > * { flex-shrink: 0; }
    .sec { display: flex; flex-direction: column; gap: 8px; }
    .h { font-size: 11px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; color: var(--mute); display: flex; align-items: center; gap: 6px; }
    .h .r { margin-left: auto; text-transform: none; letter-spacing: 0; font-weight: 500; }
    .card { background: var(--bg2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .muted { color: var(--mute); } .sub { color: var(--sub); } .small { font-size: 11.5px; }
    .up { color: var(--green); } .down { color: var(--red); } .flat { color: var(--sub); } .warn { color: var(--amber); }
    b { font-weight: 650; }

    /* controls */
    .toggles { display: flex; gap: 6px; flex-wrap: wrap; }
    .tog { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px; border: 1px solid var(--line);
      background: var(--bg); color: var(--sub); font-size: 12px; font-weight: 600; cursor: pointer; }
    .tog i { width: 8px; height: 8px; border-radius: 50%; background: var(--bg3); border: 1px solid var(--mute); }
    .tog.on { border-color: var(--blue); color: var(--text); background: var(--blue-soft); }
    .tog.on i { background: var(--blue); border-color: var(--blue); }
    .btn { font: inherit; font-size: 13px; font-weight: 650; border-radius: 9px; border: 1px solid var(--line); background: var(--bg2); color: var(--text);
      padding: 9px 12px; cursor: pointer; width: 100%; }
    .btn:hover { background: var(--bg3); }
    .btn.primary { background: var(--blue); border-color: var(--blue); color: #fff; }
    .btn.primary:hover { filter: brightness(1.1); }
    .btn.buy { background: var(--green); border-color: var(--green); color: #fff; } .btn.sell { background: var(--red); border-color: var(--red); color: #fff; }
    .btn.ghost { background: none; }
    .btn:disabled { opacity: .5; cursor: not-allowed; filter: none; }
    input { font: inherit; font-size: 13px; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--text); padding: 8px 10px; width: 100%; min-width: 0; }
    input:focus { outline: none; border-color: var(--blue); }

    /* decision */
    .verdict { border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--line); background: var(--bg2); position: relative; overflow: hidden; }
    .verdict::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--mute); }
    .verdict.LONG { background: linear-gradient(180deg, var(--green-soft), var(--bg2) 60%); border-color: color-mix(in srgb, var(--green) 45%, var(--line)); }
    .verdict.LONG::before { background: var(--green); }
    .verdict.SHORT { background: linear-gradient(180deg, var(--red-soft), var(--bg2) 60%); border-color: color-mix(in srgb, var(--red) 45%, var(--line)); }
    .verdict.SHORT::before { background: var(--red); }
    .vtop { display: flex; align-items: center; gap: 12px; }
    .vside { font-size: 26px; font-weight: 800; letter-spacing: .5px; line-height: 1; }
    .vlabel { font-size: 11.5px; color: var(--sub); margin-top: 4px; }
    .gauge { margin-left: auto; position: relative; width: 58px; height: 58px; flex: none; }
    .gauge span { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; font-weight: 750; font-size: 15px; line-height: 1; }
    .gauge small { display: block; font-size: 9px; font-weight: 600; color: var(--mute); margin-top: 2px; letter-spacing: .3px; }
    .headline { font-weight: 600; font-size: 13.5px; line-height: 1.45; }
    .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .tile { background: var(--bg); border: 1px solid var(--line); border-radius: 9px; padding: 7px 10px; min-width: 0;
      display: grid; grid-template-columns: auto 1fr; grid-template-rows: auto auto; column-gap: 8px; align-items: baseline; }
    .tile label { font-size: 10.5px; font-weight: 700; color: var(--mute); text-transform: uppercase; letter-spacing: .4px; grid-row: 1; }
    .tile em { font-style: normal; font-size: 11px; color: var(--mute); white-space: nowrap; text-align: right; grid-row: 1; }
    .tile b { grid-column: 1 / -1; font-size: 15px; font-weight: 700; margin-top: 1px; white-space: nowrap; }
    .tile.sl b { color: var(--red); } .tile.tp b { color: var(--green); }
    .stats { display: flex; gap: 6px; flex-wrap: wrap; }
    .stat { padding: 3px 8px; border-radius: 6px; background: var(--bg3); font-size: 11.5px; color: var(--sub); white-space: nowrap; }
    .stat b { color: var(--text); }
    details { border-top: 1px solid var(--line); padding-top: 8px; }
    summary { cursor: pointer; list-style: none; font-weight: 650; font-size: 12.5px; color: var(--sub); display: flex; align-items: center; gap: 6px; }
    summary::-webkit-details-marker { display: none; }
    summary::before { content: "›"; display: inline-block; width: 10px; font-size: 15px; line-height: 1; color: var(--mute); transition: transform .15s; }
    details[open] > summary::before { transform: rotate(90deg); }
    summary .cnt { margin-left: auto; font-weight: 500; color: var(--mute); font-size: 11.5px; }
    ul.list { margin: 6px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; }
    ul.list li { padding-left: 14px; position: relative; line-height: 1.45; }
    ul.list li::before { content: ""; position: absolute; left: 3px; top: 7px; width: 5px; height: 5px; border-radius: 50%; background: var(--mute); }
    ul.list.good li::before { background: var(--green); } ul.list.bad li::before { background: var(--amber); }
    .imp { display: inline-block; font-size: 10px; font-weight: 700; text-transform: uppercase; padding: 1px 5px; border-radius: 4px; margin-right: 4px; letter-spacing: .3px; }
    .imp.bullish, .imp.low { background: var(--green-soft); color: var(--green); }
    .imp.bearish, .imp.high { background: var(--red-soft); color: var(--red); }
    .imp.neutral, .imp.medium { background: var(--bg3); color: var(--sub); }
    .imp.medium { color: var(--amber); }
    .prose { white-space: pre-wrap; margin-top: 6px; color: var(--sub); line-height: 1.5; }
    a { color: var(--blue); text-decoration: none; } a:hover { text-decoration: underline; }
    .loading { display: flex; gap: 10px; align-items: center; }
    .spin { width: 16px; height: 16px; border: 2px solid var(--bg3); border-top-color: var(--blue); border-radius: 50%; animation: sp .8s linear infinite; flex: none; }
    @keyframes sp { to { transform: rotate(360deg); } }
    .steps { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; }
    .steps div { font-size: 12px; color: var(--mute); } .steps div.on { color: var(--text); } .steps div.done { color: var(--green); }

    /* setup options */
    .opt { background: var(--bg2); border: 1px solid var(--line); border-radius: 12px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
    .opt.pick { border-color: var(--amber); box-shadow: 0 0 0 1px color-mix(in srgb, var(--amber) 40%, transparent); }
    .otop { display: flex; align-items: center; gap: 8px; }
    .side { font-size: 11px; font-weight: 800; padding: 3px 8px; border-radius: 6px; letter-spacing: .5px; color: #fff; flex: none; }
    .side.buy { background: var(--green); } .side.sell { background: var(--red); } .side.none { background: var(--mute); }
    .otitle { font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .otitle small { font-weight: 500; color: var(--mute); font-size: 11.5px; margin-left: 4px; }
    .pickflag { margin-left: auto; font-size: 10.5px; font-weight: 700; color: var(--amber); white-space: nowrap; }
    .wr { display: flex; align-items: center; gap: 8px; }
    .wr .bar { flex: 1; height: 6px; border-radius: 3px; background: var(--bg3); overflow: hidden; }
    .wr .bar i { display: block; height: 100%; border-radius: 3px; }
    .wr b { font-size: 13px; min-width: 34px; text-align: right; }

    .grade { font-size: 11px; font-weight: 800; width: 20px; height: 20px; border-radius: 6px; display: grid; place-items: center; flex: none; }
    .grade.A { background: var(--green); color: #fff; } .grade.B { background: var(--blue); color: #fff; } .grade.C { background: var(--bg3); color: var(--sub); } .grade.D { background: var(--red); color: #fff; }
    .edge { display: flex; gap: 10px; align-items: center; padding: 9px 11px; border-radius: 10px; background: var(--bg2); border: 1px solid var(--line); font-size: 12px; }
    .edge.D { border-color: color-mix(in srgb, var(--red) 50%, var(--line)); background: var(--red-soft); }
    .edge .grade { width: 26px; height: 26px; font-size: 13px; }
    .exitplan { font-size: 12px; background: var(--bg); border: 1px dashed var(--line); border-radius: 8px; padding: 6px 9px; color: var(--sub); }
    .exitplan b { color: var(--text); }
    .sess { font-size: 11.5px; padding: 5px 9px; border-radius: 8px; background: var(--bg3); color: var(--sub); }
    .sess.weak { background: color-mix(in srgb, var(--amber) 14%, var(--bg2)); color: var(--amber); }
    .guard { display: flex; flex-direction: column; gap: 6px; padding: 9px 11px; border-radius: 10px; background: var(--bg2); border: 1px solid var(--line); font-size: 12px; }
    .guard.block { border-color: color-mix(in srgb, var(--red) 50%, var(--line)); background: var(--red-soft); }
    .gbar { height: 5px; border-radius: 3px; background: var(--bg3); overflow: hidden; } .gbar i { display: block; height: 100%; background: var(--red); }
    .blocked { text-align: center; font-size: 12px; font-weight: 600; color: var(--red); padding: 8px; border-radius: 9px; background: var(--red-soft); }

    /* trade tracker */
    .trade { border: 1px solid var(--blue); background: var(--blue-soft); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
    .track { position: relative; height: 26px; margin: 2px 4px 0; }
    .track .rail { position: absolute; left: 0; right: 0; top: 11px; height: 4px; border-radius: 2px;
      background: linear-gradient(90deg, var(--red) 0%, var(--red) var(--e), var(--green) var(--e), var(--green) 100%); opacity: .55; }
    .track .mk { position: absolute; top: 4px; width: 2px; height: 18px; background: var(--text); border-radius: 1px; transform: translateX(-1px); }
    .track .dot { position: absolute; top: 6px; width: 14px; height: 14px; border-radius: 50%; background: var(--blue); border: 2px solid var(--bg); transform: translateX(-7px); box-shadow: 0 0 0 2px var(--blue); }
    .track-l { display: flex; justify-content: space-between; font-size: 10.5px; color: var(--mute); margin: 0 0 -4px; }
    .status { display: inline-flex; align-items: center; gap: 6px; font-weight: 650; }
    .status i { width: 8px; height: 8px; border-radius: 50%; background: var(--amber); }
    .status.active i { background: var(--blue); box-shadow: 0 0 0 3px var(--blue-soft); }
    .status.won i { background: var(--green); } .status.lost i { background: var(--red); }

    /* levels */
    .trend-bar { height: 8px; border-radius: 4px; background: var(--bg3); position: relative; }
    .trend-bar i { position: absolute; top: 0; bottom: 0; border-radius: 4px; }
    .trend-bar b { position: absolute; left: 50%; top: -3px; bottom: -3px; width: 2px; background: var(--mute); border-radius: 1px; }
    .mtf { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    .mtf div { background: var(--bg); border: 1px solid var(--line); border-radius: 9px; padding: 6px; text-align: center; }
    .mtf label { display: block; font-size: 10.5px; color: var(--mute); font-weight: 650; }
    .mtf b { font-size: 13px; }
    .near { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .near div { background: var(--bg2); border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; }
    .near label { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; }
    .near b { display: block; font-size: 13.5px; margin: 2px 0; }
    .zrow { display: grid; grid-template-columns: 4px 1fr auto auto; gap: 10px; align-items: center; padding: 7px 8px; border-radius: 8px; cursor: pointer; }
    .zrow:hover { background: var(--bg2); }
    .zrow .c { height: 26px; border-radius: 2px; }
    .zrow .k { font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; }
    .zrow .st { width: 38px; height: 5px; border-radius: 3px; background: var(--bg3); overflow: hidden; }
    .zrow .st i { display: block; height: 100%; background: var(--sub); }
    .here { display: flex; align-items: center; gap: 8px; font-size: 11.5px; font-weight: 700; color: var(--blue); padding: 2px 8px; }
    .here::before, .here::after { content: ""; flex: 1; border-top: 1px dashed var(--blue); }
    .alert { padding: 8px 10px; border-radius: 9px; background: var(--bg2); border-left: 3px solid var(--amber); font-size: 12.5px; }
    .alert.high { border-left-color: var(--red); }
    .alert time { color: var(--mute); font-size: 11px; margin-right: 6px; }
    svg text { font-family: inherit; }

    /* chat */
    .chat { display: flex; flex-direction: column; gap: 10px; }
    .msg { padding: 9px 12px; border-radius: 14px; white-space: pre-wrap; line-height: 1.55; max-width: 90%; font-size: 13px; }
    .msg.user { background: var(--blue); color: #fff; align-self: flex-end; border-bottom-right-radius: 4px; }
    .msg.assistant { background: var(--bg2); border: 1px solid var(--line); border-bottom-left-radius: 4px; align-self: flex-start; }
    .msg.err { background: var(--red-soft); color: var(--red); align-self: flex-start; }
    .who { font-size: 10.5px; font-weight: 700; color: var(--mute); letter-spacing: .4px; text-transform: uppercase; margin-bottom: -4px; }
    .who.r { align-self: flex-end; }
    .chips { display: flex; gap: 6px; flex-wrap: wrap; }
    .chip { padding: 6px 10px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg); color: var(--sub); font: inherit; font-size: 12px; cursor: pointer; }
    .chip:hover { border-color: var(--blue); color: var(--text); }
    .chip:disabled { opacity: .5; cursor: default; }
    .askbar { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px 8px; border-top: 1px solid var(--line); background: var(--bg); }
    .composer { display: flex; align-items: flex-end; gap: 6px; border: 1px solid var(--line); border-radius: 12px; background: var(--bg2); padding: 6px 6px 6px 10px; }
    .composer:focus-within { border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-soft); }
    textarea { font: inherit; font-size: 13px; color: var(--text); background: transparent; border: 0; outline: none; resize: none; width: 100%; min-width: 0; line-height: 1.45; padding: 4px 0; max-height: 120px; }
    .sendbtn { flex: none; width: 30px; height: 30px; border-radius: 9px; border: 0; background: var(--blue); color: #fff; font-size: 16px; font-weight: 800; cursor: pointer; }
    .sendbtn:disabled { background: var(--bg3); color: var(--mute); cursor: default; }
    .hint { font-size: 10.5px; color: var(--mute); padding-left: 2px; }

    /* journal */
    .hero { background: var(--bg2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 6px; }
    .hero label { font-size: 10.5px; color: var(--mute); font-weight: 700; text-transform: uppercase; letter-spacing: .4px; }
    .hero .big { font-size: 26px; font-weight: 750; letter-spacing: -.4px; line-height: 1.1; }
    .hero svg { display: block; width: 100%; height: 54px; }
    .kpis { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
    .kpi { background: var(--bg2); border: 1px solid var(--line); border-radius: 10px; padding: 8px 10px; }
    .kpi label { font-size: 10.5px; color: var(--mute); font-weight: 700; text-transform: uppercase; letter-spacing: .4px; }
    .kpi b { display: block; font-size: 16px; margin-top: 1px; }
    .kpi span { font-size: 11px; color: var(--mute); }
    .lesson { display: flex; gap: 9px; align-items: flex-start; font-size: 12.5px; line-height: 1.45; padding: 8px 10px; border-radius: 10px; background: var(--bg2); border: 1px solid var(--line); }
    .lesson i { font-style: normal; flex: none; width: 20px; height: 20px; border-radius: 6px; display: grid; place-items: center; font-size: 12px; font-weight: 800; }
    .lesson.good i { background: var(--green-soft); color: var(--green); } .lesson.bad i { background: var(--red-soft); color: var(--red); } .lesson.info i { background: var(--blue-soft); color: var(--blue); }
    .bkt { display: grid; grid-template-columns: 1fr auto auto auto; gap: 4px 10px; font-size: 12px; align-items: center; }
    .bkt .hd { font-size: 10.5px; color: var(--mute); font-weight: 700; text-transform: uppercase; letter-spacing: .3px; }
    .jbar { display: flex; gap: 6px; align-items: center; }
    .seg { display: inline-flex; background: var(--bg2); border: 1px solid var(--line); border-radius: 9px; padding: 2px; gap: 2px; }
    .seg button { font: inherit; font-size: 11.5px; font-weight: 600; border: 0; background: none; color: var(--sub); padding: 4px 9px; border-radius: 7px; cursor: pointer; }
    .seg button.on { background: var(--bg); color: var(--text); box-shadow: 0 1px 2px rgba(0,0,0,.2); }
    .addbtn { margin-left: auto; width: auto; padding: 5px 10px; font-size: 12px; }
    .jcard { border: 1px solid var(--line); border-radius: 11px; background: var(--bg2); overflow: hidden; }
    .jhead { display: grid; grid-template-columns: 4px 1fr auto; gap: 10px; padding: 9px 10px 9px 0; cursor: pointer; align-items: center; }
    .jhead:hover { background: var(--bg3); }
    .jhead .bar { align-self: stretch; border-radius: 0 3px 3px 0; background: var(--mute); }
    .jcard.won .bar { background: var(--green); } .jcard.lost .bar { background: var(--red); } .jcard.skipped { opacity: .62; }
    .jl1 { display: flex; align-items: center; gap: 6px; min-width: 0; white-space: nowrap; }
    .jl1 .side { font-size: 9.5px; padding: 2px 5px; }
    .jl2 { font-size: 11.5px; color: var(--mute); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .jamt { text-align: right; } .jamt b { display: block; font-size: 14px; } .jamt span { font-size: 11px; color: var(--mute); }
    .tag { display: inline-block; font-size: 10.5px; padding: 1px 6px; border-radius: 5px; background: var(--bg3); color: var(--sub); margin-right: 3px; }
    .tag.bad { background: var(--red-soft); color: var(--red); } .tag.good { background: var(--green-soft); color: var(--green); }
    .editor { border-top: 1px solid var(--line); padding: 10px; display: flex; flex-direction: column; gap: 9px; background: var(--bg); }
    .editor .grid { display: grid; grid-template-columns: 1.35fr 1fr 1fr; gap: 6px; }
    .editor input[type=date] { padding: 6px 4px; font-size: 12px; }
    .editor label { display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; font-weight: 700; color: var(--mute); text-transform: uppercase; letter-spacing: .3px; min-width: 0; }
    .editor input, .editor select { padding: 6px 8px; font-size: 12.5px; }
    select { font: inherit; border-radius: 9px; border: 1px solid var(--line); background: var(--bg); color: var(--text); width: 100%; }
    .editor textarea { border: 1px solid var(--line); border-radius: 9px; padding: 7px 9px; background: var(--bg2); min-height: 54px; }
    .editor textarea:focus { border-color: var(--blue); }
    .res { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
    .res button { font: inherit; font-size: 12px; font-weight: 650; padding: 6px 4px; border-radius: 8px; border: 1px solid var(--line); background: var(--bg2); color: var(--sub); cursor: pointer; }
    .res button.on.won { background: var(--green); border-color: var(--green); color: #fff; }
    .res button.on.lost { background: var(--red); border-color: var(--red); color: #fff; }
    .res button.on.be { background: var(--sub); border-color: var(--sub); color: var(--bg); }
    .res button.on.skipped { background: var(--bg3); border-color: var(--mute); color: var(--text); }
    .tagpick { display: flex; flex-wrap: wrap; gap: 5px; }
    .tagpick button { font: inherit; font-size: 11.5px; padding: 4px 8px; border-radius: 999px; border: 1px solid var(--line); background: var(--bg2); color: var(--sub); cursor: pointer; }
    .tagpick button.on { border-color: var(--blue); background: var(--blue-soft); color: var(--text); }
    .row2 { display: flex; gap: 6px; } .row2 .btn { padding: 7px 10px; }
    .btn.danger { color: var(--red); background: none; } .btn.danger:hover { background: var(--red-soft); }

    /* footer, settings, collapsed pill */
    .foot { display: flex; align-items: center; gap: 7px; padding: 7px 12px; border-top: 1px solid var(--line); color: var(--mute); font-size: 11.5px; }
    .foot .st { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; }
    .ldot { width: 7px; height: 7px; border-radius: 50%; background: var(--mute); flex: none; }
    .ldot.live { background: var(--green); box-shadow: 0 0 0 3px var(--green-soft); } .ldot.err { background: var(--red); }
    .settings { display: none; padding: 12px; border-top: 1px solid var(--line); gap: 8px; flex-direction: column; background: var(--bg2); }
    .settings.open { display: flex; }
    .settings label { font-size: 11.5px; color: var(--sub); font-weight: 600; }
    .check { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--text); font-weight: 500; }
    .check input { width: auto; }
    .notice { padding: 14px; border-radius: 12px; background: color-mix(in srgb, var(--amber) 12%, var(--bg2)); border: 1px solid color-mix(in srgb, var(--amber) 35%, var(--line)); line-height: 1.6; }
    code { background: var(--bg3); padding: 1px 5px; border-radius: 4px; font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
    .pill { display: none; align-items: center; gap: 8px; background: var(--bg); color: var(--text); border: 1px solid var(--line); border-radius: 999px;
      padding: 6px 12px 6px 6px; cursor: pointer; font-weight: 650; box-shadow: var(--shadow); font-size: 12.5px; white-space: nowrap; }
    .collapsed .panel { display: none; } .collapsed .pill { display: inline-flex; }
    .skeleton { height: 70px; border-radius: 12px; background: linear-gradient(90deg, var(--bg2), var(--bg3), var(--bg2)); background-size: 200% 100%; animation: sk 1.2s linear infinite; }
    @keyframes sk { to { background-position: -200% 0; } }
  </style>
  <div class="wrap">
    <div class="pill" id="pill"><span class="brand">Z</span><span id="pillText">Zone Agent</span></div>
    <div class="panel" id="panel">
      <div class="head" id="head">
        <div class="hrow">
          <span class="brand">Z</span>
          <span class="sym" id="sym" title="Click to analyse a different symbol">—</span>
          <span class="meta" id="meta"></span>
          <button class="ibtn" id="refresh" title="Refresh now">↻</button>
          <button class="ibtn" id="gear" title="Settings">⚙</button>
          <button class="ibtn" id="min" title="Minimise">–</button>
        </div>
        <div class="prow"><span class="bigprice num" id="live">—</span><span class="tpill flat" id="tpill">—</span></div>
        <div class="tabs" id="tabs">
          <button class="tab" data-t="signal">Signal</button>
          <button class="tab" data-t="levels">Levels</button>
          <button class="tab" data-t="ask">Ask AI</button>
          <button class="tab" data-t="journal">Journal</button>
        </div>
      </div>
      <div class="settings" id="settings">
        <label>Analysis server URL</label>
        <input id="server" placeholder="http://localhost:8000" />
        <label>Position sizing (optional)</label>
        <div style="display:flex;gap:6px"><input id="balance" placeholder="Account balance" /><input id="riskPct" placeholder="Risk % per trade" /></div>
        <label>Risk guards</label>
        <div style="display:flex;gap:6px"><input id="dailyLossR" placeholder="Daily loss limit (R)" title="Stop trading for the day after losing this many R" /><input id="maxTrades" placeholder="Max trades / day" /><input id="cooldownMin" placeholder="Pause after loss (min)" title="Minutes to wait after a losing trade" /></div>
        <label class="check"><input type="checkbox" id="notify" /> Desktop notifications</label>
        <button class="btn primary" id="saveSettings">Save</button>
      </div>
      <div class="body" id="body"><div class="skeleton"></div><div class="skeleton"></div></div>
      <div class="askbar" id="askbar" style="display:none">
        <div class="composer"><textarea id="q" rows="1" placeholder="Ask about this chart…"></textarea>
          <button class="sendbtn" id="send" title="Send (Enter)" aria-label="Send">↑</button></div>
        <div class="hint">Enter to send · Shift+Enter for a new line</div>
      </div>
      <div class="foot"><span class="ldot" id="dot"></span><span class="st" id="status">Starting…</span></div>
    </div>
  </div>`;
  document.documentElement.appendChild(host);
  const $ = (id) => root.getElementById(id);
  const wrap = root.querySelector(".wrap");

  // ------------------------------------------------------------ helpers
  const fmt = (x) => {
    if (x == null || isNaN(x)) return "—";
    const a = Math.abs(x), d = a >= 1000 ? 2 : a >= 50 ? 3 : a >= 1 ? 5 : 6;
    return x.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const sgn = (x, d = 1) => `${x > 0 ? "+" : ""}${(+x).toFixed(d)}`;
  const cls = (s) => (s >= 25 ? "up" : s <= -25 ? "down" : "flat");
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const pct = (p) => `${Math.round(p * 100)}%`;
  // Minimal, safe markdown for AI text: escape first, then **bold**, *italic*, headings and bullets.
  const md = (t) => esc(t)
    .replace(/^#{1,4}\s*(.+)$/gm, "<b>$1</b>")
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*(?!\s)([^*\n]+?)\*(?!\*)/g, "$1<i>$2</i>")
    .replace(/^\s*[-*•]\s+/gm, "• ");
  const COLORS = { resistance: "242,54,69", support: "34,171,148", supply: "245,124,0", demand: "41,98,255" };
  const KIND = { resistance: "Resistance", support: "Support", supply: "Supply", demand: "Demand" };
  const SETUP_NAME = { pullback: "Trend pullback", breakout: "Breakout retest", range: "Range fade" };
  const livePrice = () => ctx?.price || data?.analysis?.price;
  const TIMEOUT = { ask: 150000, decide: 260000 };
  const send = (msg) => new Promise((res) => {
    const t = setTimeout(() => res({ error: "The server took too long to answer. Try again." }), TIMEOUT[msg.type] || 60000);
    const done = (r) => { clearTimeout(t); res(r); };
    try {
      chrome.runtime.sendMessage(msg, (r) => {
        const le = chrome.runtime.lastError?.message || "";
        done(r || { error: /context invalidated|Receiving end/i.test(le) ? "The extension was updated. Refresh this TradingView tab." : le || "No response from the extension." });
      });
    } catch (e) { done({ error: "The extension was updated. Refresh this TradingView tab." }); }
  });
  function setStatus(text, state) { $("status").textContent = text; $("dot").className = "ldot " + (state || ""); }
  const syncTheme = () => wrap.classList.toggle("light", document.documentElement.classList.contains("theme-light"));
  const winColor = (p) => (p >= 0.5 ? "var(--green)" : p >= 0.4 ? "var(--amber)" : "var(--red)");
  // "+1.25% · 47.3" distance of a level from the live price
  const away = (p) => { const l = livePrice(); if (!l) return ""; const d = p - l; return `${sgn((d / l) * 100, 2)}%`; };

  // ------------------------------------------------------------ trade plan state
  const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local time
  const isOpen = (t) => t && (t.status === "pending" || t.status === "active");
  const lockedToday = () => prefs.onePerDay && trade && trade.date === today();
  const GRADE_TIP = { D: "Grade D: this method has lost money on this market after costs. Better to skip it", A: "Grade A: this method made ≥ +0.10R per trade on this market after costs", B: "Grade B: +0.05 to +0.10R per trade on this market after costs", C: "Grade C: roughly break-even on this market. Be careful" };

  // Contract size per lot, so the size can be shown in lots as brokers quote it.
  function lotInfo() {
    const t = (ctx?.ticker || "").toUpperCase();
    if (/XAU|GOLD/.test(t)) return { per: 100, name: "lots (100 oz)" };
    if (/XAG|SILVER/.test(t)) return { per: 5000, name: "lots (5,000 oz)" };
    if (/^[A-Z]{6}$/.test(t) && !/USDT$|BTC$/.test(t)) return { per: 100000, name: "lots (100k)" };
    return null;
  }
  function sizeLine(s) {
    const bal = parseFloat(prefs.balance), rp = parseFloat(prefs.riskPct);
    if (!(bal > 0 && rp > 0)) return `<span class="stat">Set balance & risk % in ⚙ for size</span>`;
    const riskCash = (bal * rp) / 100, units = riskCash / Math.abs(s.entry - s.sl);
    const li = lotInfo();
    const size = li ? `<b>${(units / li.per).toFixed(2)}</b> ${li.name}` : `<b>${units >= 100 ? units.toFixed(0) : units >= 1 ? units.toFixed(2) : units.toPrecision(2)}</b> units`;
    return `<span class="stat">Risk <b>${riskCash.toFixed(2)}</b> (${rp}%) → ${size}${rp > 2 ? ' <b class="warn">· above 2% is aggressive</b>' : ""}</span>`;
  }

  // Risk guards: daily loss limit (in R), max trades per day, and a pause after a losing trade.
  function guard() {
    const t = today();
    const todays = journal.filter((j) => j.date === t && ["won", "lost", "be", "closed"].includes(j.result));
    const dayR = todays.reduce((a, j) => a + (j.r || 0), 0);
    const limit = parseFloat(prefs.dailyLossR) || 0;
    const maxT = prefs.onePerDay ? 1 : parseInt(prefs.maxTrades) || 0;
    const count = todays.length + (isOpen(trade) && trade.date === t ? 1 : 0);
    const lastLoss = journal.find((j) => j.result === "lost" && j.closedAt);
    const coolMs = (parseFloat(prefs.cooldownMin) || 0) * 60000;
    const coolLeft = lastLoss ? Math.max(0, lastLoss.closedAt + coolMs - Date.now()) : 0;
    let block = null;
    if (limit > 0 && dayR <= -limit) block = `Daily loss limit reached (${sgn(dayR, 2)}R). Trading is locked until tomorrow.`;
    else if (maxT > 0 && count >= maxT && !isOpen(trade)) block = prefs.onePerDay ? "1 trade per day: your next trade unlocks tomorrow." : `Max ${maxT} trades today reached. Next trade unlocks tomorrow.`;
    else if (coolLeft > 0) block = `Pause after a loss: ${Math.ceil(coolLeft / 60000)} min left. Avoid revenge trading.`;
    return { block, dayR, limit, count, maxT };
  }

  function edgeHTML() {
    const e = plan?.edge; if (!e) return "";
    const tfs = Object.entries(e.by_tf || {}).map(([tf, v]) => `${tf} ${sgn(v.exp, 2)}`).join(" · ");
    const msg = { A: "Strong market for this method", B: "Good market for this method", C: "Break-even market: be selective", D: "This method loses here after costs: better to skip" }[e.grade];
    return `<div class="edge ${e.grade}" title="All 6 setup types on 15m/1h/4h, trailing exit, after costs. In forward tests this market score predicted future results.">
      <span class="grade ${e.grade}">${e.grade}</span>
      <div><b>${msg}</b><div class="muted small num">${sgn(e.edge, 2)}R per trade over ${e.n.toLocaleString()} past trades · ${tfs}</div></div></div>`;
  }

  function guardHTML() {
    const g = guard();
    if (!g.block && !g.count && !g.dayR) return "";
    const used = g.limit > 0 ? Math.min(100, Math.max(0, (-g.dayR / g.limit) * 100)) : 0;
    return `<div class="guard ${g.block ? "block" : ""}">
      <div class="otop num"><b>Today</b><span class="${g.dayR > 0 ? "up" : g.dayR < 0 ? "down" : "muted"}">${sgn(g.dayR, 2)}R</span>
        <span class="muted" style="margin-left:auto">${g.count}${g.maxT ? ` / ${g.maxT}` : ""} trades${g.limit ? ` · limit −${g.limit}R` : ""}</span></div>
      ${g.limit ? `<div class="gbar" title="Share of today's loss limit used"><i style="width:${used}%"></i></div>` : ""}
      ${g.block ? `<div class="down"><b>${esc(g.block)}</b></div>` : ""}
    </div>`;
  }

  let takeable = []; // setups with a Take button in the current render
  function takeButton(s, label) {
    if (isOpen(trade) || lockedToday()) return "";
    const g = guard();
    if (g.block) return `<div class="blocked">🔒 ${esc(g.block)}</div>`;
    takeable.push(s);
    const long = s.direction === "long";
    return `<button class="btn ${long ? "buy" : "sell"} take" data-take="${takeable.length - 1}">${label || (long ? "Take this BUY" : "Take this SELL")}</button>`;
  }

  const tiles = (s) => `<div class="tiles num">
      <div class="tile"><label>Entry</label><b>${fmt(s.entry)}</b><em>${s.order === "market" ? "market" : away(s.entry)}</em></div>
      <div class="tile sl"><label>Stop</label><b>${fmt(s.sl)}</b><em>${away(s.sl)}</em></div>
      <div class="tile tp"><label>TP 1</label><b>${fmt(s.tp1)}</b><em>${s.rr1}R</em></div>
      <div class="tile tp"><label>TP 2</label><b>${fmt(s.tp2)}</b><em>${s.rr2}R</em></div>
    </div>`;

  const det = (key, title, count, inner) => inner ? `<details data-k="${key}" ${openDetails.has(key) ? "open" : ""}><summary>${title}${count != null ? `<span class="cnt">${count}</span>` : ""}</summary>${inner}</details>` : "";
  const list = (xs, f, kind = "") => (xs && xs.length ? `<ul class="list ${kind}">${xs.map(f).join("")}</ul>` : "");

  function gauge(p) {
    const r = 24, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, p));
    return `<div class="gauge" title="Chance the trade reaches TP1 before the stop"><svg width="58" height="58" viewBox="0 0 58 58">
      <circle cx="29" cy="29" r="${r}" fill="none" stroke="var(--bg3)" stroke-width="5"/>
      <circle cx="29" cy="29" r="${r}" fill="none" stroke="${winColor(v)}" stroke-width="5" stroke-linecap="round"
        stroke-dasharray="${c * v} ${c}" transform="rotate(-90 29 29)"/></svg>
      <span class="num"><div>${pct(v)}<small>CHANCE</small></div></span></div>`;
  }

  // ------------------------------------------------------------ SIGNAL tab
  function decidingHTML() {
    const t = (Date.now() - decideStart) / 1000;
    const steps = [["Reading your chart and indicators", 0], prefs.news ? ["Searching the latest news and events", 3] : null, ["Weighing the setups and deciding", prefs.news ? 25 : 5]].filter(Boolean);
    const cur = steps.reduce((i, s, k) => (t >= s[1] ? k : i), 0);
    return `<div class="card"><div class="loading"><span class="spin"></span><b>Analyzing ${esc(ctx?.ticker || "")}…</b><span class="muted small" style="margin-left:auto">${Math.round(t)}s</span></div>
      <div class="steps">${steps.map((s, k) => `<div class="${k < cur ? "done" : k === cur ? "on" : ""}">${k < cur ? "✓" : k === cur ? "●" : "○"} ${s[0]}</div>`).join("")}</div>
      <div class="muted small">Usually 20–60 seconds.</div></div>`;
  }

  function verdictHTML() {
    if (deciding) return decidingHTML();
    if (!verdict) return "";
    if (verdict.error && !verdict.decision) return `<div class="notice">${esc(verdict.error)}</div>`;
    const d = verdict.decision || {}, pick = d.setup_index != null ? verdict.setups?.[d.setup_index] : null;
    const kind = d.decision === "LONG" ? "LONG" : d.decision === "SHORT" ? "SHORT" : "NO_TRADE";
    const word = { LONG: "BUY", SHORT: "SELL", NO_TRADE: "NO TRADE" }[kind];
    const when = verdict.at ? new Date(verdict.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const news = list(d.news, (n) => `<li><span class="imp ${esc(n.impact)}">${esc(n.impact || "news")}</span>${esc(n.title)}${n.source ? ` <span class="muted">· ${esc(n.source)}</span>` : ""}</li>`);
    const events = list(d.events, (e) => `<li><span class="imp ${esc(e.impact)}">${esc(e.impact || "")}</span><b>${esc(e.when || "")}</b> — ${esc(e.what || "")}</li>`);
    const srcs = list((verdict.sources || []).slice(0, 6), (x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc((x.title || x.url).slice(0, 80))}</a></li>`);
    const extra = [
      d.invalidation ? `<div><b>Wrong if:</b> <span class="sub">${esc(d.invalidation)}</span></div>` : "",
      d.management ? `<div><b>Manage:</b> <span class="sub">${esc(d.management)}</span></div>` : "",
    ].join("");
    return `<div class="verdict ${kind}">
      <div class="vtop">
        <div><div class="vside ${kind === "LONG" ? "up" : kind === "SHORT" ? "down" : "flat"}">${word}</div>
          <div class="vlabel">${pick ? `Grade ${esc(pick.grade)} · ${esc(SETUP_NAME[pick.kind] || pick.kind)}` : "Stay flat for now"}${when ? ` · ${when}` : ""}${verdict.model ? ` · ${esc(verdict.model.split("/").pop())}` : ""}</div></div>
        ${typeof d.probability === "number" ? gauge(d.probability) : ""}
      </div>
      ${d.headline ? `<div class="headline">${esc(d.headline)}</div>` : ""}
      ${pick ? tiles(pick) : ""}
      ${pick ? `<div class="stats num"><span class="stat">TP1 hit <b>${pct(pick.backtest.p)}</b> of ${pick.backtest.n}</span><span class="stat">Profit/trade <b>${sgn(pick.expectancy_r, 2)}R</b></span>${sizeLine(pick)}</div>${exitHTML(pick)}${sessionHTML(pick)}` : ""}
      ${d.probability_basis ? `<div class="muted small">${esc(d.probability_basis)}</div>` : ""}
      ${pick ? takeButton(pick, prefs.onePerDay ? `Take as today's ${pick.direction === "long" ? "BUY" : "SELL"}` : null) : ""}
      ${det("why", "Why", d.reasons?.length, list(d.reasons, (x) => `<li>${esc(x)}</li>`, "good"))}
      ${det("risks", "Risks & invalidation", d.risks?.length, (list(d.risks, (x) => `<li>${esc(x)}</li>`, "bad") + (extra ? `<div class="small" style="margin-top:8px;display:flex;flex-direction:column;gap:4px">${extra}</div>` : "")) || "")}
      ${det("news", "News", d.news?.length, news)}
      ${det("events", "Upcoming events", d.events?.length, events)}
      ${det("reason", "Full reasoning", null, verdict.explanation ? `<div class="prose small">${md(verdict.explanation)}</div>` : "")}
      ${det("sources", "Sources", verdict.sources?.length, srcs)}
      ${verdict.error ? `<div class="notice small">${esc(verdict.error)}</div>` : ""}
    </div>`;
  }

  const ORDER_NAME = (s) => s.order === "market" ? "At market" : `${s.direction === "long" ? "Buy" : "Sell"} ${s.order === "stop" ? "stop" : "limit"}`;
  const PLAN_SHORT = { tp1: "All out at TP1", split: "Half at TP1, then stop to entry", trail: "Trail stop 1R behind after +1R" };
  function bestStats(s) {
    const st = s.backtest?.plans?.[s.best_plan];
    return st ? `<span class="stat" title="Profit factor (gross wins ÷ gross losses) and worst losing streak in R">PF <b>${st.pf ?? "—"}</b> · DD <b>${st.max_dd}R</b></span>` : "";
  }
  function exitHTML(s) {
    const P = s.backtest?.plans; if (!P || !s.best_plan) return "";
    const alt = Object.keys(P).filter((k) => k !== s.best_plan).map((k) => `${PLAN_SHORT[k]} ${sgn(P[k].exp, 2)}R`).join(" · ");
    return `<div class="exitplan" title="Trailing was the exit that held up best on newer data across 7 markets, so it is used for every setup. This setup's own history with each exit: ${esc(alt)}"><b>Exit:</b> ${esc(PLAN_SHORT[s.best_plan])} <span class="${P[s.best_plan].exp > 0 ? "up" : "down"}">${sgn(P[s.best_plan].exp, 2)}R</span> <span class="muted">vs ${esc(alt)}</span></div>`;
  }
  function sessionHTML(s) {
    const se = s.session; if (!se) return "";
    const now = se.now_stats;
    const best = se.best?.length ? `Best hours: ${se.best.map(esc).join(", ")}` : "";
    if (se.weak) return `<div class="sess weak">⚠ Weak right now: ${esc(se.now)} session ${sgn(now.exp, 2)}R over ${now.n} trades. ${best}</div>`;
    return `<div class="sess">Now: ${esc(se.now)}${now ? ` (${sgn(now.exp, 2)}R over ${now.n})` : ""}${best ? ` · ${best}` : ""}</div>`;
  }

  function optionCard(s, i, isPick) {
    const long = s.direction === "long", bt = s.backtest;
    const order = ORDER_NAME(s);
    return `<div class="opt ${isPick ? "pick" : ""}">
      <div class="otop"><span class="grade ${esc(s.grade)}" title="${esc(GRADE_TIP[s.grade] || "")}: ${esc(s.grade_reason || "")}">${esc(s.grade || "?")}</span>
        <span class="side ${long ? "buy" : "sell"}">${long ? "BUY" : "SELL"}</span>
        <span class="otitle">${esc(SETUP_NAME[s.kind] || s.kind)}<small>${order}</small></span>
        ${isPick ? `<span class="pickflag">★ AI PICK</span>` : `<span class="muted small" style="margin-left:auto">#${i + 1}</span>`}</div>
      ${tiles(s)}
      <div class="wr num" title="TP1 was hit before the stop in ${bt.wins} of ${bt.wins + bt.losses} similar past setups on this chart (90% range ${pct(bt.ci90[0])}–${pct(bt.ci90[1])})">
        <span class="muted small">Win rate</span><div class="bar"><i style="width:${Math.round(bt.p * 100)}%;background:${winColor(bt.p)}"></i></div>
        <b style="color:${winColor(bt.p)}">${pct(bt.p)}</b></div>
      <div class="stats num"><span class="stat">${bt.n} past trades${bt.n < 15 ? ' <b class="warn">· small sample</b>' : ""}</span>
        <span class="stat" title="Average result per trade after spread and fees, using the best exit">Profit/trade <b class="${s.expectancy_r > 0 ? "up" : "down"}">${sgn(s.expectancy_r, 2)}R</b></span>
        ${bestStats(s)}<span class="stat">Confluence <b>${s.confluence}</b></span>${sizeLine(s)}</div>
      ${exitHTML(s)}${sessionHTML(s)}
      ${det("opt" + i, "Why this setup", s.reasons.length, list(s.reasons, (x) => `<li>${esc(x)}</li>`))}
      ${takeButton(s)}
    </div>`;
  }

  function tradeHTML() {
    if (!trade) return "";
    const s = trade.s, long = s.direction === "long";
    const live = ctx?.ticker === trade.ticker ? ctx.price : null;
    const risk = Math.abs(s.entry - s.sl);
    const r = live && trade.status === "active" ? openR(live) : null;
    const label = { pending: "Waiting for entry", active: trade.half ? "In trade · half closed" : "In trade", won: "Closed in profit", lost: "Stopped out", missed: "Missed — ran to target first", expired: "Expired — entry not reached", closed: "Closed" }[trade.status];
    // progress rail from stop (left) to TP1 (right)
    const span = s.tp1 - s.sl, at = (p) => Math.max(0, Math.min(100, ((p - s.sl) / span) * 100));
    const rail = isOpen(trade) ? `<div><div class="track-l num"><span class="down">SL ${fmt(s.sl)}</span><span>Entry ${fmt(s.entry)}</span><span class="up">TP1 ${fmt(s.tp1)}</span></div>
      <div class="track" style="--e:${at(s.entry)}%"><div class="rail"></div><div class="mk" style="left:${at(s.entry)}%"></div>${live ? `<div class="dot" style="left:${at(live)}%" title="${fmt(live)}"></div>` : ""}</div></div>` : "";
    return `<div class="trade">
      <div class="otop"><span class="side ${long ? "buy" : "sell"}">${long ? "BUY" : "SELL"}</span>
        <span class="otitle">${prefs.onePerDay ? "Today's trade" : "Tracked trade"} · ${esc(trade.ticker)}<small>${esc(trade.date)}</small></span></div>
      <div class="otop"><span class="status ${esc(trade.status)}"><i></i>${label}</span>
        ${r != null ? `<b class="num ${r >= 0 ? "up" : "down"}" style="margin-left:auto;font-size:16px">${sgn(r, 2)}R</b>` : !isOpen(trade) && journal[0]?.r != null ? `<b class="num ${journal[0].r > 0 ? "up" : journal[0].r < 0 ? "down" : "muted"}" style="margin-left:auto">${sgn(journal[0].r, 2)}R</b>` : ""}</div>
      ${rail}
      ${isOpen(trade) ? `<div class="exitplan"><b>Exit plan:</b> ${esc(PLAN_SHORT[trade.plan || "tp1"])}${trade.half ? " · <span class='up'>half closed at TP1</span>" : ""} · current stop <b class="num">${fmt(trade.stop ?? s.sl)}</b></div>` : ""}
      ${isOpen(trade) ? `<div class="muted small">Tracked from your chart's price while this tab shows ${esc(trade.ticker)}. Place the real order in your broker.</div>
        <div class="row2"><button class="btn ghost" id="closeTrade">Close trade now</button><button class="btn ghost" id="skipTrade">I didn't take it</button></div>` : ""}
      ${lockedToday() && !isOpen(trade) ? `<div class="small sub">1 trade per day — your next trade unlocks tomorrow.</div>` : ""}
    </div>`;
  }

  function signalHTML() {
    takeable = [];
    const setups = plan?.setups || [];
    const pickIdx = verdict?.decision?.setup_index;
    const locked = lockedToday(), busy = isOpen(trade);
    const label = locked ? "Today's trade is taken" : busy ? "Trade in progress" : prefs.onePerDay ? "Find today's best trade" : "Analyze & decide";
    const tog = (k, t, tip) => `<button class="tog ${prefs[k] ? "on" : ""}" data-pref="${k}" title="${tip}"><i></i>${t}</button>`;
    const opts = setups.length ? setups.map((s, i) => optionCard(s, i, verdict && verdict.setups === setups && i === pickIdx)).join("")
      : plan ? `<div class="card"><div><b>No setup right now</b></div><div class="sub small">Nothing near price offers at least 1:1 reward to risk. Waiting is a position too — this list updates every minute.</div></div>`
      : `<div class="skeleton"></div>`;
    return `
      ${tradeHTML()}
      ${guardHTML()}
      ${edgeHTML()}
      <div class="sec">
        <div class="toggles">${tog("news", "News", "Search the latest news and scheduled events")}${tog("screen", "Screen", "Send a capture of your chart and its indicator values")}${tog("onePerDay", "1 trade / day", "Pick only the single best setup per day, then lock until tomorrow")}</div>
        <button class="btn primary" id="decide" ${deciding || locked || busy ? "disabled" : ""}>${label}</button>
      </div>
      ${verdictHTML()}
      <div class="sec">
        <div class="h">Trade options${plan ? `<span class="r">Bias <b class="${cls(plan.bias)}">${sgn(plan.bias, 0)}</b></span>` : ""}</div>
        ${opts}
        ${plan?.hidden?.length ? `<div class="muted small">Hidden: ${plan.hidden.map((h) => `${h.direction === "long" ? "buy" : "sell"} ${esc(SETUP_NAME[h.kind] || h.kind)} (${esc(h.reason)})`).join("; ")}.</div>` : ""}
      </div>
      <div class="muted small">Win rate = how often TP1 was hit before the stop in similar past setups on this chart. History, not a guarantee. Not financial advice.</div>`;
  }

  // ------------------------------------------------------------ LEVELS tab
  function focusSetup() {
    if (trade && isOpen(trade) && trade.ticker === ctx?.ticker) return trade.s;
    const i = verdict?.decision?.setup_index;
    if (i != null && verdict.setups?.[i]) return verdict.setups[i];
    return plan?.setups?.[0] || null;
  }

  function ladderSVG(a, price) {
    const zones = a.zones.filter((z) => Math.abs(z.mid - price) < 12 * a.atr);
    const f = focusSetup();
    const lv = f ? [f.entry, f.sl, f.tp1] : [];
    if (!zones.length && !lv.length) return "";
    let lo = Math.min(price, ...lv, ...zones.map((z) => z.bottom)), hi = Math.max(price, ...lv, ...zones.map((z) => z.top));
    const pad = (hi - lo) * 0.06 || a.atr; lo -= pad; hi += pad;
    const H = 220, W = 336, X = W - 78, y = (p) => ((hi - p) / (hi - lo)) * H;
    let s = `<svg width="100%" viewBox="0 0 ${W} ${H}" style="display:block">`;
    const used = [y(price)];
    const free = (ly) => !used.some((u) => Math.abs(u - ly) < 13) && (used.push(ly), true);
    for (const z of [...zones].sort((p, q) => q.strength - p.strength)) {
      const c = COLORS[z.kind], alpha = 0.12 + 0.3 * (z.strength / 100);
      const y1 = y(z.top), h = Math.max(3, y(z.bottom) - y1);
      s += `<rect x="0" y="${y1}" width="${X}" height="${h}" rx="2" fill="rgba(${c},${alpha})" stroke="rgba(${c},.75)" stroke-width=".8" ${z.kind === "supply" || z.kind === "demand" ? 'stroke-dasharray="4 3"' : ""}/>`;
      const ly = y1 + Math.min(h, 13) - 2;
      if (free(ly)) {
        s += `<text x="6" y="${ly}" font-size="11" font-weight="600" fill="rgb(${c})">${KIND[z.kind]} · ${z.strength}</text>`;
        s += `<text x="${X + 6}" y="${y(z.mid) + 4}" font-size="11" fill="var(--sub)">${fmt(z.mid)}</text>`;
      }
    }
    if (f) {
      const lines = [["ENTRY", f.entry, "var(--text)"], ["SL", f.sl, "var(--red)"], ["TP1", f.tp1, "var(--green)"]];
      if (f.tp2 >= lo && f.tp2 <= hi) lines.push(["TP2", f.tp2, "var(--green)"]);
      const placedL = []; // [y, x] of labels already drawn, to step colliding labels to the left
      for (const [n, p, c] of lines) {
        s += `<line x1="0" x2="${X}" y1="${y(p)}" y2="${y(p)}" stroke="${c}" stroke-width="1.5"/>`;
        let x = X - 4;
        while (placedL.some(([ly, lx]) => Math.abs(ly - y(p)) < 12 && lx === x)) x -= 46;
        placedL.push([y(p), x]);
        s += `<text x="${x}" y="${y(p) - 3}" text-anchor="end" font-size="10" font-weight="700" fill="${c}" paint-order="stroke" stroke="var(--bg2)" stroke-width="3">${n}</text>`;
      }
    }
    const py = y(price);
    s += `<line x1="0" x2="${X}" y1="${py}" y2="${py}" stroke="var(--blue)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    s += `<rect x="${X + 2}" y="${py - 9}" width="${W - X - 2}" height="18" rx="4" fill="var(--blue)"/><text x="${X + 7}" y="${py + 4}" font-size="11" font-weight="700" fill="#fff">${fmt(price)}</text>`;
    return s + "</svg>";
  }

  function levelsHTML() {
    const a = data.analysis, t = a.trend, live = livePrice();
    const ns = a.nearest_support, nr = a.nearest_resistance;
    const w = Math.abs(t.score) / 2;
    const mtf = Object.entries(data.mtf || {}).map(([iv, m]) => `<div><label>${esc(iv)}</label><b class="num ${cls(m.score)}">${m.score >= 25 ? "▲" : m.score <= -25 ? "▼" : "■"} ${sgn(m.score, 0)}</b></div>`).join("");
    const sorted = [...a.zones].sort((p, q) => q.mid - p.mid);
    let placed = false;
    const rows = sorted.map((z) => {
      const c = COLORS[z.kind];
      let here = "";
      if (!placed && z.mid < live) { placed = true; here = `<div class="here num">PRICE ${fmt(live)}</div>`; }
      return `${here}<div class="zrow num" data-p="${z.kind === "resistance" || z.kind === "supply" ? z.bottom : z.top}" title="Click to copy the price, then Alt+H on the chart to draw it">
        <span class="c" style="background:rgb(${c})"></span>
        <span><span class="k" style="color:rgb(${c})">${KIND[z.kind]}${z.flipped ? " · flip" : ""}</span><br/><b>${fmt(z.bottom)} – ${fmt(z.top)}</b></span>
        <span class="muted small" style="text-align:right">${sgn((z.mid - live) / a.atr, 1)} ATR<br/>${away(z.mid)}</span>
        <span class="st" title="Strength ${z.strength}"><i style="width:${z.strength}%"></i></span></div>`;
    }).join("") + (placed ? "" : `<div class="here num">PRICE ${fmt(live)}</div>`);
    const alerts = alertsFeed.length ? alertsFeed.map((x) => `<div class="alert ${x.level}"><time>${x.time}</time>${esc(x.msg)}</div>`).join("") : '<div class="muted small">Watching for zone touches and structure breaks…</div>';
    return `
      <div class="card">
        <div class="otop"><b class="${cls(t.score)}" style="font-size:15px">${esc(t.label)}</b><span class="muted small" style="margin-left:auto">score ${sgn(t.score, 0)} · ADX ${t.adx}</span></div>
        <div class="trend-bar"><b></b><i style="left:${t.score >= 0 ? 50 : 50 - w}%;width:${w}%;background:${t.score >= 25 ? "var(--green)" : t.score <= -25 ? "var(--red)" : "var(--mute)"}"></i></div>
        <div class="mtf">${mtf}</div>
        <div class="muted small">Structure ${esc(t.structure.labels.join(" / ") || "—")} · EMA 20/50/200 ${fmt(t.ema20)} / ${fmt(t.ema50)} / ${fmt(t.ema200)}</div>
      </div>
      <div class="near num">
        <div><label class="down">Resistance</label>${nr ? `<b>${fmt(nr.bottom)}</b><span class="muted small">${sgn((nr.bottom - live) / a.atr, 2)} ATR · ${away(nr.bottom)}</span>` : `<b class="muted">none above</b>`}</div>
        <div><label class="up">Support</label>${ns ? `<b>${fmt(ns.top)}</b><span class="muted small">${sgn((ns.top - live) / a.atr, 2)} ATR · ${away(ns.top)}</span>` : `<b class="muted">none below</b>`}</div>
      </div>
      <div class="sec"><div class="h">Price map<span class="r muted">ATR ${fmt(a.atr)}</span></div><div class="card" style="padding:8px">${ladderSVG(a, live)}</div></div>
      <div class="sec"><div class="h">Zones<span class="r muted">click to copy</span></div><div>${rows}</div></div>
      <div class="sec"><div class="h">Alerts</div>${alerts}</div>`;
  }

  // ------------------------------------------------------------ ASK tab
  const SUGGEST = ["Give me a brief on this chart", "Where is the next strong support?", "Do the higher timeframes agree?", "What would invalidate the trend?"];
  function askHTML() {
    const chips = (qs) => `<div class="chips">${qs.map((q) => `<button class="chip" data-q="${esc(q)}" ${asking ? "disabled" : ""}>${esc(q)}</button>`).join("")}</div>`;
    if (!chat.length) return `<div class="card"><b>Ask the AI about this chart</b><div class="sub small">Type your question in the box below. It answers from the live zones, trend and structure of ${esc(ctx?.ticker || "your chart")}, and remembers the conversation.</div>
      ${chips(SUGGEST)}</div>`;
    const msgs = chat.map((m) => {
      if (m.role === "user") return `<div class="who r">You</div><div class="msg user">${esc(m.content)}</div>`;
      if (m.role === "err") return `<div class="msg err">${esc(m.content)}</div>`;
      return `<div class="who">Zone Agent</div><div class="msg assistant">${m.content === "…" ? '<span class="loading"><span class="spin"></span>Thinking… (about 10–20 s)</span>' : md(m.content)}</div>`;
    }).join("");
    return `<div class="chat">${msgs}</div>${chips(SUGGEST.slice(1))}
      <button class="btn ghost" id="clearChat" style="padding:6px">Clear conversation</button>`;
  }

  // ------------------------------------------------------------ JOURNAL tab
  const RESULTS = { won: "Won", lost: "Lost", be: "Break-even", skipped: "Didn't take", closed: "Closed", missed: "Missed", expired: "Expired" };
  const TAGS = { plan: ["Followed plan", "good"], early: ["Exited early", "bad"], moved: ["Moved stop", "bad"], fomo: ["FOMO / chased", "bad"],
    size: ["Too big", "bad"], news: ["News spike", ""], late: ["Late entry", "bad"], patient: ["Waited for entry", "good"] };
  const riskNow = () => { const b = parseFloat(prefs.balance), r = parseFloat(prefs.riskPct); return b > 0 && r > 0 ? (b * r) / 100 : null; };
  const counted = (j) => ["won", "lost", "be", "closed"].includes(j.result) && (j.r != null || j.usd != null);
  const jRisk = (j) => j.riskUsd || riskNow();
  const jUsd = (j) => (j.usd != null ? j.usd : j.r != null && jRisk(j) ? j.r * jRisk(j) : null);
  const jR = (j) => (j.r != null ? j.r : j.usd != null && jRisk(j) ? j.usd / jRisk(j) : null);
  const money = (x, sign = true) => x == null || isNaN(x) ? "—" : `${sign && x > 0 ? "+" : x < 0 ? "−" : ""}$${Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: Math.abs(x) >= 1000 ? 0 : 2, maximumFractionDigits: Math.abs(x) >= 1000 ? 0 : 2 })}`;
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function equitySVG(vals) {
    if (vals.length < 2) return "";
    const pts = [0, ...vals], lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1, W = 300, H = 54;
    const xy = pts.map((v, i) => [(i / (pts.length - 1)) * W, H - 4 - ((v - lo) / span) * (H - 8)]);
    const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
    const col = pts[pts.length - 1] >= 0 ? "var(--green)" : "var(--red)", zy = H - 4 - ((0 - lo) / span) * (H - 8);
    return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="0" x2="${W}" y1="${zy}" y2="${zy}" stroke="var(--line)" stroke-dasharray="3 3"/>
      <path d="${line}L${W},${H}L0,${H}Z" fill="${col}" opacity=".12"/><path d="${line}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
  }

  // Plain-language lessons from the user's own results.
  function lessons(done, useUsd) {
    const val = (j) => (useUsd ? jUsd(j) : jR(j)) || 0, show = (x) => (useUsd ? money(x) : `${sgn(x, 2)}R`);
    const out = [];
    if (done.length < 3) return [["info", "i", `Log at least 3 finished trades to see lessons. ${done.length ? `You have ${done.length}.` : ""}`]];
    const group = (key) => { const g = {}; done.forEach((j) => { const k = key(j); if (k) (g[k] = g[k] || []).push(j); }); return Object.entries(g).map(([k, js]) => ({ k, js, n: js.length, sum: js.reduce((a, j) => a + val(j), 0), wins: js.filter((j) => val(j) > 0).length })); };
    const setups = group((j) => j.kind ? `${j.direction === "long" ? "Buy" : "Sell"} ${(SETUP_NAME[j.kind] || j.kind).toLowerCase()}` : null).filter((x) => x.n >= 2).sort((a, b) => b.sum - a.sum);
    if (setups.length >= 2) {
      const best = setups[0], worst = setups[setups.length - 1];
      if (best.sum > 0) out.push(["good", "✓", `Your best setup is <b>${esc(best.k)}</b>: ${show(best.sum)} over ${best.n} trades. Look for more of these.`]);
      if (worst.sum < 0) out.push(["bad", "!", `<b>${esc(worst.k)}</b> is costing you ${show(worst.sum)} over ${worst.n} trades. Consider skipping it.`]);
    }
    const wins = done.filter((j) => val(j) > 0), losses = done.filter((j) => val(j) < 0);
    const aw = wins.length ? wins.reduce((a, j) => a + val(j), 0) / wins.length : 0, al = losses.length ? -losses.reduce((a, j) => a + val(j), 0) / losses.length : 0;
    if (wins.length && losses.length && al > aw * 1.2) out.push(["bad", "!", `Your average loss (${show(-al)}) is bigger than your average win (${show(aw)}). Keep stops where planned and let winners reach the target.`]);
    else if (wins.length && losses.length && aw > al * 1.5) out.push(["good", "✓", `Your winners (${show(aw)}) are much bigger than your losers (${show(-al)}). That is how a positive edge looks.`]);
    const tagStats = Object.keys(TAGS).map((t) => { const js = done.filter((j) => (j.tags || []).includes(t)); return { t, n: js.length, sum: js.reduce((a, j) => a + val(j), 0) }; }).filter((x) => x.n);
    const worstTag = tagStats.filter((x) => TAGS[x.t][1] === "bad").sort((a, b) => a.sum - b.sum)[0];
    if (worstTag && worstTag.sum < 0) out.push(["bad", "!", `Trades tagged <b>${TAGS[worstTag.t][0]}</b> lost ${show(worstTag.sum)} over ${worstTag.n}. This mistake is your most expensive habit.`]);
    const plan = tagStats.find((x) => x.t === "plan");
    if (plan && plan.n >= 2) out.push([plan.sum >= 0 ? "good" : "info", plan.sum >= 0 ? "✓" : "i", `When you followed the plan: ${show(plan.sum / plan.n)} per trade over ${plan.n} trades.`]);
    const gr = group((j) => j.grade ? (["A", "B"].includes(j.grade) ? "A/B" : "C/D") : null);
    const ab = gr.find((x) => x.k === "A/B"), cd = gr.find((x) => x.k === "C/D");
    if (ab && cd) out.push([ab.sum / ab.n >= cd.sum / cd.n ? "info" : "bad", "i", `Grade A/B trades: ${show(ab.sum / ab.n)} each (${ab.n}) vs grade C/D: ${show(cd.sum / cd.n)} each (${cd.n}).`]);
    const sorted = [...done].sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0));
    let streak = 0; const first = val(sorted[0]) < 0; for (const j of sorted) { if ((val(j) < 0) === first && val(j) !== 0) streak++; else break; }
    if (first && streak >= 3) out.push(["bad", "!", `${streak} losses in a row. Take a break and review these trades before the next one.`]);
    if (!out.length) out.push(["info", "i", "No clear pattern yet. Tag your trades (mistakes, followed plan) so the journal can find one."]);
    return out;
  }

  function editorHTML(j) {
    const v = (x) => (x == null || isNaN(x) ? "" : +(+x).toFixed(6));
    return `<div class="editor" data-id="${j.id}">
      <div class="res">${["won", "lost", "be", "skipped"].map((r) => `<button class="${r} ${j.result === r ? "on" : ""}" data-res="${r}">${RESULTS[r]}</button>`).join("")}</div>
      <div class="grid">
        <label>Date<input data-f="date" type="date" value="${esc(j.date)}"/></label>
        <label>Symbol<input data-f="ticker" value="${esc(j.ticker || "")}"/></label>
        <label>Side<select data-f="direction"><option value="long" ${j.direction === "long" ? "selected" : ""}>Buy</option><option value="short" ${j.direction === "short" ? "selected" : ""}>Sell</option></select></label>
        <label>Entry<input data-f="entry" inputmode="decimal" value="${v(j.entry)}"/></label>
        <label>Stop<input data-f="sl" inputmode="decimal" value="${v(j.sl)}"/></label>
        <label>Exit price<input data-f="exit" inputmode="decimal" value="${v(j.exit)}" placeholder="fills R"/></label>
        <label>Result (R)<input data-f="r" inputmode="decimal" value="${v(j.r)}"/></label>
        <label>P/L ($)<input data-f="usd" inputmode="decimal" value="${v(j.usd)}" placeholder="${j.r != null && jRisk(j) ? v(j.r * jRisk(j)) : "auto"}"/></label>
        <label>Risked ($)<input data-f="riskUsd" inputmode="decimal" value="${v(j.riskUsd)}" placeholder="${v(riskNow()) || "set in ⚙"}"/></label>
      </div>
      <div><div class="h" style="margin-bottom:5px">What happened</div><div class="tagpick">${Object.entries(TAGS).map(([k, [n]]) => `<button data-tag="${k}" class="${(j.tags || []).includes(k) ? "on" : ""}">${n}</button>`).join("")}</div></div>
      <textarea data-f="note" placeholder="What did you learn from this trade?">${esc(j.note || "")}</textarea>
      <div class="row2"><button class="btn primary" data-act="save">Save</button><button class="btn ghost" data-act="cancel">Cancel</button><button class="btn danger" data-act="delete" style="width:auto">Delete</button></div>
    </div>`;
  }

  function journalHTML() {
    journal.forEach((j) => { if (!j.id) j.id = newId(); });
    const done = journal.filter(counted);
    const useUsd = done.some((j) => jUsd(j) != null);
    const val = (j) => (useUsd ? jUsd(j) : jR(j)) || 0, show = (x) => (useUsd ? money(x) : `${sgn(x, 2)}R`);
    const chron = [...done].sort((a, b) => (a.closedAt || 0) - (b.closedAt || 0));
    let run = 0; const eq = chron.map((j) => (run += val(j)));
    const total = run, totalR = done.reduce((a, j) => a + (jR(j) || 0), 0);
    const wins = done.filter((j) => val(j) > 0), losses = done.filter((j) => val(j) < 0);
    const gw = wins.reduce((a, j) => a + val(j), 0), gl = -losses.reduce((a, j) => a + val(j), 0);
    const hero = `<div class="hero"><label>Net result${useUsd ? "" : " (R)"}</label>
        <div class="big num ${total > 0 ? "up" : total < 0 ? "down" : ""}">${done.length ? show(total) : "—"}</div>
        <div class="muted small num">${done.length ? `${sgn(totalR, 2)}R · ${done.length} trade${done.length === 1 ? "" : "s"}` : "No finished trades yet"}${!riskNow() ? ` · <span class="warn">set balance & risk % in ⚙ to see dollars</span>` : ""}</div>
        ${equitySVG(eq)}</div>`;
    const kpis = `<div class="kpis num">
        <div class="kpi"><label>Win rate</label><b>${done.length ? pct(wins.length / done.length) : "—"}</b><span>${wins.length}W · ${losses.length}L</span></div>
        <div class="kpi"><label>Profit factor</label><b class="${gl && gw / gl >= 1 ? "up" : gl ? "down" : ""}">${gl ? (gw / gl).toFixed(2) : wins.length ? "∞" : "—"}</b><span>won ÷ lost</span></div>
        <div class="kpi"><label>Avg win</label><b class="up">${wins.length ? show(gw / wins.length) : "—"}</b></div>
        <div class="kpi"><label>Avg loss</label><b class="down">${losses.length ? show(-gl / losses.length) : "—"}</b></div></div>`;
    const learn = `<div class="sec"><div class="h">What your trades say</div>${lessons(done, useUsd).map(([c, i, t]) => `<div class="lesson ${c}"><i>${i}</i><div>${t}</div></div>`).join("")}</div>`;
    const F = { all: () => true, won: (j) => counted(j) && val(j) > 0, lost: (j) => counted(j) && val(j) < 0, skipped: (j) => !counted(j) };
    const shown = journal.filter(F[jFilter] || F.all).slice(0, 60);
    const cards = shown.map((j) => {
      const u = jUsd(j), r = jR(j), c = counted(j);
      const tags = (j.tags || []).map((t) => TAGS[t] ? `<span class="tag ${TAGS[t][1]}">${TAGS[t][0]}</span>` : "").join("");
      const amt = c ? `<b class="${val(j) > 0 ? "up" : val(j) < 0 ? "down" : "muted"}">${u != null ? money(u) : r != null ? sgn(r, 2) + "R" : "—"}</b><span>${u != null && r != null ? sgn(r, 2) + "R" : ""}</span>` : `<b class="muted" style="font-size:12px">${RESULTS[j.result] || esc(j.result)}</b>`;
      return `<div class="jcard ${c ? (val(j) > 0 ? "won" : val(j) < 0 ? "lost" : "") : "skipped"}">
        <div class="jhead" data-edit="${j.id}"><span class="bar"></span>
          <div style="min-width:0"><div class="jl1"><span class="side ${j.direction === "long" ? "buy" : "sell"}">${j.direction === "long" ? "BUY" : "SELL"}</span><b>${esc(j.ticker)}</b>
            <span class="muted small">${esc(SETUP_NAME[j.kind] || (j.manual ? "Manual" : j.kind || ""))}</span>${j.grade ? `<span class="grade ${j.grade}" style="width:16px;height:16px;font-size:9.5px">${j.grade}</span>` : ""}</div>
            <div class="jl2">${esc(j.date)}${j.interval ? " · " + esc(j.interval) : ""} · ${RESULTS[j.result] || esc(j.result)} ${tags}${j.note ? " · " + esc(j.note) : ""}</div></div>
          <div class="jamt num">${amt}</div></div>
        ${editingId === j.id ? editorHTML(j) : ""}</div>`;
    }).join("");
    const bar = `<div class="jbar"><div class="seg">${[["all", "All"], ["won", "Wins"], ["lost", "Losses"], ["skipped", "Not taken"]].map(([k, n]) => `<button data-filter="${k}" class="${jFilter === k ? "on" : ""}">${n}</button>`).join("")}</div>
        <button class="btn addbtn" id="addTrade">+ Add trade</button></div>`;
    return `${hero}${kpis}${learn}
      <div class="sec"><div class="h">Trades<span class="r muted">tap a trade to edit</span></div>${bar}
        ${journal.length ? cards || `<div class="muted small">Nothing in this filter.</div>` : `<div class="card"><b>No trades yet</b><div class="sub small">Trades you take from the Signal tab are recorded here automatically. Use <b>+ Add trade</b> for trades you placed yourself.</div></div>`}</div>`;
  }

  function wireJournal() {
    root.querySelectorAll("[data-filter]").forEach((b) => (b.onclick = () => { jFilter = b.dataset.filter; render(); }));
    if ($("addTrade")) $("addTrade").onclick = () => {
      const j = { id: newId(), manual: true, date: today(), ticker: ctx?.ticker || "", interval: ctx?.interval || "", direction: "long", result: "won", r: null, riskUsd: riskNow(), tags: [], closedAt: Date.now() };
      journal.unshift(j); editingId = j.id; jFilter = "all"; render();
      root.querySelector(`.editor[data-id="${j.id}"] [data-f="entry"]`)?.focus();
    };
    root.querySelectorAll("[data-edit]").forEach((h) => (h.onclick = () => {
      const id = h.dataset.edit;
      if (editingId && editingId !== id) dropEmptyManual(editingId);
      editingId = editingId === id ? null : id; render();
    }));
    const ed = root.querySelector(".editor"); if (!ed) return;
    const j = journal.find((x) => x.id === ed.dataset.id); if (!j) return;
    const f = (k) => ed.querySelector(`[data-f="${k}"]`), num = (k) => { const x = parseFloat(String(f(k).value).replace(/[, $]/g, "")); return isNaN(x) ? null : x; };
    let result = j.result, tags = new Set(j.tags || []);
    ed.querySelectorAll("[data-res]").forEach((b) => (b.onclick = () => { result = b.dataset.res; ed.querySelectorAll("[data-res]").forEach((x) => x.classList.toggle("on", x === b)); if (result === "be") f("r").value = "0"; }));
    ed.querySelectorAll("[data-tag]").forEach((b) => (b.onclick = () => { tags.has(b.dataset.tag) ? tags.delete(b.dataset.tag) : tags.add(b.dataset.tag); b.classList.toggle("on"); }));
    // exit price -> R, R -> $ hint
    const calcR = () => { const e = num("entry"), sl = num("sl"), x = num("exit"); if (e != null && sl != null && x != null && e !== sl) { const long = f("direction").value === "long"; f("r").value = +(((long ? x - e : e - x) / Math.abs(e - sl)).toFixed(2)); hint(); } };
    const hint = () => { const r = num("r"), rk = num("riskUsd") ?? riskNow(); f("usd").placeholder = r != null && rk ? (+(r * rk).toFixed(2)).toString() : "auto"; };
    ["exit", "entry", "sl"].forEach((k) => f(k).addEventListener("input", calcR)); f("direction").addEventListener("change", calcR);
    f("r").addEventListener("input", hint); f("riskUsd").addEventListener("input", hint);
    ed.querySelector('[data-act="save"]').onclick = async () => {
      let r = num("r"), usd = num("usd");
      const rk = num("riskUsd") ?? j.riskUsd ?? riskNow();
      if (result === "be") { r = 0; usd = usd ?? 0; }
      if (r == null && usd != null && rk) r = +(usd / rk).toFixed(2);
      if (result === "won" && r != null && r < 0) r = -r;
      if (result === "lost" && r != null && r > 0) r = -r;
      if (result === "won" && usd != null && usd < 0) usd = -usd;
      if (result === "lost" && usd != null && usd > 0) usd = -usd;
      Object.assign(j, { result, date: f("date").value || j.date, ticker: f("ticker").value.trim().toUpperCase() || j.ticker, direction: f("direction").value,
        entry: num("entry"), sl: num("sl"), exit: num("exit"), r, usd, riskUsd: rk || null, tags: [...tags], note: f("note").value.trim(), edited: Date.now() });
      if (result === "skipped" && trade && trade.id === j.id) trade = null; // frees today's slot
      editingId = null; await savePlanState(); render(); setStatus("Journal saved", "live");
    };
    ed.querySelector('[data-act="cancel"]').onclick = () => { dropEmptyManual(j.id); editingId = null; render(); };
    ed.querySelector('[data-act="delete"]').onclick = async () => {
      if (!confirm(`Delete this ${j.ticker} trade from the journal? This can't be undone.`)) return;
      journal = journal.filter((x) => x.id !== j.id);
      if (trade && trade.id === j.id) trade = null;
      editingId = null; await savePlanState(); render();
    };
  }
  function dropEmptyManual(id) {
    const j = journal.find((x) => x.id === id);
    if (j && j.manual && j.entry == null && j.r == null && j.usd == null && !j.edited) journal = journal.filter((x) => x.id !== id);
  }

  // ------------------------------------------------------------ render
  const alertsFeed = [];

  function renderHeader() {
    if (!ctx) return;
    const t = data?.analysis?.trend;
    $("sym").textContent = ctx.ticker + (override ? " (manual)" : "");
    $("meta").textContent = [ctx.exchange, ctx.interval].filter(Boolean).join(" · ");
    $("live").textContent = fmt(livePrice());
    const tp = $("tpill");
    tp.className = "tpill " + (t ? cls(t.score) : "flat");
    tp.textContent = t ? `${t.score >= 25 ? "▲" : t.score <= -25 ? "▼" : "■"} ${t.label}` : "—";
    root.querySelectorAll(".tab").forEach((b) => {
      b.classList.toggle("on", b.dataset.t === tab);
      const badge = (b.dataset.t === "signal" && (isOpen(trade) || (verdict && !deciding && verdict.decision))) || (b.dataset.t === "levels" && alertsFeed.some((a) => a.fresh));
      b.innerHTML = b.textContent.replace(/\s+$/, "") + (badge && b.dataset.t !== tab ? '<span class="badge"></span>' : "");
    });
    const d = verdict?.decision?.decision;
    $("pillText").textContent = `${ctx.ticker}  ${fmt(livePrice())}${isOpen(trade) ? "  · in trade" : d ? `  · ${d === "LONG" ? "BUY" : d === "SHORT" ? "SELL" : "no trade"}` : ""}`;
    $("askbar").style.display = tab === "ask" && data ? "flex" : "none";
    $("send").disabled = asking;
  }

  function render() {
    renderHeader();
    if (!data) return;
    if (tab === "levels") alertsFeed.forEach((a) => (a.fresh = false));
    const src = data.source;
    const shifted = src.offset ? ` · shifted ${sgn(src.offset, 2)}` : "";
    $("body").innerHTML = (tab === "signal" ? signalHTML() : tab === "levels" ? levelsHTML() : tab === "ask" ? askHTML() : journalHTML())
      + `<div class="muted small" style="border-top:1px solid var(--line);padding-top:8px">Data: ${esc(src.symbol)} — ${esc(src.note)}${shifted}</div>`;
    wireBody();
  }

  let lastDrawnPrice = null;
  function rerender() {
    lastDrawnPrice = ctx?.price;
    if (!data) return renderHeader();
    // never redraw over a form the user is filling in
    if ((tab === "journal" && editingId) || root.activeElement?.closest?.(".editor")) return renderHeader();
    const scroll = $("body").scrollTop;
    render();
    $("body").scrollTop = scroll;
  }

  function wireBody() {
    root.querySelectorAll(".zrow").forEach((el) => el.addEventListener("click", async () => {
      const p = el.getAttribute("data-p");
      try { await navigator.clipboard.writeText(String(+(+p).toFixed(6))); setStatus(`Copied ${fmt(+p)} — press Alt+H on the chart to draw it`, "live"); } catch {}
    }));
    root.querySelectorAll("details[data-k]").forEach((d) => d.addEventListener("toggle", () => {
      d.open ? openDetails.add(d.dataset.k) : openDetails.delete(d.dataset.k);
    }));
    root.querySelectorAll(".tog[data-pref]").forEach((b) => (b.onclick = () => { prefs[b.dataset.pref] = !prefs[b.dataset.pref]; savePlanState(); rerender(); }));
    root.querySelectorAll(".chip[data-q]").forEach((b) => (b.onclick = () => askAgent(b.dataset.q.startsWith("Give me a brief") ? "" : b.dataset.q, b.dataset.q)));
    if ($("decide")) $("decide").onclick = () => runDecide();
    root.querySelectorAll("button.take").forEach((b) => (b.onclick = () => {
      const s = takeable[+b.dataset.take];
      if (s && confirm(`Track ${s.direction === "long" ? "BUY" : "SELL"} ${ctx.ticker} — ${ORDER_NAME(s).toLowerCase()} ${fmt(s.entry)}\nStop ${fmt(s.sl)} · TP1 ${fmt(s.tp1)} · TP2 ${fmt(s.tp2)}\nExit plan: ${PLAN_SHORT[s.best_plan] || PLAN_SHORT.tp1}\n\nThis only tracks it here; place the real order in your broker.`)) takeTrade(s);
    }));
    if ($("closeTrade")) $("closeTrade").onclick = () => {
      if (!confirm("Stop tracking this trade? It will be recorded in the journal as closed.")) return;
      const p = ctx?.ticker === trade.ticker ? ctx.price : null, s = trade.s;
      const r = trade.status === "active" && p ? +(((s.direction === "long" ? p - s.entry : s.entry - p) / Math.abs(s.entry - s.sl)).toFixed(2)) : null;
      closeTrade("closed", r);
    };
    if ($("clearChat")) $("clearChat").onclick = () => { chat = []; render(); };
    if ($("skipTrade")) $("skipTrade").onclick = async () => {
      if (!confirm("Remove this trade? Use this if you did not actually place it. Nothing is written to the journal.")) return;
      trade = null; await savePlanState(); rerender();
    };
    if (tab === "journal") wireJournal();
    const c = root.querySelector(".chat"); if (c && tab === "ask") $("body").scrollTop = $("body").scrollHeight;
  }

  function showError(msg) {
    renderHeader();
    if (msg === "offline") {
      $("body").innerHTML = `<div class="notice"><b>The Zone Agent server isn't running.</b><br/>Start it in Terminal:<br/><code>cd "ai trading agent"</code><br/><code>./start.sh</code><br/><span class="sub small">This panel reconnects by itself.</span></div>`;
      setStatus("Server offline", "err");
    } else {
      $("body").innerHTML = `<div class="notice">${esc(msg)}<br/><span class="sub small">Click the symbol name at the top to analyse a different one (e.g. <code>GC=F</code>, <code>RELIANCE.NS</code>).</span></div>`;
      setStatus("No data for this symbol", "err");
    }
  }

  // ------------------------------------------------------------ screen capture
  // Composite the chart's own <canvas> layers into one JPEG (no extra permissions needed).
  function captureChart() {
    try {
      let cvs = [...document.querySelectorAll(".chart-container canvas, [class*='chart-markup-table'] canvas")];
      if (!cvs.length) cvs = [...document.querySelectorAll("canvas")];
      cvs = cvs.filter((c) => { const r = c.getBoundingClientRect(); return r.width > 40 && r.height > 20 && !host.contains(c); });
      if (!cvs.length) return null;
      const rs = cvs.map((c) => c.getBoundingClientRect());
      const L = Math.min(...rs.map((r) => r.left)), T = Math.min(...rs.map((r) => r.top));
      const R = Math.max(...rs.map((r) => r.right)), B = Math.max(...rs.map((r) => r.bottom));
      const k = Math.min(1, 1400 / (R - L));
      const out = document.createElement("canvas");
      out.width = Math.round((R - L) * k); out.height = Math.round((B - T) * k);
      const g = out.getContext("2d");
      g.fillStyle = document.documentElement.classList.contains("theme-light") ? "#ffffff" : "#131722";
      g.fillRect(0, 0, out.width, out.height);
      cvs.forEach((c, i) => { const r = rs[i]; g.drawImage(c, (r.left - L) * k, (r.top - T) * k, r.width * k, r.height * k); });
      return out.toDataURL("image/jpeg", 0.75);
    } catch (e) {
      return null; // a tainted canvas or an unexpected layout: decide without the image
    }
  }

  // The indicator legends (symbol OHLC, TRAMA, RSI values ...) as text.
  function screenText() {
    const els = [...document.querySelectorAll('[class*="legend-"]')].filter((e) => !e.parentElement?.closest('[class*="legend-"]'));
    return els.map((e) => e.innerText.trim()).filter(Boolean).join("\n").slice(0, 3000);
  }

  // ------------------------------------------------------------ trade plan actions
  async function savePlanState() { await chrome.storage.local.set({ prefs, trade, journal }); }

  async function loadPlan(force) {
    if (!ctx) return;
    const key = `${ctx.ticker}|${ctx.exchange}|${ctx.interval}`;
    if (!force && key === planKey && Date.now() - lastPlan < PLAN_MS) return;
    if (key !== planKey) { plan = null; verdict = null; }
    planKey = key; lastPlan = Date.now();
    const r = await send({ type: "setups", ctx: { ...ctx } });
    if (key !== planKey || r.error) return;
    if (verdict && Date.now() - verdict.at < 15 * 60000) return; // keep the list the AI decision refers to
    verdict = null;
    plan = r; rerender();
  }

  let decideTimer = null;
  async function runDecide() {
    if (!ctx || deciding || lockedToday() || isOpen(trade)) return;
    const key = planKey;
    deciding = true; decideStart = Date.now(); verdict = null; tab = "signal"; rerender();
    decideTimer = setInterval(() => tab === "signal" && rerender(), 1000);
    const body = { ...ctx, news: prefs.news, one_per_day: prefs.onePerDay,
      screenshot: prefs.screen ? captureChart() : null, screen_text: prefs.screen ? screenText() : "" };
    const r = await send({ type: "decide", body });
    clearInterval(decideTimer);
    deciding = false;
    if (key !== planKey) return rerender();
    if (r.error === "offline") r.error = "The Zone Agent server is offline. Start it with ./start.sh.";
    verdict = { ...r, at: Date.now() };
    if (r.setups) plan = verdict;
    lastPlan = Date.now();
    rerender();
    $("body").scrollTop = 0;
  }

  async function takeTrade(s) {
    if (lockedToday() || isOpen(trade)) return;
    if (guard().block) return;
    trade = { date: today(), ticker: ctx.ticker, interval: ctx.interval, s, status: s.order === "market" ? "active" : "pending", takenAt: Date.now(),
      plan: s.best_plan || "tp1", stop: s.sl, half: false, locked: 0, best: s.entry, riskUsd: riskNow() };
    await savePlanState();
    send({ type: "notify", title: `${trade.ticker} · trade taken`, message: `${ORDER_NAME(s)} ${fmt(s.entry)} · SL ${fmt(s.sl)} · TP1 ${fmt(s.tp1)}` });
    rerender();
    $("body").scrollTop = 0;
  }

  async function closeTrade(status, r) {
    if (!trade) return;
    trade.status = status;
    const id = newId(), rr = r ?? null, s0 = trade.s, risk0 = Math.abs(s0.entry - s0.sl);
    trade.id = id;
    journal.unshift({ id, date: trade.date, ticker: trade.ticker, interval: trade.interval, direction: s0.direction, kind: s0.kind, grade: s0.grade,
      entry: s0.entry, sl: s0.sl, tp1: s0.tp1, exit: rr != null ? s0.entry + (s0.direction === "long" ? 1 : -1) * rr * risk0 : null,
      result: status === "closed" && rr != null ? (rr > 0 ? "won" : rr < 0 ? "lost" : "be") : status, r: rr, riskUsd: trade.riskUsd ?? riskNow(),
      plan: trade.plan || "tp1", tags: [], closedAt: Date.now() });
    journal = journal.slice(0, 100);
    await savePlanState();
    rerender();
  }

  // R of the whole position at price px (counts the half already closed at TP1).
  function openR(px) {
    const s = trade.s, risk = Math.abs(s.entry - s.sl), sgn1 = s.direction === "long" ? 1 : -1;
    const r = (sgn1 * (px - s.entry)) / risk;
    return trade.half ? trade.locked + 0.5 * r : r;
  }

  // Follow the tracked trade with the live chart price, using the trade's exit plan.
  function trackTrade(price) {
    if (!isOpen(trade)) return;
    if (trade.status === "pending" && trade.date !== today()) return closeTrade("expired");
    if (!price || ctx?.ticker !== trade.ticker) return;
    const s = trade.s, long = s.direction === "long", say = (m) => send({ type: "notify", title: `${trade.ticker} · Zone Agent trade`, message: m });
    const above = (lvl) => price >= lvl, below = (lvl) => price <= lvl;
    const reached = (lvl) => (long ? above(lvl) : below(lvl));   // in the trade's favour
    const against = (lvl) => (long ? below(lvl) : above(lvl));   // against the trade
    trade.plan = trade.plan || "tp1"; trade.stop = trade.stop ?? s.sl; trade.best = trade.best ?? s.entry;
    if (trade.status === "pending") {
      const stopOrder = s.order === "stop"; // buy stop fills on a rise to entry, buy limit on a dip (mirror for sells)
      const filled = long ? (stopOrder ? above(s.entry) : below(s.entry)) : (stopOrder ? below(s.entry) : above(s.entry));
      if (filled) { trade.status = "active"; savePlanState(); say(`Entry ${fmt(s.entry)} reached: trade is live.`); rerender(); }
      else if (!stopOrder && reached(s.tp1)) { say("Price reached TP1 before your entry: setup missed."); closeTrade("missed"); }
      else if (stopOrder && against(s.sl)) { say("Price hit the stop level before the entry triggered: setup cancelled."); closeTrade("missed"); }
      return;
    }
    const risk = Math.abs(s.entry - s.sl);
    if (against(trade.stop)) {
      const r = +openR(trade.stop).toFixed(2);
      say(r < 0 ? `Stop ${fmt(trade.stop)} hit: ${sgn(r, 2)}R.` : `Stop ${fmt(trade.stop)} hit: closed at ${sgn(r, 2)}R.`);
      return closeTrade(r > 0 ? "won" : r < 0 ? "lost" : "closed", r);
    }
    if (trade.plan === "tp1" && reached(s.tp1)) { say(`TP1 ${fmt(s.tp1)} hit: +${s.rr1}R.`); return closeTrade("won", s.rr1); }
    if (trade.plan === "split") {
      if (!trade.half && reached(s.tp1)) {
        trade.half = true; trade.locked = 0.5 * s.rr1; trade.stop = s.entry; savePlanState();
        say(`TP1 ${fmt(s.tp1)} hit: close HALF now, move stop to entry ${fmt(s.entry)}. Rest targets TP2 ${fmt(s.tp2)}.`);
        return rerender();
      }
      if (trade.half && reached(s.tp2)) { const r = +(trade.locked + 0.5 * s.rr2).toFixed(2); say(`TP2 ${fmt(s.tp2)} hit: +${r}R.`); return closeTrade("won", r); }
    }
    if (trade.plan === "trail") {
      const better = long ? price > trade.best : price < trade.best;
      if (better) {
        trade.best = price;
        if (openR(price) >= 1) {
          const ns = long ? price - risk : price + risk;
          if (long ? ns > trade.stop : ns < trade.stop) {
            const first = long ? trade.stop < s.entry : trade.stop > s.entry;
            trade.stop = ns; savePlanState();
            if (first && (long ? ns >= s.entry : ns <= s.entry)) say(`Trailing stop now at ${fmt(ns)}: the trade can no longer lose.`);
            rerender();
          }
        }
      }
    }
  }

  // ------------------------------------------------------------ data
  async function refresh() {
    if (!ctx) return;
    const my = ++seq;
    lastFetch = Date.now();
    setStatus("Updating…", "live");
    const r = await send({ type: "analyze", ctx: { ...ctx } });
    if (my !== seq) return; // the chart changed while this was in flight
    if (r.error) return showError(r.error);
    data = r;
    for (const a of r.newAlerts || []) alertsFeed.unshift({ ...a, fresh: true, time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
    alertsFeed.splice(20);
    rerender();
    loadPlan();
    setStatus(`Live · updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`, "live");
  }

  async function askAgent(question, shown) {
    question = (question || "").trim();
    if (asking) return;
    if (!ctx || !data) { setStatus("Wait for the chart to load, then ask again.", "err"); return; }
    asking = true; tab = "ask"; chrome.storage.local.set({ tab });
    chat.push({ role: "user", content: shown || question || "Give me a brief on this chart." });
    chat.push({ role: "assistant", content: "…" });
    render();
    const history = chat.slice(0, -2).filter((m) => m.role !== "err");
    const r = await send({ type: "ask", body: { ...ctx, question, history } });
    asking = false;
    chat.pop();
    if (r.error || !r.answer) chat.push({ role: "err", content: r.error === "offline" ? "The Zone Agent server isn't running. Start it with ./start.sh and ask again." : (r.error || "No answer came back. Try again.") });
    else chat.push({ role: "assistant", content: r.answer });
    chat = chat.slice(-16);
    if (tab === "ask") { render(); $("body").scrollTop = $("body").scrollHeight; } else renderHeader();
  }

  function tick() {
    syncTheme();
    const c = readChart();
    if (!c) return;
    const key = (x) => x && `${x.ticker}|${x.exchange}|${x.interval}`;
    const changed = key(c) !== key(ctx);
    if (changed && ctx && c.ticker !== ctx.ticker) { chat = []; alertsFeed.length = 0; }
    ctx = c;
    trackTrade(c.price);
    if (changed) {
      data = null; plan = null; verdict = null; planKey = "";
      renderHeader();
      $("body").innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
      refresh();
      return;
    }
    if (Date.now() - lastFetch > REFRESH_MS) refresh();
    else if (isOpen(trade) && tab === "signal" && c.price !== lastDrawnPrice) rerender(); // live P/L on the trade card
    else renderHeader(); // live price between refreshes
  }

  // ------------------------------------------------------------ chrome: drag, collapse, settings, tabs
  let drag = null;
  (async () => {
    const st = await chrome.storage.local.get(["pos", "collapsed", "serverUrl", "notify", "prefs", "trade", "journal", "width", "tab"]);
    prefs = { ...prefs, ...(st.prefs || {}) }; trade = st.trade || null; journal = st.journal || [];
    if (st.tab) tab = st.tab;
    $("balance").value = prefs.balance || ""; $("riskPct").value = prefs.riskPct || "";
    $("dailyLossR").value = prefs.dailyLossR || ""; $("maxTrades").value = prefs.maxTrades || ""; $("cooldownMin").value = prefs.cooldownMin || "";
    if (st.pos) { host.style.top = st.pos.top; host.style.left = st.pos.left; host.style.right = "auto"; }
    if (st.width) $("panel").style.setProperty("--w", st.width);
    if (st.collapsed) wrap.classList.add("collapsed");
    $("server").value = st.serverUrl || "";
    $("notify").checked = st.notify !== false;
    rerender();
  })();
  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest(".tab"); if (!b) return;
    tab = b.dataset.t; chrome.storage.local.set({ tab });
    if (editingId) { dropEmptyManual(editingId); editingId = null; }
    render(); $("body").scrollTop = tab === "ask" ? $("body").scrollHeight : 0;
    if (tab === "ask") setTimeout(() => q.focus(), 0);
  });
  $("min").onclick = () => { wrap.classList.add("collapsed"); chrome.storage.local.set({ collapsed: true }); };
  $("pill").onclick = () => { wrap.classList.remove("collapsed"); chrome.storage.local.set({ collapsed: false }); };
  $("refresh").onclick = () => { refresh(); loadPlan(true); };
  $("gear").onclick = () => $("settings").classList.toggle("open");
  $("saveSettings").onclick = async () => {
    prefs.balance = $("balance").value.trim(); prefs.riskPct = $("riskPct").value.trim();
    prefs.dailyLossR = $("dailyLossR").value.trim(); prefs.maxTrades = $("maxTrades").value.trim(); prefs.cooldownMin = $("cooldownMin").value.trim();
    await chrome.storage.local.set({ serverUrl: $("server").value.trim(), notify: $("notify").checked, prefs });
    $("settings").classList.remove("open"); refresh();
  };
  const q = $("q");
  const grow = () => { q.style.height = "auto"; q.style.height = Math.min(120, q.scrollHeight) + "px"; };
  const submitQ = () => { const v = q.value.trim(); if (!v || asking) return; q.value = ""; grow(); askAgent(v); };
  $("send").onclick = submitQ;
  q.addEventListener("input", grow);
  q.addEventListener("mousedown", () => setTimeout(() => q.focus(), 0));

  // Events from the panel never reach TradingView (keyguard.js stops them first); the few the
  // panel needs itself are handled here.
  function onPanelEvent(e) {
    const t = e.composedPath()[0];
    if (e.type === "keydown") {
      if (t === q && e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submitQ(); }
      else if (e.key === "Enter" && t?.closest?.(".editor") && t.tagName === "INPUT") { e.preventDefault(); t.closest(".editor").querySelector('[data-act="save"]')?.click(); }
      else if (e.key === "Escape" && t?.blur) t.blur();
    } else if (e.type === "mousedown" && e.button === 0 && t?.closest?.("#head") && !t.closest("button,.sym,input")) {
      const r = host.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      e.preventDefault();
    }
  }
  window.__zaEvent = onPanelEvent;
  if (!window.__zaGuard) { // keyguard.js not loaded (e.g. extension not reloaded yet): guard from here
    for (const ty of ["keydown", "keyup", "keypress", "mousedown"]) host.addEventListener(ty, (e) => { e.stopPropagation(); if (ty === "keydown" || ty === "mousedown") onPanelEvent(e); });
  }
  $("sym").onclick = () => {
    const v = prompt("Analyse a different symbol (leave empty to follow the chart).\nExamples: GC=F, RELIANCE.NS, ETHUSDT", override || "");
    if (v === null) return;
    override = v.trim() ? v.trim().toUpperCase() : null;
    ctx = null; tick();
  };
  // remember the width after a resize from the corner
  new ResizeObserver(() => {
    const w = $("panel").offsetWidth;
    if (w) chrome.storage.local.set({ width: w + "px" });
  }).observe($("panel"));

  window.addEventListener("mousemove", (e) => {
    if (!drag) return;
    host.style.left = Math.max(0, Math.min(innerWidth - 60, e.clientX - drag.dx)) + "px";
    host.style.top = Math.max(0, Math.min(innerHeight - 40, e.clientY - drag.dy)) + "px";
    host.style.right = "auto";
  });
  window.addEventListener("mouseup", () => {
    if (drag) chrome.storage.local.set({ pos: { top: host.style.top, left: host.style.left } });
    drag = null;
  });

  setInterval(tick, POLL_MS);
  tick();
})();
