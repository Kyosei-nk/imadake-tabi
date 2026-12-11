"""通知ルールの判定（純粋関数。テストしやすいようにネットワーク処理は持たない）"""
from __future__ import annotations

from datetime import datetime, timedelta

PRIO_HIGH, PRIO_DEFAULT, PRIO_LOW, PRIO_MIN = "high", "default", "low", "min"


def yen(n: int | float) -> str:
    return f"¥{int(round(n)):,}"


def signed_yen(n: int | float) -> str:
    return ("+" if n > 0 else "−" if n < 0 else "±") + f"{abs(int(round(n))):,}"


def _parse(t: str) -> datetime:
    return datetime.fromisoformat(t)


def _in_cooldown(state: dict, kind: str, now: datetime, hours: float) -> bool:
    last = state.get("last_sent", {}).get(kind)
    return bool(last) and now - _parse(last) < timedelta(hours=hours)


def _price_about(history: list[dict], when: datetime) -> dict | None:
    """when 以前で一番新しい観測（例: 24時間前の価格）"""
    older = [h for h in history if _parse(h["t"]) <= when]
    return older[-1] if older else None


def describe(obs: dict) -> str:
    parts = [obs.get("airline") or ""]
    if "stops" in obs:
        parts.append("直行" if obs["stops"] == 0 else f"乗継{obs['stops']}回")
    if obs.get("out_dep"):
        parts.append(f"往 {obs['out_dep']}発")
    if obs.get("ret_dep"):
        parts.append(f"復 {obs['ret_dep']}発")
    return " / ".join(p for p in parts if p)


def evaluate(route: dict, history: list[dict], state: dict, obs: dict | None,
             error: str | None, now: datetime, rules: dict) -> tuple[list[dict], dict]:
    """1路線ぶんの判定。
    history: これまでの成功観測（obs はまだ含まない）
    返り値: (送る通知のリスト, 更新後の state)
    """
    state = {**state, "last_sent": dict(state.get("last_sent", {}))}
    notes: list[dict] = []
    name = route["name"]

    def send(kind: str, title: str, body: str, prio: str, tags: str):
        notes.append({"kind": kind, "route": route["id"], "title": title,
                      "body": body, "priority": prio, "tags": tags})
        state["last_sent"][kind] = now.isoformat()

    # ---- 失敗 ----
    if obs is None:
        state["fail_streak"] = state.get("fail_streak", 0) + 1
        if state["fail_streak"] >= rules["fail_streak_alert"] and not state.get("fail_alerted"):
            send("fail", f"⚠ 取得失敗が続いています（{name}）",
                 f"{state['fail_streak']}回連続で失敗。最後のエラー: {error}", PRIO_HIGH, "warning")
            state["fail_alerted"] = True
        return notes, state

    # ---- 復旧 ----
    if state.get("fail_alerted"):
        send("recover", f"✅ 取得が復旧しました（{name}）", f"現在 {yen(obs['price'])}", PRIO_DEFAULT, "white_check_mark")
    state["fail_streak"] = 0
    state["fail_alerted"] = False

    price = obs["price"]
    detail = describe(obs)
    prior = [h["price"] for h in history]
    fired = False

    # ---- 目標価格割れ ----
    target = route.get("target_price")
    if target:
        hit = state.get("target_hit_price")
        if price <= target and (hit is None or price < hit):
            send("target", f"🎯 目標価格以下！ {name} {yen(price)}",
                 f"目標 {yen(target)} 以下になりました。{detail}", PRIO_HIGH, "dart")
            state["target_hit_price"] = price
            fired = True
        elif price > target:
            state["target_hit_price"] = None

    # ---- 最安値更新 ----
    if len(prior) >= rules["min_obs_for_low"] and price < min(prior) and not fired:
        send("low", f"🔥 最安値更新 {name} {yen(price)}",
             f"これまでの最安 {yen(min(prior))} → {yen(price)}（{signed_yen(price - min(prior))}）\n{detail}",
             PRIO_HIGH, "fire")
        fired = True

    # ---- 値下がり（前回通知した価格が基準） ----
    base = state.get("base_price")
    if base is None:
        state["base_price"] = price
        base = price
    diff = price - base
    if not fired and diff < 0 and -diff >= rules["drop_yen"] and -diff / base * 100 >= rules["drop_pct"] \
            and not _in_cooldown(state, "drop", now, rules["cooldown_hours"]):
        send("drop", f"▼ 値下がり {name} {yen(price)}",
             f"前回通知 {yen(base)} から {signed_yen(diff)}\n{detail}", PRIO_DEFAULT, "chart_with_downwards_trend")
        fired = True

    # ---- 急騰（24時間前比） ----
    day_ago = _price_about(history, now - timedelta(hours=24))
    if day_ago and not fired:
        d = price - day_ago["price"]
        if d > 0 and (d >= rules["rise_yen"] or d / day_ago["price"] * 100 >= rules["rise_pct"]) \
                and not _in_cooldown(state, "rise", now, rules["cooldown_hours"]):
            send("rise", f"▲ 値上がり {name} {yen(price)}",
                 f"24時間前 {yen(day_ago['price'])} から {signed_yen(d)}。買うなら早めに検討を。", PRIO_LOW, "chart_with_upwards_trend")
            fired = True

    if fired:
        state["base_price"] = price
    return notes, state


VERDICTS = {"cheap": "安い", "fair": "ふつう", "high": "高い"}


def summary_line(title: str, history: list[dict], verdict: str | None, now: datetime) -> str:
    """朝のまとめの1行。例: インド ¥106,380（ふつう・前日比 −1,200）"""
    if not history:
        return f"{title} 価格なし"
    cur = history[-1]
    notes = [VERDICTS[verdict]] if verdict else []
    if cur.get("provisional"):
        notes.append("目安")
    prev = _price_about(history[:-1], now - timedelta(hours=24))
    if prev:
        notes.append(f"前日比 {signed_yen(cur['price'] - prev['price'])}")
    return f"{title} {yen(cur['price'])}" + (f"（{'・'.join(notes)}）" if notes else "")


# ---------------- 買い時アドバイス ----------------
LEVELS = {"wait": 0, "consider": 1, "buy": 2, "urgent": 3}
LABELS = {"wait": "様子見", "consider": "買い検討", "buy": "買い推奨", "urgent": "今すぐ購入を"}


def advise(route: dict, history: list[dict], now: datetime, depart: str, a: dict,
           base: dict | None = None) -> dict:
    """history（最新を含む）と値段の基準 base から買い時を判定。返り値 {level, label, reason}"""
    def out(level, reason):
        return {"level": level, "label": LABELS[level], "reason": reason}

    if not history:
        return out("wait", "データ待ち")
    days = (datetime.fromisoformat(depart).date() - now.date()).days
    price = history[-1]["price"]
    low = min(h["price"] for h in history)
    target = route.get("target_price")
    by = (datetime.fromisoformat(depart).date() - timedelta(days=a["buy_by_days"]))
    by_s = f"{by.month}/{by.day}"

    if days <= a["urgent_days"]:
        return out("urgent", f"出発まで{days}日。{a.get('urgent_note', '直前は高くなりやすい時期です')}")
    if target and price <= target:
        return out("buy", f"目標 {yen(target)} 以下になりました")
    if days <= a["buy_by_days"]:
        return out("buy", f"出発まで{days}日。一般に、ここからは上がりやすい時期です")
    if base and base.get("verdict") == "cheap":
        what = "これまでの記録" if base["src"] == "own" else "前後1か月の相場"
        return out("consider", f"{what}と比べて安い水準（{yen(base['cheap'])} 以下）に入っています")
    last3 = [h["price"] for h in history[-3:]]
    if len(last3) == 3 and last3[0] < last3[1] < last3[2] and price - low >= a["rise_from_low_yen"]:
        return out("consider", f"3回続けて値上がり中（最安 {yen(low)} から {signed_yen(price - low)}）")
    if days <= a["consider_days"] and price <= low * (1 + a["near_low_pct"] / 100):
        return out("consider", f"これまでの最安に近い価格（最安 {yen(low)}）。購入目安の {by_s} まであと{days - a['buy_by_days']}日")
    return out("wait", f"購入の目安（出発{a['buy_by_days']}日前の {by_s}）まであと{days - a['buy_by_days']}日。値下がりを待てます")


def advise_ferry(on_sale: str, now: datetime) -> dict:
    """船は定価なので、値段ではなく発売日で判定する"""
    d = datetime.fromisoformat(on_sale).date()
    label = f"{d.month}/{d.day}({'月火水木金土日'[d.weekday()]})"
    if now.date() < d:
        return {"level": "wait", "label": f"{label} に発売", "reason": f"あと{(d - now.date()).days}日。船は定価なので、値下がりを待つ必要はありません"}
    return {"level": "buy", "label": "発売中", "reason": f"{label} から予約できます。席がなくなる前にどうぞ"}


def advice_note(route: dict, adv: dict, prev_level: str | None, price: int) -> dict | None:
    """判定が上がったとき（様子見→検討→推奨→急ぎ）だけ通知"""
    if prev_level is not None and LEVELS[adv["level"]] <= LEVELS[prev_level]:
        return None
    if adv["level"] == "wait":
        return None
    icon = {"consider": "🤔", "buy": "🛒", "urgent": "⏰"}[adv["level"]]
    prio = {"consider": PRIO_DEFAULT, "buy": PRIO_HIGH, "urgent": PRIO_HIGH}[adv["level"]]
    return {"kind": "advice", "route": route["id"], "title": f"{icon} {adv['label']}：{route['name']} {yen(price)}",
            "body": adv["reason"], "priority": prio, "tags": "shopping_cart"}
