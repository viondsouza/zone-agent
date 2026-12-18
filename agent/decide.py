"""Decision layer: Claude reviews the computed setups together with news/fundamentals (live web
search), the higher timeframes, the indicators on the trader's screen, and a chart capture, then
commits to one decision: LONG, SHORT, or NO TRADE.

Prices always come from setups.py (Claude never invents levels). The probability starts from the
setup's measured historical win rate and can be nudged at most +/-10 points with a stated reason.
"""
from __future__ import annotations

import json
import re

MODEL = "claude-opus-5-5"

SYSTEM = """You are the decision engine of a trader's personal TradingView assistant. The trader built
this tool to get a direct trade decision, so give one: LONG, SHORT, or NO_TRADE.

You receive: candidate setups computed from the chart, trend on several timeframes,
support/resistance and supply/demand zones, the text of indicators visible on the trader's screen,
and possibly a capture of the chart. Each setup has: entry, stop, TP1, TP2, reward:risk; "p" = the
historical chance TP1 was reached before the stop (sample size n); a GRADE = how well this whole
method has worked on THIS MARKET after costs (A >= +0.10R/trade, B >= +0.05R, C about break-even,
D = loses money here; in forward tests this market grade predicted future results, while a single
setup's own history did not); "expectancy_r" = this setup's own average R per trade after costs
with the recommended exit (treat as weak evidence); the recommended exit plan (a trailing stop,
which held up best out of sample); and session results (information only, not proven).
Setups that clearly lost money were already removed.

Process:
1. Use the web search tool if you have one, or the news section provided, to look for the latest news, sentiment and scheduled high-impact
   events (central banks, CPI, NFP, earnings, ...) for this instrument over the next 24 hours.
   Keep it to a few focused searches.
2. Weigh technicals (trend alignment across timeframes, zone quality, reward:risk, measured win
   rate and its sample size) against fundamentals/news and what the screen shows.
3. Choose exactly one setup by its index, or NO_TRADE when nothing has an edge, the setups
   conflict with strong higher-timeframe trend or news, or a high-impact event is due within
   about an hour. Prefer grade A, then B. Only pick a grade C setup if you explain why the
   current context is unusually strong, never in one-trade-per-day mode, and never pick grade D.
4. Probability: start from the chosen setup's historical win rate "p". You may adjust it by at
   most 10 percentage points, and must say why. Never state more than 75%. If n < 15, say the
   estimate is weak.
5. Use only the prices in the setups. You may advise waiting for a confirmation candle.
6. "management" must follow the setup's recommended exit plan (it was the most profitable exit on
   this chart's history), in plain words with the actual prices.

Write a short explanation (max ~120 words), then finish with exactly one fenced JSON block:
```json
{"decision": "LONG|SHORT|NO_TRADE", "setup_index": 0, "probability": 0.55,
 "probability_basis": "historical 53% (n=107), +2 for supportive news",
 "headline": "one-line summary of the trade or why no trade",
 "reasons": ["..."], "risks": ["..."],
 "news": [{"title": "...", "impact": "bullish|bearish|neutral", "source": "..."}],
 "events": [{"when": "...", "what": "...", "impact": "high|medium|low"}],
 "invalidation": "what would make this trade wrong",
 "management": "e.g. move stop to entry after TP1, close half at TP1"}
```
Use setup_index null for NO_TRADE."""


def _payload(ticker, interval, source, analysis, mtf, setups, screen_text, one_per_day) -> str:
    keep = ("top", "bottom", "kind", "strength", "touches", "flipped")

    def slim(x):  # the setup without bulky backtest internals
        bt = x["backtest"]
        best = bt["plans"][x["best_plan"]]
        return {k: x[k] for k in ("kind", "direction", "order", "entry", "sl", "tp1", "tp2", "rr1", "rr2", "confluence",
                                  "grade", "grade_reason", "expectancy_r", "best_plan_text", "reasons")} | {"market_edge": setups.get("edge"),
            "p": bt["p"], "n": bt["n"], "ci90": bt["ci90"],
            "best_exit_stats": {k: best[k] for k in ("n", "win_rate", "exp", "pf", "max_dd", "exp_oos")},
            "session": x.get("session")}
    s = [slim(x) for x in setups["setups"]]
    data = {
        "instrument": ticker, "timeframe": interval, "data_source": source.get("note"),
        "price": analysis["price"], "atr": analysis["atr"],
        "trend": {k: analysis["trend"][k] for k in ("label", "score", "adx", "ema20", "ema50", "ema200")},
        "timeframes": {tf: v.get("score") for tf, v in mtf.items()},
        "zones": [{k: z[k] for k in keep} for z in analysis["zones"]],
        "structure_breaks": analysis["structure_breaks"],
        "setups": s,
        "screen_indicators": screen_text[:3000] if screen_text else None,
        "mode": "ONE TRADE PER DAY: be strict. Only take a grade A setup (grade B only if it has expectancy >= 0.15R and nothing argues against it), otherwise NO_TRADE." if one_per_day else "normal",
    }
    return json.dumps(data, default=float)


def _parse(text: str) -> dict | None:
    blocks = re.findall(r"```json\s*(\{.*?\})\s*```", text, re.S)
    for b in reversed(blocks):
        try:
            return json.loads(b)
        except json.JSONDecodeError:
            continue
    return None


NEWS_SYSTEM = """You are a markets news desk. Using the web search results provided, list the latest
news, sentiment and scheduled high-impact events (central banks, CPI, NFP, PMI, earnings, geopolitics)
that matter for the given instrument over the next 24 hours. Be factual and short: at most 6 news
bullets and 5 events, each with its impact (bullish/bearish/neutral for the instrument, or
high/medium/low for events) and the date/time when known. Say clearly if the results look stale."""


def _decide_openrouter(ticker, interval, source, analysis, mtf, setups, screen_text, image_b64, image_type,
                       news, one_per_day) -> dict:
    from .llm import openrouter_chat

    news_text, sources = "", []
    if news:  # step 1: a focused web-search call, so the search query is about the instrument
        news_text, sources = openrouter_chat(
            NEWS_SYSTEM,
            [{"role": "user", "content": f"{ticker} latest news today and upcoming high-impact economic events this week"}],
            web=True, max_tokens=3000, effort="low")
    text = "Decide on this chart.\n" + _payload(ticker, interval, source, analysis, mtf, setups, screen_text, one_per_day)
    if news:
        text += "\n\nNEWS AND EVENTS (from a live web search just now):\n" + (news_text or "(no results)")
    else:
        text += "\n\n(News search is turned off: decide on technicals only and say so.)"
    img = f"data:{image_type};base64,{image_b64}" if image_b64 else None
    out, _ = openrouter_chat(SYSTEM, [{"role": "user", "content": text}], image_data_url=img,
                             max_tokens=8000, effort="medium")
    return {"text": out, "sources": sources}


def decide(ticker, interval, source, analysis, mtf, setups, *, screen_text="", image_b64=None,
           image_type="image/jpeg", news=True, one_per_day=False) -> dict:
    from .llm import model_name, require

    if require() == "openrouter":
        r = _decide_openrouter(ticker, interval, source, analysis, mtf, setups, screen_text, image_b64,
                               image_type, news, one_per_day)
        return _finish(r["text"], r["sources"], setups, model_name(), one_per_day)

    import anthropic

    client = anthropic.Anthropic()
    content: list[dict] = []
    if image_b64:
        content.append({"type": "image", "source": {"type": "base64", "media_type": image_type, "data": image_b64}})
    content.append({"type": "text", "text": "Decide on this chart.\n" + _payload(ticker, interval, source, analysis, mtf, setups, screen_text, one_per_day)})
    messages = [{"role": "user", "content": content}]
    tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": 4}] if news else []

    resp = None
    for _ in range(4):  # resume server-side tool loops that pause
        kwargs = dict(model=MODEL, max_tokens=16000, system=SYSTEM, messages=messages,
                      output_config={"effort": "medium"},
                      betas=["server-side-fallback-2026-07-01"], fallbacks="default")
        if tools:
            kwargs["tools"] = tools
        resp = client.beta.messages.create(**kwargs)
        if resp.stop_reason != "pause_turn":
            break
        messages = [messages[0], {"role": "assistant", "content": resp.content}]

    if resp.stop_reason == "refusal":
        return {"error": "The AI declined this request."}
    text = "".join(b.text for b in resp.content if b.type == "text").strip()
    sources = []
    for b in resp.content:
        if b.type == "web_search_tool_result" and isinstance(b.content, list):
            sources += [{"title": r.title, "url": r.url} for r in b.content if getattr(r, "type", "") == "web_search_result"]
    return _finish(text, sources, setups, MODEL, one_per_day)


def _finish(text: str, sources: list, setups: dict, model: str, one_per_day: bool = False) -> dict:
    decision = _parse(text) or {"decision": "NO_TRADE", "setup_index": None, "headline": "Could not parse a decision", "reasons": []}
    # Guard rails: the index must exist, the direction must match it, probability is capped.
    idx = decision.get("setup_index")
    if decision.get("decision") in ("LONG", "SHORT"):
        if not isinstance(idx, int) or not (0 <= idx < len(setups["setups"])):
            decision.update(decision="NO_TRADE", setup_index=None, probability=None, headline="Model picked an invalid setup; no trade")
        elif setups["setups"][idx]["direction"].upper() != decision["decision"]:
            decision["decision"] = setups["setups"][idx]["direction"].upper()
        else:
            pick = setups["setups"][idx]
            if pick["grade"] == "D" or (one_per_day and pick["grade"] not in ("A", "B")):
                decision.update(decision="NO_TRADE", setup_index=None, probability=None,
                                headline=(f"This market is grade D for this method (loses after costs): no trade" if pick["grade"] == "D"
                                          else f"Best option is only grade {pick['grade']}: no trade today under the 1-trade rule"))
    # The chance starts from the measured TP1 rate and may move at most 10 points either way.
    idx = decision.get("setup_index")
    if isinstance(decision.get("probability"), (int, float)):
        p = float(decision["probability"])
        if isinstance(idx, int) and 0 <= idx < len(setups["setups"]):
            base = setups["setups"][idx]["backtest"]["p"]
            p = max(base - 0.10, min(base + 0.10, p))
        decision["probability"] = round(max(0.0, min(0.75, p)), 3)
    explanation = re.sub(r"```json.*?```", "", text, flags=re.S).strip()
    return {"decision": decision, "explanation": explanation, "sources": sources[:8], "model": model}
