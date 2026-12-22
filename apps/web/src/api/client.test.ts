import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, errorMessage, fetchAllPages, setDevEmail } from "./client";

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

  it("follows the cursor until the last page", async () => {
    fetchMock
      .mockResolvedValueOnce(respond(200, { items: [1, 2], next_cursor: "c1" }))
      .mockResolvedValueOnce(respond(200, { items: [3], next_cursor: null }));
    await expect(fetchAllPages<number>("/api/slots", { subject_id: 2 })).resolves.toEqual([
      1, 2, 3,
    ]);
    const paths = fetchMock.mock.calls.map((call) => (call as [string])[0]);
    expect(paths).toEqual([
      "/api/slots?limit=100&subject_id=2",
      "/api/slots?limit=100&subject_id=2&cursor=c1",
    ]);
  });

  it("explains known error codes in Japanese", () => {
    expect(errorMessage(new ApiError(409, "time_conflict", "x"))).toBe(
      "同じ時間に、別の予約があります。",
    );
    expect(errorMessage(new Error("network"))).toMatch(/もう一度/);
  });

  it("names the fields of an invalid request", () => {
    const invalid = (message: string) => new ApiError(422, "invalid_request", message);
    expect(errorMessage(invalid("invalid fields: email, name"))).toBe(
      "入力の内容を確かめてください（メールアドレス、名前）。",
    );
    expect(errorMessage(invalid("invalid fields: body"))).toBe("入力の内容を確かめてください。");
  });
});
