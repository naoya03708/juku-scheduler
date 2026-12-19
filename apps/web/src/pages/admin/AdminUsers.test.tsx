import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../App";
import type { User } from "../../api/client";
import { AuthProvider } from "../../auth";
import { mockApi } from "../../test-api";

const ME: User = {
  id: 1,
  email: "admin@example.com",
  name: "管理 一郎",
  role: "admin",
  active: true,
};
const TEACHER: User = {
  id: 2,
  email: "t@example.com",
  name: "山田 花子",
  role: "teacher",
  active: true,
};
const STUDENT: User = {
  id: 3,
  email: "s@example.com",
  name: "佐藤 太郎",
  role: "student",
  active: false,
};

type Res = { status?: number; body: unknown };

function setup(options: { post?: Res; patch?: Res } = {}) {
  const calls = mockApi((url, init) => {
    if (url.pathname === "/api/me") return { body: ME };
    if (url.pathname === "/api/users" && init.method === "GET")
      return { body: { items: [ME, TEACHER, STUDENT], next_cursor: null } };
    if (url.pathname === "/api/users" && init.method === "POST")
      return (
        options.post ?? {
          status: 201,
          body: { id: 9, email: "new@example.com", name: "新井", role: "teacher", active: true },
        }
      );
    if (url.pathname.startsWith("/api/users/") && init.method === "PATCH")
      return options.patch ?? { body: STUDENT };
    if (url.pathname === "/api/subjects")
      return {
        body: [
          { id: 1, name: "数学", active: true },
          { id: 3, name: "英語", active: true },
          { id: 5, name: "理科", active: false },
        ],
      };
    if (url.pathname === "/api/teachers/2/subjects" && init.method === "GET")
      return {
        body: [
          { id: 1, name: "数学", active: true },
          { id: 5, name: "理科", active: false },
        ],
      };
    if (url.pathname === "/api/teachers/2/subjects" && init.method === "PUT") return { body: [] };
    return undefined;
  });
  render(
    <MemoryRouter initialEntries={["/users"]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return calls;
}

const row = async (name: string) => {
  const item = (await screen.findByText(name)).closest("li");
  if (!item) throw new Error(`no row for ${name}`);
  return within(item);
};

describe("AdminUsers", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists users and filters them by role and text", async () => {
    setup();
    const user = userEvent.setup();
    expect((await row("佐藤 太郎")).getByText("無効")).toBeInTheDocument();
    expect((await row("管理 一郎")).getByText("（自分）")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("役割"), "先生");
    expect(screen.queryByText("佐藤 太郎")).not.toBeInTheDocument();
    expect(screen.getByText("山田 花子")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("役割"), "すべて");
    await user.type(screen.getByLabelText("名前・メールで探す"), "s@ex");
    expect(screen.getByText("佐藤 太郎")).toBeInTheDocument();
    expect(screen.queryByText("山田 花子")).not.toBeInTheDocument();
  });

  it("registers a user", async () => {
    const calls = setup();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ユーザーを登録" }));
    const form = within(screen.getByRole("form", { name: "ユーザーを登録" }));
    await user.type(form.getByLabelText("名前"), " 新井 ");
    await user.type(form.getByLabelText("メールアドレス"), "new@example.com");
    await user.selectOptions(form.getByLabelText("役割"), "先生");
    await user.click(form.getByRole("button", { name: "登録する" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "新井 さんを先生として登録しました。",
    );
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      name: "新井",
      email: "new@example.com",
      role: "teacher",
    });
  });

  it("explains a duplicate email", async () => {
    setup({ post: { status: 409, body: { code: "already_exists", message: "x" } } });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "ユーザーを登録" }));
    const form = within(screen.getByRole("form", { name: "ユーザーを登録" }));
    await user.type(form.getByLabelText("名前"), "新井");
    await user.type(form.getByLabelText("メールアドレス"), "s@example.com");
    await user.click(form.getByRole("button", { name: "登録する" }));
    expect(await form.findByRole("alert")).toHaveTextContent(
      "このメールアドレスは、すでに登録されています。",
    );
  });

  it("reactivates a user", async () => {
    const calls = setup({ patch: { body: { ...STUDENT, active: true } } });
    const user = userEvent.setup();
    const item = await row("佐藤 太郎");
    await user.click(item.getByRole("button", { name: "変更" }));
    await user.click(item.getByLabelText("有効（ログインできる）"));
    await user.click(item.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "佐藤 太郎 さんの情報を保存しました。",
    );
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
      body: { name: "佐藤 太郎", role: "student", active: true },
    });
    expect(calls.find((c) => c.method === "PATCH")?.url.pathname).toBe("/api/users/3");
  });

  it("does not let admins change their own role or status", async () => {
    setup();
    const user = userEvent.setup();
    const item = await row("管理 一郎");
    await user.click(item.getByRole("button", { name: "変更" }));
    expect(item.getByLabelText("役割")).toBeDisabled();
    expect(item.getByLabelText("有効（ログインできる）")).toBeDisabled();
  });

  it("explains the last-admin rule", async () => {
    setup({ patch: { status: 409, body: { code: "last_admin", message: "x" } } });
    const user = userEvent.setup();
    const item = await row("山田 花子");
    await user.click(item.getByRole("button", { name: "変更" }));
    await user.clear(item.getByLabelText("名前"));
    await user.type(item.getByLabelText("名前"), "山田 花");
    await user.click(item.getByRole("button", { name: "保存" }));
    expect(await item.findByRole("alert")).toHaveTextContent("有効な管理者が 1 人もいなくなるため");
  });

  it("assigns subjects to a teacher, offering only active ones", async () => {
    const calls = setup();
    const user = userEvent.setup();
    const item = await row("山田 花子");
    await user.click(item.getByRole("button", { name: "変更" }));
    const math = await item.findByLabelText("数学");
    expect(math).toBeChecked();
    expect(item.queryByLabelText("理科")).not.toBeInTheDocument();
    expect(
      item.getByText(/休止中の科目（理科）は、保存すると担当から外れます/),
    ).toBeInTheDocument();
    expect(item.getByRole("button", { name: "担当科目を保存" })).toBeDisabled();

    await user.click(item.getByLabelText("英語"));
    await user.click(item.getByRole("button", { name: "担当科目を保存" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "山田 花子 さんの担当科目を保存しました。",
    );
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ subject_ids: [1, 3] });
  });
});
