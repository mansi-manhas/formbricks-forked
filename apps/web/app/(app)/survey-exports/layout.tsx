import { type ReactNode } from "react";
import { AttachmentExportsQueryClientProvider } from "../attachment-exports/query-client-provider";

const SurveyExportsLayout = ({ children }: { readonly children: ReactNode }) => (
  <AttachmentExportsQueryClientProvider>{children}</AttachmentExportsQueryClientProvider>
);

export default SurveyExportsLayout;
