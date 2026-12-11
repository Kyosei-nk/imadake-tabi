"""値段の基準（安い／ふつう／高い の境目）を、記録から計算する純粋関数

- own    : 自分の記録が need_days 日以上たまったら、その日より前の「1日の代表値」の分布から決める
- market : それまでは、同じ泊数で出発日が前後30日の価格（カレンダー）の分布を仮の基準にする
どちらも、安い方から25%の位置を「安い」、75%の位置を「高い」の境目にする。
保存済みの記録から毎回計算し直すので、計算方法を変えても過去にさかのぼって反映される。
"""
from __future__ import annotations

from statistics import median

MIN_MARKET = 8      # 仮の基準に必要な、価格のある日の数
MIN_WIDTH = 0.03    # 値動きが小さいとき、境目が中央値に張り付かないようにする幅


def quantile(values: list[float], q: float) -> float:
    v = sorted(values)
    pos = (len(v) - 1) * q
    i = int(pos)
    return v[i] + (v[min(i + 1, len(v) - 1)] - v[i]) * (pos - i)


def bands(values: list[float]) -> dict:
    mid = median(values)
    return {"cheap": round(min(quantile(values, .25), mid * (1 - MIN_WIDTH))),
            "mid": round(mid),
            "high": round(max(quantile(values, .75), mid * (1 + MIN_WIDTH)))}


def verdict(price: float, b: dict) -> str:
    return "cheap" if price <= b["cheap"] else "high" if price >= b["high"] else "fair"


def series(history: list[dict], market: dict, depart: str, need_days: int = 14) -> list[dict]:
    """日ごとの {d, low, mid_price, src, cheap, mid, high}。基準がまだない日は src=None
    market: {"2026-12-11": {"2027-03-17": 120550, ...}, ...}（取得日 → 出発日 → 価格）
    """
    days: dict[str, list[int]] = {}
    for h in history:
        days.setdefault(h["t"][:10], []).append(h["price"])
    out, prior = [], []
    for d in sorted(days):
        row = {"d": d, "low": min(days[d]), "price": round(median(days[d])), "src": None}
        if len(prior) >= need_days:
            row |= {"src": "own", **bands(prior)}
        else:
            snaps = [k for k in market if k <= d]
            near = [p for dep, p in market[max(snaps)].items() if dep != depart] if snaps else []
            if len(near) >= MIN_MARKET:
                row |= {"src": "market", **bands(near)}
        out.append(row)
        prior.append(row["price"])
    return out


def current(history: list[dict], rows: list[dict], need_days: int = 14) -> dict | None:
    """最新価格を今日の基準と比べた結果"""
    if not history or not rows:
        return None
    out = {"days": len(rows), "need_days": need_days, "src": rows[-1]["src"]}
    if out["src"]:
        b = {k: rows[-1][k] for k in ("cheap", "mid", "high")}
        out |= {**b, "verdict": verdict(history[-1]["price"], b)}
    return out
