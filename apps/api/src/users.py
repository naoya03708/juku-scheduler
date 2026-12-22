"""利用者の API。自分の情報は全員、管理は管理者だけ。"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from db import fetch_all, fetch_one, modify, utc_now
from deps import CurrentUser, require_role
from errors import ApiError

router = APIRouter(prefix="/api")

Role = Literal["admin", "teacher", "student"]
Admin = Annotated[dict, Depends(require_role("admin"))]

# SQL は文字列の連結や f-string で組み立てず、固定の文にする（値は ? で束縛する）
_SELECT_BY_ID = "SELECT id, email, name, role, active FROM users WHERE id = ?"
_SELECT_PAGE = "SELECT id, email, name, role, active FROM users WHERE id > ? ORDER BY id LIMIT ?"


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    role: Role
    active: bool


class UserCreate(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    name: str = Field(min_length=1, max_length=100, pattern=r"\S")
    role: Role


class UserUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100, pattern=r"\S")
    role: Role | None = None
    active: bool | None = None


class UserPage(BaseModel):
    items: list[UserOut]
    next_cursor: int | None


def _out(row: dict) -> UserOut:
    return UserOut(
        id=row["id"],
        email=row["email"],
        name=row["name"],
        role=row["role"],
        active=bool(row["active"]),
    )


@router.get("/me", response_model=UserOut)
async def me(user: CurrentUser) -> UserOut:
    return _out(user)


@router.get("/users", response_model=UserPage)
async def list_users(
    request: Request,
    _: Admin,
    limit: int = Query(50, ge=1, le=100),
    cursor: int = Query(0, ge=0),
) -> UserPage:
    # id の昇順。cursor は、直前のページの最後の id
    rows = await fetch_all(
        request.scope["env"],
        _SELECT_PAGE,
        cursor,
        limit + 1,
    )
    page = rows[:limit]
    return UserPage(
        items=[_out(r) for r in page],
        next_cursor=page[-1]["id"] if len(rows) > limit else None,
    )


@router.post("/users", response_model=UserOut, status_code=201)
async def create_user(request: Request, body: UserCreate, _: Admin) -> UserOut:
    env = request.scope["env"]
    email = body.email.lower()
    if await fetch_one(env, "SELECT id FROM users WHERE email = ?", email):
        raise ApiError(409, "already_exists", "a user with this email already exists")
    meta = await modify(
        env,
        "INSERT INTO users (email, name, role, active, created_at) VALUES (?, ?, ?, 1, ?)",
        email,
        body.name,
        body.role,
        utc_now(),
    )
    row = await fetch_one(env, _SELECT_BY_ID, meta["last_row_id"])
    return _out(row)


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(request: Request, user_id: int, body: UserUpdate, _: Admin) -> UserOut:
    env = request.scope["env"]
    row = await fetch_one(env, _SELECT_BY_ID, user_id)
    if row is None:
        raise ApiError(404, "not_found", "user not found")

    new_role = body.role if body.role is not None else row["role"]
    new_active = body.active if body.active is not None else bool(row["active"])
    new_name = body.name if body.name is not None else row["name"]

    # 管理者が 1 人もいなくならないようにする（ロックアウトの防止）。
    # 条件は、更新と同じ文の中で判定する（確認と更新のあいだに別の更新が入っても守られる）
    removes_admin = (
        row["role"] == "admin" and bool(row["active"]) and (new_role != "admin" or not new_active)
    )
    if removes_admin:
        meta = await modify(
            env,
            "UPDATE users SET name = ?, role = ?, active = ? WHERE id = ? AND "
            "(SELECT COUNT(*) FROM users WHERE role = 'admin' AND active = 1 AND id != ?) > 0",
            new_name,
            new_role,
            int(new_active),
            user_id,
            user_id,
        )
        if not meta.get("changes"):
            raise ApiError(409, "last_admin", "at least one active admin is required")
    else:
        await modify(
            env,
            "UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?",
            new_name,
            new_role,
            int(new_active),
            user_id,
        )
    return _out(await fetch_one(env, _SELECT_BY_ID, user_id))
