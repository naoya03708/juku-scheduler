"""科目、担当科目、授業枠。権限、見え方、重複の防止。"""

import itertools
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest


def future(days=10, hour=10, minute=0) -> str:
    base = datetime.now(UTC) + timedelta(days=days)
    return base.replace(hour=hour, minute=minute, second=0, microsecond=0).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )


@pytest.fixture
def world(as_user, db):
    """管理者 1、先生 2（t1 は数学、t2 は英語）、生徒 1、科目 3（国語は担当なし）。"""
    math = db.seed_subject("Math")
    english = db.seed_subject("English")
    japanese = db.seed_subject("Japanese")
    admin = as_user("admin@example.com", "admin")
    t1 = as_user("t1@example.com", "teacher")
    t2 = as_user("t2@example.com", "teacher")
    student = as_user("s1@example.com", "student")
    db.assign_subject(2, math)
    db.assign_subject(3, english)
    return SimpleNamespace(
        admin=admin, t1=t1, t2=t2, student=student, math=math, english=english, japanese=japanese
    )


def slot(subject_id, starts_at=None, **extra):
    return {
        "subject_id": subject_id,
        "starts_at": starts_at or future(),
        "duration_min": 60,
        "capacity": 1,
        **extra,
    }


# --- 科目 ---


def test_subject_management_is_admin_only(world):
    assert world.admin.post("/api/subjects", json={"name": "Science"}).status_code == 201
    for user in (world.t1, world.student):
        assert user.post("/api/subjects", json={"name": "Art"}).status_code == 403
        assert user.patch("/api/subjects/1", json={"active": False}).status_code == 403


def test_duplicate_subject_is_409(world):
    assert world.admin.post("/api/subjects", json={"name": "Math"}).status_code == 409
    assert world.admin.post("/api/subjects", json={"name": "  "}).status_code == 422


def test_inactive_subjects_are_hidden_from_non_admins(world):
    world.admin.patch(f"/api/subjects/{world.japanese}", json={"active": False})
    assert len(world.admin.get("/api/subjects").json()) == 3
    assert len(world.student.get("/api/subjects").json()) == 2


def test_teacher_subjects_set_and_visibility(world):
    res = world.admin.put(
        "/api/teachers/2/subjects", json={"subject_ids": [world.math, world.japanese]}
    )
    assert res.status_code == 200 and [s["name"] for s in res.json()] == ["Japanese", "Math"]
    assert world.t1.get("/api/teachers/2/subjects").status_code == 200
    assert world.t1.get("/api/teachers/3/subjects").status_code == 404
    assert world.student.get("/api/teachers/2/subjects").status_code == 404
    assert world.t1.put("/api/teachers/2/subjects", json={"subject_ids": []}).status_code == 403


def test_teacher_subjects_validation(world):
    assert (
        world.admin.put("/api/teachers/2/subjects", json={"subject_ids": [999]}).status_code == 422
    )
    assert world.admin.put("/api/teachers/4/subjects", json={"subject_ids": []}).status_code == 404


# --- 授業枠の作成 ---


def test_teacher_creates_own_slot(world):
    res = world.t1.post("/api/slots", json=slot(world.math))
    assert res.status_code == 201
    [created] = res.json()
    assert created["teacher"]["name"] == "t1" and created["status"] == "open"
    assert created["series_key"] is None


def test_students_cannot_create_slots(world):
    assert world.student.post("/api/slots", json=slot(world.math)).status_code == 403


def test_teacher_cannot_create_for_another_teacher(world):
    assert world.t1.post("/api/slots", json=slot(world.math, teacher_id=3)).status_code == 403


def test_admin_creates_for_a_teacher(world):
    assert (
        world.admin.post("/api/slots", json=slot(world.math)).status_code == 422
    )  # teacher_id が要る
    assert world.admin.post("/api/slots", json=slot(world.math, teacher_id=2)).status_code == 201
    assert world.admin.post("/api/slots", json=slot(world.math, teacher_id=1)).status_code == 404


def test_subject_must_be_assigned_to_the_teacher(world):
    res = world.t1.post("/api/slots", json=slot(world.english))
    assert res.status_code == 422 and res.json()["code"] == "subject_not_assigned"


@pytest.mark.parametrize(
    "extra",
    [
        {"starts_at": "2020-01-01T10:00:00Z"},
        {"starts_at": "2099-13-01T10:00:00Z"},
        {"starts_at": "2099-01-01T10:00:30Z"},
        {"duration_min": 10},
        {"duration_min": 17},
        {"capacity": 0},
        {"capacity": 31},
        {"repeat_weeks": 13},
    ],
)
def test_invalid_slot_input(world, extra):
    assert world.t1.post("/api/slots", json=slot(world.math, **extra)).status_code == 422


def test_weekly_repeat_creates_linked_slots(world):
    res = world.t1.post("/api/slots", json=slot(world.math, repeat_weeks=4))
    assert res.status_code == 201
    items = res.json()
    assert len(items) == 4
    assert len({i["series_key"] for i in items}) == 1 and items[0]["series_key"]
    starts = [datetime.fromisoformat(i["starts_at"]) for i in items]
    assert [b - a for a, b in itertools.pairwise(starts)] == [timedelta(weeks=1)] * 3


def test_overlap_is_rejected_and_nothing_is_created(world):
    assert world.t1.post("/api/slots", json=slot(world.math, future(10, 10))).status_code == 201
    # 10:30 開始は、10:00-11:00 と重なる
    res = world.t1.post("/api/slots", json=slot(world.math, future(10, 10, 30)))
    assert res.status_code == 409 and res.json()["code"] == "slot_overlap"
    # 隣り合う（11:00 開始）のは重ならない
    assert world.t1.post("/api/slots", json=slot(world.math, future(10, 11))).status_code == 201
    assert len(world.t1.get("/api/slots").json()["items"]) == 2


def test_repeat_is_all_or_nothing(world):
    # 3 週目だけ、既存の枠と重なる
    assert world.t1.post("/api/slots", json=slot(world.math, future(24, 10))).status_code == 201
    res = world.t1.post("/api/slots", json=slot(world.math, future(10, 10), repeat_weeks=4))
    assert res.status_code == 409
    assert len(world.t1.get("/api/slots").json()["items"]) == 1


def test_different_teachers_can_share_a_time(world):
    assert world.t1.post("/api/slots", json=slot(world.math, future())).status_code == 201
    assert world.t2.post("/api/slots", json=slot(world.english, future())).status_code == 201


def test_cancelled_slot_frees_the_time(world):
    sid = world.t1.post("/api/slots", json=slot(world.math)).json()[0]["id"]
    assert world.t1.delete(f"/api/slots/{sid}").status_code == 200
    assert world.t1.post("/api/slots", json=slot(world.math)).status_code == 201


# --- 見え方 ---


def test_visibility_by_role(world):
    s1 = world.t1.post("/api/slots", json=slot(world.math, future(10))).json()[0]["id"]
    s2 = world.t2.post("/api/slots", json=slot(world.english, future(11))).json()[0]["id"]
    s3 = world.t1.post("/api/slots", json=slot(world.math, future(12))).json()[0]["id"]
    world.t1.delete(f"/api/slots/{s3}")  # 中止

    def ids(user, **params):
        return [i["id"] for i in user.get("/api/slots", params=params).json()["items"]]

    assert ids(world.admin) == [s1, s2, s3]
    assert ids(world.t1) == [s1, s3]  # 自分の分だけ（中止も）
    assert ids(world.t2) == [s2]
    assert ids(world.student) == [s1, s2]  # 公開中だけ
    assert ids(world.t1, teacher_id=3) == []  # 他の先生を指定しても見えない
    assert ids(world.student, teacher_id=3) == [s2]

    assert world.t1.get(f"/api/slots/{s2}").status_code == 404
    assert world.t1.get(f"/api/slots/{s1}").status_code == 200
    assert world.student.get(f"/api/slots/{s3}").status_code == 404
    assert world.student.get(f"/api/slots/{s2}").status_code == 200
    assert world.admin.get(f"/api/slots/{s3}").status_code == 200
    assert world.admin.get("/api/slots/999").status_code == 404


def test_filters_and_pagination(world):
    for d in range(10, 15):
        world.t1.post("/api/slots", json=slot(world.math, future(d)))
    first = world.student.get("/api/slots", params={"limit": 2}).json()
    assert len(first["items"]) == 2 and first["next_cursor"]
    second = world.student.get(
        "/api/slots", params={"limit": 2, "cursor": first["next_cursor"]}
    ).json()
    last = world.student.get(
        "/api/slots", params={"limit": 2, "cursor": second["next_cursor"]}
    ).json()
    seen = [i["id"] for p in (first, second, last) for i in p["items"]]
    assert seen == [1, 2, 3, 4, 5] and last["next_cursor"] is None

    window = world.student.get(
        "/api/slots", params={"from": future(11, 0), "to": future(13, 0)}
    ).json()
    assert [i["id"] for i in window["items"]] == [2, 3]
    assert (
        world.student.get("/api/slots", params={"subject_id": world.english}).json()["items"] == []
    )
    assert world.student.get("/api/slots", params={"cursor": "bad"}).status_code == 422
    assert world.student.get("/api/slots", params={"from": "x"}).status_code == 422


# --- 変更と中止 ---


def test_update_capacity_and_subject(world, db):
    sid = world.t1.post("/api/slots", json=slot(world.math)).json()[0]["id"]
    res = world.t1.patch(f"/api/slots/{sid}", json={"capacity": 5})
    assert res.status_code == 200 and res.json()["capacity"] == 5
    bad = world.t1.patch(f"/api/slots/{sid}", json={"subject_id": world.english})
    assert bad.status_code == 422
    assert world.t1.patch(f"/api/slots/{sid}", json={"capacity": 99}).status_code == 422


def test_only_the_owner_or_admin_can_change_or_cancel(world):
    sid = world.t1.post("/api/slots", json=slot(world.math)).json()[0]["id"]
    assert world.t2.patch(f"/api/slots/{sid}", json={"capacity": 2}).status_code == 404
    assert world.t2.delete(f"/api/slots/{sid}").status_code == 404
    assert world.student.patch(f"/api/slots/{sid}", json={"capacity": 2}).status_code == 403
    assert world.student.delete(f"/api/slots/{sid}").status_code == 403
    assert world.admin.patch(f"/api/slots/{sid}", json={"capacity": 2}).status_code == 200
    assert world.admin.delete(f"/api/slots/{sid}").json()["status"] == "cancelled"


def test_cancelled_slot_cannot_be_changed_and_cancel_is_idempotent(world):
    sid = world.t1.post("/api/slots", json=slot(world.math)).json()[0]["id"]
    assert world.t1.delete(f"/api/slots/{sid}").json()["status"] == "cancelled"
    assert world.t1.delete(f"/api/slots/{sid}").json()["status"] == "cancelled"
    res = world.t1.patch(f"/api/slots/{sid}", json={"capacity": 2})
    assert res.status_code == 409 and res.json()["code"] == "slot_cancelled"
