"""相場（安い／ふつう／高い の境目）を、集めた値段から計算する純粋関数

market.json には、取得した日ごとに「出発が約2か月のあいだ・3〜9泊」の全部の値段が残っている。
それを全部まとめて並べ、安い方から25%の位置を「安い」、75%の位置を「高い」の境目にする。
記録が増えるほど件数が増える。毎回はじめから計算し直すので、計算方法を変えても過去の記録に反映される。
"""
from __future__ import annotations

from datetime import date, timedelta
from statistics import median

MIN_COUNT = 20      # 相場を出すのに必要な件数
MIN_WIDTH = 0.03    # 値動きが小さいとき、境目が真ん中に張り付かないようにする幅


def key(dep: str, ret: str) -> str:
    """"2027-03-18","2027-03-22" → "2027-03-18+4"（出発日＋泊数）"""
    return f"{dep}+{(date.fromisoformat(ret) - date.fromisoformat(dep)).days}"


def split(k: str) -> tuple[str, str]:
    dep, n = k.split("+")
    return dep, (date.fromisoformat(dep) + timedelta(days=int(n))).isoformat()


def quantile(values: list[float], q: float) -> float:
    v = sorted(values)
    pos = (len(v) - 1) * q
    i = int(pos)
    return v[i] + (v[min(i + 1, len(v) - 1)] - v[i]) * (pos - i)


def verdict(price: float, b: dict) -> str:
    return "cheap" if price <= b["cheap"] else "high" if price >= b["high"] else "fair"


def current(history: list[dict], market: dict) -> dict | None:
    """集めた値段の相場と、最新価格の位置"""
    pool = [p for day in market.values() for p in day.values()]
    if not history or len(pool) < MIN_COUNT:
        return None
    mid = median(pool)
    b = {"count": len(pool), "days": len(market),
         "cheap": round(min(quantile(pool, .25), mid * (1 - MIN_WIDTH))),
         "mid": round(mid),
         "high": round(max(quantile(pool, .75), mid * (1 + MIN_WIDTH)))}
    return {**b, "verdict": verdict(history[-1]["price"], b)}


# ---------------- 予定に合う日程 ----------------
def conflict(dep: str, ret: str, plan: dict, lag: int = 0) -> str | None:
    """予定とぶつかるなら、その理由。lag は現地を出てから日本に着くまでの日数"""
    home = (date.fromisoformat(ret) + timedelta(days=lag)).isoformat()
    if dep < plan["from"]:
        return "範囲外"
    for b in plan.get("busy", []):
        if dep <= b["to"] and home >= b["from"]:
            return b["label"]
    if home > plan["until"]:
        return plan["until_label"]
    return None


def pairs(market: dict, plan: dict, lag: int) -> dict:
    """画面用：予定に合う日程だけの、日ごとの値段 {"days": [...], "prices": {"2027-03-18+4": [101400, null, ...]}}"""
    days = sorted(market)
    keys = sorted({k for d in days for k in market[d] if not conflict(*split(k), plan, lag)})
    return {"days": days, "prices": {k: [market[d].get(k) for d in days] for k in keys}}
