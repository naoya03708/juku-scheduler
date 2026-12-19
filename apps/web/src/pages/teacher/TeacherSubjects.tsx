import { api, errorMessage, type Subject } from "../../api/client";
import { useUser } from "../../auth";
import { useLoad } from "../../useLoad";

/** 先生：自分の担当科目（変更は管理者が行う） */
export function TeacherSubjects() {
  const user = useUser();
  const subjects = useLoad(`teacher-subjects|${user.id}`, () =>
    api.get<Subject[]>(`/api/teachers/${user.id}/subjects`),
  );

  return (
    <section>
      <h2>担当科目</h2>
      <p className="muted small">
        授業枠は、担当の科目でだけ作れます。担当科目を変えるときは、管理者に依頼してください。
      </p>
      {subjects.error !== undefined ? (
        <p role="alert" className="notice error">
          {errorMessage(subjects.error)}
        </p>
      ) : !subjects.data ? (
        <p className="muted">読み込み中…</p>
      ) : subjects.data.length === 0 ? (
        <p className="muted">担当の科目は、まだありません。</p>
      ) : (
        <ul className="cards">
          {subjects.data.map((s) => (
            <li key={s.id} className={s.active ? "card" : "card off"}>
              <strong>{s.name}</strong>
              {!s.active && <span className="badge off">休止中（授業枠を作れません）</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
