import { addDays, formatShortDate } from "./time";

export type NoticeState = { kind: "ok" | "error"; text: string } | null;

/** 操作の結果。成功は status、失敗は alert として読み上げる */
export function Notice({ notice }: { notice: NoticeState }) {
  if (!notice) return null;
  return (
    <p className={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      {notice.text}
    </p>
  );
}

/** 週の切り替え（月曜日から日曜日）。min より前の週には戻れない */
export function WeekNav({
  weekStart,
  min,
  onChange,
}: {
  weekStart: Date;
  min?: Date;
  onChange: (weekStart: Date) => void;
}) {
  return (
    <div className="week-nav">
      <button
        type="button"
        disabled={min !== undefined && weekStart <= min}
        onClick={() => {
          onChange(addDays(weekStart, -7));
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
          onChange(addDays(weekStart, 7));
        }}
      >
        次の週 ›
      </button>
    </div>
  );
}
