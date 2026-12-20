import { useState } from "react";

import { fetchAllPages, type User } from "../../api/client";
import { useLoad } from "../../useLoad";
import { SlotBoard } from "../slots/SlotBoard";

/** 管理者：全員の授業枠。先生で絞り込み、生徒の代わりに予約・取り消しもできる */
export function AdminSlots() {
  const [teacherId, setTeacherId] = useState(0);
  const users = useLoad("users", () => fetchAllPages<User>("/api/users"));

  if (users.error !== undefined) {
    return (
      <p role="alert" className="notice error">
        ユーザーを読み込めませんでした。
      </p>
    );
  }
  if (!users.data) return <p className="muted">読み込み中…</p>;

  const active = users.data.filter((u) => u.active);
  const teachers = active.filter((u) => u.role === "teacher");
  const students = active.filter((u) => u.role === "student");

  return (
    <SlotBoard
      teachers={teachers}
      teacherFilter={teacherId}
      admin={{ students }}
      filters={
        <label className="field">
          先生
          <select
            value={teacherId}
            onChange={(e) => {
              setTeacherId(Number(e.target.value));
            }}
          >
            <option value={0}>すべて</option>
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      }
    />
  );
}
