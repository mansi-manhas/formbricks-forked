import "server-only";
import { prisma } from "@formbricks/database";
import type { JobHandler, TSurveyBulkActionNotifyJobData } from "@formbricks/jobs";
import { logger } from "@formbricks/logger";
import { ZUserLocale } from "@formbricks/types/user";
import { loggableError } from "@/lib/utils/loggable-error";
import { sendSurveyBulkExportFailedEmail, sendSurveyBulkExportReadyEmail } from "@/modules/email";
import { formatExportExpiry } from "./export-expiry";

/**
 * Emails the user how their export ended, unless a page has already shown them. The row is claimed before
 * sending, so there is one email at most: one that cannot be sent is logged, and the Survey list still offers
 * the download.
 */
export const notifyBulkExportRequester = async ({
  bulkActionId,
  workspaceId,
}: TSurveyBulkActionNotifyJobData): Promise<void> => {
  const claimed = await prisma.surveyBulkAction.updateMany({
    where: {
      id: bulkActionId,
      workspaceId,
      action: "export",
      status: { in: ["completed", "failed"] },
      seenAt: null,
      notifiedAt: null,
    },
    data: { notifiedAt: new Date() },
  });
  if (claimed.count === 0) return;

  try {
    const [row, exportedCount] = await Promise.all([
      prisma.surveyBulkAction.findFirst({
        where: { id: bulkActionId, workspaceId },
        select: {
          status: true,
          totalCount: true,
          expiresAt: true,
          requestedBy: { select: { id: true, email: true, locale: true, isActive: true } },
          workspace: { select: { organization: { select: { id: true, displayTimeZone: true } } } },
        },
      }),
      prisma.surveyBulkActionItem.count({ where: { bulkActionId, outcome: "succeeded" } }),
    ]);
    if (!row?.requestedBy?.isActive) return;

    const { organization } = row.workspace;
    const locale = ZUserLocale.catch("en-US").parse(row.requestedBy.locale);
    const recipient = {
      userId: row.requestedBy.id,
      email: row.requestedBy.email,
      locale,
      organizationId: organization.id,
    };
    const isSent =
      row.status === "completed" && row.expiresAt
        ? await sendSurveyBulkExportReadyEmail({
            ...recipient,
            bulkActionId,
            exportedCount,
            missingCount: row.totalCount - exportedCount,
            expiryDate: formatExportExpiry(row.expiresAt, locale, organization.displayTimeZone),
          })
        : await sendSurveyBulkExportFailedEmail({ ...recipient, workspaceId });
    if (!isSent) logger.info({ bulkActionId }, "Bulk export email not sent: SMTP is not configured");
  } catch (error) {
    logger.error({ bulkActionId, err: loggableError(error) }, "Failed to send bulk export email");
  }
};

export const processBulkExportNotifyJob: JobHandler<TSurveyBulkActionNotifyJobData> = (data) =>
  notifyBulkExportRequester(data);
