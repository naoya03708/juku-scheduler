import { useState, type SyntheticEvent } from "react";

import { api, type Subject } from "../../api/client";
import { Notice, type NoticeState } from "../../components";
import { useAction } from "../../useAction";
import { useLoad } from "../../useLoad";

const NAME_IN_USE = { already_exists: "同じ名前の科目が、すでにあります。" };

function SubjectRow({
  subject,
  onSaved,
}: {
  subject: Subject;
  onSaved: (notice: NoticeState) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(subject.name);
  const action = useAction(NAME_IN_USE);

  const rename = async (event: SyntheticEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (!next) {
      action.setError("科目の名前を入れてください。");
      return;
    }
    if (await action.run(() => api.patch(`/api/subjects/${subject.id}`, { name: next }))) {
      setEditing(false);
      onSaved({ kind: "ok", text: `科目の名前を「${next}」に変えました。` });
    }
  };

  const toggle = async () => {
    const active = !subject.active;
    if (await action.run(() => api.patch(`/api/subjects/${subject.id}`, { active }))) {
      onSaved({
        kind: "ok",
        text: active
          ? `「${subject.name}」を再開しました。`
          : `「${subject.name}」を休止しました。`,
      });
    }
  };

  return (
    <li className={subject.active ? "card" : "card off"}>
      {editing ? (
        <form
          className="inline-form"
          aria-label="科目の名前を変更"
          onSubmit={(e) => void rename(e)}
        >
          <label>
            科目の名前
            <input
              value={name}
              maxLength={50}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </label>
          <button type="submit" className="primary" disabled={action.busy}>
            保存
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(false);
              setName(subject.name);
              action.setError(null);
            }}
          >
            やめる
          </button>
        </form>
      ) : (
        <>
          <div className="card-main">
            <strong>{subject.name}</strong>
            {!subject.active && <span className="badge off">休止中</span>}
          </div>
          <div className="card-action row-actions">
            <button
              type="button"
              onClick={() => {
                setEditing(true);
              }}
            >
              名前を変える
            </button>
            <button type="button" disabled={action.busy} onClick={() => void toggle()}>
              {subject.active ? "休止する" : "再開する"}
            </button>
          </div>
        </>
      )}
      {action.error && (
        <p className="notice error detail-wide" role="alert">
          {action.error}
        </p>
      )}
    </li>
  );
}

/** 管理者：科目の追加、名前の変更、休止 */
export function AdminSubjects() {
  const [name, setName] = useState("");
  const [notice, setNotice] = useState<NoticeState>(null);
  const subjects = useLoad("subjects", () => api.get<Subject[]>("/api/subjects"));
  const action = useAction(NAME_IN_USE);

  const saved = (n: NoticeState) => {
    setNotice(n);
    subjects.reload();
  };

  const add = async (event: SyntheticEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (!next) {
      action.setError("科目の名前を入れてください。");
      return;
    }
    setNotice(null);
    if (await action.run(() => api.post<Subject>("/api/subjects", { name: next }))) {
      setName("");
      saved({ kind: "ok", text: `科目「${next}」を追加しました。` });
    }
  };

  return (
    <section>
      <h2>科目</h2>
      <p className="muted small">
        休止した科目は、生徒には見えず、新しい授業枠も作れません。作ってある授業枠は、そのまま残ります。
      </p>
      <form className="inline-form" aria-label="科目を追加" onSubmit={(e) => void add(e)}>
        <label>
          新しい科目
          <input
            value={name}
            maxLength={50}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        <button type="submit" className="primary" disabled={action.busy}>
          追加する
        </button>
      </form>
      {action.error && (
        <p className="notice error" role="alert">
          {action.error}
        </p>
      )}
      <Notice notice={notice} />

      {subjects.error !== undefined ? (
        <p role="alert" className="notice error">
          科目を読み込めませんでした。
        </p>
      ) : !subjects.data ? (
        <p className="muted">読み込み中…</p>
      ) : subjects.data.length === 0 ? (
        <p className="muted">科目は、まだありません。</p>
      ) : (
        <ul className="cards spaced">
          {subjects.data.map((s) => (
            <SubjectRow key={`${s.id}|${s.name}|${String(s.active)}`} subject={s} onSaved={saved} />
          ))}
        </ul>
      )}
    </section>
  );
}
