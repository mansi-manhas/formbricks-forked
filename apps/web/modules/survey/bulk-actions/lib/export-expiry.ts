import { formatDateTimeForDisplay } from "@/lib/utils/datetime";

/** The file lives for a day, so the reader needs the hour, and the time zone it is in. */
export const formatExportExpiry = (
  expiresAt: Date,
  locale: string,
  displayTimeZone: string | null
): string => {
  const options = {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  } as const;
  try {
    return formatDateTimeForDisplay(expiresAt, locale, {
      ...options,
      timeZone: displayTimeZone ?? "UTC",
    });
  } catch (error) {
    // An unknown zone name.
    if (!(error instanceof RangeError)) throw error;
    return formatDateTimeForDisplay(expiresAt, locale, { ...options, timeZone: "UTC" });
  }
};
