import type { components } from "./schema";

// 型は、api の OpenAPI 定義から生成する（`npm run gen:api`）。手で書き直さない
export type User = components["schemas"]["UserOut"];
export type Role = User["role"];
export type Subject = components["schemas"]["SubjectOut"];
export type Slot = components["schemas"]["SlotOut"];
export type Booking = components["schemas"]["BookingOut"];
export type Settings = components["schemas"]["Settings"];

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

interface Page<T> {
  items: T[];
  next_cursor?: string | number | null;
}

/** 一覧の API を、次のページがなくなるまで読む */
export async function fetchAllPages<T>(
  path: string,
  params: Record<string, string | number | boolean> = {},
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | number | null | undefined;
  do {
    const query = new URLSearchParams({ limit: "100" });
    for (const [key, value] of Object.entries(params)) query.set(key, String(value));
    if (cursor != null) query.set("cursor", String(cursor));
    const page = await api.get<Page<T>>(`${path}?${query.toString()}`);
    items.push(...page.items);
    cursor = page.next_cursor;
  } while (cursor != null);
  return items;
}

const ERROR_MESSAGES: Record<string, string> = {
  slot_cancelled: "この授業は中止になりました。",
  slot_started: "この授業は、もう始まっています。",
  already_booked: "この授業は、すでに予約しています。",
  time_conflict: "同じ時間に、別の予約があります。",
  too_late: "キャンセルの期限を過ぎています。",
  not_found: "見つかりませんでした。画面を更新してください。",
  slot_overlap: "同じ時間に、別の授業枠があります。",
  subject_not_assigned: "この科目は担当していません。",
  capacity_below_booked: "予約している人数より、定員を少なくはできません。",
  last_admin: "有効な管理者が 1 人もいなくなるため、変更できません。",
  already_exists: "同じものが、すでに登録されています。",
};

/** invalid_request の message（"invalid fields: email, name"）に出る項目の名前 */
const FIELD_LABELS: Partial<Record<string, string>> = {
  email: "メールアドレス",
  name: "名前",
  role: "ロール",
  capacity: "定員",
  starts_at: "開始の日時",
  duration_min: "時間",
  repeat_weeks: "繰り返し",
  subject_id: "科目",
  subject_ids: "担当科目",
  teacher_id: "先生",
  student_id: "生徒",
  slot_id: "授業",
  cancel_deadline_hours: "キャンセルの期限",
};

/** 入力の形が合わなかった項目を、日本語で示す（値そのものは API が返さない） */
function invalidRequestMessage(message: string): string {
  const labels = message
    .replace(/^invalid fields:\s*/, "")
    .split(",")
    .map((field) => FIELD_LABELS[field.trim()])
    .filter((label): label is string => label !== undefined);
  const unique = [...new Set(labels)];
  return unique.length > 0
    ? `入力の内容を確かめてください（${unique.join("、")}）。`
    : "入力の内容を確かめてください。";
}

/** 利用者に見せる、日本語のエラーの文 */
export function errorMessage(error: unknown, overrides: Record<string, string> = {}): string {
  if (error instanceof ApiError) {
    if (error.code === "invalid_request" && !(error.code in overrides)) {
      return invalidRequestMessage(error.message);
    }
    const message = overrides[error.code] ?? ERROR_MESSAGES[error.code];
    if (message) return message;
  }
  return "処理できませんでした。しばらくしてから、もう一度お試しください。";
}
