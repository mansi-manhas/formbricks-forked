import { Container, Heading, Text } from "react-email";
import { EmailButton } from "../../src/components/email-button";
import { EmailFooter } from "../../src/components/email-footer";
import { EmailTemplate } from "../../src/components/email-template";
import { exampleData } from "../../src/lib/example-data";
import { t as mockT } from "../../src/lib/mock-translate";
import { TEmailTemplateLegalProps } from "../../src/types/email";
import { TFunction } from "../../src/types/translations";

interface SurveyBulkExportReadyEmailProps extends TEmailTemplateLegalProps {
  readonly exportedCount: string;
  /** How many selected surveys are not in the file. Null when it holds them all. */
  readonly missingCount: string | null;
  /** The moment the file is deleted, formatted for the reader. */
  readonly expiryDate: string;
  /** The app page that checks who is signed in and offers the download. */
  readonly downloadLink: string;
  readonly t?: TFunction;
}

/** A bulk export finished after its requester left the Survey list. */
export function SurveyBulkExportReadyEmail({
  exportedCount,
  missingCount,
  expiryDate,
  downloadLink,
  t = mockT,
  ...legalProps
}: Readonly<SurveyBulkExportReadyEmailProps>): React.JSX.Element {
  return (
    <EmailTemplate t={t} {...legalProps}>
      <Container>
        <Heading>{t("emails.survey_bulk_export_ready_email_heading")}</Heading>
        <Text className="text-sm">{t("emails.survey_bulk_export_ready_email_text")}</Text>
        <Text className="text-sm">
          {t("emails.survey_bulk_export_ready_email_included", { exportedCount })}
          {missingCount !== null && (
            <>
              <br />
              {t("emails.survey_bulk_export_ready_email_missing", { missingCount })}
            </>
          )}
        </Text>
        <EmailButton href={downloadLink} label={t("emails.survey_bulk_export_ready_email_download")} />
        <Text className="text-sm">
          {t("emails.survey_bulk_export_ready_email_expiry", { date: expiryDate })}
        </Text>
        <EmailFooter t={t} />
      </Container>
    </EmailTemplate>
  );
}

export default function SurveyBulkExportReadyEmailPreview(): React.JSX.Element {
  return <SurveyBulkExportReadyEmail {...exampleData.surveyBulkExportReadyEmail} />;
}
