"""JWT の検証と、ログインの流れ（未ログイン 401、未登録・無効 403、開発用の認証の省略）。"""

import time

import pytest
from conftest import AUD, TEAM, Signer
from cryptography.hazmat.primitives.asymmetric import rsa

import auth

HEADER = "Cf-Access-Jwt-Assertion"


def login(client, token: str):
    return client.get("/api/me", headers={HEADER: token})


# --- auth.authenticate（署名と claim） ---


async def authenticate(signer: Signer, token: str, now=None):
    return await auth.authenticate(
        token,
        aud=AUD,
        team_domain=TEAM,
        verify_signature=signer.verifier(),
        now=now,
    )


@pytest.mark.anyio
async def test_valid_token_returns_lowercased_email(signer):
    token = signer.token(email="Alice@Example.com")
    assert await authenticate(signer, token) == "alice@example.com"


@pytest.mark.anyio
@pytest.mark.parametrize(
    "claims",
    [
        {"aud": ["other"]},
        {"aud": "other"},
        {"iss": "https://evil.example.test"},
        {"exp": time.time() - 3600},
        {"nbf": time.time() + 3600},
        {"email": None},
        {"email": "no-at-sign"},
    ],
)
async def test_bad_claims_are_rejected(signer, claims):
    token = signer.token(**claims)
    with pytest.raises(auth.AuthError):
        await authenticate(signer, token)


@pytest.mark.anyio
async def test_token_signed_by_another_key_is_rejected(signer):
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    with pytest.raises(auth.AuthError, match="bad signature"):
        await authenticate(signer, signer.token(sign_with=other))


@pytest.mark.anyio
async def test_unknown_kid_is_rejected(signer):
    with pytest.raises(auth.AuthError, match="bad signature"):
        await authenticate(signer, signer.token(kid="unknown"))


@pytest.mark.anyio
@pytest.mark.parametrize("alg", ["none", "HS256", "RS512"])
async def test_only_rs256_is_accepted(signer, alg):
    with pytest.raises(auth.AuthError, match="unsupported algorithm"):
        await authenticate(signer, signer.token(alg=alg))


@pytest.mark.anyio
@pytest.mark.parametrize("token", ["", "a.b", "a.b.c.d", "!!.!!.!!", "e30.e30.e30"])
async def test_malformed_tokens_are_rejected(signer, token):
    with pytest.raises(auth.AuthError):
        await authenticate(signer, token)


# --- ログインの流れ ---


def test_no_token_is_401(client):
    res = client.get("/api/me")
    assert res.status_code == 401
    assert res.json()["code"] == "unauthenticated"


def test_invalid_token_is_401_without_details(client, signer):
    res = login(client, signer.token(aud=["other"]))
    assert res.status_code == 401
    assert "aud" not in res.text and "other" not in res.text


def test_unregistered_email_is_403(client, signer):
    res = login(client, signer.token(email="stranger@example.com"))
    assert res.status_code == 403


def test_inactive_user_is_403(client, signer, db):
    db.seed_user("gone@example.com", "Gone", "student", active=False)
    assert login(client, signer.token(email="gone@example.com")).status_code == 403


def test_registered_user_gets_own_profile(client, signer, db):
    db.seed_user("a@example.com", "Alice", "teacher")
    res = login(client, signer.token(email="A@example.com"))
    assert res.status_code == 200
    assert res.json() == {
        "id": 1,
        "email": "a@example.com",
        "name": "Alice",
        "role": "teacher",
        "active": True,
    }


def test_missing_configuration_rejects_instead_of_passing(db, signer, make_env_client):
    from types import SimpleNamespace

    import conftest

    client = conftest._client(SimpleNamespace(DB=db), "https://app.example.test")
    res = client.get("/api/me", headers={HEADER: signer.token()})
    assert res.status_code == 500
    assert res.json()["code"] == "misconfigured"


# --- 開発用の認証の省略（DEV_NO_AUTH） ---


def test_dev_no_auth_works_on_localhost(db, make_env_client):
    db.seed_user("dev@example.com", "Dev", "admin")
    client = make_env_client(DEV_NO_AUTH="true", DEV_EMAIL="dev@example.com")
    assert client.get("/api/me").status_code == 200


def test_dev_no_auth_is_ignored_on_other_hosts(db, make_env_client):
    db.seed_user("dev@example.com", "Dev", "admin")
    client = make_env_client(
        base_url="https://app.example.test", DEV_NO_AUTH="true", DEV_EMAIL="dev@example.com"
    )
    assert client.get("/api/me").status_code == 401


def test_dev_no_auth_needs_the_exact_flag(db, make_env_client):
    db.seed_user("dev@example.com", "Dev", "admin")
    client = make_env_client(DEV_NO_AUTH="1", DEV_EMAIL="dev@example.com")
    assert client.get("/api/me").status_code == 401


def test_dev_no_auth_can_switch_user_with_a_header_on_localhost(db, make_env_client):
    db.seed_user("dev@example.com", "Dev", "admin")
    db.seed_user("stu@example.com", "Stu", "student")
    client = make_env_client(DEV_NO_AUTH="true", DEV_EMAIL="dev@example.com")
    assert client.get("/api/me").json()["role"] == "admin"
    res = client.get("/api/me", headers={"X-Dev-Email": "stu@example.com"})
    assert res.json()["role"] == "student"


def test_dev_email_header_is_ignored_without_dev_no_auth_or_off_localhost(db, make_env_client):
    db.seed_user("stu@example.com", "Stu", "student")
    headers = {"X-Dev-Email": "stu@example.com"}
    plain = make_env_client()  # DEV_NO_AUTH なし
    assert plain.get("/api/me", headers=headers).status_code == 401
    remote = make_env_client(
        base_url="https://app.example.test", DEV_NO_AUTH="true", DEV_EMAIL="stu@example.com"
    )
    assert remote.get("/api/me", headers=headers).status_code == 401
