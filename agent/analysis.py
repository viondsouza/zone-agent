"""Market structure engine: support/resistance zones, supply/demand, trend, BOS/CHoCH.

Pure functions over an OHLCV DataFrame with columns: time, open, high, low, close, volume.
No look-ahead: pivots need `k` bars on each side, so the newest `k` bars never create a pivot.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict, field

import numpy as np
import pandas as pd


# ---------------------------------------------------------------- indicators
def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    prev_close = df["close"].shift(1)
    tr = pd.concat(
        [df["high"] - df["low"], (df["high"] - prev_close).abs(), (df["low"] - prev_close).abs()],
        axis=1,
    ).max(axis=1)
    return tr.ewm(alpha=1 / n, adjust=False).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    return s.ewm(span=n, adjust=False).mean()


def adx(df: pd.DataFrame, n: int = 14) -> pd.Series:
    up = df["high"].diff()
    down = -df["low"].diff()
    plus_dm = np.where((up > down) & (up > 0), up, 0.0)
    minus_dm = np.where((down > up) & (down > 0), down, 0.0)
    a = atr(df, n)
    plus_di = 100 * pd.Series(plus_dm, index=df.index).ewm(alpha=1 / n, adjust=False).mean() / a
    minus_di = 100 * pd.Series(minus_dm, index=df.index).ewm(alpha=1 / n, adjust=False).mean() / a
    dx = 100 * (plus_di - minus_di).abs() / (plus_di + minus_di).replace(0, np.nan)
    return dx.ewm(alpha=1 / n, adjust=False).mean().fillna(0)


# ------------------------------------------------------------------- pivots
def find_pivots(df: pd.DataFrame, k: int = 5) -> list[dict]:
    """Fractal swing points: a high (low) that is the extreme of the k bars on each side."""
    highs, lows = df["high"].to_numpy(), df["low"].to_numpy()
    pivots = []
    for i in range(k, len(df) - k):
        win_h = highs[i - k : i + k + 1]
        win_l = lows[i - k : i + k + 1]
        if highs[i] == win_h.max() and (win_h == highs[i]).sum() == 1:
            pivots.append({"i": i, "time": int(df["time"].iat[i]), "price": float(highs[i]), "kind": "high"})
        if lows[i] == win_l.min() and (win_l == lows[i]).sum() == 1:
            pivots.append({"i": i, "time": int(df["time"].iat[i]), "price": float(lows[i]), "kind": "low"})
    pivots.sort(key=lambda p: p["i"])
    return pivots


# -------------------------------------------------------------------- zones
@dataclass
class Zone:
    top: float
    bottom: float
    kind: str  # "support" | "resistance" | "supply" | "demand"
    strength: int  # 0-100
    touches: int
    first_time: int
    last_time: int
    flipped: bool = False  # acted as both support and resistance
    fresh: bool = True  # supply/demand not yet revisited
    notes: list[str] = field(default_factory=list)

    @property
    def mid(self) -> float:
        return (self.top + self.bottom) / 2

    def to_dict(self) -> dict:
        d = asdict(self)
        d["mid"] = self.mid
        return d


def sr_zones(df: pd.DataFrame, pivots: list[dict], cur_atr: float, max_per_side: int = 4) -> list[Zone]:
    """Cluster swing points that sit within ~0.6 ATR of each other into horizontal zones."""
    if not pivots or cur_atr <= 0:
        return []
    price = float(df["close"].iat[-1])
    tol = 0.6 * cur_atr
    pts = sorted(pivots, key=lambda p: p["price"])

    clusters: list[list[dict]] = [[pts[0]]]
    for p in pts[1:]:
        # Compare to the cluster's lowest price so zones can't chain into huge bands.
        if p["price"] - clusters[-1][0]["price"] <= tol:
            clusters[-1].append(p)
        else:
            clusters.append([p])

    n = len(df)
    highs, lows, closes = df["high"].to_numpy(), df["low"].to_numpy(), df["close"].to_numpy()
    vol = df["volume"].to_numpy()
    avg_vol = float(np.nanmean(vol)) or 1.0
    zones: list[Zone] = []
    for c in clusters:
        prices = [p["price"] for p in c]
        top, bottom = max(prices), min(prices)
        # Give every zone a minimum thickness so single pivots still read as a zone.
        pad = max(0.0, (0.25 * cur_atr - (top - bottom) / 2))
        top, bottom = top + pad, bottom - pad

        # Rejections: wicks into the zone that closed back outside it.
        rejections = int(
            (((highs >= bottom) & (closes < bottom)) | ((lows <= top) & (closes > top))).sum()
        )
        kinds = {p["kind"] for p in c}
        last_i = max(p["i"] for p in c)
        recency = 1 - (n - 1 - last_i) / n  # 1.0 = just formed
        vol_factor = float(np.mean([vol[p["i"]] for p in c])) / avg_vol

        score = (
            11 * min(len(c), 5)  # swing touches: up to 55
            + 1.5 * min(rejections, 10)  # wick rejections: up to 15
            + 15 * recency  # up to 15
            + 5 * min(vol_factor, 2)  # volume at swings: up to 10
            + (5 if len(kinds) == 2 else 0)  # S/R flip
        )
        strength = int(max(0, min(100, score)))
        kind = "resistance" if bottom > price else "support" if top < price else (
            "resistance" if price < (top + bottom) / 2 else "support"
        )
        notes = []
        if len(kinds) == 2:
            notes.append("role reversal (S/R flip)")
        if vol_factor > 1.5:
            notes.append("high-volume swings")
        zones.append(
            Zone(
                top=float(top), bottom=float(bottom), kind=kind, strength=strength, touches=len(c),
                first_time=min(p["time"] for p in c), last_time=max(p["time"] for p in c),
                flipped=len(kinds) == 2, notes=notes,
            )
        )

    # Merge zones that touch or nearly touch, as long as the result stays reasonably thin.
    zones.sort(key=lambda z: z.bottom)
    merged: list[Zone] = []
    for z in zones:
        m = merged[-1] if merged else None
        if m and z.bottom - m.top < 0.35 * cur_atr and max(z.top, m.top) - m.bottom <= 1.5 * cur_atr:
            m.top = max(m.top, z.top)
            m.touches += z.touches
            m.strength = min(100, max(m.strength, z.strength) + 5)
            m.first_time, m.last_time = min(m.first_time, z.first_time), max(m.last_time, z.last_time)
            m.flipped = m.flipped or z.flipped
            m.notes = sorted(set(m.notes) | set(z.notes))
        else:
            merged.append(z)
    zones = merged
    for z in zones:
        z.kind = "resistance" if z.mid >= price else "support"

    above = sorted([z for z in zones if z.mid >= price], key=lambda z: z.mid)
    below = sorted([z for z in zones if z.mid < price], key=lambda z: -z.mid)
    # Keep the strongest few on each side, but always keep the nearest one.
    def pick(side: list[Zone]) -> list[Zone]:
        if not side:
            return []
        nearest = side[0]
        best = sorted(side, key=lambda z: -z.strength)[:max_per_side]
        if nearest not in best:
            best = best[:-1] + [nearest]
        return best

    return pick(above) + pick(below)


def supply_demand_zones(df: pd.DataFrame, a: pd.Series, lookback: int = 300, max_each: int = 3) -> list[Zone]:
    """Base-before-impulse zones: a quiet candle followed by a large displacement candle."""
    start = max(1, len(df) - lookback)
    o, h, l, c = (df[x].to_numpy() for x in ("open", "high", "low", "close"))
    t = df["time"].to_numpy()
    out: list[Zone] = []
    for i in range(start, len(df) - 1):
        rng = h[i] - l[i]
        body = abs(c[i] - o[i])
        if a.iat[i] <= 0 or rng < 1.8 * a.iat[i] or body < 0.6 * rng:
            continue
        base = i - 1
        if (h[base] - l[base]) > 1.0 * a.iat[base]:
            continue  # base candle must be small
        bullish = c[i] > o[i]
        top, bottom = float(h[base]), float(l[base])
        after_h, after_l = h[i + 1 :], l[i + 1 :]
        # Fresh = price has not come back into the zone since the impulse.
        mitigated = bool((after_l <= top).any()) if bullish else bool((after_h >= bottom).any())
        if mitigated:
            continue
        strength = int(min(100, 40 + 20 * (rng / a.iat[i] - 1.8) + 20 * (1 - (len(df) - i) / lookback)))
        out.append(
            Zone(
                top=top, bottom=bottom, kind="demand" if bullish else "supply",
                strength=max(30, strength), touches=0, first_time=int(t[base]), last_time=int(t[i]),
                notes=[f"impulse {rng / a.iat[i]:.1f}x ATR"],
            )
        )
    demand = sorted([z for z in out if z.kind == "demand"], key=lambda z: -z.last_time)[:max_each]
    supply = sorted([z for z in out if z.kind == "supply"], key=lambda z: -z.last_time)[:max_each]
    return demand + supply


# -------------------------------------------------------------------- trend
def market_structure(pivots: list[dict]) -> dict:
    highs = [p for p in pivots if p["kind"] == "high"][-3:]
    lows = [p for p in pivots if p["kind"] == "low"][-3:]
    labels = []
    if len(highs) >= 2:
        labels.append("HH" if highs[-1]["price"] > highs[-2]["price"] else "LH")
    if len(lows) >= 2:
        labels.append("HL" if lows[-1]["price"] > lows[-2]["price"] else "LL")
    if labels == ["HH", "HL"]:
        bias = "bullish"
    elif labels == ["LH", "LL"]:
        bias = "bearish"
    else:
        bias = "mixed"
    return {
        "bias": bias,
        "labels": labels,
        "last_swing_high": highs[-1] if highs else None,
        "last_swing_low": lows[-1] if lows else None,
    }


def trend(df: pd.DataFrame, pivots: list[dict], a: pd.Series) -> dict:
    close = df["close"]
    e20, e50, e200 = ema(close, 20), ema(close, 50), ema(close, 200)
    price = float(close.iat[-1])
    cur_atr = float(a.iat[-1]) or 1e-9
    adx_v = float(adx(df).iat[-1])
    slope50 = float((e50.iat[-1] - e50.iat[-10]) / cur_atr) if len(df) > 10 else 0.0
    ms = market_structure(pivots)

    score = 0.0
    score += 15 if price > e20.iat[-1] else -15
    score += 15 if e20.iat[-1] > e50.iat[-1] else -15
    score += 20 if e50.iat[-1] > e200.iat[-1] else -20
    score += max(-20, min(20, slope50 * 8))
    score += {"bullish": 30, "bearish": -30}.get(ms["bias"], 0)
    # A weak ADX means chop: shrink conviction toward zero.
    if adx_v < 18:
        score *= 0.6
    score = int(max(-100, min(100, score)))

    if score >= 60:
        label = "Strong Uptrend"
    elif score >= 25:
        label = "Uptrend"
    elif score <= -60:
        label = "Strong Downtrend"
    elif score <= -25:
        label = "Downtrend"
    else:
        label = "Range / Consolidation"

    return {
        "label": label,
        "score": score,
        "adx": round(adx_v, 1),
        "ema20": float(e20.iat[-1]),
        "ema50": float(e50.iat[-1]),
        "ema200": float(e200.iat[-1]),
        "ema50_slope_atr": round(slope50, 2),
        "structure": ms,
    }


def structure_breaks(df: pd.DataFrame, pivots: list[dict], trend_score: int) -> list[dict]:
    """Break of Structure (with trend) / Change of Character (against trend) on closes."""
    events = []
    closes, times = df["close"].to_numpy(), df["time"].to_numpy()
    highs = [p for p in pivots if p["kind"] == "high"]
    lows = [p for p in pivots if p["kind"] == "low"]
    for p in highs[-4:]:
        after = np.nonzero(closes[p["i"] + 1 :] > p["price"])[0]
        if len(after):
            j = p["i"] + 1 + int(after[0])
            events.append({"time": int(times[j]), "price": p["price"], "direction": "bullish",
                           "type": "BOS" if trend_score >= 0 else "CHoCH", "from_time": p["time"]})
    for p in lows[-4:]:
        after = np.nonzero(closes[p["i"] + 1 :] < p["price"])[0]
        if len(after):
            j = p["i"] + 1 + int(after[0])
            events.append({"time": int(times[j]), "price": p["price"], "direction": "bearish",
                           "type": "BOS" if trend_score <= 0 else "CHoCH", "from_time": p["time"]})
    events.sort(key=lambda e: e["time"])
    return events[-4:]


# ------------------------------------------------------------------- top level
def fmt(x: float) -> str:
    ax = abs(x)
    d = 2 if ax >= 100 else 4 if ax >= 1 else 6
    return f"{x:,.{d}f}"


def pivot_k(interval: str) -> int:
    return {"1m": 4, "3m": 4, "5m": 5, "15m": 5, "30m": 5, "1h": 5, "2h": 5, "4h": 4, "1d": 3, "1w": 3}.get(interval, 5)


def analyze(df: pd.DataFrame, interval: str = "1h") -> dict:
    df = df.reset_index(drop=True)
    if len(df) < 60:
        return {"error": "not enough candles (need 60+)"}
    a = atr(df)
    cur_atr = float(a.iat[-1])
    price = float(df["close"].iat[-1])
    pivots = find_pivots(df, pivot_k(interval))

    t = trend(df, pivots, a)
    zones = sr_zones(df, pivots, cur_atr) + supply_demand_zones(df, a)
    zone_dicts = [z.to_dict() for z in zones]

    sr = [z for z in zones if z.kind in ("support", "resistance")]
    res = sorted([z for z in sr if z.bottom > price], key=lambda z: z.bottom)
    sup = sorted([z for z in sr if z.top < price], key=lambda z: -z.top)
    inside = [z for z in zones if z.bottom <= price <= z.top]

    alerts = []
    for z in inside:
        alerts.append({"type": "inside", "price": z.mid, "level": "high", "msg": f"Price is INSIDE {z.kind} zone {fmt(z.bottom)}–{fmt(z.top)} (strength {z.strength})"})
    if res and (res[0].bottom - price) < 0.5 * cur_atr:
        alerts.append({"type": "near", "price": res[0].mid, "level": "medium", "msg": f"Approaching resistance {fmt(res[0].bottom)} ({(res[0].bottom - price) / cur_atr:.2f} ATR away)"})
    if sup and (price - sup[0].top) < 0.5 * cur_atr:
        alerts.append({"type": "near", "price": sup[0].mid, "level": "medium", "msg": f"Approaching support {fmt(sup[0].top)} ({(price - sup[0].top) / cur_atr:.2f} ATR away)"})

    breaks = structure_breaks(df, pivots, t["score"])
    last_bar_time = int(df["time"].iat[-1])
    for b in breaks:
        if b["time"] >= int(df["time"].iat[max(0, len(df) - 3)]):
            alerts.append({"type": "break", "price": b["price"], "level": "high", "msg": f"{b['type']} {b['direction']} through {fmt(b['price'])}"})

    return {
        "price": price,
        "atr": cur_atr,
        "time": last_bar_time,
        "trend": t,
        "zones": zone_dicts,
        "nearest_support": sup[0].to_dict() if sup else None,
        "nearest_resistance": res[0].to_dict() if res else None,
        "structure_breaks": breaks,
        "pivots": [{"time": p["time"], "price": p["price"], "kind": p["kind"]} for p in pivots[-30:]],
        "alerts": alerts,
    }


class AlertGate:
    """Suppresses repeats: an alert fires again only if it is a new type, at a different level
    (more than 0.5 ATR away from the last one of that type), or after the cooldown."""

    def __init__(self, cooldown_s: float = 900):
        self.cooldown = cooldown_s
        self.sent: list[tuple[str, float, float]] = []  # (type, price, when)

    def new(self, alerts: list[dict], cur_atr: float, now: float) -> list[dict]:
        self.sent = [x for x in self.sent if now - x[2] < self.cooldown]
        out = []
        for a in alerts:
            if any(t == a["type"] and abs(p - a["price"]) < 0.5 * cur_atr for t, p, _ in self.sent):
                continue
            self.sent.append((a["type"], a["price"], now))
            out.append(a)
        return out
