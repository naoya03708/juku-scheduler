import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../App";
import type { Slot } from "../../api/client";
import { AuthProvider } from "../../auth";
import { booking, mockApi, slot } from "../../test-api";

// 2026-12-17（木）12:00（日本時間）。この週は 12/14（月）〜12/20（日）
const NOW = new Date("2026-12-17T03:00:00Z");
const ME = { id: 2, email: "t@example.com", name: "山田", role: "teacher", active: true };

const math = slot({
  id: 1,
  starts_at: "2026-12-18T09:00:00Z",
  ends_at: "2026-12-18T10:00:00Z",
  capacity: 2,
  booked_count: 2,
  waitlist_count: 1,
});
const done = slot({ id: 2, starts_at: "2026-12-15T08:00:00Z", ends_at: "2026-12-15T09:00:00Z" });
const off = slot({
  id: 3,
  starts_at: "2026-12-19T01:00:00Z",
  ends_at: "2026-12-19T02:00:00Z",
  status: "cancelled",
});

type Res = { status?: number; body: unknown };

function setup(options: { slots?: Slot[]; post?: Res; patch?: Res } = {}) {
  const calls = mockApi((url, init) => {
    if (url.pathname === "/api/me") return { body: ME };
    if (url.pathname === "/api/teachers/2/subjects") {
      return {
        body: [
          { id: 1, name: "数学", active: true },
          { id: 3, name: "英語", active: true },
          { id: 5, name: "理科", active: false },
        ],
      };
    }
    if (url.pathname === "/api/slots" && init.method === "GET")
      return { body: { items: options.slots ?? [math, done, off], next_cursor: null } };
    if (url.pathname === "/api/slots" && init.method === "POST")
      return options.post ?? { status: 201, body: [] };
    if (url.pathname === "/api/slots/1/bookings") {
      return {
        body: {
          items: [
            booking({ id: 7, status: "booked", student: { id: 3, name: "佐藤" } }, math),
            booking(
              {
                id: 8,
                status: "waitlisted",
                waitlist_position: 1,
                student: { id: 4, name: "鈴木" },
              },
              math,
            ),
          ],
          next_cursor: null,
        },
      };
    }
    if (/^\/api\/slots\/\d+\/bookings$/.test(url.pathname))
      return { body: { items: [], next_cursor: null } };
    if (url.pathname === "/api/slots/1" && init.method === "PATCH")
      return options.patch ?? { body: math };
    if (url.pathname === "/api/slots/1" && init.method === "DELETE")
      return { body: { ...math, status: "cancelled" } };
    return undefined;
  });
  render(
    <MemoryRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return calls;
}

const card = async (time: string) => {
  const item = (await screen.findByText(time)).closest("li");
  if (!item) throw new Error(`no card for ${time}`);
  return within(item);
};

describe("TeacherSlots", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lists the whole week, including past and cancelled lessons", async () => {
    const calls = setup();
    expect(await screen.findByRole("heading", { name: "12月15日（火）" })).toBeInTheDocument();
    const query = calls.find((c) => c.url.pathname === "/api/slots")?.url.searchParams;
    expect(query?.get("from")).toBe("2026-12-13T15:00:00Z");
    expect(query?.get("to")).toBe("2026-12-20T15:00:00Z");
    expect(
      (await card("18:00〜19:00")).getByText("予約 2 / 定員 2（キャンセル待ち 1 人）"),
    ).toBeInTheDocument();
    expect((await card("10:00〜11:00")).getByText("中止")).toBeInTheDocument();
  });

  it("shows the students of a lesson", async () => {
    setup({ slots: [math] });
    const user = userEvent.setup();
    const item = await card("18:00〜19:00");
    await user.click(item.getByRole("button", { name: "生徒・変更" }));
    const list = await item.findByRole("list");
    expect(within(list).getByText("佐藤")).toBeInTheDocument();
    expect(within(list).getByText("キャンセル待ち 1 番目")).toBeInTheDocument();
  });

  it("does not offer changes to a lesson that has started", async () => {
    setup({ slots: [done] });
    const user = userEvent.setup();
    const item = await card("17:00〜18:00");
    await user.click(item.getByRole("button", { name: "生徒を見る" }));
    expect(await item.findByText("まだ予約はありません。")).toBeInTheDocument();
    expect(item.queryByRole("button", { name: "この授業を中止する" })).not.toBeInTheDocument();
  });

  it("explains that a cancelled lesson has no bookings left", async () => {
    setup({ slots: [off] });
    const user = userEvent.setup();
    const item = await card("10:00〜11:00");
    await user.click(item.getByRole("button", { name: "生徒を見る" }));
    expect(item.getByText(/予約は、すべて取り消されています/)).toBeInTheDocument();
    expect(item.queryByText("まだ予約はありません。")).not.toBeInTheDocument();
  });

  it("creates weekly slots from Japan time and jumps to their week", async () => {
    const created = [
      slot({ id: 10, starts_at: "2026-12-22T09:00:00Z", ends_at: "2026-12-22T10:30:00Z" }),
      slot({ id: 11, starts_at: "2026-12-29T09:00:00Z", ends_at: "2026-12-29T10:30:00Z" }),
    ];
    const calls = setup({ slots: [], post: { status: 201, body: created } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "授業枠を追加" }));
    const form = within(screen.getByRole("form", { name: "授業枠を追加" }));
    expect(form.queryByRole("option", { name: "理科" })).not.toBeInTheDocument();
    await user.selectOptions(form.getByLabelText("科目"), "英語");
    fireEvent.change(form.getByLabelText("日付"), { target: { value: "2026-12-22" } });
    fireEvent.change(form.getByLabelText("開始時刻"), { target: { value: "18:00" } });
    await user.selectOptions(form.getByLabelText("長さ"), "90 分");
    await user.clear(form.getByLabelText("繰り返し（週）"));
    await user.type(form.getByLabelText("繰り返し（週）"), "2");
    await user.click(form.getByRole("button", { name: "作る" }));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "12/22 から毎週 2 回分の授業枠を作りました。",
    );
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      teacher_id: 2,
      subject_id: 3,
      starts_at: "2026-12-22T09:00:00Z",
      duration_min: 90,
      capacity: 4,
      repeat_weeks: 2,
    });
    expect(screen.getByText("12/21〜12/27")).toBeInTheDocument();
  });

  it("refuses a start time in the past before calling the api", async () => {
    const calls = setup({ slots: [] });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "授業枠を追加" }));
    const form = within(screen.getByRole("form", { name: "授業枠を追加" }));
    fireEvent.change(form.getByLabelText("日付"), { target: { value: "2026-12-17" } });
    fireEvent.change(form.getByLabelText("開始時刻"), { target: { value: "10:00" } });
    await user.click(form.getByRole("button", { name: "作る" }));
    expect(form.getByRole("alert")).toHaveTextContent("開始の日時は、いまより後にしてください。");
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("explains an overlapping slot", async () => {
    setup({ slots: [], post: { status: 409, body: { code: "slot_overlap", message: "x" } } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "授業枠を追加" }));
    const form = within(screen.getByRole("form", { name: "授業枠を追加" }));
    await user.click(form.getByRole("button", { name: "作る" }));
    expect(await form.findByRole("alert")).toHaveTextContent("同じ時間に、別の授業枠があります。");
  });

  it("explains why the capacity cannot be lowered", async () => {
    const calls = setup({
      slots: [math],
      patch: { status: 409, body: { code: "capacity_below_booked", message: "x" } },
    });
    const user = userEvent.setup();
    const item = await card("18:00〜19:00");
    await user.click(item.getByRole("button", { name: "生徒・変更" }));
    const form = within(await item.findByRole("form", { name: "授業枠を変更" }));
    await user.clear(form.getByLabelText("定員"));
    await user.type(form.getByLabelText("定員"), "1");
    await user.click(form.getByRole("button", { name: "変更を保存" }));
    expect(await item.findByRole("alert")).toHaveTextContent(
      "予約している人数より、定員を少なくはできません。",
    );
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ capacity: 1, subject_id: 1 });
  });

  it("cancels a lesson after warning about its bookings", async () => {
    const calls = setup({ slots: [math] });
    const user = userEvent.setup();
    const item = await card("18:00〜19:00");
    await user.click(item.getByRole("button", { name: "生徒・変更" }));
    await user.click(await item.findByRole("button", { name: "この授業を中止する" }));
    expect(item.getByText(/予約とキャンセル待ちの 3 人分も取り消されます/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(item.getByRole("button", { name: "中止する" }));
    expect(await screen.findByRole("status")).toHaveTextContent("授業を中止しました。");
    expect(calls.find((c) => c.method === "DELETE")?.url.pathname).toBe("/api/slots/1");
  });
});
