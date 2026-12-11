"""Trip.com の「価格カレンダー」から往復最安値を取る（ブラウザ不要・1路線1リクエスト）

注意:
- 公開APIではなく、Trip.com のサイトが日付選択カレンダー用に使っている取得口です。
  仕様は予告なく変わる可能性があります。
- カレンダーの値はキャッシュされた最安値なので、実際の検索結果と数百〜千円ほどずれることがあります。
  正確な価格・便は通知やページの「Trip.comで開く」で確認してください。
- 身元を偽らない（ブラウザのふりをしない）User-Agent で、低頻度にアクセスします。
"""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import requests

import baseline

API = "https://jp.trip.com/restapi/soa2/14427/GetLowPriceInCalender"
UA = "trip-watch/1.0 (personal low-frequency fare tracker)"
JST = timezone(timedelta(hours=9))
NIGHTS = (3, 9)  # 何泊から何泊までの値段を集めるか


def search_url(route: dict, cfg: dict) -> str:
    return ("https://jp.trip.com/flights/showfarefirst?"
            f"dcity={route['from'].lower()}&acity={route['to'].lower()}"
            f"&ddate={cfg['depart_date']}&rdate={cfg['return_date']}"
            f"&triptype=rt&class={cfg.get('cabin', 'y')}&quantity={cfg.get('adults', 1)}"
            "&locale=ja-JP&curr=JPY")


def _plus(d: str, n: int) -> str:
    return (date.fromisoformat(d) + timedelta(days=n)).isoformat()


def _jst_date(unix_sec: int) -> str:
    return datetime.fromtimestamp(unix_sec, JST).date().isoformat()


def fetch(route: dict, cfg: dict) -> dict:
    """返り値: {"price", "source", "market": {"2027-03-18+4": 101400, ...}}
    market は、出発が scan_center の前後30日・3〜9泊の全部の値段（キーは 出発日+泊数）。
    指定した日程の値段が載っていないときは price が None になる。取得そのものに失敗したら例外"""
    dd, rd = cfg["depart_date"], cfg["return_date"]
    center = cfg.get("scan_center", dd)  # この日の前後30日に出発する値段が返ってくる
    body = {
        "dCity": route["from"], "aCity": route["to"], "dDate": center, "aDate": _plus(center, 4),
        "flightWayType": "RT", "departureAirport": "", "arrivalAirport": "",
        "cabinClass": "Economy",
        "transferType": "DIRECT" if cfg.get("direct_only") else "ANY",
        "searchInfo": {"travelerNum": {"adult": cfg.get("adults", 1), "child": 0, "infant": 0}},
        "abtList": [], "offSet": 30, "startInterval": NIGHTS[0], "endInterval": NIGHTS[1],
        "Head": {"Currency": "JPY", "Locale": "ja-JP", "Group": "Trip", "Source": "ONLINE", "Version": "3"},
    }
    r = requests.post(API, json=body, timeout=30, headers={
        "User-Agent": UA, "Content-Type": "application/json",
        "Origin": "https://jp.trip.com", "Referer": "https://jp.trip.com/flights/",
        "currency": "JPY", "locale": "ja-JP",
    })
    if r.status_code != 200:
        raise RuntimeError(f"HTTP {r.status_code} {r.text[:80]!r}")
    j = r.json()
    ack = (j.get("ResponseStatus") or {}).get("Ack")
    if ack != "Success":
        raise RuntimeError(f"Ack={ack}")
    if j.get("currency") not in (None, "JPY"):
        raise RuntimeError(f"通貨が {j.get('currency')}")

    by_date = {}
    for e in j.get("lowPriceInCalenderDtoInfoList") or []:
        p = e.get("currencyPrice")
        if p and p > 0:  # 価格が載っていない日は -1 で返ってくる
            by_date[(_jst_date(e["dDate"]), _jst_date(e["aDate"]))] = round(p)
    if not by_date:
        raise LookupError("価格がひとつも返ってきませんでした")
    return {"price": by_date.get((dd, rd)), "source": "calendar",
            "market": {baseline.key(a, b): p for (a, b), p in sorted(by_date.items())}}


if __name__ == "__main__":
    import json
    import sys
    sys.stdout.reconfigure(encoding="utf-8")
    from storage import load_config, trip_configs
    for cfg in trip_configs(load_config()):
        for rt in cfg["routes"]:
            try:
                print(rt["id"], json.dumps(fetch(rt, cfg), ensure_ascii=False))
            except Exception as e:
                print(rt["id"], "ERROR", e)
