"""Which AI the agent talks to.

- Claude (Anthropic) when `ant auth login` or ANTHROPIC_API_KEY is set up.
- Otherwise OpenRouter (default model: Gemini) when OPENROUTER_API_KEY is in the project's .env.

Keys live in `.env` at the project root (readable only by you, never committed or sent to the
browser extension).
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_OPENROUTER_MODEL = "google/gemini-4-argon"


def load_env() -> None:
    f = ROOT / ".env"
    if not f.exists():
        return
    for line in f.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k, v = k.strip(), v.strip().strip('"').strip("'")
        if v and k not in os.environ:
            os.environ[k] = v


load_env()


def provider() -> str | None:
    if os.environ.get("ANTHROPIC_API_KEY") or (Path.home() / ".config/anthropic/credentials").exists():
        return "anthropic"
    if os.environ.get("OPENROUTER_API_KEY"):
        return "openrouter"
    return None


def model_name() -> str | None:
    p = provider()
    if p == "anthropic":
        return "claude-opus-5-5"
    if p == "openrouter":
        return os.environ.get("OPENROUTER_MODEL") or DEFAULT_OPENROUTER_MODEL
    return None


class NoCredentials(Exception):
    pass


def require() -> str:
    p = provider()
    if not p:
        raise NoCredentials("No AI credentials: run `ant auth login`, or put OPENROUTER_API_KEY=... in the "
                            "project's .env file, then restart ./start.sh.")
    return p


def openrouter_chat(system: str, messages: list[dict], *, image_data_url: str | None = None, web: bool = False,
                    max_tokens: int = 4000, effort: str = "low") -> tuple[str, list[dict]]:
    """messages: [{role, content: str}]. The image, if any, is attached to the last user message.
    Returns (text, sources)."""
    msgs = [{"role": "system", "content": system}] + [dict(m) for m in messages]
    if image_data_url:
        last = msgs[-1]
        last["content"] = [{"type": "text", "text": last["content"]},
                           {"type": "image_url", "image_url": {"url": image_data_url}}]
    body = {"model": model_name(), "messages": msgs, "max_tokens": max_tokens, "reasoning": {"effort": effort}}
    if web:
        body["plugins"] = [{"id": "web", "max_results": 5}]
    req = urllib.request.Request(OPENROUTER_URL, data=json.dumps(body).encode(), method="POST", headers={
        "Authorization": f"Bearer {os.environ['OPENROUTER_API_KEY']}",
        "Content-Type": "application/json",
        "X-Title": "Zone Agent",
    })
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            data = json.loads(r.read())
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:300]
        raise RuntimeError(f"OpenRouter {e.code}: {detail}") from None
    if "error" in data:
        raise RuntimeError(f"OpenRouter: {data['error'].get('message', data['error'])}")
    msg = data["choices"][0]["message"]
    content = msg.get("content") or ""
    if isinstance(content, list):
        content = "".join(p.get("text", "") for p in content if isinstance(p, dict))
    sources, seen = [], set()
    for a in msg.get("annotations") or []:
        c = a.get("url_citation") or {}
        if c.get("url") and c["url"] not in seen:
            seen.add(c["url"])
            sources.append({"title": c.get("title") or c["url"], "url": c["url"]})
    return content.strip(), sources
