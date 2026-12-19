import type { components } from "./schema";

// 型は、api の OpenAPI 定義から生成する（`npm run gen:api`）。手で書き直さない
export type User = components["schemas"]["UserOut"];
export type Role = User["role"];

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const DEV_EMAIL_KEY = "dev-email";

/** 開発中だけ、ロールを切り替えて確かめるためのメール（api が localhost のときだけ受け付ける） */
export function getDevEmail(): string | null {
  return import.meta.env.DEV ? localStorage.getItem(DEV_EMAIL_KEY) : null;
}

export function setDevEmail(email: string | null): void {
  if (email) localStorage.setItem(DEV_EMAIL_KEY, email);
  else localStorage.removeItem(DEV_EMAIL_KEY);
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const devEmail = getDevEmail();
  if (devEmail) headers["x-dev-email"] = devEmail;

  const res = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let code = "error";
    let message = `request failed (${res.status})`;
    try {
      const data = (await res.json()) as Partial<{ code: string; message: string }>;
      code = data.code ?? code;
      message = data.message ?? message;
    } catch {
      // 本文が JSON でないときは、既定のメッセージのまま
    }
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body: unknown) => request<T>("POST", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
};
