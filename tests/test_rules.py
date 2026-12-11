import sys, os
from datetime import datetime, timedelta, timezone
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
import baseline
import fetch_ferry
import rules

JST = timezone(timedelta(hours=9))
R = {"drop_yen": 1000, "drop_pct": 3, "rise_yen": 3000, "rise_pct": 10, "cooldown_hours": 6,
     "fail_streak_alert": 3, "min_obs_for_low": 3, "sane_min": 5000, "sane_max": 300000}
ROUTE = {"id": "NGO", "name": "NGO", "target_price": None}
T0 = datetime(2026, 11, 8, 8, tzinfo=JST)


def run(prices, route=ROUTE):
    hist, state, kinds = [], {}, []
    for i, p in enumerate(prices):
        now = T0 + timedelta(hours=2 * i)
        obs = None if p is None else {"price": p, "t": now.isoformat()}
        notes, state = rules.evaluate(route, hist, state, obs, "err" if p is None else None, now, R)
        kinds.append([n["kind"] for n in notes])
        if obs: hist.append(obs)
    return kinds


def test_first_obs_silent():
    assert run([40000]) == [[]]

def test_small_wobble_silent():
    assert run([40000, 39800, 40100, 39900]) == [[], [], [], []]

def test_drop_then_cooldown():
    k = run([40000, 40000, 40000, 38000, 36500])
    assert k[3] == ["low"]          # 最安値更新（3件以上観測後）
    assert k[4] == ["low"]          # さらに更新（最安更新はクールダウン対象外）

def test_drop_before_enough_obs():
    assert run([40000, 38000]) == [[], ["drop"]]

def test_fail_streak_once_then_recover():
    k = run([40000, None, None, None, None, 40000])
    assert k[3] == ["fail"] and k[4] == [] and k[5] == ["recover"]

def test_target():
    r = {**ROUTE, "target_price": 35000}
    k = run([40000, 34000, 34500, 33000], r)
    assert k[1] == ["target"] and k[2] == [] and k[3] == ["target"]

def test_rise_24h():
    k = run([40000] * 12 + [45000])
    assert k[-1] == ["rise"]



A = {"buy_by_days": 21, "urgent_days": 14, "near_low_pct": 3, "consider_days": 35, "rise_from_low_yen": 1500}
DEP = "2026-12-20"

def _h(prices):
    return [{"price": p, "t": T0.isoformat()} for p in prices]

def test_advice_levels():
    at = lambda d: datetime(2026, 12, 20, 9, tzinfo=JST) - timedelta(days=d)
    r = {**ROUTE, "target_price": 30000}
    assert rules.advise(r, _h([33000, 32000]), at(42), DEP, A)["level"] == "wait"
    assert rules.advise(r, _h([33000, 29900]), at(42), DEP, A)["level"] == "buy"      # 目標以下
    assert rules.advise(r, _h([32000, 33000, 34000]), at(42), DEP, A)["level"] == "consider"  # 上昇中
    assert rules.advise(r, _h([33000, 32100]), at(30), DEP, A)["level"] == "consider"  # 最安付近 & 35日以内
    assert rules.advise(r, _h([33000, 35000]), at(20), DEP, A)["level"] == "buy"      # 期限
    assert rules.advise(r, _h([33000]), at(10), DEP, A)["level"] == "urgent"

def test_advice_note_only_on_upgrade():
    adv = {"level": "buy", "label": "買い推奨", "reason": "x"}
    assert rules.advice_note(ROUTE, adv, "consider", 30000)["kind"] == "advice"
    assert rules.advice_note(ROUTE, adv, "buy", 30000) is None
    assert rules.advice_note(ROUTE, {"level": "wait"}, None, 30000) is None

def test_advice_uses_baseline():
    now = datetime(2026, 12, 20, 9, tzinfo=JST) - timedelta(days=90)
    base = {"src": "market", "verdict": "cheap", "cheap": 30000}
    assert rules.advise(ROUTE, _h([29000]), now, DEP, A, base)["level"] == "consider"
    assert rules.advise(ROUTE, _h([29000]), now, DEP, A, {**base, "verdict": "fair"})["level"] == "wait"


def _days(prices):
    return [{"price": p, "t": (T0 + timedelta(days=i)).isoformat()} for i, p in enumerate(prices)]

MARKET = {"2026-11-08": {f"2026-12-{d:02d}": 100000 + d * 1000 for d in range(10, 31)}}

def test_baseline_switches_from_market_to_own():
    rows = baseline.series(_days([90000] * 14 + [70000]), MARKET, DEP)
    assert [r["src"] for r in rows] == ["market"] * 14 + ["own"]
    assert rows[14]["mid"] == 90000                      # 当日の価格は基準に混ぜない
    assert rows[14]["cheap"] < 90000 < rows[14]["high"]  # 値動きゼロでも幅がある

def test_baseline_none_without_enough_data():
    assert baseline.series(_days([90000]), {}, DEP)[0]["src"] is None
    assert baseline.series(_days([90000]), {"2026-11-08": {"2026-12-19": 1}}, DEP)[0]["src"] is None
    assert baseline.current([], [], 14) is None

def test_verdict_edges():
    b = {"cheap": 90, "mid": 100, "high": 110}
    assert [baseline.verdict(p, b) for p in (90, 91, 109, 110)] == ["cheap", "fair", "fair", "high"]

def test_advise_ferry():
    assert rules.advise_ferry("2026-11-16", T0) == {"level": "wait", "label": "11/16(月) に発売", "reason": "あと8日。船は定価なので、値下がりを待つ必要はありません"}
    assert rules.advise_ferry("2026-11-08", T0)["level"] == "buy"

def test_summary_line():
    h = _days([40000, 38000])
    assert rules.summary_line("インド", h, "fair", T0 + timedelta(days=1)) == "インド ¥38,000（ふつう・前日比 −2,000）"
    assert rules.summary_line("インド", [], None, T0) == "インド 価格なし"


def _ferry_page(march_public):
    row = lambda d, *c: f"<tr><th>{d}<span>(水)</span></th>" + "".join(f"<td><strong>{x}</strong></td>" if x else "<td>&nbsp;</td>" for x in c) + "</tr>"
    fare = lambda m, n: f"<table><tr><th>期間 2027年{m}月</th></tr>" + "".join(
        f"<tr><th class='x'>{k}</th>" + "".join(f"<td>{v:,}円<br />(+1,000)</td>" for v in [n * f] * 6) + "</tr>" for k, f in (("大人", 5), ("学生", 4))) + "</table>"
    mar = fare(3, 4000)
    return (f'<div id="tab_2"><h2 id="priceBoard"></h2>{fare(2, 5000)}</div><div id="tab_3"><table>'
            + row(17, "11:00", "", "", "") + row(18, "", "11:00", "", "") + "<tr><th>19(金)</th><td colspan=4>父島泊</td></tr>"
            + row(21, "", "", "15:00", "") + row("3/22", "", "", "", "15:00")
            + f'</table><h2 id="priceBoard"></h2>{mar if march_public else "<!-- " + mar + " -->"}</div>')

def test_ferry_ignores_commented_out_fares():
    cfg = {"depart_date": "2027-03-17", "return_date": "2027-03-22"}
    o = fetch_ferry.build(_ferry_page(False), cfg)
    assert (o["price"], o["provisional"], o["extra"]["fare_month"]) == (40000, True, "2027-02")
    assert o["extra"]["sailings"] == [{"out": "2027-03-17", "arrive": "2027-03-18", "leave": "2027-03-21", "back": "2027-03-22", "price": 40000}]
    o = fetch_ferry.build(_ferry_page(True), cfg)
    assert (o["price"], o["provisional"]) == (32000, False)


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"): f(); print("ok", n)
