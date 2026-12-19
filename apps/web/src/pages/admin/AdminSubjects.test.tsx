import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../App";
import { AuthProvider } from "../../auth";
import { mockApi } from "../../test-api";

type Res = { status?: number; body: unknown };

function setup(options: { post?: Res; patch?: Res } = {}) {
  const calls = mockApi((url, init) => {
    if (url.pathname === "/api/me")
      return { body: { id: 1, email: "a@example.com", name: "管理", role: "admin", active: true } };
    if (url.pathname === "/api/subjects" && init.method === "GET")
      return {
        body: [
          { id: 1, name: "数学", active: true },
          { id: 5, name: "理科", active: false },
        ],
      };
    if (url.pathname === "/api/subjects" && init.method === "POST")
      return options.post ?? { status: 201, body: { id: 6, name: "社会", active: true } };
    if (url.pathname.startsWith("/api/subjects/") && init.method === "PATCH")
      return options.patch ?? { body: {} };
    return undefined;
  });
  render(
    <MemoryRouter initialEntries={["/subjects"]}>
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

describe("AdminSubjects", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("adds a subject", async () => {
    const calls = setup();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("新しい科目"), " 社会 ");
    await user.click(screen.getByRole("button", { name: "追加する" }));
    expect(await screen.findByRole("status")).toHaveTextContent("科目「社会」を追加しました。");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ name: "社会" });
  });

  it("explains a duplicate name", async () => {
    setup({ post: { status: 409, body: { code: "already_exists", message: "x" } } });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("新しい科目"), "数学");
    await user.click(screen.getByRole("button", { name: "追加する" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "同じ名前の科目が、すでにあります。",
    );
  });

  it("renames a subject", async () => {
    const calls = setup();
    const user = userEvent.setup();
    const item = await row("数学");
    await user.click(item.getByRole("button", { name: "名前を変える" }));
    await user.clear(item.getByLabelText("科目の名前"));
    await user.type(item.getByLabelText("科目の名前"), "算数");
    await user.click(item.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "科目の名前を「算数」に変えました。",
    );
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ body: { name: "算数" } });
  });

  it("pauses and resumes subjects", async () => {
    const calls = setup();
    const user = userEvent.setup();
    expect((await row("理科")).getByText("休止中")).toBeInTheDocument();
    await user.click((await row("理科")).getByRole("button", { name: "再開する" }));
    expect(await screen.findByRole("status")).toHaveTextContent("「理科」を再開しました。");
    const patch = calls.find((c) => c.method === "PATCH");
    expect(patch?.url.pathname).toBe("/api/subjects/5");
    expect(patch?.body).toEqual({ active: true });
  });
});
