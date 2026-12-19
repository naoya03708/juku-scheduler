"""openapi.json（フロントの型の元）が、API の実装と合っていること。

ずれたときは、apps/api で `uv run python scripts/export_openapi.py` を実行して、更新する。
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from export_openapi import render


def test_openapi_json_is_up_to_date():
    assert (ROOT / "openapi.json").read_text() == render(), (
        "openapi.json is out of date: run `uv run python scripts/export_openapi.py` in apps/api"
    )
