"""授業枠の API。

見え方：管理者は全部、先生は自分の枠（中止したものも）、生徒は公開中（open）の枠だけ。
見えない枠は、存在を漏らさないよう 404 を返す。
SQL は固定の文にし、値は ? で束縛する。任意の絞り込みは、「0 / 空 = 絞らない」の形で書く。
"""

import json
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from booking_sql import CANCEL_ALL_FOR_SLOT, PROMOTE
from db import batch, fetch_all, fetch_one, modify, utc_now
from deps import CurrentUser, require_role
from errors import ApiError

router = APIRouter(prefix="/api")

TeacherOrAdmin = Annotated[dict, Depends(require_role("teacher", "admin"))]

TIME_FORMAT = "%Y-%m-%dT%H:%M:%SZ"
TIME_PATTERN = r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$"
CURSOR_PATTERN = re.compile(r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z)\|(\d+)$")
MIN_TIME = "0000-01-01T00:00:00Z"
MAX_TIME = "9999-12-31T23:59:00Z"

_SELECT = (
    "SELECT s.id, s.teacher_id, u.name AS teacher_name, s.subject_id, sub.name AS subject_name, "
    "s.series_key, s.starts_at, s.ends_at, s.capacity, s.status, "
    "(SELECT COUNT(*) FROM bookings b WHERE b.slot_id = s.id AND b.status = 'booked') "
    "AS booked_count, "
    "(SELECT COUNT(*) FROM bookings b WHERE b.slot_id = s.id AND b.status = 'waitlisted') "
    "AS waitlist_count "
    "FROM slots s JOIN users u ON u.id = s.teacher_id JOIN subjects sub ON sub.id = s.subject_id "
)
_SELECT_BY_ID = _SELECT + "WHERE s.id = ?"
_SELECT_LIST = (
    _SELECT + "WHERE (? = 0 OR s.teacher_id = ?) AND (? = 0 OR s.subject_id = ?) "
    "AND (? = 0 OR s.status = 'open') AND s.starts_at >= ? AND s.starts_at < ? "
    "AND (s.starts_at > ? OR (s.starts_at = ? AND s.id > ?)) "
    "ORDER BY s.starts_at, s.id LIMIT ?"
)
# 作ったばかりの枠を返すための検索（開始時刻の一覧は、JSON で渡す）
_SELECT_CREATED = (
    _SELECT + "WHERE s.teacher_id = ? AND s.status = 'open' "
    "AND s.starts_at IN (SELECT json_extract(value, '$.s') FROM json_each(?)) ORDER BY s.starts_at"
)

# 新しい枠を、全部まとめて 1 つの文で入れる。1 つでも、同じ先生の公開中の枠と時間が重なるなら、
# 1 つも入れない（確認と挿入のあいだに別の予約が入っても守られる）
_INSERT_SLOTS = (
    "WITH new(starts_at, ends_at) AS ("
    "  SELECT json_extract(value, '$.s'), json_extract(value, '$.e') FROM json_each(?)) "
    "INSERT INTO slots (teacher_id, subject_id, series_key, starts_at, ends_at, capacity, "
    "status, created_at) "
    "SELECT ?, ?, NULLIF(?, ''), n.starts_at, n.ends_at, ?, 'open', ? FROM new n "
    "WHERE NOT EXISTS ("
    "  SELECT 1 FROM new n2 JOIN slots s ON s.teacher_id = ? AND s.status = 'open' "
    "  AND s.starts_at < n2.ends_at AND s.ends_at > n2.starts_at)"
)

_SUBJECT_OK = (
    "SELECT 1 AS ok FROM teacher_subjects t JOIN subjects s ON s.id = t.subject_id "
    "WHERE t.teacher_id = ? AND t.subject_id = ? AND s.active = 1"
)


class Named(BaseModel):
    id: int
    name: str


class SlotOut(BaseModel):
    id: int
    teacher: Named
    subject: Named
    series_key: str | None
    starts_at: str
    ends_at: str
    capacity: int
    status: Literal["open", "cancelled"]
    booked_count: int
    waitlist_count: int


class SlotCreate(BaseModel):
    subject_id: int
    starts_at: str = Field(pattern=TIME_PATTERN)
    duration_min: int = Field(ge=15, le=480, multiple_of=5)
    capacity: int = Field(ge=1, le=30)
    repeat_weeks: int = Field(default=1, ge=1, le=12)
    teacher_id: int | None = None  # 管理者だけが指定する（先生は自分）


class SlotUpdate(BaseModel):
    subject_id: int | None = None
    capacity: int | None = Field(default=None, ge=1, le=30)


class SlotPage(BaseModel):
    items: list[SlotOut]
    next_cursor: str | None


def _out(row: dict) -> SlotOut:
    return SlotOut(
        id=row["id"],
        teacher=Named(id=row["teacher_id"], name=row["teacher_name"]),
        subject=Named(id=row["subject_id"], name=row["subject_name"]),
        series_key=row["series_key"],
        starts_at=row["starts_at"],
        ends_at=row["ends_at"],
        capacity=row["capacity"],
        status=row["status"],
        booked_count=row["booked_count"],
        waitlist_count=row["waitlist_count"],
    )


def _parse_time(value: str, field: str) -> datetime:
    try:
        return datetime.strptime(value, TIME_FORMAT).replace(tzinfo=UTC)
    except ValueError as exc:
        raise ApiError(422, "invalid_request", f"invalid fields: {field}") from exc


def _visible(user: dict, row: dict) -> bool:
    if user["role"] == "admin":
        return True
    if user["role"] == "teacher":
        return row["teacher_id"] == user["id"]
    return row["status"] == "open"


async def _get_visible(env, user: dict, slot_id: int) -> dict:
    row = await fetch_one(env, _SELECT_BY_ID, slot_id)
    if row is None or not _visible(user, row):
        raise ApiError(404, "not_found", "slot not found")
    return row


def _owns(user: dict, row: dict) -> bool:
    return user["role"] == "admin" or row["teacher_id"] == user["id"]


@router.get("/slots", response_model=SlotPage)
async def list_slots(
    request: Request,
    user: CurrentUser,
    teacher_id: int = Query(0, ge=0),
    subject_id: int = Query(0, ge=0),
    from_: str = Query(MIN_TIME, alias="from", pattern=TIME_PATTERN),
    to: str = Query(MAX_TIME, pattern=TIME_PATTERN),
    limit: int = Query(50, ge=1, le=100),
    cursor: str | None = Query(None, max_length=40),
) -> SlotPage:
    after_time, after_id = MIN_TIME, 0
    if cursor is not None:
        match = CURSOR_PATTERN.match(cursor)
        if match is None:
            raise ApiError(422, "invalid_request", "invalid fields: cursor")
        after_time, after_id = match.group(1), int(match.group(2))

    open_only = 0
    if user["role"] == "teacher":
        if teacher_id not in (0, user["id"]):
            return SlotPage(items=[], next_cursor=None)  # 他の先生の枠は見えない
        teacher_id = user["id"]
    elif user["role"] == "student":
        open_only = 1

    rows = await fetch_all(
        request.scope["env"],
        _SELECT_LIST,
        teacher_id,
        teacher_id,
        subject_id,
        subject_id,
        open_only,
        from_,
        to,
        after_time,
        after_time,
        after_id,
        limit + 1,
    )
    page = rows[:limit]
    next_cursor = f"{page[-1]['starts_at']}|{page[-1]['id']}" if len(rows) > limit else None
    return SlotPage(items=[_out(r) for r in page], next_cursor=next_cursor)


@router.get("/slots/{slot_id}", response_model=SlotOut)
async def get_slot(request: Request, slot_id: int, user: CurrentUser) -> SlotOut:
    return _out(await _get_visible(request.scope["env"], user, slot_id))


@router.post("/slots", response_model=list[SlotOut], status_code=201)
async def create_slots(request: Request, body: SlotCreate, user: TeacherOrAdmin) -> list[SlotOut]:
    env = request.scope["env"]

    if user["role"] == "teacher":
        if body.teacher_id not in (None, user["id"]):
            raise ApiError(403, "forbidden", "not allowed for your role")
        teacher_id = user["id"]
    else:
        if body.teacher_id is None:
            raise ApiError(422, "invalid_request", "invalid fields: teacher_id")
        teacher = await fetch_one(
            env,
            "SELECT id FROM users WHERE id = ? AND role = 'teacher' AND active = 1",
            body.teacher_id,
        )
        if teacher is None:
            raise ApiError(404, "not_found", "teacher not found")
        teacher_id = body.teacher_id

    if not await fetch_one(env, _SUBJECT_OK, teacher_id, body.subject_id):
        raise ApiError(422, "subject_not_assigned", "the teacher does not teach this subject")

    start = _parse_time(body.starts_at, "starts_at")
    if start <= datetime.now(UTC):
        raise ApiError(422, "invalid_request", "starts_at must be in the future")

    times = [
        {
            "s": (start + timedelta(weeks=i)).strftime(TIME_FORMAT),
            "e": (start + timedelta(weeks=i, minutes=body.duration_min)).strftime(TIME_FORMAT),
        }
        for i in range(body.repeat_weeks)
    ]
    times_json = json.dumps(times)
    series_key = secrets.token_hex(8) if body.repeat_weeks > 1 else ""

    meta = await modify(
        env,
        _INSERT_SLOTS,
        times_json,
        teacher_id,
        body.subject_id,
        series_key,
        body.capacity,
        utc_now(),
        teacher_id,
    )
    if not meta.get("changes"):
        raise ApiError(409, "slot_overlap", "the time overlaps another slot of the teacher")
    rows = await fetch_all(env, _SELECT_CREATED, teacher_id, times_json)
    return [_out(r) for r in rows]


@router.patch("/slots/{slot_id}", response_model=SlotOut)
async def update_slot(
    request: Request, slot_id: int, body: SlotUpdate, user: TeacherOrAdmin
) -> SlotOut:
    env = request.scope["env"]
    row = await _get_visible(env, user, slot_id)
    if not _owns(user, row):
        raise ApiError(404, "not_found", "slot not found")
    if row["status"] != "open":
        raise ApiError(409, "slot_cancelled", "a cancelled slot cannot be changed")

    subject_id = body.subject_id if body.subject_id is not None else row["subject_id"]
    capacity = body.capacity if body.capacity is not None else row["capacity"]
    if subject_id != row["subject_id"] and not await fetch_one(
        env, _SUBJECT_OK, row["teacher_id"], subject_id
    ):
        raise ApiError(422, "subject_not_assigned", "the teacher does not teach this subject")

    # 予約済みの人数より、定員を減らさない。判定は更新と同じ文の中で行う
    meta = await modify(
        env,
        "UPDATE slots SET subject_id = ?, capacity = ? WHERE id = ? AND "
        "(SELECT COUNT(*) FROM bookings WHERE slot_id = ? AND status = 'booked') <= ?",
        subject_id,
        capacity,
        slot_id,
        slot_id,
        capacity,
    )
    if not meta.get("changes"):
        raise ApiError(409, "capacity_below_booked", "capacity cannot be less than the bookings")
    # 定員が増えたぶん、キャンセル待ちを繰り上げる
    await modify(env, PROMOTE, slot_id, slot_id, slot_id)
    return _out(await fetch_one(env, _SELECT_BY_ID, slot_id))


@router.delete("/slots/{slot_id}", response_model=SlotOut)
async def cancel_slot(request: Request, slot_id: int, user: TeacherOrAdmin) -> SlotOut:
    """授業を中止する（行は消さず、status を cancelled にする）。すでに中止なら、そのまま返す。"""
    env = request.scope["env"]
    row = await _get_visible(env, user, slot_id)
    if not _owns(user, row):
        raise ApiError(404, "not_found", "slot not found")
    # 枠の中止と、その枠の予約の取り消しは、1 つのトランザクションで行う
    await batch(
        env,
        [
            ("UPDATE slots SET status = 'cancelled' WHERE id = ?", (slot_id,)),
            (CANCEL_ALL_FOR_SLOT, (utc_now(), slot_id)),
        ],
    )
    return _out(await fetch_one(env, _SELECT_BY_ID, slot_id))
