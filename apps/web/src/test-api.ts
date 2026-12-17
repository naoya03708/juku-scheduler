import { vi } from "vitest";

import type { Booking, Slot } from "./api/client";

type Handler = (url: URL, init: RequestInit) => { status?: number; body: unknown } | undefined;

/** fetch を差し替える。handler が undefined を返した要求は 404 にする。呼ばれた要求も記録する */
export function mockApi(handler: Handler) {
  const calls: { method: string; url: URL; body: unknown }[] = [];
  const fetchMock = vi.fn((input: string, init: RequestInit = {}) => {
    const url = new URL(input, "http://localhost");
    const method = init.method ?? "GET";
    calls.push({
      method,
      url,
      body: typeof init.body === "string" ? (JSON.parse(init.body) as unknown) : undefined,
    });
    const res = handler(url, { ...init, method }) ?? {
      status: 404,
      body: { code: "not_found", message: "not found" },
    };
    return Promise.resolve(new Response(JSON.stringify(res.body), { status: res.status ?? 200 }));
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

export function slot(overrides: Partial<Slot> & Pick<Slot, "id" | "starts_at" | "ends_at">): Slot {
  return {
    teacher: { id: 2, name: "山田" },
    subject: { id: 1, name: "数学" },
    series_key: null,
    capacity: 4,
    status: "open",
    booked_count: 0,
    waitlist_count: 0,
    ...overrides,
  };
}

export function booking(
  overrides: Partial<Booking> & Pick<Booking, "id" | "status">,
  s: Slot,
): Booking {
  return {
    waitlist_position: null,
    student: { id: 3, name: "生徒A" },
    slot: {
      id: s.id,
      starts_at: s.starts_at,
      ends_at: s.ends_at,
      subject: s.subject.name,
      teacher: s.teacher,
    },
    created_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}
