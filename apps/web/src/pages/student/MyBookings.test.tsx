import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Booking } from "../../api/client";
import { booking, mockApi, slot } from "../../test-api";
import { MyBookings } from "./MyBookings";

// 2026-12-17（木）12:00（日本時間）
const NOW = new Date("2026-12-17T03:00:00Z");

const later = slot({ id: 1, starts_at: "2026-12-19T09:00:00Z", ends_at: "2026-12-19T10:00:00Z" });
const soon = slot({
  id: 2,
  starts_at: "2026-12-17T08:00:00Z",
  ends_at: "2026-12-17T09:00:00Z",
  subject: { id: 3, name: "英語" },
});
const waiting = slot({
  id: 3,
  starts_at: "2026-12-20T01:00:00Z",
  ends_at: "2026-12-20T02:00:00Z",
  subject: { id: 4, name: "国語" },
});
const past = slot({
  id: 4,
  starts_at: "2026-12-10T09:00:00Z",
  ends_at: "2026-12-10T10:00:00Z",
  subject: { id: 5, name: "理科" },
});

const BOOKINGS: Booking[] = [
  booking({ id: 11, status: "booked" }, later),
  booking({ id: 12, status: "booked" }, soon),
  booking({ id: 13, status: "waitlisted", waitlist_position: 2 }, waiting),
  booking({ id: 14, status: "booked" }, past),
];

function setup(del?: { status: number; body: unknown }) {
  const calls = mockApi((url, init) => {
    if (url.pathname === "/api/settings") return { body: { cancel_deadline_hours: 24 } };
    if (url.pathname === "/api/bookings") return { body: { items: BOOKINGS, next_cursor: null } };
    if (url.pathname.startsWith("/api/bookings/") && init.method === "DELETE") {
      return del ?? { body: { ...BOOKINGS[0], status: "cancelled" } };
    }
    return undefined;
  });
  render(
    <MemoryRouter>
      <MyBookings />
    </MemoryRouter>,
  );
  return calls;
}

const card = async (subject: string) => {
  const item = (await screen.findByText(subject)).closest("li");
  if (!item) throw new Error(`no card for ${subject}`);
  return within(item);
};

describe("MyBookings", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("splits upcoming and past lessons", async () => {
    setup();
    const upcoming = (await screen.findByRole("heading", { name: "これからの授業" }))
      .nextElementSibling as HTMLElement;
    const names = within(upcoming)
      .getAllByRole("listitem")
      .map((li) => li.querySelector("strong")?.textContent);
    expect(names).toEqual(["英語", "数学", "国語"]); // 開始の早い順
    expect(screen.getByText("過去の授業（1 件）")).toBeInTheDocument();
    expect((await card("国語")).getByText("キャンセル待ち 2 番目")).toBeInTheDocument();
    expect((await card("理科")).queryByRole("button")).not.toBeInTheDocument();
  });

  it("cancels after a confirmation", async () => {
    const calls = setup();
    const user = userEvent.setup();
    const item = await card("数学");
    await user.click(item.getByRole("button", { name: "キャンセル" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(item.getByRole("button", { name: "キャンセルする" }));
    expect(await screen.findByRole("status")).toHaveTextContent("キャンセルしました");
    expect(calls.find((c) => c.method === "DELETE")?.url.pathname).toBe("/api/bookings/11");
  });

  it("does not offer to cancel after the deadline", async () => {
    setup();
    const item = await card("英語");
    expect(item.queryByRole("button")).not.toBeInTheDocument();
    expect(item.getByText(/24 時間前を過ぎたため、キャンセルできません/)).toBeInTheDocument();
  });

  it("explains a refused cancellation", async () => {
    setup({ status: 409, body: { code: "too_late", message: "x" } });
    const user = userEvent.setup();
    const item = await card("国語");
    await user.click(item.getByRole("button", { name: "キャンセル" }));
    await user.click(item.getByRole("button", { name: "キャンセル待ちをやめる" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("キャンセルの期限を過ぎています。");
  });

  it("asks for cancelled bookings when requested", async () => {
    const calls = setup();
    const user = userEvent.setup();
    await user.click(await screen.findByLabelText("取り消した予約も表示する"));
    const last = calls.filter((c) => c.url.pathname === "/api/bookings").at(-1);
    expect(last?.url.searchParams.get("include_cancelled")).toBe("true");
  });
});
