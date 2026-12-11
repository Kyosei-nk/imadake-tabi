"""JSONの読み書き（docs/data は公開ページ用、state は通知判定用）"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data"
STATE = ROOT / "state"


def load(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def load_config() -> dict:
    return load(ROOT / "config.json", {})


def trip_configs(cfg: dict) -> list[dict]:
    """共通設定に旅行ごとの設定を重ねたもの。rules だけは項目単位で重ねる。
    archived: true の旅行は取得も表示もしない（記録したデータは残す）"""
    common = {k: v for k, v in cfg.items() if k != "trips"}
    return [{**common, **t, "rules": {**common["rules"], **t.get("rules", {})}} for t in cfg["trips"] if not t.get("archived")]
