import { getReportingTimeZone } from "@/lib/date-ranges";
import { formatDateTimeForDisplay } from "@/lib/utils/datetime";

/** The file lives for a day, so the reader needs the hour, and the organization's time zone it is in. */
export const formatExportExpiry = (
  expiresAt: Date,
  locale: string,
  displayTimeZone: string | null | undefined
): string =>
  formatDateTimeForDisplay(expiresAt, locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
    timeZone: getReportingTimeZone(displayTimeZone),
  });
