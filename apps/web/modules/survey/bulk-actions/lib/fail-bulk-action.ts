import "server-only";
import { prisma } from "@formbricks/database";
import { BULK_ACTION_ACTIVE_STATUSES } from "./types";

export type TBulkActionErrorCode =
  | "enqueue_failed"
  | "interrupted"
  | "requester_gone"
  | "unexpected"
  | "unsupported_action";

/**
 * Gives up an action that has not finished, unless it was dispatched again since. The surveys it did not
 * reach are `interrupted`; those it did keep their outcome.
 */
export const failBulkAction = async (
  {
    bulkActionId,
    workspaceId,
    dispatchCount,
  }: {
    bulkActionId: string;
    workspaceId: string;
    dispatchCount: number;
  },
  errorCode: TBulkActionErrorCode
): Promise<void> => {
  const finishedAt = new Date();
  await prisma.$transaction(async (tx) => {
    const failed = await tx.surveyBulkAction.updateMany({
      where: {
        id: bulkActionId,
        workspaceId,
        dispatchCount,
        status: { in: [...BULK_ACTION_ACTIVE_STATUSES] },
      },
      data: { status: "failed", errorCode, finishedAt },
    });
    if (failed.count === 0) return;
    await tx.surveyBulkActionItem.updateMany({
      where: { bulkActionId, outcome: { in: ["pending", "running"] } },
      data: { outcome: "failed", reason: "interrupted", finishedAt },
    });
  });
};
