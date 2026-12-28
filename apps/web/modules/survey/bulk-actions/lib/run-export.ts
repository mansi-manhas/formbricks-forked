import "server-only";
import { ZipArchive } from "archiver";
import { PassThrough } from "node:stream";
import { z } from "zod";
import { logger } from "@formbricks/logger";
import { uploadFileStream } from "@formbricks/storage";
import type { TV3AuditQueue } from "@/app/api/v3/lib/audit";
import { getAuthorizedV3Survey } from "@/app/api/v3/surveys/authorization";
import { buildAttachmentContentDisposition } from "@/lib/utils/content-disposition";
import { loggableError } from "@/lib/utils/loggable-error";
import { queueAuditEventWithoutRequest } from "@/modules/ee/audit-logs/lib/handler";
import { buildExportFile } from "@/modules/survey/export/lib/build-export-file";
import { SURVEY_EXPORT_FILE_EXTENSIONS, SURVEY_EXPORT_FORMATS } from "@/modules/survey/export/lib/formats";
import { BULK_EXPORT_MAX_BUILD_MS, BULK_EXPORT_MAX_BYTES } from "./constants";
import { buildBulkExportFileName, createExportFileNamer } from "./export-file-names";
import type { TBulkActionItemRunner } from "./item-runners";
import { runSurveyOperation } from "./run-survey-operation";

/** The one file a bulk export makes. It is streamed to storage while the surveys are added to it. */
export interface TBulkExport {
  /** Adds one survey to the file. */
  addSurvey: TBulkActionItemRunner;
  /** Whether the upload broke off. The surveys then failed because of it, not because of what they are. */
  hasStopped: () => boolean;
  /** Closes the file and waits until storage has all of it. */
  finish: () => Promise<void>;
  /** Drops a file that is not finished, and does nothing to one that is. */
  discard: () => Promise<void>;
  /** Sends the audit records, held back until it is known whether the surveys left in a file. */
  recordAudits: (outcome: "exported" | "failed") => Promise<void>;
}

export type TBulkExportOpener = (action: {
  id: string;
  storageKey: string;
  exportFormat: string | null;
  createdAt: Date;
}) => TBulkExport;

export const openBulkExport: TBulkExportOpener = ({ id, storageKey, exportFormat, createdAt }) => {
  const format = z.enum(SURVEY_EXPORT_FORMATS).parse(exportFormat);
  const nameFile = createExportFileNamer(SURVEY_EXPORT_FILE_EXTENSIONS[format]);
  const audits: Parameters<TV3AuditQueue>[0][] = [];
  let totalBytes = 0;
  let isFinished = false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BULK_EXPORT_MAX_BUILD_MS);
  // Storage that stops reading would leave every writer waiting, so a failed upload rejects them all.
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(new Error("Bulk export upload stopped")), {
      once: true,
    });
  });
  aborted.catch(() => undefined);

  const archive = new ZipArchive({});
  archive.on("error", (error) => {
    logger.error({ bulkActionId: id, err: loggableError(error) }, "Bulk export archive failed");
    controller.abort();
  });
  // The upload takes only a Node stream, which archiver's own is not.
  const uploaded = uploadFileStream(storageKey, archive.pipe(new PassThrough()), {
    contentType: "application/zip",
    contentDisposition: buildAttachmentContentDisposition(buildBulkExportFileName(createdAt)),
    signal: controller.signal,
  }).then(({ ok }) => {
    if (!ok) controller.abort();
    return ok;
  });

  /** Resolves once the archive has taken the file, so no more than the surveys in work wait in memory. */
  const append = (body: Uint8Array, name: string): Promise<void> =>
    Promise.race([
      new Promise<void>((resolve) => {
        const onEntry = (entry: { name: string }) => {
          if (entry.name !== name) return;
          archive.off("entry", onEntry);
          resolve();
        };
        archive.on("entry", onEntry);
        archive.append(Buffer.from(body), { name });
      }),
      aborted,
    ]);

  return {
    addSurvey: (item) =>
      runSurveyOperation(
        item,
        "exported",
        async ({ surveyId, authentication, requestId, instance, auditLog }) => {
          const { survey, authResult, response, visibility } = await getAuthorizedV3Survey({
            surveyId,
            authentication,
            access: "read",
            requestId,
            instance,
          });
          if (response) return response;

          const { body, fileFormat } = await buildExportFile({ format, survey, visibility, authentication });
          if (totalBytes + body.byteLength > BULK_EXPORT_MAX_BYTES) {
            logger.warn(
              { bulkActionId: id, surveyId, limitBytes: BULK_EXPORT_MAX_BYTES },
              "Survey left out: the bulk export reached its size limit"
            );
            return new Response(null, { status: 413 });
          }
          totalBytes += body.byteLength;
          await append(body, nameFile(survey.name));

          if (auditLog) {
            auditLog.organizationId = authResult.organizationId;
            auditLog.newObject = { format, fileFormat, workspaceId: survey.workspaceId };
          }
          return new Response(null, { status: 204 });
        },
        (event) => {
          audits.push(event);
          return Promise.resolve();
        }
      ),

    hasStopped: () => controller.signal.aborted,

    finish: async () => {
      await Promise.race([archive.finalize(), aborted]);
      if (!(await uploaded)) throw new Error("Bulk export could not be stored");
      clearTimeout(timer);
      isFinished = true;
    },

    discard: async () => {
      clearTimeout(timer);
      if (isFinished) return;
      archive.abort();
      controller.abort();
      // Its multipart upload is gone before the job moves on.
      await uploaded.catch(() => undefined);
    },

    recordAudits: async (outcome) => {
      // Without a file nothing was exported, so only the refusals are worth a record.
      const events = audits.filter(({ status }) => outcome === "exported" || status === "failure");
      const results = await Promise.allSettled(events.map((event) => queueAuditEventWithoutRequest(event)));
      for (const result of results) {
        if (result.status === "rejected") {
          logger.error(
            { bulkActionId: id, err: loggableError(result.reason) },
            "Failed to queue bulk export audit event"
          );
        }
      }
    },
  };
};
