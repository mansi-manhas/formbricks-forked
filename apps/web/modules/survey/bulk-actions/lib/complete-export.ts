import "server-only";
import { prisma } from "@formbricks/database";
import { type TSurveyBulkActionJobData, enqueueSurveyBulkActionNotifyJob } from "@formbricks/jobs";
import { logger } from "@formbricks/logger";
import { deleteFile } from "@formbricks/storage";
import { loggableError } from "@/lib/utils/loggable-error";
import { BULK_EXPORT_TTL_MS } from "./constants";
import { type TBulkActionErrorCode, failBulkAction } from "./fail-bulk-action";
import { type TBulkExport } from "./run-export";
import { buildBulkExportStorageKey } from "./storage-key";

/** The parts of a bulk export that other actions do not have: its file, how it ends, and who hears of it. */

/**
 * Makes an export start from the first survey, because a half-made file cannot be continued. Its key is
 * stored before anything is written, so a file left by a crash can be found and deleted. Answers null when
 * another worker has taken over.
 */
export const beginExport = async ({
  bulkActionId,
  workspaceId,
  dispatchCount,
}: TSurveyBulkActionJobData): Promise<string | null> => {
  const storageKey = buildBulkExportStorageKey({ workspaceId, bulkActionId });
  const running = { id: bulkActionId, workspaceId, dispatchCount, status: "running" } as const;
  const claimed = await prisma.surveyBulkAction.updateMany({ where: running, data: { storageKey } });
  if (claimed.count === 0) return null;
  // A survey without a name was never the requester's to see, and was settled when the export was stored.
  await prisma.surveyBulkActionItem.updateMany({
    where: { bulkActionId, bulkAction: running, surveyName: { not: null } },
    data: { outcome: "pending", reason: null, finishedAt: null },
  });
  return storageKey;
};

/** Gives the page 30 seconds to report the result as seen. The reconcile job catches a lost one. */
const queueNotification = async ({ bulkActionId, workspaceId }: TSurveyBulkActionJobData): Promise<void> => {
  try {
    await enqueueSurveyBulkActionNotifyJob({ bulkActionId, workspaceId });
  } catch (error) {
    logger.warn({ bulkActionId, err: loggableError(error) }, "Failed to queue bulk export notification");
  }
};

const deleteExportFile = async (data: TSurveyBulkActionJobData): Promise<void> => {
  const { bulkActionId, workspaceId } = data;
  const deleted = await deleteFile(buildBulkExportStorageKey({ workspaceId, bulkActionId }));
  // The key stays when the delete failed, so the reconcile job tries again.
  if (!deleted.ok) return;
  await prisma.surveyBulkAction.updateMany({
    where: { id: bulkActionId, workspaceId, status: "failed" },
    data: { storageKey: null },
  });
};

export const failExport = async (
  data: TSurveyBulkActionJobData,
  exportFile: TBulkExport,
  errorCode: TBulkActionErrorCode
): Promise<void> => {
  await exportFile.discard();
  await failBulkAction(data, errorCode);
  const row = await prisma.surveyBulkAction.findFirst({
    where: { id: data.bulkActionId, workspaceId: data.workspaceId },
    select: { status: true, dispatchCount: true },
  });
  // Another worker took over: the export and its file are its own now.
  if (row && (row.status !== "failed" || row.dispatchCount !== data.dispatchCount)) return;
  await deleteExportFile(data);
  await exportFile.recordAudits("failed");
  await queueNotification(data);
};

/** Stores the file and offers it. The requester is emailed later, unless the page shows the result first. */
export const completeExport = async (
  data: TSurveyBulkActionJobData,
  exportFile: TBulkExport
): Promise<void> => {
  const { bulkActionId, workspaceId, dispatchCount } = data;
  if (exportFile.hasStopped()) throw new Error("Bulk export upload stopped");
  const exportedCount = await prisma.surveyBulkActionItem.count({
    where: { bulkActionId, outcome: "succeeded" },
  });
  if (exportedCount === 0) return failExport(data, exportFile, "nothing_exported");

  await exportFile.finish();

  const finishedAt = new Date();
  const completed = await prisma.surveyBulkAction.updateMany({
    where: { id: bulkActionId, workspaceId, dispatchCount, status: "running" },
    data: {
      status: "completed",
      finishedAt,
      expiresAt: new Date(finishedAt.getTime() + BULK_EXPORT_TTL_MS),
    },
  });
  if (completed.count > 0) {
    await exportFile.recordAudits("exported");
    await queueNotification(data);
    return;
  }

  // Given up or deleted meanwhile, so nothing points at the file. A new worker's file has the same key.
  const row = await prisma.surveyBulkAction.findFirst({
    where: { id: bulkActionId, workspaceId },
    select: { status: true },
  });
  if (!row || row.status === "failed") await deleteExportFile(data);
};
