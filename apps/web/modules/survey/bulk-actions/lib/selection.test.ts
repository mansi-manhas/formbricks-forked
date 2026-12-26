import { describe, expect, test } from "vitest";
import { EMPTY_SELECTION, applyRowSelection, selectionForList, settleSelection } from "./selection";

const ids = (count: number) => Array.from({ length: count }, (_, index) => `survey${index}`);

describe("applyRowSelection", () => {
  test("keeps the order surveys were selected in, and lets go of those unchecked", () => {
    expect(applyRowSelection(["b"], { b: true, a: true })).toEqual(["b", "a"]);
    expect(applyRowSelection(["b", "a"], { a: true, b: false })).toEqual(["a"]);
  });

  test("stops at 100, keeping what was already selected", () => {
    const all = Object.fromEntries(ids(120).map((id) => [id, true]));
    const selected = applyRowSelection(["survey119"], all);
    expect(selected).toHaveLength(100);
    expect(selected[0]).toBe("survey119");
  });
});

describe("selectionForList", () => {
  test("is kept while the same list loads more, and cleared by another filter, search or sort", () => {
    const selection = { listKey: "sort=name", surveyIds: ["a"] };
    expect(selectionForList(selection, "sort=name")).toBe(selection);

    const other = selectionForList(selection, "sort=createdAt");
    expect(other.surveyIds).toEqual([]);
    expect(selectionForList(other, "sort=name").surveyIds).toEqual([]);
    expect(EMPTY_SELECTION.surveyIds).toEqual([]);
  });
});

describe("settleSelection", () => {
  test("keeps failed surveys and those selected since, and lets the rest go", () => {
    expect(
      settleSelection(
        ["done", "skipped", "failed", "selected-since"],
        ["done", "skipped", "failed"],
        [
          { surveyId: "skipped", outcome: "skipped" },
          { surveyId: "failed", outcome: "failed" },
        ]
      )
    ).toEqual(["failed", "selected-since"]);
  });
});
