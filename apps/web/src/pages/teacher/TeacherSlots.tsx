import { useState, type SyntheticEvent } from "react";

import {
  api,
  errorMessage,
  fetchAllPages,
  type Booking,
  type Slot,
  type Subject,
} from "../../api/client";
import { useUser } from "../../auth";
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
import { useLoad } from "../../useLoad";
import { useNow } from "../../useNow";

const DURATIONS = [30, 45, 60, 75, 90, 120, 150, 180];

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

/** 授業枠を作る（繰り返しは、同じ曜日・時刻で毎週） */
function SlotForm({
  subjects,
  now,
  onCreated,
  onClose,
}: {
  subjects: Subject[];
  now: Date;
  onCreated: (slots: Slot[]) => void;
  onClose: () => void;
}) {
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? 0);
  const [date, setDate] = useState(jstDateKey(addDays(now, 1)));
  const [time, setTime] = useState("18:00");
  const [duration, setDuration] = useState(60);
  const [capacity, setCapacity] = useState("4");
  const [repeat, setRepeat] = useState("1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    const startsAt = jstInputToApiTime(date, time);
    const cap = numberInput(capacity, 1, 30);
    const weeks = numberInput(repeat, 1, 12);
    let invalid = null;
    if (!startsAt) invalid = "日付と開始時刻を入れてください。";
    else if (parseApiTime(startsAt) <= now) invalid = "開始の日時は、いまより後にしてください。";
    else if (cap === null) invalid = "定員は 1〜30 人で入れてください。";
    else if (weeks === null) invalid = "繰り返しは 1〜12 週で入れてください。";
    if (invalid !== null || !startsAt || cap === null || weeks === null) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<Slot[]>("/api/slots", {
        subject_id: subjectId,
        starts_at: startsAt,
        duration_min: duration,
        capacity: cap,
        repeat_weeks: weeks,
      });
      onCreated(created);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (subjects.length === 0) {
    return (
      <div className="panel">
        <p>
          担当の科目がないため、授業枠を作れません。管理者に、担当科目の登録を依頼してください。
        </p>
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
      <label>
        科目
        <select
          value={subjectId}
          onChange={(e) => {
            setSubjectId(Number(e.target.value));
          }}
        >
          {subjects.map((s) => (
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
      {error && (
        <p className="notice error form-wide" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions form-wide">
        <button type="submit" className="primary" disabled={busy}>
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

/** 1 つの授業の、予約した生徒と、定員・科目の変更、中止 */
function SlotDetail({
  slot,
  subjects,
  now,
  onChanged,
}: {
  slot: Slot;
  subjects: Subject[];
  now: Date;
  onChanged: (notice: NoticeState) => void;
}) {
  const bookings = useLoad(`slot-bookings|${slot.id}`, () =>
    fetchAllPages<Booking>(`/api/slots/${slot.id}/bookings`),
  );
  const [capacity, setCapacity] = useState(String(slot.capacity));
  const [subjectId, setSubjectId] = useState(slot.subject.id);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editable = slot.status === "open" && parseApiTime(slot.starts_at) > now;
  // 担当から外れた科目の授業でも、いまの科目は選べるように残す
  const choices = subjects.some((s) => s.id === slot.subject.id)
    ? subjects
    : [{ ...slot.subject, active: false }, ...subjects];

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged({ kind: "ok", text: done });
      bookings.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const save = (event: SyntheticEvent) => {
    event.preventDefault();
    const cap = numberInput(capacity, 1, 30);
    if (cap === null) {
      setError("定員は 1〜30 人で入れてください。");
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
      {slot.status === "cancelled" ? (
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
            </li>
          ))}
        </ol>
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
            <button type="submit" disabled={busy}>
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
                disabled={busy}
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
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function SlotCard({
  slot,
  subjects,
  now,
  onChanged,
}: {
  slot: Slot;
  subjects: Subject[];
  now: Date;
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
          subjects={subjects}
          now={now}
          onChanged={onChanged}
        />
      )}
    </li>
  );
}

/** 先生：自分の授業枠（週ごと）と、予約した生徒 */
export function TeacherSlots() {
  const user = useUser();
  const now = useNow();
  const [weekStart, setWeekStart] = useState(() => startOfJstWeek(now));
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<NoticeState>(null);

  const subjects = useLoad(`teacher-subjects|${user.id}`, () =>
    api.get<Subject[]>(`/api/teachers/${user.id}/subjects`),
  );
  const week = useLoad(`teacher-slots|${weekStart.toISOString()}`, () =>
    fetchAllPages<Slot>("/api/slots", {
      from: toApiTime(weekStart),
      to: toApiTime(addDays(weekStart, 7)),
    }),
  );
  const active = (subjects.data ?? []).filter((s) => s.active);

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
        <WeekNav
          weekStart={weekStart}
          onChange={(w) => {
            setWeekStart(w);
            setNotice(null);
          }}
        />
        {!adding && (
          <button
            type="button"
            className="primary"
            disabled={!subjects.data}
            onClick={() => {
              setAdding(true);
              setNotice(null);
            }}
          >
            授業枠を追加
          </button>
        )}
      </div>

      {adding && subjects.data && (
        <SlotForm
          subjects={active}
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
                  subjects={active}
                  now={now}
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
