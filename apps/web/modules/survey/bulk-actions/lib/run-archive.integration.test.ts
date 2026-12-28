import { beforeEach, describe, expect, test, vi } from "vitest";
import { prisma } from "@formbricks/database";
import { queueAuditEventWithoutRequest } from "@/modules/ee/audit-logs/lib/handler";
import { seedRunnerFixture } from "./runner-fixture";

vi.mock("@/modules/ee/audit-logs/lib/handler", () => ({
  queueAuditEvent: vi.fn(() => Promise.reject(new Error("no request"))),
  queueAuditEventWithoutRequest: vi.fn(() => Promise.resolve()),
}));

let fixture: Awaited<ReturnType<typeof seedRunnerFixture>>;

beforeEach(async () => {
  fixture = await seedRunnerFixture();
  vi.mocked(queueAuditEventWithoutRequest).mockClear();
});

describe("bulk archive", () => {
  test("archives, pauses what was Active, and records only the surveys it changed", async () => {
    const [active, draft, archived] = await fixture.createSurveys([
      { status: "inProgress" },
      { status: "draft" },
      { status: "paused", archivedAt: new Date("2026-12-01") },
    ]);

    const items = await fixture.work(await fixture.start("archive", [active, draft, archived]));

    expect(items.map(({ outcome, reason }) => [outcome, reason])).toEqual([
      ["succeeded", null],
      ["succeeded", null],
      ["skipped", "already_archived"],
    ]);
    const surveys = await prisma.survey.findMany({
      where: { id: { in: [active, draft] } },
      select: { id: true, status: true, archivedAt: true },
    });
    expect(surveys.every(({ archivedAt }) => archivedAt !== null)).toBe(true);
    expect(surveys.find(({ id }) => id === active)?.status).toBe("paused");
    const records = vi.mocked(queueAuditEventWithoutRequest).mock.calls.map(([event]) => event);
    expect(records).toHaveLength(2);
    expect(records.map(({ action, targetId }) => [action, targetId])).toEqual(
      expect.arrayContaining([
        ["archived", active],
        ["archived", draft],
      ])
    );
  });
});
