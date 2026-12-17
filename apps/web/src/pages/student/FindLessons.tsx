import { useState } from "react";
import { Link } from "react-router-dom";

import {
  api,
  errorMessage,
  fetchAllPages,
  type Booking,
  type Settings,
  type Slot,
  type Subject,
} from "../../api/client";
import {
  addDays,
  formatDate,
  formatShortDate,
  formatTimeRange,
  hoursBetween,
  jstDateKey,
  parseApiTime,
  startOfJstWeek,
  toApiTime,
} from "../../time";
import { useLoad } from "../../useLoad";
import { useNow } from "../../useNow";

interface WeekData {
  slots: Slot[];
  /** 枠の ID → 自分の有効な予約（取り消したものは含めない） */
  mine: Map<number, Booking>;
}

type Notice = { kind: "ok" | "error"; text: string } | null;

function groupByDay(slots: Slot[]): [string, Slot[]][] {
  const days = new Map<string, Slot[]>();
  for (const slot of slots) {
    const key = jstDateKey(parseApiTime(slot.starts_at));
    days.set(key, [...(days.get(key) ?? []), slot]);
  }
  return [...days.entries()];
}

function SeatInfo({ slot }: { slot: Slot }) {
  const left = slot.capacity - slot.booked_count;
  if (left > 0 && slot.waitlist_count === 0) {
    return (
      <span className="seats">
        空き {left} / 定員 {slot.capacity}
      </span>
    );
  }
  return (
    <span className="seats full">
      満席{slot.waitlist_count > 0 ? `（キャンセル待ち ${slot.waitlist_count} 人）` : ""}
    </span>
  );
}

function SlotCard({
  slot,
  booking,
  now,
  deadlineHours,
  busy,
  onBook,
}: {
  slot: Slot;
  booking: Booking | undefined;
  now: Date;
  deadlineHours: number;
  busy: boolean;
  onBook: (slot: Slot) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const full = slot.booked_count >= slot.capacity || slot.waitlist_count > 0;
  const startsAt = parseApiTime(slot.starts_at);
  const started = startsAt <= now;
  // 期限を過ぎてから予約すると、生徒は自分で取り消せない。先に知らせる
  const pastDeadline = hoursBetween(now, startsAt) < deadlineHours;
  const label = full ? "キャンセル待ちに登録" : "予約する";

  let action;
  if (booking) {
    action = (
      <Link className={booking.status === "booked" ? "badge" : "badge wait"} to="/bookings">
        {booking.status === "booked"
          ? "予約済み"
          : `キャンセル待ち ${booking.waitlist_position ?? ""} 番目`}
      </Link>
    );
  } else if (started) {
    action = <span className="muted">受付終了</span>;
  } else if (confirming) {
    action = (
      <div className="confirm">
        <p>
          開始の {deadlineHours} 時間前を過ぎているため、予約したあとは自分でキャンセルできません。
        </p>
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => {
            onBook(slot);
          }}
        >
          {label}
        </button>
        <button
          type="button"
          onClick={() => {
            setConfirming(false);
          }}
        >
          やめる
        </button>
      </div>
    );
  } else {
    action = (
      <button
        type="button"
        className={full ? undefined : "primary"}
        disabled={busy}
        onClick={() => {
          if (pastDeadline) setConfirming(true);
          else onBook(slot);
        }}
      >
        {label}
      </button>
    );
  }

  return (
    <li className="card">
      <div className="card-main">
        <span className="time">{formatTimeRange(slot.starts_at, slot.ends_at)}</span>
        <strong>{slot.subject.name}</strong>
        <span className="muted">{slot.teacher.name} 先生</span>
        <SeatInfo slot={slot} />
      </div>
      <div className="card-action">{action}</div>
    </li>
  );
}

/** 生徒：授業を探して予約する（1 週間ずつ） */
export function FindLessons() {
  const now = useNow();
  const thisWeek = startOfJstWeek(now);
  const [weekStart, setWeekStart] = useState(thisWeek);
  const [subjectId, setSubjectId] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const subjects = useLoad("subjects", () => api.get<Subject[]>("/api/subjects"));
  const settings = useLoad("settings", () => api.get<Settings>("/api/settings"));
  const week = useLoad(`${weekStart.toISOString()}|${subjectId}`, async (): Promise<WeekData> => {
    const now = new Date();
    const from = weekStart > now ? weekStart : now;
    const [slots, bookings] = await Promise.all([
      fetchAllPages<Slot>("/api/slots", {
        from: toApiTime(from),
        to: toApiTime(addDays(weekStart, 7)),
        subject_id: subjectId,
      }),
      fetchAllPages<Booking>("/api/bookings"),
    ]);
    return { slots, mine: new Map(bookings.map((b) => [b.slot.id, b])) };
  });

  const deadlineHours = settings.data?.cancel_deadline_hours ?? 24;

  const book = async (slot: Slot) => {
    setBusy(true);
    setNotice(null);
    try {
      const booking = await api.post<Booking>("/api/bookings", { slot_id: slot.id });
      const when = `${formatShortDate(parseApiTime(slot.starts_at))} ${formatTimeRange(slot.starts_at, slot.ends_at)}`;
      setNotice({
        kind: "ok",
        text:
          booking.status === "booked"
            ? `予約しました：${when} ${slot.subject.name}`
            : `キャンセル待ちに登録しました（${booking.waitlist_position ?? ""} 番目）：${when} ${slot.subject.name}`,
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
      week.reload();
    }
  };

  const changeWeek = (days: number) => {
    setWeekStart(addDays(weekStart, days));
    setNotice(null);
  };

  return (
    <section>
      <h2>授業を探す</h2>
      <div className="toolbar">
        <div className="week-nav">
          <button
            type="button"
            disabled={weekStart <= thisWeek}
            onClick={() => {
              changeWeek(-7);
            }}
          >
            ‹ 前の週
          </button>
          <span className="week-label">
            {formatShortDate(weekStart)}〜{formatShortDate(addDays(weekStart, 6))}
          </span>
          <button
            type="button"
            onClick={() => {
              changeWeek(7);
            }}
          >
            次の週 ›
          </button>
        </div>
        <label className="field">
          科目
          <select
            value={subjectId}
            onChange={(e) => {
              setSubjectId(Number(e.target.value));
            }}
          >
            <option value={0}>すべて</option>
            {subjects.data
              ?.filter((s) => s.active)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
      </div>

      {notice && (
        <p className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      )}

      {week.error !== undefined ? (
        <p role="alert" className="notice error">
          {errorMessage(week.error)}
        </p>
      ) : !week.data ? (
        <p className="muted">読み込み中…</p>
      ) : week.data.slots.length === 0 ? (
        <p className="muted">この週に予約できる授業はありません。</p>
      ) : (
        groupByDay(week.data.slots).map(([day, slots]) => (
          <section key={day} className="day">
            <h3>{formatDate(parseApiTime(slots[0]?.starts_at ?? ""))}</h3>
            <ul className="cards">
              {slots.map((slot) => (
                <SlotCard
                  key={slot.id}
                  slot={slot}
                  booking={week.data?.mine.get(slot.id)}
                  now={now}
                  deadlineHours={deadlineHours}
                  busy={busy}
                  onBook={(s) => void book(s)}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </section>
  );
}
