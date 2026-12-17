import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "./App";
import { AuthProvider } from "./auth";

function mockMe(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })),
  );
}

function renderApp() {
  render(
    <MemoryRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

const me = (role: string) => ({ id: 1, email: "a@example.com", name: "Aki", role, active: true });

describe("App", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows a loading message first", () => {
    mockMe(200, me("student"));
    renderApp();
    expect(screen.getByText("読み込み中…")).toBeInTheDocument();
  });

  it.each([
    ["student", "生徒", ["授業を探す", "自分の予約"], ["ユーザー"]],
    ["teacher", "先生", ["授業枠", "担当科目"], ["ユーザー", "設定"]],
    ["admin", "管理者", ["授業枠", "ユーザー", "科目", "設定"], ["自分の予約"]],
  ])("shows the menu for a %s", async (role, label, shown, hidden) => {
    mockMe(200, me(role));
    renderApp();
    expect(await screen.findByText(`Aki（${label}）`)).toBeInTheDocument();
    const menu = screen.getByRole("navigation", { name: "メニュー" });
    for (const item of shown) expect(menu).toHaveTextContent(item);
    for (const item of hidden) expect(menu).not.toHaveTextContent(item);
  });

  it("asks to log in on 401", async () => {
    mockMe(401, { code: "unauthenticated", message: "login is required" });
    renderApp();
    expect(await screen.findByText("ログインが必要です")).toBeInTheDocument();
  });

  it("explains an unregistered or inactive account on 403", async () => {
    mockMe(403, { code: "forbidden", message: "not allowed" });
    renderApp();
    expect(await screen.findByText("このアカウントは使えません")).toBeInTheDocument();
  });

  it("shows a connection error for anything else", async () => {
    mockMe(500, { code: "misconfigured", message: "x" });
    renderApp();
    expect(await screen.findByText("接続できませんでした")).toBeInTheDocument();
  });
});
