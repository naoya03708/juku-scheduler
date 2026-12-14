"""Workers のエントリポイント。アプリ本体は app.py にある。"""

from workers import asgi

from app import app

Default = asgi.entrypoint(app)
