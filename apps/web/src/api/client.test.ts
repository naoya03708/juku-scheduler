import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, setDevEmail } from "./client";

function respond(status: number, body: unknown) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
}

describe("api client", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    localStorage.clear();
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("returns the parsed body", async () => {
    fetchMock.mockResolvedValue(respond(200, { id: 1 }));
    await expect(api.get<{ id: number }>("/api/me")).resolves.toEqual({ id: 1 });
  });

  it("sends JSON bodies with a content type", async () => {
    fetchMock.mockResolvedValue(respond(201, {}));
    await api.post("/api/subjects", { name: "Math" });
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/subjects");
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"name":"Math"}');
    expect(init.headers).toMatchObject({ "content-type": "application/json" });
  });

  it("turns the API error format into an ApiError", async () => {
    fetchMock.mockResolvedValue(respond(409, { code: "slot_overlap", message: "overlaps" }));
    const error = await api.get("/api/slots").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: "slot_overlap", message: "overlaps" });
  });

  it("falls back to a generic error when the body is not JSON", async () => {
    fetchMock.mockResolvedValue(respond(502, "<html>bad gateway</html>"));
    const error = await api.get("/api/me").catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: "error" });
  });

  it("sends the dev email header only when one is set (dev builds)", async () => {
    fetchMock.mockImplementation(() => Promise.resolve(respond(200, {})));
    await api.get("/api/me");
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].headers).not.toHaveProperty(
      "x-dev-email",
    );

    setDevEmail("stu@example.com");
    await api.get("/api/me");
    expect((fetchMock.mock.calls[1] as [string, RequestInit])[1].headers).toMatchObject({
      "x-dev-email": "stu@example.com",
    });
  });
});
