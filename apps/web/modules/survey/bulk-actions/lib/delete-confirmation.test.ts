import { describe, expect, test } from "vitest";
import { isDeleteConfirmed } from "./delete-confirmation";

describe("isDeleteConfirmed", () => {
  test("only the number of surveys to delete unlocks it", () => {
    expect(isDeleteConfirmed("4", 4)).toBe(true);
    expect(isDeleteConfirmed(" 4 ", 4)).toBe(true);
    for (const typed of ["", "5", "4.0", "04", "4e0", "four"]) {
      expect(isDeleteConfirmed(typed, 4)).toBe(false);
    }
  });

  test("nothing to delete can never be confirmed", () => {
    expect(isDeleteConfirmed("0", 0)).toBe(false);
  });
});
