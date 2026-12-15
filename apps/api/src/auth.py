"""Cloudflare Access の JWT（Cf-Access-Jwt-Assertion）の検証。

署名の検証は `SignatureVerifier` として差し込む。Workers では WebCrypto を使う（webcrypto.py）。
ここは Workers に依存しないので、素の pytest でテストできる。

守ること：
- 署名の方式は RS256 だけを受ける（alg: none や HS256 は拒否）
- 署名を確かめたあとに、aud（アプリの AUD タグ）、iss（チームのドメイン）、exp / nbf を確かめる
- メールアドレスが無いトークンは拒否する
"""

import base64
import json
import time
from collections.abc import Awaitable, Callable

# (kid, 署名の対象 = "header.payload", 署名) → 正しければ True
SignatureVerifier = Callable[[str, bytes, bytes], Awaitable[bool]]

CLOCK_SKEW_SECONDS = 60


class AuthError(Exception):
    """認証に失敗した。メッセージには、トークンの中身を入れない。"""


def _b64url_decode(part: str) -> bytes:
    return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))


def _decode_json(part: str) -> dict:
    try:
        value = json.loads(_b64url_decode(part))
    except (ValueError, UnicodeDecodeError) as exc:
        raise AuthError("malformed token") from exc
    if not isinstance(value, dict):
        raise AuthError("malformed token")
    return value


def check_claims(payload: dict, *, aud: str, issuer: str, now: float) -> str:
    """署名が正しいトークンの claim を確かめ、メールアドレスを返す。"""
    token_aud = payload.get("aud")
    audiences = [token_aud] if isinstance(token_aud, str) else token_aud
    if not isinstance(audiences, list) or aud not in audiences:
        raise AuthError("wrong audience")
    if payload.get("iss") != issuer:
        raise AuthError("wrong issuer")
    exp = payload.get("exp")
    if not isinstance(exp, int | float) or now > exp + CLOCK_SKEW_SECONDS:
        raise AuthError("token expired")
    nbf = payload.get("nbf")
    if nbf is not None and (not isinstance(nbf, int | float) or now + CLOCK_SKEW_SECONDS < nbf):
        raise AuthError("token not yet valid")
    email = payload.get("email")
    if not isinstance(email, str) or "@" not in email:
        raise AuthError("no email in token")
    return email.lower()


async def authenticate(
    token: str,
    *,
    aud: str,
    team_domain: str,
    verify_signature: SignatureVerifier,
    now: float | None = None,
) -> str:
    """JWT を検証し、ログインしている人のメールアドレス（小文字）を返す。"""
    parts = token.split(".")
    if len(parts) != 3:
        raise AuthError("malformed token")
    header = _decode_json(parts[0])
    if header.get("alg") != "RS256":
        raise AuthError("unsupported algorithm")
    kid = header.get("kid")
    if not isinstance(kid, str):
        raise AuthError("no key id")
    try:
        signature = _b64url_decode(parts[2])
    except ValueError as exc:
        raise AuthError("malformed token") from exc
    signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
    if not await verify_signature(kid, signing_input, signature):
        raise AuthError("bad signature")
    payload = _decode_json(parts[1])
    return check_claims(
        payload,
        aud=aud,
        issuer=f"https://{team_domain}",
        now=time.time() if now is None else now,
    )
