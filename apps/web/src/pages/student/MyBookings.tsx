import { useState } from "react";

import { api, errorMessage, fetchAllPages, type Booking, type Settings } from "../../api/client";
import { formatDate, formatTimeRange, hoursBetween, parseApiTime } from "../../time";
import { useLoad } from "../../useLoad";
import { useNow } from "../../useNow";

type Notice = { kind: "ok" | "error"; text: string } | null;

function StatusBadge({ booking }: { booking: Booking }) {
  if (booking.status === "booked") return <span className="badge">予約済み</span>;
  if (booking.status === "waitlisted") {
    return (
      <span className="badge wait">キャンセル待ち {booking.waitlist_position ?? ""} 番目</span>
    );
  }
  return <span className="badge off">取り消し済み</span>;
}

function BookingCard({
  booking,
  now,
  deadlineHours,
  busy,
  onCancel,
}: {
  booking: Booking;
  now: Date;
  deadlineHours: number;
  busy: boolean;
  onCancel?: (booking: Booking) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const { slot } = booking;
  const startsAt = parseApiTime(slot.starts_at);
  const cancellable = hoursBetween(now, startsAt) >= deadlineHours;
  const what = booking.status === "waitlisted" ? "キャンセル待ちをやめる" : "キャンセルする";

  let action = null;
  if (onCancel && booking.status !== "cancelled") {
    if (!cancellable) {
      action = (
        <p className="muted small">
          開始の {deadlineHours} 時間前を過ぎたため、キャンセルできません。塾に連絡してください。
        </p>
      );
    } else if (confirming) {
      action = (
        <div className="confirm">
          <button
            type="button"
            className="danger"
            disabled={busy}
            onClick={() => {
              onCancel(booking);
            }}
          >
            {what}
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirming(false);
            }}
          >
            戻る
          </button>
        </div>
      );
    } else {
      action = (
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
          }}
        >
          キャンセル
        </button>
      );
    }
  }

  return (
    <li className="card">
      <div className="card-main">
        <span className="time">
          {formatDate(startsAt)} {formatTimeRange(slot.starts_at, slot.ends_at)}
        </span>
        <strong>{slot.subject}</strong>
        <span className="muted">{slot.teacher.name} 先生</span>
        <StatusBadge booking={booking} />
      </div>
      {action && <div className="card-action">{action}</div>}
    </li>
  );
}

/** 生徒：自分の予約（これからの予約と、過去の予約） */
export function MyBookings() {
  const [showCancelled, setShowCancelled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const settings = useLoad("settings", () => api.get<Settings>("/api/settings"));
  const bookings = useLoad(`bookings|${String(showCancelled)}`, () =>
    fetchAllPages<Booking>("/api/bookings", { include_cancelled: showCancelled }),
  );
  const deadlineHours = settings.data?.cancel_deadline_hours ?? 24;

  const cancel = async (booking: Booking) => {
    setBusy(true);
    setNotice(null);
    try {
      await api.delete<Booking>(`/api/bookings/${booking.id}`);
      setNotice({
        kind: "ok",
        text: `${booking.slot.subject}（${formatDate(parseApiTime(booking.slot.starts_at))}）を${
          booking.status === "waitlisted" ? "キャンセル待ちから外しました" : "キャンセルしました"
        }。`,
      });
    } catch (error) {
      setNotice({ kind: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
      bookings.reload();
    }
  };

  const now = useNow();
  const byStart = (a: Booking, b: Booking) => a.slot.starts_at.localeCompare(b.slot.starts_at);
  const all = bookings.data ?? [];
  const upcoming = all.filter((b) => parseApiTime(b.slot.starts_at) > now).sort(byStart);
  const past = all
    .filter((b) => parseApiTime(b.slot.starts_at) <= now)
    .sort((a, b) => byStart(b, a));

  return (
    <section>
      <h2>自分の予約</h2>
      <p className="muted small">キャンセルは、授業の開始の {deadlineHours} 時間前までです。</p>
      <label className="check">
        <input
          type="checkbox"
          checked={showCancelled}
          onChange={(e) => {
            setShowCancelled(e.target.checked);
          }}
        />
        取り消した予約も表示する
      </label>

      {notice && (
        <p className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      )}

      {bookings.error !== undefined ? (
        <p role="alert" className="notice error">
          {errorMessage(bookings.error)}
        </p>
      ) : !bookings.data ? (
        <p className="muted">読み込み中…</p>
      ) : (
        <>
          <h3>これからの授業</h3>
          {upcoming.length === 0 ? (
            <p className="muted">予約している授業はありません。</p>
          ) : (
            <ul className="cards">
              {upcoming.map((b) => (
                <BookingCard
                  key={b.id}
                  booking={b}
                  now={now}
                  deadlineHours={deadlineHours}
                  busy={busy}
                  onCancel={(x) => void cancel(x)}
                />
              ))}
            </ul>
          )}
          {past.length > 0 && (
            <details className="past">
              <summary>過去の授業（{past.length} 件）</summary>
              <ul className="cards">
                {past.map((b) => (
                  <BookingCard
                    key={b.id}
                    booking={b}
                    now={now}
                    deadlineHours={deadlineHours}
                    busy={busy}
                  />
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
