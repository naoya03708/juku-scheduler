import { useState, type SyntheticEvent } from "react";

import { getDevEmail, setDevEmail } from "./api/client";

/** 開発中だけ出る。別のユーザーとして画面を確かめる（本番のビルドには出ない） */
export function DevSwitcher() {
  const [value, setValue] = useState(getDevEmail() ?? "");

  if (!import.meta.env.DEV) return null;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    setDevEmail(value.trim() || null);
    window.location.reload();
  };

  return (
    <form className="dev-switcher" onSubmit={submit}>
      <label>
        開発用: ユーザーのメール
        <input
          type="email"
          value={value}
          placeholder="（空なら .dev.vars の DEV_EMAIL）"
          onChange={(e) => {
            setValue(e.target.value);
          }}
        />
      </label>
      <button type="submit">切り替え</button>
    </form>
  );
}
