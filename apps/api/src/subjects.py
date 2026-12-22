"""科目と、先生の担当科目。科目と担当の設定は管理者だけ。"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from db import batch, fetch_all, fetch_one, modify
from deps import CurrentUser, require_role
from errors import ApiError

router = APIRouter(prefix="/api")

Admin = Annotated[dict, Depends(require_role("admin"))]

_SELECT_BY_ID = "SELECT id, name, active FROM subjects WHERE id = ?"
_SELECT_ACTIVE = "SELECT id, name, active FROM subjects WHERE active = 1 ORDER BY name"
_SELECT_ALL = "SELECT id, name, active FROM subjects ORDER BY name"


class SubjectOut(BaseModel):
    id: int
    name: str
    active: bool


class SubjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=50, pattern=r"\S")


class SubjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=50, pattern=r"\S")
    active: bool | None = None


class TeacherSubjects(BaseModel):
    subject_ids: list[int] = Field(max_length=50)


def _out(row: dict) -> SubjectOut:
    return SubjectOut(id=row["id"], name=row["name"], active=bool(row["active"]))


@router.get("/subjects", response_model=list[SubjectOut])
async def list_subjects(request: Request, user: CurrentUser) -> list[SubjectOut]:
    # 無効な科目は、管理者だけが見られる
    sql = _SELECT_ALL if user["role"] == "admin" else _SELECT_ACTIVE
    return [_out(r) for r in await fetch_all(request.scope["env"], sql)]


@router.post("/subjects", response_model=SubjectOut, status_code=201)
async def create_subject(request: Request, body: SubjectCreate, _: Admin) -> SubjectOut:
    env = request.scope["env"]
    name = body.name.strip()
    if not name:
        raise ApiError(422, "invalid_request", "invalid fields: name")
    if await fetch_one(env, "SELECT id FROM subjects WHERE name = ?", name):
        raise ApiError(409, "already_exists", "a subject with this name already exists")
    meta = await modify(env, "INSERT INTO subjects (name, active) VALUES (?, 1)", name)
    return _out(await fetch_one(env, _SELECT_BY_ID, meta["last_row_id"]))


@router.patch("/subjects/{subject_id}", response_model=SubjectOut)
async def update_subject(
    request: Request, subject_id: int, body: SubjectUpdate, _: Admin
) -> SubjectOut:
    env = request.scope["env"]
    row = await fetch_one(env, _SELECT_BY_ID, subject_id)
    if row is None:
        raise ApiError(404, "not_found", "subject not found")
    name = body.name.strip() if body.name is not None else row["name"]
    active = body.active if body.active is not None else bool(row["active"])
    if not name:
        raise ApiError(422, "invalid_request", "invalid fields: name")
    if name != row["name"] and await fetch_one(env, "SELECT id FROM subjects WHERE name = ?", name):
        raise ApiError(409, "already_exists", "a subject with this name already exists")
    await modify(
        env, "UPDATE subjects SET name = ?, active = ? WHERE id = ?", name, int(active), subject_id
    )
    return _out(await fetch_one(env, _SELECT_BY_ID, subject_id))


async def _teacher_or_404(env, user_id: int) -> dict:
    row = await fetch_one(env, "SELECT id, role FROM users WHERE id = ?", user_id)
    if row is None or row["role"] != "teacher":
        raise ApiError(404, "not_found", "teacher not found")
    return row


@router.get("/teachers/{teacher_id}/subjects", response_model=list[SubjectOut])
async def get_teacher_subjects(
    request: Request, teacher_id: int, user: CurrentUser
) -> list[SubjectOut]:
    env = request.scope["env"]
    # 先生は自分の分だけ。管理者は誰の分も見られる。生徒は見られない
    if user["role"] == "student" or (user["role"] == "teacher" and user["id"] != teacher_id):
        raise ApiError(404, "not_found", "teacher not found")
    await _teacher_or_404(env, teacher_id)
    rows = await fetch_all(
        env,
        "SELECT s.id, s.name, s.active FROM teacher_subjects t JOIN subjects s ON s.id = t.subject_id "
        "WHERE t.teacher_id = ? ORDER BY s.name",
        teacher_id,
    )
    return [_out(r) for r in rows]


@router.put("/teachers/{teacher_id}/subjects", response_model=list[SubjectOut])
async def set_teacher_subjects(
    request: Request, teacher_id: int, body: TeacherSubjects, _: Admin
) -> list[SubjectOut]:
    env = request.scope["env"]
    await _teacher_or_404(env, teacher_id)
    ids = sorted(set(body.subject_ids))
    for subject_id in ids:
        row = await fetch_one(env, _SELECT_BY_ID, subject_id)
        if row is None or not row["active"]:
            raise ApiError(422, "invalid_request", "invalid fields: subject_ids")
    # 入れ替えは 1 つのトランザクションで行う（途中で失敗しても、元の担当が残る）
    await batch(
        env,
        [("DELETE FROM teacher_subjects WHERE teacher_id = ?", (teacher_id,))]
        + [
            (
                "INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (?, ?)",
                (teacher_id, subject_id),
            )
            for subject_id in ids
        ],
    )
    return await get_teacher_subjects(request, teacher_id, {"role": "admin", "id": 0})
