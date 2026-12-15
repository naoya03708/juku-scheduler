"""Workers 用の署名の検証。WebCrypto（RSASSA-PKCS1-v1_5 + SHA-256）と、Access の公開鍵（JWKS）の取得。

JS の実行環境（`js`、`pyodide`）に依存するので、ここだけテストでは import しない。
公開鍵は、チームのドメインの `/cdn-cgi/access/certs` から取り、1 時間だけ覚えておく。
鍵が入れ替わったとき（kid が見つからないとき）は、1 回だけ取り直す。
"""

import json
import time

from js import Object, Uint8Array, crypto, fetch
from pyodide.ffi import to_js

_ALGORITHM = {"name": "RSASSA-PKCS1-v1_5", "hash": "SHA-256"}
_TTL_SECONDS = 3600

_cache: dict[str, tuple[float, dict[str, dict]]] = {}


async def _load_keys(certs_url: str, *, force: bool) -> dict[str, dict]:
    cached = _cache.get(certs_url)
    if cached and not force and time.time() - cached[0] < _TTL_SECONDS:
        return cached[1]
    response = await fetch(certs_url)
    if not response.ok:
        raise RuntimeError("failed to fetch the Access certificates")
    body = json.loads(await response.text())
    keys = {key["kid"]: key for key in body.get("keys", []) if "kid" in key}
    _cache[certs_url] = (time.time(), keys)
    return keys


def _bytes(data: bytes):
    return Uint8Array.new(to_js(list(data)))


def make_verifier(certs_url: str):
    """`auth.SignatureVerifier` を作る。"""

    async def verify(kid: str, signing_input: bytes, signature: bytes) -> bool:
        keys = await _load_keys(certs_url, force=False)
        if kid not in keys:
            keys = await _load_keys(certs_url, force=True)
        jwk = keys.get(kid)
        if jwk is None:
            return False
        key = await crypto.subtle.importKey(
            "jwk",
            to_js(jwk, dict_converter=Object.fromEntries),
            to_js(_ALGORITHM, dict_converter=Object.fromEntries),
            False,
            to_js(["verify"]),
        )
        return bool(
            await crypto.subtle.verify(
                "RSASSA-PKCS1-v1_5", key, _bytes(signature), _bytes(signing_input)
            )
        )

    return verify
