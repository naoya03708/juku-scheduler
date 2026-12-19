import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { App } from "../../App";
import { AuthProvider } from "../../auth";
import { mockApi } from "../../test-api";

function setup() {
  const calls = mockApi((url, init) => {
    if (url.pathname === "/api/me")
      return { body: { id: 1, email: "a@example.com", name: "管理", role: "admin", active: true } };
    if (url.pathname === "/api/settings" && init.method === "GET")
      return { body: { cancel_deadline_hours: 24 } };
    if (url.pathname === "/api/settings" && init.method === "PUT")
      return { body: { cancel_deadline_hours: 12 } };
    return undefined;
  });
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
  return calls;
}

describe("AdminSettings", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("changes the cancellation deadline", async () => {
    const calls = setup();
    const user = userEvent.setup();
    const input = await screen.findByRole("spinbutton");
    expect(input).toHaveValue(24);
    expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
    await user.clear(input);
    await user.type(input, "12");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(await screen.findByRole("status")).toHaveTextContent("開始の 12 時間前にしました。");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ cancel_deadline_hours: 12 });
  });

  it("refuses values out of range before calling the api", async () => {
    const calls = setup();
    const user = userEvent.setup();
    const input = await screen.findByRole("spinbutton");
    await user.clear(input);
    await user.type(input, "200");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(screen.getByRole("alert")).toHaveTextContent("0〜168 の整数で入れてください。");
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
});
