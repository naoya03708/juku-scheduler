def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}


def test_health_db(client):
    res = client.get("/api/health/db")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "db": {"ok": 1}}
