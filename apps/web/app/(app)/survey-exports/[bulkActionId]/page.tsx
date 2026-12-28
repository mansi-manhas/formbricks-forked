import { redirect } from "next/navigation";
import { ZId } from "@formbricks/types/common";
import { getLocale } from "@/lingodotdev/language";
import { getTranslate } from "@/lingodotdev/server";
import { getSession } from "@/modules/auth/lib/session";
import { formatExportExpiry } from "@/modules/survey/bulk-actions/lib/export-expiry";
import { getRequesterExport } from "@/modules/survey/bulk-actions/lib/requester-export";
import { SurveyExportDownload } from "./components/survey-export-download";

/**
 * `/survey-exports/{bulkActionId}`: where the "your survey export is ready" email points. Signing in comes
 * first (the proxy sends a signed-out visitor to login, and this page does if it did not), and the export
 * shows only to its requester. Nothing downloads until they click.
 */
const Page = async ({ params }: Readonly<{ params: Promise<{ bulkActionId: string }> }>) => {
  const { bulkActionId } = await params;
  const session = await getSession();
  if (!session?.user) {
    const callbackUrl = encodeURIComponent(`/survey-exports/${bulkActionId}`);
    redirect(`/auth/login?callbackUrl=${callbackUrl}`);
  }

  const [t, locale, surveyExport] = await Promise.all([
    getTranslate(),
    getLocale(),
    ZId.safeParse(bulkActionId).success ? getRequesterExport(bulkActionId, session) : null,
  ]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="mb-4 text-lg font-semibold text-slate-900">
          {t("workspace.surveys.bulk_actions.export_page_title")}
        </h1>
        {surveyExport ? (
          <SurveyExportDownload
            bulkActionId={surveyExport.id}
            workspaceId={surveyExport.workspaceId}
            status={surveyExport.status}
            exportedCount={surveyExport.exportedCount}
            expiryDate={
              surveyExport.expiresAt
                ? formatExportExpiry(surveyExport.expiresAt, locale, surveyExport.displayTimeZone)
                : ""
            }
          />
        ) : (
          <p className="text-sm text-slate-700">
            {t("workspace.surveys.bulk_actions.export_page_not_available")}
          </p>
        )}
      </div>
    </div>
  );
};

export default Page;
