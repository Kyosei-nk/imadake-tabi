"""全体制御：取得 → 保存 → 通知判定 → 通知 → 状態更新（config.json の trips を1件ずつ）
使い方:  python src/main.py            （通常実行）
         python src/main.py --force    （間隔・深夜のルールを無視して実行）
         python src/main.py --summary  （毎朝のまとめを今すぐ送る）
         python src/main.py --trip delhi  （その旅行だけ実行）
"""
from __future__ import annotations

import random
import sys
import time
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, __import__("os").path.dirname(__file__))

import baseline  # noqa: E402
import fetch_ferry  # noqa: E402
import fetch_trip  # noqa: E402
import notify  # noqa: E402
import rules  # noqa: E402
from storage import DATA, STATE, load, load_config, save, trip_configs  # noqa: E402

JST = timezone(timedelta(hours=9))
SOURCES = {"flight": (fetch_trip, "Trip.comで開く"), "ferry": (fetch_ferry, "小笠原海運で開く")}


def main(argv: list[str]) -> int:
    cfg = load_config()
    trips = trip_configs(cfg)  # archived の旅行は含まない（データは残る）
    now = datetime.now(JST).replace(microsecond=0)
    only = argv[argv.index("--trip") + 1] if "--trip" in argv else None
    for t in trips:
        if only in (None, t["id"]):
            print(f"== {t['title']}")
            run_trip(t, argv, now)
    cards = [card(t) for t in trips]
    save(DATA / "trips.json", cards)
    if only is None:
        morning_summary(cfg, trips, cards, argv, now)
    return 0


def card(t: dict) -> dict:
    """画面上の行き先えらびと、朝のまとめに使う要約"""
    status = load(DATA / t["dir"] / "status.json", {})
    route = (status.get("routes") or [{}])[0]
    hist = load(DATA / t["dir"] / "history.json", {}).get(t["routes"][0]["id"], [])
    nights = (date.fromisoformat(t["return_date"]) - date.fromisoformat(t["depart_date"])).days
    return {"id": t["id"], "title": t["title"], "dir": t["dir"], "kind": t.get("kind", "flight"), "nights": nights,
            "price": hist[-1]["price"] if hist else None, "provisional": bool(hist and hist[-1].get("provisional")),
            "verdict": (route.get("baseline") or {}).get("verdict")}


def morning_summary(cfg: dict, trips: list[dict], cards: list[dict], argv: list[str], now: datetime) -> None:
    """候補をまとめて1日1通（指定時刻を過ぎた最初の実行で送る）"""
    today = now.date().isoformat()
    state = load(STATE / "summary.json", {})
    if "--summary" not in argv and (now.hour < cfg.get("daily_summary_hour_jst", 8) or state.get("date") == today):
        return
    lines = []
    for t, c in zip(trips, cards):
        if today <= t["depart_date"]:
            h = load(DATA / t["dir"] / "history.json", {}).get(t["routes"][0]["id"], [])
            lines.append(rules.summary_line(t["title"], h, c["verdict"], now))
    if lines:
        notify.send({"title": "☀ 今日の旅の値段", "body": "\n".join(lines), "priority": "low", "tags": "airplane"},
                    page_url=cfg.get("page_url", ""))
        save(STATE / "summary.json", {"date": today})


def run_trip(cfg: dict, argv: list[str], now: datetime) -> None:
    kind = cfg.get("kind", "flight")
    source, link_label = SOURCES[kind]
    data = DATA / cfg["dir"]
    state_file = STATE / f"{cfg['dir']}.json"
    q0, q1 = cfg.get("quiet_hours_jst", [1, 7])
    quiet = q0 <= now.hour < q1

    # 帰る日を過ぎたら記録を止める（ワークフローは動いても何もしない）
    if now.date().isoformat() > cfg["return_date"]:
        print(f"帰着日 {cfg['return_date']} を過ぎたので記録を終了しています")
        return

    hist = load(data / "history.json", {})
    market = load(data / "market.json", {})
    status = load(data / "status.json", {})

    # GitHub の定期実行は遅れたり抜けたりするので、30分おきに起動して
    # 「前回の成功から一定時間たっていたら取得する」方式にしている
    oks = [datetime.fromisoformat(r["last_ok"]) for r in status.get("routes", []) if r.get("last_ok")]
    gap = int(cfg.get("min_interval_minutes", 100))
    if oks and "--force" not in argv and now - max(oks) < timedelta(minutes=gap):
        print(f"前回の取得から {int((now - max(oks)).total_seconds() // 60)} 分なのでスキップ（{gap}分おき）")
        return
    nstate = load(state_file, {})
    old_routes = {r["id"]: r for r in status.get("routes", [])}
    page_url = cfg["page_url"] + "#" + cfg["id"] if cfg.get("page_url") else ""

    out_routes, to_send = [], []
    for i, route in enumerate(cfg["routes"]):
        rid = route["id"]
        prev = old_routes.get(rid, {})
        if i:
            time.sleep(random.uniform(5, 15))  # 相手サイトへの負荷を下げる
        url = source.search_url(route, cfg)
        obs, err, extra = None, None, prev.get("extra")
        try:
            got = source.fetch(route, cfg)
            r = cfg["rules"]
            # 相場用の値段は1日1回分だけ残す（同じ日は最新で上書き）
            market.setdefault(rid, {})[now.date().isoformat()] = got.pop("market")
            if got["price"] is None:
                raise LookupError("この日程の値段は、いま載っていません")
            if not (r["sane_min"] <= got["price"] <= r["sane_max"]):
                raise ValueError(f"異常な価格 {got['price']}")
            extra = got.pop("extra", None)
            obs = {**got, "t": now.isoformat()}
            print(f"[{rid}] {rules.yen(obs['price'])} {rules.describe(obs)}")
        except Exception as e:
            err = f"{type(e).__name__}: {e}"[:300]
            print(f"[{rid}] 失敗 {err}")

        h = hist.get(rid, [])
        notes, nstate[rid] = rules.evaluate(route, h, nstate.get(rid, {}), obs, err, now, cfg["rules"])
        if not route.get("purchased"):  # 購入済みの路線は価格の記録だけ続けて通知しない
            to_send += [(n, url) for n in notes]
        if obs:
            h.append(obs)
            hist[rid] = h

        if kind == "ferry":  # 船は定価なので「安い／高い」の基準を作らず、発売日を知らせる
            base = None
            for s in (extra or {}).get("sailings", []):
                s["conflict"] = baseline.conflict(s["out"], s["back"], cfg["plan"])
            adv = rules.advise_ferry(fetch_ferry.on_sale(cfg["depart_date"]), now)
        else:
            base = baseline.current(h, market.get(rid, {}))
            save(data / "pairs.json", baseline.pairs(market.get(rid, {}), cfg["plan"], cfg["home_lag_days"]))
            adv = rules.advise(route, h, now, cfg["depart_date"], cfg["advice"], base)
        rs = nstate[rid]
        if route.get("purchased"):
            adv = {"level": "done", "label": "購入済み", "reason": "通知はオフ。価格の記録だけ続けています"}
        elif obs:
            an = rules.advice_note(route, adv, rs.get("advice_level"), obs["price"])
            # 「買い検討」は基準の境目を行き来しやすいので、1日1回まで
            if an and not (adv["level"] == "consider" and rules._in_cooldown(rs, "advice", now, 24)):
                to_send.append((an, url))
                rs["last_sent"]["advice"] = now.isoformat()
            rs["advice_level"] = adv["level"]

        out_routes.append({
            "id": rid, "name": route["name"], "from": route["from"], "to": route["to"],
            "from_name": route["from_name"], "to_name": route["to_name"],
            "target_price": route.get("target_price"), "purchased": bool(route.get("purchased")), "search_url": url,
            "last_ok": now.isoformat() if obs else prev.get("last_ok"),
            "last_error": err, "last_error_at": now.isoformat() if err else prev.get("last_error_at"),
            "advice": adv, "baseline": base, "extra": extra,
        })

    # 深夜は通知を保留し、朝の最初の実行でまとめて送る
    g = nstate.setdefault("_global", {})
    if quiet and "--force" not in argv:
        g["deferred"] = g.get("deferred", []) + [[n, u] for n, u in to_send]
        print(f"深夜帯なので通知 {len(to_send)} 件を保留")
        to_send = []
    else:
        to_send = [tuple(x) for x in g.pop("deferred", [])] + to_send

    save(data / "history.json", hist)
    save(data / "market.json", market)
    save(data / "status.json", {
        "updated": now.isoformat(), "kind": kind, "depart_date": cfg["depart_date"], "return_date": cfg["return_date"],
        "interval_minutes": gap, "why": cfg.get("why", []), "plan": cfg["plan"],
        "home_lag_days": cfg.get("home_lag_days", 0), "access_note": cfg.get("access_note", ""),
        "card_discount_pct": cfg.get("card_discount_pct", 0), "routes": out_routes})
    save(state_file, nstate)

    for note, url in to_send:
        notify.send(note, page_url=page_url, search_url=url, search_label=link_label)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
