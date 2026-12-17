"""教室の設定。いまは、キャンセルできる期限（授業の開始の何時間前まで）だけ。"""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from bookings import cancel_deadline_hours
from db import modify
from deps import CurrentUser, require_role

router = APIRouter(prefix="/api")

Admin = Annotated[dict, Depends(require_role("admin"))]


class Settings(BaseModel):
    cancel_deadline_hours: int = Field(ge=0, le=168)


@router.get("/settings", response_model=Settings)
async def get_settings(request: Request, _: CurrentUser) -> Settings:
    return Settings(cancel_deadline_hours=await cancel_deadline_hours(request.scope["env"]))


@router.put("/settings", response_model=Settings)
async def put_settings(request: Request, body: Settings, _: Admin) -> Settings:
    await modify(
        request.scope["env"],
        "INSERT INTO settings (key, value) VALUES ('cancel_deadline_hours', ?) "
        "ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        str(body.cancel_deadline_hours),
    )
    return body
