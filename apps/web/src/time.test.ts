import { describe, expect, it } from "vitest";

import {
  formatDate,
  formatTime,
  formatTimeRange,
  jstInputToApiTime,
  jstDateKey,
  startOfJstWeek,
  toApiTime,
} from "./time";

describe("time", () => {
  it("formats an instant in Japan time", () => {
    // 15:30 UTC は、翌日の 0:30（日本時間）
    const date = new Date("2026-12-17T15:30:00Z");
    expect(jstDateKey(date)).toBe("2026-12-18");
    expect(formatDate(date)).toBe("12月18日（金）");
    expect(formatTime(date)).toBe("00:30");
  });

  it("formats a time range", () => {
    expect(formatTimeRange("2026-12-18T09:00:00Z", "2026-12-18T10:30:00Z")).toBe("18:00〜19:30");
  });

  it("truncates to the minute for the api", () => {
    expect(toApiTime(new Date("2026-12-17T15:30:42.123Z"))).toBe("2026-12-17T15:30:00Z");
  });

  it.each([
    ["2026-12-17T03:00:00Z", "2026-12-13T15:00:00.000Z"], // 木曜日の昼 → 月曜日の 0 時
    ["2026-12-13T15:00:00Z", "2026-12-13T15:00:00.000Z"], // 月曜日の 0 時ちょうど
    ["2026-12-13T14:59:00Z", "2026-12-06T15:00:00.000Z"], // 日曜日の 23:59 は前の週
  ])("finds the Monday of the week of %s", (input, monday) => {
    expect(startOfJstWeek(new Date(input)).toISOString()).toBe(monday);
  });
});

describe("jstInputToApiTime", () => {
  it("converts Japan time inputs to UTC", () => {
    expect(jstInputToApiTime("2026-12-18", "18:00")).toBe("2026-12-18T09:00:00Z");
    expect(jstInputToApiTime("2026-12-18", "08:30")).toBe("2026-12-17T23:30:00Z");
  });

  it("rejects incomplete inputs", () => {
    expect(jstInputToApiTime("", "18:00")).toBeNull();
    expect(jstInputToApiTime("2026-12-18", "")).toBeNull();
  });
});
