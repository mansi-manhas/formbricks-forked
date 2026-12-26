import { prisma } from "@/lib/__mocks__/database";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { sendSurveyBulkExportFailedEmail, sendSurveyBulkExportReadyEmail } from "@/modules/email";
import { notifyBulkExportRequester } from "./notify-requester";

vi.mock("server-only", () => ({}));
vi.mock("@/modules/email", () => ({
  sendSurveyBulkExportReadyEmail: vi.fn(),
  sendSurveyBulkExportFailedEmail: vi.fn(),
}));

const target = { bulkActionId: "bulk-1", workspaceId: "ws-1" };
const requester = { id: "user-1", email: "lead@example.com", locale: "de-DE", isActive: true };

/** Stands in for the row, so a claim only goes through while the row still meets it. */
let row: {
  status: string;
  seenAt: Date | null;
  notifiedAt: Date | null;
  expiresAt: Date | null;
  requestedBy: typeof requester | null;
};

interface TClaim {
  where: {
    id: string;
    workspaceId: string;
    action: string;
    status: { in: string[] };
    seenAt?: null;
    notifiedAt?: null;
  };
  data: { notifiedAt: Date };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(sendSurveyBulkExportReadyEmail).mockResolvedValue(true);
  vi.mocked(sendSurveyBulkExportFailedEmail).mockResolvedValue(true);
  row = {
    status: "completed",
    seenAt: null,
    notifiedAt: null,
    // Half past nine in the evening in UTC is already the next day in Riyadh.
    expiresAt: new Date("2026-12-27T21:30:00.000Z"),
    requestedBy: requester,
  };
  prisma.surveyBulkAction.updateMany.mockImplementation((({ where, data }: TClaim) => {
    const isClaimable =
      where.id === target.bulkActionId &&
      where.workspaceId === target.workspaceId &&
      where.action === "export" &&
      where.status.in.includes(row.status) &&
      (!("seenAt" in where) || row.seenAt === where.seenAt) &&
      (!("notifiedAt" in where) || row.notifiedAt === where.notifiedAt);
    if (isClaimable) Object.assign(row, data);
    return Promise.resolve({ count: isClaimable ? 1 : 0 });
  }) as never);
  prisma.surveyBulkAction.findFirst.mockImplementation((() =>
    Promise.resolve({
      ...row,
      totalCount: 5,
      workspace: { organization: { id: "org-1", displayTimeZone: "Asia/Riyadh" } },
    })) as never);
  prisma.surveyBulkActionItem.count.mockResolvedValue(3);
});

describe("bulk export notification", () => {
  test("emails the requester in their language, with the expiry in the organization's time zone", async () => {
    await notifyBulkExportRequester(target);

    expect(sendSurveyBulkExportReadyEmail).toHaveBeenCalledExactlyOnceWith({
      userId: "user-1",
      email: "lead@example.com",
      locale: "de-DE",
      organizationId: "org-1",
      bulkActionId: "bulk-1",
      exportedCount: 3,
      missingCount: 2,
      expiryDate: expect.stringMatching(/28\. Dezember 2026.*00:30/),
    });
  });

  test("sends nothing once the page has shown the result", async () => {
    row.seenAt = new Date();
    await notifyBulkExportRequester(target);
    expect(sendSurveyBulkExportReadyEmail).not.toHaveBeenCalled();
  });

  test("sends one email when it runs twice", async () => {
    await Promise.all([notifyBulkExportRequester(target), notifyBulkExportRequester(target)]);
    expect(sendSurveyBulkExportReadyEmail).toHaveBeenCalledTimes(1);
  });

  test("says when the export failed", async () => {
    row.status = "failed";
    await notifyBulkExportRequester(target);
    expect(sendSurveyBulkExportReadyEmail).not.toHaveBeenCalled();
    expect(sendSurveyBulkExportFailedEmail).toHaveBeenCalledExactlyOnceWith({
      userId: "user-1",
      email: "lead@example.com",
      locale: "de-DE",
      organizationId: "org-1",
      workspaceId: "ws-1",
    });
  });

  test.each([
    ["is gone", null],
    ["was deactivated", { ...requester, isActive: false }],
  ])("sends nothing when the requester %s", async (_label, requestedBy) => {
    row.requestedBy = requestedBy;
    await notifyBulkExportRequester(target);
    expect(sendSurveyBulkExportReadyEmail).not.toHaveBeenCalled();
  });

  test("does not fail the finished export without SMTP, or when the mail server refuses", async () => {
    vi.mocked(sendSurveyBulkExportReadyEmail).mockResolvedValueOnce(false);
    await expect(notifyBulkExportRequester(target)).resolves.toBeUndefined();
    row.notifiedAt = null;
    vi.mocked(sendSurveyBulkExportReadyEmail).mockRejectedValueOnce(new Error("refused"));
    await expect(notifyBulkExportRequester(target)).resolves.toBeUndefined();
  });
});
