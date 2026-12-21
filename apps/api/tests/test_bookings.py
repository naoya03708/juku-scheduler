"""予約：定員とキャンセル待ち、二重予約、キャンセルの期限、権限と見え方。"""

import sqlite3
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest


def at(days=10, hour=10, minute=0, **delta) -> str:
    base = datetime.now(UTC) + timedelta(days=days, **delta)
    return base.replace(hour=hour, minute=minute, second=0, microsecond=0).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


def soon(hours: float) -> str:
    return (datetime.now(UTC) + timedelta(hours=hours)).strftime("%Y-%m-%dT%H:%M:00Z")


@pytest.fixture
def w(as_user, db):
    """管理者 1、先生 2（t1、t2。どちらも数学）、生徒 4（s1〜s4）。"""
    math = db.seed_subject("Math")
    admin = as_user("admin@example.com", "admin")
    t1 = as_user("t1@example.com", "teacher")
    t2 = as_user("t2@example.com", "teacher")
    students = [as_user(f"s{i}@example.com", "student") for i in range(1, 5)]
    db.assign_subject(2, math)
    db.assign_subject(3, math)
    return SimpleNamespace(
        admin=admin, t1=t1, t2=t2, s1=students[0], s2=students[1], s3=students[2], s4=students[3],
        math=math, db=db,
    )  # fmt: skip


def new_slot(user, subject, starts_at=None, capacity=2, duration=60, **extra):
    res = user.post(
        "/api/slots",
        json={
            "subject_id": subject,
            "starts_at": starts_at or at(),
            "duration_min": duration,
            "capacity": capacity,
            **extra,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()[0]["id"]


def book(user, slot_id, **extra):
    return user.post("/api/bookings", json={"slot_id": slot_id, **extra})


def statuses(admin, slot_id):
    items = admin.get(f"/api/slots/{slot_id}/bookings", params={"include_cancelled": True}).json()
    return [(i["student"]["name"], i["status"]) for i in items["items"]]


# --- 予約と定員、キャンセル待ち ---


def test_student_books_a_slot(w):
    sid = new_slot(w.t1, w.math)
    res = book(w.s1, sid)
    assert res.status_code == 201
    body = res.json()
    assert body["status"] == "booked" and body["waitlist_position"] is None
    assert body["student"]["name"] == "s1" and body["slot"]["teacher"]["name"] == "t1"
    slot = w.s1.get(f"/api/slots/{sid}").json()
    assert slot["booked_count"] == 1 and slot["waitlist_count"] == 0


def test_full_slot_puts_students_on_the_waitlist_in_order(w):
    sid = new_slot(w.t1, w.math, capacity=2)
    results = [book(u, sid).json() for u in (w.s1, w.s2, w.s3, w.s4)]
    assert [r["status"] for r in results] == ["booked", "booked", "waitlisted", "waitlisted"]
    assert [r["waitlist_position"] for r in results] == [None, None, 1, 2]
    slot = w.admin.get(f"/api/slots/{sid}").json()
    assert slot["booked_count"] == 2 and slot["waitlist_count"] == 2


def test_cancelling_a_booking_promotes_the_oldest_waiting_student(w):
    sid = new_slot(w.t1, w.math, capacity=1)
    first = book(w.s1, sid).json()["id"]
    book(w.s2, sid)
    book(w.s3, sid)
    res = w.s1.delete(f"/api/bookings/{first}")
    assert res.status_code == 200 and res.json()["status"] == "cancelled"
    assert statuses(w.admin, sid) == [("s1", "cancelled"), ("s2", "booked"), ("s3", "waitlisted")]
    waiting = w.s3.get("/api/bookings").json()["items"][0]
    assert waiting["waitlist_position"] == 1


def test_cancelling_a_waitlisted_booking_keeps_the_booked_one(w):
    sid = new_slot(w.t1, w.math, capacity=1)
    book(w.s1, sid)
    waiting = book(w.s2, sid).json()["id"]
    w.s2.delete(f"/api/bookings/{waiting}")
    assert statuses(w.admin, sid) == [("s1", "booked"), ("s2", "cancelled")]


def test_cancel_is_idempotent_and_does_not_promote_twice(w):
    sid = new_slot(w.t1, w.math, capacity=1)
    first = book(w.s1, sid).json()["id"]
    book(w.s2, sid)
    book(w.s3, sid)
    w.s1.delete(f"/api/bookings/{first}")
    assert w.s1.delete(f"/api/bookings/{first}").json()["status"] == "cancelled"
    assert statuses(w.admin, sid) == [("s1", "cancelled"), ("s2", "booked"), ("s3", "waitlisted")]


def test_new_booking_cannot_jump_the_waitlist(w):
    sid = new_slot(w.t1, w.math, capacity=1)
    booked = book(w.s1, sid).json()["id"]
    book(w.s2, sid)
    w.db.execute(  # 席だけ空ける（キャンセル待ちの繰り上げはしない）
        "UPDATE bookings SET status = 'cancelled', cancelled_at = '2026-01-01T00:00:00Z' WHERE id = ?",
        booked,
    )
    assert book(w.s3, sid).json()["status"] == "waitlisted"


def test_increasing_capacity_promotes_waiting_students(w):
    sid = new_slot(w.t1, w.math, capacity=1)
    for u in (w.s1, w.s2, w.s3):
        book(u, sid)
    res = w.t1.patch(f"/api/slots/{sid}", json={"capacity": 2})
    assert res.status_code == 200 and res.json()["booked_count"] == 2
    assert statuses(w.admin, sid) == [("s1", "booked"), ("s2", "booked"), ("s3", "waitlisted")]


def test_capacity_cannot_go_below_the_booked_count(w):
    sid = new_slot(w.t1, w.math, capacity=3)
    for u in (w.s1, w.s2):
        book(u, sid)
    res = w.t1.patch(f"/api/slots/{sid}", json={"capacity": 1})
    assert res.status_code == 409 and res.json()["code"] == "capacity_below_booked"
    assert w.t1.patch(f"/api/slots/{sid}", json={"capacity": 2}).status_code == 200


# --- 二重予約 ---


def test_booking_the_same_slot_twice_is_409(w):
    sid = new_slot(w.t1, w.math)
    book(w.s1, sid)
    res = book(w.s1, sid)
    assert res.status_code == 409 and res.json()["code"] == "already_booked"


def test_overlapping_slots_conflict_for_the_same_student(w):
    a = new_slot(w.t1, w.math, at(10, 10))
    b = new_slot(w.t2, w.math, at(10, 10, 30))  # 別の先生、10:30-11:30 で重なる
    c = new_slot(w.t1, w.math, at(10, 11))  # 隣り合う（11:00-12:00）
    assert book(w.s1, a).status_code == 201
    res = book(w.s1, b)
    assert res.status_code == 409 and res.json()["code"] == "time_conflict"
    assert book(w.s1, c).status_code == 201
    assert book(w.s2, b).status_code == 201  # 他の生徒は予約できる


def test_waitlisted_booking_also_blocks_overlapping_slots(w):
    a = new_slot(w.t1, w.math, at(10, 10), capacity=1)
    b = new_slot(w.t2, w.math, at(10, 10, 30))
    book(w.s1, a)
    assert book(w.s2, a).json()["status"] == "waitlisted"
    assert book(w.s2, b).status_code == 409


def test_cancelling_frees_the_time_for_another_booking(w):
    a = new_slot(w.t1, w.math, at(10, 10))
    b = new_slot(w.t2, w.math, at(10, 10, 30))
    first = book(w.s1, a).json()["id"]
    w.s1.delete(f"/api/bookings/{first}")
    assert book(w.s1, b).status_code == 201


def test_unique_index_is_the_last_line_of_defence(w):
    sid = new_slot(w.t1, w.math)
    book(w.s1, sid)
    with pytest.raises(sqlite3.IntegrityError):
        w.db.execute(
            "INSERT INTO bookings (slot_id, student_id, status, created_at) "
            "VALUES (?, 4, 'booked', '2026-01-01T00:00:00Z')",
            sid,
        )


# --- 時間による制限 ---


def test_cannot_book_a_lesson_that_has_started(w):
    sid = w.db.seed_slot(2, w.math, soon(-1), soon(0), capacity=2)
    res = book(w.s1, sid)
    assert res.status_code == 409 and res.json()["code"] == "slot_started"


def test_students_cannot_cancel_within_the_deadline_but_admins_can(w):
    sid = w.db.seed_slot(2, w.math, soon(2), soon(3), capacity=2)
    bid = book(w.s1, sid).json()["id"]
    res = w.s1.delete(f"/api/bookings/{bid}")
    assert res.status_code == 409 and res.json()["code"] == "too_late"
    assert w.admin.delete(f"/api/bookings/{bid}").json()["status"] == "cancelled"


def test_deadline_follows_the_setting(w):
    sid = w.db.seed_slot(2, w.math, soon(2), soon(3), capacity=2)
    bid = book(w.s1, sid).json()["id"]
    assert w.admin.put("/api/settings", json={"cancel_deadline_hours": 1}).status_code == 200
    assert w.s1.delete(f"/api/bookings/{bid}").status_code == 200


def test_settings_access_and_validation(w):
    assert w.s1.get("/api/settings").json() == {"cancel_deadline_hours": 24}
    assert w.s1.put("/api/settings", json={"cancel_deadline_hours": 1}).status_code == 403
    assert w.t1.put("/api/settings", json={"cancel_deadline_hours": 1}).status_code == 403
    assert w.admin.put("/api/settings", json={"cancel_deadline_hours": -1}).status_code == 422
    assert w.admin.put("/api/settings", json={"cancel_deadline_hours": 999}).status_code == 422
    w.admin.put("/api/settings", json={"cancel_deadline_hours": 48})
    assert w.t1.get("/api/settings").json() == {"cancel_deadline_hours": 48}


# --- 授業の中止 ---


def test_cancelling_a_slot_cancels_all_its_bookings(w):
    sid = new_slot(w.t1, w.math, capacity=1)
    book(w.s1, sid)
    book(w.s2, sid)
    assert w.t1.delete(f"/api/slots/{sid}").json()["status"] == "cancelled"
    assert statuses(w.admin, sid) == [("s1", "cancelled"), ("s2", "cancelled")]
    assert w.s1.get("/api/bookings").json()["items"] == []
    shown = w.s1.get("/api/bookings", params={"include_cancelled": True}).json()["items"]
    assert [b["status"] for b in shown] == ["cancelled"]


def test_cancelled_slot_cannot_be_booked(w):
    sid = new_slot(w.t1, w.math)
    w.t1.delete(f"/api/slots/{sid}")
    assert book(w.s1, sid).status_code == 404  # 生徒には見えない
    res = book(w.admin, sid, student_id=4)
    assert res.status_code == 409 and res.json()["code"] == "slot_cancelled"


# --- 権限と見え方 ---


def test_teachers_cannot_book_or_list_bookings(w):
    sid = new_slot(w.t1, w.math)
    assert book(w.t1, sid).status_code == 403
    assert w.t1.get("/api/bookings").status_code == 403
    assert w.t1.delete("/api/bookings/1").status_code == 403


def test_student_cannot_book_for_someone_else(w):
    sid = new_slot(w.t1, w.math)
    # ID は、管理者 1、先生 2・3、生徒 s1〜s4 が 4〜7
    assert book(w.s1, sid, student_id=5).status_code == 403  # s2 の分
    assert book(w.s1, sid, student_id=4).status_code == 201  # 自分の ID なら可


def test_admin_books_on_behalf_of_a_student(w):
    sid = new_slot(w.t1, w.math)
    assert book(w.admin, sid).status_code == 422  # student_id が要る
    assert book(w.admin, sid, student_id=2).status_code == 404  # 先生は生徒ではない
    res = book(w.admin, sid, student_id=4)
    assert res.status_code == 201 and res.json()["student"]["name"] == "s1"


def test_unknown_slot_is_404(w):
    assert book(w.s1, 999).status_code == 404


def test_students_see_and_cancel_only_their_own_bookings(w):
    sid = new_slot(w.t1, w.math)
    b1 = book(w.s1, sid).json()["id"]
    book(w.s2, sid)
    assert [b["id"] for b in w.s1.get("/api/bookings").json()["items"]] == [b1]
    assert w.s2.delete(f"/api/bookings/{b1}").status_code == 404
    assert len(w.admin.get("/api/bookings").json()["items"]) == 2
    only = w.admin.get("/api/bookings", params={"student_id": 4}).json()["items"]
    assert [b["student"]["name"] for b in only] == ["s1"]


def test_slot_roster_is_visible_to_its_teacher_and_admins_only(w):
    sid = new_slot(w.t1, w.math)
    book(w.s1, sid)
    assert len(w.t1.get(f"/api/slots/{sid}/bookings").json()["items"]) == 1
    assert w.t2.get(f"/api/slots/{sid}/bookings").status_code == 404
    assert w.s1.get(f"/api/slots/{sid}/bookings").status_code == 403
    assert w.admin.get(f"/api/slots/{sid}/bookings").status_code == 200


def test_booking_pagination(w):
    for d in range(10, 15):
        sid = new_slot(w.t1, w.math, at(d))
        book(w.s1, sid)
    first = w.s1.get("/api/bookings", params={"limit": 2}).json()
    second = w.s1.get("/api/bookings", params={"limit": 2, "cursor": first["next_cursor"]}).json()
    last = w.s1.get("/api/bookings", params={"limit": 2, "cursor": second["next_cursor"]}).json()
    ids = [b["id"] for p in (first, second, last) for b in p["items"]]
    assert ids == [1, 2, 3, 4, 5] and last["next_cursor"] is None
