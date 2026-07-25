import { describe, expect, it } from "vitest";
import { validateExperienceInput } from "./validation";

const valid = {
  countryCode: "et",
  dishName: "Doro wat",
  restaurant: "",
  visitedOn: "2026-07-24",
  rating: null,
  notes: "",
};

describe("experience validation", () => {
  it("normalizes a valid meal", () => {
    expect(validateExperienceInput(valid)).toMatchObject({
      countryCode: "ET",
      dishName: "Doro wat",
      rating: null,
    });
  });

  it("rejects an impossible calendar date", () => {
    expect(() => validateExperienceInput({ ...valid, visitedOn: "2026-02-30" })).toThrow("valid visit date");
  });

  it("allows no rating but rejects an invalid one", () => {
    expect(validateExperienceInput(valid).rating).toBeNull();
    expect(() => validateExperienceInput({ ...valid, rating: 6 })).toThrow("1 to 5");
  });
});
