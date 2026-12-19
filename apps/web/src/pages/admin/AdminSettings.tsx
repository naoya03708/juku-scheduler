import { useState, type SyntheticEvent } from "react";

import { api, type Settings } from "../../api/client";
import { Notice, type NoticeState } from "../../components";
import { useAction } from "../../useAction";
import { useLoad } from "../../useLoad";

function SettingsForm({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [hours, setHours] = useState(String(settings.cancel_deadline_hours));
  const [notice, setNotice] = useState<NoticeState>(null);
  const action = useAction();

  const save = async (event: SyntheticEvent) => {
    event.preventDefault();
    const n = Number(hours);
    if (!Number.isInteger(n) || n < 0 || n > 168) {
      action.setError("0〜168 の整数で入れてください。");
      return;
    }
    setNotice(null);
    if (await action.run(() => api.put<Settings>("/api/settings", { cancel_deadline_hours: n }))) {
      setNotice({ kind: "ok", text: `キャンセルの期限を、開始の ${n} 時間前にしました。` });
      onSaved();
    }
  };

  return (
    <form className="panel" aria-label="教室の設定" noValidate onSubmit={(e) => void save(e)}>
      <label className="inline-form">
        <span>キャンセルの期限（授業の開始の何時間前まで、生徒が自分でキャンセルできるか）</span>
        <span className="with-unit">
          <input
            type="number"
            min={0}
            max={168}
            value={hours}
            onChange={(e) => {
              setHours(e.target.value);
            }}
          />
          時間前
        </span>
      </label>
      <p className="muted small">
        0
        にすると、開始の直前までキャンセルできます。期限を過ぎた予約は、管理者が取り消せます。変えた期限は、すでにある予約にも当てはまります。
      </p>
      {action.error && (
        <p className="notice error" role="alert">
          {action.error}
        </p>
      )}
      <Notice notice={notice} />
      <button
        type="submit"
        className="primary"
        disabled={action.busy || hours === String(settings.cancel_deadline_hours)}
      >
        保存
      </button>
    </form>
  );
}

/** 管理者：教室の設定（いまは、キャンセルの期限だけ） */
export function AdminSettings() {
  const settings = useLoad("settings", () => api.get<Settings>("/api/settings"));
  return (
    <section>
      <h2>設定</h2>
      {settings.error !== undefined ? (
        <p role="alert" className="notice error">
          設定を読み込めませんでした。
        </p>
      ) : !settings.data ? (
        <p className="muted">読み込み中…</p>
      ) : (
        <SettingsForm settings={settings.data} onSaved={settings.reload} />
      )}
    </section>
  );
}
