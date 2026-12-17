"""予約の API。

整合性（設計書の 4）：
- 予約は 1 つの `INSERT ... SELECT` で、「枠が open」「まだ始まっていない」「同じ生徒の有効な予約と時間が
  重ならない」を同時に判定し、定員に空きがあれば booked、なければ waitlisted にする。
  確認してから挿入する形にはしない（同時に 2 つ来ても、定員や二重予約を破らないため）。
- キャンセルは、取り消しと、キャンセル待ちの繰り上げを 1 つの `batch`（トランザクション）で行う。
"""

from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel, Field

from booking_sql import PROMOTE
from db import batch, fetch_all, fetch_one, modify, utc_now
from deps import require_role
from errors import ApiError
from slots import TIME_FORMAT, _get_visible, _owns

router = APIRouter(prefix="/api")

StudentOrAdmin = Annotated[dict, Depends(require_role("student", "admin"))]
TeacherOrAdmin = Annotated[dict, Depends(require_role("teacher", "admin"))]

DEFAULT_CANCEL_DEADLINE_HOURS = 24

_SELECT = (
    "SELECT b.id, b.status, b.created_at, b.slot_id, b.student_id, u.name AS student_name, "
    "s.starts_at, s.ends_at, sub.name AS subject_name, s.teacher_id, t.name AS teacher_name, "
    "CASE WHEN b.status = 'waitlisted' THEN (SELECT COUNT(*) FROM bookings w "
    "  WHERE w.slot_id = b.slot_id AND w.status = 'waitlisted' AND w.id <= b.id) END "
    "AS waitlist_position "
    "FROM bookings b JOIN users u ON u.id = b.student_id JOIN slots s ON s.id = b.slot_id "
    "JOIN subjects sub ON sub.id = s.subject_id JOIN users t ON t.id = s.teacher_id "
)
_SELECT_BY_ID = _SELECT + "WHERE b.id = ?"
_SELECT_LIST = (
    _SELECT + "WHERE (? = 0 OR b.student_id = ?) AND (? = 0 OR b.slot_id = ?) "
    "AND (? = 1 OR b.status != 'cancelled') AND b.id > ? ORDER BY b.id LIMIT ?"
)
_SELECT_FOR_SLOT = (
    _SELECT + "WHERE b.slot_id = ? AND (? = 1 OR b.status != 'cancelled') AND b.id > ? "
    "ORDER BY b.id LIMIT ?"
)

# 予約。引数：student_id、created_at、slot_id、now、student_id
_INSERT = (
    "INSERT INTO bookings (slot_id, student_id, status, created_at) "
    "SELECT s.id, ?, "
    "  CASE WHEN (SELECT COUNT(*) FROM bookings b WHERE b.slot_id = s.id AND b.status = 'booked') "
    "            < s.capacity "
    "            AND NOT EXISTS (SELECT 1 FROM bookings w WHERE w.slot_id = s.id "
    "                            AND w.status = 'waitlisted') "
    "       THEN 'booked' ELSE 'waitlisted' END, ? "
    "FROM slots s WHERE s.id = ? AND s.status = 'open' AND s.starts_at > ? "
    "AND NOT EXISTS (SELECT 1 FROM bookings b JOIN slots o ON o.id = b.slot_id "
    "  WHERE b.student_id = ? AND b.status != 'cancelled' AND o.status = 'open' "
    "  AND o.starts_at < s.ends_at AND o.ends_at > s.starts_at)"
)
_CANCEL = (
    "UPDATE bookings SET status = 'cancelled', cancelled_at = ? "
    "WHERE id = ? AND status != 'cancelled'"
)
_ACTIVE_BOOKING_OF = (
    "SELECT id FROM bookings WHERE slot_id = ? AND student_id = ? AND status != 'cancelled'"
)
_DEADLINE = "SELECT value FROM settings WHERE key = 'cancel_deadline_hours'"


class Named(BaseModel):
    id: int
    name: str


class SlotSummary(BaseModel):
    id: int
    starts_at: str
    ends_at: str
    subject: str
    teacher: Named


class BookingOut(BaseModel):
    id: int
    status: Literal["booked", "waitlisted", "cancelled"]
    waitlist_position: int | None
    student: Named
    slot: SlotSummary
    created_at: str


class BookingCreate(BaseModel):
    slot_id: int
    student_id: int | None = None  # 管理者が代理で予約するときだけ指定する


class BookingPage(BaseModel):
    items: list[BookingOut]
    next_cursor: int | None = Field(default=None)


def _out(row: dict) -> BookingOut:
    return BookingOut(
        id=row["id"],
        status=row["status"],
        waitlist_position=row["waitlist_position"],
        student=Named(id=row["student_id"], name=row["student_name"]),
        slot=SlotSummary(
            id=row["slot_id"],
            starts_at=row["starts_at"],
            ends_at=row["ends_at"],
            subject=row["subject_name"],
            teacher=Named(id=row["teacher_id"], name=row["teacher_name"]),
        ),
        created_at=row["created_at"],
    )


async def cancel_deadline_hours(env) -> int:
    row = await fetch_one(env, _DEADLINE)
    try:
        return int(row["value"]) if row else DEFAULT_CANCEL_DEADLINE_HOURS
    except ValueError:
        return DEFAULT_CANCEL_DEADLINE_HOURS


async def _explain_failure(env, slot: dict, student_id: int, now: str) -> ApiError:
    """挿入が 0 件だったとき、利用者に返す理由を決める（判定そのものは、挿入の文が行っている）。"""
    if slot["status"] != "open":
        return ApiError(409, "slot_cancelled", "this lesson has been cancelled")
    if slot["starts_at"] <= now:
        return ApiError(409, "slot_started", "this lesson has already started")
    if await fetch_one(env, _ACTIVE_BOOKING_OF, slot["id"], student_id):
        return ApiError(409, "already_booked", "you already have a booking for this lesson")
    return ApiError(409, "time_conflict", "you have another booking at the same time")


@router.post("/bookings", response_model=BookingOut, status_code=201)
async def create_booking(request: Request, body: BookingCreate, user: StudentOrAdmin) -> BookingOut:
    env = request.scope["env"]
    if user["role"] == "student":
        if body.student_id not in (None, user["id"]):
            raise ApiError(403, "forbidden", "not allowed for your role")
        student_id = user["id"]
    else:
        if body.student_id is None:
            raise ApiError(422, "invalid_request", "invalid fields: student_id")
        student = await fetch_one(
            env,
            "SELECT id FROM users WHERE id = ? AND role = 'student' AND active = 1",
            body.student_id,
        )
        if student is None:
            raise ApiError(404, "not_found", "student not found")
        student_id = body.student_id

    slot = await _get_visible(env, user, body.slot_id)
    now = utc_now()
    meta = await modify(env, _INSERT, student_id, now, body.slot_id, now, student_id)
    if not meta.get("changes"):
        raise await _explain_failure(env, slot, student_id, now)
    return _out(await fetch_one(env, _SELECT_BY_ID, meta["last_row_id"]))


@router.get("/bookings", response_model=BookingPage)
async def list_bookings(
    request: Request,
    user: StudentOrAdmin,
    student_id: int = Query(0, ge=0),
    slot_id: int = Query(0, ge=0),
    include_cancelled: bool = False,
    limit: int = Query(50, ge=1, le=100),
    cursor: int = Query(0, ge=0),
) -> BookingPage:
    if user["role"] == "student":
        student_id = user["id"]  # 生徒は自分の予約だけ
    rows = await fetch_all(
        request.scope["env"],
        _SELECT_LIST,
        student_id,
        student_id,
        slot_id,
        slot_id,
        int(include_cancelled),
        cursor,
        limit + 1,
    )
    page = rows[:limit]
    return BookingPage(
        items=[_out(r) for r in page],
        next_cursor=page[-1]["id"] if len(rows) > limit else None,
    )


@router.get("/slots/{slot_id}/bookings", response_model=BookingPage)
async def list_slot_bookings(
    request: Request,
    slot_id: int,
    user: TeacherOrAdmin,
    include_cancelled: bool = False,
    limit: int = Query(50, ge=1, le=100),
    cursor: int = Query(0, ge=0),
) -> BookingPage:
    env = request.scope["env"]
    slot = await _get_visible(env, user, slot_id)
    if not _owns(user, slot):
        raise ApiError(404, "not_found", "slot not found")
    rows = await fetch_all(
        env, _SELECT_FOR_SLOT, slot_id, int(include_cancelled), cursor, limit + 1
    )
    page = rows[:limit]
    return BookingPage(
        items=[_out(r) for r in page],
        next_cursor=page[-1]["id"] if len(rows) > limit else None,
    )


@router.delete("/bookings/{booking_id}", response_model=BookingOut)
async def cancel_booking(request: Request, booking_id: int, user: StudentOrAdmin) -> BookingOut:
    """予約を取り消す。空いた席は、キャンセル待ちの先頭に回す。すでに取り消し済みなら、そのまま返す。"""
    env = request.scope["env"]
    row = await fetch_one(env, _SELECT_BY_ID, booking_id)
    if row is None or (user["role"] == "student" and row["student_id"] != user["id"]):
        raise ApiError(404, "not_found", "booking not found")
    if row["status"] == "cancelled":
        return _out(row)

    if user["role"] == "student":  # 管理者は期限を問わない
        hours = await cancel_deadline_hours(env)
        starts = datetime.strptime(row["starts_at"], TIME_FORMAT).replace(tzinfo=UTC)
        if datetime.now(UTC) > starts - timedelta(hours=hours):
            raise ApiError(
                409, "too_late", f"bookings can be cancelled until {hours} hours before the lesson"
            )

    slot_id = row["slot_id"]
    await batch(
        env,
        [
            (_CANCEL, (utc_now(), booking_id)),
            (PROMOTE, (slot_id, slot_id, slot_id)),
        ],
    )
    return _out(await fetch_one(env, _SELECT_BY_ID, booking_id))
