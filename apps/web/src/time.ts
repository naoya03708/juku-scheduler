// 時刻は api と UTC の固定長文字列（"2026-12-18T09:00:00Z"）でやり取りし、表示は日本時間（UTC+9）にする。
// 日本には夏時間がないので、9 時間ずらすだけでよい（ブラウザのタイムゾーンには頼らない）

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** api に渡す形（UTC、分単位で切り捨て） */
export function toApiTime(date: Date): string {
  return `${date.toISOString().slice(0, 16)}:00Z`;
}

export function parseApiTime(value: string): Date {
  return new Date(value);
}

/** 日本時間の暦の値を、getUTC* で読める Date にする */
function jst(date: Date): Date {
  return new Date(date.getTime() + JST_OFFSET_MS);
}

/** 日本時間の日付（"2026-12-18"）。日ごとにまとめるときの鍵 */
export function jstDateKey(date: Date): string {
  return jst(date).toISOString().slice(0, 10);
}

/** "12月18日（金）" */
export function formatDate(date: Date): string {
  const d = jst(date);
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${WEEKDAYS[d.getUTCDay()] ?? ""}）`;
}

/** "12/18" */
export function formatShortDate(date: Date): string {
  const d = jst(date);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

/** "18:00" */
export function formatTime(date: Date): string {
  return jst(date).toISOString().slice(11, 16);
}

/** "18:00〜19:30" */
export function formatTimeRange(startsAt: string, endsAt: string): string {
  return `${formatTime(parseApiTime(startsAt))}〜${formatTime(parseApiTime(endsAt))}`;
}

/** その日を含む週の、月曜日の 0 時（日本時間） */
export function startOfJstWeek(date: Date): Date {
  const d = jst(date);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return new Date(midnight - sinceMonday * DAY_MS - JST_OFFSET_MS);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

export function hoursBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / (60 * 60 * 1000);
}

/** 入力欄の日本時間の日付（"2026-12-18"）と時刻（"18:00"）を、api の形にする。形が違えば null */
export function jstInputToApiTime(date: string, time: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const utc = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  return toApiTime(new Date(utc - JST_OFFSET_MS));
}
