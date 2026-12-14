from fastapi.testclient import TestClient

from app import app


class FakeStatement:
    def __init__(self, row):
        self._row = row

    async def first(self):
        return self._row


class FakeDB:
    def prepare(self, sql: str) -> FakeStatement:
        assert sql == "SELECT 1 AS ok"
        return FakeStatement({"ok": 1})


class FakeEnv:
    DB = FakeDB()


def make_client() -> TestClient:
    # Workers のランタイムは、リクエストの scope に env を入れる。それを模倣する
    async def inject_env(scope, receive, send):
        scope["env"] = FakeEnv()
        await app(scope, receive, send)

    return TestClient(inject_env)


def test_health():
    res = make_client().get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_health_db():
    res = make_client().get("/api/health/db")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "db": {"ok": 1}}
