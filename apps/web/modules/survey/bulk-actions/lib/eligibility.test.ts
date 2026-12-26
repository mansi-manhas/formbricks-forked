import { describe, expect, test } from "vitest";
import { getBulkActionSkipReason, planBulkAction } from "./eligibility";
import type { TSurveyBulkActionKind } from "./types";

const draft = { status: "draft", archivedAt: null } as const;
const active = { status: "inProgress", archivedAt: null } as const;
const paused = { status: "paused", archivedAt: null } as const;
const scheduled = { status: "paused", archivedAt: null, publishOn: "2027-01-01T00:00:00.000Z" } as const;
const closed = { status: "completed", archivedAt: null } as const;
const archived = { status: "inProgress", archivedAt: "2026-12-01T00:00:00.000Z" } as const;

const surveys = { draft, active, paused, scheduled, closed, archived };
type TCase = keyof typeof surveys;

const eligible: Record<TSurveyBulkActionKind, TCase[]> = {
  pause: ["active", "closed"],
  close: ["active", "paused", "scheduled"],
  archive: ["draft", "active", "paused", "scheduled", "closed"],
  delete: ["draft", "active", "paused", "scheduled", "closed", "archived"],
  export: ["draft", "active", "paused", "scheduled", "closed", "archived"],
};

describe("getBulkActionSkipReason", () => {
  test.each(Object.entries(eligible) as [TSurveyBulkActionKind, TCase[]][])(
    "%s applies to exactly the surveys the spec names",
    (action, expected) => {
      const applies = (Object.keys(surveys) as TCase[]).filter(
        (name) => getBulkActionSkipReason(action, surveys[name], true) === null
      );
      expect(applies).toEqual(expected);
    }
  );

  test.each(["pause", "close", "archive"] as const)("%s names an archived survey as archived", (action) => {
    expect(getBulkActionSkipReason(action, archived, true)).toBe("already_archived");
  });

  test("a status that does not allow the action is not applicable", () => {
    expect(getBulkActionSkipReason("pause", draft, true)).toBe("not_applicable");
    expect(getBulkActionSkipReason("close", closed, true)).toBe("not_applicable");
  });

  test.each(["pause", "close", "archive", "delete"] as const)("%s skips a read-only survey", (action) => {
    expect(getBulkActionSkipReason(action, active, false)).toBe("read_only");
  });

  test("a read-only survey can be exported", () => {
    expect(getBulkActionSkipReason("export", active, false)).toBeNull();
  });
});

describe("planBulkAction", () => {
  const survey = (id: string, overrides = {}) => ({
    id,
    name: id,
    status: "inProgress" as const,
    archivedAt: null,
    canWrite: true,
    ...overrides,
  });

  test("splits the selection into what changes and what is skipped, with the reason", () => {
    const activeSurvey = survey("active");
    const pausedSurvey = survey("paused", { status: "paused" });
    const readOnly = survey("readOnly", { canWrite: false });
    expect(planBulkAction("pause", [activeSurvey, pausedSurvey, readOnly])).toEqual({
      affected: [activeSurvey],
      skipped: [
        { survey: pausedSurvey, reason: "not_applicable" },
        { survey: readOnly, reason: "read_only" },
      ],
      unavailableReason: null,
    });
  });

  test("is unavailable when no survey is affected, and names the reason all of them share", () => {
    const readOnly = survey("a", { canWrite: false });
    const archivedSurvey = survey("b", { archivedAt: "2026-12-01" });
    expect(planBulkAction("pause", [readOnly]).unavailableReason).toBe("read_only");
    expect(planBulkAction("archive", [archivedSurvey]).unavailableReason).toBe("already_archived");
    expect(planBulkAction("pause", [readOnly, archivedSurvey]).unavailableReason).toBe("not_applicable");
  });
});
