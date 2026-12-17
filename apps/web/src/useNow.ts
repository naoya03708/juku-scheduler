import { useEffect, useState } from "react";

/** いまの時刻。1 分ごとに更新する（受付終了やキャンセルの期限の表示を、開いたままでも合わせる） */
export function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => {
      setNow(new Date());
    }, intervalMs);
    return () => {
      clearInterval(id);
    };
  }, [intervalMs]);
  return now;
}
