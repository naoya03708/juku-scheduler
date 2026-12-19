import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../App";
import type { User } from "../../api/client";
import { AuthProvider } from "../../auth";
import { booking, mockApi, slot } from "../../test-api";

// 2026-12-17（木）12:00（日本時間）
const NOW = new Date("2026-12-17T03:00:00Z");

const u = (id: number, name: string, role: User["role"], active = true): User => ({
  id,
  name,
  role,
  active,
  email: `u${id}@example.com`,
});
const USERS = [
  u(1, "管理", "admin"),
  u(2, "山田", "teacher"),
  u(3, "佐藤", "student"),
  u(4, "田中", "teacher"),
  u(5, "鈴木", "student"),
  u(6, "高橋", "student", false),
];

const math = slot({
  id: 1,
  starts_at: "2026-12-18T09:00:00Z",
  ends_at: "2026-12-18T10:00:00Z",
  booked_count: 1,
});
const english = slot({
  id: 2,
  starts_at: "2026-12-18T11:00:00Z",
  ends_at: "2026-12-18T12:00:00Z",
  teacher: { id: 4, name: "田中" },
  subject: { id: 3, name: "英語" },
});

type Res = { status?: number; body: unknown };

function setup(options: { book?: Res } = {}) {
  const calls = mockApi((url, init) => {
    const path = url.pathname;
    if (path === "/api/me") return { body: USERS[0] };
    if (path === "/api/users") return { body: { items: USERS, next_cursor: null } };
    if (path === "/api/slots" && init.method === "GET") {
      const teacher = url.searchParams.get("teacher_id");
      const items = [math, english].filter(
        (s) => teacher === "0" || String(s.teacher.id) === teacher,
      );
      return { body: { items, next_cursor: null } };
    }
    if (path === "/api/slots" && init.method === "POST") return { status: 201, body: [] };
    if (path === "/api/teachers/2/subjects")
      return { body: [{ id: 1, name: "数学", active: true }] };
    if (path === "/api/teachers/4/subjects")
      return { body: [{ id: 3, name: "英語", active: true }] };
    if (path === "/api/slots/1/bookings") {
      return {
        body: {
          items: [booking({ id: 7, status: "booked", student: { id: 3, name: "佐藤" } }, math)],
          next_cursor: null,
        },
      };
    }
    if (path === "/api/bookings" && init.method === "POST") {
      return (
        options.book ?? {
          status: 201,
          body: booking({ id: 8, status: "booked", student: { id: 5, name: "鈴木" } }, math),
        }
      );
    }
    if (path === "/api/bookings/7" && init.method === "DELETE")
      return { body: booking({ id: 7, status: "cancelled" }, math) };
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

const openMath = async () => {
  const user = userEvent.setup();
  const item = await card("18:00〜19:00");
  await user.click(item.getByRole("button", { name: "生徒・変更" }));
  await item.findByText("佐藤");
  return { user, item };
};

describe("AdminSlots", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows every teacher's lessons and filters by teacher", async () => {
    const calls = setup();
    const user = userEvent.setup();
    expect((await card("18:00〜19:00")).getByText("山田 先生")).toBeInTheDocument();
    expect((await card("20:00〜21:00")).getByText("田中 先生")).toBeInTheDocument();
    expect(
      calls.find((c) => c.url.pathname === "/api/slots")?.url.searchParams.get("teacher_id"),
    ).toBe("0");

    await user.selectOptions(screen.getByLabelText("先生"), "田中");
    expect(await screen.findByText("20:00〜21:00")).toBeInTheDocument();
    expect(screen.queryByText("18:00〜19:00")).not.toBeInTheDocument();
    // 1 人に絞ったときは、先生の名前を繰り返さない
    expect(screen.queryByText("田中 先生")).not.toBeInTheDocument();
  });

  it("creates a slot for the chosen teacher with that teacher's subjects", async () => {
    const calls = setup();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "授業枠を追加" }));
    const form = within(screen.getByRole("form", { name: "授業枠を追加" }));
    await user.selectOptions(form.getByLabelText("先生"), "田中");
    expect(await form.findByRole("option", { name: "英語" })).toBeInTheDocument();
    expect(form.queryByRole("option", { name: "数学" })).not.toBeInTheDocument();
    await user.click(form.getByRole("button", { name: "作る" }));
    await vi.waitFor(() => {
      expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
        teacher_id: 4,
        subject_id: 3,
      });
    });
  });

  it("books on behalf of an active student who has not booked yet", async () => {
    const calls = setup();
    const { user, item } = await openMath();
    const select = item.getByLabelText("生徒の代わりに予約");
    const names = within(select)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(names).toEqual(["生徒を選ぶ", "鈴木"]); // 予約済みの佐藤と、無効の高橋は出さない
    await user.selectOptions(select, "鈴木");
    await user.click(item.getByRole("button", { name: "予約する" }));
    expect(await screen.findByRole("status")).toHaveTextContent("鈴木 さんを予約しました。");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ slot_id: 1, student_id: 5 });
  });

  it("explains a conflicting booking for the student", async () => {
    setup({ book: { status: 409, body: { code: "time_conflict", message: "x" } } });
    const { user, item } = await openMath();
    await user.selectOptions(item.getByLabelText("生徒の代わりに予約"), "鈴木");
    await user.click(item.getByRole("button", { name: "予約する" }));
    expect(await item.findByRole("alert")).toHaveTextContent(
      "この生徒は、同じ時間に別の予約があります。",
    );
  });

  it("cancels a student's booking after a confirmation", async () => {
    const calls = setup();
    const { user, item } = await openMath();
    await user.click(item.getByRole("button", { name: "佐藤 さんの予約を取り消す" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await user.click(item.getByRole("button", { name: "取り消す" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "佐藤 さんの予約を取り消しました。",
    );
    expect(calls.find((c) => c.method === "DELETE")?.url.pathname).toBe("/api/bookings/7");
  });
});
