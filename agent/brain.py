"""The 'analyst' layer: turns the computed structure into a plain-language trading brief with Claude.

The numbers (zones, trend, breaks) come from analysis.py — Claude only explains and prioritises
them, it does not invent levels. Optional: everything else works without credentials.
"""
from __future__ import annotations

import json

from .llm import openrouter_chat, require

MODEL = "claude-opus-5-5"

SYSTEM = """You are a technical-analysis assistant embedded in a trader's terminal.
You receive machine-computed market structure (trend, support/resistance zones, supply/demand
zones, breaks of structure) for one symbol and several timeframes.

Write a compact brief (max ~180 words) with these sections:
**Trend** – one line per timeframe and whether they agree.
**Key zones** – the 2–4 zones that matter most right now, with prices, and why.
**Scenarios** – "If price ... then ..." for both directions, each with an invalidation level.
**Watch** – the single most important thing to watch next.

Rules: use only the levels given to you; never invent prices. Describe conditions, not
instructions — no "buy"/"sell" calls, position sizes or targets framed as advice."""


def _compact(analysis: dict, mtf: dict) -> dict:
    keep = ("top", "bottom", "kind", "strength", "touches", "flipped", "notes")
    return {
        "price": analysis["price"],
        "atr": analysis["atr"],
        "trend": {k: analysis["trend"][k] for k in ("label", "score", "adx", "ema20", "ema50", "ema200")}
        | {"structure": analysis["trend"]["structure"]["labels"]},
        "zones": [{k: z[k] for k in keep} for z in analysis["zones"]],
        "structure_breaks": analysis["structure_breaks"],
        "alerts": [a["msg"] for a in analysis["alerts"]],
        "higher_timeframes": mtf,
    }


ASK_SYSTEM = """You are a technical-analysis assistant inside a trader's TradingView browser extension.
Each question comes with fresh machine-computed market structure for the chart the trader is
looking at (trend per timeframe, support/resistance and supply/demand zones with strength 0-100,
breaks of structure, alerts).

Answer the question directly and briefly (under ~150 words unless asked for more), citing the
exact zone prices you were given. Use only those levels; never invent prices. If the data can't
answer the question, say what it does show. Describe conditions and scenarios, not instructions:
no buy/sell calls, position sizes, or targets framed as advice."""


def ask(symbol: str, interval: str, analysis: dict, mtf: dict, question: str, history: list | None = None) -> str:
    payload = json.dumps(_compact(analysis, mtf), default=float)
    messages: list[dict] = []
    for turn in (history or [])[-6:]:  # short memory of the conversation in this panel
        role, content = turn.get("role"), str(turn.get("content") or "")[:2000]
        if role not in ("user", "assistant") or not content:
            continue
        if not messages and role != "user":
            continue  # history must start with the user
        if messages and messages[-1]["role"] == role:
            messages[-1]["content"] += "\n\n" + content  # keep turns alternating
        else:
            messages.append({"role": role, "content": content})
    if messages and messages[-1]["role"] == "user":
        messages.append({"role": "assistant", "content": "(no answer)"})
    messages.append({"role": "user", "content": f"Chart: {symbol} {interval}\nLatest structure:\n{payload}\n\nQuestion: {question}"})
    if require() == "openrouter":
        return openrouter_chat(ASK_SYSTEM, messages)[0]
    import anthropic

    client = anthropic.Anthropic()
    resp = client.beta.messages.create(
        model=MODEL,
        max_tokens=4000,
        system=ASK_SYSTEM,
        output_config={"effort": "low"},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=messages,
    )
    if resp.stop_reason == "refusal":
        return "The AI analyst declined to answer that."
    return "".join(b.text for b in resp.content if b.type == "text").strip()


def write_brief(symbol: str, interval: str, analysis: dict, mtf: dict) -> str:
    if require() == "openrouter":
        payload = json.dumps(_compact(analysis, mtf), default=float)
        return openrouter_chat(SYSTEM, [{"role": "user", "content": f"Symbol: {symbol}  Chart timeframe: {interval}\n\n{payload}"}])[0]
    import anthropic

    client = anthropic.Anthropic()  # ANTHROPIC_API_KEY or an `ant auth login` profile
    payload = json.dumps(_compact(analysis, mtf), default=float)
    resp = client.beta.messages.create(
        model=MODEL,
        max_tokens=4000,
        system=SYSTEM,
        output_config={"effort": "low"},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=[{"role": "user", "content": f"Symbol: {symbol}  Chart timeframe: {interval}\n\n{payload}"}],
    )
    if resp.stop_reason == "refusal":
        return "The AI analyst declined to write a brief for this request."
    return "".join(b.text for b in resp.content if b.type == "text").strip()
