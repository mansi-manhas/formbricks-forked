/** Every limit of bulk survey actions. Safe to import from the browser. */

/** The surveys one action may hold. */
export const MAX_BULK_ACTION_SURVEYS = 100;

/** Surveys one action works on at the same time. */
export const BULK_ACTION_ITEM_CONCURRENCY = 5;

/** Times an action is handed to a worker before it is given up. */
export const BULK_ACTION_MAX_DISPATCHES = 3;

export const BULK_ACTION_HEARTBEAT_INTERVAL_MS = 30_000;

/** Without a heartbeat for this long, the worker is taken for lost and the action is dispatched again. */
export const BULK_ACTION_REDISPATCH_AFTER_MS = 5 * 60_000;

/** An action no worker has started for this long is given up: nobody expects it to change surveys any more. */
export const BULK_ACTION_MAX_QUEUED_MS = 24 * 60 * 60_000;

export const BULK_EXPORT_MAX_BYTES = 500 * 1024 * 1024;

/** An export that takes longer than this has a stuck upload. It is stopped, and tried again. */
export const BULK_EXPORT_MAX_BUILD_MS = 15 * 60_000;

export const BULK_EXPORT_TTL_MS = 24 * 60 * 60_000;

/** The notify job runs 30 seconds after an export ends. One that has not by now is lost. */
export const BULK_EXPORT_NOTIFY_AFTER_MS = 2 * 60_000;

export const BULK_EXPORT_DOWNLOAD_URL_TTL_SECONDS = 15 * 60;

/** Creative names one confirmation lists, over all its surveys. */
export const MAX_BULK_PREVIEW_CREATIVES = 250;

/** Creative names kept for a survey that could not be deleted. The total is kept beside them. */
export const MAX_BULK_ACTION_BLOCKERS = 10;

/** Actions the Survey list shows: the running one and the results not dismissed yet. */
export const MAX_BULK_ACTIONS_SHOWN = 10;

export const BULK_ACTION_DISMISSED_RETENTION_MS = 7 * 24 * 60 * 60_000;

export const BULK_ACTION_UNDISMISSED_RETENTION_MS = 90 * 24 * 60 * 60_000;

/** Rows each reconcile step handles per run. */
export const BULK_ACTION_RECONCILE_BATCH = 100;
