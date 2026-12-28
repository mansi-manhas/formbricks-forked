import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prisma } from "@formbricks/database";
import { logger } from "@formbricks/logger";
import {
  type TV3AuditQueue,
  buildV3AuditLog,
  queueV3AuditLog,
  recordV3AuditOutcome,
} from "@/app/api/v3/lib/audit";
import type { TV3AuditLog, TV3Authentication } from "@/app/api/v3/lib/types";
import { can } from "@/lib/authorization";
import { queueAuditEventWithoutRequest } from "@/modules/ee/audit-logs/lib/handler";
import type { TAuditAction } from "@/modules/ee/audit-logs/types/audit-log";
import { MAX_BULK_ACTION_BLOCKERS } from "./constants";
import type { TBulkActionRunnerItem } from "./item-runners";
import type { TSurveyBulkActionItemResult } from "./types";

interface TSurveyOperationParams {
  surveyId: string;
  authentication: TV3Authentication;
  requestId: string;
  instance: string;
  auditLog: TV3AuditLog | undefined;
  queueAudit: TV3AuditQueue;
}

const ZLinkedCreativesProblem = z.object({
  code: z.literal("survey_has_linked_creatives"),
  details: z.object({ creatives: z.array(z.object({ name: z.string() })) }),
});

/** The operations answer 403 for a survey the user cannot change and for one they cannot see. */
const explainForbidden = async ({
  surveyId,
  workspaceId,
  authentication,
}: TBulkActionRunnerItem): Promise<"forbidden" | "not_found"> => {
  const survey = await prisma.survey.findFirst({
    where: { id: surveyId, workspaceId },
    select: { id: true },
  });
  if (!survey || !("user" in authentication)) return "not_found";
  const isVisible = await can({ type: "user", id: authentication.user.id }, "survey.read", {
    type: "survey",
    id: surveyId,
  });
  return isVisible ? "forbidden" : "not_found";
};

const toItemResult = async (
  item: TBulkActionRunnerItem,
  response: Response
): Promise<TSurveyBulkActionItemResult> => {
  if (response.ok) return { outcome: "succeeded" };
  // A server fault may pass, so it goes to the job's retry.
  if (response.status >= 500) throw new Error(`Survey operation answered ${response.status.toString()}`);
  if (response.status === 403) return { outcome: "failed", reason: await explainForbidden(item) };
  if (response.status === 409) {
    const problem: unknown = await response.json();
    const linked = ZLinkedCreativesProblem.safeParse(problem);
    if (!linked.success) return { outcome: "failed", reason: "changed" };
    const names = linked.data.details.creatives.map(({ name }) => name);
    return {
      outcome: "failed",
      reason: "linked_creatives",
      blockers: { names: names.slice(0, MAX_BULK_ACTION_BLOCKERS), total: names.length },
    };
  }
  logger.error(
    { bulkActionId: item.bulkActionId, surveyId: item.surveyId, statusCode: response.status },
    "Bulk survey action was refused for a survey"
  );
  return { outcome: "failed", reason: "unexpected" };
};

/**
 * Runs the operation the row menu calls, as the requester, and leaves the audit record its route would.
 * No request exists here, so the record goes out without one: Next's `after()` would drop it.
 */
export const runSurveyOperation = async (
  item: TBulkActionRunnerItem,
  auditAction: TAuditAction,
  operation: (params: TSurveyOperationParams) => Promise<Response>,
  queueAudit: TV3AuditQueue = queueAuditEventWithoutRequest
): Promise<TSurveyBulkActionItemResult> => {
  const { surveyId, bulkActionId, authentication } = item;
  const requestId = randomUUID();
  const instance = `/api/v3/surveys/${surveyId}`;
  const auditLog = buildV3AuditLog(authentication, auditAction, "survey", instance);
  // A refusal comes before the operation names its target, and here the record would not say which it was.
  if (auditLog) auditLog.targetId = surveyId;

  const log = logger.withContext({ requestId, surveyId, bulkActionId });
  try {
    const response = await operation({
      surveyId,
      authentication,
      requestId,
      instance,
      auditLog,
      queueAudit,
    });
    recordV3AuditOutcome(auditLog, response, requestId);
    return await toItemResult(item, response);
  } finally {
    await queueV3AuditLog(auditLog, requestId, log, queueAudit);
  }
};
