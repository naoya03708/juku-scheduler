import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { api, ApiError, type User } from "./api/client";

type AuthState =
  | { status: "loading" }
  | { status: "error"; error: ApiError | Error }
  | { status: "ok"; user: User };

const AuthContext = createContext<AuthState>({ status: "loading" });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    api
      .get<User>("/api/me")
      .then((user) => {
        if (active) setState({ status: "ok", user });
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            status: "error",
            error: error instanceof Error ? error : new Error("unknown error"),
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}

/** ログイン済みの画面の中で使う。未ログインの状態では、画面自体が出ない */
export function useUser(): User {
  const state = useAuth();
  if (state.status !== "ok") throw new Error("useUser must be used after login");
  return state.user;
}
