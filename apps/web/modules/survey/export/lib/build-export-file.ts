import "server-only";
import type { TSurvey } from "@formbricks/types/surveys/types";
import type { TV3Authentication } from "@/app/api/v3/lib/types";
import { getSessionUserId } from "@/app/api/v3/surveys/lib/operations";
import type { TV3SurveyResourceVisibility } from "@/app/api/v3/surveys/serializers";
import { getUserLocaleOrDefault } from "@/lib/user/locale";
import { getTranslate } from "@/lingodotdev/server";
import { EXCEL_EXPORT_FORMAT } from "@/modules/survey/excel-export/format";
import {
  EXCEL_EXPORT_CONTENT_TYPE,
  EXCEL_EXPORT_EXTENSION,
  writeExcelExport,
} from "@/modules/survey/excel-export/write";
import { FORMBRICKS_FILE_EXTENSION, FORMBRICKS_FILE_FORMAT } from "@/modules/survey/formbricks-file/envelope";
import { exportFormbricksFile } from "@/modules/survey/formbricks-file/export";
import type { TSurveyExportFormat } from "./formats";

/** One export's file: its bytes, how to label them, and the version of its format. */
type TExportFile = {
  body: Uint8Array<ArrayBuffer>;
  contentType: string;
  extension: string;
  fileFormat: number;
};

/** The file one survey exports to, from its row menu and in a bulk export alike. */
export const buildExportFile = async ({
  format,
  survey,
  visibility,
  authentication,
}: {
  format: TSurveyExportFormat;
  survey: TSurvey;
  visibility: TV3SurveyResourceVisibility;
  authentication: TV3Authentication;
}): Promise<TExportFile> => {
  switch (format) {
    case "json": {
      const file = await exportFormbricksFile({ survey, visibility });
      return {
        body: new TextEncoder().encode(`${JSON.stringify(file, null, 2)}\n`),
        contentType: "application/json",
        extension: FORMBRICKS_FILE_EXTENSION,
        fileFormat: FORMBRICKS_FILE_FORMAT,
      };
    }
    case "xlsx": {
      // The exporting user's locale, which the headers and the Logic column are written in.
      const locale = await getUserLocaleOrDefault(getSessionUserId(authentication));
      return {
        body: writeExcelExport({ survey, t: await getTranslate(locale), locale }),
        contentType: EXCEL_EXPORT_CONTENT_TYPE,
        extension: EXCEL_EXPORT_EXTENSION,
        fileFormat: EXCEL_EXPORT_FORMAT,
      };
    }
  }
  throw new Error("Unhandled export format", { cause: format satisfies never });
};
