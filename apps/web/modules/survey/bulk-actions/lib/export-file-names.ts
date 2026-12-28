import { buildDownloadFileName } from "@/lib/utils/content-disposition";
import { FALLBACK_EXPORT_FILE_NAME } from "@/modules/survey/export/lib/formats";

/** What makes two names one file on Windows and macOS: neither tells case or accent encoding apart. */
const toFileSystemKey = (fileName: string): string => fileName.normalize("NFC").toLowerCase();

/** Names the files of one archive. A name that is taken gets a number: "NPS (2).xlsx". */
export const createExportFileNamer = (extension: string): ((surveyName: string) => string) => {
  const taken = new Set<string>();
  return (surveyName) => {
    let fileName = buildDownloadFileName(surveyName, extension, FALLBACK_EXPORT_FILE_NAME);
    for (let number = 2; taken.has(toFileSystemKey(fileName)); number++) {
      fileName = buildDownloadFileName(surveyName, ` (${number})${extension}`, FALLBACK_EXPORT_FILE_NAME);
    }
    taken.add(toFileSystemKey(fileName));
    return fileName;
  };
};

/** The archive's own name, by the day it was started. */
export const buildBulkExportFileName = (createdAt: Date): string =>
  `surveys-${createdAt.toISOString().slice(0, 10)}.zip`;
