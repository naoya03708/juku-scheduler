import { useState } from "react";

import { errorMessage } from "./api/client";

export interface ActionState {
  busy: boolean;
  error: string | null;
  /** 失敗したら error に日本語の文を入れる。成功したら true を返す */
  run: (action: () => Promise<unknown>) => Promise<boolean>;
  setError: (error: string | null) => void;
}

/** 保存などの操作の、実行中と失敗の状態。overrides で、画面ごとにエラーの文を変えられる */
export function useAction(overrides: Record<string, string> = {}): ActionState {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (e) {
      setError(errorMessage(e, overrides));
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { busy, error, run, setError };
}
