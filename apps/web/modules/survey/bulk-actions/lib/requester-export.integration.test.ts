import { beforeEach, describe, expect, test } from "vitest";
import { prisma } from "@formbricks/database";
import { synchronizeAuthzedIntegrationFixture } from "@/integration/authzed";
import { sessionOf } from "@/integration/dashboards-fixture";
import { getRequesterExport } from "./requester-export";
import { seedRunnerFixture } from "./runner-fixture";

let fixture: Awaited<ReturnType<typeof seedRunnerFixture>>;
let id: string;

const HOUR = 60 * 60_000;
const update = (data: Parameters<typeof prisma.surveyBulkAction.update>[0]["data"]) =>
  prisma.surveyBulkAction.update({ where: { id }, data });
const open = (userId = fixture.users.viewer) => getRequesterExport(id, sessionOf(userId));

beforeEach(async () => {
  fixture = await seedRunnerFixture();
  const started = await fixture.start("export", await fixture.createSurveys([{}, {}]), {
    requestedById: fixture.users.viewer,
    exportFormat: "json",
  });
  id = started.bulkActionId;
  await prisma.surveyBulkActionItem.updateMany({
    where: { bulkActionId: id, position: 0 },
    data: { outcome: "succeeded" },
  });
  await update({ status: "completed", storageKey: "key", expiresAt: new Date(Date.now() + HOUR) });
});

describe("the export behind an emailed link", () => {
  test("shows only to the member who started it, not even to an owner", async () => {
    expect(await open()).toMatchObject({ id, status: "ready", exportedCount: 1 });
    expect(await open(fixture.users.owner)).toBeNull();
    expect(await open(fixture.users.editor)).toBeNull();
  });

  test("is gone for a requester who lost access to the workspace", async () => {
    await prisma.teamUser.deleteMany({ where: { userId: fixture.users.viewer } });
    await synchronizeAuthzedIntegrationFixture();
    expect(await open()).toBeNull();
  });

  test("says when it expired, failed or is not finished", async () => {
    await update({ expiresAt: new Date(Date.now() - 1) });
    expect((await open())?.status).toBe("expired");
    await update({ status: "failed", expiresAt: null, storageKey: null });
    expect((await open())?.status).toBe("failed");
    await update({ status: "running" });
    expect((await open())?.status).toBe("not_ready");
  });
});
