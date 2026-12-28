# Research: Bulk Survey Actions

Decisions for [plan.md](./plan.md), based on reading this repository. "Row menu" is the menu on one survey in
the Survey list.

## 1. Where the work runs

- **Decision**: One background job per bulk action, on a new `survey-bulk-actions` queue in
  `packages/jobs`. A process works on 2 actions at once and on 5 surveys at once within an action.
- **Rationale**: Work must go on after the page closes (FR-022, FR-026). Attachment exports already do this
  with BullMQ. The default queue has one slot, which one large delete would hold, delaying response pipelines
  and webhooks. Previous-release workers do not read a new queue, so a job waits instead of being dropped.
- **Alternatives considered**: Calls from the browser (stop when the page closes). One job per survey (up to
  100 jobs, and "the last one finished" becomes a race). The `attachment-export` queue (its only slot can be
  busy for an hour).

## 2. Same effects as the row menu

- **Decision**: The worker calls the operations behind the row menu, as the user who started the action:

  | Action       | Operation                                                                           |
  | ------------ | ----------------------------------------------------------------------------------- |
  | Pause, Close | `patchV3SurveyResponse` with `status` and the `updatedAt` just read                 |
  | Archive      | `archiveV3Survey`                                                                   |
  | Delete       | `deleteV3Survey`                                                                    |
  | Export       | `getAuthorizedV3Survey` with read access, then the file builder of the export route |

  It passes a session-shaped caller made from the stored user id.

- **Rationale**: Each operation checks permission itself, at the moment it runs, and applies the same
  safeguards (FR-009, FR-011). Permission resolves from the user id, and an inactive user is denied. A second
  implementation would be the duplicate gate that "API Design" forbids. Sending `updatedAt` makes a change
  between the eligibility check and the write a 409 for that survey, not an overwrite.
- **Alternatives considered**: Calling `archiveSurvey` and `deleteSurvey` directly (no permission check).
  `updateMany` (skips creatives, cleanup, retention and audit).

## 3. Audit records from a worker

- **Decision**: Extend the v3 audit helper so that work outside a request uses
  `queueAuditEventWithoutRequest`. The v3 survey operations take an optional audit sink, which the worker
  passes. The IP address and user agent are recorded as unknown.
- **Rationale**: `queueV3AuditLog` calls `queueAuditEvent`, which uses Next's `after()`. That fails outside a
  request, and the helper catches and logs the error, so the audit record would be **lost while the action
  succeeds**. `deleteV3Survey` also uses it internally for the creatives it unlinks, so wrapping the call from
  outside is not enough. Entries marked with `skipV3AuditLog` must stay skipped.
- **Alternatives considered**: One audit record for the whole action (breaks FR-011). Storing the user's IP
  address and user agent on the action (personal data kept for little gain).

## 4. Stored state

- **Decision**: Two tables, `SurveyBulkAction` and `SurveyBulkActionItem`. Exports use the same tables. An item
  keeps the survey's id and name, with no foreign key to `Survey`. See [data-model.md](./data-model.md).
- **Rationale**: The result must outlive the survey, since Delete removes the row that a result has to name.
  One row per survey makes progress a count and lets a restarted worker resume. One table for every action
  makes "one running action" (FR-019) a single database rule.
- **Alternatives considered**: One JSON column (parallel workers overwrite each other). Redis (lost on
  eviction). A separate export table (two places enforce the one-action rule).

## 5. One running action per user and workspace

- **Decision**: A partial unique index on (`workspaceId`, `requestedById`) over `queued` and `running` rows. A
  second start answers 409.
- **Rationale**: Only the database settles two tabs starting together. `AttachmentExport` does the same.
- **Alternatives considered**: Checking before inserting (a race). A Redis lock (needs expiry handling).

## 6. Interrupted actions

- **Decision**: A worker claims an item before it changes the survey and records the outcome after. While it
  runs it refreshes `heartbeatAt` every 30 seconds. A recurring reconcile job sends an action that has gone
  quiet to a new worker, at most 3 times, and then reports the unreached surveys as failed (`interrupted`).
  A resumed item that was already claimed counts as succeeded if the survey is already in the target state,
  or is gone for a Delete.
- **Rationale**: FR-024. Without the last rule, a survey deleted just before a crash would be reported as
  failed. A heartbeat tells a slow delete from a dead worker, which an age limit cannot.
- **Alternatives considered**: BullMQ retries alone (do not cover a lost job).

## 7. Progress on the page

- **Decision**: A TanStack Query poll of the user's own actions: every second while one runs, not at all
  otherwise. When an action finishes, the survey list query is invalidated.
- **Rationale**: Existing screens poll with `refetchInterval`. It survives reloads and works across tabs
  (FR-031), because the state is on the server.
- **Alternatives considered**: Server-sent events or WebSockets (a held connection per user, with no existing
  pattern here).

## 8. Knowing that the user left

- **Decision**: When the page has shown a finished export, it reports the result as seen. A job delayed by
  30 seconds emails the user only if nobody reported that. The reconcile job catches a lost one.
- **Rationale**: A closing browser cannot be relied on to say so. Asking "did anyone see the result?" also
  covers a crash, a lost connection and leaving in the last second (FR-026, FR-028). At worst, a user who
  stayed gets one extra email.
- **Alternatives considered**: `sendBeacon` when the page closes (unreliable). Always emailing (the spec asks
  for it only after the user leaves).

## 9. Warning before leaving an export

- **Decision**: Use `useBeforeUnloadPrompt` while an export is being prepared. It covers closing the tab,
  reloading and going to another site. Links inside the app do not prompt.
- **Rationale**: The hook documents that the App Router has no supported way to block in-app navigation, and
  that the workarounds are global and fragile. Nothing is lost: the export goes on, and the download waits in
  the Survey list and arrives by email.
- **Alternatives considered**: Patching `history` or capturing every link click (rejected by the hook's own
  documentation).
- **Spec impact**: Accepted on 2026-12-25, and FR-025 now says so. The indicator says that the export
  continues if they leave.

## 10. Export file

- **Decision**: Move the private file builder out of the export route into `modules/survey/export/lib/` and use
  it from both places. The worker streams a zip to `{workspaceId}/private/bulk-exports/{actionId}.zip`.
  `/storage` refuses that path. Downloads go through an audited route that returns a short-lived signed URL.
  Equal file names get a numbered suffix.
- **Rationale**: One builder gives identical content (FR-021). A `/storage` link would let other members read
  the file (FR-027). The workspace prefix is already removed when a workspace is deleted.
- **Alternatives considered**: Storing under one survey's prefix, as attachment exports do (this file spans
  surveys). Building in the request (ends when the page closes).
- **Accepted limits** (the first one confirmed on 2026-12-25, see FR-029): Deleting a survey does not remove it from an export made in the last 24 hours. The file
  holds the survey's content, never responses. Losing access to one survey does not block a file built while
  the user had access, but losing access to the workspace does.

## 11. Installations without a worker, storage or email

- **Decision**: No worker: every bulk action is unavailable, with the reason. No storage: only Export is. No
  email: exports work and the download is offered in the Survey list only.
- **Rationale**: Offering an action that would wait forever is worse than explaining. The last case is a spec
  edge case. `getJobsQueueingConfig`, `IS_STORAGE_CONFIGURED` and `IS_SMTP_CONFIGURED` already answer this.
- **Alternatives considered**: A second path that runs in the request (breaks FR-022 and doubles the code).

## 12. Information in the confirmation

- **Decision**: One preview request returns linked creatives and retention exemptions for all selected surveys,
  each from one batched query. Creatives are returned only when the workspace has Creatives, as in the row
  menu. At most 250 names are returned, with the total.
- **Rationale**: The row menu makes one request per survey, so 100 surveys would mean 100 requests. If the
  preview fails, the dialog says that this information could not be loaded and still allows the action, because
  the server enforces every safeguard anyway.
- **Alternatives considered**: Adding creatives to the survey list response (every load pays for it).

## 13. Eligibility and reasons

- **Decision**: One pure function decides whether an action applies to a survey, built on
  `getSurveyStatusActions`. The confirmation and the worker both use it. The page sends every selected id, and
  each gets an outcome.
- **Rationale**: FR-008 ties the rules to the row menu, and SC-004 needs all selected surveys accounted for. An
  id the user cannot see gets the same `not_found` reason as one that does not exist, and no stored name.
- **Alternatives considered**: Sending only eligible ids (skipped surveys go missing from the result).

## 14. Selection and placement

- **Decision**: Keep the selection in the table's row selection state, keyed by survey id. Show the bulk bar
  through `TableToolbar`'s `selectionContent`. Place the indicator and results between the toolbar and the
  table. Extend `getSelectionColumn` only for translated labels and the limit.
- **Rationale**: Responses, contacts and attributes already use these parts, and `ListTable` knows the `select`
  column. `SelectedRowSettings` is built around Delete and three fixed types, so the surveys get their own bar
  made of shared buttons. The toolbar slot disappears with the selection, so the indicator needs its own place
  (FR-031).
- **Alternatives considered**: Extending `SelectedRowSettings` with five actions (affects three other tables).

## 15. How long results stay

- **Decision**: A result shows until it is dismissed. The list shows the 10 newest. Dismissed rows are deleted
  after 7 days and undismissed ones after 90 days.
- **Rationale**: Stored rows need a bound. The 90-day end was accepted on 2026-12-25 and is part of FR-023.
- **Alternatives considered**: Keeping rows forever (they hold names of deleted surveys).

## 16. Meeting the 30-second goal

- **Decision**: Rely on 5 surveys in parallel and measure 100 surveys before release.
- **Rationale**: 100 surveys in 30 seconds leaves 1.5 seconds per survey per slot, which looks ample for Pause,
  Close and Archive. **This is an estimate, not a measurement.** Delete removes responses in batches, so
  surveys with very many responses can take longer. They still finish in the background.
- **Alternatives considered**: More parallelism (each slot holds database connections that page requests need).
