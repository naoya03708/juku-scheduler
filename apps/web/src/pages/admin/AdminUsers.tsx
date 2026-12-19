import { useState, type SyntheticEvent } from "react";

import { api, fetchAllPages, type Role, type Subject, type User } from "../../api/client";
import { useUser } from "../../auth";
import { Notice, type NoticeState } from "../../components";
import { ROLE_LABEL } from "../../roles";
import { useAction } from "../../useAction";
import { useLoad } from "../../useLoad";

const ROLES: Role[] = ["student", "teacher", "admin"];
const EMAIL_IN_USE = { already_exists: "このメールアドレスは、すでに登録されています。" };

function RoleSelect({
  value,
  disabled,
  onChange,
}: {
  value: Role;
  disabled?: boolean;
  onChange: (role: Role) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => {
        onChange(e.target.value as Role);
      }}
    >
      {ROLES.map((r) => (
        <option key={r} value={r}>
          {ROLE_LABEL[r]}
        </option>
      ))}
    </select>
  );
}

/** 利用者を登録する。ログインは Cloudflare Access なので、メールは Access の許可リストにも要る */
function UserForm({
  onCreated,
  onClose,
}: {
  onCreated: (user: User) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("student");
  const action = useAction(EMAIL_IN_USE);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (!name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      action.setError("名前と、正しい形のメールアドレスを入れてください。");
      return;
    }
    let created: User | undefined;
    const ok = await action.run(async () => {
      created = await api.post<User>("/api/users", {
        name: name.trim(),
        email: email.trim(),
        role,
      });
    });
    if (ok && created) onCreated(created);
  };

  return (
    <form
      className="panel form"
      aria-label="ユーザーを登録"
      noValidate
      onSubmit={(e) => void submit(e)}
    >
      <label>
        名前
        <input
          value={name}
          maxLength={100}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </label>
      <label>
        メールアドレス
        <input
          type="email"
          value={email}
          maxLength={254}
          onChange={(e) => {
            setEmail(e.target.value);
          }}
        />
      </label>
      <label>
        役割
        <RoleSelect value={role} onChange={setRole} />
      </label>
      <p className="muted small form-wide">
        ログインには、このメールアドレスが Cloudflare Access
        の許可リストにも入っている必要があります。
      </p>
      {action.error && (
        <p className="notice error form-wide" role="alert">
          {action.error}
        </p>
      )}
      <div className="form-actions form-wide">
        <button type="submit" className="primary" disabled={action.busy}>
          登録する
        </button>
        <button type="button" onClick={onClose}>
          やめる
        </button>
      </div>
    </form>
  );
}

/** 先生の担当科目。休止中の科目は割り当てられない（api が拒む）ので、選べない */
function TeacherSubjectsEditor({
  teacher,
  subjects,
  onSaved,
}: {
  teacher: User;
  subjects: Subject[];
  onSaved: (notice: NoticeState) => void;
}) {
  const assigned = useLoad(`teacher-subjects|${teacher.id}`, () =>
    api.get<Subject[]>(`/api/teachers/${teacher.id}/subjects`),
  );
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const action = useAction();
  const current = picked ?? new Set(assigned.data?.filter((s) => s.active).map((s) => s.id));
  const inactiveAssigned = assigned.data?.filter((s) => !s.active) ?? [];
  const active = subjects.filter((s) => s.active);

  const save = async () => {
    const ok = await action.run(() =>
      api.put<Subject[]>(`/api/teachers/${teacher.id}/subjects`, { subject_ids: [...current] }),
    );
    if (ok) {
      setPicked(null);
      assigned.reload();
      onSaved({ kind: "ok", text: `${teacher.name} さんの担当科目を保存しました。` });
    }
  };

  if (!assigned.data) return <p className="muted">読み込み中…</p>;
  return (
    <fieldset className="subjects-editor">
      <legend>担当科目</legend>
      {active.length === 0 && <p className="muted small">使える科目がありません。</p>}
      <div className="checks">
        {active.map((s) => (
          <label key={s.id} className="check">
            <input
              type="checkbox"
              checked={current.has(s.id)}
              onChange={(e) => {
                const next = new Set(current);
                if (e.target.checked) next.add(s.id);
                else next.delete(s.id);
                setPicked(next);
              }}
            />
            {s.name}
          </label>
        ))}
      </div>
      {inactiveAssigned.length > 0 && (
        <p className="muted small">
          休止中の科目（{inactiveAssigned.map((s) => s.name).join("、")}
          ）は、保存すると担当から外れます。
        </p>
      )}
      {action.error && (
        <p className="notice error" role="alert">
          {action.error}
        </p>
      )}
      <button type="button" disabled={action.busy || picked === null} onClick={() => void save()}>
        担当科目を保存
      </button>
    </fieldset>
  );
}

function UserEditor({
  user,
  isMe,
  subjects,
  onSaved,
}: {
  user: User;
  isMe: boolean;
  subjects: Subject[];
  onSaved: (notice: NoticeState) => void;
}) {
  const [name, setName] = useState(user.name);
  const [role, setRole] = useState<Role>(user.role);
  const [active, setActive] = useState(user.active);
  const action = useAction();
  const changed = name.trim() !== user.name || role !== user.role || active !== user.active;

  const save = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      action.setError("名前を入れてください。");
      return;
    }
    const ok = await action.run(() =>
      api.patch<User>(`/api/users/${user.id}`, { name: name.trim(), role, active }),
    );
    if (ok) onSaved({ kind: "ok", text: `${name.trim()} さんの情報を保存しました。` });
  };

  return (
    <div className="detail">
      <form className="inline-form" aria-label="ユーザーを変更" onSubmit={(e) => void save(e)}>
        <label>
          名前
          <input
            value={name}
            maxLength={100}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>
        <label>
          役割
          <RoleSelect value={role} disabled={isMe} onChange={setRole} />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={active}
            disabled={isMe}
            onChange={(e) => {
              setActive(e.target.checked);
            }}
          />
          有効（ログインできる）
        </label>
        <button type="submit" disabled={action.busy || !changed}>
          保存
        </button>
      </form>
      {isMe && <p className="muted small">自分の役割と有効・無効は、ここでは変えられません。</p>}
      {role !== user.role && user.role === "teacher" && (
        <p className="muted small">
          先生でなくなっても、作った授業枠は残ります。要らない枠は、先に中止してください。
        </p>
      )}
      {action.error && (
        <p className="notice error" role="alert">
          {action.error}
        </p>
      )}
      {user.role === "teacher" && (
        <TeacherSubjectsEditor teacher={user} subjects={subjects} onSaved={onSaved} />
      )}
    </div>
  );
}

/** 管理者：利用者の登録と変更、先生の担当科目 */
export function AdminUsers() {
  const me = useUser();
  const [filter, setFilter] = useState<Role | "all">("all");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [notice, setNotice] = useState<NoticeState>(null);

  const users = useLoad("users", () => fetchAllPages<User>("/api/users"));
  const subjects = useLoad("subjects", () => api.get<Subject[]>("/api/subjects"));

  const q = query.trim().toLowerCase();
  const shown = (users.data ?? []).filter(
    (u) =>
      (filter === "all" || u.role === filter) &&
      (!q || u.name.toLowerCase().includes(q) || u.email.includes(q)),
  );

  const saved = (n: NoticeState) => {
    setNotice(n);
    users.reload();
  };

  return (
    <section>
      <h2>ユーザー</h2>
      <div className="toolbar">
        <div className="filters">
          <label className="field">
            役割
            <select
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as Role | "all");
              }}
            >
              <option value="all">すべて</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <input
            type="search"
            placeholder="名前・メールで探す"
            aria-label="名前・メールで探す"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        </div>
        {!adding && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              setAdding(true);
              setNotice(null);
            }}
          >
            ユーザーを登録
          </button>
        )}
      </div>

      {adding && (
        <UserForm
          onCreated={(u) => {
            setAdding(false);
            setOpenId(u.id);
            saved({
              kind: "ok",
              text: `${u.name} さんを${ROLE_LABEL[u.role]}として登録しました。`,
            });
          }}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}

      <Notice notice={notice} />

      {users.error !== undefined ? (
        <p role="alert" className="notice error">
          ユーザーを読み込めませんでした。
        </p>
      ) : !users.data ? (
        <p className="muted">読み込み中…</p>
      ) : shown.length === 0 ? (
        <p className="muted">当てはまるユーザーはいません。</p>
      ) : (
        <ul className="cards">
          {shown.map((u) => {
            const open = openId === u.id;
            return (
              <li key={u.id} className={u.active ? "card" : "card off"}>
                <div className="card-main">
                  <strong>{u.name}</strong>
                  <span className="muted small">{u.email}</span>
                  <span className="badge">{ROLE_LABEL[u.role]}</span>
                  {!u.active && <span className="badge off">無効</span>}
                  {u.id === me.id && <span className="muted small">（自分）</span>}
                </div>
                <div className="card-action">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => {
                      setOpenId(open ? null : u.id);
                    }}
                  >
                    {open ? "閉じる" : "変更"}
                  </button>
                </div>
                {open && (
                  <UserEditor
                    key={`${u.id}|${u.name}|${u.role}|${String(u.active)}`}
                    user={u}
                    isMe={u.id === me.id}
                    subjects={subjects.data ?? []}
                    onSaved={saved}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
