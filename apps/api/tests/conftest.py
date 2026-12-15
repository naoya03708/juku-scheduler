import base64
import json
import time
from types import SimpleNamespace

import pytest
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from fake_d1 import FakeD1
from fastapi.testclient import TestClient

import webcrypto_loader
from app import app

TEAM = "team.example.test"
AUD = "test-aud-tag"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


class Signer:
    """テスト用の鍵。Access が署名したトークンを模倣する。"""

    def __init__(self):
        self.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    def token(self, *, kid="k1", alg="RS256", sign_with=None, **claims) -> str:
        payload = {
            "aud": [AUD],
            "iss": f"https://{TEAM}",
            "exp": time.time() + 600,
            "email": "someone@example.com",
            **claims,
        }
        header = b64(json.dumps({"alg": alg, "kid": kid}).encode())
        body = b64(json.dumps(payload).encode())
        signing_input = f"{header}.{body}".encode()
        key = sign_with or self.key
        sig = key.sign(signing_input, padding.PKCS1v15(), hashes.SHA256())
        return f"{header}.{body}.{b64(sig)}"

    def verifier(self):
        public = self.key.public_key()

        async def verify(kid: str, signing_input: bytes, signature: bytes) -> bool:
            if kid != "k1":
                return False
            try:
                public.verify(signature, signing_input, padding.PKCS1v15(), hashes.SHA256())
            except InvalidSignature:
                return False
            return True

        return verify


@pytest.fixture
def signer():
    s = Signer()
    webcrypto_loader.set_factory(lambda _url: s.verifier())
    yield s
    webcrypto_loader.set_factory(None)


@pytest.fixture
def db():
    return FakeD1()


def _env(db, **extra):
    return SimpleNamespace(DB=db, ACCESS_TEAM_DOMAIN=TEAM, ACCESS_AUD=AUD, **extra)


def _client(env, base_url: str) -> TestClient:
    async def inject_env(scope, receive, send):
        scope["env"] = env
        await app(scope, receive, send)

    return TestClient(inject_env, base_url=base_url)


@pytest.fixture
def client(db, signer):
    """本番と同じ認証（JWT）。ホストはローカルではない。"""
    return _client(_env(db), "https://app.example.test")


@pytest.fixture
def make_env_client(db):
    def make(base_url="http://localhost", **extra):
        return _client(_env(db, **extra), base_url)

    return make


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

            def put(self, path, **kw):
                return client.put(path, headers=headers, **kw)

            def delete(self, path, **kw):
                return client.delete(path, headers=headers, **kw)

        return Session()

    return make
