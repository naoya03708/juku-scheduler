"""ユーザー管理（管理者だけ）と、ロールによる権限の確認。"""

import pytest

HEADER = "Cf-Access-Jwt-Assertion"


@pytest.fixture
def as_user(client, signer, db):
    """ロール付きのユーザーを作り、そのユーザーとしてリクエストする関数を返す。"""

    def make(email: str, role: str):
        db.seed_user(email, email.split("@")[0], role)
        headers = {HEADER: signer.token(email=email)}

        class Session:
            def get(self, path, **kw):
                return client.get(path, headers=headers, **kw)

            def post(self, path, **kw):
                return client.post(path, headers=headers, **kw)

            def patch(self, path, **kw):
                return client.patch(path, headers=headers, **kw)

        return Session()

    return make


NEW = {"email": "New@Example.com", "name": "New User", "role": "student"}


@pytest.mark.parametrize("role", ["teacher", "student"])
def test_non_admins_cannot_manage_users(as_user, role):
    user = as_user("x@example.com", role)
    assert user.get("/api/users").status_code == 403
    assert user.post("/api/users", json=NEW).status_code == 403
    assert user.patch("/api/users/1", json={"active": False}).status_code == 403


def test_admin_creates_and_lists_users(as_user):
    admin = as_user("admin@example.com", "admin")
    res = admin.post("/api/users", json=NEW)
    assert res.status_code == 201
    assert res.json()["email"] == "new@example.com"
    emails = [u["email"] for u in admin.get("/api/users").json()["items"]]
    assert emails == ["admin@example.com", "new@example.com"]


def test_duplicate_email_is_409_regardless_of_case(as_user):
    admin = as_user("admin@example.com", "admin")
    assert admin.post("/api/users", json=NEW).status_code == 201
    res = admin.post("/api/users", json={**NEW, "email": "NEW@example.com"})
    assert res.status_code == 409
    assert res.json()["code"] == "already_exists"


@pytest.mark.parametrize(
    "body",
    [
        {**NEW, "email": "not-an-email"},
        {**NEW, "role": "owner"},
        {**NEW, "name": ""},
        {"email": "a@example.com"},
    ],
)
def test_invalid_input_is_422_without_echoing_values(as_user, body):
    admin = as_user("admin@example.com", "admin")
    res = admin.post("/api/users", json=body)
    assert res.status_code == 422
    assert res.json()["code"] == "invalid_request"
    assert "owner" not in res.text and "not-an-email" not in res.text


def test_pagination(as_user):
    admin = as_user("admin@example.com", "admin")
    for i in range(4):
        admin.post("/api/users", json={**NEW, "email": f"u{i}@example.com"})
    first = admin.get("/api/users", params={"limit": 2}).json()
    assert len(first["items"]) == 2 and first["next_cursor"] == first["items"][-1]["id"]
    second = admin.get("/api/users", params={"limit": 2, "cursor": first["next_cursor"]}).json()
    assert [u["id"] for u in second["items"]] == [3, 4]
    last = admin.get("/api/users", params={"limit": 2, "cursor": 4}).json()
    assert [u["id"] for u in last["items"]] == [5] and last["next_cursor"] is None


def test_update_role_and_deactivate(as_user, db):
    admin = as_user("admin@example.com", "admin")
    uid = admin.post("/api/users", json=NEW).json()["id"]
    res = admin.patch(f"/api/users/{uid}", json={"role": "teacher", "active": False})
    assert res.status_code == 200
    assert res.json()["role"] == "teacher" and res.json()["active"] is False


def test_update_unknown_user_is_404(as_user):
    admin = as_user("admin@example.com", "admin")
    assert admin.patch("/api/users/999", json={"name": "x"}).status_code == 404


def test_deactivated_user_loses_access(as_user, client, signer):
    admin = as_user("admin@example.com", "admin")
    uid = admin.post("/api/users", json=NEW).json()["id"]
    token = signer.token(email="new@example.com")
    assert client.get("/api/me", headers={HEADER: token}).status_code == 200
    admin.patch(f"/api/users/{uid}", json={"active": False})
    assert client.get("/api/me", headers={HEADER: token}).status_code == 403


def test_last_admin_cannot_be_removed(as_user):
    admin = as_user("admin@example.com", "admin")
    assert admin.patch("/api/users/1", json={"role": "teacher"}).status_code == 409
    res = admin.patch("/api/users/1", json={"active": False})
    assert res.status_code == 409 and res.json()["code"] == "last_admin"
    assert admin.get("/api/me").json()["role"] == "admin"


def test_admin_can_be_removed_when_another_exists(as_user):
    admin = as_user("admin@example.com", "admin")
    admin.post("/api/users", json={**NEW, "email": "second@example.com", "role": "admin"})
    assert admin.patch("/api/users/1", json={"role": "teacher"}).status_code == 200
