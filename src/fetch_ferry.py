"""小笠原海運の「時刻表・運賃」ページから、おがさわら丸の出港日と学割運賃を取る（1日1回・1リクエスト）

- 運賃は月ごとに決まり、おおむね2か月前に公表される。まだ出ていない月は、公表済みで一番新しい月の運賃を
  目安として使い、provisional=True を付ける。
- 未公表の月の表は HTML のコメントの中に古い金額のまま残っているので、必ずコメントを消してから読む。
"""
from __future__ import annotations

import re
from datetime import date, timedelta

import requests

URL = "https://www.ogasawarakaiun.co.jp/service/"
UA = "trip-watch/1.0 (personal low-frequency fare tracker)"
CLASSES = ["特等室", "特1等室", "1等室", "特2等寝台", "2等寝台", "2等和室"]


def search_url(route: dict, cfg: dict) -> str:
    return URL


def _text(html: str) -> str:
    return re.sub(r"\s+", "", re.sub(r"<[^>]+>|&nbsp;", " ", html))


def parse(html: str, near: date) -> tuple[list[dict], dict]:
    """返り値: (航海のリスト, {"2027-02": {"adult": [6等級], "student": [6等級]}})"""
    html = re.sub(r"(?s)<!--.*?-->", "", html)
    stops: list[set[date]] = [set(), set(), set(), set()]  # 東京発・父島着・父島発・東京着
    tabs = re.split(r'id="tab_(\d+)"', html)
    for month, body in zip(tabs[1::2], tabs[2::2]):
        for row in re.findall(r"(?s)<tr>(.*?)</tr>", body.split("priceBoard")[0]):
            th = re.match(r"(?:(\d+)/)?(\d+)\(", _text("".join(re.findall(r"(?s)<th.*?</th>", row))))
            cells = [_text(c) for c in re.findall(r"(?s)<td[^>]*>(.*?)</td>", row)]
            if not th or len(cells) != 4:
                continue
            m, d = int(th[1] or month), int(th[2])
            # ページに年の表示がないので、旅行日に一番近い年とみなす
            day = min((date(y, m, min(d, 28)) for y in range(near.year - 1, near.year + 2)),
                      key=lambda x: abs(x - near)).replace(day=d)
            for i, c in enumerate(cells):
                if re.fullmatch(r"\d+:\d+", c):
                    stops[i].add(day)
    sailings = []
    for out in sorted(stops[0]):
        leg = [out]
        for s in stops[1:]:
            later = [x for x in s if x > leg[-1]]
            if not later:
                break
            leg.append(min(later))
        if len(leg) == 4:
            sailings.append(dict(zip(("out", "arrive", "leave", "back"), (x.isoformat() for x in leg))))

    fares = {}
    for y, m, body in re.findall(r"(?s)期間\s*(\d{4})年(\d+)月(.*?)</table>", html):
        rows = {}
        for key, label in (("adult", "大人"), ("student", "学生")):
            r = re.search(rf"(?s)<th[^>]*>\s*{label}\s*</th>(.*?)</tr>", body)
            nums = [int(n.replace(",", "")) for n in re.findall(r"([\d,]+)円", r[1])] if r else []
            if len(nums) == len(CLASSES):
                rows[key] = nums
        if len(rows) == 2:
            fares[f"{y}-{int(m):02d}"] = rows
    return sailings, fares


HOLIDAYS = {"2027-01-01", "2027-01-11"}


def on_sale(out: str) -> str:
    """発売日：東京出港の2か月前の同じ日。土日祝なら次の平日（大型連休などの一斉発売は別。ここでは扱わない）"""
    d = date.fromisoformat(out)
    y, m = (d.year, d.month - 2) if d.month > 2 else (d.year - 1, d.month + 10)
    day = d.day
    while True:
        try:
            s = date(y, m, day)
            break
        except ValueError:
            day -= 1
    while s.weekday() >= 5 or s.isoformat() in HOLIDAYS:
        s += timedelta(days=1)
    return s.isoformat()


def quote(s: dict, fares: dict) -> dict | None:
    """1航海の往復運賃（行きと帰りで月が違えば、それぞれの月の運賃）"""
    total, months = {"student": [0] * 6, "adult": [0] * 6}, []
    for day in (s["out"], s["leave"]):
        known = [m for m in fares if m <= day[:7]]
        if not known:
            return None
        months.append(max(known))
        for k in total:
            total[k] = [a + b for a, b in zip(total[k], fares[max(known)][k])]
    return {**total, "fare_month": months[0], "provisional": months != [s["out"][:7], s["leave"][:7]]}


def build(html: str, cfg: dict) -> dict:
    dep = date.fromisoformat(cfg["depart_date"])
    sailings, fares = parse(html, dep)
    if not fares:
        raise LookupError("運賃表を読み取れません（ページの形が変わった可能性）")
    near = [s for s in sailings if abs(date.fromisoformat(s["out"]) - dep) <= timedelta(days=35)]
    mine = next((s for s in near if s["out"] == cfg["depart_date"] and s["back"] == cfg["return_date"]), None)
    if not mine:
        raise LookupError("この日程の船が時刻表に見つかりません")
    quotes = {s["out"]: quote(s, fares) for s in near}
    q = quotes[mine["out"]]
    if not q:
        raise LookupError("使える運賃がまだ公表されていません")
    return {"price": q["student"][-1], "source": "ferry", "provisional": q["provisional"],
            "market": {d: x["student"][-1] for d, x in quotes.items() if x},
            "extra": {"adult": q["adult"][-1], "fare_month": q["fare_month"], "provisional": q["provisional"],
                      "classes": [{"name": n, "student": q["student"][i], "adult": q["adult"][i]}
                                  for i, n in reversed(list(enumerate(CLASSES))) if i >= 3],
                      "sailings": [{**s, "price": quotes[s["out"]]["student"][-1], "adult": quotes[s["out"]]["adult"][-1],
                                    "provisional": quotes[s["out"]]["provisional"], "on_sale": on_sale(s["out"])}
                                   for s in near if quotes[s["out"]]]}}


def fetch(route: dict, cfg: dict) -> dict:
    r = requests.get(URL, timeout=30, headers={"User-Agent": UA})
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code}")
    return build(r.content.decode("utf-8", "replace"), cfg)
