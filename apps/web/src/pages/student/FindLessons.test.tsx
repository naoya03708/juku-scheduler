import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking, Slot } from "../../api/client";
import { booking, mockApi, slot } from "../../test-api";
import { FindLessons } from "./FindLessons";

// 2026-12-17（木）12:00（日本時間）。この週は 12/14（月）〜12/20（日）
const NOW = new Date("2026-12-17T03:00:00Z");

const open = slot({
  id: 1,
  starts_at: "2026-12-18T09:00:00Z",
  ends_at: "2026-12-18T10:00:00Z",
  booked_count: 1,
});
const soon = slot({
  id: 2,
  starts_at: "2026-12-17T08:00:00Z",
  ends_at: "2026-12-17T09:00:00Z",
  subject: { id: 3, name: "英語" },
});
const full = slot({
  id: 3,
  starts_at: "2026-12-19T01:00:00Z",
  ends_at: "2026-12-19T02:00:00Z",
  capacity: 2,
  booked_count: 2,
  waitlist_count: 1,
});
const mine = slot({
  id: 4,
  starts_at: "2026-12-18T11:00:00Z",
  ends_at: "2026-12-18T12:00:00Z",
  booked_count: 1,
});

function setup(
  options: { slots?: Slot[]; bookings?: Booking[]; post?: { status: number; body: unknown } } = {},
) {
  const slots = options.slots ?? [open, soon, full, mine];
  const bookings = options.bookings ?? [booking({ id: 9, status: "booked" }, mine)];
  const calls = mockApi((url, init) => {
    if (url.pathname === "/api/subjects")
      return {
        body: [
          { id: 1, name: "数学", active: true },
          { id: 3, name: "英語", active: true },
          { id: 5, name: "理科", active: false },
        ],
      };
    if (url.pathname === "/api/settings") return { body: { cancel_deadline_hours: 24 } };
    if (url.pathname === "/api/slots") return { body: { items: slots, next_cursor: null } };
    if (url.pathname === "/api/bookings" && init.method === "GET")
      return { body: { items: bookings, next_cursor: null } };
    if (url.pathname === "/api/bookings" && init.method === "POST")
      return options.post ?? { status: 201, body: booking({ id: 10, status: "booked" }, open) };
    return undefined;
  });
  render(
    <MemoryRouter>
      <FindLessons />
    </MemoryRouter>,
  );
  return calls;
}

const card = async (time: string) => {
  const item = (await screen.findByText(time)).closest("li");
  if (!item) throw new Error(`no card for ${time}`);
  return within(item);
};

describe("FindLessons", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("asks for the rest of this week and groups lessons by day", async () => {
    const calls = setup();
    expect(await screen.findByRole("heading", { name: "12月18日（金）" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "12月17日（木）" })).toBeInTheDocument();
    expect(screen.getByText("12/14〜12/20")).toBeInTheDocument();

    const query = calls.find((c) => c.url.pathname === "/api/slots")?.url.searchParams;
    expect(query?.get("from")).toBe("2026-12-17T03:00:00Z");
    expect(query?.get("to")).toBe("2026-12-20T15:00:00Z");

    expect((await card("18:00〜19:00")).getByText("空き 3 / 定員 4")).toBeInTheDocument();
    expect(
      (await card("10:00〜11:00")).getByText("満席（キャンセル待ち 1 人）"),
    ).toBeInTheDocument();
    expect(
      (await card("10:00〜11:00")).getByRole("button", { name: "キャンセル待ちに登録" }),
    ).toBeInTheDocument();
    expect((await card("20:00〜21:00")).getByRole("link", { name: "予約済み" })).toHaveAttribute(
      "href",
      "/bookings",
    );
    // 使われていない科目は、選べない
    expect(screen.queryByRole("option", { name: "理科" })).not.toBeInTheDocument();
  });

  it("books a lesson and reloads the week", async () => {
    const calls = setup();
    const user = userEvent.setup();
    await user.click((await card("18:00〜19:00")).getByRole("button", { name: "予約する" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "予約しました：12/18 18:00〜19:00 数学",
    );
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ slot_id: 1 });
    expect(calls.filter((c) => c.url.pathname === "/api/slots")).toHaveLength(2);
  });

  it("warns before booking a lesson that can no longer be cancelled", async () => {
    const calls = setup();
    const user = userEvent.setup();
    const item = await card("17:00〜18:00");
    await user.click(item.getByRole("button", { name: "予約する" }));
    expect(item.getByText(/予約したあとは自分でキャンセルできません/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await user.click(item.getByRole("button", { name: "予約する" }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ slot_id: 2 });
  });

  it("explains why a booking failed", async () => {
    setup({ post: { status: 409, body: { code: "time_conflict", message: "x" } } });
    const user = userEvent.setup();
    await user.click((await card("18:00〜19:00")).getByRole("button", { name: "予約する" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("同じ時間に、別の予約があります。");
  });

  it("moves between weeks but not before this week", async () => {
    const calls = setup({ slots: [] });
    const user = userEvent.setup();
    expect(await screen.findByText("この週に予約できる授業はありません。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "‹ 前の週" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "次の週 ›" }));
    expect(await screen.findByText("12/21〜12/27")).toBeInTheDocument();
    const last = calls.filter((c) => c.url.pathname === "/api/slots").at(-1)?.url.searchParams;
    expect(last?.get("from")).toBe("2026-12-20T15:00:00Z");
    expect(last?.get("to")).toBe("2026-12-27T15:00:00Z");
    expect(screen.getByRole("button", { name: "‹ 前の週" })).toBeEnabled();
  });
});
