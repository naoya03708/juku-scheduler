"""FastAPI の OpenAPI 定義を、`openapi.json` に書き出す。フロントの型は、これから生成する（契約の単一の定義元）。

使い方（apps/api で）：`uv run python scripts/export_openapi.py`
定義が古くなっていないかは、tests/test_openapi.py が確かめる。
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from app import app


def render() -> str:
    return json.dumps(app.openapi(), indent=2, ensure_ascii=False, sort_keys=True) + "\n"


if __name__ == "__main__":
    (ROOT / "openapi.json").write_text(render())
