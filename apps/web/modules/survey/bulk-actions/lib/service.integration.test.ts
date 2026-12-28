import { createId } from "@paralleldrive/cuid2";
import { beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@formbricks/database";
import { effectivelyWorkspaceVisibleWhere } from "@/lib/survey/visibility/predicate";
import { createSurveys, seedBulkActionFixture } from "./integration-fixture";
import {
  createBulkAction,
  dismissBulkAction,
  getBulkAction,
  listBulkActions,
  markBulkActionSeen,
} from "./service";

let fixture: Awaited<ReturnType<typeof seedBulkActionFixture>>;

const start = (surveyIds: string[], overrides: Partial<Parameters<typeof createBulkAction>[0]> = {}) =>
  createBulkAction({
    workspaceId: fixture.workspaceId,
    requestedById: fixture.userId,
    action: "pause",
    exportFormat: null,
    surveyIds,
    visibleWhere: effectivelyWorkspaceVisibleWhere,
    writableWhere: effectivelyWorkspaceVisibleWhere,
    ...overrides,
  });

const scope = () => ({ workspaceId: fixture.workspaceId, requestedById: fixture.userId });

const finish = (id: string) =>
  prisma.surveyBulkAction.update({ where: { id }, data: { status: "completed", finishedAt: new Date() } });

beforeEach(async () => {
  fixture = await seedBulkActionFixture();
});

describe("bulk survey action service", () => {
  test("two simultaneous starts give one action, and another user is not held up", async () => {
    const surveyIds = await createSurveys(fixture.workspaceId, ["A"]);

    const started = await Promise.all([start(surveyIds), start(surveyIds)]);

    expect(started.filter(Boolean)).toHaveLength(1);
    expect(await start(surveyIds, { requestedById: fixture.otherUserId })).not.toBeNull();

    await finish(started.find(Boolean)!.id);
    expect(await start(surveyIds)).not.toBeNull();
  });

  test("a hidden, a foreign and an unknown id are not found and give away no name", async () => {
    const [visible] = await createSurveys(fixture.workspaceId, ["Visible"]);
    const [hidden] = await createSurveys(fixture.workspaceId, ["Hidden"], { visibility: "restricted" });
    const [foreign] = await createSurveys(fixture.foreignWorkspaceId, ["Foreign"]);
    const unknown = createId();

    const action = await start([visible, hidden, foreign, unknown]);

    const items = await prisma.surveyBulkActionItem.findMany({
      where: { bulkActionId: action!.id },
      orderBy: { position: "asc" },
      select: { surveyId: true, surveyName: true, outcome: true, reason: true },
    });
    expect(items).toEqual([
      { surveyId: visible, surveyName: "Visible", outcome: "pending", reason: null },
      ...[hidden, foreign, unknown].map((surveyId) => ({
        surveyId,
        surveyName: null,
        outcome: "failed",
        reason: "not_found",
      })),
    ]);
  });

  test("a survey the user can only read is skipped by a change, and exported by an export", async () => {
    const surveyIds = await createSurveys(fixture.workspaceId, ["Read only"]);

    const change = await start(surveyIds, { writableWhere: null });
    await finish(change!.id);
    const exported = await start(surveyIds, { action: "export", exportFormat: "json", writableWhere: null });

    expect((await getBulkAction({ ...scope(), id: change!.id }))?.issues).toEqual([
      {
        surveyId: surveyIds[0],
        surveyName: "Read only",
        outcome: "skipped",
        reason: "read_only",
        blockers: null,
      },
    ]);
    expect(
      await prisma.surveyBulkActionItem.count({ where: { bulkActionId: exported!.id, outcome: "pending" } })
    ).toBe(1);
  });

  test("counts what is done and lists what was left out, in the order selected, once finished", async () => {
    const surveyIds = await createSurveys(fixture.workspaceId, ["A", "B", "C", "D"]);
    const action = await start(surveyIds);
    const settle = (index: number, data: object) =>
      prisma.surveyBulkActionItem.update({
        where: { bulkActionId_surveyId: { bulkActionId: action!.id, surveyId: surveyIds[index] } },
        data,
      });
    await settle(0, { outcome: "succeeded" });
    await settle(1, { outcome: "skipped", reason: "not_applicable" });
    await settle(2, {
      outcome: "failed",
      reason: "linked_creatives",
      blockers: { names: ["Banner"], total: 1 },
    });

    expect(await getBulkAction({ ...scope(), id: action!.id })).toMatchObject({
      totalCount: 4,
      doneCount: 3,
      succeededCount: 1,
      issues: [],
    });

    await settle(3, { outcome: "failed", reason: "forbidden" });
    await finish(action!.id);

    const finished = await getBulkAction({ ...scope(), id: action!.id });
    expect(finished).toMatchObject({ doneCount: 4, succeededCount: 1 });
    expect(
      finished?.issues.map(({ surveyName, reason, blockers }) => [surveyName, reason, blockers])
    ).toEqual([
      ["B", "not_applicable", null],
      ["C", "linked_creatives", { names: ["Banner"], total: 1 }],
      ["D", "forbidden", null],
    ]);
  });

  test("another user and another workspace find nothing, and change nothing", async () => {
    const action = await start(await createSurveys(fixture.workspaceId, ["A"]));
    await finish(action!.id);

    for (const foreignScope of [
      { workspaceId: fixture.workspaceId, requestedById: fixture.otherUserId },
      { workspaceId: fixture.foreignWorkspaceId, requestedById: fixture.userId },
    ]) {
      expect(await getBulkAction({ ...foreignScope, id: action!.id })).toBeNull();
      expect(await listBulkActions(foreignScope)).toEqual([]);
      expect(await dismissBulkAction({ ...foreignScope, id: action!.id })).toBe("not_found");
      expect(await markBulkActionSeen({ ...foreignScope, id: action!.id })).toBe("not_found");
    }
    expect(await listBulkActions(scope())).toHaveLength(1);
  });

  test("lists at most 10, newest first, and leaves out dismissed ones", async () => {
    const surveyIds = await createSurveys(fixture.workspaceId, ["A"]);
    const ids: string[] = [];
    for (let index = 0; index < 12; index++) {
      const action = await start(surveyIds);
      await prisma.surveyBulkAction.update({
        where: { id: action!.id },
        data: { status: "completed", createdAt: new Date(Date.UTC(2026, 0, index + 1)) },
      });
      ids.push(action!.id);
    }
    await dismissBulkAction({ ...scope(), id: ids[11] });

    const listed = await listBulkActions(scope());

    expect(listed.map(({ id }) => id)).toEqual(ids.slice(1, 11).reverse());
  });

  test("seen and dismissed are refused while it runs, then keep their first time when repeated", async () => {
    const action = await start(await createSurveys(fixture.workspaceId, ["A"]));
    const target = { ...scope(), id: action!.id };
    expect(await markBulkActionSeen(target)).toBe("running");
    expect(await dismissBulkAction(target)).toBe("running");

    await finish(action!.id);
    const read = () =>
      prisma.surveyBulkAction.findUniqueOrThrow({
        where: { id: action!.id },
        select: { seenAt: true, dismissedAt: true },
      });
    expect(await markBulkActionSeen(target)).toBe("ok");
    expect(await dismissBulkAction(target)).toBe("ok");
    const first = await read();
    expect(await markBulkActionSeen(target)).toBe("ok");
    expect(await dismissBulkAction(target)).toBe("ok");
    expect(first.seenAt).not.toBeNull();
    expect(await read()).toEqual(first);
  });
});
