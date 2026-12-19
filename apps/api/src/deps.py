"""認証と権限の共通部分。個別のエンドポイントでは、ロールの判定を書かず、ここの依存関係を使う。

流れ：Access の JWT を検証 → メールで users を引く → 無効・未登録は 403。
ロールが足りないときも 403。他人のリソースに対する 404 は、各エンドポイントで返す（設計書の 2）。
"""

from collections.abc import Callable
from typing import Annotated

from fastapi import Depends, Request

import webcrypto_loader
from auth import AuthError, authenticate
from db import fetch_one
from errors import ApiError

LOCAL_HOSTS = {"localhost", "127.0.0.1", "[::1]"}


def _setting(env, name: str) -> str | None:
    value = getattr(env, name, None)
    return str(value) if value else None


async def _email_from_request(request: Request) -> str:
    env = request.scope["env"]

    # ローカル開発だけ、認証を省く。本番の設定に入っていても、ローカルのホスト以外では無視する
    if _setting(env, "DEV_NO_AUTH") == "true" and request.url.hostname in LOCAL_HOSTS:
        # 画面の開発で、ロールを切り替えて確かめるために、ヘッダーで別のメールも指定できる
        email = request.headers.get("X-Dev-Email") or _setting(env, "DEV_EMAIL")
        if email:
            return email.lower()

    token = request.headers.get("Cf-Access-Jwt-Assertion")
    team_domain = _setting(env, "ACCESS_TEAM_DOMAIN")
    aud = _setting(env, "ACCESS_AUD")
    if not token:
        raise ApiError(401, "unauthenticated", "login is required")
    if not team_domain or not aud:
        # 設定の不備。認証を通してしまわないよう、必ず拒否する
        raise ApiError(500, "misconfigured", "authentication is not configured")
    certs_url = _setting(env, "ACCESS_CERTS_URL") or f"https://{team_domain}/cdn-cgi/access/certs"
    try:
        return await authenticate(
            token,
            aud=aud,
            team_domain=team_domain,
            verify_signature=webcrypto_loader.get_verifier(certs_url),
        )
    except AuthError as exc:
        raise ApiError(401, "unauthenticated", "login is required") from exc


async def current_user(request: Request) -> dict:
    email = await _email_from_request(request)
    row = await fetch_one(
        request.scope["env"],
        "SELECT id, email, name, role, active FROM users WHERE email = ?",
        email,
    )
    if row is None or not row["active"]:
        raise ApiError(403, "forbidden", "this account is not allowed to use the app")
    return row


CurrentUser = Annotated[dict, Depends(current_user)]


def require_role(*roles: str) -> Callable:
    async def dependency(user: CurrentUser) -> dict:
        if user["role"] not in roles:
            raise ApiError(403, "forbidden", "not allowed for your role")
        return user

    return dependency
