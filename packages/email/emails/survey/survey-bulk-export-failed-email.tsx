import { Container, Heading, Text } from "react-email";
import { EmailButton } from "../../src/components/email-button";
import { EmailFooter } from "../../src/components/email-footer";
import { EmailTemplate } from "../../src/components/email-template";
import { exampleData } from "../../src/lib/example-data";
import { t as mockT } from "../../src/lib/mock-translate";
import { TEmailTemplateLegalProps } from "../../src/types/email";
import { TFunction } from "../../src/types/translations";

interface SurveyBulkExportFailedEmailProps extends TEmailTemplateLegalProps {
  /** The Survey list, which shows the result and where the export can be started again. */
  readonly surveysLink: string;
  readonly t?: TFunction;
}

/** A bulk export failed after its requester left the Survey list. */
export function SurveyBulkExportFailedEmail({
  surveysLink,
  t = mockT,
  ...legalProps
}: Readonly<SurveyBulkExportFailedEmailProps>): React.JSX.Element {
  return (
    <EmailTemplate t={t} {...legalProps}>
      <Container>
        <Heading>{t("emails.survey_bulk_export_failed_email_heading")}</Heading>
        <Text className="text-sm">{t("emails.survey_bulk_export_failed_email_text")}</Text>
        <EmailButton href={surveysLink} label={t("emails.survey_bulk_export_failed_email_open_surveys")} />
        <EmailFooter t={t} />
      </Container>
    </EmailTemplate>
  );
}

export default function SurveyBulkExportFailedEmailPreview(): React.JSX.Element {
  return <SurveyBulkExportFailedEmail {...exampleData.surveyBulkExportFailedEmail} />;
}
