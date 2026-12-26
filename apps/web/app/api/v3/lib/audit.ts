import { logger } from "@formbricks/logger";
import { buildAuditLogBaseObject } from "@/app/lib/api/with-api-logging";
import { loggableError } from "@/lib/utils/loggable-error";
import { type TAuditEventInput, queueAuditEvent } from "@/modules/ee/audit-logs/lib/handler";
import { TAuditAction, TAuditTarget } from "@/modules/ee/audit-logs/types/audit-log";
import type { TV3AuditLog, TV3Authentication } from "./types";

export function buildV3AuditLog(
  authentication: TV3Authentication,
  action?: TAuditAction,
  targetType?: TAuditTarget,
  apiUrl?: string,
  /** A pre-login route (`auth: "none"`) that audits a change made with a link's token, actor unknown. */
  anonymous = false
): TV3AuditLog | undefined {
  if ((!authentication && !anonymous) || !action || !targetType || !apiUrl) {
    return undefined;
  }

  const auditLog = buildAuditLogBaseObject(action, targetType, apiUrl);
  if (!authentication) {
    // The person holding the link, who is not signed in: a user, not an API key, but not one we can name.
    auditLog.userType = "user";
    return auditLog;
  }

  if ("user" in authentication && authentication.user?.id) {
    auditLog.userId = authentication.user.id;
    auditLog.userType = "user";
  } else if ("apiKeyId" in authentication) {
    auditLog.userId = authentication.apiKeyId;
    auditLog.userType = "api";
    auditLog.organizationId = authentication.organizationId;
  }

  return auditLog;
}

const SKIPPED_AUDIT_LOGS = new WeakSet<TV3AuditLog>();

/**
 * Mark a request's audit entry as not worth recording, for an operation that turned out to change
 * nothing it promises to audit — a visibility no-op (ENG-3282, contract §3). Only a successful no-op
 * should ever be skipped; a refusal stays audited as a failure. Two exceptions are the route's own
 * rate-limit refusals: a pre-login route's, which has no actor, and an authenticated operation's, which
 * the limiter already logs and which would carry no target to attribute it to. Auditing them would only
 * add unbound rows.
 */
export function skipV3AuditLog(auditLog: TV3AuditLog | undefined): void {
  if (auditLog) SKIPPED_AUDIT_LOGS.add(auditLog);
}

/** Marks the audit entry for the outcome of the operation: a success, or the request id as the event id. */
export function recordV3AuditOutcome(
  auditLog: TV3AuditLog | undefined,
  response: Response,
  requestId: string
): void {
  if (!auditLog) return;
  if (response.ok) {
    auditLog.status = "success";
  } else {
    auditLog.eventId = requestId;
  }
}

/** Where an operation's audit entries go. */
export type TV3AuditQueue = (event: TAuditEventInput) => Promise<void>;

/**
 * `queue` is for work outside a request, such as a job: the default waits for the response with Next's
 * `after()`, which throws there, and the entry would be lost. Pass `queueAuditEventWithoutRequest`.
 */
export async function queueV3AuditLog(
  auditLog: TV3AuditLog | undefined,
  requestId: string,
  log: ReturnType<typeof logger.withContext>,
  queue: TV3AuditQueue = queueAuditEvent
): Promise<void> {
  if (!auditLog || SKIPPED_AUDIT_LOGS.has(auditLog)) {
    return;
  }

  try {
    await queue({
      ...auditLog,
      ...(auditLog.status === "failure" ? { eventId: auditLog.eventId ?? requestId } : {}),
    });
  } catch (error) {
    log.error({ error: loggableError(error) }, "Failed to queue V3 audit event");
  }
}
