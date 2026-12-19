import { useState, type ReactNode, type SyntheticEvent } from "react";

import {
  api,
  errorMessage,
  fetchAllPages,
  type Booking,
  type Slot,
  type Subject,
} from "../../api/client";
import { Notice, type NoticeState, WeekNav } from "../../components";
import {
  addDays,
  formatDate,
  formatShortDate,
  formatTimeRange,
  jstDateKey,
  jstInputToApiTime,
  parseApiTime,
  startOfJstWeek,
  toApiTime,
} from "../../time";
import { useAction } from "../../useAction";
import { useLoad } from "../../useLoad";
import { useNow } from "../../useNow";

const DURATIONS = [30, 45, 60, 75, 90, 120, 150, 180];

export interface Person {
  id: number;
  name: string;
}

/** 管理者だけの操作（代理の予約と、予約の取り消し）に使う */
export interface AdminOptions {
  students: Person[];
}

function groupByDay(slots: Slot[]): [string, Slot[]][] {
  const days = new Map<string, Slot[]>();
  for (const slot of slots) {
    const key = jstDateKey(parseApiTime(slot.starts_at));
    days.set(key, [...(days.get(key) ?? []), slot]);
  }
  return [...days.entries()];
}

function numberInput(value: string, min: number, max: number): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** 先生の担当科目のうち、授業枠に使える（休止中でない）もの */
function useTeacherSubjects(teacherId: number) {
  return useLoad(`teacher-subjects|${teacherId}`, async () =>
    teacherId
      ? (await api.get<Subject[]>(`/api/teachers/${teacherId}/subjects`)).filter((s) => s.active)
      : [],
  );
}

/** 授業枠を作る（繰り返しは、同じ曜日・時刻で毎週） */
function SlotForm({
  teachers,
  initialTeacherId,
  now,
  onCreated,
  onClose,
}: {
  teachers: Person[];
  initialTeacherId: number;
  now: Date;
  onCreated: (slots: Slot[]) => void;
  onClose: () => void;
}) {
  const [teacherId, setTeacherId] = useState(initialTeacherId);
  const subjects = useTeacherSubjects(teacherId);
  const [picked, setPicked] = useState(0);
  const [date, setDate] = useState(jstDateKey(addDays(now, 1)));
  const [time, setTime] = useState("18:00");
  const [duration, setDuration] = useState(60);
  const [capacity, setCapacity] = useState("4");
  const [repeat, setRepeat] = useState("1");
  const action = useAction();
  const choices = subjects.data ?? [];
  const subjectId = choices.some((s) => s.id === picked) ? picked : (choices[0]?.id ?? 0);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const startsAt = jstInputToApiTime(date, time);
    const cap = numberInput(capacity, 1, 30);
    const weeks = numberInput(repeat, 1, 12);
    let invalid = null;
    if (!subjectId) invalid = "科目を選んでください。";
    else if (!startsAt) invalid = "日付と開始時刻を入れてください。";
    else if (parseApiTime(startsAt) <= now) invalid = "開始の日時は、いまより後にしてください。";
    else if (cap === null) invalid = "定員は 1〜30 人で入れてください。";
    else if (weeks === null) invalid = "繰り返しは 1〜12 週で入れてください。";
    if (invalid !== null || !startsAt || cap === null || weeks === null) {
      action.setError(invalid);
      return;
    }
    let created: Slot[] = [];
    const ok = await action.run(async () => {
      created = await api.post<Slot[]>("/api/slots", {
        teacher_id: teacherId,
        subject_id: subjectId,
        starts_at: startsAt,
        duration_min: duration,
        capacity: cap,
        repeat_weeks: weeks,
      });
    });
    if (ok) onCreated(created);
  };

  if (teachers.length === 0) {
    return (
      <div className="panel">
        <p>先生が登録されていないため、授業枠を作れません。</p>
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      </div>
    );
  }

  return (
    <form
      className="panel form"
      noValidate
      onSubmit={(e) => void submit(e)}
      aria-label="授業枠を追加"
    >
      {teachers.length > 1 && (
        <label>
          先生
          <select
            value={teacherId}
            onChange={(e) => {
              setTeacherId(Number(e.target.value));
            }}
          >
            {teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        科目
        <select
          value={subjectId}
          disabled={choices.length === 0}
          onChange={(e) => {
            setPicked(Number(e.target.value));
          }}
        >
          {choices.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        日付
        <input
          type="date"
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
          }}
        />
      </label>
      <label>
        開始時刻
        <input
          type="time"
          step={300}
          value={time}
          onChange={(e) => {
            setTime(e.target.value);
          }}
        />
      </label>
      <label>
        長さ
        <select
          value={duration}
          onChange={(e) => {
            setDuration(Number(e.target.value));
          }}
        >
          {DURATIONS.map((m) => (
            <option key={m} value={m}>
              {m} 分
            </option>
          ))}
        </select>
      </label>
      <label>
        定員（人）
        <input
          type="number"
          min={1}
          max={30}
          value={capacity}
          onChange={(e) => {
            setCapacity(e.target.value);
          }}
        />
      </label>
      <label>
        繰り返し（週）
        <input
          type="number"
          min={1}
          max={12}
          value={repeat}
          onChange={(e) => {
            setRepeat(e.target.value);
          }}
        />
      </label>
      {subjects.data && choices.length === 0 && (
        <p className="muted small form-wide">
          {teachers.length > 1
            ? "この先生には、担当の科目がありません。ユーザーの画面で、担当科目を登録してください。"
            : "担当の科目がないため、授業枠を作れません。管理者に、担当科目の登録を依頼してください。"}
        </p>
      )}
      {action.error && (
        <p className="notice error form-wide" role="alert">
          {action.error}
        </p>
      )}
      <div className="form-actions form-wide">
        <button type="submit" className="primary" disabled={action.busy || choices.length === 0}>
          作る
        </button>
        <button type="button" onClick={onClose}>
          やめる
        </button>
      </div>
    </form>
  );
}

function bookingLabel(b: Booking): string {
  return b.status === "booked" ? "予約" : `キャンセル待ち ${b.waitlist_position ?? ""} 番目`;
}

const PROXY_ERRORS = {
  time_conflict: "この生徒は、同じ時間に別の予約があります。",
  already_booked: "この生徒は、すでにこの授業を予約しています。",
};

/** 管理者：生徒の代わりに予約する */
function ProxyBooking({
  slot,
  students,
  booked,
  onBooked,
}: {
  slot: Slot;
  students: Person[];
  booked: Set<number>;
  onBooked: (notice: NoticeState) => void;
}) {
  const [studentId, setStudentId] = useState(0);
  const action = useAction(PROXY_ERRORS);
  const choices = students.filter((s) => !booked.has(s.id));

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const student = choices.find((s) => s.id === studentId);
    if (!student) {
      action.setError("生徒を選んでください。");
      return;
    }
    let result: Booking | undefined;
    const ok = await action.run(async () => {
      result = await api.post<Booking>("/api/bookings", {
        slot_id: slot.id,
        student_id: student.id,
      });
    });
    if (ok && result) {
      setStudentId(0);
      onBooked({
        kind: "ok",
        text:
          result.status === "booked"
            ? `${student.name} さんを予約しました。`
            : `${student.name} さんをキャンセル待ちに登録しました（${result.waitlist_position ?? ""} 番目）。`,
      });
    }
  };

  return (
    <>
      <form
        className="inline-form"
        noValidate
        aria-label="代理の予約"
        onSubmit={(e) => void submit(e)}
      >
        <label>
          生徒の代わりに予約
          <select
            value={studentId}
            onChange={(e) => {
              setStudentId(Number(e.target.value));
            }}
          >
            <option value={0}>生徒を選ぶ</option>
            {choices.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={action.busy}>
          予約する
        </button>
      </form>
      {action.error && (
        <p className="notice error" role="alert">
          {action.error}
        </p>
      )}
    </>
  );
}

/** 1 つの授業の、予約した生徒と、定員・科目の変更、中止。管理者は、予約の取り消しと代理の予約も */
function SlotDetail({
  slot,
  now,
  admin,
  onChanged,
}: {
  slot: Slot;
  now: Date;
  admin?: AdminOptions;
  onChanged: (notice: NoticeState) => void;
}) {
  const bookings = useLoad(`slot-bookings|${slot.id}`, () =>
    fetchAllPages<Booking>(`/api/slots/${slot.id}/bookings`),
  );
  const subjects = useTeacherSubjects(slot.teacher.id);
  const [capacity, setCapacity] = useState(String(slot.capacity));
  const [subjectId, setSubjectId] = useState(slot.subject.id);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmBooking, setConfirmBooking] = useState<number | null>(null);
  const action = useAction();
  const cancelled = slot.status === "cancelled";
  const editable = !cancelled && parseApiTime(slot.starts_at) > now;
  // 担当から外れた科目の授業でも、いまの科目は選べるように残す
  const active = subjects.data ?? [];
  const choices = active.some((s) => s.id === slot.subject.id)
    ? active
    : [{ ...slot.subject, active: false }, ...active];

  const changed = (notice: NoticeState) => {
    onChanged(notice);
    bookings.reload();
  };

  const run = async (task: () => Promise<unknown>, done: string) => {
    if (await action.run(task)) changed({ kind: "ok", text: done });
  };

  const save = (event: SyntheticEvent) => {
    event.preventDefault();
    const cap = numberInput(capacity, 1, 30);
    if (cap === null) {
      action.setError("定員は 1〜30 人で入れてください。");
      return;
    }
    void run(
      () => api.patch<Slot>(`/api/slots/${slot.id}`, { capacity: cap, subject_id: subjectId }),
      "授業枠を変更しました。",
    );
  };

  const people = slot.booked_count + slot.waitlist_count;

  return (
    <div className="detail">
      <h4>予約した生徒</h4>
      {cancelled ? (
        <p className="muted small">この授業は中止しました。予約は、すべて取り消されています。</p>
      ) : bookings.error !== undefined ? (
        <p className="notice error" role="alert">
          {errorMessage(bookings.error)}
        </p>
      ) : !bookings.data ? (
        <p className="muted">読み込み中…</p>
      ) : bookings.data.length === 0 ? (
        <p className="muted">まだ予約はありません。</p>
      ) : (
        <ol className="students">
          {bookings.data.map((b) => (
            <li key={b.id}>
              <span>{b.student.name}</span>
              <span className={b.status === "booked" ? "badge" : "badge wait"}>
                {bookingLabel(b)}
              </span>
              {admin &&
                (confirmBooking === b.id ? (
                  <span className="confirm start">
                    <button
                      type="button"
                      className="danger"
                      disabled={action.busy}
                      onClick={() => {
                        setConfirmBooking(null);
                        void run(
                          () => api.delete<Booking>(`/api/bookings/${b.id}`),
                          `${b.student.name} さんの予約を取り消しました。`,
                        );
                      }}
                    >
                      取り消す
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmBooking(null);
                      }}
                    >
                      戻る
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="small-button"
                    aria-label={`${b.student.name} さんの予約を取り消す`}
                    onClick={() => {
                      setConfirmBooking(b.id);
                    }}
                  >
                    取り消し…
                  </button>
                ))}
            </li>
          ))}
        </ol>
      )}

      {admin && editable && bookings.data && (
        <ProxyBooking
          slot={slot}
          students={admin.students}
          booked={new Set(bookings.data.map((b) => b.student.id))}
          onBooked={changed}
        />
      )}

      {editable && (
        <>
          <form className="inline-form" noValidate onSubmit={save} aria-label="授業枠を変更">
            <label>
              科目
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(Number(e.target.value));
                }}
              >
                {choices.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              定員
              <input
                type="number"
                min={1}
                max={30}
                value={capacity}
                onChange={(e) => {
                  setCapacity(e.target.value);
                }}
              />
            </label>
            <button type="submit" disabled={action.busy}>
              変更を保存
            </button>
          </form>

          {confirmCancel ? (
            <div className="confirm start">
              <p>
                {people > 0
                  ? `この授業を中止すると、予約とキャンセル待ちの ${people} 人分も取り消されます。`
                  : "この授業を中止します。"}
                元には戻せません。
              </p>
              <button
                type="button"
                className="danger"
                disabled={action.busy}
                onClick={() =>
                  void run(() => api.delete<Slot>(`/api/slots/${slot.id}`), "授業を中止しました。")
                }
              >
                中止する
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmCancel(false);
                }}
              >
                戻る
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="danger"
              onClick={() => {
                setConfirmCancel(true);
              }}
            >
              この授業を中止する
            </button>
          )}
        </>
      )}
      {action.error && (
        <p className="notice error" role="alert">
          {action.error}
        </p>
      )}
    </div>
  );
}

function SlotCard({
  slot,
  now,
  showTeacher,
  admin,
  onChanged,
}: {
  slot: Slot;
  now: Date;
  showTeacher: boolean;
  admin?: AdminOptions;
  onChanged: (notice: NoticeState) => void;
}) {
  const [open, setOpen] = useState(false);
  const cancelled = slot.status === "cancelled";
  const editable = !cancelled && parseApiTime(slot.starts_at) > now;
  return (
    <li className={cancelled ? "card off" : "card"}>
      <div className="card-main">
        <span className="time">{formatTimeRange(slot.starts_at, slot.ends_at)}</span>
        <strong>{slot.subject.name}</strong>
        {showTeacher && <span className="muted">{slot.teacher.name} 先生</span>}
        {cancelled ? (
          <span className="badge off">中止</span>
        ) : (
          <span className="seats">
            予約 {slot.booked_count} / 定員 {slot.capacity}
            {slot.waitlist_count > 0 && `（キャンセル待ち ${slot.waitlist_count} 人）`}
          </span>
        )}
      </div>
      <div className="card-action">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {open ? "閉じる" : editable ? "生徒・変更" : "生徒を見る"}
        </button>
      </div>
      {open && (
        <SlotDetail
          key={`${slot.id}|${slot.capacity}|${slot.subject.id}|${slot.status}`}
          slot={slot}
          now={now}
          admin={admin}
          onChanged={onChanged}
        />
      )}
    </li>
  );
}

/**
 * 授業枠の一覧（週ごと）と、追加・変更・中止。先生の画面と管理者の画面で使う。
 * teacherFilter が 0 なら全員の枠（管理者だけ。先生は、api が自分の枠だけを返す）
 */
export function SlotBoard({
  teachers,
  teacherFilter,
  admin,
  filters,
}: {
  /** 枠を作れる先生。先生の画面では自分だけ */
  teachers: Person[];
  teacherFilter: number;
  admin?: AdminOptions;
  /** 週の切り替えの横に置く、絞り込みの欄 */
  filters?: ReactNode;
}) {
  const now = useNow();
  const [weekStart, setWeekStart] = useState(() => startOfJstWeek(now));
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);

  const week = useLoad(`slots|${String(teacherFilter)}|${weekStart.toISOString()}`, () =>
    fetchAllPages<Slot>("/api/slots", {
      teacher_id: teacherFilter,
      from: toApiTime(weekStart),
      to: toApiTime(addDays(weekStart, 7)),
    }),
  );

  const created = (slots: Slot[]) => {
    setAdding(false);
    if (slots.length === 0) return;
    const start = parseApiTime(slots[0].starts_at);
    setNotice({
      kind: "ok",
      text:
        slots.length > 1
          ? `${formatShortDate(start)} から毎週 ${slots.length} 回分の授業枠を作りました。`
          : `${formatShortDate(start)} の授業枠を作りました。`,
    });
    const target = startOfJstWeek(start);
    if (target.getTime() === weekStart.getTime()) week.reload();
    else setWeekStart(target);
  };

  return (
    <section>
      <h2>授業枠</h2>
      <div className="toolbar">
        <div className="filters">
          <WeekNav
            weekStart={weekStart}
            onChange={(w) => {
              setWeekStart(w);
              setNotice(null);
            }}
          />
          {filters}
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
            授業枠を追加
          </button>
        )}
      </div>

      {adding && (
        <SlotForm
          teachers={teachers}
          initialTeacherId={teacherFilter || (teachers[0]?.id ?? 0)}
          now={now}
          onCreated={created}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}

      <Notice notice={notice} />

      {week.error !== undefined ? (
        <p role="alert" className="notice error">
          {errorMessage(week.error)}
        </p>
      ) : !week.data ? (
        <p className="muted">読み込み中…</p>
      ) : week.data.length === 0 ? (
        <p className="muted">この週の授業枠はありません。</p>
      ) : (
        groupByDay(week.data).map(([day, slots]) => (
          <section key={day} className="day">
            <h3>{formatDate(parseApiTime(slots[0]?.starts_at ?? ""))}</h3>
            <ul className="cards">
              {slots.map((slot) => (
                <SlotCard
                  key={slot.id}
                  slot={slot}
                  now={now}
                  showTeacher={teacherFilter === 0}
                  admin={admin}
                  onChanged={(n) => {
                    setNotice(n);
                    week.reload();
                  }}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}
