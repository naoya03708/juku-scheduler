import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { App } from "../../App";
import { AuthProvider } from "../../auth";
import { mockApi } from "../../test-api";

describe("TeacherSubjects", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists my subjects and marks inactive ones", async () => {
    const calls = mockApi((url) => {
      if (url.pathname === "/api/me")
        return {
          body: { id: 2, email: "t@example.com", name: "山田", role: "teacher", active: true },
        };
      if (url.pathname === "/api/teachers/2/subjects")
        return {
          body: [
            { id: 1, name: "数学", active: true },
            { id: 5, name: "理科", active: false },
          ],
        };
      if (url.pathname === "/api/slots") return { body: { items: [], next_cursor: null } };
      return undefined;
    });
    render(
      <MemoryRouter initialEntries={["/subjects"]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText("数学")).toBeInTheDocument();
    expect(screen.getByText("休止中（授業枠を作れません）")).toBeInTheDocument();
    expect(calls.some((c) => c.url.pathname === "/api/teachers/2/subjects")).toBe(true);
  });
});
