import { useCallback, useEffect, useEffectEvent, useState } from "react";

interface Loaded<T> {
  key: string;
  version: number;
  data?: T;
  error?: unknown;
}

export interface LoadState<T> {
  /** key が変わったら、読み直すまで undefined。reload では、読み直すまで前の値を残す */
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => void;
}

/** key が変わるたびに load を呼ぶ。画面の中で、api から読むときに使う */
export function useLoad<T>(key: string, load: () => Promise<T>): LoadState<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>();
  const [version, setVersion] = useState(0);
  const run = useEffectEvent(load);

  useEffect(() => {
    let active = true;
    run().then(
      (data) => {
        if (active) setLoaded({ key, version, data });
      },
      (error: unknown) => {
        if (active) setLoaded({ key, version, error });
      },
    );
    return () => {
      active = false;
    };
  }, [key, version]);

  const reload = useCallback(() => {
    setVersion((v) => v + 1);
  }, []);

  const sameKey = loaded?.key === key;
  return {
    data: sameKey ? loaded.data : undefined,
    error: sameKey && loaded.version === version ? loaded.error : undefined,
    loading: !sameKey || loaded.version !== version,
    reload,
  };
}
