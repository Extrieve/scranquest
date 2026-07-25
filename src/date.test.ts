import { describe, expect, it } from "vitest";
import { formatVisitDate, todayLocal } from "./date";

describe("local dates", () => {
  it("does not shift the selected day through UTC", () => {
    const lateEvening = new Date(2026, 6, 24, 23, 55);
    expect(todayLocal(lateEvening)).toBe("2026-07-24");
  });

  it("formats a date-only value without changing its day", () => {
    expect(formatVisitDate("2026-07-24")).toContain("24");
  });
});
